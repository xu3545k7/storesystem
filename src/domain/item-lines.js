/**
 * 一張單領好幾樣：「品項清單」欄位（type: 'itemlist'）
 *
 * 值 = [{ item: 品名, qty: 數量, warehouseId: 從哪個倉庫領 }]（像購物清單；同一樣東西只會出現一次）
 * 庫存連動、數量管控的 item_field 指向這個欄位時，qty_field 不用（數量在每一行裡）。
 *
 * 領用一律「一張單可以領好幾樣」，不用另外開：
 *   - 存流程時（validateWorkflow）、舊資料升級時（toMultiItem），品項欄位還是下拉選單的自動改成品項清單。
 *   - 舊的單（品項下拉選單＋數量欄位，一張一樣）照常可用：linesOf 一律轉成「一行」，
 *     已申請未領、扣帳、領用上限、補貨提醒都用同一套計算。
 *   - 舊的寫法送來（品項是一個品名、數量在 qty_key）也接受，當成一行（coerceLines）。
 */
import { calcText } from './calc.js';
import { recordWarehouseId } from './warehouses.js';

/** 一張單最多幾樣 */
import { isFileField, filesText, FILE_ID_RE } from './attachments.js';
export const ITEMLIST_MAX_LINES = 30;
/** 每一樣的數量上限（欄位沒設定 max 時） */
export const ITEMLIST_DEFAULT_MAX = 99;

export const isItemList = (f) => f?.type === 'itemlist';

/** 流程的品項欄位是不是品項清單（一張單可以領好幾樣） */
export const multiItem = (cfg, fields = []) => !!cfg?.item_field && isItemList(fields.find((f) => f.key === cfg.item_field));

/**
 * 整理成乾淨的清單：去掉空白、數量轉成整數、同一個倉庫的同一樣東西合併
 * @param {*} value 陣列，或 JSON 字串（表單的隱藏欄位）
 * @returns {{ item: string, qty: number, warehouseId: string }[]}
 */
export function normalizeLines(value) {
  let v = value;
  if (typeof v === 'string') {
    try { v = v.trim() ? JSON.parse(v) : []; } catch { return []; }
  }
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const raw of v) {
    const item = String(raw?.item ?? '').trim();
    const qty = Number(raw?.qty);
    const warehouseId = String(raw?.warehouseId ?? '').trim();
    if (!item) continue;
    const same = out.find((l) => l.item === item && l.warehouseId === warehouseId);
    if (same) same.qty += qty;
    else out.push({ item, qty, warehouseId });
  }
  return out;
}

/**
 * 品項清單欄位的值 → 一行一行
 * 舊的寫法（品項是一個品名、數量在 f.qty_key 那一欄，沒記就看 qty）也接受，當成一行；沒有數量就是 1
 */
export function coerceLines(f, v, data = {}) {
  if (typeof v === 'string' && v.trim() && !v.trim().startsWith('[')) {
    const q = data?.[f?.qty_key || 'qty'];
    return normalizeLines([{ item: v, qty: q === undefined || q === null || q === '' ? 1 : q }]);
  }
  return normalizeLines(v);
}

/**
 * 領用一律「一張單可以領好幾樣」：庫存連動／數量管控的品項欄位如果還是下拉選單（舊的一張一樣），
 * 改成品項清單；原本的數量欄位沒有別的地方用到就拿掉（數量在清單的每一行裡，記在 qty_key 給舊的寫法用）。
 * 直接改傳進來的流程。
 * @returns {boolean} 有沒有改
 */
export function toMultiItem(wf) {
  if (!Array.isArray(wf?.fields)) return false;
  const cfgs = [wf.inventory, wf.quota].filter((c) => c && typeof c === 'object');
  const keys = [...new Set(cfgs.filter((c) => c.enabled && c.item_field).map((c) => c.item_field))];
  let changed = false;
  for (const key of keys) {
    const f = wf.fields.find((x) => x.key === key);
    if (f?.type !== 'select') continue;
    const mine = cfgs.filter((c) => c.item_field === key);
    const qtyKeys = [...new Set(mine.map((c) => c.qty_field).filter(Boolean))];
    const qtyF = wf.fields.find((x) => qtyKeys.includes(x.key) && x.type === 'stepper');
    f.type = 'itemlist';
    f.max = Number(qtyF?.max) || Number(f.max) || ITEMLIST_DEFAULT_MAX;
    if (qtyKeys[0]) f.qty_key = qtyKeys[0];
    mine.forEach((c) => { c.qty_field = ''; });
    const drop = qtyKeys.filter((k) => !cfgs.some((c) => c.qty_field === k));
    if (drop.length && wf.fields.length > drop.length) {
      wf.fields = wf.fields.filter((x) => !drop.includes(x.key));
      if (Array.isArray(wf.summary_fields)) wf.summary_fields = wf.summary_fields.filter((k) => !drop.includes(k));
    }
    changed = true;
  }
  return changed;
}

/** 「原子筆 × 2、膠帶 × 1」 */
export const linesText = (lines) => normalizeLines(lines).map((l) => `${l.item} × ${l.qty}`).join('、');

/** 卡片摘要：最多列 2 樣，「原子筆 × 2、膠帶 × 1 等 5 樣」 */
export function linesShort(lines, max = 2) {
  const list = normalizeLines(lines);
  if (list.length <= max) return linesText(list);
  return `${linesText(list.slice(0, max))} 等 ${list.length} 樣`;
}

/** 任何欄位的值 → 顯示用的文字（品項清單轉成「A × 2、B × 1」；其他照原樣） */
export function fieldText(f, v) {
  if (f?.type === 'calc') return calcText(f, v); // 🧮 千分位＋單位
  // 📎 附件：檔名（「報價單.pdf、照片.jpg」）
  if (isFileField(f) || (Array.isArray(v) && v.length && v.every((x) => x && FILE_ID_RE.test(String(x.id))))) return filesText(v);
  if (isItemList(f) || Array.isArray(v)) return linesText(v);
  return v === undefined || v === null ? '' : String(v);
}

/**
 * 要領哪些東西
 * @param {{ item_field, qty_field }} cfg 庫存連動或數量管控的設定
 * @param {object[]} fields 流程（或單據快照）的欄位
 * @param {object} data 表單內容
 * @param {string} [warehouseId] 舊的單（一張一樣）從哪個倉庫領；清單裡沒寫倉庫的行也用它
 * @returns {{ item: string, qty: number, warehouseId: string }[]}
 */
export function linesOf(cfg, fields = [], data = {}, warehouseId = '') {
  if (!cfg?.item_field) return [];
  const v = data?.[cfg.item_field];
  if (multiItem(cfg, fields) || Array.isArray(v)) {
    return coerceLines(fields.find((f) => f.key === cfg.item_field), v, data).map((l) => ({ ...l, warehouseId: l.warehouseId || warehouseId }));
  }
  const item = String(v ?? '').trim();
  return item ? [{ item, qty: Number(data?.[cfg.qty_field]) || 0, warehouseId }] : [];
}

/** 單據要領哪些東西（依單據快照；舊的單用單據的倉庫） */
export const recordLines = (rec, cfg = rec?.snapshot?.inventory) => linesOf(cfg, rec?.snapshot?.fields || [], rec?.data || {}, recordWarehouseId(rec));

/** 單據從哪些倉庫領（依清單順序，不重複） */
export function recordWarehouseIds(rec) {
  if (Array.isArray(rec?.warehouseIds) && rec.warehouseIds.length) return rec.warehouseIds;
  const one = recordWarehouseId(rec);
  return one ? [one] : [];
}
