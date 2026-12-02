// Logs: affichés dans la console tout de suite, et envoyés dans l'onglet "Logs"
// du Sheet par paquets (flush) pour ne pas surcharger l'API Google.
const buffer = [];
let sink = null;

function setSink(fn) {
  sink = fn;
}

function push(level, message) {
  console.log(`[${new Date().toISOString()}] ${level} ${message}`);
  buffer.push({ level, message, at: new Date() });
  if (buffer.length > 500) buffer.splice(0, buffer.length - 500);
}

async function flush() {
  if (!sink || buffer.length === 0) return;
  const rows = buffer.splice(0, buffer.length);
  try {
    await sink(rows);
  } catch (e) {
    console.error(`[logger] Logs non écrits dans le Sheet: ${e.message}`);
  }
}

module.exports = {
  setSink,
  flush,
  info: (m) => push('INFO', m),
  warn: (m) => push('WARN', m),
  error: (m) => push('ERREUR', m),
};
