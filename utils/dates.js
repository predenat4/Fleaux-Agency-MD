// Toutes les dates sont traitées comme des JOURS de calendrier (AAAA-MM-JJ)
// dans le fuseau du business, donc pas de problème d'heure d'été ni d'heure du serveur.

const MONTHS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];

const MONTHS_SHORT = [
  'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin',
  'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.',
];

function pad(n) {
  return String(n).padStart(2, '0');
}

function partsInTz(timeZone, now) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  });
  const out = {};
  for (const p of fmt.formatToParts(now)) out[p.type] = p.value;
  return out;
}

// Date d'aujourd'hui dans le fuseau, format AAAA-MM-JJ
function todayInTz(timeZone, now = new Date()) {
  const p = partsInTz(timeZone, now);
  return `${p.year}-${p.month}-${p.day}`;
}

// Heure actuelle (0-23) dans le fuseau
function hourInTz(timeZone, now = new Date()) {
  const p = partsInTz(timeZone, now);
  return parseInt(p.hour, 10) % 24;
}

function isRealDate(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// Convertit ce que Google Sheets renvoie (nombre de série, "2026-12-20", "20/12/2026")
// en AAAA-MM-JJ. Retourne null si la date est illisible.
function parseSheetDate(value) {
  if (value === undefined || value === null || value === '') return null;

  if (typeof value === 'number') {
    if (!isFinite(value) || value < 1 || value > 80000) return null;
    const ms = Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000;
    const dt = new Date(ms);
    return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  }

  const s = String(value).trim();

  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (m) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    return isRealDate(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }

  // Format jour/mois/année (usage français)
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (m) {
    const [d, mo, y] = [+m[1], +m[2], +m[3]];
    return isRealDate(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }

  return null;
}

function toUtcDay(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

// Nombre de jours entre deux dates AAAA-MM-JJ (positif si "to" est après "from")
function daysBetween(fromYmd, toYmd) {
  return Math.round((toUtcDay(toYmd) - toUtcDay(fromYmd)) / 86400000);
}

// 2026-12-22 -> "22 décembre 2026"
function formatFr(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

// 2026-12-22 -> "22 déc."
function formatFrShort(ymd) {
  const [, m, d] = ymd.split('-').map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]}`;
}

// Ajoute n jours (négatif possible) à une date AAAA-MM-JJ
function addDays(ymd, n) {
  const dt = new Date(toUtcDay(ymd) + n * 86400000);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

// Date et heure locales pour les Logs
function nowStamp(timeZone, now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  });
  const o = {};
  for (const p of fmt.formatToParts(now)) o[p.type] = p.value;
  return { date: `${o.year}-${o.month}-${o.day}`, time: `${o.hour === '24' ? '00' : o.hour}:${o.minute}:${o.second}` };
}

module.exports = {
  todayInTz, hourInTz, parseSheetDate, daysBetween, formatFr, formatFrShort, addDays, nowStamp,
};
