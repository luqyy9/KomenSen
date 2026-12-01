// All money is stored as whole sen (integers). Never use floats for stored amounts.
export const RM = (sen) => 'RM' + (sen / 100).toFixed(2);

export function toSen(rmString) {
  const n = parseFloat(String(rmString).replace(/[^0-9.]/g, ''));
  if (isNaN(n)) return 0;
  return Math.round(n * 100);
}

// Split `total` sen among `weights` (array of positive ints/floats).
// Round each share down; leftover sen go to the largest remainders.
// Ties are broken by position order (A, B, C ...).
export function splitByWeights(total, weights) {
  const n = weights.length;
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || n === 0) return weights.map(() => 0);
  const shares = weights.map((w) => Math.floor((total * w) / sum));
  let left = total - shares.reduce((a, b) => a + b, 0);
  const remainders = weights.map((w, i) => ({ i, r: (total * w) % sum }));
  remainders.sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; k < left; k++) shares[remainders[k % n].i] += 1;
  return shares;
}

export function splitEqual(total, n) {
  return splitByWeights(total, Array(n).fill(1));
}

// Days between two ISO dates, inclusive of start
export function daysInclusive(fromISO, toISO) {
  if (!fromISO || !toISO) return 0;
  const a = new Date(fromISO + 'T00:00:00');
  const b = new Date(toISO + 'T00:00:00');
  return Math.max(0, Math.round((b - a) / 86400000) + 1);
}

export function daysUntil(isoDate, todayISO) {
  if (!isoDate) return Infinity;
  const a = new Date(todayISO + 'T00:00:00');
  const b = new Date(isoDate + 'T00:00:00');
  return Math.round((b - a) / 86400000);
}

export function todayISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
