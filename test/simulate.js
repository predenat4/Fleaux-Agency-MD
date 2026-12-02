// Simulation complète SANS Google ni WhatsApp: node test/simulate.js
const assert = require('assert');
const baseConfig = require('../config');
const { runDailyJob } = require('../services/reminders');
const { parseSheetDate, daysBetween, todayInTz } = require('../utils/dates');
const { cleanPhone } = require('../utils/text');
const { createCommandHandler, parseCommand } = require('../services/commands');

const config = { ...baseConfig, DRY_RUN: false, OWNER_NUMBER: '50900000000' };
const silentLog = { info() {}, warn() {}, error() {}, flush: async () => {} };

function makeWorld() {
  const clients = [
    { row: 2, nom: 'Jean', numero: 50911111111, fin: '2026-12-03', finRaw: '2026-12-03', statut: 'Actif', compte: 'Compte 1', notifie: null },
    { row: 3, nom: 'Marie', numero: '509 22 22 2222', fin: '2026-12-02', finRaw: '2026-12-02', statut: 'Actif', compte: 'Compte 1', notifie: null },
    { row: 4, nom: 'Paul', numero: '50933333333', fin: '2026-11-30', finRaw: '2026-11-30', statut: 'Actif', compte: 'Compte 3', notifie: null },
    { row: 5, nom: 'Luc', numero: '50944444444', fin: '2026-12-10', finRaw: '2026-12-10', statut: 'Actif', compte: 'Compte 2', notifie: null },
    { row: 6, nom: 'Mauvais', numero: 'abc', fin: '2026-12-03', finRaw: '2026-12-03', statut: 'Actif', compte: '', notifie: null },
    { row: 7, nom: 'SansWhatsapp', numero: '50966666666', fin: '2026-12-03', finRaw: '2026-12-03', statut: 'Actif', compte: '', notifie: null },
    { row: 8, nom: 'Annule', numero: '50977777777', fin: '2026-12-02', finRaw: '2026-12-02', statut: 'Annulé', compte: '', notifie: null },
    { row: 9, nom: 'Renouvele', numero: '50988888888', fin: '2026-12-20', finRaw: '2026-12-20', statut: 'Expiré', compte: 'Compte 2', notifie: null },
    { row: 10, nom: 'Anna', numero: '50955555555', fin: '2026-12-01', finRaw: '2026-12-01', statut: '', compte: 'Compte 1', notifie: null },
    { row: 11, nom: 'Zed', numero: '50900001111', fin: '2026-12-03', finRaw: '2026-12-03', statut: 'Actif', compte: '', notifie: '2026-12-03' },
    { row: 12, nom: 'DateBizarre', numero: '50900002222', fin: null, finRaw: 'bientot', statut: 'Actif', compte: '', notifie: null },
  ];
  const comptes = [
    { row: 2, compte: 'Compte 1', fin: '2026-12-05', finRaw: '2026-12-05', notifie: null },
    { row: 3, compte: 'Compte 2', fin: '2026-12-20', finRaw: '2026-12-20', notifie: null },
    { row: 4, compte: 'Compte 3', fin: '2026-11-29', finRaw: '2026-11-29', notifie: null },
    { row: 5, compte: 'Vieux', fin: '2026-01-01', finRaw: '2026-01-01', notifie: null },
  ];
  const store = {
    loadClients: async () => clients.map((c) => ({ ...c })),
    loadComptes: async () => comptes.map((c) => ({ ...c })),
    setClientNotified: async (row, v) => { clients.find((c) => c.row === row).notifie = v; },
    setClientStatus: async (row, v) => { clients.find((c) => c.row === row).statut = v; },
    setCompteNotified: async (row, v) => { comptes.find((c) => c.row === row).notifie = v; },
  };
  const sent = [];
  const messenger = {
    waitUntilReady: async () => true,
    sendText: async (phone, text) => {
      if (phone === '50966666666') { const e = new Error('pas sur WhatsApp'); e.code = 'NOT_ON_WHATSAPP'; throw e; }
      sent.push({ phone, text });
    },
    pause: async () => {},
  };
  return { clients, comptes, store, messenger, sent };
}

// 9h à Port-au-Prince (UTC-5 en hiver) = 14h UTC
const at = (iso) => new Date(iso);

(async () => {
  // ---------- Dates
  assert.strictEqual(parseSheetDate('2026-12-20'), '2026-12-20');
  assert.strictEqual(parseSheetDate('20/12/2026'), '2026-12-20');
  assert.strictEqual(parseSheetDate(46376), '2026-12-20'); // numéro de série Google Sheets
  assert.strictEqual(parseSheetDate('2026-02-30'), null);
  assert.strictEqual(parseSheetDate('abc'), null);
  assert.strictEqual(daysBetween('2026-12-01', '2026-12-03'), 2);
  assert.strictEqual(daysBetween('2026-12-31', '2027-01-02'), 2);
  assert.strictEqual(todayInTz('America/Port-au-Prince', at('2026-12-01T03:00:00Z')), '2026-11-30'); // encore la veille là-bas
  assert.strictEqual(cleanPhone('509 36 83 2921'), '50936832921');
  assert.strictEqual(cleanPhone('36832921'), '50936832921');
  assert.strictEqual(cleanPhone('abc'), null);
  console.log('✔ dates et numéros');

  // ---------- Jour 1: 1er décembre 2026, 9h
  const w = makeWorld();
  const run = (now) => runDailyJob({ store: w.store, messenger: w.messenger, config, log: silentLog, now: at(now) });

  let r = await run('2026-12-01T14:00:00Z');
  assert.strictEqual(r.done, true);
  const toClients = (phone) => w.sent.filter((m) => m.phone === phone);
  assert.strictEqual(toClients('50911111111').length, 1, 'Jean prévenu (J-2)');
  assert.ok(toClients('50911111111')[0].text.includes('dans 2 jours'));
  assert.ok(toClients('50911111111')[0].text.includes('Fleaux Agency'));
  assert.strictEqual(toClients('50922222222').length, 1, 'Marie prévenue (J-1)');
  assert.ok(toClients('50922222222')[0].text.includes('demain'));
  assert.strictEqual(toClients('50955555555').length, 1, 'Anna (statut vide, J0)');
  assert.ok(toClients('50955555555')[0].text.includes("aujourd'hui"));
  assert.strictEqual(toClients('50944444444').length, 0, 'Luc trop tôt');
  assert.strictEqual(toClients('50977777777').length, 0, 'Annulé ignoré');
  assert.strictEqual(toClients('50900001111').length, 0, 'Zed déjà notifié');
  assert.strictEqual(toClients('50988888888').length, 0, 'Renouvelé pas encore à prévenir');
  assert.strictEqual(w.clients.find((c) => c.nom === 'Paul').statut, 'Expiré');
  assert.strictEqual(w.clients.find((c) => c.nom === 'Renouvele').statut, 'Actif', 'réactivé');
  assert.strictEqual(w.clients.find((c) => c.nom === 'Jean').notifie, '2026-12-03');
  assert.ok(r.summary.invalid.some((x) => x.includes('Mauvais')));
  assert.ok(r.summary.invalid.some((x) => x.includes('SansWhatsapp')));
  assert.ok(r.summary.problems.some((x) => x.includes('DateBizarre')));

  const toOwner = w.sent.filter((m) => m.phone === '50900000000');
  assert.strictEqual(toOwner.length, 2, 'alerte comptes + message actif');
  const alert = toOwner[0].text;
  assert.ok(alert.includes('Compte 1') && alert.includes('dans 4 jours') && alert.includes('Jean, Marie, Anna'), alert);
  assert.ok(alert.includes('Places libres : 2'), alert);
  assert.ok(alert.includes('Compte 3') && alert.includes('expiré depuis 2 jours'), alert);
  assert.ok(!alert.includes('Compte 2') && !alert.includes('Vieux'));
  assert.ok(toOwner[1].text.includes('Bot actif'));
  console.log('✔ jour 1');

  // ---------- Même jour, relance: pas de doublon client ni alerte compte, mais message "actif"
  const before = w.sent.length;
  r = await run('2026-12-01T16:00:00Z');
  const added = w.sent.slice(before);
  assert.strictEqual(added.filter((m) => m.phone !== '50900000000').length, 0, 'aucun doublon client');
  assert.strictEqual(added.length, 1, 'seulement le message actif');
  console.log('✔ pas de doublon');

  // ---------- Renouvellement: Jean prolongé d'un mois, puis re-prévenu à J-2 la fois suivante
  w.clients.find((c) => c.nom === 'Jean').fin = '2027-01-03';
  w.clients.find((c) => c.nom === 'Jean').finRaw = '2027-01-03';
  const before2 = w.sent.length;
  await run('2027-01-01T14:00:00Z');
  assert.strictEqual(w.sent.slice(before2).filter((m) => m.phone === '50911111111').length, 1, 'Jean re-prévenu après renouvellement');
  console.log('✔ renouvellement');

  // ---------- Panne WhatsApp pendant le travail: le travail n'est pas marqué fait
  const w2 = makeWorld();
  let calls = 0;
  w2.messenger.sendText = async () => { calls++; const e = new Error('down'); e.code = 'WA_DOWN'; throw e; };
  r = await runDailyJob({ store: w2.store, messenger: w2.messenger, config, log: silentLog, now: at('2026-12-01T14:00:00Z') });
  assert.strictEqual(r.done, false);
  assert.strictEqual(calls, 1, 'arrêt dès la première panne');
  assert.ok(w2.clients.every((c) => !c.notifie || c.nom === 'Zed'), 'rien marqué notifié');
  console.log('✔ panne WhatsApp');

  // ---------- Lecture Sheet impossible: pas de crash, message au propriétaire
  const w3 = makeWorld();
  w3.store.loadClients = async () => { throw new Error('403 pas de droits'); };
  r = await runDailyJob({ store: w3.store, messenger: w3.messenger, config, log: silentLog, now: at('2026-12-01T14:00:00Z') });
  assert.strictEqual(r.done, true);
  const status = w3.sent.filter((m) => m.phone === '50900000000').pop().text;
  assert.ok(status.includes('Base Clients illisible'), status);
  console.log('✔ erreur de lecture gérée');

  // ---------- Colonne Compte vide partout: avertissement au propriétaire
  const w4 = makeWorld();
  w4.clients.forEach((c) => { c.compte = ''; });
  r = await runDailyJob({ store: w4.store, messenger: w4.messenger, config, log: silentLog, now: at('2026-12-01T14:00:00Z') });
  assert.ok(r.summary.problems.some((x) => x.includes('Colonne "Compte" vide')));
  console.log('✔ colonne Compte vide signalée');

  // ---------- Commandes du propriétaire
  assert.strictEqual(parseCommand('menu').name, 'menu');
  assert.strictEqual(parseCommand('  !Menu ').name, 'menu');
  assert.strictEqual(parseCommand('/STATUT').name, 'statut');
  assert.strictEqual(parseCommand('Statut').name, 'statut');
  assert.strictEqual(parseCommand('bonjour').name, null);
  assert.strictEqual(parseCommand('menu svp merci').name, null);
  assert.strictEqual(parseCommand('!xyz').name, 'unknown');
  assert.strictEqual(parseCommand('').name, null);

  const w5 = makeWorld();
  const botInfo = { waReady: true, uptimeSec: 4000, lastJob: { at: at('2026-12-01T14:00:00Z'), done: true } };
  const cmd = createCommandHandler({ store: w5.store, config, log: silentLog, getBotInfo: () => botInfo });
  const ask = (from, text) => cmd({ from, text, now: at('2026-12-01T14:00:00Z') });

  assert.strictEqual(await ask('50911111111', 'statut'), null, 'client ignoré');
  assert.strictEqual(await ask('50900000000', 'bonjour comment ça va'), null, 'texte normal ignoré');
  const menuTxt = await ask('50900000000', 'menu');
  for (const w of ['statut', 'clients', 'comptes', 'ping']) assert.ok(menuTxt.includes(w), `menu contient ${w}`);
  assert.ok((await ask('50900000000', 'ping')).includes('Pong'));
  assert.ok((await ask('50900000000', '!zzz')).includes('Commande inconnue'));

  const statutTxt = await ask('50900000000', 'statut');
  assert.ok(statutTxt.includes('Base Clients') && statutTxt.includes('Base Comptes'), statutTxt);
  assert.ok(statutTxt.includes('11 clients'), statutTxt);
  assert.ok(statutTxt.includes('4 comptes'), statutTxt);

  const clientsTxt = await ask('50900000000', 'clients');
  assert.ok(clientsTxt.includes('Jean') && clientsTxt.includes('Marie'), clientsTxt);
  assert.ok(!clientsTxt.includes('Luc'), 'Luc finit dans 9 jours');

  const comptesTxt = await ask('50900000000', 'comptes');
  assert.ok(comptesTxt.includes('Compte 1') && comptesTxt.includes('places libres'), comptesTxt);

  const w6 = makeWorld();
  w6.store.loadClients = async () => { throw new Error('403 pas de droits'); };
  const cmd2 = createCommandHandler({ store: w6.store, config, log: silentLog, getBotInfo: () => ({ ...botInfo, waReady: false }) });
  const bad = await cmd2({ from: '50900000000', text: 'statut', now: at('2026-12-01T14:00:00Z') });
  assert.ok(bad.includes('erreur ❌') && bad.includes('403') && bad.includes('WhatsApp déconnecté'), bad);
  const badClients = await cmd2({ from: '50900000000', text: 'clients', now: at('2026-12-01T14:00:00Z') });
  assert.ok(badClients.includes('Une erreur est survenue'), badClients);
  console.log('✔ commandes du propriétaire');

  console.log('\nTous les tests passent ✅');
})().catch((e) => {
  console.error('\n❌ Test échoué:', e.message);
  process.exit(1);
});
