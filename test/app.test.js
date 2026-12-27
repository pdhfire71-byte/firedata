import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { DATASETS, normalizeSido } from '../src/config.js';
import { openStore } from '../src/store.js';
import { ApiError, fetchDay, parseBody, toRows } from '../src/api.js';
import { collect, pendingJobs } from '../src/collect.js';
import { COLS, POPULATION } from '../public/schema.js';
import { fileSource, memorySource } from '../public/source.js';
import { buildSample } from '../public/sample.js';
import { cause, overview, region } from '../public/stats.js';
import { addDays, eachDay, isYmd, lastYear, todayKst } from '../public/dates.js';
import { arcPoints, LABELS, RINGS, shape } from '../public/map.js';

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'fd-'));
const read = (dir) => async (url) => JSON.parse(readFileSync(path.join(dir, url.replace(/^data\//, '')), 'utf8'));
const open = async (dir) => fileSource(await read(dir)('data/index.json'), read(dir));
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));
const f = (sido, cnt, o = {}) => ({ sido, cnt, dead: 0, injured: 0, dmg: 0, ...o });
const wrap = (item, total) => JSON.stringify({ header: { resultCode: '00' }, body: { totalCount: total, items: { item } } });

test('시도명 정규화', () => {
  for (const [a, b] of [['광주광역시', '전남광주'], ['전라남도', '전남광주'], ['전남광주통합특별시', '전남광주'], ['강원도', '강원'],
    ['전북특별자치도', '전북'], ['경상남도', '경남'], ['창원소방본부', '경남'], ['서울소방재난본부', '서울'], ['화성', '화성'], [null, '전남광주']]) assert.equal(normalizeSido(a), b);
  assert.equal(Object.keys(POPULATION).length, 16);
  assert.equal(Object.values(POPULATION).reduce((a, b) => a + b), 51064455); // 행안부 전국 합계와 일치
});
test('날짜', () => {
  assert.equal(lastYear('20240229'), '20230228'); assert.equal(isYmd('20260230'), false);
  assert.equal(addDays('20251231', 1), '20260101'); assert.equal(todayKst(Date.UTC(2026, 0, 1, 15)), '20260102');
});
test('응답 해석과 오류', () => {
  assert.deepEqual(parseBody(200, wrap({ ocrn_mnb: 3 }, 1)), [{ OCRN_MNB: 3 }]);
  assert.deepEqual(parseBody(200, '{"body":{"totalCount":0,"items":""}}'), []);
  assert.throws(() => parseBody(200, '<a><returnReasonCode>22</returnReasonCode></a>'), (e) => e.fatal && /한도/.test(e.message));
  assert.throws(() => parseBody(401, 'Unauthorized'), (e) => e.fatal);
  assert.throws(() => parseBody(500, 'x'), (e) => e instanceof ApiError && !e.fatal);
});
test('행 변환: 접미어 탐색, 합계 행 제외, 날짜 불일치 거부', () => {
  const r = toRows('heat', '20260101', [{ OCRN_YMD: '20260101', X_LCLS_CD: '1', X_LCLS_NM: '담뱃불', X_SCLSF_NM: '기타', OCRN_MNB: '1,002', VCTM_PERCNT: 1, INJRDPR_PERCNT: 0, PRPT_DMG_SBTT_AMT: 0 }]);
  assert.deepEqual([r[0].l1, r[0].l2, r[0].cnt, r[0].dead], ['담뱃불', '기타', 1002, 1]);
  assert.throws(() => toRows('sido', '20260101', [{ SIDO_NM: '서울', OCRN_MNB: 1 }]), /필요한 숫자 항목/);
  assert.equal(toRows('sido', '20260101', [{ SIDO_NM: '합계', OCRN_MNB: 5 }]).length, 0);
  assert.throws(() => toRows('sido', '20260101', [{ OCRN_YMD: '20250101', SIDO_NM: '서울' }]), /자료가 왔습니다/);
});
test('저장: 병합, 재수집 교체, 빈 재조회 보존, 다시 열기', () => {
  const dir = tmp(), s = openStore(dir), q = (x = s) => x.day('sido', '20260101')?.rows[0].cnt;
  s.saveDay('sido', '20260101', [], false); assert.equal(q(), undefined);
  s.saveDay('sido', '20260101', [f('전남광주', 2), f('전남광주', 3)], false); assert.equal(q(), 5);
  s.saveDay('sido', '20260101', [], true); assert.equal(q(), 5);
  s.saveDay('sido', '20260101', [f('전남광주', 7, { dmg: 9 })], true);
  s.flush();
  const again = openStore(dir);
  assert.deepEqual(again.day('sido', '20260101'), { final: true, rows: [{ sido: '전남광주', cnt: 7, dead: 0, injured: 0, dmg: 9 }] });
  const before = readFileSync(path.join(dir, 'sido/202601.json'), 'utf8');
  again.saveDay('sido', '20260101', [f('전남광주', 7, { dmg: 9 })], true); again.flush();
  assert.equal(readFileSync(path.join(dir, 'sido/202601.json'), 'utf8'), before); // 같은 자료면 파일이 바뀌지 않는다
});
test('집계: 비교 가능 조건, 7일 평균, 인구 대비, 원인 묶음', async () => {
  const dir = tmp(), s = openStore(dir);
  for (const d of eachDay('20260101', '20260110')) s.saveDay('sido', d, [f('서울', 10, { dead: 1 })], true);
  s.flush();
  let src = await open(dir), o = await overview(src, { from: '20260107', to: '20260110' });
  assert.deepEqual([src.min, src.max], ['20260101', '20260110']);
  assert.equal(o.current.cnt, 40); assert.equal(o.previous, null); assert.equal(o.daily[0].avg.cnt, 10); assert.equal(o.daily[0].prevAvg, null); assert.equal(o.status, null);
  assert.equal((await overview(src, { from: '20260101', to: '20260110' })).daily[0].avg, null);
  assert.equal((await region(src, { from: '20260101', to: '20260110' })).sidos.find((x) => x.name === '서울').rate, 100 / POPULATION.서울 * 1e5);
  for (const d of eachDay('20250107', '20250110')) s.saveDay('sido', d, [f('서울', 5)], true);
  const c = { dead: 0, injured: 0, dmg: 0 };
  s.saveDay('factor', '20260101', [{ l1: '부주의', l2: '담배', cnt: 2, ...c }, { l1: '부주의', l2: '조리', cnt: 1, ...c }], true);
  s.flush(); src = await open(dir);
  assert.equal((await overview(src, { from: '20260107', to: '20260110' })).previous.cnt, 20);
  const [g] = (await cause(src, { from: '20260101', to: '20260101' })).factor;
  assert.equal(g.cnt, 3); assert.equal(g.children.length, 2);
});
test('예시 데이터: 모든 분류의 합계가 일치하고 지역 선택이 반영된다', async () => {
  const src = memorySource(buildSample(40)), p = { from: src.min, to: src.max };
  const n = (await overview(src, p)).current.cnt, c = await cause(src, p), sum = (a) => a.reduce((t, r) => t + r.cnt, 0);
  for (const k of ['factor', 'spot', 'heat', 'first']) assert.equal(sum(c[k]), n);
  const all = await region(src, p), one = await region(src, { ...p, sido: '강원' });
  assert.equal(sum(all.places), n);
  assert.equal(sum(one.places), all.sidos.find((x) => x.name === '강원').cnt);
  assert.ok(one.stations.every((x) => x.sido === '강원'));
});
const mockApi = () => http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x'), page = +u.searchParams.get('pageNo'), size = +u.searchParams.get('numOfRows');
  if (u.searchParams.get('ServiceKey') !== 'abc+/=') { s.statusCode = 401; return s.end('Unauthorized'); }
  // 실제 응답처럼: totalCount 없음, 시도명 null, 시도별 통계는 두 기능에 나뉨
  const base = { OCRN_YMD: u.searchParams.get('ocrn_ymd'), FIRE_RCPT_MNB: 1, FIRE_PROG_MNB: 0, FLSRP_PRCS_MNB: 0, FALS_DCLR_MNB: 0, SLF_EXTSH_MNB: 0, STN_END_MNB: 1 };
  const damage = u.pathname.endsWith('getOcBysidoFireOcrnPcnd'), people = u.pathname.endsWith('getOcBysidoFpcnd');
  const rows = [['광주광역시', 1], [null, 2]].map(([SIDO_NM, OCRN_MNB]) => ({ ...base, SIDO_NM, OCRN_MNB, ...(damage ? {} : { VCTM_PERCNT: 1, INJRDPR_PERCNT: 0 }), ...(people ? {} : { PRPT_DMG_SBTT_AMT: 50 }) }));
  s.end(JSON.stringify({ header: { resultCode: '00' }, body: { items: { item: rows.slice((page - 1) * size, page * size) } } }));
});
test('수집: 페이지 처리, 키 인코딩, 호출 한도와 이어받기, 확정 규칙', async (t) => {
  const s = mockApi(), base = await listen(s); t.after(() => s.close());
  assert.equal((await fetchDay({ op: 'x', ymd: '20260101', key: 'abc%2B%2F%3D', base, pageSize: 1 })).length, 2);
  const dir = tmp(), opt = { key: 'abc+/=', from: '20260101', to: '20260102', today: '20260301', base, log: () => {}, retryMs: 1 };
  const a = await collect(openStore(dir), { ...opt, maxCalls: 6 });
  assert.match(a.stop, /이어집니다/); assert.ok(a.remaining > 0);
  const b = await collect(openStore(dir), opt);
  assert.equal(b.remaining, 0); assert.equal(b.done, a.remaining);
  const src = await open(dir), days = await src.days('sido', '20260101', '20260102');
  assert.deepEqual([...days.values()].map((r) => [r.length, r[0].sido, r[0].cnt, r[0].dead, r[0].dmg]), [[1, '전남광주', 3, 2, 100], [1, '전남광주', 3, 2, 100]]);
  assert.equal(pendingJobs(openStore(dir), opt.from, opt.to).length, 0);
  const recent = tmp();
  await collect(openStore(recent), { ...opt, today: '20260105' });
  assert.equal(pendingJobs(openStore(recent), opt.from, opt.to).length, 2 * Object.keys(DATASETS).length); // 14일 이내는 다시 받는다
  const empty = tmp(), bad = await collect(openStore(empty), { ...opt, key: 'SECRETKEY' });
  assert.match(bad.stop, /인증키/); assert.ok(!bad.stop.includes('SECRETKEY')); assert.ok(!existsSync(path.join(empty, 'index.json')));
});
test('수집 항목과 저장 형식이 일치한다', () => assert.deepEqual(Object.keys(DATASETS).sort(), Object.keys(COLS).sort()));
test('지도: 16개 시도의 경계가 끊김 없이 닫히고 이웃과 선을 공유한다', () => {
  assert.deepEqual(Object.keys(RINGS).sort(), Object.keys(POPULATION).sort());
  assert.deepEqual(Object.keys(LABELS).sort(), Object.keys(POPULATION).sort());
  const used = {};
  for (const [name, ring] of Object.entries(RINGS)) {
    const refs = ring.split(' ').filter(Boolean);
    refs.forEach((r, i) => {
      assert.deepEqual(arcPoints(r).at(-1), arcPoints(refs[(i + 1) % refs.length])[0], `${name}: ${r}`);
      (used[r.replace('-', '')] ??= []).push(r);
    });
    assert.ok(shape(name).endsWith('Z') && !shape(name).includes('NaN'));
  }
  for (const [k, v] of Object.entries(used)) assert.ok(v.length === 1 || (v.length === 2 && v[0] !== v[1]), k);
});

test('추이 묶음: 월·주의 하루 평균', async () => {
  const { bin } = await import('../public/stats.js');
  const row = (cnt) => ({ cnt, dead: 0, injured: 0, dmg: 0 });
  const days = eachDay('20260125', '20260210').map((ymd, i) => ({ ymd, day: ymd === '20260203' ? null : row(ymd < '20260201' ? 10 : 20), prevDay: i === 0 ? null : row(5) }));
  const m = bin(days, 'month');
  assert.deepEqual(m.map((r) => [r.ymd, r.to, r.avg.cnt, r.sum.cnt, r.prevAvg?.cnt ?? null]), [['20260125', '20260131', 10, 70, null], ['20260201', '20260210', 20, 180, 5]]);
  const w = bin(days, 'week');
  assert.deepEqual(w.map((r) => [r.ymd, r.to]), [['20260125', '20260127'], ['20260128', '20260203'], ['20260204', '20260210']]);
});
