const fs = require('fs');
const config = require('./config');
const log = require('./services/logger');
const { sleep } = require('./utils/text');

// Le bot ne doit jamais s'arrêter à cause d'une erreur isolée
process.on('unhandledRejection', (err) => {
  log.error(`Promesse rejetée non gérée: ${(err && err.stack) || err}`);
});
process.on('uncaughtException', (err) => {
  log.error(`Exception non gérée: ${(err && err.stack) || err}`);
});

function fatal(message) {
  console.error(`\n❌ ${message}\n`);
  process.exit(1);
}

// Vérifications de départ avec messages clairs (inutiles en mode DEMO)
if (!config.DEMO) {
  if (!fs.existsSync(config.CREDENTIALS_PATH)) {
    fatal(`Fichier credentials.json introuvable. Place-le ici: ${config.CREDENTIALS_PATH}\n(Pas encore de Google Sheets ? Teste avec le mode démo: DEMO=1 node index.js)`);
  }
  for (const key of ['SHEET_CLIENTS_ID', 'SHEET_COMPTES_ID']) {
    if (!config[key] || config[key].startsWith('COLLE_ICI')) {
      fatal(`${key} n'est pas rempli dans config.js (colle l'ID du Sheet).`);
    }
  }
}

const whatsapp = require('./services/whatsapp');
const clock = require('./services/clock');
const { runDailyJob } = require('./services/reminders');
const { createCommandHandler } = require('./services/commands');

let store;
if (config.DEMO) {
  store = require('./services/demoStore').createStore();
} else {
  const sheets = require('./services/sheets');
  store = sheets.createStore();
  log.setSink(sheets.logSink);
}

const messenger = {
  waitUntilReady: (ms) => whatsapp.waitUntilReady(ms),
  sendText: (phone, text) => whatsapp.sendText(phone, text),
  pause: () => {
    if (config.DRY_RUN) return Promise.resolve();
    const ms = config.PAUSE_MIN_MS + Math.random() * (config.PAUSE_MAX_MS - config.PAUSE_MIN_MS);
    return sleep(ms);
  },
};

// Infos pour la commande "statut"
const runtime = { startedAt: Date.now(), lastJob: null };

function readLastRunDate() {
  try {
    return JSON.parse(fs.readFileSync(config.STATE_FILE, 'utf8')).lastRunDate || null;
  } catch {
    return null;
  }
}

async function runJob() {
  const result = await runDailyJob({ store, messenger, config, log });
  runtime.lastJob = { at: new Date(), done: result.done };
  return result;
}

const handleCommand = createCommandHandler({
  store,
  config,
  log,
  getBotInfo: () => {
    const dateYmd = readLastRunDate();
    return {
      waReady: whatsapp.isReady(),
      uptimeSec: Math.round((Date.now() - runtime.startedAt) / 1000),
      lastJob: runtime.lastJob
        ? { at: runtime.lastJob.at, done: runtime.lastJob.done }
        : dateYmd
          ? { dateYmd, done: true }
          : null,
    };
  },
});

log.info(
  `Démarrage du bot ${config.BUSINESS_NAME}` +
  `${config.DEMO ? ' [MODE DEMO]' : ''}${config.DRY_RUN ? ' [MODE TEST]' : ''}`
);

if (config.DRY_RUN) {
  // Mode test: une seule exécution immédiate, sans WhatsApp, sans rien envoyer ni écrire
  runJob()
    .then((r) => log.info(`Test terminé (${r.done ? 'ok' : 'incomplet'})`))
    .catch((e) => log.error(`Test échoué: ${e.stack || e.message}`))
    .finally(() => process.exit(0));
} else {
  whatsapp.onMessage(handleCommand);
  whatsapp.start();

  if (config.DEMO) {
    // Démo: une exécution dès que WhatsApp est lié, puis le bot reste actif pour les commandes
    log.info('MODE DEMO: le travail du jour sera lancé une fois WhatsApp lié. Écris "menu" au bot depuis le numéro du propriétaire.');
    setInterval(() => whatsapp.healthCheck().catch(() => {}), 5 * 60 * 1000);
    (async () => {
      if (await whatsapp.waitUntilReady(15 * 60 * 1000)) {
        await runJob().catch((e) => log.error(`Démo: ${e.stack || e.message}`));
      } else {
        log.error('Démo: WhatsApp pas lié après 15 minutes');
      }
    })();
  } else {
    clock.start({
      runJob,
      healthCheck: whatsapp.healthCheck,
      recycle: whatsapp.recycle,
    });
  }
}
