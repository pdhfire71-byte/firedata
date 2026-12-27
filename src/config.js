import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.join(ROOT, 'public', 'data');
export const API_BASE = 'https://apis.data.go.kr/1661000/FireInformationService';

export function loadEnv() {
  try { process.loadEnvFile(path.join(ROOT, '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
}

// 수집 대상. kind: fact = 발생·피해 통계, status = 접수·처리 현황
export const DATASETS = {
  // 시도별 통계는 인명피해와 재산피해가 서로 다른 기능에 나뉘어 있다(명세와 달리 앞 기능에는 금액이 없다)
  sido:       { op: 'getOcBysidoFpcnd', damageOp: 'getOcBysidoFireOcrnPcnd', kind: 'fact', label: '시도별 피해' },
  factor:     { op: 'getOcIgntnByfctrFpcnd',    kind: 'fact',   label: '발화요인' },
  spot:       { op: 'getOcIgntnByplceFpcnd',    kind: 'fact',   label: '발화장소' },
  heat:       { op: 'getOcIgntnByahsFpcnd',     kind: 'fact',   label: '발화열원' },
  first:      { op: 'getOcFrstBychlrdFpcnd',    kind: 'fact',   label: '최초착화물' },
  place:      { op: 'getArFireByplceFpcnd',     kind: 'fact',   label: '지역별 화재장소' },
  sidoStatus: { op: 'getOcBysidoFireSmrzPcnd',  kind: 'status', label: '시도별 접수' },
  station:    { op: 'getOcByfrstFireSmrzPcnd',  kind: 'status', label: '소방서별 접수' },
};

// 옛 명칭과 소방본부명까지 현재 16개 시도로 맞춘다. 광주·전남은 통합 이전 자료도 합산한다.
const SIDO_PREFIX = [
  ['전남', '전남광주'], ['전라남', '전남광주'], ['광주', '전남광주'],
  ['전북', '전북'], ['전라북', '전북'], ['충북', '충북'], ['충청북', '충북'],
  ['충남', '충남'], ['충청남', '충남'], ['경북', '경북'], ['경상북', '경북'],
  ['경남', '경남'], ['경상남', '경남'], ['창원', '경남'],
  ...['서울', '부산', '대구', '인천', '대전', '울산', '세종', '경기', '강원', '제주'].map((s) => [s, s]),
];
export function normalizeSido(name) {
  const n = String(name ?? '').replace(/\s/g, '');
  // 2026년 7월 통합 이후 API는 전남광주통합특별시의 시도명을 비워서 보낸다.
  // 시도명이 빈 접수 건수가 '전남광주통합소방본부'의 건수와 일치하는 것으로 확인했다.
  if (!n) return '전남광주';
  return SIDO_PREFIX.find(([p]) => n.startsWith(p))?.[1] ?? n;
}
