import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { DATA_DIR, DATASETS, loadEnv } from './config.js';
import { openStore } from './store.js';
import { ApiError, fetchDataset, toRows } from './api.js';
import { addDays, diffDays, eachDay, todayKst } from '../public/dates.js';

const SETTLE_DAYS = 14;   // 조사 진행 중인 최근 자료는 바뀔 수 있어 매번 다시 받는다

export function pendingJobs(store, from, to) {
  const jobs = [];
  for (const ymd of eachDay(from, to).reverse()) {        // 최신일부터: 중간에 멈춰도 바로 쓸 수 있다
    for (const ds of Object.keys(DATASETS)) if (!store.day(ds, ymd)?.final) jobs.push({ ds, ymd });
  }
  return jobs;
}

export async function collect(store, { key, from, to, today = todayKst(), maxCalls = 9500, base, retryMs = 1000, log = console.log }) {
  const jobs = pendingJobs(store, from, to);
  const failures = {};
  let calls = 0, done = 0, failed = 0, stop = null, next = 0;
  log(`수집할 항목 ${jobs.length.toLocaleString()}건 (${from} ~ ${to})`);
  const worker = async () => {
    while (!stop && next < jobs.length) {
      if (calls >= maxCalls) { stop = `호출 ${maxCalls.toLocaleString()}회에 도달해 멈췄습니다. 다음 실행 때 이어집니다.`; return; }
      const { ds, ymd } = jobs[next++];
      if (failures[ds] >= 5) { failed++; continue; }
      for (let attempt = 1; ; attempt++) {
        try {
          const items = await fetchDataset({ ds, ymd, key, base, onCall: () => { calls++; } });
          store.saveDay(ds, ymd, toRows(ds, ymd, items), diffDays(ymd, today) >= SETTLE_DAYS);
          failures[ds] = 0; done++;
          break;
        } catch (e) {
          if (!(e instanceof ApiError)) throw e;
          if (e.fatal) { stop = e.message; return; }
          if (attempt < 3) { await sleep(retryMs * attempt); continue; }
          failed++; failures[ds] = (failures[ds] ?? 0) + 1;
          log(`실패 ${DATASETS[ds].label} ${ymd}: ${e.message}${failures[ds] === 5 ? ' → 연속 실패로 이번 실행에서 제외' : ''}`);
          break;
        }
      }
      if (done && done % 400 === 0) { store.flush(); log(`${done.toLocaleString()}/${jobs.length.toLocaleString()} 완료 (현재 ${ymd})`); }
    }
  };
  try { await Promise.all([worker(), worker(), worker()]); } finally { store.flush(); }
  return { calls, done, failed, remaining: jobs.length - done, stop };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  loadEnv();
  const key = process.env.DATA_GO_KR_KEY?.trim();
  if (!key) { console.error('인증키가 없습니다. GitHub에서는 Secrets의 DATA_GO_KR_KEY, 내 PC에서는 .env 파일에 넣어 주세요.'); process.exit(1); }
  const days = Number(process.env.COLLECT_DAYS || 731), maxCalls = Number(process.env.MAX_CALLS || 9500);
  if (!Number.isInteger(days) || days < 1 || !(maxCalls > 0)) { console.error('COLLECT_DAYS 또는 MAX_CALLS 값이 올바르지 않습니다.'); process.exit(1); }
  const to = addDays(todayKst(), -1);
  const r = await collect(openStore(DATA_DIR), { key, from: addDays(to, 1 - days), to, maxCalls });
  if (r.stop) console.log(r.stop);
  console.log(`완료 ${r.done.toLocaleString()}건, 실패 ${r.failed}건, 남음 ${r.remaining.toLocaleString()}건 (호출 ${r.calls.toLocaleString()}회)`);
  if (r.failed || (r.stop && !r.done)) process.exitCode = 1;
}
