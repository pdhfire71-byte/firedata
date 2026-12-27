import { API_BASE, DATASETS, normalizeSido } from './config.js';

export class ApiError extends Error {
  constructor(message, { fatal = false } = {}) { super(message); this.fatal = fatal; }
}

const PAGE_SIZE = 1000; // 명세에는 2자리로 적혀 있지만 실제로는 1000도 정상 동작한다
const TOTAL_ROW = /^(전국|합계|총계|소계|계)$/;

// 포털은 오류를 XML 또는 평문으로 돌려주기도 한다. 메시지에 URL(인증키)을 넣지 않는다.
export function parseBody(status, text) {
  const code = text.match(/<returnReasonCode>\s*(\d+)/)?.[1];
  if (code === '22' || status === 429) throw new ApiError('일일 호출 한도를 초과했습니다. 내일 다시 실행하면 이어서 수집합니다.', { fatal: true });
  if (['20', '30', '31', '32'].includes(code) || status === 401 || status === 403) {
    throw new ApiError(`인증키가 거부되었습니다(${code ?? `HTTP ${status}`}). 활용신청 승인 여부와 등록한 키를 확인하세요. 신청 직후에는 반영까지 시간이 걸릴 수 있습니다.`, { fatal: true });
  }
  if (code || status !== 200) throw new ApiError(`API 오류 (HTTP ${status}, 코드 ${code ?? '없음'})`);
  let json;
  try { json = JSON.parse(text); } catch { throw new ApiError('JSON이 아닌 응답을 받았습니다.'); }
  const root = json.response ?? json;
  const rc = String(root.header?.resultCode ?? '');
  if (rc === '03') return [];
  if (!root.body || (rc && !/^0+$/.test(rc))) throw new ApiError(`API 오류 (결과코드 ${rc || '없음'})`);
  const raw = root.body.items?.item ?? root.body.items ?? [];
  return (Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [])
    .filter((r) => r && Object.keys(r).length)
    .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.toUpperCase(), v])));
}

export async function fetchDay({ op, ymd, key, base = API_BASE, pageSize = PAGE_SIZE, onCall = () => {} }) {
  const serviceKey = /%[0-9A-F]{2}/i.test(key) ? key : encodeURIComponent(key);
  const all = [];
  for (let page = 1; ; page++) {
    onCall();
    let res, text;
    try {
      res = await fetch(`${base}/${op}?ServiceKey=${serviceKey}&pageNo=${page}&numOfRows=${pageSize}&resultType=json&ocrn_ymd=${ymd}`,
        { signal: AbortSignal.timeout(20000) });
      text = await res.text();
    } catch (e) { throw new ApiError(`네트워크 오류 (${e.cause?.code ?? e.name})`); }
    const items = parseBody(res.status, text);
    all.push(...items);
    if (items.length < pageSize) return all;   // 응답에 totalCount가 없어 덜 찬 페이지를 끝으로 본다
  }
}

// 한 항목의 하루치. 두 기능으로 나뉜 통계는 겹쳐 더해지지 않게 각자 맡은 값만 남겨 합친다.
export async function fetchDataset({ ds, ...opt }) {
  const { op, damageOp } = DATASETS[ds];
  const items = await fetchDay({ op, ...opt });
  if (!damageOp) return items;
  const damage = await fetchDay({ op: damageOp, ...opt });
  return [...items.map((r) => ({ ...r, PRPT_DMG_SBTT_AMT: 0 })), ...damage.map((r) => ({ ...r, OCRN_MNB: 0, VCTM_PERCNT: 0, INJRDPR_PERCNT: 0 }))];
}

const num = (v) => {
  if (v === undefined) throw new ApiError('응답에 필요한 숫자 항목이 없습니다. API 형식이 바뀌었을 수 있습니다.');
  const n = Number(String(v ?? '').replaceAll(',', '') || 0);
  if (!Number.isFinite(n)) throw new ApiError(`숫자가 아닌 값: ${v}`);
  return Math.round(n);
};
const txt = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
// 분류 필드명은 기능마다 접두어가 다르다(발화열원은 명세 자체가 잘못 적혀 있음). 접미어로 찾는다.
const bySuffix = (r, s) => txt(r[Object.keys(r).find((k) => k.endsWith(s))]);

export function toRows(ds, ymd, items) {
  const { kind } = DATASETS[ds];
  const rows = [];
  for (const r of items) {
    const d = String(r.OCRN_YMD ?? '').replace(/\D/g, '').slice(0, 8);
    if (d && d !== ymd) throw new ApiError(`${ymd}을 요청했지만 ${d} 자료가 왔습니다.`);
    if (kind === 'status') {
      const region = ds === 'station' ? r.SIDO_HQ_FRST_CETR_NM : r.SIDO_NM;
      const station = ds === 'station' ? txt(r.FRST_CETR_NM) : '';
      if (TOTAL_ROW.test(txt(region)) || TOTAL_ROW.test(station)) continue;
      rows.push({ sido: normalizeSido(region), station,
        rcpt: num(r.FIRE_RCPT_MNB), prog: num(r.FIRE_PROG_MNB), misreport: num(r.FLSRP_PRCS_MNB),
        prank: num(r.FALS_DCLR_MNB), selfext: num(r.SLF_EXTSH_MNB), done: num(r.STN_END_MNB) });
      continue;
    }
    const usesSido = ds === 'sido' || ds === 'place';
    let l1 = '', l2 = '';
    if (ds === 'place') l1 = txt(r.FIRE_PLCE_SCTN_NM) || '미분류';
    else if (ds === 'spot') [l1, l2] = [bySuffix(r, '_LCLS_NM') || '미분류', bySuffix(r, '_MCLSF_NM')];
    else if (ds !== 'sido') [l1, l2] = [bySuffix(r, '_LCLS_NM') || '미분류', bySuffix(r, '_SCLSF_NM')];
    if ((usesSido && TOTAL_ROW.test(txt(r.SIDO_NM))) || [l1, l2, bySuffix(r, '_SCLSF_NM')].some((x) => TOTAL_ROW.test(x))) continue;
    rows.push({ sido: usesSido ? normalizeSido(r.SIDO_NM) : '', l1, l2,
      cnt: num(r.OCRN_MNB), dead: num(r.VCTM_PERCNT), injured: num(r.INJRDPR_PERCNT), dmg: num(r.PRPT_DMG_SBTT_AMT) });
  }
  return rows;
}
