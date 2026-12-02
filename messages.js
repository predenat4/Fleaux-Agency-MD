// Tous les textes envoyés par le bot. Modifie-les ici si tu veux changer le style.
// Mise en forme WhatsApp: *gras*  _italique_
const { formatFr, formatFrShort } = require('./utils/dates');

const LINE = '━━━━━━━━━━━━━━━━';

function plural(n, word) {
  return `${n} ${word}${n > 1 ? 's' : ''}`;
}

// 0 -> aujourd'hui, 1 -> demain, 2+ -> dans N jours
function when(days) {
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return 'demain';
  return `dans ${days} jours`;
}

// Pastille de couleur selon l'urgence
function urgency(days) {
  if (days <= 0) return '🔴';
  if (days <= 2) return '🟠';
  if (days <= 5) return '🟡';
  return '🟢';
}

// Texte d'état d'une date de fin, pour le propriétaire
function etat(days) {
  if (days < 0) return `expiré depuis ${plural(Math.abs(days), 'jour')}`;
  return `finit ${when(days)}`;
}

// ---------------------------------------------------------------------------
// Messages envoyés aux CLIENTS
// ---------------------------------------------------------------------------
function clientReminder({ business, nom, days, finYmd }) {
  return [
    `🎬 *${business}*`,
    LINE,
    '',
    `Salut *${nom}* 👋`,
    '',
    `⏳ Ton abonnement Netflix finit *${when(days)}*`,
    `📅 Date de fin : *${formatFr(finYmd)}*`,
    '',
    'Tu veux le renouveler pour ne pas être coupé ?',
    "👉 Réponds *Oui* et je m'en occupe tout de suite.",
    '',
    'Merci pour ta confiance 🙏',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Messages envoyés au PROPRIETAIRE
// ---------------------------------------------------------------------------
function accountAlert({ business, items }) {
  const lines = [`🚨 *${business}*`, '*Comptes Netflix à renouveler*', LINE, ''];
  for (const it of items) {
    lines.push(`${urgency(it.days)} *${it.compte}* — ${etat(it.days)}`);
    lines.push(`📅 Fin : ${formatFr(it.finYmd)}`);
    lines.push(`👥 Clients touchés : ${it.clients.length ? it.clients.join(', ') : 'aucun'}`);
    lines.push(`🪑 Places libres : ${it.libres}`);
    lines.push('');
  }
  return lines.join('\n').trim();
}

// Message quotidien "bot actif"
function dailyStatus({ business, todayYmd, sent, expired, accountAlerts, invalid, failed, problems }) {
  const lines = [`✅ *${business}* — Bot actif`, `📅 ${formatFr(todayYmd)}`, LINE];

  lines.push(`📨 Clients prévenus : *${sent.length}*`);
  for (const n of sent) lines.push(`   • ${n}`);
  lines.push(`🚨 Alertes comptes : *${accountAlerts}*`);
  if (expired.length) lines.push(`⏰ Passés en Expiré : ${expired.join(', ')}`);

  const issues = [];
  if (invalid.length) issues.push(`Numéros à corriger : ${invalid.join(', ')}`);
  if (failed.length) issues.push(`Envoi échoué : ${failed.join(', ')}`);
  for (const p of problems) issues.push(p);
  if (issues.length) {
    lines.push(LINE);
    lines.push('⚠️ *À vérifier*');
    for (const i of issues) lines.push(`   • ${i}`);
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Réponses aux COMMANDES du propriétaire
// ---------------------------------------------------------------------------
function menu({ business }) {
  return [
    `📋 *${business}* — Menu`,
    LINE,
    '',
    '📊 *statut*  — État du bot et des bases',
    '👥 *clients*  — Abonnements qui finissent bientôt',
    '🎬 *comptes*  — Comptes Netflix, clients et places libres',
    '🏓 *ping*  — Vérifier que le bot répond',
    '',
    LINE,
    '_Écris simplement le nom de la commande_',
  ].join('\n');
}

function ping() {
  return '🏓 *Pong !* Le bot répond ✅';
}

function unknownCommand() {
  return '🤔 Commande inconnue.\nÉcris *menu* pour voir les commandes.';
}

function commandError(message) {
  return `⚠️ Une erreur est survenue : ${message}\nRéessaie dans un instant.`;
}

// data: { business, demo, waReady, uptimeText, lastJobText, clients, comptes, problems }
// clients: { ok, error, total, actifs, expires, inactifs, aPrevenir }
// comptes: { ok, error, total, libres, bientot }
function statusReport(d) {
  const lines = [`📊 *${d.business}* — Statut`, LINE];

  lines.push(`🤖 *Bot* : ${d.waReady ? 'actif ✅' : 'WhatsApp déconnecté ❌'}`);
  lines.push(`⏱️ En ligne depuis : ${d.uptimeText}`);
  lines.push(`🕘 Dernier travail : ${d.lastJobText}`);
  if (d.demo) lines.push('🧪 Mode : *démo* (fichiers locaux)');
  lines.push(LINE);

  const source = d.demo ? 'démo' : 'Google Sheets';

  lines.push(`🗄️ *Base Clients* (${source}) — ${d.clients.ok ? 'connectée ✅' : 'erreur ❌'}`);
  if (d.clients.ok) {
    lines.push(`   📦 ${plural(d.clients.total, 'client')}`);
    lines.push(`   🟢 ${plural(d.clients.actifs, 'actif')} · 🔴 ${plural(d.clients.expires, 'expiré')}`);
    if (d.clients.inactifs) lines.push(`   ⚪ ${plural(d.clients.inactifs, 'inactif')}`);
    lines.push(`   📨 À prévenir : ${d.clients.aPrevenir}`);
  } else {
    lines.push(`   ❌ ${d.clients.error}`);
  }

  lines.push('');
  lines.push(`🗄️ *Base Comptes* (${source}) — ${d.comptes.ok ? 'connectée ✅' : 'erreur ❌'}`);
  if (d.comptes.ok) {
    lines.push(`   🎬 ${plural(d.comptes.total, 'compte')} · 🪑 ${d.comptes.libres} place${d.comptes.libres > 1 ? 's' : ''} libre${d.comptes.libres > 1 ? 's' : ''}`);
    lines.push(`   🚨 À renouveler bientôt : ${d.comptes.bientot}`);
  } else {
    lines.push(`   ❌ ${d.comptes.error}`);
  }

  lines.push(LINE);
  if (d.problems.length) {
    lines.push('⚠️ *À vérifier*');
    for (const p of d.problems) lines.push(`   • ${p}`);
  } else {
    lines.push('✅ Aucun problème détecté');
  }
  return lines.join('\n');
}

// items: [{ nom, days, fin }]
function clientsList({ business, items, horizon }) {
  const lines = [`👥 *${business}* — Clients à surveiller`, `_Fin dans les ${horizon} prochains jours_`, LINE, ''];
  if (!items.length) {
    lines.push(`✨ Aucun abonnement ne finit dans les ${horizon} prochains jours.`);
    return lines.join('\n');
  }
  const MAX = 30;
  for (const it of items.slice(0, MAX)) {
    lines.push(`${urgency(it.days)} *${it.nom}* — ${when(it.days)} (${formatFrShort(it.fin)})`);
  }
  if (items.length > MAX) lines.push(`… et ${items.length - MAX} autres`);
  lines.push('');
  lines.push(`Total : *${items.length}*`);
  return lines.join('\n');
}

// items: [{ compte, days, fin, clients, libres }]
function comptesList({ business, items, note }) {
  const lines = [`🎬 *${business}* — Comptes Netflix`, LINE, ''];
  if (!items.length) {
    lines.push('Aucun compte dans la base.');
    return lines.join('\n');
  }
  for (const it of items) {
    lines.push(`${urgency(it.days)} *${it.compte}* — ${etat(it.days)} (${formatFrShort(it.fin)})`);
    lines.push(`   👥 ${it.clients.length ? it.clients.join(', ') : 'aucun client'}`);
    lines.push(`   🪑 ${it.libres} place${it.libres > 1 ? 's' : ''} libre${it.libres > 1 ? 's' : ''}`);
    lines.push('');
  }
  if (note) lines.push(`⚠️ ${note}`);
  return lines.join('\n').trim();
}

module.exports = {
  clientReminder, accountAlert, dailyStatus,
  menu, ping, unknownCommand, commandError, statusReport, clientsList, comptesList,
};
