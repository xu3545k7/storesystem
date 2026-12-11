/**
 * 庫存規則（純邏輯，前後端共用）：倉庫與品項驗證、待出庫計算、庫存總覽、進出紀錄篩選
 */
import { isActive } from '../domain/constants.js';
import { warehouseIdOf, warehouseIdsOf, recordWarehouseId, WAREHOUSE_NAME_MAX } from '../domain/warehouses.js';
import { recordLines } from '../domain/item-lines.js';
import { cleanSlots } from './workflow-rules.js';
import { monthKey } from '../domain/units.js';
import { MOVEMENT_TYPES, MAX_IMAGE_CHARS } from '../domain/inventory.js';
import { paginate } from './query.js';
import { termOf } from '../domain/terms.js';

const str = (v) => String(v ?? '').trim();
const intOr = (v, fallback = NaN) => (String(v ?? '').trim() === '' ? fallback : Number(v));

/** 品項設定 */
/** @param {{ others?: Object[], existing?: Object|null, terms?: Object }} opts terms = 用詞設定（錯誤訊息用） */
export function validateItem(input = {}, { others = [], existing = null, terms = {} } = {}) {
  const errors = [];
  const name = existing ? existing.name : str(input.name); // 名稱要對應流程選項，建立後不可改
  if (!existing) {
    if (!name) errors.push('請輸入品項名稱');
    else if (name.length > 30) errors.push('品項名稱最多 30 字');
    else if (others.some((i) => i.name === name)) errors.push(`已有「${name}」這個品項`);
  }
  const unit = str(input.unit);
  if (!unit) errors.push('請輸入單位（例如：箱、盒）');
  else if (unit.length > 4) errors.push('單位最多 4 字');
  const safety = intOr(input.safety_stock, 0);
  if (!Number.isInteger(safety) || safety < 0 || safety > 99999) errors.push(`${termOf(terms, 'stock.minimum')}需為 0–99999 的整數`);
  const image = str(input.image);
  if (image && !/^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/.test(image) && !/^https?:\/\//.test(image)) errors.push('圖片格式不支援');
  else if (image.length > MAX_IMAGE_CHARS) errors.push('圖片太大，請換一張較小的照片');
  return {
    ok: errors.length === 0,
    value: { ...(existing ? { id: existing.id } : {}), name, unit, safety_stock: safety, note: str(input.note).slice(0, 60), category: str(input.category).slice(0, 10), image, active: input.active !== false },
    errors,
  };
}

/** 進貨登記 */
export const RECEIPT_MAX_LINES = 30;

/**
 * 進貨單：一張單可以有多個品項；每一行是「現有品項」或「新品項」
 *
 * input = { date?, supplier?, note?, lines: [{ itemId, qty } | { newName, unit, qty }] }
 * 舊格式 { itemId, qty, … }（單一品項）也接受，視為一行。
 * 新品項建立時：最低庫存 0、沒有圖片。同一張單重複的新品項名稱只建立一次。
 *
 * @param {{ items?: Object[] }} opts items = 目前所有品項（檢查現有品項、新名稱是否重複）
 * @returns {{ ok, errors, value: { date, supplier, note, lines: [{ itemId, name, unit, qty, isNew }], newItems: [{ name, unit }] } }}
 */
export function validateReceipt(input = {}, { items = [] } = {}) {
  const errors = [];
  const rawLines = Array.isArray(input.lines) ? input.lines : (input.itemId !== undefined ? [{ itemId: input.itemId, qty: input.qty }] : []);
  if (!rawLines.length) errors.push('請至少填一個品項');
  if (rawLines.length > RECEIPT_MAX_LINES) errors.push(`一張進貨單最多 ${RECEIPT_MAX_LINES} 個品項`);
  const lines = [];
  const newItems = new Map(); // 名稱 → 單位
  rawLines.slice(0, RECEIPT_MAX_LINES).forEach((l, i) => {
    const n = rawLines.length > 1 ? `第 ${l?.row ?? i + 1} 行：` : ''; // row：畫面上的行號（略過空白行時對得上）
    const qty = intOr(l?.qty);
    const qtyOk = Number.isInteger(qty) && qty >= 1 && qty <= 99999;
    if (!qtyOk) errors.push(`${n}進貨數量需為 1–99999 的整數`);
    const itemId = str(l?.itemId);
    const newName = str(l?.newName);
    if (itemId) {
      const item = items.find((x) => x.id === itemId);
      if (!item) errors.push(`${n}找不到這個品項，請重新選擇`);
      else if (!item.active) errors.push(`${n}「${item.name}」已停用，請先到品項設定啟用`);
      else if (qtyOk) lines.push({ itemId, name: item.name, unit: item.unit, qty, isNew: false });
      return;
    }
    if (l?.newName === undefined && l?.unit === undefined) { errors.push(`${n}請選擇品項`); return; }
    const unit = str(l?.unit);
    const before = errors.length;
    if (!newName) errors.push(`${n}請輸入新品項名稱`);
    else if (newName.length > 30) errors.push(`${n}品項名稱最多 30 字`);
    else {
      const same = items.find((x) => x.name === newName);
      if (same) errors.push(same.active ? `${n}已經有「${newName}」，請直接從清單選` : `${n}已經有「${newName}」（已停用），請先到品項設定啟用`);
      else if (newItems.has(newName) && newItems.get(newName) !== unit) errors.push(`${n}「${newName}」在這張單出現兩次，單位不一致`);
    }
    if (!unit) errors.push(`${n}請輸入新品項的單位（例如：箱、盒）`);
    else if (unit.length > 4) errors.push(`${n}單位最多 4 字`);
    if (errors.length === before) {
      newItems.set(newName, unit);
      if (qtyOk) lines.push({ itemId: '', name: newName, unit, qty, isNew: true });
    }
  });
  const date = str(input.date);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.push('進貨日期格式不正確');
  const supplier = str(input.supplier);
  if (supplier.length > 30) errors.push('供應商最多 30 字');
  const note = str(input.note);
  if (note.length > 100) errors.push('備註最多 100 字');
  return {
    ok: errors.length === 0,
    value: { date, supplier, note, lines, newItems: [...newItems].map(([name, unit]) => ({ name, unit })) },
    errors,
  };
}

/** 進貨單號：IN-YYYYMMDD-001（依登記日期，每天重新編號） */
export function nextReceiptNo(movements, day) {
  const prefix = `IN-${day.replace(/-/g, '')}-`;
  const max = movements.reduce((n, m) => (m.receiptNo?.startsWith(prefix) ? Math.max(n, Number(m.receiptNo.slice(prefix.length)) || 0) : n), 0);
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

export const TRANSFER_MAX_LINES = 30;

/**
 * 倉庫之間移轉：從這個倉庫把幾個品項移到另一個倉庫
 *
 * input = { fromWarehouseId, toWarehouseId, note?, lines: [{ itemId, qty }] }
 *   - 最多只能移「剩餘可領」：已經有人申請、還沒領走的不能移
 *   - 目的倉庫有同名品項 → 數量加上去（單位要一樣）；沒有 → 新增品項（名稱、單位、圖片沿用，最低庫存 0）
 *   - 同一個品項寫了好幾行 → 合併計算
 * @param {{ fromItems: object[], toItems: object[], availableOf: (item) => number }} ctx
 * @returns {{ ok, errors, value: { fromWarehouseId, toWarehouseId, note, lines: [{ itemId, name, unit, qty, toItemId, isNew }] } }}
 */
export function validateTransfer(input = {}, { fromItems = [], toItems = [], availableOf = (i) => i.stock } = {}) {
  const errors = [];
  const fromWarehouseId = str(input.fromWarehouseId);
  const toWarehouseId = str(input.toWarehouseId);
  if (!fromWarehouseId) errors.push('請選擇從哪個倉庫移出');
  if (!toWarehouseId) errors.push('請選擇要移到哪個倉庫');
  else if (toWarehouseId === fromWarehouseId) errors.push('移出和移入不能是同一個倉庫');
  const rawLines = Array.isArray(input.lines) ? input.lines : [];
  if (!rawLines.length) errors.push('請至少選一個品項');
  if (rawLines.length > TRANSFER_MAX_LINES) errors.push(`一次最多移轉 ${TRANSFER_MAX_LINES} 個品項`);
  const merged = new Map(); // itemId → 數量
  rawLines.slice(0, TRANSFER_MAX_LINES).forEach((l, i) => {
    const n = rawLines.length > 1 ? `第 ${l?.row ?? i + 1} 行：` : '';
    const itemId = str(l?.itemId);
    const qty = intOr(l?.qty);
    if (!itemId) { errors.push(`${n}請選擇品項`); return; }
    const item = fromItems.find((x) => x.id === itemId);
    if (!item) { errors.push(`${n}這個倉庫沒有這個品項，請重新選擇`); return; }
    if (!Number.isInteger(qty) || qty < 1 || qty > 99999) { errors.push(`${n}「${item.name}」的數量需為 1–99999 的整數`); return; }
    merged.set(itemId, (merged.get(itemId) || 0) + qty);
  });
  const lines = [];
  merged.forEach((qty, itemId) => {
    const item = fromItems.find((x) => x.id === itemId);
    const available = Math.max(0, availableOf(item));
    if (qty > available) {
      errors.push(`「${item.name}」最多只能移 ${available} ${item.unit}（剩餘可領；已經有人申請、還沒領的不能移）`);
      return;
    }
    const same = toItems.find((x) => x.name === item.name);
    if (same && same.unit !== item.unit) { errors.push(`「${item.name}」兩邊的單位不一樣（${item.unit}／${same.unit}），請先到品項設定改成一樣`); return; }
    if (same && !same.active) { errors.push(`目的倉庫的「${item.name}」已停用，請先到品項設定啟用`); return; }
    lines.push({ itemId, name: item.name, unit: item.unit, qty, toItemId: same?.id || '', isNew: !same });
  });
  const note = str(input.note);
  if (note.length > 100) errors.push('說明最多 100 字');
  return { ok: errors.length === 0, value: { fromWarehouseId, toWarehouseId, note, lines }, errors };
}

/** 移轉單號：TR-YYYYMMDD-001（每天重新編號） */
export function nextTransferNo(movements, day) {
  const prefix = `TR-${day.replace(/-/g, '')}-`;
  const max = movements.reduce((n, m) => (m.transferNo?.startsWith(prefix) ? Math.max(n, Number(m.transferNo.slice(prefix.length)) || 0) : n), 0);
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

/** 盤點調整：輸入實際數量 */
export function validateAdjustment(input = {}) {
  const errors = [];
  const counted = intOr(input.counted);
  if (!str(input.itemId)) errors.push('請選擇品項');
  if (!Number.isInteger(counted) || counted < 0 || counted > 99999) errors.push('實際數量需為 0–99999 的整數');
  const reason = str(input.reason);
  if (!reason) errors.push('請填寫調整原因');
  else if (reason.length > 100) errors.push('調整原因最多 100 字');
  return { ok: errors.length === 0, value: { itemId: str(input.itemId), counted, reason }, errors };
}

/** 品項的識別：同名品項可以在不同倉庫 */
export const stockKey = (warehouseId, name) => `${warehouseId}::${name}`;

/** 待出庫：進行中、流程有啟用庫存、還沒扣帳的單據，依「倉庫＋品項」加總（key 見 stockKey） */
export function reservedByItem(records) {
  const map = {};
  records.forEach((r) => {
    const cfg = r.snapshot?.inventory;
    if (!cfg?.enabled || cfg.direction === 'in' || r.stockOut || !isActive(r)) return; // 補貨單不佔剩餘可領
    // 一張單可以領好幾樣，每一樣從自己的倉庫領（業務可以連好幾個倉庫）
    recordLines(r, cfg).forEach((l) => {
      const key = stockKey(l.warehouseId, l.item);
      map[key] = (map[key] || 0) + (Number(l.qty) || 0);
    });
  });
  return map;
}

/** 某個品項的已申請未領 */
export const reservedOf = (reservedMap, item) => reservedMap[stockKey(warehouseIdOf(item), item.name)] || 0;

/** 有庫存連動的業務會不會從這個倉庫領 */
export const usesWarehouse = (wf, warehouseId) => !!wf?.inventory?.enabled && warehouseIdsOf(wf.inventory).includes(warehouseId);

/** 連到某倉庫的申請業務（啟用中、有庫存連動；含同時連好幾個倉庫的） */
export const linkedWorkflowsOf = (workflows, warehouseId) => workflows.filter((w) => w.active && usesWarehouse(w, warehouseId));

/**
 * 有庫存連動的流程：品項欄位的選項 = 所選倉庫（可以好幾個，依設定順序）的啟用中品項（新增品項馬上就能申請）
 * 同名品項在兩個倉庫都有時選項只列一次（填單時看圖選，會分倉庫顯示）
 * 讀取流程時套用；儲存時這個欄位的選項不必填
 */
export function withInventoryOptions(workflows, items) {
  return workflows.map((wf) => {
    const cfg = wf.inventory;
    if (!cfg?.enabled || !cfg.item_field) return wf;
    const options = [...new Set(warehouseIdsOf(cfg).flatMap((wh) => items.filter((i) => i.active && warehouseIdOf(i) === wh).map((i) => i.name)))];
    return { ...wf, fields: wf.fields.map((f) => (f.key === cfg.item_field ? { ...f, options, auto_options: true } : f)) };
  });
}

/**
 * 這張單從哪個倉庫領：業務連的倉庫裡，有這個品項（啟用中）的那一個
 *   wanted：填單時選的倉庫（同名品項在兩個倉庫都有時一定要給）
 * @param {(whId: string, name: string) => object|null} find
 * @returns {{ id: string, error?: string }} 找不到品項時 id = 第一個倉庫（之後會擋「沒有這個品項」）
 */
export function pickWarehouse(cfg, name, wanted, find) {
  const ids = warehouseIdsOf(cfg);
  if (wanted) return ids.includes(wanted) ? { id: wanted } : { id: '', error: '這個申請業務不能從那個倉庫領，請重新選擇品項' };
  const has = name ? ids.filter((id) => find(id, name)) : [];
  if (has.length > 1) return { id: '', error: `「${name}」在好幾個倉庫都有，請重新選擇品項（選的時候會標示倉庫）` };
  return { id: has[0] || ids[0] || '' };
}

/**
 * 某個倉庫的庫存總覽
 * @returns {{ items: object[], linkedWorkflows: {id, name}[] }} linkedWorkflows = 可以從這個倉庫申請的業務
 */
export function buildSummary({ warehouseId, items, movements, records, workflows, at }) {
  const reserved = reservedByItem(records);
  const month = monthKey(at);
  const rows = items.filter((i) => warehouseIdOf(i) === warehouseId).map((item) => {
    const mine = movements.filter((m) => m.itemId === item.id && monthKey(m.createdAt) === month);
    const sum = (type) => mine.filter((m) => m.type === type).reduce((n, m) => n + m.qty, 0);
    const res = reservedOf(reserved, item);
    // 本月進出：移轉入算進、移轉出算出（移轉出的數量存成負數）
    return { ...item, reserved: res, available: item.stock - res, monthIn: sum('IN') + sum('TRANSFER_IN'), monthOut: sum('OUT') + Math.abs(sum('TRANSFER_OUT')) };
  });
  return { warehouseId, items: rows, linkedWorkflows: linkedWorkflowsOf(workflows, warehouseId).map((w) => ({ id: w.id, name: w.name, icon: w.icon })) };
}

/**
 * 倉庫驗證
 * @param {{ others?: object[], userIds?: string[], existing?: object|null }} ctx
 */
export function validateWarehouse(input = {}, { others = [], userIds = [], existing = null, unitIds = null, rankIds = null } = {}) {
  const errors = [];
  const name = str(input.name);
  if (!name) errors.push('請輸入倉庫名稱');
  else if (name.length > WAREHOUSE_NAME_MAX) errors.push(`倉庫名稱最多 ${WAREHOUSE_NAME_MAX} 字`);
  else if (others.some((w) => w.name === name)) errors.push(`已有名為「${name}」的倉庫`);
  const icon = str(input.icon) || '📦';
  if ([...icon].length > 4) errors.push('圖示請用 1 個表情符號');
  const location = str(input.location);
  if (location.length > 30) errors.push('存放位置最多 30 字');
  const note = str(input.note);
  if (note.length > 60) errors.push('備註最多 60 字');
  const managers = cleanSlots(input.managers, { userIds, unitIds, rankIds });
  const viewers = cleanSlots(input.viewers, { userIds, unitIds, rankIds, allowEveryone: true });
  return {
    ok: errors.length === 0,
    value: { ...(existing ? { id: existing.id } : {}), name, icon, location, note, active: input.active !== false, managers, viewers },
    errors,
  };
}

/** 進出紀錄篩選：{ itemId, type, from, to, keyword, page, pageSize } */
export function searchMovements(movements, q = {}) {
  const k = str(q.keyword).toLowerCase();
  const start = q.from ? new Date(`${q.from}T00:00:00`).getTime() : null;
  const end = q.to ? new Date(`${q.to}T23:59:59.999`).getTime() : null;
  const list = movements.filter((m) => {
    if (q.itemId && m.itemId !== q.itemId) return false;
    if (q.type && m.type !== q.type) return false;
    const t = new Date(m.createdAt).getTime();
    if (start !== null && t < start) return false;
    if (end !== null && t > end) return false;
    if (!k) return true;
    return [m.itemName, m.supplier, m.note, m.recordId, m.receiptNo, m.transferNo, m.counterpartName, m.actorName, MOVEMENT_TYPES[m.type]?.label].join(' ').toLowerCase().includes(k);
  }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return paginate(list, q.page, q.pageSize);
}
