// Horloge: décide quand lancer le travail quotidien, le contrôle de santé et le redémarrage nocturne.
const fs = require('fs');
const cron = require('node-cron');
const config = require('../config');
const log = require('./logger');
const { todayInTz, hourInTz } = require('../utils/dates');

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(config.STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function saveState(state) {
  try {
    fs.writeFileSync(config.STATE_FILE, JSON.stringify(state));
  } catch (e) {
    log.warn(`state.json non écrit: ${e.message}`);
  }
}

function start({ runJob, healthCheck, recycle }) {
  const tz = config.TIMEZONE;
  const state = loadState();
  let running = false;

  // Toutes les 10 minutes: si l'heure d'envoi est passée et que le travail du jour
  // n'est pas fait, on le lance. Cela rattrape aussi un redémarrage ou une panne.
  async function tick() {
    if (running) return;
    const today = todayInTz(tz);
    if (hourInTz(tz) < config.SEND_HOUR) return;
    if (state.lastRunDate === today) return;

    running = true;
    try {
      const result = await runJob();
      if (result && result.done) {
        if (!config.DRY_RUN) {
          state.lastRunDate = today;
          saveState(state);
        }
      }
    } catch (e) {
      log.error(`Travail quotidien: erreur inattendue (${e.stack || e.message})`);
    } finally {
      running = false;
      await log.flush();
    }
  }

  cron.schedule('*/10 * * * *', () => { tick().catch(() => {}).then(() => log.flush()); }, { timezone: tz });
  cron.schedule('*/5 * * * *', () => { healthCheck().catch(() => {}); }, { timezone: tz });
  cron.schedule(config.RECYCLE_CRON, () => {
    if (running) return;
    recycle().catch((e) => log.error(`Redémarrage nocturne: ${e.message}`));
  }, { timezone: tz });

  log.info(`Horloge active (fuseau ${tz}, envoi à partir de ${config.SEND_HOUR}h)`);
  // Premier contrôle peu après le démarrage
  setTimeout(() => { tick().catch(() => {}); }, 60 * 1000);
}

module.exports = { start };
