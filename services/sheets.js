// Accès à Google Sheets (lecture / écriture) avec relances automatiques.
const { google } = require('googleapis');
const config = require('../config');
const log = require('./logger');
const { normalize, sleep } = require('../utils/text');
const { parseSheetDate, nowStamp } = require('../utils/dates');

let sheetsApi = null;
function api() {
  if (!sheetsApi) {
    const auth = new google.auth.GoogleAuth({
      keyFile: config.CREDENTIALS_PATH,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
    sheetsApi = google.sheets({ version: 'v4', auth });
  }
  return sheetsApi;
}

// Réessaie en cas de coupure réseau / limite de quota / erreur Google (5xx)
async function withRetry(label, fn, attempts = 4) {
  let delay = 2000;
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const status = e.code || (e.response && e.response.status);
      const retryable = typeof status !== 'number' || status === 429 || status >= 500;
      if (!retryable || i >= attempts) throw e;
      log.warn(`${label}: erreur temporaire (${e.message}), nouvel essai ${i}/${attempts - 1} dans ${delay / 1000}s`);
      await sleep(delay);
      delay *= 2;
    }
  }
}

function colLetter(index) {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function q(tab) {
  return `'${String(tab).replace(/'/g, "''")}'`;
}

// Trouve le vrai nom de l'onglet (insensible aux majuscules/accents)
const tabCache = new Map();
async function resolveTab(spreadsheetId, wanted) {
  const key = `${spreadsheetId}|${wanted}`;
  if (tabCache.has(key)) return tabCache.get(key);
  const res = await withRetry('lecture des onglets', () =>
    api().spreadsheets.get({ spreadsheetId, fields: 'sheets.properties.title' })
  );
  const titles = (res.data.sheets || []).map((s) => s.properties.title);
  let found = titles.find((t) => normalize(t) === normalize(wanted));
  if (!found) {
    found = titles.find((t) => normalize(t) !== normalize(config.LOGS_TAB));
    if (!found) throw new Error(`Aucun onglet trouvé dans le Sheet ${spreadsheetId}`);
    log.warn(`Onglet "${wanted}" introuvable, utilisation de "${found}"`);
  }
  tabCache.set(key, found);
  return found;
}

async function readTab(spreadsheetId, tab) {
  const res = await withRetry(`lecture de ${tab}`, () =>
    api().spreadsheets.values.get({
      spreadsheetId,
      range: q(tab),
      valueRenderOption: 'UNFORMATTED_VALUE',
      dateTimeRenderOption: 'SERIAL_NUMBER',
    })
  );
  const values = res.data.values || [];
  return { headers: (values[0] || []).slice(), rows: values.slice(1) };
}

function mapColumns(headers, aliases) {
  const cols = {};
  const normHeaders = headers.map(normalize);
  for (const [key, names] of Object.entries(aliases)) {
    const idx = normHeaders.findIndex((h) => h && names.includes(h));
    if (idx !== -1) cols[key] = idx;
  }
  return cols;
}

async function writeCells(spreadsheetId, tab, updates) {
  if (!updates.length) return;
  await withRetry(`écriture dans ${tab}`, () =>
    api().spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'RAW',
        data: updates.map((u) => ({
          range: `${q(tab)}!${colLetter(u.col)}${u.row}`,
          values: [[u.value]],
        })),
      },
    })
  );
}

// Ajoute une colonne d'en-tête à la fin de la ligne 1 si elle n'existe pas
async function addHeader(spreadsheetId, tab, headers, title) {
  const col = headers.length;
  if (config.DRY_RUN) {
    log.info(`[TEST] La colonne "${title}" serait ajoutée dans ${tab}`);
    return -1; // colonne inexistante: lue comme vide, jamais écrite
  }
  await writeCells(spreadsheetId, tab, [{ row: 1, col, value: title }]);
  headers.push(title);
  log.info(`Colonne "${title}" ajoutée dans ${tab}`);
  return col;
}

async function ensureTab(spreadsheetId, title, headerRow) {
  const res = await withRetry('lecture des onglets', () =>
    api().spreadsheets.get({ spreadsheetId, fields: 'sheets.properties.title' })
  );
  const titles = (res.data.sheets || []).map((s) => s.properties.title);
  if (titles.some((t) => normalize(t) === normalize(title))) return;
  await withRetry('création onglet', () =>
    api().spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: [{ addSheet: { properties: { title } } }] },
    })
  );
  await withRetry('en-têtes onglet', () =>
    api().spreadsheets.values.update({
      spreadsheetId,
      range: `${q(title)}!A1`,
      valueInputOption: 'RAW',
      requestBody: { values: [headerRow] },
    })
  );
}

function cell(row, idx) {
  const v = row[idx];
  return v === undefined || v === null ? '' : v;
}

// ---------------------------------------------------------------------------
// Store: ce que la logique (reminders.js) utilise
// ---------------------------------------------------------------------------
function createStore() {
  let clientsCtx = null;
  let comptesCtx = null;

  async function loadClients() {
    const id = config.SHEET_CLIENTS_ID;
    const tab = await resolveTab(id, config.CLIENTS_TAB);
    const { headers, rows } = await readTab(id, tab);
    let cols = mapColumns(headers, config.CLIENT_COLUMNS);

    const missing = ['nom', 'numero', 'fin'].filter((k) => cols[k] === undefined);
    if (missing.length) {
      throw new Error(`Colonnes introuvables dans "${tab}": ${missing.join(', ')}. En-têtes lus: ${headers.join(' | ')}`);
    }
    if (cols.statut === undefined) cols.statut = await addHeader(id, tab, headers, 'Statut');
    if (cols.compte === undefined) cols.compte = await addHeader(id, tab, headers, 'Compte');
    if (cols.notifie === undefined) cols.notifie = await addHeader(id, tab, headers, 'Notifié_2J');

    clientsCtx = { id, tab, cols };
    const clients = [];
    rows.forEach((r, i) => {
      clients.push({
        row: i + 2,
        nom: String(cell(r, cols.nom)).trim(),
        numero: cell(r, cols.numero),
        fin: parseSheetDate(cell(r, cols.fin)),
        finRaw: cell(r, cols.fin),
        statut: String(cell(r, cols.statut)).trim(),
        compte: String(cell(r, cols.compte)).trim(),
        notifie: parseSheetDate(cell(r, cols.notifie)),
      });
    });
    return clients;
  }

  async function loadComptes() {
    const id = config.SHEET_COMPTES_ID;
    const tab = await resolveTab(id, config.COMPTES_TAB);
    const { headers, rows } = await readTab(id, tab);
    let cols = mapColumns(headers, config.COMPTE_COLUMNS);

    const missing = ['compte', 'fin'].filter((k) => cols[k] === undefined);
    if (missing.length) {
      throw new Error(`Colonnes introuvables dans "${tab}": ${missing.join(', ')}. En-têtes lus: ${headers.join(' | ')}`);
    }
    if (cols.notifie === undefined) cols.notifie = await addHeader(id, tab, headers, 'Notifié_proprio');

    comptesCtx = { id, tab, cols };
    const comptes = [];
    rows.forEach((r, i) => {
      comptes.push({
        row: i + 2,
        compte: String(cell(r, cols.compte)).trim(),
        fin: parseSheetDate(cell(r, cols.fin)),
        finRaw: cell(r, cols.fin),
        notifie: parseSheetDate(cell(r, cols.notifie)),
      });
    });
    return comptes;
  }

  return {
    loadClients,
    loadComptes,
    setClientNotified: (row, ymd) =>
      writeCells(clientsCtx.id, clientsCtx.tab, [{ row, col: clientsCtx.cols.notifie, value: ymd }]),
    setClientStatus: (row, value) =>
      writeCells(clientsCtx.id, clientsCtx.tab, [{ row, col: clientsCtx.cols.statut, value }]),
    setCompteNotified: (row, ymd) =>
      writeCells(comptesCtx.id, comptesCtx.tab, [{ row, col: comptesCtx.cols.notifie, value: ymd }]),
  };
}

// Envoie les logs dans l'onglet "Logs" du Sheet Clients
async function logSink(rows) {
  const id = config.SHEET_CLIENTS_ID;
  await ensureTab(id, config.LOGS_TAB, ['Date', 'Heure', 'Niveau', 'Message']);
  const values = rows.map((r) => {
    const s = nowStamp(config.TIMEZONE, r.at);
    return [s.date, s.time, r.level, r.message];
  });
  await withRetry('écriture des logs', () =>
    api().spreadsheets.values.append({
      spreadsheetId: id,
      range: `${q(config.LOGS_TAB)}!A1`,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values },
    })
  );
}

module.exports = { createStore, logSink };
