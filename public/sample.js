// 내 PC에서 화면을 확인하기 위한 가상 데이터. 공개된 사이트에서는 쓰지 않는다. 실제 통계가 아니며 메모리에만 만든다.
import { COLS, mergeRows, POPULATION } from './schema.js';
import { addDays, eachDay, todayKst } from './dates.js';

const W = {
  factor: { 부주의: [48, ['담배꽁초', '음식물 조리중', '쓰레기 소각', '불씨 방치', '용접·절단']], '전기적 요인': [27, ['미확인 단락', '접촉 불량', '절연 열화', '과부하/과전류']],
    '기계적 요인': [10, ['과열/과부하', '노후', '정비 불량']], 미상: [9, ['미상']], '화학적 요인': [2, ['화학반응', '자연발화']], '방화 의심': [2, ['방화 의심']], '교통사고': [1, ['교통사고']], '가스누출(폭발)': [1, ['가스누출']] },
  spot: { 주거: [28, ['단독주택', '공동주택', '기타주택']], 비주거: [38, ['산업시설', '생활서비스', '판매/업무시설', '기타건축물']], '자동차/철도차량': [12, ['자동차', '농업기계']], 임야: [5, ['산불', '들불']], 기타: [17, ['기타', '야외']] },
  heat: { '작동기기': [42, ['전기적 아크(단락)', '기기 전도/복사열']], '담배불/라이터불': [17, ['담뱃불', '라이터불']], '불꽃/불티': [18, ['불꽃/스파크', '모닥불/연탄/숯']], '마찰/전도/복사': [6, ['마찰열']], 미상: [12, ['미상']], 기타: [5, ['기타']] },
  first: { '전기/전자': [24, ['전선피복', '전기기기 기판']], '종이/목재/건초': [22, ['나무', '종이', '풀/나뭇잎']], '합성수지': [13, ['플라스틱', '스티로폼']], 식품: [11, ['튀김유', '음식물']], '쓰레기류': [10, ['쓰레기']], '침구/직물류': [6, ['이불', '의류']], '위험물 등': [4, ['휘발유', '윤활유']], 미상: [10, ['미상']] },
  place: { 단독주택: 15, 공동주택: 13, 음식점: 8, 공장: 9, 창고: 6, 자동차: 12, 야외: 13, 산림: 4, 축사: 3, 기타: 17 },
};

export function buildSample(days = 800) {
  let seed = 20260101;
  const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (entries, sum) => { let x = rnd() * sum; for (const [k, w] of entries) if ((x -= w) < 0) return k; return entries.at(-1)[0]; };
  const prep = (o) => { const e = Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]); return [e, e.reduce((a, [, w]) => a + w, 0)]; };
  const dist = Object.fromEntries(Object.entries(W).map(([k, v]) => [k, prep(v)]));
  const rural = { 강원: 1.5, 충북: 1.4, 충남: 1.6, 전북: 1.5, 전남광주: 1.5, 경북: 1.5, 경남: 1.3, 제주: 1.3 };
  const sido = prep(Object.fromEntries(Object.entries(POPULATION).map(([k, p]) => [k, p * (rural[k] ?? 0.85)])));
  const season = [1.3, 1.3, 1.4, 1.2, 0.95, 0.85, 0.85, 0.85, 0.75, 0.85, 0.95, 1.15];

  const data = Object.fromEntries(Object.keys(COLS).map((ds) => [ds, new Map()]));
  const end = addDays(todayKst(), -1);
  for (const ymd of eachDay(addDays(end, 1 - days), end)) {
    const n = Math.round(100 * season[+ymd.slice(4, 6) - 1] * (0.75 + rnd() * 0.5));
    const out = Object.fromEntries(Object.keys(COLS).map((k) => [k, []]));
    for (let i = 0; i < n; i++) {
      const s = pick(...sido), place = pick(...dist.place), home = place.includes('주택');
      const m = { cnt: 1, dead: rnd() < (home ? 0.018 : 0.004) ? 1 : 0, injured: rnd() < (home ? 0.09 : 0.04) ? 1 : 0, dmg: Math.round(Math.exp(rnd() * 7 + 3)) * (place === '공장' ? 4 : 1) };
      out.sido.push({ sido: s, ...m });
      out.place.push({ sido: s, l1: place, ...m });
      for (const ds of ['factor', 'spot', 'heat', 'first']) {
        const l1 = pick(...dist[ds]), subs = W[ds][l1][1];
        out[ds].push({ l1, l2: subs[Math.floor(rnd() ** 1.6 * subs.length)], ...m });
      }
      const st = { rcpt: 3, prog: 0, misreport: 1, prank: rnd() < 0.02 ? 1 : 0, selfext: rnd() < 0.4 ? 1 : 0, done: 0 };
      st.done = st.rcpt - st.misreport - st.prank - st.selfext;
      out.sidoStatus.push({ sido: s, ...st });
      out.station.push({ sido: s, station: `예시 ${s} ${1 + Math.floor(rnd() ** 1.5 * 8)}소방서`, ...st });
    }
    for (const ds of Object.keys(COLS)) data[ds].set(ymd, { final: true, rows: mergeRows(ds, out[ds]) });
  }
  return data;
}
