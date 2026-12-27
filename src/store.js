// 수집 결과를 공개용 JSON(public/data/<항목>/<YYYYMM>.json)으로 저장한다.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { COLS, decodeMonth, encodeMonth, mergeRows } from '../public/schema.js';

const write = (file, text) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(`${file}.tmp`, text); renameSync(`${file}.tmp`, file); };

export function openStore(dir) {
  const cache = new Map(), dirty = new Set();
  const fileOf = (id) => path.join(dir, `${id}.json`);
  const month = (ds, ym) => {
    const id = `${ds}/${ym}`;
    if (!cache.has(id)) cache.set(id, existsSync(fileOf(id)) ? decodeMonth(ds, JSON.parse(readFileSync(fileOf(id), 'utf8'))) : new Map());
    return cache.get(id);
  };
  const day = (ds, ymd) => month(ds, ymd.slice(0, 6)).get(ymd);
  return {
    day,
    // final: 발생 후 충분히 지나 다시 받을 필요가 없는 자료
    saveDay(ds, ymd, rows, final) {
      const merged = mergeRows(ds, rows), old = day(ds, ymd);
      if (!merged.length && !final) return;                         // 아직 집계 전일 수 있으니 다음에 다시 받는다
      const next = { final, rows: merged.length ? merged : old?.rows ?? [] }; // 빈 재조회로 기존 값을 지우지 않는다
      month(ds, ymd.slice(0, 6)).set(ymd, next);
      dirty.add(`${ds}/${ymd.slice(0, 6)}`);
    },
    flush() {
      for (const id of dirty) { const [ds, ym] = id.split('/'); write(fileOf(id), encodeMonth(ds, month(ds, ym))); }
      dirty.clear();
      const months = {};
      for (const ds of Object.keys(COLS)) {
        const d = path.join(dir, ds);
        months[ds] = existsSync(d) ? readdirSync(d).filter((f) => /^\d{6}\.json$/.test(f)).map((f) => f.slice(0, 6)).sort() : [];
      }
      const daysOf = (ym) => [...month('sido', ym)].filter(([, v]) => v.rows.length).map(([k]) => k).sort();
      const withData = months.sido.filter((ym) => daysOf(ym).length);
      if (withData.length) write(path.join(dir, 'index.json'), `${JSON.stringify({ min: daysOf(withData[0])[0], max: daysOf(withData.at(-1)).at(-1), months })}\n`);
    },
  };
}
