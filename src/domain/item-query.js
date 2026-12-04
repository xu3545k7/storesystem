/**
 * 庫存清單的搜尋、篩選、排序（「📊 目前庫存」「⚙️ 品項設定」共用）
 *
 * 只在畫面上整理，不改資料：搜尋名稱與備註 → 依狀態篩選 → 排序。
 * 篩選鈕上的數字＝符合目前搜尋的品項裡，各狀態有幾個。
 */
import { stockStatus } from './inventory.js';
import { searchWords, matchesWords } from '../shared/search.js';

const statusKey = (i) => stockStatus(i).key;

/** 篩選：目前庫存（只列啟用中的品項） */
export const STOCK_FILTERS = {
  restock: (i) => statusKey(i) !== 'ok',
  empty: (i) => ['empty', 'short'].includes(statusKey(i)),
  low: (i) => statusKey(i) === 'low',
  ok: (i) => statusKey(i) === 'ok',
  reserved: (i) => i.reserved > 0,
  moved: (i) => !!(i.monthIn || i.monthOut),
};

/** 篩選：品項設定（停用的也列） */
export const ITEM_FILTERS = {
  active: (i) => i.active,
  inactive: (i) => !i.active,
  noimage: (i) => !i.image,
  nosafety: (i) => !i.safety_stock,
};

const STATUS_ORDER = { short: 0, empty: 1, low: 2, ok: 3 };
const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'zh-Hant-TW', { numeric: true });
const num = (key) => (a, b) => (Number(a[key]) || 0) - (Number(b[key]) || 0);

/** 排序：key → 比較方式＋預設方向（數量類預設「少的在前」，本月進出、已申請預設「多的在前」） */
export const ITEM_SORTS = {
  name: { cmp: byName, dir: 'asc' },
  available: { cmp: num('available'), dir: 'asc' },
  stock: { cmp: num('stock'), dir: 'asc' },
  reserved: { cmp: num('reserved'), dir: 'desc' },
  safety: { cmp: num('safety_stock'), dir: 'desc' },
  monthIn: { cmp: num('monthIn'), dir: 'desc' },
  monthOut: { cmp: num('monthOut'), dir: 'desc' },
  status: { cmp: (a, b) => STATUS_ORDER[statusKey(a)] - STATUS_ORDER[statusKey(b)] || num('available')(a, b), dir: 'asc' },
};

/** 某種排序的預設方向（'' ＝ 原本順序） */
export const defaultSortDir = (sort) => ITEM_SORTS[sort]?.dir || 'asc';

/**
 * @param {object[]} items 品項（summary.items 的格式）
 * @param {{ q?: string, filter?: string, sort?: string, dir?: 'asc'|'desc' }} opts
 * @param {'stock'|'items'} kind 哪一個分頁（決定有哪些篩選）
 * @returns {{ rows: object[], words: string[], total: number, matched: number, counts: Record<string, number>, filtered: boolean }}
 */
export function queryItems(items, { q = '', filter = '', sort = '', dir = '' } = {}, kind = 'stock') {
  const filters = kind === 'items' ? ITEM_FILTERS : STOCK_FILTERS;
  const words = searchWords(q);
  const found = items.filter((i) => matchesWords(words, i.name, i.note));
  const counts = Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, found.filter(f).length]));
  const test = filters[filter];
  const rows = (test ? found.filter(test) : found).map((item, at) => ({ item, at }));
  const by = ITEM_SORTS[sort];
  if (by) {
    const sign = (dir || by.dir) === 'desc' ? -1 : 1;
    // 一樣的時候照原本順序
    rows.sort((a, b) => by.cmp(a.item, b.item) * sign || a.at - b.at);
  }
  return { rows: rows.map((r) => r.item), words, total: items.length, matched: found.length, counts, filtered: !!(words.length || test) };
}
