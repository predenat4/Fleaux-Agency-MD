// Aperçu de tous les messages du bot dans la console, sans WhatsApp ni Google: npm run preview
const baseConfig = require('../config');
const messages = require('../messages');
const demoStore = require('../services/demoStore');
const { createCommandHandler } = require('../services/commands');
const { todayInTz, addDays } = require('../utils/dates');

const config = { ...baseConfig, DEMO: true, OWNER_NUMBER: '50900000000' };
const silent = { info() {}, warn() {}, error() {} };
const today = todayInTz(config.TIMEZONE);
const business = config.BUSINESS_NAME;

function show(title, text) {
  console.log(`\n\x1b[1;36m===== ${title} =====\x1b[0m\n${text}`);
}

(async () => {
  show('MESSAGE CLIENT (J-2)', messages.clientReminder({ business, nom: 'Jean', days: 2, finYmd: addDays(today, 2) }));
  show('MESSAGE CLIENT (demain)', messages.clientReminder({ business, nom: 'Marie', days: 1, finYmd: addDays(today, 1) }));
  show('ALERTE COMPTES (propriétaire)', messages.accountAlert({
    business,
    items: [
      { compte: 'Compte 1', days: 4, finYmd: addDays(today, 4), clients: ['Jean', 'Paul'], libres: 3 },
      { compte: 'Compte 3', days: -1, finYmd: addDays(today, -1), clients: [], libres: 5 },
    ],
  }));
  show('MESSAGE QUOTIDIEN "BOT ACTIF"', messages.dailyStatus({
    business, todayYmd: today, sent: ['Jean'], expired: ['Ancien'], accountAlerts: 1,
    invalid: ['Sam (numéro invalide)'], failed: [], problems: [],
  }));

  const handle = createCommandHandler({
    store: demoStore.createStore(),
    config,
    log: silent,
    getBotInfo: () => ({ waReady: true, uptimeSec: 3 * 3600 + 720, lastJob: { at: new Date(), done: true } }),
  });
  for (const cmd of ['menu', 'statut', 'clients', 'comptes', 'ping']) {
    show(`COMMANDE: ${cmd}`, await handle({ from: '50900000000', text: cmd }));
  }
})();
