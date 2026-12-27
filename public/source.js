// 자료 읽기. 필요한 달의 파일만 내려받고 다시 쓴다.
// source = { sample, min, max, days(ds, from, to) → Map(YYYYMMDD → 행 목록) }
import { decodeMonth } from './schema.js';

const slice = (map, from, to) => new Map([...map].filter(([d, v]) => d >= from && d <= to && v.rows.length).map(([d, v]) => [d, v.rows]));

export function fileSource(index, getJson) {
  const cache = new Map();
  const month = (ds, ym) => {
    const id = `${ds}/${ym}`;
    if (!cache.has(id)) {
      const p = getJson(`data/${id}.json`).then((j) => decodeMonth(ds, j));
      p.catch(() => cache.delete(id));   // 실패는 기억하지 않아 다시 시도할 수 있다
      cache.set(id, p);
    }
    return cache.get(id);
  };
  return { sample: false, min: index.min, max: index.max, async days(ds, from, to) {
    const months = (index.months[ds] ?? []).filter((m) => m >= from.slice(0, 6) && m <= to.slice(0, 6));
    const parts = await Promise.all(months.map((m) => month(ds, m)));
    return new Map(parts.flatMap((p) => [...slice(p, from, to)]));
  } };
}
export function memorySource(data) {
  const keys = [...data.sido.keys()].sort();
  return { sample: true, min: keys[0], max: keys.at(-1), days: async (ds, from, to) => slice(data[ds], from, to) };
}

async function getJson(url) {
  let r;
  try { r = await fetch(url); } catch { throw new Error('자료를 내려받지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.'); }
  if (!r.ok) throw Object.assign(new Error('자료를 내려받지 못했습니다. 잠시 후 새로고침해 주세요.'), { status: r.status });
  return r.json();
}
export async function openSource() {
  try { return fileSource(await getJson('data/index.json'), getJson); }
  catch (e) {
    if (e.status !== 404) throw e;
    // 가상 데이터는 개발용 미리보기에서만 보여준다
    if (!['localhost', '127.0.0.1'].includes(location.hostname)) throw new Error('자료를 준비하고 있습니다. 첫 수집이 끝나면 통계가 표시됩니다.');
    return memorySource((await import('./sample.js')).buildSample());
  }
}
