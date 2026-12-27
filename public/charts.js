import { LABELS, project, shape, SIZE } from './map.js';

export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(n.style, v);
    else n.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter((k) => k != null && k !== false));
  return n;
}
const svg = (tag, attrs, ...kids) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};

const tip = document.getElementById('tip');
export const hideTip = () => { tip.hidden = true; };
export function showTip(x, y, title, rows) {
  tip.replaceChildren(el('div', {}, title), ...rows.map(([l, v]) => el('div', {}, el('b', {}, v), l)));
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(x + 14, innerWidth - r.width - 8))}px`;
  tip.style.top = `${y + 14 + r.height > innerHeight ? Math.max(8, y - r.height - 10) : y + 14}px`;
}
export const tipOn = (title, rows) => ({
  onpointermove: (e) => showTip(e.clientX, e.clientY, title, rows),
  onpointerleave: hideTip,
  onfocus: (e) => { if (e.target.matches(':focus-visible')) { const r = e.target.getBoundingClientRect(); showTip(r.left + r.width / 2, r.bottom, title, rows); } },
  onblur: hideTip,
});

export function table(head, rows, label = '표로 보기') {
  return el('details', {}, el('summary', {}, label), el('div', { cls: 'scroll', tabindex: 0 }, el('table', {},
    el('thead', {}, el('tr', {}, head.map((h) => el('th', { scope: 'col' }, h)))),
    el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, String(c)))))))));
}

// items: {name, value, text, tip, kids}. id는 갱신 전후의 같은 막대를 잇는 열쇠
export function bars(items, { id, onpick, picked, open, sido } = {}) {
  const max = Math.max(...items.map((i) => i.value), 0) || 1;
  const make = (list, prefix) => el('div', { cls: 'bars' }, list.map((it) => {
    const key = `${prefix}|${it.name}`, more = it.kids?.length > 0, click = more || onpick;
    const b = el(click ? 'button' : 'div', { cls: `bar${more ? ' more' : ''}`, type: click ? 'button' : null, 'data-bar': key, 'data-sido': sido ? it.name : null,
      'aria-expanded': more ? 'false' : null, 'aria-pressed': onpick ? String(picked === it.name) : null, ...tipOn(it.name, it.tip) },
      el('span', { cls: 'n' }, it.name),
      el('span', { cls: 't' }, el('span', { cls: 'f', style: { width: `${it.value / max * 72}%` } }), el('span', { cls: 'x' }, it.text)));
    if (onpick) b.addEventListener('click', () => onpick(it.name));
    if (!more) return b;
    const box = el('div', {}, b);
    const toggle = (on) => {
      box.querySelector('.kids')?.remove();
      if (on) box.append(el('div', { cls: 'kids' }, make(it.kids, key)));
      b.setAttribute('aria-expanded', String(on));
    };
    b.addEventListener('click', () => {
      const on = !open.has(key), before = snapshot();
      on ? open.add(key) : open.delete(key);
      toggle(on); play(before);
    });
    if (open.has(key)) toggle(true);
    return box;
  }));
  return make(items, id);
}

// ---- 갱신 전후를 잇는 움직임. 화면을 새로 그리기 전에 snapshot, 그린 뒤에 play.
const still = () => document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = { duration: 450, easing: 'cubic-bezier(.2,.7,.2,1)' };
export function snapshot() {
  const s = { bar: new Map(), fill: new Map(), num: new Map() };
  for (const b of document.querySelectorAll('[data-bar]')) s.bar.set(b.dataset.bar, { y: b.getBoundingClientRect().top + scrollY, w: b.querySelector('.f').getBoundingClientRect().width });
  for (const p of document.querySelectorAll('.land')) s.fill.set(p.parentNode.dataset.sido, getComputedStyle(p).fill);
  for (const n of document.querySelectorAll('[data-num]')) s.num.set(n.dataset.num, n.num?.value);
  return s;
}
export function play(old, enter = false) {
  if (still()) return;
  for (const b of document.querySelectorAll('[data-bar]')) {
    const o = old.bar.get(b.dataset.bar), f = b.querySelector('.f'), w = f.getBoundingClientRect().width;
    if (o) { const dy = o.y - b.getBoundingClientRect().top - scrollY; if (Math.abs(dy) > 1 && !enter) b.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], ease); }
    if (Math.abs((o?.w ?? 0) - w) > .5) f.animate([{ width: `${o?.w ?? 0}px` }, { width: `${w}px` }], ease);
  }
  for (const p of document.querySelectorAll('.land')) {
    const from = old.fill.get(p.parentNode.dataset.sido), to = getComputedStyle(p).fill;
    if (from && from !== to) p.animate([{ fill: from }, { fill: to }], ease);
  }
  for (const n of document.querySelectorAll('[data-num]')) {
    const from = old.num.get(n.dataset.num) ?? 0, { value, fmt } = n.num;
    if (from === value) continue;
    const t0 = performance.now(), last = n.textContent;
    const tick = (t) => { const k = Math.min(1, Math.max(0, (t - t0) / 600)); n.textContent = k < 1 ? fmt(Math.round(from + (value - from) * (1 - (1 - k) ** 3))) : last; if (k < 1 && n.isConnected) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  if (enter) document.querySelectorAll('main .card').forEach((c, i) => c.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { ...ease, delay: i * 50, fill: 'backwards' }));
}
export function number(key, value, fmt) {
  const n = el('span', { 'data-num': key }, fmt(value));
  n.num = { value, fmt };
  return n;
}

const nice = (max) => {
  const raw = Math.max(max, 1) / 4, p = 10 ** Math.floor(Math.log10(raw));
  return Math.max(1, [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw && (s % 1 === 0 || s < 1)) ?? 10 * p);
};

// 일별 추이. 좌우로 끌면 onrange(시작, 끝)으로 그 기간을 알린다.
export function trend(host, data, { metric, label, date, fmt, axis, onrange }) {
  let last = 0, first = true;
  const day = (d) => d.day?.[metric] ?? null, avg = (d) => d.avg?.[metric] ?? null, prev = (d) => d.prevAvg?.[metric] ?? null;
  const draw = () => {
    const W = Math.floor(host.clientWidth), H = 290, L = 58, R = 12, T = 12, B = 28;
    if (!W || W === last) return;
    last = W;
    const max = data.reduce((m, d) => Math.max(m, day(d) ?? 0, prev(d) ?? 0), 0), step = nice(max), top = Math.max(step, Math.ceil(max / step) * step);
    const x = (i) => L + (data.length < 2 ? .5 : i / (data.length - 1)) * (W - L - R), y = (v) => T + (1 - v / top) * (H - T - B);
    const path = (get) => { let pen = false, s = ''; data.forEach((d, i) => { const v = get(d); if (v == null) { pen = false; return; } s += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; }); return s; };
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, class: 'trend', role: 'img', tabindex: 0, 'aria-label': `일별 ${label} 추이. 좌우 화살표로 날짜를 이동합니다.` });
    for (let v = 0; v <= top; v += step) {
      const t = svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }); t.textContent = axis(v);
      s.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: v ? 'var(--grid)' : 'var(--axis)' }), t);
    }
    const n = Math.min(data.length, Math.max(2, Math.floor((W - L) / 130)));
    for (const i of new Set(Array.from({ length: n }, (_, k) => n < 2 ? 0 : Math.round(k * (data.length - 1) / (n - 1))))) {
      const t = svg('text', { x: x(i), y: H - 6, 'text-anchor': data.length < 2 ? 'middle' : i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle' });
      t.textContent = date(data[i].ymd); s.append(t);
    }
    const line = (get, stroke, width, extra = {}) => svg('path', { d: path(get), fill: 'none', stroke, 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...extra });
    const lines = svg('g', {}, line(day, 'var(--axis)', 1), line(prev, 'var(--compare)', 2), line(avg, 'var(--series)', 2.5));
    const brush = svg('rect', { y: T, height: H - T - B, class: 'brush', visibility: 'hidden' });
    const cross = svg('line', { y1: T, y2: H - B, stroke: 'var(--ink2)', visibility: 'hidden' });
    const dot = svg('circle', { r: 4.5, fill: 'var(--series)', stroke: 'var(--surface)', 'stroke-width': 2, visibility: 'hidden' });
    s.append(lines, brush, cross, dot);
    if (first && !still()) lines.animate([{ clipPath: 'inset(-10px 100% -10px 0)' }, { clipPath: 'inset(-10px -10px -10px 0)' }], { duration: 700, easing: 'ease-out' });
    first = false;
    let cur = data.length - 1, start = null;
    const index = (e) => Math.max(0, Math.min(data.length - 1, Math.round((e.clientX - s.getBoundingClientRect().left - L) / (W - L - R) * (data.length - 1))));
    const at = (i, cx, cy) => {
      cur = Math.max(0, Math.min(data.length - 1, i));
      const d = data[cur], v = avg(d), b = s.getBoundingClientRect();
      cross.setAttribute('x1', x(cur)); cross.setAttribute('x2', x(cur)); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('visibility', v == null ? 'hidden' : 'visible');
      if (v != null) { dot.setAttribute('cx', x(cur)); dot.setAttribute('cy', y(v)); }
      showTip(cx ?? b.left + x(cur), cy ?? b.top + 40, date(d.ymd, true), [[label, day(d) == null ? '자료 없음' : fmt(day(d))], ['7일 평균', v == null ? '-' : fmt(v)], ['전년 7일 평균', prev(d) == null ? '-' : fmt(prev(d))]]);
    };
    const off = () => { hideTip(); cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
    const cancel = () => { start = null; brush.setAttribute('visibility', 'hidden'); };
    s.addEventListener('pointerdown', (e) => { if (e.button === 0) { start = index(e); s.setPointerCapture(e.pointerId); } });
    s.addEventListener('pointermove', (e) => {
      const i = index(e);
      if (start == null || Math.abs(i - start) < 1) return at(i, e.clientX, e.clientY);
      const [a, b] = [Math.min(i, start), Math.max(i, start)];
      off();
      brush.setAttribute('x', x(a)); brush.setAttribute('width', x(b) - x(a)); brush.setAttribute('visibility', 'visible');
      showTip(e.clientX, e.clientY, '이 기간 확대', [['', `${date(data[a].ymd)} ~ ${date(data[b].ymd)}`]]);
    });
    s.addEventListener('pointerup', (e) => {
      if (start == null) return;
      const i = index(e), [a, b] = [Math.min(i, start), Math.max(i, start)];
      cancel(); hideTip();
      if (b - a >= 2) onrange(data[a].ymd, data[b].ymd);
    });
    s.addEventListener('pointercancel', () => { cancel(); off(); });
    s.addEventListener('pointerleave', () => { if (start == null) off(); });
    s.addEventListener('blur', off);
    s.addEventListener('keydown', (e) => { const m = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (m) { e.preventDefault(); at(cur + m); } });
    host.replaceChildren(s);
  };
  new ResizeObserver(draw).observe(host);
}

export function koreaMap(items, { picked, onpick }) {
  const shown = items.filter((i) => LABELS[i.name]), vals = shown.map((i) => i.value);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const bin = (v) => hi === lo ? 3 : Math.min(6, Math.floor((v - lo) / (hi - lo) * 7));
  const [W, H] = SIZE;
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'korea', role: 'group', 'aria-label': '시도 지도' });
  const names = svg('g', { 'aria-hidden': 'true' });
  for (const i of shown) {
    const [lon, lat, out] = LABELS[i.name], [x, y] = project([lon, lat]), b = bin(i.value);
    const text = (dy, cls, t) => { const n = svg('text', { x, y: y + dy, class: cls, 'text-anchor': 'middle' }); n.textContent = t; if (!out) { n.style.fill = `var(--i${b})`; n.style.stroke = `var(--q${b})`; } return n; };
    const g = svg('g', { class: 'area', role: 'button', tabindex: 0, 'data-sido': i.name, 'aria-pressed': String(picked === i.name), 'aria-label': `${i.name} ${i.text}` });
    const land = svg('path', { d: shape(i.name), class: 'land' });
    land.style.fill = `var(--q${b})`;
    g.append(land);
    // 이름표는 이웃 지역에 가리지 않게 따로 모아 위에 올린다. 바다 쪽 이름표는 직접 눌러도 선택된다.
    const label = svg('g', { class: out ? 'name out' : 'name' }, text(-2, 'an', i.name), text(11, 'av', i.short));
    if (out) label.addEventListener('click', () => onpick(i.name));
    names.append(label);
    for (const [k, fn] of Object.entries(tipOn(i.name, i.tip))) g.addEventListener(k.slice(2), fn);
    g.addEventListener('click', () => onpick(i.name));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onpick(i.name, true); } });
    s.append(g);
  }
  // 선택 테두리는 이웃 지역에 가리지 않게 맨 위에 그린다
  if (picked && LABELS[picked]) s.append(svg('path', { d: shape(picked), class: 'ring under' }), svg('path', { d: shape(picked), class: 'ring' }));
  s.append(names);
  const all = el('button', { cls: 'all', type: 'button', 'data-sido': '', 'aria-pressed': String(!picked), onclick: (e) => onpick(null, e.detail === 0) }, '전국');
  return el('div', {}, el('div', { cls: 'mapbox' }, all, s),
    el('div', { cls: 'legend' }, el('span', {}, '낮음'), [0, 1, 2, 3, 4, 5, 6].map((k) => el('i', { style: { background: `var(--q${k})` } })), el('span', {}, '높음')));
}
