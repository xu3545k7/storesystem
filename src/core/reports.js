/**
 * 📊 報表：純計算（誰看得到什麼由 local-data-source.js 的 reports.get 先篩好再傳進來）
 *   - consumptionReport：領用統計（實際出庫的「領用出庫」紀錄 × 申請單的單位）
 *   - stockReport：庫存概況（剩餘可領、最近 90 天用量、預估還能用幾天）
 *   - recordsReport：申請統計（各業務幾張、各狀態、平均幾天辦完）
 */
import { reservedByItem, reservedOf, stockKey } from './inventory.js';
import { recordLines } from '../domain/item-lines.js';
import { isActive } from '../domain/constants.js';
import { itemCategory } from '../domain/item-groups.js';
import { warehouseIdOf } from '../domain/warehouses.js';
import { stockStatus } from '../domain/inventory.js';

const DAY = 86400000;
const NO_UNIT = '（沒有單位）';
const dayOf = (iso) => String(iso || '').slice(0, 10);
const inRange = (iso, from, to) => { const d = dayOf(iso); return (!from || d >= from) && (!to || d <= to); };

/**
 * @param {{ movements: object[], items: object[], records: object[], warehouses: object[], from?: string, to?: string, itemOk?: (item) => boolean, recordOk?: (rec) => boolean }} p
 *   itemOk／recordOk：看得到哪些（看得到倉庫的品項，或自己管的單位的單）
 */
export function consumptionReport({ movements, items, records, warehouses, from = '', to = '', unitId = '', warehouseId = '', itemOk = () => true, recordOk = () => false }) {
  const itemById = new Map(items.map((i) => [i.id, i]));
  const recById = new Map(records.map((r) => [r.id, r]));
  const whName = new Map(warehouses.map((w) => [w.id, w.name]));
  const lines = [];
  movements.forEach((m) => {
    if (m.type !== 'OUT' || !inRange(m.createdAt || m.time, from, to)) return;
    const item = itemById.get(m.itemId);
    const rec = recById.get(m.recordId) || null;
    if (!item && !rec) return;
    if (!(item && itemOk(item)) && !(rec && recordOk(rec))) return;
    const wid = item ? warehouseIdOf(item) : rec?.warehouseId || '';
    if (warehouseId && wid !== warehouseId) return;
    const uid = rec?.unitId || '';
    if (unitId && uid !== (unitId === '-' ? '' : unitId)) return;
    lines.push({
      itemId: m.itemId, name: item?.name || m.itemName, unit: item?.unit || '', qty: Number(m.qty) || 0,
      warehouseId: wid, warehouseName: whName.get(wid) || '',
      unitId: uid, unitName: rec?.unitName || NO_UNIT, recordId: m.recordId || '', day: dayOf(m.createdAt || m.time),
    });
  });
  const group = (key, make) => {
    const map = new Map();
    lines.forEach((l) => { const k = key(l); if (!map.has(k)) map.set(k, make(l)); map.get(k).lines.push(l); });
    return [...map.values()];
  };
  const sumBy = (ls, key, make) => {
    const map = new Map();
    ls.forEach((l) => { const k = key(l); const row = map.get(k) || { ...make(l), qty: 0, times: 0 }; row.qty += l.qty; row.times += 1; map.set(k, row); });
    return [...map.values()].sort((a, b) => b.qty - a.qty);
  };
  const byUnit = group((l) => l.unitId, (l) => ({ unitId: l.unitId, unitName: l.unitName, lines: [] })).map((g) => ({
    unitId: g.unitId, unitName: g.unitName, records: new Set(g.lines.map((l) => l.recordId)).size,
    items: sumBy(g.lines, (l) => l.itemId, (l) => ({ itemId: l.itemId, name: l.name, unit: l.unit, warehouseName: l.warehouseName })),
  })).sort((a, b) => !a.unitId - !b.unitId || b.records - a.records || a.unitName.localeCompare(b.unitName, 'zh-Hant')); // 沒有單位的放最後
  const byItem = group((l) => l.itemId, (l) => ({ itemId: l.itemId, name: l.name, unit: l.unit, warehouseName: l.warehouseName, lines: [] })).map((g) => ({
    itemId: g.itemId, name: g.name, unit: g.unit, warehouseName: g.warehouseName, qty: g.lines.reduce((n, l) => n + l.qty, 0),
    units: sumBy(g.lines, (l) => l.unitId, (l) => ({ unitId: l.unitId, unitName: l.unitName })),
  })).sort((a, b) => b.qty - a.qty);
  return { from, to, byUnit, byItem, records: new Set(lines.map((l) => l.recordId)).size, lines: lines.length };
}

/**
 * @param {{ items: object[], movements: object[], records: object[], warehouses: object[], at: Date|number, itemOk?: (item) => boolean }} p
 */
export function stockReport({ items, movements, records, warehouses, at = Date.now(), warehouseId = '', itemOk = () => true }) {
  const now = +at;
  const since = new Date(now - 90 * DAY).toISOString().slice(0, 10);
  const reserved = reservedByItem(records);
  const whName = new Map(warehouses.map((w) => [w.id, w.name]));
  // 🛒 已經在補貨單上、還沒入庫的（進行中的補貨單）
  const onOrder = new Map();
  records.forEach((r) => {
    if (r.snapshot?.inventory?.direction !== 'in' || r.stockOut || !isActive(r)) return;
    recordLines(r).forEach((l) => {
      const k = stockKey(l.warehouseId, l.item);
      const o = onOrder.get(k) || { qty: 0, ids: [] };
      o.qty += Number(l.qty) || 0;
      o.ids.push(r.id);
      onOrder.set(k, o);
    });
  });
  const rows = items.filter((i) => i.active !== false && itemOk(i) && (!warehouseId || warehouseIdOf(i) === warehouseId)).map((item) => {
    const mine = movements.filter((m) => m.itemId === item.id);
    const out90 = mine.filter((m) => m.type === 'OUT' && dayOf(m.createdAt || m.time) >= since).reduce((n, m) => n + (Number(m.qty) || 0), 0);
    const lastIn = mine.filter((m) => m.type === 'IN' || m.type === 'TRANSFER_IN').map((m) => dayOf(m.createdAt || m.time)).sort().pop() || '';
    const res = reservedOf(reserved, item);
    const available = item.stock - res;
    const perDay = out90 / 90;
    const ord = onOrder.get(stockKey(warehouseIdOf(item), item.name)) || { qty: 0, ids: [] };
    const safety = item.safety_stock || 0;
    // 建議補多少：補到「最低庫存＋一個月用量」（都沒有就補到 1 個月用量或 1）
    const target = safety + Math.ceil(perDay * 30);
    const suggest = Math.max(target - available - ord.qty, 0) || (available <= 0 && !ord.qty ? Math.max(Math.ceil(perDay * 30), 1) : 0);
    return {
      itemId: item.id, name: item.name, unit: item.unit, type: itemCategory(item), typeAt: item.typeAt, warehouseId: warehouseIdOf(item), warehouseName: whName.get(warehouseIdOf(item)) || '',
      stock: item.stock, reserved: res, available, safety: item.safety_stock || 0, status: stockStatus({ available, safety_stock: item.safety_stock }).key,
      out90, perMonth: Math.round(perDay * 30 * 10) / 10, daysLeft: perDay > 0 ? Math.max(0, Math.floor(available / perDay)) : null, lastIn,
      onOrder: ord.qty, orderIds: ord.ids, suggest,
    };
  });
  const order = { short: 0, empty: 1, low: 2, ok: 3 };
  rows.sort((a, b) => order[a.status] - order[b.status] || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || a.name.localeCompare(b.name, 'zh-Hant'));
  return { rows, counts: { empty: rows.filter((r) => r.status === 'empty' || r.status === 'short').length, low: rows.filter((r) => r.status === 'low').length, total: rows.length } };
}

/** 辦完的時間：最後一筆紀錄（歸檔、駁回…）的時間 */
const finishedAt = (r) => (r.history || []).map((h) => h.time).filter(Boolean).sort().pop() || r.updatedAt || r.createdAt;

/**
 * @param {{ records: object[], workflows: object[], from?: string, to?: string, recordOk?: (rec) => boolean }} p
 */
export function recordsReport({ records, workflows, from = '', to = '', unitId = '', recordOk = () => true }) {
  const wfName = new Map(workflows.map((w) => [w.id, { name: w.name, icon: w.icon || '📄' }]));
  const mine = records.filter((r) => recordOk(r) && inRange(r.createdAt, from, to) && (!unitId || (r.unitId || '') === (unitId === '-' ? '' : unitId)));
  const map = new Map();
  mine.forEach((r) => {
    const w = wfName.get(r.workflowId) || { name: r.snapshot?.name || r.workflowId, icon: r.snapshot?.icon || '📄' };
    const row = map.get(r.workflowId) || { workflowId: r.workflowId, name: w.name, icon: w.icon, total: 0, PENDING: 0, IN_PROGRESS: 0, COMPLETED: 0, REJECTED: 0, WITHDRAWN: 0, RETURNED: 0, VOIDED: 0, doneDays: [] };
    row.total += 1;
    row[r.status] = (row[r.status] || 0) + 1;
    if (r.status === 'COMPLETED') row.doneDays.push((Date.parse(finishedAt(r)) - Date.parse(r.createdAt)) / DAY);
    map.set(r.workflowId, row);
  });
  const rows = [...map.values()].map(({ doneDays, ...row }) => ({
    ...row, avgDays: doneDays.length ? Math.round((doneDays.reduce((a, b) => a + b, 0) / doneDays.length) * 10) / 10 : null,
  })).sort((a, b) => b.total - a.total);
  const units = new Map();
  mine.forEach((r) => { const k = r.unitId || ''; const u = units.get(k) || { unitId: k, unitName: r.unitName || NO_UNIT, total: 0 }; u.total += 1; units.set(k, u); });
  return { from, to, rows, byUnit: [...units.values()].sort((a, b) => !a.unitId - !b.unitId || b.total - a.total), total: mine.length };
}
