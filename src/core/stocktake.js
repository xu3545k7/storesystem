/**
 * 📋 盤存表（純邏輯，前後端共用）
 *
 * 格式沿用機關原本的試算表：
 *   第 1 列：標題（例如「○○機關物品盤存表」）
 *   第 2 列：《類別》、中華民國 115年12月份
 *   第 3 列：編號｜名稱｜單位｜本月盤存｜本月進庫｜本月領用｜本月餘存｜備考
 *   本月餘存 ＝ 本月盤存 ＋ 本月進庫 − 本月領用
 *
 * 匯出（stocktakeSheet）：依進出紀錄算出某個月
 *   - 本月進庫 ＝ 進貨＋移轉入；本月領用 ＝ 領用出庫＋移轉出
 *   - 盤點調整、期初數量算進「本月盤存」（盤存＝點過的數量），備考註明本月的移轉、手動盤點調整
 * 匯入（readTables → planStocktake）：
 *   - 本月餘存當成「現在的實際數量」，跟系統不一樣的記成盤點調整
 *   - 表上有、系統沒有的品名 → 新增品項；單位、備考跟著表更新（表上空白的備考不清掉）
 *   - 系統有、表上沒有的 → 不動
 */
import { warehouseIdOf } from '../domain/warehouses.js';
import { monthKey } from '../domain/units.js';
import { fold } from '../shared/search.js';

export const STOCKTAKE_HEADERS = ['編號', '名稱', '單位', '本月盤存', '本月進庫', '本月領用', '本月餘存', '備考'];
export const STOCKTAKE_DEFAULT_TITLE = '物品盤存表';
export const STOCKTAKE_TITLE_MAX = 40;
export const STOCKTAKE_LABEL_MAX = 20;
export const STOCKTAKE_MAX_ROWS = 500;
export const STOCKTAKE_MAX_COUNT = 999999;
const NAME_MAX = 30;
const UNIT_MAX = 4;
const NOTE_MAX = 60;

const str = (v) => String(v ?? '').trim();
/** 比對用：全形半形、大小寫、空白都不管 */
export const nameKey = (s) => fold(s).replace(/\s+/g, '');
const pad2 = (n) => String(n).padStart(2, '0');

/** '2026-12' → '中華民國115年12月份' */
export function rocMonthText(month) {
  const [y, m] = String(month).split('-').map(Number);
  return `中華民國${y - 1911}年${m}月份`;
}

/** '2026-12' → '115年12月' */
export const rocMonthShort = (month) => {
  const [y, m] = String(month).split('-').map(Number);
  return `${y - 1911}年${m}月`;
};

/** 最近 n 個月（含這個月），新的在前：[{ value: '2026-12', label: '115年12月（本月）' }] */
export function monthOptions(at, n = 13) {
  const d = new Date(at);
  const list = [];
  for (let i = 0; i < n; i += 1) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    const value = `${x.getFullYear()}-${pad2(x.getMonth() + 1)}`;
    list.push({ value, label: `${rocMonthShort(value)}${i === 0 ? '（本月）' : i === 1 ? '（上個月）' : ''}` });
  }
  return list;
}

/** 這個月看到哪一天：本月 → 今天；以前的月份 → 月底（'2026-11-30'） */
export function asOfDate(month, at) {
  if (month === monthKey(at)) {
    const d = new Date(at);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  const [y, m] = month.split('-').map(Number);
  return `${month}-${pad2(new Date(y, m, 0).getDate())}`;
}

/** 倉庫名稱 → 表上的類別：「清潔用品庫存」→「清潔用品」 */
export function sheetLabel(warehouseName) {
  const name = str(warehouseName);
  return name.replace(/\s*(庫存|倉庫|倉)$/, '') || name;
}

/** 工作表名稱：「文具用品_1204」（工作表名稱不能有 []*?:/\） */
export const sheetName = (label, date) => `${String(label).replace(/[[\]*?:/\\]/g, '')}_${date.slice(5, 7)}${date.slice(8, 10)}`.slice(0, 31);

/** 備考後面自動加的說明（匯入時拿掉） */
const AUTO_NOTE = /\s*（本月含：[^）]*）\s*$/;
export const stripAutoNote = (note) => str(note).replace(AUTO_NOTE, '').trim();

/** 從盤存表匯入的、期初數量：算進「本月盤存」，備考不另外註明 */
const fromSheet = (m) => /盤存表|^期初/.test(m.note || '');
/** 期初數量（以前用進貨單登記的）：算進「本月盤存」，不算本月進庫 */
const isOpeningIn = (m) => m.type === 'IN' && /^期初/.test(m.note || '');

const signed = (n) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

/**
 * 某倉庫某個月的盤存表
 * @param {{ items: Object[], movements: Object[], warehouseId: string, month: string, at: string, order?: string[] }} p
 *   items = 未刪除的品項；order = 上次匯入時表上的順序（品項 id），其餘照建立順序排在後面
 * @returns {{ month, monthText, asOf, rows: {no, itemId, name, unit, opening, in, out, closing, note}[], totals: {opening, in, out, closing} }}
 */
export function stocktakeSheet({ items, movements, warehouseId, month, at, order = [] }) {
  const current = month === monthKey(at);
  const mine = items.filter((i) => warehouseIdOf(i) === warehouseId);
  const ids = new Set(mine.map((i) => i.id));
  const acc = new Map();
  const get = (id) => {
    if (!acc.has(id)) acc.set(id, { after: 0, in: 0, out: 0, adjust: 0, manual: 0, moveIn: 0, moveOut: 0, seen: false });
    return acc.get(id);
  };
  for (const m of movements) {
    if (!ids.has(m.itemId)) continue;
    const k = monthKey(m.createdAt);
    const a = get(m.itemId);
    if (k <= month) a.seen = true;
    if (k < month) continue;
    const delta = m.type === 'OUT' ? -m.qty : m.qty;
    if (k > month) { a.after += delta; continue; }
    if (m.type === 'IN' && !isOpeningIn(m)) a.in += m.qty;
    else if (m.type === 'TRANSFER_IN') { a.in += m.qty; a.moveIn += m.qty; }
    else if (m.type === 'OUT') a.out += m.qty;
    else if (m.type === 'TRANSFER_OUT') { a.out += Math.abs(m.qty); a.moveOut += Math.abs(m.qty); }
    else {
      a.adjust += delta; // 盤點調整、期初數量
      if (m.type === 'ADJUST' && !fromSheet(m)) a.manual += m.qty;
    }
  }
  const rank = new Map(order.map((id, i) => [id, i]));
  const sorted = mine
    .map((item, i) => ({ item, i }))
    .sort((x, y) => (rank.get(x.item.id) ?? 1e9 + x.i) - (rank.get(y.item.id) ?? 1e9 + y.i))
    .map((x) => x.item);
  const rows = [];
  for (const item of sorted) {
    const a = acc.get(item.id) || { after: 0, in: 0, out: 0, manual: 0, moveIn: 0, moveOut: 0, seen: false };
    const closing = item.stock - a.after;
    const opening = closing - a.in + a.out;
    const nonzero = opening || a.in || a.out || closing;
    // 停用的品項：有數字才列；以前的月份：那時候已經有的才列
    if (item.active === false && !nonzero) continue;
    if (!current && !a.seen && !nonzero) continue;
    const extra = [
      a.moveIn ? `移入 ${a.moveIn}` : '',
      a.moveOut ? `移出 ${a.moveOut}` : '',
      a.manual ? `盤點調整 ${signed(a.manual)}` : '',
    ].filter(Boolean);
    const note = [str(item.note), extra.length ? `（本月含：${extra.join('、')}）` : ''].filter(Boolean).join(' ');
    rows.push({ no: rows.length + 1, itemId: item.id, name: item.name, unit: item.unit, opening, in: a.in, out: a.out, closing, note, itemNote: str(item.note) });
  }
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
  return {
    month, monthText: rocMonthText(month), asOf: asOfDate(month, at), rows,
    totals: { opening: sum('opening'), in: sum('in'), out: sum('out'), closing: sum('closing') },
  };
}

/* ---------------- 讀表：試算表的一張工作表（二維陣列）→ 盤存表 ---------------- */

const HEADER_ALIASES = {
  no: ['編號', '項次', '序號', 'no', 'no.'],
  name: ['名稱', '品名', '品項', '品項名稱', '物品名稱', '名稱規格', '品名規格'],
  unit: ['單位'],
  opening: ['本月盤存', '盤存', '上月結存', '上月餘存', '期初'],
  in: ['本月進庫', '進庫', '本月進貨', '進貨', '入庫'],
  out: ['本月領用', '領用', '本月出庫', '出庫', '發放'],
  closing: ['本月餘存', '餘存', '本月結存', '結存', '實際數量', '現有數量', '盤點數量', '庫存數量', '數量'],
  note: ['備考', '備註', '說明'],
};
const headerOf = (cell) => {
  const k = nameKey(cell);
  if (!k) return '';
  return Object.keys(HEADER_ALIASES).find((col) => HEADER_ALIASES[col].includes(k)) || '';
};

/** 表頭列：要有名稱欄，還要有數量欄（餘存）或至少盤存欄 → { name: 1, unit: 2, … } */
function headerColumns(row) {
  const cols = {};
  (row || []).forEach((cell, i) => {
    const h = headerOf(cell);
    if (h && cols[h] === undefined) cols[h] = i;
  });
  return cols.name !== undefined && (cols.closing !== undefined || cols.opening !== undefined) ? cols : null;
}

/** 數字欄：空白 → null；'1,234' → 1234；看不懂 → NaN */
function num(v) {
  if (typeof v === 'number') return v;
  const s = str(v).replace(/[,，\s]/g, '');
  if (!s || s === '-' || s === '－') return null;
  return /^[-−]?\d+(\.\d+)?$/.test(s) ? Number(s.replace('−', '-')) : NaN;
}

const TOTAL_ROW = /^(總計|合計|小計|共計)$/;

/**
 * 一張工作表裡的盤存表（可以有好幾段：例如一個 CSV 放好幾個倉庫）
 * @param {Array<Array<string|number>>} grid
 * @returns {{ title: string, label: string, month: string, rows: {line, name, unit, count, note}[], skipped: {line, name, message}[] }[]}
 *   line = 試算表上的列號（從 1 開始）；count = 本月餘存（空白時用 盤存＋進庫−領用 算；看不懂的保留原字給 planStocktake 報錯）
 */
export function readTables(grid) {
  const rows = Array.isArray(grid) ? grid : [];
  const heads = [];
  rows.forEach((r, i) => { const cols = headerColumns(r); if (cols) heads.push({ at: i, cols }); });
  return heads.map((h, n) => {
    const from = n ? heads[n - 1].at + 1 : 0;
    const end = n + 1 < heads.length ? heads[n + 1].at : rows.length;
    // 表頭上面幾列：標題、《類別》、民國年月（上一段的資料列不算：只看表頭往上 4 列）
    const pre = rows.slice(Math.max(from, h.at - 4), h.at).flat().map(str).filter(Boolean);
    const title = pre.find((c) => c.includes('盤存表')) || '';
    const label = (pre.map((c) => c.match(/《\s*([^》]+?)\s*》/)).find(Boolean) || [])[1] || '';
    const ym = pre.map((c) => c.match(/(\d{2,4})\s*年\s*(\d{1,2})\s*月/)).find(Boolean);
    const month = ym ? `${Number(ym[1]) < 1000 ? Number(ym[1]) + 1911 : Number(ym[1])}-${pad2(Number(ym[2]))}` : '';
    const { cols } = h;
    const out = { title, label, month, rows: [], skipped: [] };
    // 下一段的標題列（下一個表頭往上）不是資料
    const stop = n + 1 < heads.length ? end - 4 : end;
    for (let i = h.at + 1; i < end; i += 1) {
      const r = rows[i] || [];
      const cell = (k) => (cols[k] === undefined ? '' : r[cols[k]]);
      const name = str(cell('name')).replace(/\s+/g, ' ');
      if (!name) continue;
      if (TOTAL_ROW.test(nameKey(name)) || TOTAL_ROW.test(nameKey(cell('no')))) continue;
      if (i >= stop && (name.includes('盤存表') || /《.*》/.test(name))) continue;
      const line = i + 1;
      const v = { opening: num(cell('opening')), in: num(cell('in')), out: num(cell('out')), closing: num(cell('closing')) };
      let count = v.closing;
      if (count === null) {
        if (v.opening === null && v.in === null && v.out === null) { out.skipped.push({ line, name, message: '沒有填數量，略過' }); continue; }
        count = (v.opening || 0) + (v.in || 0) - (v.out || 0);
      }
      if (Number.isNaN(count)) count = str(cell('closing'));
      out.rows.push({ line, name, unit: str(cell('unit')), count, note: stripAutoNote(cell('note')) });
    }
    return out;
  }).filter((t) => t.rows.length || t.skipped.length);
}

/* ---------------- 比對：表上的 vs 倉庫現在的 ---------------- */

/**
 * 匯入前的比對（後端用同一個函式決定要寫什麼）
 * @param {Object[]} items 這個倉庫現在的品項（未刪除）
 * @param {Object[]} rows 表上的列 { line, name, unit, count, note }
 * @param {{ reservedOf?: (item) => number }} opts
 * @returns {{
 *   create: {line, name, unit, count, note}[],
 *   change: {line, itemId, name, unit, stock, count, diff, unitFrom?, noteFrom?, note?}[],
 *   same: number,
 *   missing: {itemId, name, unit, stock}[],
 *   errors: {line, name, message}[],
 *   warnings: string[],
 *   order: string[],
 * }}
 *   change 包含數量不同、單位不同、備考不同的（diff = 0 代表只改單位或備考）
 *   order = 表上的品名順序（同名不同單位的已經加上單位），匯出時照這個順序
 */
export function planStocktake(items, rows, { reservedOf = () => 0 } = {}) {
  const plan = { create: [], change: [], same: 0, missing: [], errors: [], warnings: [], order: [] };
  const list = Array.isArray(rows) ? rows : [];
  if (list.length > STOCKTAKE_MAX_ROWS) {
    plan.errors.push({ line: 0, name: '', message: `一次最多 ${STOCKTAKE_MAX_ROWS} 列，請分成幾個檔案` });
    return plan;
  }
  const byKey = new Map(items.map((i) => [nameKey(i.name), i]));
  const seen = new Map(); // nameKey → 第一次出現的列
  for (const raw of list) {
    const line = Number(raw?.line) || 0;
    let name = str(raw?.name).replace(/\s+/g, ' ');
    const unit = str(raw?.unit);
    const note = stripAutoNote(raw?.note).slice(0, NOTE_MAX);
    const count = typeof raw?.count === 'number' ? raw.count : num(raw?.count);
    const fail = (message) => plan.errors.push({ line, name, message });
    if (!name) { fail('沒有名稱'); continue; }
    // 同名不同單位（例如盒、支各一列）→ 第二個加上單位：「13MM彩色長尾夾（支）」
    const first = seen.get(nameKey(name));
    if (first) {
      if (unit && first.unit && nameKey(unit) !== nameKey(first.unit) && !seen.has(nameKey(`${name}（${unit}）`))) {
        name = `${name}（${unit}）`;
      } else { fail(`和第 ${first.line} 列同名，這一列略過（要分開請改名）`); continue; }
    }
    if (name.length > NAME_MAX) { fail(`名稱最多 ${NAME_MAX} 字`); continue; }
    if (count === null || count === undefined || count === '') { fail('沒有填本月餘存'); continue; }
    if (typeof count !== 'number' || Number.isNaN(count)) { fail(`本月餘存「${raw.count}」不是數字`); continue; }
    if (!Number.isInteger(count)) { fail(`本月餘存 ${count} 不是整數`); continue; }
    if (count < 0) { fail(`本月餘存 ${count} 是負的`); continue; }
    if (count > STOCKTAKE_MAX_COUNT) { fail(`本月餘存最多 ${STOCKTAKE_MAX_COUNT}`); continue; }
    if (unit.length > UNIT_MAX) { fail(`單位「${unit}」最多 ${UNIT_MAX} 字`); continue; }
    seen.set(nameKey(name), { line, unit });
    plan.order.push(name);
    const item = byKey.get(nameKey(name));
    if (!item) {
      if (!unit) { fail('新品項要填單位'); continue; }
      plan.create.push({ line, name, unit, count, note });
      continue;
    }
    const ch = { line, itemId: item.id, name: item.name, unit: unit || item.unit, stock: item.stock, count, diff: count - item.stock };
    if (unit && unit !== item.unit) ch.unitFrom = item.unit;
    if (note && note !== str(item.note)) { ch.note = note; ch.noteFrom = str(item.note); }
    if (!ch.diff && ch.unitFrom === undefined && ch.note === undefined) { plan.same += 1; continue; }
    plan.change.push(ch);
    const res = reservedOf(item);
    if (ch.diff < 0 && res > count) plan.warnings.push(`「${item.name}」已經有人申請 ${res} ${ch.unit} 還沒領，改成 ${count} 之後不夠發`);
  }
  plan.missing = items
    .filter((i) => i.active !== false && !seen.has(nameKey(i.name)))
    .map((i) => ({ itemId: i.id, name: i.name, unit: i.unit, stock: i.stock }));
  return plan;
}

/**
 * ✏️ 直接改盤存表（只有本月）：檢查畫面送來的修改
 *   count：本月餘存（＝現在的實際數量），跟系統不一樣的記成盤點調整
 *   was：畫面上看到的數量；跟系統現在的不一樣 → 有人剛領用／進貨，請重新整理（避免蓋掉）
 *   unit、note：改品項（備考可以清空）
 * @param {Object[]} items 這個倉庫的品項
 * @param {{itemId, count?, was?, unit?, note?}[]} changes
 * @returns {{ ok, errors: string[], warnings: string[], value: {itemId, name, stock, count?, diff?, unit?, unitFrom?, note?, noteFrom?}[] }}
 */
export function planSheetEdit(items, changes, { reservedOf = () => 0 } = {}) {
  const errors = [];
  const warnings = [];
  const value = [];
  const list = Array.isArray(changes) ? changes : [];
  if (!list.length) errors.push('沒有要改的');
  if (list.length > STOCKTAKE_MAX_ROWS) errors.push(`一次最多改 ${STOCKTAKE_MAX_ROWS} 列`);
  const byId = new Map(items.map((i) => [i.id, i]));
  const seen = new Set();
  for (const raw of list.slice(0, STOCKTAKE_MAX_ROWS)) {
    const item = byId.get(str(raw?.itemId));
    if (!item) { errors.push('有品項找不到（可能剛被刪除），請重新整理'); continue; }
    if (seen.has(item.id)) { errors.push(`「${item.name}」重複了`); continue; }
    seen.add(item.id);
    const fail = (m) => errors.push(`「${item.name}」${m}`);
    const ch = { itemId: item.id, name: item.name, stock: item.stock };
    if (raw.count !== undefined) {
      const count = num(raw.count);
      if (count === null) { fail('的本月餘存沒有填'); continue; }
      if (Number.isNaN(count)) { fail(`的本月餘存「${raw.count}」不是數字`); continue; }
      if (!Number.isInteger(count)) { fail(`的本月餘存 ${count} 不是整數`); continue; }
      if (count < 0) { fail(`的本月餘存 ${count} 是負的`); continue; }
      if (count > STOCKTAKE_MAX_COUNT) { fail(`的本月餘存最多 ${STOCKTAKE_MAX_COUNT}`); continue; }
      const was = raw.was === undefined ? item.stock : num(raw.was);
      if (count !== item.stock && was !== item.stock) { fail(`剛剛有人進貨或領用（系統現在是 ${item.stock}），請重新整理再改`); continue; }
      if (count !== item.stock) { ch.count = count; ch.diff = count - item.stock; }
    }
    if (raw.unit !== undefined) {
      const unit = str(raw.unit);
      if (!unit) { fail('的單位不能空白'); continue; }
      if (unit.length > UNIT_MAX) { fail(`的單位「${unit}」最多 ${UNIT_MAX} 字`); continue; }
      if (unit !== item.unit) { ch.unit = unit; ch.unitFrom = item.unit; }
    }
    if (raw.note !== undefined) {
      const note = stripAutoNote(raw.note).slice(0, NOTE_MAX);
      if (note !== str(item.note)) { ch.note = note; ch.noteFrom = str(item.note); }
    }
    if (ch.diff === undefined && ch.unitFrom === undefined && ch.noteFrom === undefined) continue;
    value.push(ch);
    const res = reservedOf(item);
    if (ch.diff < 0 && res > ch.count) warnings.push(`「${item.name}」已經有人申請 ${res} ${ch.unit || item.unit} 還沒領，改成 ${ch.count} 之後不夠發`);
  }
  return { ok: !errors.length, errors, warnings, value };
}

/** 這次匯入會不會改到東西 */
export const planHasWork = (plan) => !!(plan && (plan.create.length || plan.change.length));

/** 標題、類別：清掉前後空白、限制長度 */
export const cleanTitle = (s) => str(s).replace(/\s+/g, ' ').slice(0, STOCKTAKE_TITLE_MAX);
export const cleanLabel = (s) => str(s).replace(/[《》]/g, '').slice(0, STOCKTAKE_LABEL_MAX);

/**
 * 依名稱猜表要匯到哪個倉庫：《文具用品》、工作表「文具用品_1202」→「文具庫存」
 * @param {{ label?: string, sheet?: string }} t
 * @param {{id, name}[]} warehouses
 * @param {Record<string, string>} labels 以前匯入時記下的類別（倉庫 id → 類別）
 */
export function guessWarehouse(t, warehouses, labels = {}) {
  const words = [t.label, String(t.sheet || '').replace(/[_\-\s]*\d+$/, '')].map(nameKey).filter(Boolean);
  if (!words.length) return '';
  const exact = warehouses.find((w) => words.includes(nameKey(labels[w.id])));
  if (exact) return exact.id;
  let best = '';
  let score = 0;
  for (const w of warehouses) {
    const n = nameKey(sheetLabel(w.name));
    for (const k of words) {
      let s = 0;
      if (n === k) s = 100;
      else if (n.includes(k) || k.includes(n)) s = 50 + Math.min(n.length, k.length);
      else s = [...new Set(k)].filter((c) => n.includes(c)).length * 10 / Math.max(n.length, k.length);
      if (s > score) { score = s; best = w.id; }
    }
  }
  return score >= 5 ? best : '';
}
