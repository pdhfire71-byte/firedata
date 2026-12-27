import { bars, el, hideTip, koreaMap, number, play, snapshot, table, trend } from './charts.js';
import { openSource } from './source.js';
import { bin, cause, overview, region } from './stats.js';
import { POPULATION_AS_OF } from './schema.js';

const $ = (id) => document.getElementById(id);
const view = $('view');
const S = { meta: null, from: null, to: null, metric: 'cnt', sido: null, trend: 'cnt', unit: null, back: null, open: new Set() };
const num = (v) => Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
const pct = (v) => `${(v * 100).toFixed(1)}%`;
// API 금액은 천원 단위로 본다
const money = (k) => k >= 1e5 ? `${num(k >= 1e7 ? Math.round(k / 1e5) : k / 1e5)}억원` : `${num(Math.round(k / 10))}만원`;
const iso = (y) => `${y.slice(0, 4)}-${y.slice(4, 6)}-${y.slice(6)}`;
const ymd = (s) => s.replaceAll('-', '');
const date = (y, full) => full ? new Date(iso(y)).toLocaleDateString('ko-KR', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }) : `${y.slice(2, 4)}.${+y.slice(4, 6)}.${+y.slice(6)}`;
const shift = (y, n) => ymd(new Date(Date.parse(iso(y)) + n * 864e5).toISOString().slice(0, 10));

const METRICS = {
  cnt: { label: '화재 건수', get: (r) => r.cnt, fmt: (v) => `${num(v)}건` },
  hurt: { label: '인명피해', get: (r) => r.dead + r.injured, fmt: (v) => `${num(v)}명` },
  dmg: { label: '재산피해', get: (r) => r.dmg, fmt: money },
};
// 건수가 적으면 비율이 크게 흔들리므로 30건 미만은 표시하지 않는다
const per100 = (r) => r.cnt >= 30 ? (r.dead / r.cnt * 100).toFixed(2) : '-';
const detail = (r) => [['화재', `${num(r.cnt)}건`], ['사망', `${num(r.dead)}명`], ['부상', `${num(r.injured)}명`], ['재산피해', money(r.dmg)]];
const DETAIL_HEAD = ['화재(건)', '사망(명)', '부상(명)', '재산피해', '100건당 사망'];
const detailRow = (r) => [num(r.cnt), num(r.dead), num(r.injured), money(r.dmg), per100(r)];

const card = (cls, title, sub, ...kids) => el('section', { cls: `card ${cls}` }, el('h2', {}, title), sub ? el('p', { cls: 'sub' }, sub) : null, ...kids);
const partial = (c) => c.have < c.want ? el('p', { cls: 'warn' }, `선택한 ${num(c.want)}일 중 ${num(c.have)}일치 자료만 있어 합계가 실제보다 작습니다.`) : null;
const empty = () => el('p', { cls: 'empty' }, '이 기간에 수집된 자료가 없습니다.');

const TREND = {
  cnt: { label: '화재 건수', fmt: (v) => `${num(v)}건`, axis: num },
  dead: { label: '사망', fmt: (v) => `${num(v)}명`, axis: num },
  injured: { label: '부상', fmt: (v) => `${num(v)}명`, axis: num },
  dmg: { label: '재산피해', fmt: money, axis: (v) => v ? `${num(v / 1e5)}억` : '0' },
};
const bigMoney = (k) => k >= 1e9 ? `${(k / 1e9).toFixed(2)}조원` : money(k);

// 추이의 묶음. 고르지 않았으면 좁은 화면에서는 기간이 길수록 크게 묶어 선이 뭉치지 않게 한다.
const UNITS = { month: { name: '월별', of: '월', min: 60 }, week: { name: '주별', of: '주', min: 21 }, day: { name: '일별', min: 0 } };
const narrow = matchMedia('(max-width:600px)');
const autoUnit = (n) => !narrow.matches ? 'day' : n > 180 ? 'month' : n > 45 ? 'week' : 'day';
narrow.addEventListener('change', () => { if (shown === 'overview' && !S.unit) redraw(); });

function overviewPage(d) {
  const units = Object.keys(UNITS).filter((u) => d.daily.length >= UNITS[u].min);
  const unit = units.includes(S.unit) ? S.unit : autoUnit(d.daily.length), U = UNITS[unit], daily = unit === 'day', points = daily ? d.daily : bin(d.daily, unit);
  const hasPrev = points.some((r) => r.prevAvg);
  const c = d.current, p = d.previous, T = TREND[S.trend];
  const kpi = (k) => {
    const fmt = k === 'dmg' ? bigMoney : k === 'cnt' ? num : TREND[k].fmt;
    let delta = el('span', { cls: 'delta flat' }, '비교 자료 부족');
    if (p) {
      const diff = c[k] - p[k];
      const text = diff === 0 ? '전년 동기와 같음' : `${diff > 0 ? '▲' : '▼'} ${p[k] ? pct(Math.abs(diff) / p[k]) : fmt(Math.abs(diff))} 전년 동기 대비`;
      delta = el('span', { cls: `delta ${diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat'}` }, text);
    }
    return el('button', { cls: 'kpi', type: 'button', 'data-kpi': k, 'aria-pressed': String(S.trend === k), onclick: () => { S.trend = k; redraw(); view.querySelector(`[data-kpi=${k}]`).focus({ preventScroll: true }); } },
      el('span', { cls: 'l' }, TREND[k].label), el('span', { cls: 'v' }, number(k, c[k], fmt)), delta);
  };
  const cell = (r) => r ? T.fmt(r[S.trend]) : '-';
  const line = el('div', { cls: 'plot' }), st = d.status;
  const stItems = st && [['오보처리', st.misreport], ['화재진행', st.prog], ['상황종료', st.done], ['자체진화', st.selfext], ['허위신고', st.prank]];
  const topRow = (label, t, href, onclick) => t && el('a', { href, onclick }, el('span', { cls: 'l' }, label), el('strong', {}, t.name), el('span', {}, `${num(t.cnt)}건 · ${pct(t.share)}`),
    el('span', { cls: 'meter' }, el('i', { style: { width: pct(t.share) } })));
  const key = (color, text) => el('span', {}, el('i', { style: { borderTop: `2px solid var(${color})` } }), text);
  view.replaceChildren(el('div', { cls: 'grid' }, partial(d.coverage),
    el('div', { cls: 'kpis', role: 'group', 'aria-label': '주요 지표. 누르면 아래 그래프가 바뀝니다.' }, Object.keys(TREND).map(kpi)),
    card('', `${U.name} ${T.label} 추이`, `${daily ? '' : `각 ${unit === 'month' ? '달' : '주'}의 하루 평균입니다. `}위의 지표를 누르면 그래프가 바뀌고, 그래프를 좌우로 끌면 그 기간만 확대됩니다.`,
      units.length > 1 && el('div', { cls: 'seg units', role: 'group', 'aria-label': '묶음 단위' }, units.map((u) => el('button', { type: 'button', 'data-unit': u, 'aria-pressed': String(u === unit), onclick: () => { S.unit = u; redraw(); view.querySelector(`[data-unit=${u}]`).focus({ preventScroll: true }); } }, UNITS[u].name))),
      el('div', { cls: 'keys' }, key('--series', daily ? '7일 평균' : '하루 평균'), hasPrev && key('--compare', '전년 같은 시기'), daily && key('--axis', '일별'),
        S.back && el('button', { type: 'button', cls: 'back', onclick: () => { [S.from, S.to] = S.back; S.back = null; load(true); } }, '확대 전 기간으로')), line,
      daily
        ? table(['날짜', ...Object.values(TREND).map((t) => t.label), `${T.label} 7일 평균`, '전년 7일 평균'], points.toReversed().map((r) => [iso(r.ymd), ...Object.keys(TREND).map((k) => r.day ? TREND[k].fmt(r.day[k]) : '-'), cell(r.avg), cell(r.prevAvg)]))
        : table(['기간', ...Object.values(TREND).map((t) => `${t.label} 합계`), `${T.label} 하루 평균`, '전년 하루 평균'], points.toReversed().map((r) => [`${date(r.ymd)} ~ ${date(r.to)}`, ...Object.keys(TREND).map((k) => r.sum ? TREND[k].fmt(r.sum[k]) : '-'), cell(r.avg), cell(r.prevAvg)]))),
    card('half', '가장 많은 곳과 원인', '누르면 자세한 화면으로 이동합니다.', el('div', { cls: 'tops' }, topRow('지역', d.top.sido, '#region', () => { S.sido = d.top.sido.name; }), topRow('발화요인', d.top.factor, '#cause', () => { S.open.add(`factor|${d.top.factor.name}`); }), topRow('화재장소', d.top.place, '#region', () => { S.sido = null; })), !d.top.sido && empty()),
    card('half', '접수 신고 처리 현황', st ? `${date(st.ymd, true)} 접수 ${num(st.rcpt)}건. 오보와 허위신고가 포함되어 화재 건수와 다릅니다.` : null,
      st ? bars(stItems.map(([name, value]) => ({ name, value, text: `${num(value)}건`, tip: [['접수 대비', st.rcpt ? pct(value / st.rcpt) : '-']] })), { id: 'status' }) : empty())));
  if (d.daily.length) trend(line, points, { metric: S.trend, label: `${U.name} ${T.label}`, axis: T.axis,
    tick: (r) => unit === 'month' ? `${r.ymd.slice(2, 4)}.${+r.ymd.slice(4, 6)}` : date(r.ymd),
    title: (r) => daily ? date(r.ymd, true) : `${date(r.ymd)} ~ ${date(r.to)}`,
    rows: (r) => daily ? [[T.label, r.day ? T.fmt(r.day[S.trend]) : '자료 없음'], ['7일 평균', cell(r.avg)], ['전년 7일 평균', cell(r.prevAvg)]]
      : [['하루 평균', cell(r.avg)], ['전년 하루 평균', cell(r.prevAvg)], ['기간 합계', cell(r.sum)]],
    onrange: (a, b) => { S.back ??= [S.from, S.to]; S.from = a; S.to = b; load(true); } });
}

function regionPage(d) {
  const M = METRICS[S.metric];
  // 건수·인명피해는 인구 10만 명당, 재산피해는 1인당으로 비교
  const rate = (r) => !r.pop ? 0 : S.metric === 'dmg' ? r.dmg * 1000 / r.pop : M.get(r) / r.pop * 1e5;
  const rateLabel = S.metric === 'dmg' ? '1인당 재산피해(원)' : `인구 10만 명당 ${M.label}`;
  const rateText = (r) => S.metric === 'dmg' ? `${num(Math.round(rate(r)))}원` : num(rate(r));
  const pick = async (n, byKey) => {
    S.sido = S.sido === n ? null : n;
    await load(true);
    if (byKey === true) view.querySelector(`[data-sido="${n ?? ''}"]`)?.focus({ preventScroll: true });
  };
  const tipRows = (r) => [[rateLabel, r.pop ? rateText(r) : '-'], ...detail(r)];
  const known = d.sidos.filter((r) => r.pop);
  const where = S.sido ?? '전국';
  const share = (r) => `${where} ${pct(r.share)}${S.sido ? `, 전국 ${pct(r.nationalShare)}` : ''}`;
  const nation = known.reduce((t, r) => ({ cnt: t.cnt + r.cnt, dead: t.dead + r.dead, injured: t.injured + r.injured, dmg: t.dmg + r.dmg, pop: t.pop + r.pop }), { cnt: 0, dead: 0, injured: 0, dmg: 0, pop: 0 });
  const ranked = known.toSorted((a, b) => rate(b) - rate(a)), me = known.find((r) => r.name === S.sido), unit = S.metric === 'dmg' ? '원' : S.metric === 'cnt' ? '건' : '명';
  const val = (r) => `${rateText(r).replace(/원$/, '')}${unit}`, basis = S.metric === 'dmg' ? '주민 1인당' : '인구 10만 명당';
  const story = me
    ? [`${basis} `, el('b', {}, val(me)), `으로 16개 시도 중 `, el('b', {}, `${ranked.indexOf(me) + 1}번째`), '로 많습니다. 전국 평균 ', val(nation), rate(nation) ? `의 ${(rate(me) / rate(nation)).toFixed(2)}배입니다.` : '입니다.']
    : [`${basis} 전국 평균은 `, el('b', {}, val(nation)), '입니다. 가장 높은 곳은 ', el('b', {}, ranked[0].name), `(${val(ranked[0])}), 가장 낮은 곳은 `, el('b', {}, ranked.at(-1).name), `(${val(ranked.at(-1))})입니다.`];
  const sum = me ?? nation, fact = (k, label, fmt) => el('div', {}, el('dt', {}, label), el('dd', {}, number(`r-${k}`, sum[k], fmt)));
  const summary = el('section', { cls: 'card focus', 'aria-live': 'polite' }, el('h2', {}, where), el('p', {}, story),
    el('dl', {}, fact('cnt', '화재', TREND.cnt.fmt), fact('dead', '사망', TREND.dead.fmt), fact('injured', '부상', TREND.injured.fmt), fact('dmg', '재산피해', bigMoney)));
  const places = d.places.toSorted((a, b) => M.get(b) - M.get(a));
  view.replaceChildren(el('div', { cls: 'grid' }, partial(d.coverage),
    card('five', rateLabel, `선택한 기간 합계를 ${POPULATION_AS_OF} 주민등록 인구로 나눈 값. 지도에서 지역을 누르면 선택되고, 전국을 누르면 전체로 돌아갑니다.`,
      koreaMap(known.map((r) => ({ name: r.name, value: rate(r), short: num(S.metric === 'dmg' ? Math.round(rate(r)) : rate(r)), text: `${rateLabel} ${rateText(r)}`, tip: tipRows(r) })), { picked: S.sido, onpick: pick })),
    el('div', { cls: 'seven stack' }, summary, card('', `시도별 ${M.label}`, '인구를 고려하지 않은 합계. 막대를 눌러도 지역이 선택됩니다.',
      bars(d.sidos.toSorted((a, b) => M.get(b) - M.get(a)).map((r) => ({ name: r.name, value: M.get(r), text: M.fmt(M.get(r)), tip: tipRows(r) })), { id: 'sido', sido: true, onpick: (n) => known.some((k) => k.name === n) && pick(n), picked: S.sido }),
      table(['시도', rateLabel, ...DETAIL_HEAD], d.sidos.map((r) => [r.name, r.pop ? rateText(r) : '-', ...detailRow(r)])))),
    card('half', `${where} 화재장소`, S.sido ? '막대에 올리면 전국 비율과 비교할 수 있습니다.' : '지역을 선택하면 해당 지역만 표시합니다.',
      places.length ? bars(places.slice(0, 10).map((r) => ({ name: r.name, value: M.get(r), text: M.fmt(M.get(r)), tip: [['건수 비율', share(r)], ...detail(r)] })), { id: 'place' }) : empty(),
      table(['장소', `${where} 비율`, '전국 비율', ...DETAIL_HEAD], places.map((r) => [r.name, pct(r.share), pct(r.nationalShare), ...detailRow(r)]))),
    card('half', `${where} 소방서별 접수 상위 10곳`, '신고 접수 건수로, 오보와 허위신고를 포함합니다. 위의 지표 선택과 무관합니다.',
      d.stations.length ? bars(d.stations.map((r) => ({ name: r.name, value: r.rcpt, text: `${num(r.rcpt)}건`, tip: [['지역', r.sido], ['오보처리', `${num(r.misreport)}건`], ['허위신고', `${num(r.prank)}건`]] })), { id: 'station' }) : empty(),
      table(['소방서', '지역', '접수', '오보처리', '허위신고'], d.stations.map((r) => [r.name, r.sido, num(r.rcpt), num(r.misreport), num(r.prank)])))));
}

function causePage(d) {
  const M = METRICS[S.metric], by = (a, b) => M.get(b) - M.get(a);
  const item = (r, total) => ({ name: r.name, value: M.get(r), text: M.fmt(M.get(r)), tip: [[`전체 ${M.label} 중`, pct(M.get(r) / (total || 1))], ['100건당 사망', per100(r)], ...detail(r)] });
  const block = (key, title, sub) => {
    const list = d[key].toSorted(by), total = list.reduce((s, r) => s + M.get(r), 0);
    return card('half', title, sub, list.length ? bars(list.map((r) => ({ ...item(r, total), kids: r.children.toSorted(by).map((k) => item(k, total)) })), { id: key, open: S.open }) : empty(),
      table(['분류', '세부', ...DETAIL_HEAD], list.flatMap((r) => [[r.name, '합계', ...detailRow(r)], ...r.children.toSorted(by).map((k) => ['', k.name, ...detailRow(k)])])));
  };
  view.replaceChildren(el('div', { cls: 'grid' }, partial(d.coverage),
    block('factor', '발화요인', '왜 불이 났나. 항목을 누르면 세부 요인이 펼쳐집니다.'),
    block('spot', '발화장소', '어디서 시작됐나. 항목을 누르면 세부 장소가 펼쳐집니다.'),
    block('heat', '발화열원', '무엇이 불을 붙였나. 항목을 누르면 펼쳐집니다.'),
    block('first', '최초착화물', '무엇이 처음 탔나. 항목을 누르면 펼쳐집니다.')));
}

const PAGES = { overview: [overview, overviewPage], region: [region, regionPage], cause: [cause, causePage] };
let seq = 0, ready, shown = null, redraw = () => {};
async function load(keep = false) {
  hideTip();
  const page = Object.hasOwn(PAGES, location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
  for (const a of document.querySelectorAll('nav a')) a.hash === `#${page}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  $('metrics').hidden = page === 'overview';
  const my = ++seq, y = scrollY;
  view.classList.add('loading');
  try {
    await (ready ??= init());
    paintFilters();
    const [compute, render] = PAGES[page];
    const d = await compute(S.meta, { from: S.from, to: S.to, sido: S.sido });
    if (my !== seq) return;
    redraw = (enter = false) => { const old = snapshot(); hideTip(); render(d); play(old, enter); };
    redraw(shown !== page);
    shown = page;
    scrollTo(0, keep ? y : 0);
  } catch (e) {
    console.error(e);
    if (!S.meta) ready = null;
    shown = null;
    if (my === seq) view.replaceChildren(el('p', { cls: 'warn', role: 'alert' }, e.message));
  } finally { if (my === seq) view.classList.remove('loading'); }
}

async function init() {
  S.meta = await openSource();
  $('sample').hidden = !S.meta.sample;
  $('asof').textContent = S.meta.sample ? '' : `${date(S.meta.max, true).replace(/ .$/, '')}까지의 소방청 자료`;
  $('filters').hidden = false;
  preset(365);
}
const presetFrom = (n) => { const f = shift(S.meta.max, 1 - n); return f < S.meta.min ? S.meta.min : f; };
function preset(n) { S.back = null; S.to = S.meta.max; S.from = presetFrom(n); }
function paintFilters() {
  for (const k of ['from', 'to']) { $(k).value = iso(S[k]); $(k).min = iso(S.meta.min); $(k).max = iso(S.meta.max); }
  $('presets').replaceChildren(...[[30, '30일'], [90, '90일'], [365, '1년']].map(([n, t]) => el('button', { type: 'button',
    'aria-pressed': String(S.to === S.meta.max && S.from === shift(S.meta.max, 1 - n)), onclick: () => { preset(n); load(true); } }, t)));
  $('metrics').replaceChildren(...Object.entries(METRICS).map(([k, m]) => el('button', { type: 'button', 'aria-pressed': String(S.metric === k), onclick: () => { S.metric = k; load(true); } }, m.label)));
}
for (const k of ['from', 'to']) $(k).addEventListener('change', () => {
  const v = ymd($(k).value);
  if (v.length !== 8 || !$(k).checkValidity()) return;
  S[k] = v; S.back = null;
  if (S.from > S.to) S[k === 'from' ? 'to' : 'from'] = v;
  load(true);
});
$('filters').addEventListener('submit', (e) => e.preventDefault());
// 지도와 순위에서 같은 지역을 함께 강조한다
const link = (e) => {
  const name = e.type === 'pointerleave' ? null : e.target.closest?.('[data-sido]')?.dataset.sido;
  for (const n of view.querySelectorAll('[data-sido]')) n.classList.toggle('hl', Boolean(name) && n.dataset.sido === name);
};
for (const t of ['pointerover', 'pointerleave', 'focusin']) view.addEventListener(t, link);
addEventListener('hashchange', () => load());
load();
