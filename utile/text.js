// Met un texte en forme comparable: sans accents, minuscules, sans espaces ni symboles.
function normalize(value) {
  return String(value === undefined || value === null ? '' : value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

// Nettoie un numéro: garde les chiffres, ajoute 509 si le numéro a 8 chiffres.
// Retourne null si le numéro est inutilisable.
function cleanPhone(raw) {
  let digits = String(raw === undefined || raw === null ? '' : raw).replace(/\D/g, '');
  if (digits.length === 8) digits = '509' + digits;
  if (!/^\d{10,15}$/.test(digits)) return null;
  return digits;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { normalize, cleanPhone, sleep };
