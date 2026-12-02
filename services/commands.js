// Commandes du propriétaire: menu, statut, clients, comptes, ping.
// Les autres personnes (clients inclus) sont ignorées: aucune réponse.
const messages = require('../messages');
const { todayInTz, daysBetween, formatFrShort, nowStamp } = require('../utils/dates');
const { normalize, cleanPhone } = require('../utils/text');

const COMMANDS = {
  menu: ['menu', 'aide', 'help'],
  statut: ['statut', 'status', 'etat'],
  clients: ['clients'],
  comptes: ['comptes'],
  ping: ['ping'],
};

const SOON_DAYS = 7; // horizon de la commande "clients"

// "menu", "!menu", "/Menu" -> { name: 'menu' }. Texte normal -> { name: null } (ignoré).
function parseCommand(text) {
  const t = String(text === undefined || text === null ? '' : text).trim();
  if (!t || t.length > 30) return { name: null };
  const explicit = /^[!\/]/.test(t);
  const body = t.replace(/^[!\/]+/, '');
  const single = !/\s/.test(body);
  const word = normalize(body.split(/\s+/)[0]);
  if (single) {
    for (const [name, aliases] of Object.entries(COMMANDS)) {
      if (aliases.includes(word)) return { name };
    }
  }
  return { name: explicit ? 'unknown' : null };
}

function isInactive(c, config) {
  return config.INACTIVE_STATUSES.includes(normalize(c.statut));
}

function clientStats(clients, today, config) {
  const s = {
    total: 0, actifs: 0, expires: 0, inactifs: 0,
    invalidDates: 0, invalidPhones: 0, aPrevenir: 0, withCompte: 0, soon: [],
  };
  for (const c of clients) {
    if (!c.nom && !c.numero && !c.finRaw) continue;
    s.total += 1;
    if (c.compte) s.withCompte += 1;
    if (isInactive(c, config)) { s.inactifs += 1; continue; }
    if (!c.fin) { s.invalidDates += 1; continue; }
    const days = daysBetween(today, c.fin);
    if (days < 0) { s.expires += 1; continue; }
    s.actifs += 1;
    if (!cleanPhone(c.numero)) s.invalidPhones += 1;
    if (days <= config.DAYS_BEFORE_CLIENT && c.notifie !== c.fin) s.aPrevenir += 1;
    if (days <= SOON_DAYS) s.soon.push({ nom: c.nom || `ligne ${c.row}`, days, fin: c.fin });
  }
  s.soon.sort((a, b) => a.days - b.days);
  return s;
}

function comptesStats(comptes, clients, today, config) {
  const out = { items: [], total: 0, libres: 0, bientot: 0, invalidDates: 0 };
  for (const a of comptes) {
    if (!a.compte) continue;
    out.total += 1;
    if (!a.fin) { out.invalidDates += 1; continue; }
    const days = daysBetween(today, a.fin);
    const touched = clients.filter(
      (c) =>
        c.compte &&
        normalize(c.compte) === normalize(a.compte) &&
        !isInactive(c, config) &&
        c.fin &&
        daysBetween(today, c.fin) >= 0
    );
    const libres = Math.max(0, config.PROFILES_PER_ACCOUNT - touched.length);
    if (days >= 0) out.libres += libres;
    if (days <= config.DAYS_BEFORE_ACCOUNT && days >= -3) out.bientot += 1;
    out.items.push({
      compte: a.compte,
      days,
      fin: a.fin,
      clients: touched.map((c) => c.nom || `ligne ${c.row}`),
      libres,
    });
  }
  out.items.sort((x, y) => x.days - y.days);
  return out;
}

function uptimeText(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h >= 24) return `${Math.floor(h / 24)} j ${h % 24} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}

function lastJobText(lastJob, tz) {
  if (!lastJob) return 'pas encore exécuté';
  if (lastJob.at) {
    const st = nowStamp(tz, lastJob.at);
    return `${formatFrShort(st.date)} à ${st.time.slice(0, 5)} ${lastJob.done ? '✅' : '⏳ incomplet'}`;
  }
  if (lastJob.dateYmd) return `${formatFrShort(lastJob.dateYmd)} ✅`;
  return 'pas encore exécuté';
}

function shortError(e) {
  return String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 140);
}

/**
 * getBotInfo() -> { waReady, uptimeSec, lastJob: { at?:Date, dateYmd?:string, done:boolean } | null }
 * Retourne une fonction handle({ from, text, now }) -> texte de réponse ou null (ignorer).
 */
function createCommandHandler({ store, config, log, getBotInfo }) {
  const ownerPhone = cleanPhone(config.OWNER_NUMBER);
  const business = config.BUSINESS_NAME;

  async function statut(today) {
    const info = getBotInfo();
    const problems = [];
    let clients = [];
    let comptes = [];

    const clientsInfo = { ok: false, error: '' };
    try {
      clients = await store.loadClients();
      const st = clientStats(clients, today, config);
      Object.assign(clientsInfo, { ok: true, total: st.total, actifs: st.actifs, expires: st.expires, inactifs: st.inactifs, aPrevenir: st.aPrevenir });
      if (st.invalidDates) problems.push(`${st.invalidDates} date(s) de fin illisible(s) dans les clients`);
      if (st.invalidPhones) problems.push(`${st.invalidPhones} numéro(s) invalide(s) chez des clients actifs`);
      if (st.total > 0 && st.withCompte === 0) problems.push('Colonne "Compte" vide dans la base Clients');
    } catch (e) {
      clientsInfo.error = shortError(e);
      problems.push('Base Clients illisible');
    }

    const comptesInfo = { ok: false, error: '' };
    try {
      comptes = await store.loadComptes();
      const st = comptesStats(comptes, clients, today, config);
      Object.assign(comptesInfo, { ok: true, total: st.total, libres: st.libres, bientot: st.bientot });
      if (st.invalidDates) problems.push(`${st.invalidDates} date(s) de fin illisible(s) dans les comptes`);
    } catch (e) {
      comptesInfo.error = shortError(e);
      problems.push('Base Comptes illisible');
    }

    if (!info.waReady) problems.push('WhatsApp non connecté');

    return messages.statusReport({
      business,
      demo: !!config.DEMO,
      waReady: info.waReady,
      uptimeText: uptimeText(info.uptimeSec),
      lastJobText: lastJobText(info.lastJob, config.TIMEZONE),
      clients: clientsInfo,
      comptes: comptesInfo,
      problems,
    });
  }

  async function clientsCmd(today) {
    const clients = await store.loadClients();
    const st = clientStats(clients, today, config);
    return messages.clientsList({ business, items: st.soon, horizon: SOON_DAYS });
  }

  async function comptesCmd(today) {
    const comptes = await store.loadComptes();
    let clients = [];
    let note = '';
    try {
      clients = await store.loadClients();
      if (clients.length && !clients.some((c) => c.compte)) {
        note = 'Colonne "Compte" vide dans la base Clients: clients et places libres non calculables.';
      }
    } catch (e) {
      note = 'Base Clients illisible: liste des clients indisponible.';
    }
    const st = comptesStats(comptes, clients, today, config);
    return messages.comptesList({ business, items: st.items, note });
  }

  return async function handle({ from, text, now = new Date() }) {
    if (!ownerPhone || from !== ownerPhone) return null; // réservé au propriétaire
    const { name } = parseCommand(text);
    if (!name) return null;

    const today = todayInTz(config.TIMEZONE, now);
    try {
      log.info(`Commande reçue du propriétaire: ${name}`);
      switch (name) {
        case 'menu': return messages.menu({ business });
        case 'ping': return messages.ping();
        case 'statut': return await statut(today);
        case 'clients': return await clientsCmd(today);
        case 'comptes': return await comptesCmd(today);
        default: return messages.unknownCommand();
      }
    } catch (e) {
      log.error(`Commande ${name}: ${e.message}`);
      return messages.commandError(shortError(e));
    }
  };
}

module.exports = { createCommandHandler, parseCommand, clientStats, comptesStats };
