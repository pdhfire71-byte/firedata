const DAY = 86400000;
const toDate = (ymd) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)));
const fmt = (d) => d.toISOString().slice(0, 10).replaceAll('-', '');

export const isYmd = (s) => /^\d{8}$/.test(s ?? '') && !Number.isNaN(+toDate(s)) && fmt(toDate(s)) === s;
export const addDays = (ymd, n) => fmt(new Date(+toDate(ymd) + n * DAY));
export const diffDays = (from, to) => Math.round((toDate(to) - toDate(from)) / DAY);
export const todayKst = (now = Date.now()) => fmt(new Date(now + 9 * 3600000));

export function lastYear(ymd) {
  const y = String(+ymd.slice(0, 4) - 1);
  return y + (ymd.slice(4) === '0229' ? '0228' : ymd.slice(4));
}
export function eachDay(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
