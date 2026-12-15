/**
 * 領用上限檢查（前端即時提示 + 後端送單時強制檢查，共用同一套規則）
 */
import { monthKey, quotaRule } from '../domain/units.js';
import { linesOf, multiItem } from '../domain/item-lines.js';

/**
 * 本單位本月已領數量（同流程、同品項；不含被駁回的單）
 * 一張單好幾樣（品項清單）的也算進去：依每張單自己的欄位設定（快照）拆成一行一行
 * @param {object[]} records 全部單據（後端計算，前端只拿到加總數字）
 */
export function usedThisMonth(records, { unitId, workflowId, itemField, qtyField, item, at, excludeId = null }) {
  const month = monthKey(at);
  const cfg = { item_field: itemField, qty_field: qtyField };
  // 每張單照自己送出時的設定（快照）：流程改成好幾樣之前送的單，數量還在原本的數量欄位
  const cfgOf = (r) => [r.snapshot?.quota, r.snapshot?.inventory].find((c) => c?.item_field === itemField && c.qty_field) || cfg;
  return records
    .filter((r) => r.id !== excludeId && r.unitId === unitId && r.workflowId === workflowId
      && !['REJECTED', 'WITHDRAWN', 'RETURNED'].includes(r.status) && !(r.status === 'VOIDED' && !r.stockOut) && monthKey(r.createdAt) === month) // 作廢的：東西已經領走才算
    .reduce((sum, r) => sum + linesOf(cfgOf(r), r.snapshot?.fields || [], r.data).filter((l) => l.item === item).reduce((n, l) => n + (Number(l.qty) || 0), 0), 0);
}

/** 一樣東西的上限檢查 */
function checkLine({ workflow, unit, cfg, item, qty, records, at }) {
  const rule = item ? quotaRule(unit, workflow.id, item) : null;
  const base = { item, qty, perRequest: rule?.per_request ?? null, monthly: rule?.monthly ?? null };
  if (!rule) return { ...base, limited: false, usedBefore: 0, over: false, overBy: 0, reasons: [] };
  const usedBefore = usedThisMonth(records, {
    unitId: unit.id, workflowId: workflow.id, itemField: cfg.item_field, qtyField: cfg.qty_field, item, at,
  });
  const reasons = [];
  let overBy = 0;
  if (rule.per_request !== null && rule.per_request !== undefined && qty > rule.per_request) {
    reasons.push(`超過單次上限 ${rule.per_request}（本次 ${qty}）`);
    overBy = Math.max(overBy, qty - rule.per_request);
  }
  if (rule.monthly !== null && rule.monthly !== undefined && usedBefore + qty > rule.monthly) {
    reasons.push(`超過每月上限 ${rule.monthly}（本月已領 ${usedBefore}，加上本次共 ${usedBefore + qty}）`);
    overBy = Math.max(overBy, usedBefore + qty - rule.monthly);
  }
  return { ...base, limited: true, usedBefore, over: reasons.length > 0, overBy, reasons };
}

/**
 * 檢查一張申請是否超過單位上限
 * @param {object} p
 * @param {object} p.workflow  目前的流程配方（需 quota.enabled）
 * @param {object|null} p.unit 申請人所屬單位
 * @param {object} p.data      表單內容
 * @param {object[]} p.records 全部單據
 * @param {string} p.at        申請時間（ISO）
 * @returns {{ applies: boolean, why?: string, unitId?: string, unitName?: string, item?: string, qty?: number,
 *   perRequest?: number|null, monthly?: number|null, limited?: boolean, usedBefore?: number, month?: string,
 *   over?: boolean, overBy?: number, reasons?: string[] }}
 */
export function checkQuota({ workflow, unit, data, records, at }) {
  const cfg = workflow?.quota;
  if (!cfg?.enabled) return { applies: false, why: 'disabled' };
  if (!unit) return { applies: false, why: 'no_unit' };
  // 數量管控預設開著：這個單位沒替這個業務設任何上限＝不限（跟沒開一樣，畫面上也不用提）
  if (!(unit.quotas || []).some((r) => r.workflow_id === workflow.id)) return { applies: false, why: 'no_rules' };
  const head = { applies: true, unitId: unit.id, unitName: unit.name, month: monthKey(at) };
  const lines = linesOf(cfg, workflow.fields, data);
  if (!multiItem(cfg, workflow.fields) && !Array.isArray(data?.[cfg.item_field])) {
    // 一張一樣（舊的單）：跟以前一樣
    const item = String(data?.[cfg.item_field] ?? '');
    return { ...head, ...checkLine({ workflow, unit, cfg, item, qty: Number(data?.[cfg.qty_field]) || 0, records, at }) };
  }
  // 一張單好幾樣：每一樣各自看上限；有一樣超過就算超量（要說明需求、主管審核）
  const each = lines.map((l) => checkLine({ workflow, unit, cfg, item: l.item, qty: l.qty, records, at }));
  // 只有一樣（或還沒選）：數字照一張一樣的格式攤平（單次上限、本月已領…），另附 lines
  if (each.length <= 1) return { ...head, ...(each[0] || checkLine({ workflow, unit, cfg, item: '', qty: 0, records, at })), lines: each };
  const over = each.filter((x) => x.over);
  return {
    ...head, lines: each,
    item: lines.map((l) => l.item).join('、'), qty: lines.reduce((n, l) => n + l.qty, 0),
    perRequest: null, monthly: null, usedBefore: 0,
    limited: each.some((x) => x.limited), over: over.length > 0, overBy: Math.max(0, ...each.map((x) => x.overBy)),
    reasons: over.flatMap((x) => x.reasons.map((r) => `「${x.item}」${r}`)),
  };
}

/**
 * 這次最多可以申請多少（同時看庫存與單位上限）
 *   stockMax  剩餘可領：硬上限，超過就不能送出（null = 沒有庫存連動）
 *   quotaMax  單位上限內：軟上限，超過仍可送出，但要說明需求、先給單位主管審核（null = 沒有上限）
 *             = min(單次上限, 每月上限 − 本月已領)
 *   easyMax   不用主管審核、又有庫存的最多數量 = min(stockMax, quotaMax)
 * @param {object} q quota.check 的結果（含 stock）
 */
export function requestLimits(q) {
  // 看不到庫存數字的人（stock.hidden）只算單位上限
  const stockMax = q?.stock?.found && !q.stock.hidden && !q.stock.restock ? Math.max(q.stock.available, 0) : null; // 🛒 補貨不受庫存限制
  const perRequest = q?.applies && q.limited && q.perRequest !== null && q.perRequest !== undefined ? q.perRequest : null;
  const monthlyLeft = q?.applies && q.limited && q.monthly !== null && q.monthly !== undefined ? Math.max(q.monthly - (q.usedBefore || 0), 0) : null;
  const quotaParts = [perRequest, monthlyLeft].filter((n) => n !== null);
  const quotaMax = quotaParts.length ? Math.min(...quotaParts) : null;
  const both = [stockMax, quotaMax].filter((n) => n !== null);
  return { stockMax, quotaMax, perRequest, monthlyLeft, easyMax: both.length ? Math.min(...both) : null };
}

/** 一行說明，例如「75%酒精(桶) × 3：超過單次上限 1（本次 3）」 */
export const quotaSummary = (q) => (q.lines ? (q.reasons || []).join('；') : `${q.item} × ${q.qty}：${(q.reasons || []).join('；')}`);
