// 수집기(Node)와 웹페이지(브라우저)가 함께 쓰는 자료 형식
export const FACT = ['cnt', 'dead', 'injured', 'dmg'];
export const COLS = {
  sido: { key: ['sido'], num: FACT },
  place: { key: ['sido', 'l1'], num: FACT },
  factor: { key: ['l1', 'l2'], num: FACT },
  spot: { key: ['l1', 'l2'], num: FACT },
  heat: { key: ['l1', 'l2'], num: FACT },
  first: { key: ['l1', 'l2'], num: FACT },
  sidoStatus: { key: ['sido'], num: ['rcpt', 'prog', 'misreport', 'prank', 'selfext', 'done'] },
  station: { key: ['sido', 'station'], num: ['rcpt', 'misreport', 'prank'] },
};

// 행정안전부 주민등록 인구 (https://jumin.mois.go.kr/statMonth.do), 2026년 11월 말
export const POPULATION_AS_OF = '2026년 11월';
export const POPULATION = {
  서울: 9267084, 전남광주: 3151534, 부산: 3224242, 대구: 2344141, 인천: 3072459, 대전: 1442945,
  울산: 1085794, 세종: 390734, 경기: 13784340, 강원: 1506407, 충북: 1602023, 충남: 2140872,
  전북: 1713970, 경북: 2488283, 경남: 3187820, 제주: 661807,
};

// 같은 키의 행을 합산한다 (예: 통합 이전의 광주 + 전남)
export function mergeRows(ds, rows) {
  const { key, num } = COLS[ds], out = new Map();
  for (const r of rows) {
    const k = JSON.stringify(key.map((c) => r[c]));
    let m = out.get(k);
    if (!m) out.set(k, m = Object.fromEntries([...key.map((c) => [c, r[c]]), ...num.map((c) => [c, 0])]));
    for (const c of num) m[c] += r[c];
  }
  return [...out.values()];
}

// 한 달 = { names: 이름 목록, days: { YYYYMMDD: [확정 여부, [[이름번호…, 숫자…], …]] } }
// 하루를 한 줄로 써서 갱신할 때 바뀐 날만 달라지게 한다.
export function encodeMonth(ds, days) {
  const { key, num } = COLS[ds], names = new Map();
  const id = (s) => names.get(s) ?? (names.set(s, names.size), names.size - 1);
  const lines = [...days.keys()].sort().map((ymd) => {
    const { final, rows } = days.get(ymd);
    return `"${ymd}":${JSON.stringify([final ? 1 : 0, rows.map((r) => [...key.map((c) => id(r[c])), ...num.map((c) => r[c])])])}`;
  });
  return `{"days":{\n${lines.join(',\n')}\n},\n"names":${JSON.stringify([...names.keys()])}}\n`;
}
export function decodeMonth(ds, { names, days }) {
  const { key, num } = COLS[ds];
  return new Map(Object.entries(days).map(([ymd, [final, rows]]) => [ymd, { final: Boolean(final),
    rows: rows.map((v) => Object.fromEntries([...key.map((c, i) => [c, names[v[i]]]), ...num.map((c, i) => [c, v[key.length + i]])])) }]));
}
