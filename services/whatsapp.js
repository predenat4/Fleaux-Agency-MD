// Connexion WhatsApp (whatsapp-web.js) avec reconnexion automatique.
const fs = require('fs');
const path = require('path');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const config = require('../config');
const log = require('./logger');
const { sleep } = require('../utils/text');

let client = null;
let ready = false;
let starting = false;
let startToken = 0;
let startedAt = 0;
let awaitingAuth = false; // QR / code affiché, on attend que tu lies le numéro
let reconnectTimer = null;
let attempts = 0;
let healthFailures = 0;
let messageHandler = null; // fonction({ from, text }) -> texte de réponse ou null

// Enregistre la fonction qui traite les messages reçus (commandes du propriétaire)
function onMessage(fn) {
  messageHandler = fn;
}

// Après un arrêt brutal, Chromium laisse des fichiers "Singleton*" qui l'empêchent
// de redémarrer ("browser is already running"). On les supprime avant chaque lancement.
function cleanLocks(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) cleanLocks(full);
    else if (e.name.startsWith('Singleton')) {
      try {
        fs.rmSync(full, { force: true });
      } catch {}
    }
  }
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}: délai dépassé (${ms / 1000}s)`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const digits = (v) => String(v === undefined || v === null ? '' : v).replace(/\D/g, '');

// Retrouve le vrai numéro de téléphone de l'expéditeur.
// WhatsApp utilise parfois un identifiant interne (@lid) au lieu du numéro (@c.us).
async function resolveSenderNumber(c, msg) {
  const from = String(msg.from || '');
  const [user, server] = from.split('@');
  if (server === 'c.us') return digits(user);
  try {
    const res = await withTimeout(c.getContactLidAndPhone([from]), 10000, 'recherche du numéro');
    const pn = res && res[0] && res[0].pn;
    if (pn) return digits(String(pn).split('@')[0]);
  } catch {}
  try {
    const contact = await msg.getContact();
    if (contact && contact.number) return digits(contact.number);
  } catch {}
  return digits(user);
}

function scheduleRestart(reason) {
  ready = false;
  if (reconnectTimer) return;
  attempts += 1;
  const delay = Math.min(30000 * attempts, 10 * 60 * 1000);
  log.warn(`WhatsApp: reconnexion dans ${Math.round(delay / 1000)}s (${reason})`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    start();
  }, delay);
}

function build() {
  const options = {
    authStrategy: new LocalAuth({ dataPath: config.SESSION_DIR, clientId: 'netflix-bot' }),
    puppeteer: {
      headless: true,
      // Si Chromium n'est pas téléchargé par npm, indique son chemin:
      // PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium node index.js
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-extensions',
      ],
    },
  };
  if (config.PAIRING_PHONE) {
    options.pairWithPhoneNumber = { phoneNumber: config.PAIRING_PHONE, showNotification: true };
  }
  const c = new Client(options);

  // Ignore les événements d'un ancien navigateur déjà remplacé
  const current = () => c === client;

  c.on('qr', (qr) => {
    if (!current()) return;
    ready = false;
    awaitingAuth = true;
    log.warn('QR code à scanner avec le WhatsApp du numéro du bot (Appareils liés)');
    qrcode.generate(qr, { small: true });
  });
  c.on('code', (code) => {
    if (!current()) return;
    awaitingAuth = true;
    log.warn(`CODE DE LIAISON WhatsApp: ${code}  (Appareils liés > Lier avec un numéro de téléphone)`);
  });
  c.on('authenticated', () => {
    if (!current()) return;
    awaitingAuth = false;
    log.info('WhatsApp: authentifié');
  });
  c.on('ready', () => {
    if (!current()) return;
    ready = true;
    awaitingAuth = false;
    attempts = 0;
    healthFailures = 0;
    log.info('WhatsApp: connecté et prêt');
  });
  c.on('message', async (msg) => {
    if (!current() || !messageHandler) return;
    try {
      if (msg.fromMe || msg.isStatus || msg.type !== 'chat') return;
      if (typeof msg.from !== 'string' || msg.from.endsWith('@g.us') || msg.from === 'status@broadcast') return;
      const number = await resolveSenderNumber(c, msg);
      const reply = await messageHandler({ from: number, text: msg.body });
      if (reply) await withTimeout(c.sendMessage(msg.from, reply), 60000, 'envoi de la réponse');
    } catch (e) {
      log.error(`Message reçu: erreur (${e.message})`);
    }
  });
  c.on('auth_failure', (msg) => {
    if (!current()) return;
    log.error(`WhatsApp: échec d'authentification (${msg}). Il faudra peut-être rescanner le QR.`);
    scheduleRestart('auth_failure');
  });
  c.on('disconnected', (reason) => {
    if (!current()) return;
    log.error(`WhatsApp: déconnecté (${reason})`);
    scheduleRestart(`disconnected: ${reason}`);
  });
  return c;
}

async function start() {
  if (starting) return;
  starting = true;
  const token = ++startToken;
  startedAt = Date.now();
  awaitingAuth = false;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  try {
    if (client) {
      try {
        await withTimeout(client.destroy(), 30000, 'arrêt du navigateur');
      } catch (e) {
        log.warn(`WhatsApp: arrêt précédent incomplet (${e.message})`);
      }
      client = null;
    }
    ready = false;
    cleanLocks(config.SESSION_DIR);
    const c = build();
    client = c;
    try {
      await c.initialize();
    } catch (e) {
      if (client !== c || token !== startToken) return; // un lancement plus récent a pris le relais
      throw e;
    }
  } catch (e) {
    log.error(`WhatsApp: démarrage impossible (${e.message})`);
    scheduleRestart('erreur de démarrage');
  } finally {
    if (token === startToken) starting = false;
  }
}

async function waitUntilReady(timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (ready) return true;
    await sleep(1000);
  }
  return ready;
}

// Envoie un message texte. Erreurs avec code:
//  WA_DOWN         -> WhatsApp pas connecté (le job doit s'arrêter et réessayer plus tard)
//  NOT_ON_WHATSAPP -> le numéro n'a pas WhatsApp
async function sendText(phone, text) {
  if (!ready || !client) {
    const e = new Error('WhatsApp non connecté');
    e.code = 'WA_DOWN';
    throw e;
  }
  const id = await withTimeout(client.getNumberId(phone), 30000, 'vérification du numéro');
  if (!id) {
    const e = new Error('Numéro non inscrit sur WhatsApp');
    e.code = 'NOT_ON_WHATSAPP';
    throw e;
  }
  await withTimeout(client.sendMessage(id._serialized, text), 60000, 'envoi du message');
}

// Contrôle régulier (toutes les 5 min):
//  - connexion vivante ? (2 échecs de suite => reconnexion)
//  - démarrage bloqué depuis plus de 10 min sans attendre ta liaison => relance
async function healthCheck() {
  if (!ready) {
    if (!awaitingAuth && !reconnectTimer && Date.now() - startedAt > 10 * 60 * 1000) {
      log.warn('WhatsApp: pas connecté depuis plus de 10 min, relance');
      starting = false; // débloque un démarrage resté coincé
      start();
    }
    return;
  }
  if (!client || starting) return;
  try {
    const state = await withTimeout(client.getState(), 20000, 'état WhatsApp');
    if (state === 'CONNECTED') {
      healthFailures = 0;
      return;
    }
    throw new Error(`état inattendu: ${state}`);
  } catch (e) {
    healthFailures += 1;
    log.warn(`WhatsApp: contrôle de santé échoué (${healthFailures}/2): ${e.message}`);
    if (healthFailures >= 2) {
      healthFailures = 0;
      scheduleRestart('contrôle de santé');
    }
  }
}

// Redémarre proprement le navigateur (libère la mémoire). La session est conservée.
async function recycle() {
  if (awaitingAuth) return; // ne pas casser une liaison en cours
  log.info('WhatsApp: redémarrage nocturne du navigateur');
  attempts = 0;
  await start();
}

module.exports = { start, onMessage, waitUntilReady, sendText, healthCheck, recycle, isReady: () => ready };
