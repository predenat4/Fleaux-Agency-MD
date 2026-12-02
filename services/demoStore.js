// Mode DEMO: lit/écrit data/clients.json et data/comptes.json à la place de Google Sheets.
// Mêmes règles, mêmes fonctions: pratique pour tester avant d'avoir les vrais Sheets.
//  - "finDansJours": 2  => la fin est calculée par rapport à aujourd'hui (données toujours à jour)
//  - "numero": "TEST_PHONE" => remplacé par la variable d'environnement TEST_PHONE (ton numéro)
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { todayInTz, parseSheetDate, addDays } = require('../utils/dates');

const DIR = path.join(__dirname, '..', 'data');

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
}

function writeJson(file, data) {
  fs.writeFileSync(path.join(DIR, file), JSON.stringify(data, null, 2));
}

function resolveFin(row, today) {
  if (typeof row.finDansJours === 'number') return addDays(today, row.finDansJours);
  return parseSheetDate(row.fin);
}

function resolveNumero(row) {
  return row.numero === 'TEST_PHONE' ? process.env.TEST_PHONE || '' : row.numero;
}

function createStore() {
  const today = () => todayInTz(config.TIMEZONE);

  function patch(file, row, field, value) {
    const data = readJson(file);
    const item = data[row - 2];
    if (!item) throw new Error(`Ligne ${row} introuvable dans ${file}`);
    item[field] = value;
    writeJson(file, data);
  }

  return {
    loadClients: async () =>
      readJson('clients.json').map((r, i) => ({
        row: i + 2,
        nom: r.nom || '',
        numero: resolveNumero(r),
        fin: resolveFin(r, today()),
        finRaw: r.fin !== undefined ? r.fin : r.finDansJours !== undefined ? r.finDansJours : '',
        statut: r.statut || '',
        compte: r.compte || '',
        notifie: parseSheetDate(r.notifie),
      })),
    loadComptes: async () =>
      readJson('comptes.json').map((r, i) => ({
        row: i + 2,
        compte: r.compte || '',
        fin: resolveFin(r, today()),
        finRaw: r.fin !== undefined ? r.fin : r.finDansJours !== undefined ? r.finDansJours : '',
        notifie: parseSheetDate(r.notifie),
      })),
    setClientNotified: async (row, ymd) => patch('clients.json', row, 'notifie', ymd),
    setClientStatus: async (row, value) => patch('clients.json', row, 'statut', value),
    setCompteNotified: async (row, ymd) => patch('comptes.json', row, 'notifie', ymd),
  };
}

module.exports = { createStore };
