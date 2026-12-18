/**
 * 📐 流程模板：把一個流程的「樣子」（欄位、階段與步驟、歸檔、數量管控、庫存連動）存起來，
 * 編輯或修改流程時，在旁邊叫出模板：
 *   - 「＋ 插入」：把模板的步驟整段插進現在的流程（也可以拖到流程中的某個位置），欄位一起加進來
 *   - 「以此為基底」：用模板取代現在的欄位和步驟，再從那裡開始改
 * 現有的流程也可以當來源（不用先存成模板）。
 *
 * - 內建模板：寫在這裡，不能修改或刪除（BUILTIN_TEMPLATES）
 * - 自己存的模板：在流程編輯器按「📐 存成模板」，或流程清單上的「📐 存成模板」
 *   也可以只存一部分：在 🧩 方塊畫面選好幾個步驟、欄位（框選／Shift 點／手機按住），再存或拖到模板（templateFromSelection）
 *   可以改名稱、說明，用新的流程內容覆蓋；刪除後可以恢復
 * - 模板只存流程的樣子：名稱、單號前綴、啟用狀態、誰能查看全部單據（資料權限）不會帶過去
 *
 * 模板：{ id, name, icon, desc, flow: { icon, desc, category, fields, stages, summary_fields, start_by, archive, quota, inventory },
 *         builtIn?, createdAt, createdBy, updatedAt, deleted… }
 */
import { APPLICANT, UNIT_SUPERVISOR, WAREHOUSE_MANAGERS, EVERYONE } from './assignees.js';
import { warehouseIdsOf } from './warehouses.js';
import { isTimeRule, QUOTA_FIELD, leafRules } from './conditions.js';
import { addQuotaGate } from './workflows.js';

/** 模板會帶走的流程設定 */
export const TEMPLATE_FLOW_KEYS = ['icon', 'desc', 'category', 'fields', 'stages', 'summary_fields', 'start_by', 'archive', 'quota', 'inventory', 'conflict'];

const clone = (o) => JSON.parse(JSON.stringify(o));

/** 模板帶得走的條件：🚦 送出時檢查（⏱️ 時間、📊 超過單位上限）不用對應欄位、步驟，放到哪個流程都一樣 */
const portable = (r) => isTimeRule(r?.field) || r?.field === QUOTA_FIELD;
/**
 * 模板的階段：只留步驟和 🚦 送出時檢查的條件（申請內容、前面步驟結果的條件不帶，插進去再設定）；
 * 條件都沒了的 🚫 駁回拿掉（不然每一張都會被駁回）；留下條件的不符合就直接往下走
 */
export function templateStages(stages = []) {
  return stages.map((st) => {
    const when = (Array.isArray(st.when) ? st.when : []).filter(portable);
    const tasks = (Array.isArray(st.tasks) ? st.tasks : []).filter((t) => t && typeof t === 'object' && !Array.isArray(t)).map((t) => {
      const { when: tw, otherwise, ...rest } = t;
      const keep = (Array.isArray(tw) ? tw : []).filter(portable);
      return keep.length ? { ...rest, when: keep } : rest;
    }).filter((t) => t.type !== 'REJECT' || t.when?.length || when.length);
    const out = { tasks };
    if (when.length) Object.assign(out, { when, else: 'skip' });
    if (tasks.some((t) => t.when?.length)) out.branch_else = 'skip';
    return out;
  }).filter((st) => st.tasks.length);
}

/** 流程（或編輯中的草稿）→ 模板的內容 */
export function templateFromFlow(flow = {}) {
  const out = {};
  TEMPLATE_FLOW_KEYS.forEach((k) => { if (flow[k] !== undefined) out[k] = clone(flow[k]); });
  (out.fields || []).forEach((f) => { delete f.auto_options; });
  if (Array.isArray(out.stages)) out.stages = templateStages(out.stages.filter((st) => st && typeof st === 'object'));
  if (out.conflict && !out.conflict.enabled) delete out.conflict;
  return out;
}

/**
 * 模板 → 新流程的草稿（還沒有 id、名稱、單號前綴，要自己填）
 * @param {object} tpl 模板
 * @param {object} blank 空白流程（workflow-draft.js 的 blankWorkflow()），補上模板沒有的設定
 */
export function draftFromTemplate(tpl, blank) {
  const flow = clone(tpl?.flow || {});
  const draft = { ...clone(blank), ...flow, id: null, name: '', prefix: '', active: true, viewers: [] };
  draft.archive = { ...blank.archive, ...(flow.archive || {}) };
  draft.quota = { ...blank.quota, ...(flow.quota || {}) };
  draft.inventory = { ...blank.inventory, ...(flow.inventory || {}) };
  if (flow.conflict || blank.conflict) draft.conflict = { ...(blank.conflict || {}), ...(flow.conflict || {}) };
  draft.start_by = flow.start_by?.length ? flow.start_by : blank.start_by;
  draft.fromTemplate = tpl?.name || '';
  return draft;
}

/** 內建模板（常見的三種） */
export const BUILTIN_TEMPLATES = [
  {
    id: 'tpl_supply', builtIn: true, name: '物品領用', icon: '📦',
    desc: '審核 → 通知申請人來領、通知倉庫備貨 → 申請人確認已領到（這時自動扣庫存）。要選從哪個倉庫領。',
    flow: {
      icon: '📦', desc: '', category: '物品領用',
      start_by: [EVERYONE], summary_fields: ['item'],
      fields: [
        { key: 'item', label: '領取品項', type: 'itemlist', required: true, options: [], max: 99 }, // 一張單可以領好幾樣
        { key: 'purpose', label: '用途', type: 'textarea', required: false, maxLength: 200, placeholder: '例：哪裡要用、用在什麼地方' },
      ],
      archive: { target_id: '', notify: [], include_rejected: true },
      quota: { enabled: true, item_field: 'item', qty_field: '', reason_field: 'purpose' }, // 預設開：沒設單位上限就是不限
      // 扣庫存掛在「確認已領到」下面
      inventory: { enabled: true, warehouse_id: '', item_field: 'item', qty_field: '', deduct_task_id: 'sp_pickup' },
      stages: [
        // 📊 超過單位上限 → 先給單位主管審（不符合就直接往下走）
        { when: [{ field: '@quota', op: 'over' }], else: 'skip', tasks: [{ id: 'sp_quota', type: 'APPROVE', label: '超量審核', assignees: [UNIT_SUPERVISOR], mode: 'any', notify_assignee: true }] },
        { tasks: [{ id: 'sp_approve', type: 'APPROVE', label: '領用審核', assignees: [UNIT_SUPERVISOR], mode: 'any', notify_assignee: true }] },
        { tasks: [
          { id: 'sp_notify', type: 'NOTIFY', label: '通知申請人領取', targets: [APPLICANT] },
          { id: 'sp_prep', type: 'NOTIFY', label: '通知倉庫備貨', targets: [WAREHOUSE_MANAGERS] },
        ] },
        { tasks: [{ id: 'sp_pickup', type: 'CONFIRM', label: '確認已領到', assignees: [APPLICANT], mode: 'any', action_text: '已領到', problem_notify: [WAREHOUSE_MANAGERS], notify_assignee: true }] },
      ],
    },
  },
  {
    id: 'tpl_repair', builtIn: true, name: '報修', icon: '🔧',
    desc: '指定的人輪流處理（要寫處理說明）→ 報修人確認已修好。要選由誰處理。',
    flow: {
      icon: '🔧', desc: '', category: '設施維修',
      start_by: [EVERYONE], summary_fields: ['location', 'issue'],
      fields: [
        { key: 'location', label: '地點', type: 'select', required: true, options: ['行政大樓一樓', '行政大樓二樓', '其他區域'] },
        { key: 'issue', label: '狀況描述', type: 'textarea', required: true, maxLength: 500, placeholder: '例：哪裡壞了、什麼時候開始' },
      ],
      archive: { target_id: '', notify: [], include_rejected: false },
      quota: { enabled: false, item_field: '', qty_field: '', reason_field: '' },
      inventory: { enabled: false, warehouse_id: '', item_field: '', qty_field: '', deduct_task_id: '' },
      stages: [
        { tasks: [{ id: 'rp_fix', type: 'EXECUTE', label: '維修處理', assignees: [], mode: 'round_robin', action_text: '回報已修好', require_note: true, notify_assignee: true }] },
        { tasks: [{ id: 'rp_check', type: 'CONFIRM', label: '確認已修好', assignees: [APPLICANT], mode: 'any', action_text: '已修好', problem_notify: [], notify_assignee: true }] },
      ],
    },
  },
  {
    id: 'tpl_simple', builtIn: true, name: '一般申請', icon: '📋',
    desc: '申請人的單位主管審核 → 通知申請人結果。',
    flow: {
      icon: '📋', desc: '', category: '',
      start_by: [EVERYONE], summary_fields: ['content'],
      fields: [{ key: 'content', label: '申請內容', type: 'textarea', required: true, maxLength: 500, placeholder: '' }],
      archive: { target_id: '', notify: [], include_rejected: true },
      quota: { enabled: false, item_field: '', qty_field: '', reason_field: '' },
      inventory: { enabled: false, warehouse_id: '', item_field: '', qty_field: '', deduct_task_id: '' },
      stages: [
        { tasks: [{ id: 'sm_approve', type: 'APPROVE', label: '主管審核', assignees: [UNIT_SUPERVISOR], mode: 'any', notify_assignee: true }] },
        { tasks: [{ id: 'sm_done', type: 'NOTIFY', label: '通知申請人結果', targets: [APPLICANT] }] },
      ],
    },
  },
];

export const isBuiltInTemplate = (id) => BUILTIN_TEMPLATES.some((t) => t.id === id);

/** 模板的摘要（卡片上用）：幾個階段、幾個步驟、幾個欄位 */
export function templateStats(flow = {}) {
  const stages = (flow.stages || []).length;
  const tasks = (flow.stages || []).reduce((n, s) => n + (s.tasks || []).length, 0);
  return { stages, tasks, fields: (flow.fields || []).length };
}

/**
 * 換新的步驟代碼：同一個模板用在好幾個流程、或插入兩次，代碼才不會重複
 * @returns {{ stages: object[], idMap: Record<string,string> }}
 */
export function renewTaskIds(stages = [], makeId) {
  const idMap = {};
  const out = clone(stages).map((st) => ({
    ...st,
    tasks: (st.tasks || []).map((t) => { const id = makeId(); idMap[t.id] = id; return { ...t, id }; }),
  }));
  return { stages: out, idMap };
}

const mapKey = (map, k) => (k && map[k]) || '';

/**
 * 選好的部分 → 模板內容（只存選到的步驟和欄位）
 * - 階段照原本的分組，沒選到步驟的階段拿掉
 * - 選到「扣庫存」的步驟 → 一起帶上庫存連動，品項、數量欄位沒選也自動帶上（autoFields）
 * - 數量管控：品項、數量欄位都有選到才帶
 * @param {object} draft 編輯中的流程
 * @param {{ tasks: string[], fields: string[] }} sel 選到的步驟代碼、欄位代碼
 * @returns {{ flow: object, counts: { stages: number, tasks: number, fields: number }, autoFields: string[] }}
 */
export function templateFromSelection(draft = {}, { tasks = [], fields = [] } = {}) {
  const pickT = new Set(tasks);
  const stages = templateStages((draft.stages || []).map((s) => ({ ...s, tasks: (s.tasks || []).filter((t) => pickT.has(t.id)) })).filter((s) => s.tasks.length));
  const keys = new Set(fields.filter((k) => (draft.fields || []).some((f) => f.key === k)));
  const autoFields = [];
  const inv = draft.inventory || {};
  const withInv = !!inv.enabled && stages.some((s) => s.tasks.some((t) => t.id === inv.deduct_task_id));
  if (withInv) {
    [inv.item_field, inv.qty_field].filter(Boolean).forEach((k) => {
      const f = (draft.fields || []).find((x) => x.key === k);
      if (f && !keys.has(k)) { keys.add(k); autoFields.push(f.label || k); }
    });
  }
  const outFields = (draft.fields || []).filter((f) => keys.has(f.key));
  const flow = templateFromFlow({ fields: outFields, stages, summary_fields: (draft.summary_fields || []).filter((k) => keys.has(k)) });
  if (withInv) flow.inventory = clone(inv);
  if (draft.conflict?.enabled && stages.some((s) => [s, ...s.tasks].some((x) => leafRules(x.when).some((r) => isTimeRule(r.field))))) {
    flow.conflict = clone(draft.conflict); // 用到 ⏱️ 時間的條件：時間設定一起帶（欄位沒選的，插進去再選）
  }
  const q = draft.quota || {};
  if (q.enabled && keys.has(q.item_field) && (!q.qty_field || keys.has(q.qty_field))) flow.quota = { ...clone(q), reason_field: keys.has(q.reason_field) ? q.reason_field : '' };
  return { flow, counts: { stages: stages.length, tasks: stages.reduce((n, s) => n + s.tasks.length, 0), fields: outFields.length }, autoFields };
}

/**
 * 以模板為基底：用模板的欄位、步驟和相關設定取代草稿的
 * - 一定換：欄位、步驟、摘要欄位、數量管控、庫存連動（模板沒有 = 關掉）
 * - 圖示、說明、分類、誰可以申請：新流程而且模板有給才換；修改中的流程保留
 * - 歸檔：模板有給才換；模板沒指定的倉庫、歸檔目標沿用草稿原本的
 * - 名稱、單號前綴、啟用狀態、資料權限一律不變
 * @param {object} draft 編輯中的草稿（不會被改到，回傳新的）
 * @param {object} tpl { name, flow }
 * @param {object} blank 空白流程（補模板沒有的設定）
 * @param {() => string} makeId 產生新的步驟代碼
 */
export function applyTemplateAsBase(draft, tpl, blank, makeId) {
  const flow = tpl?.flow || {};
  const base = draftFromTemplate(tpl, blank);
  const { stages, idMap } = renewTaskIds(base.stages, makeId);
  const out = clone(draft);
  ['fields', 'summary_fields', 'quota', 'conflict'].forEach((k) => { if (base[k] !== undefined || blank[k] !== undefined) out[k] = clone(base[k] ?? blank[k]); });
  if (!draft.id) ['icon', 'desc', 'category', 'start_by'].forEach((k) => { if (flow[k] !== undefined) out[k] = clone(base[k]); });
  out.stages = stages;
  out.archive = flow.archive
    ? { ...base.archive, target_id: base.archive.target_id || draft.archive?.target_id || '' }
    : clone(draft.archive || blank.archive);
  const whIds = warehouseIdsOf(base.inventory).length ? warehouseIdsOf(base.inventory) : warehouseIdsOf(draft.inventory);
  out.inventory = {
    ...base.inventory,
    warehouse_ids: whIds, warehouse_id: whIds[0] || '',
    deduct_task_id: mapKey(idMap, base.inventory.deduct_task_id),
  };
  addQuotaGate(out); // 舊的模板：數量管控開著、流程圖上沒有「超過單位上限」→ 補上超量審核
  return out;
}

/**
 * 把模板整個插入：步驟插在第 pos 個階段的位置（預設最後），欄位加到表單後面
 * - 同代碼同類型、或同名稱同類型的欄位視為同一個，不重複加
 * - 庫存連動、數量管控：草稿還沒開才帶過來（已經有的不改，回傳 kept 說明）
 * @returns {{ draft: object, added: { stages: number, tasks: number, fields: number }, kept: string[] }}
 */
export function insertTemplate(draft, tpl, pos = null, { makeId, makeKey }) {
  const flow = clone(tpl?.flow || {});
  const out = clone(draft);
  out.fields ||= [];
  out.stages ||= [];
  // 欄位：對應到草稿裡的欄位代碼
  const keyMap = {};
  let addedFields = 0;
  for (const f of flow.fields || []) {
    const same = out.fields.find((x) => x.key === f.key && x.type === f.type)
      || out.fields.find((x) => x.label && x.label === f.label && x.type === f.type);
    if (same) { keyMap[f.key] = same.key; continue; }
    const key = out.fields.some((x) => x.key === f.key) ? makeKey() : f.key;
    keyMap[f.key] = key;
    // 名稱一樣、類型不同：換個名字（不然存不了）
    let label = f.label;
    for (let i = 2; label && out.fields.some((x) => x.label === label); i++) label = `${f.label}${i}`;
    out.fields.push({ ...f, key, label });
    addedFields += 1;
  }
  // 步驟：換新代碼後插入
  const { stages, idMap } = renewTaskIds(flow.stages || [], makeId);
  // 🧩 開另一張單：帶過去的資料改成這邊的欄位代碼
  stages.forEach((st) => st.tasks.forEach((t) => {
    if (t.type === 'SUBFLOW' && t.field_map) t.field_map = Object.fromEntries(Object.entries(t.field_map).map(([to, from]) => [to, String(from).startsWith('@') ? from : mapKey(keyMap, from)]).filter(([, from]) => from));
  }));
  const at = pos == null ? out.stages.length : Math.max(0, Math.min(Number(pos), out.stages.length));
  out.stages.splice(at, 0, ...stages);
  // 庫存連動、數量管控、摘要欄位
  const kept = [];
  if (flow.inventory?.enabled) {
    if (out.inventory?.enabled) kept.push('庫存連動');
    else {
      const whIds = warehouseIdsOf(flow.inventory).length ? warehouseIdsOf(flow.inventory) : warehouseIdsOf(out.inventory);
      out.inventory = {
        ...(out.inventory || {}), ...flow.inventory,
        warehouse_ids: whIds, warehouse_id: whIds[0] || '',
        item_field: mapKey(keyMap, flow.inventory.item_field), qty_field: mapKey(keyMap, flow.inventory.qty_field),
        deduct_task_id: mapKey(idMap, flow.inventory.deduct_task_id),
      };
    }
  }
  if (flow.quota?.enabled) {
    if (out.quota?.enabled) kept.push('數量管控');
    else {
      out.quota = {
        ...(out.quota || {}), enabled: true,
        item_field: mapKey(keyMap, flow.quota.item_field), qty_field: mapKey(keyMap, flow.quota.qty_field), reason_field: mapKey(keyMap, flow.quota.reason_field),
      };
    }
  }
  if (flow.conflict?.enabled) {
    if (out.conflict?.enabled) kept.push('時間・排班表');
    else {
      const c = flow.conflict;
      out.conflict = {
        ...(out.conflict || {}), ...clone(c), enabled: true,
        date: mapKey(keyMap, c.date), end_date: mapKey(keyMap, c.end_date), start: mapKey(keyMap, c.start), end: mapKey(keyMap, c.end),
        same: (c.same || []).map((k) => (String(k).startsWith('@') ? k : mapKey(keyMap, k))).filter(Boolean),
      };
    }
  }
  addQuotaGate(out); // 帶進來的數量管控：流程圖上沒有「超過單位上限」→ 補上超量審核
  if (!(out.summary_fields || []).length) out.summary_fields = (flow.summary_fields || []).map((k) => keyMap[k]).filter(Boolean);
  const tasks = stages.reduce((n, s) => n + s.tasks.length, 0);
  return { draft: out, added: { stages: stages.length, tasks, fields: addedFields }, kept };
}
