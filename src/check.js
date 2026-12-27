// 인증키와 실제 응답을 점검한다. 저장은 하지 않는다. 사용: npm run check [-- YYYYMMDD]
import { DATASETS, loadEnv } from './config.js';
import { POPULATION } from '../public/schema.js';
import { fetchDataset, toRows } from './api.js';
import { addDays, isYmd, todayKst } from '../public/dates.js';

loadEnv();
const key = process.env.DATA_GO_KR_KEY?.trim();
if (!key) { console.error('.env 파일의 DATA_GO_KR_KEY에 인증키를 넣어 주세요.'); process.exit(1); }
const ymd = process.argv[2] ?? addDays(todayKst(), -30);
if (!isYmd(ymd)) { console.error('날짜는 YYYYMMDD 형식으로 입력하세요.'); process.exit(1); }
console.log(`기준일 ${ymd}`);
for (const [ds, { kind, label }] of Object.entries(DATASETS)) {
  try {
    const items = await fetchDataset({ ds, ymd, key });
    const rows = toRows(ds, ymd, items);
    const sum = (c) => rows.reduce((a, r) => a + r[c], 0);
    console.log(`\n[${label}] ${items.length}행 · ` + (kind === 'fact'
      ? `발생 ${sum('cnt')} · 사망 ${sum('dead')} · 부상 ${sum('injured')} · 피해액 ${sum('dmg').toLocaleString()}`
      : `접수 ${sum('rcpt')}`));
    if (items[0]) console.log('  예시', JSON.stringify(items[0]));
    if (kind === 'fact') {
      const bad = items.filter((r) => r.LIFE_DMG_PERCNT != null && Number(r.LIFE_DMG_PERCNT) !== Number(r.VCTM_PERCNT) + Number(r.INJRDPR_PERCNT)).length;
      if (bad) console.log(`  주의: 인명피해 ≠ 사망+부상인 행 ${bad}개`);
    }
    const unknown = [...new Set(rows.map((r) => r.sido).filter((s) => s && !(s in POPULATION)))];
    if (unknown.length) console.log('  주의: 알 수 없는 시도명', unknown.join(', '));
  } catch (e) {
    console.log(`\n[${label}] 실패: ${e.message}`);
    if (e.fatal) process.exit(1);
  }
}
console.log('\n원본 자료의 분류별 발생 건수 합계는 시도별 합계와 몇 % 이내로 다를 수 있습니다.');
