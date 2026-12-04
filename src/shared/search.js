/**
 * 打字搜尋共用：全形半形、大小寫當成一樣（「Ａ４」＝「a4」），空白分開的每個詞都要找得到
 */
import { esc } from './html.js';

/** 比對用的字（全形 → 半形、英文小寫） */
export const fold = (s) => String(s ?? '').normalize('NFKC').toLowerCase();

/** 搜尋框的字 → 要找的詞（空白分開） */
export const searchWords = (q) => fold(q).trim().split(/\s+/).filter(Boolean);

/** 每個詞都出現在其中一個欄位才算符合 */
export function matchesWords(words, ...fields) {
  if (!words.length) return true;
  const hay = fields.map(fold).join('\n');
  return words.every((w) => hay.includes(w));
}

/**
 * 把符合的字標黃（回傳已跳脫的 HTML）
 * @param {string} text 原本的字
 * @param {string[]} words searchWords 的結果
 */
export function markWords(text, words) {
  const raw = String(text ?? '');
  if (!words?.length || !raw) return esc(raw);
  const chars = [...raw];
  let folded = '';
  const at = []; // folded 的第幾個字 → 原本第幾個字
  chars.forEach((c, i) => {
    const f = fold(c);
    for (let k = 0; k < f.length; k++) at.push(i);
    folded += f;
  });
  const hit = new Array(chars.length).fill(false);
  for (const w of words) {
    for (let from = folded.indexOf(w); from !== -1; from = folded.indexOf(w, from + 1)) {
      for (let k = from; k < from + w.length; k++) hit[at[k]] = true;
    }
  }
  let out = '';
  for (let i = 0; i < chars.length;) {
    let j = i;
    while (j < chars.length && hit[j] === hit[i]) j++;
    const seg = esc(chars.slice(i, j).join(''));
    out += hit[i] ? `<mark class="bg-yellow-200 text-inherit rounded px-0.5">${seg}</mark>` : seg;
    i = j;
  }
  return out;
}
