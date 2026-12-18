/**
 * 流程配方的驗證與正規化（前端即時提示 + 後端強制檢查，共用同一套規則）
 */
import { cleanCalc, calcRefs } from '../domain/calc.js';
import { APPROVE_MODES, EXECUTE_MODES, CONFIRM_MODES } from '../domain/constants.js';
import { APPLICANT, EVERYONE, UNIT_SUPERVISOR, WAREHOUSE_MANAGERS, APPLICANT_UNIT, ASSIGNEE_SUPERVISOR, parseSlot, fieldSlotKeys } from '../domain/assignees.js';
import { TITLE_MAX, RANK_NAME_MAX } from '../domain/org.js';
import { QUOTA_TASK_ID } from '../domain/units.js';
import { templateFromFlow, BUILTIN_TEMPLATES } from '../domain/workflow-templates.js';
import { warehouseIdsOf } from '../domain/warehouses.js';
import { cleanSchedule, DEFAULT_BATCH_SCHEDULE } from '../domain/batch.js';
import { DEDUCT_TYPES } from '../domain/workflows.js';
import { toMultiItem } from '../domain/item-lines.js';
import { cleanWhen, cleanTimeout, stageElse, taskElse, isTimeRule, timeTypeOf, QUOTA_FIELD, describeRule, TIME_COND_LABEL, leafRules, needOf, timeoutLevels } from '../domain/conditions.js';
import { FILE_LIMITS } from '../domain/attachments.js';
import { NOTIFY_TEXT_MAX, NOTIFY_TEXT_KEYS, varNames, knownVar, varFields } from '../domain/notify-vars.js';
import { subflowTargets, subflowMissing } from '../domain/subflow.js';
import { cleanConflict, conflictOn, RULE_TYPES } from '../domain/conflicts.js';

export const FIELD_TYPES = {
  text: '一行文字',
  textarea: '多行文字',
  date: '日期',
  time: '時間',
  person: '姓名（可以從人員選）',
  unit: '單位',
  phone: '電話',
  stepper: '數字（加減器）',
  check: '是／否（打勾）',
  select: '下拉選單',
  itemlist: '品項清單（一張單可以選好幾樣，各填數量）',
  file: '附件（上傳檔案、照片）',
  calc: '自動計算（例：數量 × 單價）',
};
/** 會在途中某一步填的欄位：可以掛在這幾種步驟（審核、處理、確認的人按下去時一起填） */
export const FILL_TASK_TYPES = ['APPROVE', 'EXECUTE', 'CONFIRM'];
/** 一行文字類的欄位（姓名、單位、電話也是一行） */
export const LINE_TYPES = ['text', 'person', 'unit', 'phone'];
/** 可以當「品項」欄位的類型（itemlist：一張單好幾樣，數量在每一行裡，不用另外的數量欄位） */
/** 可以當「品項」的欄位類型（下拉選單＝一張一樣；品項清單＝一張好幾樣） */
export const ITEM_TYPES = ['select', 'itemlist'];

/** 登記表欄位 → 單據的哪個資料（見 domain/registers.js） */
const cleanRegisterMap = (raw) => {
  const map = {};
  Object.entries(raw && typeof raw === 'object' ? raw : {}).slice(0, 40).forEach(([k, v]) => { const key = str(k).slice(0, 20); if (key) map[key] = str(v).slice(0, 40); });
  return map;
};

/** 只防呆（太大的資料），不限制流程能拉多長：階段、步驟、欄位都可以一直加 */
const LIMITS = { fields: 100, stages: 100, tasksPerStage: 20, slots: 100, options: 200, warehouses: 20 };
const str = (v) => String(v ?? '').trim();
/** 可以自訂的按鈕、通知文字（沒填＝預設：核准、駁回、有問題、「請審核「步驟名稱」」）；通知文字可以放 {下週三} 等變數，放寬到 100 字 */
export const TEXT_MAX = { approve_text: 10, reject_text: 10, return_text: 10, problem_text: 10, fail_text: 10, notify_text: NOTIFY_TEXT_MAX, reject_notify: NOTIFY_TEXT_MAX, return_notify: NOTIFY_TEXT_MAX };
const TEXT_NAMES = {
  approve_text: '核准按鈕文字', reject_text: '駁回按鈕文字', return_text: '退回按鈕文字', problem_text: '「有問題」按鈕文字', fail_text: '「無法處理」按鈕文字',
  notify_text: '通知內容', reject_notify: '駁回時通知申請人的話', return_notify: '退回時通知申請人的話',
};
const int = (v, fallback) => (Number.isInteger(Number(v)) && String(v).trim() !== '' ? Number(v) : fallback);
const ID_RE = /^[A-Za-z][\w-]{0,31}$/;

/** 產生內部代碼（欄位、步驟） */
export const newId = (prefix = 't') => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const newFieldKey = () => newId('f');

/** 檢查並去重對象清單 */
/**
 * @param {{ userIds: string[], unitIds?: string[]|null, rankIds?: string[]|null, allowApplicantUnit?: boolean }} opts
 *   unitIds / rankIds：依單位與層級指定時檢查存在（null = 不檢查，例如前端）；allowApplicantUnit：「申請人單位的…」只用在審核、處理、通知
 */
export function cleanSlots(slots, { userIds, unitIds = null, rankIds = null, allowApplicant = false, allowEveryone = false, allowUnitSupervisor = false, allowWarehouseManagers = false, allowApplicantUnit = false, allowAssigneeSupervisor = false, fieldKeys = null }) {
  const out = [];
  const okUnit = (id) => !!id && (!unitIds || unitIds.includes(id));
  const okRank = (id) => !!id && (!rankIds || rankIds.includes(id));
  for (const slot of slots || []) {
    const { kind, value, unitId, rankId } = parseSlot(slot);
    const orgOk = (kind === 'pos' && okUnit(unitId) && !!parseSlot(slot).title)
      || (kind === 'unit' && okUnit(unitId) && (!rankId || okRank(rankId)))
      || (kind === 'rank' && okRank(rankId))
      || (kind === APPLICANT_UNIT && allowApplicantUnit && (!rankId || okRank(rankId)));
    const ok = orgOk || (kind === 'user' && userIds.includes(value))
      || (kind === 'title' && value && value.length <= 10)
      || (kind === APPLICANT && allowApplicant)
      || (kind === UNIT_SUPERVISOR && allowUnitSupervisor && (!value || /^[2-5]$/.test(value))) // 往上第 2～5 層主管
      || (kind === WAREHOUSE_MANAGERS && allowWarehouseManagers)
      || (kind === ASSIGNEE_SUPERVISOR && allowAssigneeSupervisor) // ⏰ 逾時：負責這一步的人的主管
      || (kind === 'field' && !!fieldKeys && fieldKeys.includes(value)) // 👤 表單裡填的人（姓名欄位）
      || (kind === EVERYONE && allowEveryone);
    if (ok && !out.includes(slot)) out.push(slot);
  }
  return out;
}

/**
 * @param {object} input 配方
 * @param {object} ctx
 * @param {object[]} ctx.others    其他流程（檢查名稱、前綴重複）
 * @param {string[]} ctx.userIds   存在的帳號 id（檢查指定人員）
 * @param {object|null} ctx.existing 修改時為原本的配方（前綴不可改）
 * @param {string[]} ctx.archiveTargetIds 啟用中的歸檔目標 id
 * @param {string[]|null} ctx.warehouseIds 可選的倉庫 id（null = 不檢查，例如前端還沒載入）
 * @returns {{ ok: boolean, value: object, errors: string[] }}
 */
export function validateWorkflow(input = {}, { others = [], userIds = [], existing = null, archiveTargetIds = [], warehouseIds = null, unitIds = null, rankIds = null, registerIds = null } = {}) {
  const errors = [];
  // 領用一律「一張單可以領好幾樣」：品項欄位還是下拉選單（舊的一張一樣）就改成品項清單，數量併進去
  if (Array.isArray(input?.fields)) { input = JSON.parse(JSON.stringify(input)); toMultiItem(input); }
  const org = { unitIds, rankIds }; // 依單位／層級指定的對象：檢查單位、層級存在
  // 有庫存連動時：可以指定「倉庫管理人員」、品項欄位的選項由倉庫自動帶入
  const invEnabled = !!input.inventory?.enabled;
  const autoOptionsField = invEnabled ? str(input.inventory.item_field) : '';

  /* ---------- 基本資料 ---------- */
  const name = str(input.name);
  if (!name) errors.push('請輸入流程名稱');
  else if (name.length > 20) errors.push('流程名稱最多 20 字');
  else if (others.some((w) => w.name === name)) errors.push(`已有名為「${name}」的流程`);

  const icon = str(input.icon) || '📋';
  if ([...icon].length > 4) errors.push('圖示請用 1 個表情符號');
  const desc = str(input.desc).slice(0, 60);
  const category = str(input.category);
  if (category.length > 10) errors.push('分類最多 10 字');

  const prefix = existing ? existing.prefix : str(input.prefix).toUpperCase();
  if (!existing) {
    if (!/^[A-Z]{2,4}$/.test(prefix)) errors.push('單號前綴需為 2–4 個英文字母');
    else if (others.some((w) => w.prefix === prefix)) errors.push(`單號前綴 ${prefix} 已被其他流程使用`);
  }

  let startBy = cleanSlots(input.start_by, { userIds, ...org, allowEveryone: true });
  if (startBy.includes(EVERYONE)) startBy = [EVERYONE];
  if (!startBy.length) errors.push('請設定「誰可以發起」');

  /* ---------- 欄位 ---------- */
  const rawFields = Array.isArray(input.fields) ? input.fields : [];
  if (!rawFields.length) errors.push('請至少新增一個表單欄位');
  if (rawFields.length > LIMITS.fields) errors.push(`表單欄位最多 ${LIMITS.fields} 個`);
  const keys = new Set();
  const labels = new Set();
  const fields = rawFields.map((f, i) => {
    const n = `欄位 ${i + 1}`;
    const key = str(f.key);
    const label = str(f.label);
    const type = f.type;
    if (!ID_RE.test(key) || keys.has(key)) errors.push(`${n}：內部代碼無效或重複`);
    keys.add(key);
    if (!label) errors.push(`${n}：請輸入欄位名稱`);
    else if (label.length > 20) errors.push(`${n}：欄位名稱最多 20 字`);
    else if (labels.has(label)) errors.push(`${n}：欄位名稱「${label}」重複`);
    labels.add(label);
    if (!FIELD_TYPES[type]) errors.push(`${n}：類型無效`);

    const out = { key, label, type, required: !!f.required };
    if (type === 'itemlist') {
      // 每一樣的數量上限
      const max = int(f.max, 99);
      if (max < 1 || max > 9999) errors.push(`${n}「${label}」：每一樣的數量上限需介於 1–9999`);
      out.max = max;
      if (str(f.qty_key)) out.qty_key = str(f.qty_key).slice(0, 40); // 舊的寫法（品名＋數量）送來時，數量在這一欄
    }
    if (ITEM_TYPES.includes(type) && key === autoOptionsField) {
      out.options = []; // 讀取時自動帶入倉庫品項
    } else if (ITEM_TYPES.includes(type)) {
      const options = [...new Set((f.options || []).map(str).filter(Boolean))];
      if (!options.length) errors.push(`${n}「${label}」：請至少輸入一個選項`);
      if (options.length > LIMITS.options) errors.push(`${n}「${label}」：選項最多 ${LIMITS.options} 個`);
      if (options.some((o) => o.length > 30)) errors.push(`${n}「${label}」：每個選項最多 30 字`);
      out.options = options;
    } else if (type === 'stepper') {
      const min = int(f.min, 0);
      const max = int(f.max, 99);
      const def = int(f.default, min);
      if (min > max) errors.push(`${n}「${label}」：最小值不能大於最大值`);
      if (def < min || def > max) errors.push(`${n}「${label}」：預設值需介於最小值與最大值之間`);
      Object.assign(out, { min, max, default: def });
    } else if (type === 'textarea') {
      const maxLength = int(f.maxLength, 500);
      if (maxLength < 1 || maxLength > 2000) errors.push(`${n}「${label}」：字數上限需介於 1–2000`);
      Object.assign(out, { maxLength, placeholder: str(f.placeholder).slice(0, 50) });
    } else if (LINE_TYPES.includes(type)) {
      const placeholder = str(f.placeholder).slice(0, 50);
      if (placeholder) out.placeholder = placeholder;
    } else if (type === 'calc') {
      // 🧮 自動計算：只能用前面的數字／品項清單／計算欄位；系統算，不用填
      const { out: c, error } = cleanCalc(f, rawFields.slice(0, i).map((x) => ({ key: str(x.key), type: x.type })));
      if (error) errors.push(`${n}「${label}」：${error}`);
      Object.assign(out, c, { required: false });
    } else if (type === 'file') {
      // 📎 附件：最多幾個檔案
      const maxFiles = int(f.maxFiles, FILE_LIMITS.perField);
      if (maxFiles < 1 || maxFiles > FILE_LIMITS.perField) errors.push(`${n}「${label}」：檔案數量上限需介於 1–${FILE_LIMITS.perField}`);
      out.maxFiles = maxFiles;
    }
    // 途中才填（某一步的人按下去時填）：之後確認是不是審核／處理／確認步驟
    const fillAt = type === 'calc' ? '' : str(f.fill_at); // 計算欄位系統自己算，不掛在哪一步
    if (fillAt) out.fill_at = fillAt;
    return out;
  });

  let summaryFields = (input.summary_fields || []).filter((k) => keys.has(k));
  if (!summaryFields.length && fields[0]) summaryFields = [fields[0].key];

  /* ---------- 階段與步驟 ---------- */
  const fieldKeys = fields.filter((f) => f.type === 'person').map((f) => f.key); // 👤 可以「交給表單裡填的人」的欄位
  const rawStages = Array.isArray(input.stages) ? input.stages : [];
  if (rawStages.length > LIMITS.stages) errors.push(`流程階段最多 ${LIMITS.stages} 個`);
  const taskIds = new Set();

  /** 自訂文字（按鈕、通知）：沒填＝用預設的，不存 */
  const customTexts = (out, t, n, keys) => {
    keys.forEach((k) => {
      const v = str(t[k]);
      if (!v) return;
      if (v.length > TEXT_MAX[k]) errors.push(`${n}：${TEXT_NAMES[k]}最多 ${TEXT_MAX[k]} 字`);
      out[k] = v.slice(0, TEXT_MAX[k]);
    });
    return out;
  };
  const normalizeTask = (t, where) => {
    const label = str(t.label);
    const n = `${where}${label ? `「${label}」` : ''}`;
    if (!label) errors.push(`${where}：請輸入步驟名稱`);
    else if (label.length > 20) errors.push(`${n}：步驟名稱最多 20 字`);
    const id = str(t.id);
    if (!ID_RE.test(id) || taskIds.has(id) || id === QUOTA_TASK_ID) errors.push(`${n}：內部代碼無效或重複`);
    taskIds.add(id);

    if (t.type === 'REGISTER') {
      // 📒 紀錄歸檔：流程走到這一步時，自動在登記表登記一筆（欄位從單據帶入）
      const registerId = str(t.register_id);
      if (!registerId) errors.push(`${n}：請選擇要登記到哪個登記表`);
      else if (registerIds && !registerIds.includes(registerId)) errors.push(`${n}：選的登記表不在了（或已停用），請重新選擇`);
      return { id, type: 'REGISTER', label, register_id: registerId, register_map: cleanRegisterMap(t.register_map) };
    }
    if (t.type === 'SUBFLOW') {
      // 🧩 開另一張單（申請人一樣）：要選哪個業務；那邊必填的欄位要從這張帶過去
      const wid = str(t.workflow_id);
      const target = wid ? others.find((w) => w.id === wid && !w.deleted) : null;
      if (!wid) errors.push(`${n}：請選要開哪一個業務的單`);
      else if (existing && wid === existing.id) errors.push(`${n}：不能開自己這個業務的單（會一直開下去）`);
      else if (!target) errors.push(`${n}：要開的業務不在了，請重新選`);
      const map = {};
      Object.entries(t.field_map && typeof t.field_map === 'object' ? t.field_map : {}).forEach(([to, from]) => {
        const toOk = !target || subflowTargets(target.fields).some((f) => f.key === to);
        const fromOk = from === '@id' || from === '@applicant' || fields.some((f) => f.key === from);
        if (toOk && from && fromOk) map[to] = from;
      });
      if (target) {
        const miss = subflowMissing({ field_map: map }, target.fields);
        if (miss.length) errors.push(`${n}：「${target.name}」的${miss.map((f) => `「${f.label}」`).join('、')}是必填，要從這張單帶過去（在「帶過去的資料」選）`);
      }
      return { id, type: 'SUBFLOW', label, workflow_id: wid, field_map: map, wait: t.wait !== false };
    }
    if (t.type === 'BATCH') {
      // 📅 定時收單：到固定時間（每週二 17:00）把等著的單一起往下送；notify＝另外要收到這批總表的人
      const { schedule, error } = cleanSchedule(t.schedule);
      if (error) errors.push(`${n}：${error}`);
      const notify = cleanSlots(t.notify, { userIds, ...org, allowUnitSupervisor: false, allowWarehouseManagers: invEnabled, fieldKeys: [] });
      return { id, type: 'BATCH', label, schedule: schedule || { ...DEFAULT_BATCH_SCHEDULE }, notify };
    }
    if (t.type === 'REJECT') {
      // 🚫 駁回：走到就駁回（要接在條件後面，下面檢查）；reject_notify＝給申請人看的原因（沒填＝哪個條件不符合）
      return customTexts({ id, type: 'REJECT', label }, t, n, ['reject_notify']);
    }
    if (t.type === 'NOTIFY') {
      const targets = cleanSlots(t.targets, { userIds, ...org, allowApplicant: true, allowUnitSupervisor: true, allowWarehouseManagers: invEnabled, allowApplicantUnit: true, fieldKeys });
      if (!targets.length) errors.push(`${n}：請選擇要通知誰（不需要通知就刪除這個步驟）`);
      return customTexts({ id, type: 'NOTIFY', label, targets }, t, n, ['notify_text']);
    }
    if (t.type === 'APPROVE' || t.type === 'EXECUTE') {
      const isApprove = t.type === 'APPROVE';
      const modes = isApprove ? APPROVE_MODES : EXECUTE_MODES;
      const assignees = cleanSlots(t.assignees, { userIds, ...org, allowApplicant: !isApprove, allowUnitSupervisor: true, allowWarehouseManagers: invEnabled, allowApplicantUnit: true, fieldKeys });
      if (!assignees.length) errors.push(`${n}：請指定${isApprove ? '審核人' : '處理人'}`);
      if (assignees.length > LIMITS.slots) errors.push(`${n}：最多 ${LIMITS.slots} 位`);
      const mode = modes[t.mode] ? t.mode : null;
      if (!mode) errors.push(`${n}：請選擇${isApprove ? '審核' : '處理'}方式`);
      const out = { id, type: t.type, label, assignees, mode, notify_assignee: t.notify_assignee !== false };
      if (!isApprove) {
        const actionText = str(t.action_text) || '完成';
        if (actionText.length > 10) errors.push(`${n}：按鈕文字最多 10 字`);
        Object.assign(out, { action_text: actionText, require_note: !!t.require_note });
        if (t.can_fail) out.can_fail = true; // 🛠️ 可以按「無法處理」（要寫原因）：後面有「無法處理」的路就改走，沒有就結束
      }
      return customTexts(out, t, n, isApprove ? ['approve_text', 'reject_text', 'return_text', 'notify_text', 'reject_notify', 'return_notify'] : ['return_text', 'notify_text', 'return_notify', ...(t.can_fail ? ['fail_text'] : [])]);
    }
    if (t.type === 'CONFIRM') {
      // 確認：例如「申請人確認已領到」；有問題時通知前一步的經手人，另外也可以指定要通知誰
      const slotOpts = { userIds, ...org, allowApplicant: true, allowUnitSupervisor: true, allowWarehouseManagers: invEnabled, allowApplicantUnit: true, fieldKeys };
      const assignees = cleanSlots(t.assignees, slotOpts);
      if (!assignees.length) errors.push(`${n}：請指定由誰確認`);
      if (assignees.length > LIMITS.slots) errors.push(`${n}：最多 ${LIMITS.slots} 位`);
      const mode = CONFIRM_MODES[t.mode] ? t.mode : null;
      if (!mode) errors.push(`${n}：請選擇確認方式`);
      const actionText = str(t.action_text) || '確認沒問題';
      if (actionText.length > 10) errors.push(`${n}：按鈕文字最多 10 字`);
      const problemNotify = cleanSlots(t.problem_notify, slotOpts);
      if (problemNotify.length > LIMITS.slots) errors.push(`${n}：有問題時通知的對象最多 ${LIMITS.slots} 個`);
      // ⏳ 等到某個日期過了才請他確認（請假「結束日期」過了才請申請人按「已銷假」）：要是申請時就填的日期欄位
      const waitField = str(t.wait_field);
      const waitOk = !waitField || fields.some((f) => f.key === waitField && f.type === 'date' && !f.fill_at);
      if (!waitOk) errors.push(`${n}：要等的日期欄位不在了（或不是申請時填的日期），請重新選`);
      return customTexts({ id, type: 'CONFIRM', label, assignees, mode, action_text: actionText, problem_notify: problemNotify, notify_assignee: t.notify_assignee !== false, ...(waitField && waitOk ? { wait_field: waitField } : {}) }, t, n, ['problem_text', 'notify_text']);
    }
    errors.push(`${where}：步驟類型無效`);
    return null;
  };

  const stages = rawStages.map((stage, si) => {
    const tasks = Array.isArray(stage?.tasks) ? stage.tasks : [];
    if (!tasks.length) errors.push(`階段 ${si + 1}：沒有任何步驟`);
    if (tasks.length > LIMITS.tasksPerStage) errors.push(`階段 ${si + 1}：同時進行的步驟最多 ${LIMITS.tasksPerStage} 個`);
    return {
      raw: stage,
      tasks: tasks.map((t, ti) => {
        const where = `階段 ${si + 1} 的第 ${ti + 1} 個步驟`;
        const out = normalizeTask(t, where);
        if (!out) return out;
        out._raw = t;
        if (t.otherwise) out.otherwise = true; // 🔀 同一階段的分岔都不符合才做
        // ⏰ 逾時（放太久沒人處理）
        if (t.timeout) {
          const { timeout, errors: te } = cleanTimeout(t.timeout, out.type, (slots) => cleanSlots(slots, { userIds, ...org, allowApplicant: true, allowUnitSupervisor: true, allowWarehouseManagers: invEnabled, allowApplicantUnit: true, allowAssigneeSupervisor: true, fieldKeys }));
          te.forEach((e) => errors.push(`${where}「${out.label}」：${e}`));
          if (timeout) out.timeout = timeout;
        }
        return out;
      }).filter(Boolean),
    };
  });
  // 🔀 箭頭上的條件：進到階段的箭頭（stage.when）、同一階段分岔到某一步的箭頭（task.when）；只能用前面階段的結果
  const everyTask = stages.flatMap((st) => st.tasks);
  stages.forEach((st, si) => {
    const earlier = stages.slice(0, si).flatMap((x) => x.tasks);
    // ⏱️ 時間、📊 上限的設定在後面整理，這裡只檢查條件本身（有沒有設定時間、開數量管控，最後再看）
    const opt = { unitIds, tasks: earlier, allTasks: everyTask, self: existing?.id ? `wf:${existing.id}` : '' };
    const raw = st.raw;
    delete st.raw;
    if (raw?.when?.length) {
      const { when, errors: ce } = cleanWhen(raw.when, fields, opt);
      ce.forEach((e) => errors.push(`進到階段 ${si + 1} 的箭頭：${e}`));
      if (when.length) st.when = when;
    }
    st.tasks.forEach((t) => {
      const rt = t._raw;
      delete t._raw;
      if (!rt?.when?.length) return;
      const { when, errors: ce } = cleanWhen(rt.when, fields, opt);
      ce.forEach((e) => errors.push(`分岔到「${t.label}」的箭頭：${e}`));
      if (when.length) t.when = when;
    });
  });

  // 🔀「否則」：符合走上面、不符合走這裡（排外）；有條件就要決定不符合時怎麼走
  stages.forEach((st, si) => {
    const raw = rawStages[si] || {};
    if (raw.otherwise) {
      if (si > 0 && (stages[si - 1].when?.length || stages[si - 1].otherwise)) st.otherwise = true;
      else errors.push(`階段 ${si + 1}：「否則」要接在有條件的箭頭後面`);
    }
    if (raw.else === 'skip' && st.when?.length) st.else = 'skip';
    if (raw.branch_else === 'skip') st.branch_else = 'skip';
    // 🤝 同時的好幾個步驟：其中幾個完成就往下（剩下的不用做）
    if (raw.need !== undefined && raw.need !== null && raw.need !== '') {
      const n = needOf({ ...st, need: raw.need === 'any' ? 1 : raw.need });
      if (n) st.need = n;
    }
    st.tasks.forEach((t) => {
      if (!t.otherwise) return;
      if (t.when?.length) { errors.push(`「${t.label}」是「否則」的步驟，不用再寫條件`); delete t.otherwise; }
      else if (!st.tasks.some((x) => !x.otherwise && x.when?.length)) { errors.push(`「${t.label}」是「否則」的步驟，但同一階段沒有寫條件的分岔`); delete t.otherwise; }
    });
  });
  // 🚫 駁回要接在條件後面（或是「否則」的路），不然每一張都會被駁回
  stages.forEach((st, si) => st.tasks.forEach((t) => {
    if (t.type === 'REJECT' && !(st.when?.length || t.when?.length || st.otherwise || t.otherwise)) errors.push(`階段 ${si + 1}「${t.label}」：駁回前面要有條件（例如「⏱️ 同一個人時間重疊」），不然每一張都會被駁回`);
  }));
  stages.forEach((st, si) => {
    if (stageElse(stages, si) === 'open') errors.push(`進到階段 ${si + 1} 的箭頭有條件（${st.tasks.map((t) => `「${t.label}」`).join('')}）：請設定不符合時怎麼走（加「否則」要做的步驟，或直接往下走）`);
    if (taskElse(st) === 'open') errors.push(`階段 ${si + 1} 有分岔的條件：請設定都不符合時怎麼走（加「否則」要做的步驟，或都不符合就不做）`);
    if (!st.tasks.some((t) => !t.otherwise && t.when?.length)) delete st.branch_else;
  });

  // ⏰ 期限由前面的人定：要是前面階段的審核、處理、確認步驟
  stages.forEach((st, si) => {
    const earlier = stages.slice(0, si).flatMap((x) => x.tasks).filter((t) => FILL_TASK_TYPES.includes(t.type));
    st.tasks.forEach((t) => {
      if (t.timeout?.set_by && !earlier.some((e) => e.id === t.timeout.set_by)) errors.push(`「${t.label}」的逾時：期限要由前面階段的審核、處理或確認的人定（或改成流程固定）`);
    });
  });

  // 👤 交給表單裡填的人：那一欄要在這一步之前就填好（申請時填，或前面階段的人填）
  stages.forEach((st, si) => {
    const earlier = new Set(stages.slice(0, si).flatMap((x) => x.tasks).map((t) => t.id));
    st.tasks.forEach((t) => {
      const keys = fieldSlotKeys({ stages: [{ tasks: [t] }] });
      keys.forEach((k) => {
        const f = fields.find((x) => x.key === k);
        if (f?.fill_at && !earlier.has(f.fill_at)) errors.push(`「${t.label}」交給「${f.label}」填的人：「${f.label}」要在這一步之前填好（申請時填，或前面階段的人填）`);
      });
    });
  });

  // 途中才填的欄位：要掛在流程裡的審核、處理、確認步驟上
  const fillable = new Map(stages.flatMap((st) => st.tasks).filter((t) => FILL_TASK_TYPES.includes(t.type)).map((t) => [t.id, t]));
  fields.forEach((f, i) => {
    if (f.fill_at && !fillable.has(f.fill_at)) errors.push(`欄位 ${i + 1}「${f.label}」：要在哪一步填？請選流程裡的審核、處理或確認步驟（或改成申請時填）`);
  });
  const lateFill = (key) => !!fields.find((f) => f.key === key)?.fill_at;
  // 條件用到的欄位：到那一步之前就要有值（申請時填，或更早的階段填）
  const stageOfTask = new Map(stages.flatMap((st, si) => st.tasks.map((t) => [t.id, si])));
  /** 計算欄位用到的欄位中，最晚才填的那個（都是申請時填 → null） */
  const lateSource = (f, seen = new Set()) => {
    if (seen.has(f.key)) return null;
    seen.add(f.key);
    return calcRefs(f).map((k) => fields.find((x) => x.key === k)).filter(Boolean)
      .map((x) => (x.type === 'calc' ? lateSource(x, seen) : x)).filter((x) => x?.fill_at)
      .sort((a, b) => (stageOfTask.get(b.fill_at) ?? -1) - (stageOfTask.get(a.fill_at) ?? -1))[0] || null;
  };
  // 💬 通知文字裡的 {變數}：要認得；途中才填的欄位要在更早的階段就填好（同一階段同時進行，還沒填）
  stages.forEach((st, si) => st.tasks.forEach((t) => NOTIFY_TEXT_KEYS.forEach((k) => {
    if (!t[k]) return;
    const where = `「${t.label}」的${TEXT_NAMES[k]}`;
    const bad = [...new Set(varNames(t[k]))].filter((v) => !knownVar(v, fields));
    if (bad.length) errors.push(`${where}：${bad.map((v) => `{${v}}`).join('、')} 系統不認得（要用欄位名稱、申請人等這張單的資料，或日期例如 {下週三}；可以用「＋ 插入變數」挑）`);
    varFields(t[k], fields).filter((f) => f.fill_at && stageOfTask.has(f.fill_at) && stageOfTask.get(f.fill_at) >= si).forEach((f) => {
      errors.push(`${where}用到「${f.label}」，但要到「${fillable.get(f.fill_at)?.label || '後面的步驟'}」才填；請把「${t.label}」放到那一步後面（下一個階段）`);
    });
  })));
  // ⏰ 逾時自己寫的通知：{變數} 一樣要認得
  stages.forEach((st) => st.tasks.forEach((t) => timeoutLevels(t.timeout).forEach((lv, i) => {
    if (!lv.text) return;
    const bad = [...new Set(varNames(lv.text))].filter((v) => !knownVar(v, fields));
    if (bad.length) errors.push(`「${t.label}」逾時${timeoutLevels(t.timeout).length > 1 ? `第 ${i + 1} 段` : ''}的通知：${bad.map((v) => `{${v}}`).join('、')} 系統不認得`);
  })));
  stages.forEach((st, si) => [[st.when, `進到階段 ${si + 1} 的箭頭`], ...st.tasks.map((t) => [t.when, `分岔到「${t.label}」的箭頭`])].forEach(([when, where]) => leafRules(when).forEach((r) => {
    // 用到的欄位：看的那一欄、比的那一欄（ref）
    [r.field, r.ref].map((k) => fields.find((x) => x.key === k)).filter(Boolean).forEach((f) => {
      // 🧮 計算欄位：看公式用到的欄位裡最晚填的那個
      const late = f?.type === 'calc' ? lateSource(f) : f;
      if (late?.fill_at && stageOfTask.has(late.fill_at) && stageOfTask.get(late.fill_at) >= si) {
        errors.push(`${where}用到「${f.label}」，但${late === f ? '這個欄位' : `它用到的「${late.label}」`}要到「${fillable.get(late.fill_at)?.label || '後面的步驟'}」才填；請改用更早就填好的欄位`);
      }
    });
  })));

  /* ---------- 歸檔 ---------- */
  const rawArchive = input.archive || {};
  const targetId = str(rawArchive.target_id);
  if (!archiveTargetIds.includes(targetId)) errors.push('請選擇歸檔目標（歸檔到哪裡）');
  const archive = {
    target_id: targetId,
    notify: cleanSlots(rawArchive.notify, { userIds, ...org, allowApplicant: true, allowUnitSupervisor: true, allowWarehouseManagers: invEnabled, allowApplicantUnit: true, fieldKeys }),
    include_rejected: !!rawArchive.include_rejected,
  };
  // 📒 同時登記到登記表（也是一種歸檔）：register_map＝登記表欄位 → 單據的哪個資料（見 domain/registers.js）
  const registerId = str(rawArchive.register_id);
  if (registerId) {
    if (registerIds && !registerIds.includes(registerId)) errors.push('歸檔：選的登記表不在了（或已停用），請重新選擇');
    archive.register_id = registerId;
    archive.register_map = cleanRegisterMap(rawArchive.register_map);
  }

  /* ---------- 數量管控（單位領用上限） ---------- */
  // 領用（庫存連動）的業務預設開著：沒替單位設上限就是不限；品項欄位沒選就跟庫存連動用同一個
  const rawQuota = input.quota || {};
  const invOn = !!input.inventory?.enabled && !!str(input.inventory?.item_field);
  const restock = invOn && input.inventory.direction === 'in'; // 🛒 補貨：不算單位額度
  const quota = {
    enabled: restock ? false : input.quota === undefined ? invOn : !!rawQuota.enabled,
    item_field: str(rawQuota.item_field) || (invOn ? str(input.inventory.item_field) : ''), qty_field: str(rawQuota.qty_field),
    reason_field: str(rawQuota.reason_field), // 超量時當需求說明的文字欄位（平常選填，超量時必填）
  };
  if (quota.enabled) {
    if (lateFill(quota.item_field) || lateFill(quota.qty_field)) errors.push('數量管控：品項和數量要在申請時填（不能改成途中才填）');
    const itemF = fields.find((f) => f.key === quota.item_field && ITEM_TYPES.includes(f.type));
    if (!itemF) errors.push('數量管控：請選擇「品項」欄位（需為下拉選單或品項清單）');
    if (itemF?.type === 'itemlist') quota.qty_field = ''; // 數量在清單的每一行裡
    else if (!fields.some((f) => f.key === quota.qty_field && f.type === 'stepper')) errors.push('數量管控：請選擇「數量」欄位（需為數字）');
    if (quota.reason_field && !fields.some((f) => f.key === quota.reason_field && f.type === 'textarea')) errors.push('數量管控：「超量時的需求說明」請選擇文字欄位');
  }

  /* ---------- 庫存連動 ---------- */
  const rawInv = input.inventory || {};
  // 可以從好幾個倉庫領（流程一樣）；warehouse_id 留著＝第一個（舊程式、舊資料用）
  const whIds = warehouseIdsOf(rawInv).slice(0, LIMITS.warehouses);
  const inventory = {
    enabled: !!rawInv.enabled, warehouse_ids: whIds, warehouse_id: whIds[0] || '',
    item_field: str(rawInv.item_field), qty_field: str(rawInv.qty_field), deduct_task_id: str(rawInv.deduct_task_id),
    direction: rawInv.direction === 'in' ? 'in' : 'out', // 'in' = 🛒 補貨：完成時入庫
  };
  if (inventory.enabled) {
    if (!whIds.length) errors.push(inventory.direction === 'in' ? '庫存連動：請選擇補到哪個倉庫' : '庫存連動：請選擇從哪個倉庫領');
    else if (warehouseIds && whIds.some((id) => !warehouseIds.includes(id))) errors.push('庫存連動：有倉庫已經停用或刪除，請重新勾選從哪些倉庫領');
    const itemF = fields.find((f) => f.key === inventory.item_field && ITEM_TYPES.includes(f.type));
    if (!itemF) errors.push('庫存連動：請選擇「品項」欄位（需為下拉選單或品項清單）');
    if (itemF?.type === 'itemlist') inventory.qty_field = ''; // 數量在清單的每一行裡
    else if (!fields.some((f) => f.key === inventory.qty_field && f.type === 'stepper')) errors.push('庫存連動：請選擇「數量」欄位（需為數字）');
    if (lateFill(inventory.item_field) || lateFill(inventory.qty_field)) errors.push('庫存連動：品項和數量要在申請時填（不能改成途中才填）');
    // 扣庫存掛在某一步下面：審核、處理、確認都可以（通知是自動的，不能掛）
    if (stages.some((s) => s.tasks.some((t) => t.id === inventory.deduct_task_id && (t.when?.length || s.when?.length || s.otherwise || t.otherwise)))) {
      errors.push(inventory.direction === 'in' ? '庫存連動：入庫掛的那一步，前面的箭頭不能有條件（略過就不會入庫了）' : '庫存連動：扣庫存掛的那一步，前面的箭頭不能有條件（略過就不會扣庫存了）');
    }
    if (!stages.some((s) => s.tasks.some((t) => t.id === inventory.deduct_task_id && DEDUCT_TYPES.includes(t.type)))) {
      errors.push(inventory.direction === 'in' ? '庫存連動：請選擇哪一步完成時入庫（例如倉庫管理人員「到貨入庫」）' : '庫存連動：請選擇哪一步完成時扣庫存（審核、處理或確認）');
    }
  }

  /* ---------- 誰可以查看全部單據（🔐 資料權限） ---------- */
  const viewers = cleanSlots(input.viewers, { userIds, ...org, allowEveryone: true });

  /* ---------- ⏱️ 時間規則（請假、借用、值班…）：送出時跟其他還有效的單比（見 domain/conflicts.js、time-rules.js） ---------- */
  //   規則（時間不能重疊、次數上限…）寫在流程圖的 🔀 條件上；這裡只留時間怎麼算＋👥 每天至少幾筆（排班表標缺人）
  const rawCf = input.conflict ? { ...input.conflict, rules: (Array.isArray(input.conflict.rules) ? input.conflict.rules : []).filter((r) => r?.type === 'cover') } : null;
  const cf = rawCf ? cleanConflict(rawCf, fields, { extra: ['@applicant'], lateFill, self: existing?.id ? `wf:${existing.id}` : '' }) : null;
  if (cf) errors.push(...cf.errors);
  // 🔀 條件裡的 ⏱️ 時間規則要先設定「哪一天」；📊 超過單位上限要開數量管控
  const timeOn = conflictOn(cf?.value);
  stages.forEach((st, si) => [[st.when, `進到階段 ${si + 1} 的箭頭`], ...st.tasks.map((t) => [t.when, `分岔到「${t.label}」的箭頭`])].forEach(([when, where]) => leafRules(when).forEach((r) => {
    if (isTimeRule(r.field)) {
      const needs = RULE_TYPES[timeTypeOf(r.field)]?.needs;
      if (!timeOn) errors.push(`${where}：「${TIME_COND_LABEL[timeTypeOf(r.field)]}」要先在「🗓️ 時間・排班表」選哪一天（日期欄位）`);
      else if (needs === 'end' && !(cf.value.start && cf.value.end)) errors.push(`${where}：「${describeRule(r)}」要先在「🗓️ 時間・排班表」選幾點開始、幾點結束`);
      else if (needs === 'start' && !cf.value.start) errors.push(`${where}：「${describeRule(r)}」要先在「🗓️ 時間・排班表」選幾點開始`);
    }
    if (r.field === QUOTA_FIELD && !quota.enabled) errors.push(`${where}：「超過單位上限」要先開「📊 數量管控」`);
  })));

  const value = {
    ...(existing ? { id: existing.id } : {}),
    name, icon, desc, category, prefix,
    active: input.active !== false,
    start_by: startBy,
    viewers,
    summary_fields: summaryFields,
    fields,
    stages,
    archive,
    quota,
    inventory,
    ...(cf ? { conflict: cf.value } : {}),
  };
  return { ok: errors.length === 0, value, errors };
}

/**
/**
 * 單位驗證
 * @param {object} input { name, phone, location, supervisors: userId[], quotas: [{ workflow_id, item, per_request, monthly }], note, active }
 * @param {{ others: object[], userIds: string[], workflows: object[], existing: object|null }} ctx
 */
export function validateUnit(input = {}, { others = [], userIds = [], workflows = [], existing = null, rankIds = null } = {}) {
  const errors = [];
  const name = str(input.name);
  if (!name) errors.push('請輸入單位名稱');
  else if (name.length > 20) errors.push('單位名稱最多 20 字');
  else if (others.some((u) => u.name === name)) errors.push(`已有名為「${name}」的單位`);
  // 聯絡資料（職掌表）：電話（可以寫好幾個分機）、位置
  const phone = str(input.phone);
  if (phone.length > 60) errors.push('電話最多 60 字');
  const location = str(input.location);
  if (location.length > 20) errors.push('位置最多 20 字');

  const supervisors = [...new Set((input.supervisors || []).filter((id) => userIds.includes(id)))];
  // ⬆ 上級單位：流程的「往上第 2 層主管」沿著這個往上找；不能繞成一圈
  const parentId = str(input.parent_id ?? existing?.parent_id ?? '');
  if (parentId) {
    const byId = new Map(others.map((u) => [u.id, u]));
    if (existing && parentId === existing.id) errors.push('上級單位不能選自己');
    else if (!byId.has(parentId)) errors.push('選的上級單位不在了，請重新選擇');
    else if (existing) {
      const seen = new Set();
      for (let p = byId.get(parentId); p && !seen.has(p.id); p = byId.get(p.parent_id)) {
        seen.add(p.id);
        if (p.parent_id === existing.id) { errors.push(`「${byId.get(parentId).name}」在「${existing.name}」底下，不能當它的上級單位（會繞成一圈）`); break; }
      }
    }
  }
  const limit = (v, label) => {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 99999) { errors.push(`${label}需為 0–99999 的整數（留空 = 不限）`); return null; }
    return n;
  };
  const seen = new Map();
  for (const q of input.quotas || []) {
    const wf = workflows.find((w) => w.id === q.workflow_id);
    const field = wf?.quota?.enabled ? wf.fields.find((f) => f.key === wf.quota.item_field) : null;
    if (!field) { errors.push('上限設定中有不存在或未啟用數量管控的流程'); continue; }
    if (!(field.options || []).includes(q.item)) { errors.push(`「${wf.name}」沒有品項「${q.item}」`); continue; }
    const rule = {
      workflow_id: wf.id, item: q.item,
      per_request: limit(q.per_request, `「${q.item}」的單次上限`),
      monthly: limit(q.monthly, `「${q.item}」的每月上限`),
    };
    if (rule.per_request !== null || rule.monthly !== null) seen.set(`${wf.id}|${q.item}`, rule);
  }
  const quotas = [...seen.values()];
  if (quotas.length && !supervisors.length) errors.push('有設定領用上限的單位，請指定單位主管（超量時由主管審核）');

  // 職稱：這個單位有哪些職稱、各是哪個層級（沒傳 titles 就保留原本的）
  const titles = [];
  for (const t of Array.isArray(input.titles) ? input.titles : (existing?.titles || [])) {
    const title = str(t?.title);
    if (!title) continue;
    if (title.length > TITLE_MAX) { errors.push(`職稱「${title}」最多 ${TITLE_MAX} 字`); continue; }
    if (titles.some((x) => x.title === title)) { errors.push(`職稱「${title}」重複`); continue; }
    if (!t.rankId || (rankIds && !rankIds.includes(t.rankId))) { errors.push(`請替職稱「${title}」選擇層級`); continue; }
    titles.push({ title, rankId: t.rankId });
  }

  return {
    ok: errors.length === 0,
    value: { ...(existing ? { id: existing.id } : {}), name, phone, location, supervisors, parent_id: parentId, quotas, titles, note: str(input.note).slice(0, 60), active: input.active !== false },
    errors,
  };
}

/**
 * 層級表驗證（由低到高排列）
 * @param {{ id?: string, name: string }[]} input
 * @param {{ usedRankIds?: string[] }} ctx 還在用的層級（單位職稱、流程或倉庫設定）不能刪
 */
export function validateRanks(input = [], { usedRankIds = [], newId = () => `rk_${Math.random().toString(36).slice(2, 8)}` } = {}) {
  const errors = [];
  const ranks = [];
  (Array.isArray(input) ? input : []).forEach((r, i) => {
    const name = str(r?.name);
    if (!name) { errors.push(`第 ${i + 1} 個層級：請輸入名稱`); return; }
    if (name.length > RANK_NAME_MAX) errors.push(`層級「${name}」最多 ${RANK_NAME_MAX} 字`);
    if (ranks.some((x) => x.name === name)) errors.push(`層級「${name}」重複`);
    ranks.push({ id: str(r.id) || newId(), name });
  });
  if (!ranks.length) errors.push('至少要有一個層級');
  const removed = usedRankIds.filter((id) => !ranks.some((r) => r.id === id));
  if (removed.length) errors.push('有層級還在使用中（單位職稱、流程或倉庫的設定），不能刪除；請先改掉那些設定');
  return { ok: errors.length === 0, value: ranks, errors };
}

/**
 * 歸檔目標驗證
 * @param {object} input { name, code, location, retention_years, note, active }
 * @param {{ others: object[], existing: object|null }} ctx 代碼建立後不可改（歸檔編號會用到）
 */
export function validateArchiveTarget(input = {}, { others = [], existing = null } = {}) {
  const errors = [];
  const name = str(input.name);
  if (!name) errors.push('請輸入名稱');
  else if (name.length > 20) errors.push('名稱最多 20 字');
  else if (others.some((t) => t.name === name)) errors.push(`已有名為「${name}」的歸檔目標`);

  const code = existing ? existing.code : str(input.code).toUpperCase();
  if (!existing) {
    if (!/^[A-Z]{2,4}$/.test(code)) errors.push('代碼需為 2–4 個英文字母（用於歸檔編號）');
    else if (others.some((t) => t.code === code)) errors.push(`代碼 ${code} 已被使用`);
  }
  // 存放方式：只做電子歸檔不需要實體位置
  const kind = input.kind === 'electronic' ? 'electronic' : 'paper';
  // 紙本可以放好幾個地點（locations）；只給 location 的照舊收
  const locations = kind === 'electronic' ? []
    : [...new Set((Array.isArray(input.locations) ? input.locations : [input.location]).map(str).filter(Boolean))];
  const location = locations[0] || '';
  if (locations.some((l) => l.length > 40)) errors.push('存放位置最多 40 字');
  if (kind === 'paper' && !location) errors.push('紙本歸檔請填存放位置（例如 B1 檔案室 C 櫃）');
  const years = int(input.retention_years, -1);
  if (years < 0 || years > 100) errors.push('保存年限需為 0–100 的整數（0 = 永久保存）');
  const note = str(input.note).slice(0, 60);
  // 預設的電子歸檔（新業務預設歸到這裡）：改成紙本、停用前要先問使用者（unlock）；確認過就解開，之後跟一般的一樣
  const unlocking = !!existing?.builtin && (kind !== 'electronic' || input.active === false);
  if (unlocking && !input.unlock) errors.push(`「${existing.name}」是預設的電子歸檔（新業務預設歸到這裡），改成紙本或停用前要先確認`);

  return {
    ok: errors.length === 0,
    value: {
      ...(existing ? { id: existing.id } : {}), name, code, kind, location, locations, retention_years: years, note,
      active: input.active !== false, ...(existing?.builtin && !unlocking ? { builtin: true } : {}),
    },
    errors,
  };
}

export const TEMPLATE_JSON_MAX = 1000000;
const TEMPLATE_TASK_TYPES = ['NOTIFY', 'APPROVE', 'EXECUTE', 'CONFIRM', 'REGISTER', 'REJECT', 'SUBFLOW', 'BATCH'];
/**
 * 📐 流程模板驗證：只存流程的樣子，內容不必完整（之後插入或當基底時再設定、存流程時才完整檢查）
 * @param {object} input { name, icon, desc, flow }
 * @param {{ others: object[] }} ctx others = 其他自己存的模板（名稱也不能和內建模板一樣）
 */
export function validateTemplate(input = {}, { others = [] } = {}) {
  const errors = [];
  const name = str(input.name);
  if (!name) errors.push('請輸入模板名稱');
  else if (name.length > 20) errors.push('模板名稱最多 20 字');
  else if ([...BUILTIN_TEMPLATES, ...others].some((t) => t.name === name)) errors.push(`已有名為「${name}」的模板`);
  const icon = str(input.icon) || '📐';
  if ([...icon].length > 4) errors.push('圖示請用 1 個表情符號');
  const desc = str(input.desc);
  if (desc.length > 80) errors.push('說明最多 80 字');

  const raw = input.flow && typeof input.flow === 'object' ? input.flow : {};
  const flow = templateFromFlow(raw);
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  flow.fields = (Array.isArray(flow.fields) ? flow.fields : []).filter(isObj);
  flow.stages = (Array.isArray(flow.stages) ? flow.stages : []).filter(isObj) // templateFromFlow 已經只留步驟和 🚦 送出時檢查的條件
    .map((st) => ({ ...st, tasks: (Array.isArray(st.tasks) ? st.tasks : []).filter(isObj) }))
    .filter((st) => st.tasks.length);
  if (flow.conflict !== undefined && !isObj(flow.conflict)) delete flow.conflict;
  if (!flow.fields.length && !flow.stages.length) errors.push('模板是空的：至少要有一個欄位或步驟');
  if (flow.fields.length > LIMITS.fields) errors.push(`表單欄位最多 ${LIMITS.fields} 個`);
  if (flow.stages.length > LIMITS.stages) errors.push(`流程階段最多 ${LIMITS.stages} 個`);
  if (flow.stages.some((st) => st.tasks.length > LIMITS.tasksPerStage)) errors.push(`同時進行的步驟最多 ${LIMITS.tasksPerStage} 個`);
  if (flow.stages.some((st) => st.tasks.some((t) => !TEMPLATE_TASK_TYPES.includes(t.type) || !ID_RE.test(String(t.id || ''))))) errors.push('模板裡有看不懂的步驟');
  if (flow.fields.some((f) => !FIELD_TYPES[f.type] || !ID_RE.test(String(f.key || '')))) errors.push('模板裡有看不懂的欄位');
  if (JSON.stringify(flow).length > TEMPLATE_JSON_MAX) errors.push('模板內容太大');
  if (flow.icon !== undefined) flow.icon = str(flow.icon).slice(0, 8);

  return { ok: errors.length === 0, value: { name, icon, desc, flow }, errors };
}
