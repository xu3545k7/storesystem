/**
 * 🔗 資料關聯：不同倉庫裡其實是同一個東西的品項（例如三個倉庫的「成人紙尿褲」）、名稱不同但同一種的財產，
 * 連成一組，就能在關聯圖上一起看，匯出成一張總表（一組一列，各倉庫並排）
 *
 * 關聯組：{ id, kind: 'item'|'asset', name, members: [成員代號…], createdAt, createdBy }
 *   品項的成員＝品項 id（每個倉庫一筆）；財產的成員＝財產名稱（同名的財產本來就是同一種）
 * 「不是同一個」：記下那一對（dismissed），之後不再建議
 */

/** 比對用的名稱：全形半形、大小寫一致；拿掉括號裡的單位（箱、盒）、空白、標點 */
export function nameKey(name) {
  return String(name ?? '').normalize('NFKC').toLowerCase()
    .replace(/[(（[【〔][^)）\]】〕]*[)）\]】〕]/g, '')
    .replace(/[\s\-_.,，、。:：;；/\\|'"「」『』~～!！?？*＊#＃]+/g, '');
}

/** 規格（尺寸、型號、數字）：L 和 M、110V 和 220V 不是同一個東西 */
const specOf = (name) => String(name ?? '').normalize('NFKC').toUpperCase().match(/[A-Z0-9]+(?:\.[0-9]+)?/g) || [];

const bigrams = (s) => {
  const out = new Map();
  for (let i = 0; i < s.length - 1; i += 1) { const g = s.slice(i, i + 2); out.set(g, (out.get(g) || 0) + 1); }
  return out;
};

/** 兩個名稱像不像：0～1（1＝比對用的名稱一樣） */
export function similarity(a, b) {
  const x = nameKey(a); const y = nameKey(b);
  if (!x || !y) return 0;
  let score;
  if (x === y) score = 1;
  else if (x.length >= 2 && y.length >= 2 && (x.includes(y) || y.includes(x))) {
    const [s, l] = x.length < y.length ? [x, y] : [y, x];
    score = 0.7 + 0.3 * (s.length / l.length);
  } else {
    const A = bigrams(x); const B = bigrams(y);
    let same = 0;
    A.forEach((n, g) => { same += Math.min(n, B.get(g) || 0); });
    const total = Math.max(x.length - 1, 0) + Math.max(y.length - 1, 0);
    score = total ? (2 * same) / total : 0;
  }
  // 規格不同（L 和 M）才扣分；一邊多寫了型號（LED 和 LED T8）不算
  const sa = specOf(a); const sb = specOf(b);
  if (sa.length && sb.length && !sa.every((x) => sb.includes(x)) && !sb.every((x) => sa.includes(x))) score *= 0.5;
  return Math.round(score * 100) / 100;
}

export const SUGGEST_MIN = 0.6;
export const pairKey = (a, b) => [a, b].sort().join('|');

/**
 * 系統建議：哪些可能是同一個東西
 * @param {{ id, name, col }[]} entities col＝倉庫（品項）；財產不分欄（col 給空字串）
 * @param {{ groups?: object[], dismissed?: string[], oneEachCol?: boolean }} opts oneEachCol：同一組每個倉庫只能一筆（品項）
 * @returns {{ ids: string[], name: string, score: number }[]} 分數高的在前
 */
export function suggestGroups(entities, { groups = [], dismissed = [], oneEachCol = false, min = SUGGEST_MIN } = {}) {
  const linked = new Set(groups.flatMap((g) => g.members));
  const no = new Set(dismissed);
  const list = entities.filter((e) => !linked.has(e.id) && nameKey(e.name));
  const pairs = [];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i]; const b = list[j];
      if (oneEachCol && a.col === b.col) continue;
      if (no.has(pairKey(a.id, b.id))) continue;
      const s = similarity(a.name, b.name);
      if (s >= min) pairs.push({ a, b, s });
    }
  }
  pairs.sort((p, q) => q.s - p.s);
  // 從最像的開始併成一組；品項：同一組裡每個倉庫只放一筆
  const groupOf = new Map();
  const sets = [];
  for (const { a, b, s } of pairs) {
    const ga = groupOf.get(a.id); const gb = groupOf.get(b.id);
    if (ga && ga === gb) continue;
    const members = [...(ga?.members || [a]), ...(gb?.members || [b])];
    if (oneEachCol && new Set(members.map((m) => m.col)).size !== members.length) continue;
    if ([...(ga?.members || []), ...(gb?.members || [])].some((m) => no.has(pairKey(m.id, a.id)) || no.has(pairKey(m.id, b.id)))) continue;
    const g = ga || gb || { members: [], score: s };
    if (ga && gb) { sets.splice(sets.indexOf(gb), 1); }
    else if (!ga && !gb) sets.push(g);
    g.members = members.filter((m, i, arr) => arr.findIndex((x) => x.id === m.id) === i);
    g.score = Math.min(g.score, s);
    g.members.forEach((m) => groupOf.set(m.id, g));
  }
  return sets.map((g) => ({ ids: g.members.map((m) => m.id), name: shortestName(g.members.map((m) => m.name)), score: g.score }))
    .sort((p, q) => q.score - p.score || q.ids.length - p.ids.length);
}

/** 組名：最短、不含括號的那個（「成人紙尿褲」） */
export function shortestName(names) {
  const clean = names.map((n) => String(n ?? '').replace(/[(（][^)）]*[)）]/g, '').trim()).filter(Boolean);
  return clean.sort((a, b) => a.length - b.length)[0] || String(names[0] ?? '');
}

export const RELATION_NAME_MAX = 40;
export const RELATION_KINDS = {
  item: { icon: '📦', label: '庫存品項', col: '倉庫' },
  asset: { icon: '🏷️', label: '財產', col: '單位' },
};
