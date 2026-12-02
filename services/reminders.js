// Logique du travail quotidien. Aucune dépendance directe à Google ou WhatsApp:
// tout passe par `store` (Sheets) et `messenger` (WhatsApp), ce qui permet de la tester.
const { todayInTz, daysBetween } = require('../utils/dates');
const { normalize, cleanPhone } = require('../utils/text');
const messages = require('../messages');

function isInactive(statut, config) {
  return config.INACTIVE_STATUSES.includes(normalize(statut));
}

/**
 * store:     { loadClients, loadComptes, setClientNotified, setClientStatus, setCompteNotified }
 * messenger: { waitUntilReady(ms), sendText(phone, text), pause() }
 * Retourne { done, summary }. done=false => WhatsApp indisponible, on réessaiera plus tard.
 */
async function runDailyJob({ store, messenger, config, log, now = new Date() }) {
  const dry = config.DRY_RUN;
  const today = todayInTz(config.TIMEZONE, now);
  const summary = {
    sent: [], expired: [], invalid: [], failed: [], problems: [], accountAlerts: 0,
  };

  log.info(`Début du travail quotidien (${today})${dry ? ' [MODE TEST: rien n\'est envoyé ni écrit]' : ''}`);

  const waReady = dry ? true : await messenger.waitUntilReady(120000);
  if (!waReady) {
    log.error('WhatsApp non connecté: travail reporté, nouvel essai dans quelques minutes');
    return { done: false, summary };
  }

  const ownerPhone = cleanPhone(config.OWNER_NUMBER);
  if (!ownerPhone) summary.problems.push('Numéro du propriétaire invalide dans config.js');

  async function send(phone, text, label) {
    if (dry) {
      log.info(`[TEST] Message pour ${label} (${phone}):\n${text}`);
      return;
    }
    await messenger.sendText(phone, text);
  }

  async function write(fn, ...args) {
    if (!dry) await fn(...args);
  }

  // ------------------------------------------------------------------ CLIENTS
  let clients = [];
  let clientsLoaded = false;
  try {
    clients = await store.loadClients();
    clientsLoaded = true;
  } catch (e) {
    log.error(`Lecture de la base Clients impossible: ${e.message}`);
    summary.problems.push(`Base Clients illisible: ${e.message}`);
  }

  let aborted = false;
  for (const c of clients) {
    if (aborted) break;
    if (!c.nom && !c.numero && !c.finRaw) continue; // ligne vide

    const label = c.nom || `ligne ${c.row}`;

    // Un client "Expiré" dont la fin a été prolongée redevient actif tout seul
    if (normalize(c.statut) === 'expire' && c.fin && daysBetween(today, c.fin) >= 0) {
      try {
        await write(store.setClientStatus, c.row, 'Actif');
        log.info(`${label}: abonnement prolongé, statut remis à Actif`);
        c.statut = 'Actif';
      } catch (e) {
        log.error(`${label}: impossible de remettre Actif (${e.message})`);
      }
    }

    if (isInactive(c.statut, config) || normalize(c.statut) === 'expire') continue;

    if (!c.fin) {
      summary.problems.push(`Date de fin illisible pour ${label} (ligne ${c.row})`);
      log.warn(`${label}: date de fin illisible ("${c.finRaw}")`);
      continue;
    }

    const days = daysBetween(today, c.fin);

    if (days < 0) {
      try {
        await write(store.setClientStatus, c.row, 'Expiré');
        summary.expired.push(label);
        log.info(`${label}: abonnement fini le ${c.fin}, statut passé à Expiré`);
      } catch (e) {
        log.error(`${label}: impossible de passer en Expiré (${e.message})`);
      }
      continue;
    }

    if (days > config.DAYS_BEFORE_CLIENT) continue;
    if (c.notifie === c.fin) continue; // déjà prévenu pour cette date de fin

    const phone = cleanPhone(c.numero);
    if (!phone) {
      summary.invalid.push(`${label} (numéro invalide)`);
      log.warn(`${label}: numéro invalide ("${c.numero}")`);
      continue;
    }

    try {
      const text = messages.clientReminder({
        business: config.BUSINESS_NAME, nom: c.nom || 'toi', days, finYmd: c.fin,
      });
      await send(phone, text, label);
    } catch (e) {
      if (e.code === 'WA_DOWN') {
        log.error('WhatsApp déconnecté pendant le travail: arrêt, nouvel essai plus tard');
        aborted = true;
        break;
      }
      if (e.code === 'NOT_ON_WHATSAPP') {
        summary.invalid.push(`${label} (pas sur WhatsApp)`);
        log.warn(`${label}: ${phone} n'a pas WhatsApp`);
      } else {
        summary.failed.push(label);
        log.error(`${label}: envoi échoué (${e.message})`);
      }
      continue;
    }

    // Message parti: on note tout de suite la date pour ne jamais l'envoyer deux fois
    summary.sent.push(label);
    log.info(`${label}: rappel ${dry ? 'simulé' : 'envoyé'} (fin le ${c.fin}, dans ${days} jour(s))`);
    try {
      await write(store.setClientNotified, c.row, c.fin);
    } catch (e) {
      log.error(`${label}: message envoyé mais Notifié non écrit (${e.message})`);
      summary.problems.push(`${label}: Notifié non écrit, risque de doublon demain`);
    }
    await messenger.pause();
  }

  if (aborted) return { done: false, summary };

  // ------------------------------------------------------------ COMPTES NETFLIX
  try {
    const comptes = await store.loadComptes();
    const items = [];

    for (const a of comptes) {
      if (!a.compte && !a.finRaw) continue;
      if (!a.compte) continue;
      if (!a.fin) {
        summary.problems.push(`Date de fin illisible pour ${a.compte} (base Comptes, ligne ${a.row})`);
        continue;
      }
      const days = daysBetween(today, a.fin);
      if (days > config.DAYS_BEFORE_ACCOUNT || days < -3) continue;
      if (a.notifie === a.fin) continue;

      const touched = clients.filter(
        (c) =>
          c.compte &&
          normalize(c.compte) === normalize(a.compte) &&
          !isInactive(c.statut, config) &&
          normalize(c.statut) !== 'expire' &&
          c.fin &&
          daysBetween(today, c.fin) >= 0
      );
      items.push({
        row: a.row,
        compte: a.compte,
        days,
        finYmd: a.fin,
        clients: touched.map((c) => c.nom || `ligne ${c.row}`),
        libres: Math.max(0, config.PROFILES_PER_ACCOUNT - touched.length),
      });
    }

    if (items.length && !clientsLoaded) {
      summary.problems.push('Liste des clients touchés indisponible (base Clients illisible)');
    } else if (items.length && !clients.some((c) => c.compte)) {
      summary.problems.push('Colonne "Compte" vide dans la base Clients: clients touchés et places libres non calculables');
    }

    if (items.length && ownerPhone) {
      try {
        await send(ownerPhone, messages.accountAlert({ business: config.BUSINESS_NAME, items }), 'propriétaire (comptes)');
        summary.accountAlerts = items.length;
        log.info(`Alerte envoyée au propriétaire pour: ${items.map((i) => i.compte).join(', ')}`);
        for (const it of items) {
          try {
            await write(store.setCompteNotified, it.row, it.finYmd);
          } catch (e) {
            log.error(`${it.compte}: alerte envoyée mais Notifié_proprio non écrit (${e.message})`);
            summary.problems.push(`${it.compte}: Notifié_proprio non écrit, risque de doublon demain`);
          }
        }
        await messenger.pause();
      } catch (e) {
        if (e.code === 'WA_DOWN') {
          log.error('WhatsApp déconnecté avant l\'alerte comptes: nouvel essai plus tard');
          return { done: false, summary };
        }
        log.error(`Alerte comptes non envoyée: ${e.message}`);
        summary.problems.push(`Alerte comptes non envoyée: ${e.message}`);
      }
    }
  } catch (e) {
    log.error(`Base Comptes: ${e.message}`);
    summary.problems.push(`Base Comptes illisible: ${e.message}`);
  }

  // ------------------------------------------------- MESSAGE "JE SUIS ACTIF"
  if (ownerPhone) {
    try {
      await send(
        ownerPhone,
        messages.dailyStatus({ business: config.BUSINESS_NAME, todayYmd: today, ...summary }),
        'propriétaire (statut)'
      );
    } catch (e) {
      if (e.code === 'WA_DOWN') return { done: false, summary };
      log.error(`Message "actif" non envoyé: ${e.message}`);
    }
  }

  log.info(
    `Fin du travail: ${summary.sent.length} client(s) prévenu(s), ${summary.accountAlerts} alerte(s) compte, ` +
    `${summary.invalid.length} numéro(s) à corriger, ${summary.failed.length} échec(s)`
  );
  return { done: true, summary };
}

module.exports = { runDailyJob };
