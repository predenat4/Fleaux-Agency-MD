const path = require('path');

module.exports = {
  // ====== A MODIFIER ======================================================
  BUSINESS_NAME: 'Fleaux Agency',
  OWNER_NUMBER: process.env.OWNER_NUMBER || '50936832921', // propriétaire: reçoit les alertes et peut utiliser les commandes

  // IDs des deux Google Sheets (entre /d/ et /edit dans le lien)
  SHEET_CLIENTS_ID: process.env.SHEET_CLIENTS_ID || 'COLLE_ICI_L_ID_DU_SHEET_CLIENTS',
  SHEET_COMPTES_ID: process.env.SHEET_COMPTES_ID || 'COLLE_ICI_L_ID_DU_SHEET_COMPTES',

  // ====== REGLAGES ========================================================
  TIMEZONE: 'America/Port-au-Prince',
  SEND_HOUR: 9,               // heure d'envoi (9 = 9h du matin)
  DAYS_BEFORE_CLIENT: 2,      // client prévenu 2 jours avant la fin
  DAYS_BEFORE_ACCOUNT: 5,     // propriétaire prévenu 5 jours avant la fin d'un compte
  PROFILES_PER_ACCOUNT: 5,    // places par compte Netflix

  // Noms des onglets (si introuvable, le bot prend le premier onglet)
  CLIENTS_TAB: 'Clients',
  COMPTES_TAB: 'Comptes',
  LOGS_TAB: 'Logs',           // créé automatiquement dans le Sheet Clients

  // Pause aléatoire entre deux messages (anti-blocage WhatsApp)
  PAUSE_MIN_MS: 5000,
  PAUSE_MAX_MS: 8000,

  // Redémarrage propre de WhatsApp chaque nuit (libère la mémoire)
  RECYCLE_CRON: '0 4 * * *',

  // Statuts considérés comme inactifs (le bot ne les prévient pas)
  INACTIVE_STATUSES: ['annule', 'inactif', 'termine', 'suspendu'],

  // Liaison par CODE au lieu du QR (utile si le numéro du bot est sur le même téléphone):
  // PAIRING_PHONE=509XXXXXXXX node index.js  -> le bot affiche un code à 8 caractères
  // WhatsApp du numéro du bot > Appareils liés > Lier un appareil > Lier avec un numéro de téléphone
  PAIRING_PHONE: (process.env.PAIRING_PHONE || '').replace(/\D/g, ''),

  // Mode DEMO: lit data/clients.json et data/comptes.json au lieu de Google Sheets
  // DEMO=1 TEST_PHONE=509XXXXXXXX OWNER_NUMBER=509XXXXXXXX node index.js
  DEMO: process.env.DEMO === '1',

  // Mode test: DRY_RUN=1 node index.js  -> n'envoie rien et n'écrit rien
  DRY_RUN: process.env.DRY_RUN === '1',

  // ====== FICHIERS ========================================================
  CREDENTIALS_PATH: path.join(__dirname, 'credentials.json'),
  SESSION_DIR: path.join(__dirname, 'session'),
  STATE_FILE: path.join(__dirname, 'state.json'),

  // ====== NOMS DE COLONNES ACCEPTES (sans accents, sans majuscules) ========
  CLIENT_COLUMNS: {
    nom: ['nom', 'nomduclient', 'client', 'name', 'prenom'],
    numero: ['numero', 'telephone', 'tel', 'whatsapp', 'phone', 'contact'],
    fin: ['fin', 'datefin', 'datedefin', 'finabonnement', 'expiration'],
    statut: ['statut', 'status', 'etat'],
    compte: ['compte', 'comptenetflix', 'account'],
    notifie: ['notifie2j', 'notifie', 'notified'],
  },
  COMPTE_COLUMNS: {
    compte: ['compte', 'nom', 'comptenetflix', 'account'],
    email: ['email', 'mail'],
    fin: ['fin', 'datefin', 'datedefin', 'finabonnement', 'expiration'],
    notifie: ['notifieproprio', 'notifie', 'notified'],
  },
};
un 
