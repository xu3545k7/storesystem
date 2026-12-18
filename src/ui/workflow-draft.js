/**
 * 流程編輯器的草稿工具：草稿是配方的可編輯副本，儲存時由 validateWorkflow 正規化
 */
import { EVERYONE } from '../domain/assignees.js';
import { newId, newFieldKey } from '../core/workflow-rules.js';
import { warehouseIdsOf } from '../domain/warehouses.js';
import { DEFAULT_BATCH_SCHEDULE } from '../domain/batch.js';

const clone = (o) => JSON.parse(JSON.stringify(o));

export function defaultField(type = 'textarea') {
  const base = { key: newFieldKey(), label: '', type, required: true };
  if (type === 'select') return { ...base, options: [] }; // 空的：選了馬上打自己的選項（不用先刪「選項一、選項二」）
  if (type === 'itemlist') return { ...base, options: [], max: 99 };
  if (type === 'stepper') return { ...base, min: 1, max: 99, default: 1 };
  if (['text', 'person', 'unit', 'phone'].includes(type)) return { ...base, placeholder: '' };
  if (['date', 'time'].includes(type)) return base;
  if (type === 'check') return { ...base, required: false };
  if (type === 'file') return { ...base, required: false, maxFiles: 5 };
  if (type === 'calc') return { ...base, required: false, formula: [], decimals: 0, suffix: '' };
  return { ...base, maxLength: 500, placeholder: '' };
}

export function defaultTask(type) {
  const id = newId('t');
  if (type === 'NOTIFY') return { id, type, label: '通知', targets: [] };
  if (type === 'REGISTER') return { id, type, label: '紀錄歸檔', register_id: '', register_map: {} };
  if (type === 'REJECT') return { id, type, label: '駁回' }; // 🚫 接在條件後面：符合就駁回
  if (type === 'BATCH') return { id, type, label: '定時收單', schedule: { ...DEFAULT_BATCH_SCHEDULE }, notify: [] }; // 📅 每週二 17:00 一起往下送
  if (type === 'SUBFLOW') return { id, type, label: '開另一張單', workflow_id: '', field_map: {}, wait: true }; // 🧩 子流程
  if (type === 'APPROVE') return { id, type, label: '審核', assignees: [], mode: 'sequential', notify_assignee: true };
  // 確認：最常見的是「申請人確認已領到／已修好」，所以預設由申請人確認
  if (type === 'CONFIRM') return { id, type, label: '確認', assignees: ['applicant'], mode: 'any', action_text: '確認沒問題', problem_notify: [], notify_assignee: true };
  return { id, type: 'EXECUTE', label: '處理', assignees: [], mode: 'any', action_text: '完成', require_note: false, notify_assignee: true };
}

export function blankWorkflow() {
  const first = { ...defaultField('textarea'), label: '申請內容' };
  return {
    id: null, name: '', icon: '📋', desc: '', category: '', prefix: '', active: true,
    start_by: [EVERYONE],
    viewers: [],
    summary_fields: [first.key],
    fields: [first],
    stages: [{ tasks: [defaultTask('APPROVE')] }],
    archive: { target_id: '', notify: [], include_rejected: false },
    quota: { enabled: false, item_field: '', qty_field: '', reason_field: '' },
    inventory: { enabled: false, warehouse_ids: [], warehouse_id: '', item_field: '', qty_field: '', deduct_task_id: '' },
    conflict: blankConflict(),
  };
}
/** 🗓️ 時間・排班表：還沒開（規則寫在流程圖的 🔀 條件上；rules 只放 👥 每天至少幾筆） */
const blankConflict = () => ({ enabled: false, date: '', end_date: '', start: '', end: '', same: [], rules: [] });

/** 既有配方 → 草稿 */
export function toDraft(wf) {
  const d = clone(wf);
  d.start_by ||= [EVERYONE];
  d.summary_fields ||= [];
  d.stages ||= [];
  d.archive = { target_id: '', notify: [], include_rejected: false, ...(d.archive || {}) };
  d.archive.notify ||= [];
  d.quota = { enabled: false, item_field: '', qty_field: '', reason_field: '', ...(d.quota || {}) };
  d.inventory = { enabled: false, warehouse_id: '', item_field: '', qty_field: '', deduct_task_id: '', ...(d.inventory || {}) };
  d.inventory.warehouse_ids = warehouseIdsOf(d.inventory); // 可以從好幾個倉庫領（舊資料只有 warehouse_id）
  d.viewers ||= [];
  d.conflict = { ...blankConflict(), ...(d.conflict || {}) };
  d.conflict.same = [...(d.conflict.same || [])];
  d.conflict.rules = (Array.isArray(d.conflict.rules) ? d.conflict.rules : []).filter((r) => r.type === 'cover');
  // 自動帶入的選項保留在草稿裡（關掉庫存連動時當作一般選項），存檔時由驗證清掉
  d.fields.forEach((f) => { delete f.auto_options; });
  d.stages.forEach((s) => s.tasks.forEach((t) => {
    if (t.type === 'NOTIFY') t.targets ||= [];
    else if (t.type === 'REGISTER') t.register_map ||= {};
    else if (t.type !== 'REJECT') t.assignees ||= [];
    if (t.type === 'CONFIRM') t.problem_notify ||= [];
  }));
  return d;
}

/** 'stages.0.tasks.1.label' 這種路徑的讀寫 */
export function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}
export function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  const target = keys.reduce((o, k) => o[k], obj);
  target[last] = value;
}

/**
 * 刪掉欄位、步驟之後：被庫存連動、數量管控、摘要用到的地方改成「還沒設定」，不要指到不存在的東西
 * （方塊會標 ⚠，叫人重新選；不會悄悄壞掉）
 */
export function dropDanglingRefs(d) {
  const keys = new Set((d.fields || []).map((f) => f.key));
  const ids = new Set((d.stages || []).flatMap((s) => s.tasks.map((t) => t.id)));
  d.summary_fields = (d.summary_fields || []).filter((k) => keys.has(k));
  // 途中才填的欄位：那一步刪掉了 → 改回申請時填
  (d.fields || []).forEach((f) => { if (f.fill_at && !ids.has(f.fill_at)) delete f.fill_at; });
  if (d.quota) ['item_field', 'qty_field', 'reason_field'].forEach((k) => { if (d.quota[k] && !keys.has(d.quota[k])) d.quota[k] = ''; });
  if (d.conflict) {
    ['date', 'end_date', 'start', 'end'].forEach((k) => { if (d.conflict[k] && !keys.has(d.conflict[k])) d.conflict[k] = ''; });
    d.conflict.same = (d.conflict.same || []).filter((k) => k.startsWith('@') || keys.has(k));
  }
  if (d.inventory) {
    ['item_field', 'qty_field'].forEach((k) => { if (d.inventory[k] && !keys.has(d.inventory[k])) d.inventory[k] = ''; });
    if (d.inventory.deduct_task_id && !ids.has(d.inventory.deduct_task_id)) d.inventory.deduct_task_id = '';
  }
  return d;
}
