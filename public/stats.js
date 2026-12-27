import { FACT, POPULATION } from './schema.js';
import { addDays, diffDays, eachDay, lastYear } from './dates.js';

const flat = (days) => [...days.values()].flat();
const zero = () => Object.fromEntries(FACT.map((c) => [c, 0]));
const add = (m, r, cols = FACT) => { for (const c of cols) m[c] += r[c]; return m; };
const total = (rows) => rows.reduce((m, r) => add(m, r), zero());
function groupBy(rows, col) {
  const g = new Map();
  for (const r of rows) { if (!g.has(r[col])) g.set(r[col], { name: r[col], ...zero() }); add(g.get(r[col]), r); }
  return [...g.values()].sort((a, b) => b.cnt - a.cnt);
}
const coverage = (days, from, to) => ({ have: days.size, want: diffDays(from, to) + 1 });

export async function overview(src, { from, to }) {
  const prev = { from: lastYear(from), to: lastYear(to) }, start = addDays(from, -6);
  const [wide, wideBefore, status, factor, place] = await Promise.all([src.days('sido', start, to), src.days('sido', addDays(prev.from, -6), prev.to),
    src.days('sidoStatus', from, to), src.days('factor', from, to), src.days('place', from, to)]);
  const days = new Map([...wide].filter(([d]) => d >= from)), before = new Map([...wideBefore].filter(([d]) => d >= prev.from)), cov = coverage(days, from, to), prevCov = coverage(before, prev.from, prev.to);
  // 양쪽 기간이 모두 온전할 때만 비교한다.
  const comparable = cov.have === cov.want && prevCov.have === prevCov.want;
  const smooth = (map, first, end) => {
    const sum = new Map([...map].map(([d, rows]) => [d, total(rows)])), list = eachDay(addDays(first, -6), end);
    return list.slice(6).map((ymd, i) => {
      const win = list.slice(i, i + 7).map((d) => sum.get(d));
      return { ymd, day: sum.get(ymd) ?? null, avg: win.every(Boolean) ? Object.fromEntries(FACT.map((c) => [c, win.reduce((a, r) => a + r[c], 0) / 7])) : null };
    });
  };
  const old = smooth(wideBefore, prev.from, prev.to);
  const daily = smooth(wide, from, to).map((d, i) => ({ ...d, prevAvg: old[i]?.avg ?? null, prevDay: old[i]?.day ?? null }));
  const last = [...status.keys()].sort().at(-1), cols = ['rcpt', 'prog', 'misreport', 'prank', 'selfext', 'done'];
  const top = (d, col) => { const rows = flat(d), t = groupBy(rows, col)[0]; return t ? { name: t.name, cnt: t.cnt, share: t.cnt / (total(rows).cnt || 1) } : null; };
  return { coverage: cov, current: total(flat(days)), previous: comparable ? total(flat(before)) : null, daily,
    status: last ? { ymd: last, ...status.get(last).reduce((m, r) => add(m, r, cols), Object.fromEntries(cols.map((c) => [c, 0]))) } : null,
    top: { sido: top(days, 'sido'), factor: top(factor, 'l1'), place: top(place, 'l1') } };
}

// 일별 자료를 주·월로 묶어 하루 평균을 낸다. 일부만 걸친 달도 비교할 수 있게 합계 대신 평균을 쓴다.
// 주는 마지막 날부터 거꾸로 7일씩 끊어 최근 주가 항상 온전하게 한다. 전년은 빠진 날이 없을 때만 낸다.
export function bin(daily, unit) {
  const groups = new Map(), n = daily.length;
  daily.forEach((d, i) => { const k = unit === 'month' ? d.ymd.slice(0, 6) : Math.floor((n - 1 - i) / 7); groups.has(k) ? groups.get(k).push(d) : groups.set(k, [d]); });
  const mean = (rows) => { const sum = total(rows); return Object.fromEntries(FACT.map((c) => [c, sum[c] / rows.length])); };
  return [...groups.values()].map((g) => {
    const now = g.map((d) => d.day).filter(Boolean), old = g.map((d) => d.prevDay).filter(Boolean);
    return { ymd: g[0].ymd, to: g.at(-1).ymd, sum: now.length ? total(now) : null, avg: now.length ? mean(now) : null, prevAvg: old.length === g.length ? mean(old) : null };
  });
}

export async function region(src, { from, to, sido }) {
  const [days, placeDays, stationDays] = await Promise.all(['sido', 'place', 'station'].map((ds) => src.days(ds, from, to)));
  const rows = new Map(groupBy(flat(days), 'sido').map((r) => [r.name, r]));
  const sidos = [...new Set([...Object.keys(POPULATION), ...rows.keys()])].map((name) => {
    const r = rows.get(name) ?? { name, ...zero() }, pop = POPULATION[name] ?? null;
    return { ...r, pop, rate: pop ? r.cnt / pop * 1e5 : null };
  });
  const all = flat(placeDays), here = sido ? all.filter((r) => r.sido === sido) : all;
  const share = (a) => { const t = total(a).cnt || 1; return groupBy(a, 'l1').map((r) => ({ ...r, share: r.cnt / t })); };
  const national = new Map(share(all).map((r) => [r.name, r.share]));
  const st = new Map();
  for (const r of flat(stationDays)) {
    if (sido && r.sido !== sido) continue;
    const k = `${r.sido}|${r.station}`;
    if (!st.has(k)) st.set(k, { sido: r.sido, name: r.station, rcpt: 0, misreport: 0, prank: 0 });
    add(st.get(k), r, ['rcpt', 'misreport', 'prank']);
  }
  return { coverage: coverage(days, from, to), sidos, stations: [...st.values()].sort((a, b) => b.rcpt - a.rcpt).slice(0, 10),
    places: share(here).map((r) => ({ ...r, nationalShare: national.get(r.name) ?? 0 })) };
}

export async function cause(src, { from, to }) {
  const keys = ['factor', 'spot', 'heat', 'first'], days = await Promise.all(keys.map((ds) => src.days(ds, from, to)));
  const out = { coverage: coverage(days[0], from, to) };
  keys.forEach((k, i) => {
    const rows = flat(days[i]);
    out[k] = groupBy(rows, 'l1').map((p) => ({ ...p, children: groupBy(rows.filter((r) => r.l1 === p.name && r.l2), 'l2') }));
  });
  return out;
}
