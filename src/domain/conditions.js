/**
 * 🔀 條件分支：條件寫在「箭頭」上
 *   stage.when＝進到這個階段的箭頭；task.when＝同一階段好幾個步驟時，分岔到這一步的箭頭
 *   流程走到那裡時判斷，不符合就自動略過（算完成，歷程記一筆 skip）
 *   when = [{ field, op, value }]：全部符合才走（AND）；空的＝一定走
 *   field：
 *     表單欄位的 key
 *     '_unit'＝申請人的單位（value 是單位 id）
 *     '@task:<步驟代碼>'＝前面某一步的結果（核准／駁回／確認沒問題／回報過問題／逾時／被略過）
 *   例：「金額 > 10000」才走院長審核；「院長審 駁回時」→ 通知申請人（駁回不再直接結束，改走這條）
 *   要走「二選一」：兩條箭頭各寫相反的條件（例如 >10000 給院長、≤10000 給主任）
 *
 * 判斷的時間：流程「走到箭頭」的時候（途中才填的欄位、前面步驟的結果，要在更前面的階段就有）
 */
import { isItemList } from './item-lines.js';

export const APPLICANT_UNIT_FIELD = '_unit';
export const TASK_PREFIX = '@task:';
export const isTaskRule = (key) => String(key || '').startsWith(TASK_PREFIX);
export const taskIdOf = (key) => String(key || '').slice(TASK_PREFIX.length);
export const MAX_RULES = 10;

/** 每一類欄位能用的比較方式 */
export const COND_OPS = {
  num: [['gt', '大於'], ['gte', '大於或等於'], ['lt', '小於'], ['lte', '小於或等於'], ['eq', '等於'], ['ne', '不等於']],
  choice: [['eq', '是'], ['ne', '不是']],
  check: [['on', '有打勾'], ['off', '沒打勾']],
  text: [['has', '包含'], ['eq', '等於'], ['filled', '有填'], ['empty', '沒填']],
  file: [['filled', '有附件'], ['empty', '沒有附件']],
  // 前面某一步的結果（依步驟種類）
  APPROVE: [['approved', '核准了'], ['rejected', '駁回了'], ['timeout', '逾時了'], ['skipped', '被略過']],
  CONFIRM: [['ok', '確認沒問題'], ['problem', '回報過問題'], ['timeout', '逾時了'], ['skipped', '被略過']],
  EXECUTE: [['done', '完成了'], ['timeout', '逾時了'], ['skipped', '被略過']],
  NOTIFY: [['done', '有通知'], ['skipped', '被略過']],
  REGISTER: [['done', '有登記'], ['skipped', '被略過']],
};
const SYMBOL = { gt: '>', gte: '≥', lt: '<', lte: '≤', eq: '＝', ne: '≠' };
/** 不用填比較值的比較方式 */
export const NO_VALUE_OPS = ['on', 'off', 'filled', 'empty', 'approved', 'rejected', 'timeout', 'skipped', 'ok', 'problem', 'done'];

/**
 * 欄位 → 條件的類別（null＝不能當條件，例如日期、時間）
 * @param {object|null} f 欄位；null 且 key 是 '_unit' 時是申請人單位
 */
export function condKind(f, key = f?.key) {
  if (key === APPLICANT_UNIT_FIELD) return 'choice';
  if (!f) return null;
  if (f.type === 'stepper' || f.type === 'number' || f.type === 'calc' || isItemList(f)) return 'num'; // 品項清單：比「總數量」
  if (f.type === 'select') return 'choice';
  if (f.type === 'check') return 'check';
  if (f.type === 'file') return 'file';
  if (['text', 'textarea', 'person', 'unit', 'phone'].includes(f.type)) return 'text';
  return null;
}

/**
 * 能當條件的東西：前面步驟的結果、申請人的單位、欄位：[{ key, label, kind, options? }]
 * @param {object[]} [tasks] 前面階段的步驟（箭頭之前就有結果的）
 */
export function condFields(fields = [], tasks = []) {
  return [
    ...tasks.map((t) => ({ key: TASK_PREFIX + t.id, label: `「${t.label || '未命名'}」的結果`, kind: t.type, task: true })),
    { key: APPLICANT_UNIT_FIELD, label: '申請人的單位', kind: 'choice' },
    ...fields.map((f) => ({ key: f.key, label: f.label || '（未命名）', kind: condKind(f), options: f.options, itemlist: isItemList(f), fill_at: f.fill_at || '' })).filter((x) => x.kind),
  ];
}

const sumQty = (v) => (Array.isArray(v) ? v.reduce((n, l) => n + (Number(l?.qty) || 0), 0) : Number(v) || 0);
const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

/** 一條規則符不符合 */
export function ruleMet(rule, rec, fields = rec?.snapshot?.fields || []) {
  if (isTaskRule(rule.field)) {
    const st = rec?.tasks?.[taskIdOf(rule.field)];
    if (!st) return rule.op === 'skipped'; // 沒走到（例如被駁回的支線略過）
    const finished = st.status === 'done' && !st.skipped && st.result !== 'rejected';
    switch (rule.op) {
      case 'approved': case 'ok': case 'done': return finished;
      case 'rejected': return st.result === 'rejected';
      case 'problem': return !!st.hadProblem;
      case 'timeout': return !!st.timedOut;
      case 'skipped': return !!st.skipped;
      default: return false;
    }
  }
  const f = fields.find((x) => x.key === rule.field);
  const kind = condKind(f, rule.field);
  const raw = rule.field === APPLICANT_UNIT_FIELD ? rec?.unitId || '' : rec?.data?.[rule.field];
  switch (kind) {
    case 'num': {
      const n = isItemList(f) || Array.isArray(raw) ? sumQty(raw) : Number(raw);
      const v = Number(rule.value);
      if (Number.isNaN(n) || isEmpty(raw)) return rule.op === 'ne'; // 沒填：只有「不等於」算符合
      return { gt: n > v, gte: n >= v, lt: n < v, lte: n <= v, eq: n === v, ne: n !== v }[rule.op] ?? false;
    }
    case 'choice': return rule.op === 'ne' ? String(raw ?? '') !== String(rule.value) : String(raw ?? '') === String(rule.value);
    case 'check': { const on = raw === true || raw === '是' || raw === 'true'; return rule.op === 'off' ? !on : on; }
    case 'file': return rule.op === 'empty' ? isEmpty(raw) : !isEmpty(raw);
    case 'text': {
      const s = String(raw ?? '').trim();
      if (rule.op === 'filled') return !!s;
      if (rule.op === 'empty') return !s;
      if (rule.op === 'eq') return s === String(rule.value ?? '').trim();
      return !!String(rule.value ?? '').trim() && s.includes(String(rule.value).trim());
    }
    default: return false; // 欄位不見了：當作不符合（略過比卡住好；設定畫面會先擋）
  }
}

/** 整個條件：全部符合才算（沒有條件＝符合） */
export const whenMet = (when, rec, fields) => !Array.isArray(when) || !when.length || when.every((r) => ruleMet(r, rec, fields));

/**
 * 給人看的條件：「金額 > 10000」「申請人的單位 是 保健組」
 * @param {(id: string) => string} [unitName]
 */
export function describeRule(rule, fields = [], unitName = (id) => id, tasks = []) {
  if (isTaskRule(rule.field)) {
    const t = tasks.find((x) => x.id === taskIdOf(rule.field));
    const opName = (COND_OPS[t?.type] || Object.values(COND_OPS).flat()).find(([k]) => k === rule.op)?.[1] || rule.op;
    return `「${t?.label || '（步驟已刪除）'}」${opName}`;
  }
  const f = fields.find((x) => x.key === rule.field);
  const label = rule.field === APPLICANT_UNIT_FIELD ? '申請人的單位' : f ? `${f.label}${isItemList(f) ? '（總數量）' : ''}` : '（欄位已刪除）';
  const kind = condKind(f, rule.field);
  const opName = (COND_OPS[kind] || []).find(([k]) => k === rule.op)?.[1] || rule.op;
  if (NO_VALUE_OPS.includes(rule.op)) return `${label} ${opName}`;
  if (kind === 'num') return `${label} ${SYMBOL[rule.op] || opName} ${rule.value}`;
  const value = rule.field === APPLICANT_UNIT_FIELD ? unitName(rule.value) : rule.value;
  return `${label} ${opName}「${value}」`;
}
export const describeWhen = (when, fields, unitName, tasks = []) => (when || []).map((r) => describeRule(r, fields, unitName, tasks)).join('，而且 ');

/** 流程裡所有步驟（給條件說明、檢查用） */
export const allStageTasks = (stages = []) => stages.flatMap((st) => st?.tasks || []);

/** 這個條件有沒有寫「某一步駁回時」 */
export const routesReject = (when, taskId) => (when || []).some((r) => r.field === TASK_PREFIX + taskId && r.op === 'rejected');

/* ======================================================================
 * 🔀「否則」：條件不符合時怎麼走（排外：符合走上面，不符合走這裡）
 *   階段（箭頭上的條件）：stage.otherwise＝接在有條件的階段後面，「上面的條件都不符合」才走（也可以再寫自己的條件＝否則如果…）
 *                         stage.else = 'skip'＝設計的人決定「不符合就直接往下走」
 *   同一階段的分岔：task.otherwise＝同一階段有條件的步驟都不符合才做；stage.branch_else = 'skip'＝都不符合就不做
 *   有條件、又還沒決定不符合時怎麼走 → 畫面上留一條空的箭頭等設定，存檔（上線）時擋下
 *   條件寫「某一步核准了／確認沒問題／完成了」→ 那一步駁回時不直接結束，改走「否則」
 * ====================================================================== */
const PASS_OPS = ['approved', 'ok', 'done'];
/** 「否則」這一組從哪一個階段開始（往前找到第一個不是 otherwise 的） */
export function branchStart(stages = [], si) {
  let k = si;
  while (k > 0 && stages[k]?.otherwise) k--;
  return k;
}
/** 階段分組：有條件的階段＋後面接著的「否則」階段算一組 → [[0], [1, 2], [3]] */
export function stageGroups(stages = []) {
  const out = [];
  stages.forEach((st, si) => { if (st?.otherwise && out.length) out[out.length - 1].push(si); else out.push([si]); });
  return out;
}
/** 第 si 個階段那一組到 si 為止的條件（「不符合…」的說明用） */
export const groupConds = (stages = [], si) => stages.slice(branchStart(stages, si), si + 1).map((s) => s.when || []).filter((w) => w.length);
/** 編輯中的草稿整理：「否則」前面沒有條件了 → 拿掉「否則」（變成一定會走）；回傳這樣改了幾個 */
export function fixElses(stages = []) {
  let n = 0;
  stages.forEach((st, si) => {
    if (st.otherwise && !(si > 0 && (stages[si - 1].when?.length || stages[si - 1].otherwise))) { delete st.otherwise; n++; }
    if (st.else && !st.when?.length) delete st.else;
    (st.tasks || []).forEach((t) => { if (t.otherwise && t.when?.length) delete t.otherwise; }); // 「否則」的步驟加了條件＝變成一般的分岔
    const cond = (st.tasks || []).some((t) => !t.otherwise && t.when?.length);
    (st.tasks || []).forEach((t) => { if (t.otherwise && !cond) { delete t.otherwise; n++; } });
    if (st.branch_else && !cond) delete st.branch_else;
  });
  return n;
}
/** 第 si 個階段（有條件的）不符合時：'branch'＝有「否則」的階段、'skip'＝直接往下走、'open'＝還沒設定、''＝沒有條件 */
export function stageElse(stages = [], si) {
  const st = stages[si];
  if (!st?.when?.length) return '';
  if (stages[si + 1]?.otherwise) return 'branch';
  return st.else === 'skip' ? 'skip' : 'open';
}
/** 同一階段的分岔：'' 沒有分岔、'branch' 有「否則」的步驟、'skip'、'open' */
export function taskElse(stage) {
  const tasks = stage?.tasks || [];
  if (!tasks.some((t) => !t.otherwise && t.when?.length)) return '';
  if (tasks.some((t) => t.otherwise)) return 'branch';
  return stage.branch_else === 'skip' ? 'skip' : 'open';
}
/** 「否則」的階段：前面同一組的條件（給說明、駁回改道用） */
export const otherwiseOf = (stages = [], si) => stages.slice(branchStart(stages, si), si).map((s) => s.when || []);
/** 「否則」這條路是不是駁回時要走的：同一組前面的條件寫了「某一步核准了／完成了」 */
export function elseRoutesReject(stages = [], si, taskId, task = null) {
  const hit = (when) => (when || []).some((r) => r.field === TASK_PREFIX + taskId && PASS_OPS.includes(r.op));
  if (task?.otherwise) return (stages[si]?.tasks || []).some((t) => !t.otherwise && hit(t.when));
  return !!stages[si]?.otherwise && otherwiseOf(stages, si).some(hit);
}
/** 還沒決定「不符合時怎麼走」的地方：[{ si, kind: 'stage'|'task' }] */
export function openElses(stages = []) {
  const out = [];
  stages.forEach((st, si) => {
    if (stageElse(stages, si) === 'open') out.push({ si, kind: 'stage' });
    if (taskElse(st) === 'open') out.push({ si, kind: 'task' });
  });
  return out;
}
/** 「否則」的說明：「不符合『總額 > 10000』」 */
export function describeOtherwise(stages = [], si, fields = [], unitName, task = null) {
  const tasks = allStageTasks(stages);
  const list = task?.otherwise ? (stages[si]?.tasks || []).filter((t) => !t.otherwise && t.when?.length).map((t) => t.when) : otherwiseOf(stages, si);
  const txt = list.map((w) => describeWhen(w, fields, unitName, tasks)).filter(Boolean);
  return txt.length ? `不符合「${txt.join('」也不符合「')}」` : '上面的條件都不符合';
}

/**
 * 檢查並整理條件（流程設定存檔時）
 * @param {object[]} fields 這個流程的欄位（已整理過）
 * @param {{ unitIds?: string[]|null }} opt
 * @returns {{ when: object[], errors: string[] }}
 */
export function cleanWhen(raw, fields = [], { unitIds = null, tasks = [], allTasks = null } = {}) {
  const errors = [];
  const list = (Array.isArray(raw) ? raw : []).slice(0, MAX_RULES);
  const when = [];
  list.forEach((r, i) => {
    const n = `條件 ${i + 1}`;
    const field = String(r?.field ?? '').trim();
    if (isTaskRule(field)) {
      const t = tasks.find((x) => x.id === taskIdOf(field));
      if (!t) { errors.push(`${n}：${(allTasks || []).some((x) => x.id === taskIdOf(field)) ? '只能用前面階段的步驟結果（同一階段、後面的還沒有結果）' : '用到的步驟不在了，請重新選'}`); return; }
      const op = String(r?.op ?? '');
      if (!(COND_OPS[t.type] || []).some(([k]) => k === op)) { errors.push(`${n}：請選「${t.label}」的哪個結果`); return; }
      when.push({ field, op });
      return;
    }
    const f = fields.find((x) => x.key === field);
    const kind = condKind(f, field);
    if (!kind) { errors.push(`${n}：請選一個欄位（日期、時間不能當條件）`); return; }
    const op = String(r?.op ?? '');
    if (!COND_OPS[kind].some(([k]) => k === op)) { errors.push(`${n}：請選比較方式`); return; }
    const out = { field, op };
    if (!NO_VALUE_OPS.includes(op)) {
      const value = String(r?.value ?? '').trim();
      if (!value) { errors.push(`${n}（${describeRule(out, fields)}）：請填要比較的值`); return; }
      if (kind === 'num' && Number.isNaN(Number(value))) { errors.push(`${n}：要比較的值要是數字`); return; }
      if (field === APPLICANT_UNIT_FIELD && unitIds && !unitIds.includes(value)) { errors.push(`${n}：選的單位不在了，請重新選`); return; }
      if (kind === 'choice' && field !== APPLICANT_UNIT_FIELD && f.options?.length && !f.options.includes(value)) { errors.push(`${n}：「${value}」不在「${f.label}」的選項裡`); return; }
      out.value = kind === 'num' ? Number(value) : value.slice(0, 50);
    }
    when.push(out);
  });
  if (Array.isArray(raw) && raw.length > MAX_RULES) errors.push(`條件最多 ${MAX_RULES} 個`);
  return { when, errors };
}

/* ======================================================================
 * ⏰ 逾時：某一步放太久沒人處理（從輪到這一步開始算）
 *   task.timeout = { after: 數字, unit: 'hour'|'day', action, targets?, set_by? }
 *   set_by：期限由誰定（流程設計的人決定）：空的＝流程固定（after／unit）；某一步的代碼＝那一步（前面階段的審核、處理、確認）
 *     的人按核准／完成／確認時定這一步的期限（after／unit 是預設值；也可以選「不設期限」）→ 記在 record.deadlines[這一步]
 *   action：remind＝再提醒一次負責的人；notify＝通知某些人（targets）；
 *           pass＝自動通過（審核＝核准、處理＝完成、確認＝確認沒問題）；reject＝自動駁回（只有審核）
 *   每一段只觸發一次；之後的箭頭可以用「某一步 逾時了」當條件（第一段到了就算）
 *
 * 好幾段（一段一段升級）：task.timeout 是第一段；task.timeout.then = [{ after, unit, action, targets?, deputy? }, …] 是後面幾段
 *   例：3 天再提醒 → 7 天轉給職務代理人 → 14 天通知負責的人的主管
 *   每一段都從「輪到這一步」開始算，要一段比一段晚；自動通過、自動駁回會結束這一步，只能放在最後一段
 *   期限由前面的人定（set_by）：他定的是第一段，後面幾段跟著挪一樣多（3/7/14 天，他定 5 天 → 5/9/16 天）
 *   單據上：st.timedOut＝第一段到了；st.timeoutLevel＝已經處理到第幾段（舊單據沒有：timedOut 就當 1）
 * ====================================================================== */
export const TIMEOUT_TYPES = ['APPROVE', 'EXECUTE', 'CONFIRM'];
export const TIMEOUT_UNITS = { hour: '小時', day: '天' };
export const TIMEOUT_ACTIONS = {
  remind: { label: '再提醒一次負責的人', types: TIMEOUT_TYPES },
  notify: { label: '通知某些人（例如主管）', types: TIMEOUT_TYPES },
  reassign: { label: '轉給別人處理（代理人、主管）', types: TIMEOUT_TYPES },
  pass: { label: '自動通過', types: TIMEOUT_TYPES },
  reject: { label: '自動駁回', types: ['APPROVE'] },
};
/** 一步最多幾段 */
export const TIMEOUT_MAX_LEVELS = 5;
/** 會結束這一步的處理方式（只能放最後一段） */
export const TIMEOUT_ENDS = ['pass', 'reject'];
/** 自動通過時，各種步驟叫什麼 */
export const PASS_TEXT = { APPROVE: '自動核准', EXECUTE: '自動算完成', CONFIRM: '自動算確認沒問題' };
const NOT_DONE = { APPROVE: '沒審核', EXECUTE: '沒處理', CONFIRM: '沒確認' };
const STILL = { APPROVE: '還沒審核', EXECUTE: '還沒處理', CONFIRM: '還沒確認' };

export const timeoutMs = (to) => (Number(to?.after) || 0) * (to?.unit === 'hour' ? 3600e3 : 86400e3);

/** 期限上限（流程設定、經手的人定的都一樣；後面幾段也是） */
export const TIMEOUT_MAX = { hour: 720, day: 90 };

/** 第一段＋後面幾段 */
export const timeoutLevels = (to) => (to ? [to, ...(Array.isArray(to.then) ? to.then : [])] : []);
/** 毫秒 → 整天就寫天，不然寫小時 */
const fromMs = (ms) => (ms % 86400e3 === 0 ? { after: ms / 86400e3, unit: 'day' } : { after: Math.max(1, Math.round(ms / 3600e3)), unit: 'hour' });
/** 下一段建議幾天／幾小時（大約前一段的兩倍：3 → 7 → 14） */
const NEXT_STEPS = { day: [1, 2, 3, 5, 7, 10, 14, 21, 30, 45, 60, 90], hour: [1, 2, 4, 8, 12, 24, 48, 72, 120, 168, 336, 720] };
export function nextLevelAfter(after, unit = 'day') {
  const list = NEXT_STEPS[unit] || NEXT_STEPS.day;
  return list.find((n) => n >= Number(after) * 1.8) || Math.min(Number(after) + 1, TIMEOUT_MAX[unit] || 90);
}

/**
 * 經手的人定的期限
 * @param {{ after?, unit?, off? }} raw off：不設期限
 * @returns {{ value: { after, unit } | { off: true } | null, error: string }}
 */
export function cleanDeadline(raw) {
  if (!raw || typeof raw !== 'object') return { value: null, error: '' };
  if (raw.off === true) return { value: { off: true }, error: '' };
  const unit = TIMEOUT_UNITS[raw.unit] ? raw.unit : 'day';
  const after = Number(raw.after);
  if (!Number.isInteger(after) || after < 1 || after > TIMEOUT_MAX[unit]) return { value: null, error: `期限請填 1–${TIMEOUT_MAX[unit]} ${TIMEOUT_UNITS[unit]}` };
  return { value: { after, unit }, error: '' };
}

/** 哪些步驟的期限由這一步的人定 */
export const deadlineTargets = (snapshot, taskId) => (snapshot?.stages || []).flatMap((st) => st.tasks).filter((t) => t.timeout?.set_by && t.timeout.set_by === taskId);

/**
 * 這張單上這一步實際用的逾時：期限由前面的人定的，用他定的（他選「不設期限」＝沒有逾時）；還沒定（例如那一步被略過）就用流程的預設值
 * @returns {object|null}
 */
export function effectiveTimeout(rec, def) {
  const to = def?.timeout;
  if (!to) return null;
  const d = to.set_by ? rec?.deadlines?.[def.id] : null;
  if (!d) return to;
  if (d.off) return null;
  return { ...to, after: d.after, unit: d.unit };
}

/**
 * 這張單上這一步的每一段：[{ ...那一段, after, unit, ms, level }]（ms＝從輪到這一步開始，多久之後；level 從 0 開始）
 *   期限由前面的人定的：第一段用他定的，後面幾段挪一樣多；他選「不設期限」＝一段都沒有
 */
export function timeoutPlan(rec, def) {
  const first = effectiveTimeout(rec, def);
  if (!first) return [];
  const shift = timeoutMs(first) - timeoutMs(def.timeout);
  return timeoutLevels(def.timeout).map((lv, i) => {
    const ms = i === 0 ? timeoutMs(first) : timeoutMs(lv) + shift;
    return { ...lv, ...fromMs(ms), ms, level: i };
  }).filter((x) => x.ms > 0);
}

/** 已經處理到第幾段（舊單據只有 timedOut） */
export const timeoutDone = (st) => (Number.isInteger(st?.timeoutLevel) ? st.timeoutLevel : st?.timedOut ? 1 : 0);

/**
 * 一段要做什麼：「再提醒一次負責的人」「通知申請人的單位主管」「轉給職務代理人，沒有就給…」
 * @param {string} [targetsText] 實際的人（逾時發生時）
 * @param {(slot: string) => string} [labelOf] 對象的名稱（還沒發生時，例如流程設定、單據詳情）
 */
function timeoutAct(to, type, targetsText = '', labelOf = null) {
  const named = labelOf && to.targets?.length ? to.targets.map(labelOf).join('、') : '';
  const boss = (to.targets || []).includes('assignee_supervisor') ? `負責這一步的人的主管${to.targets.length > 1 ? '等' : ''}` : '';
  const chosen = named || boss || (to.targets?.length ? '指定的人' : '');
  if (to.action === 'pass') return PASS_TEXT[type] || '自動通過';
  if (to.action === 'notify') return `通知${targetsText || chosen || '（還沒選人）'}`;
  if (to.action === 'reassign') return `轉給${targetsText || [to.deputy !== false ? '職務代理人' : '', chosen].filter(Boolean).join('，沒有就給') || '（還沒選人）'}`;
  return TIMEOUT_ACTIONS[to.action]?.label || '';
}

/** 「3 天沒確認 → 自動算確認沒問題」（later：後面的段，寫「7 天還沒確認 → …」） */
export function describeTimeout(to, type, targetsText = '', { labelOf = null, later = false } = {}) {
  if (!to) return '';
  return `${to.after} ${TIMEOUT_UNITS[to.unit] || '天'}${(later ? STILL : NOT_DONE)[type] || (later ? '還沒處理' : '沒處理')} → ${timeoutAct(to, type, targetsText, labelOf)}`;
}

/** 每一段都寫出來：「3 天沒審核 → 再提醒一次負責的人；7 天還沒審核 → 轉給職務代理人；14 天還沒審核 → 通知負責這一步的人的主管」 */
export function describeTimeouts(to, type, { labelOf = null, sep = '；' } = {}) {
  return timeoutLevels(to).map((lv, i) => describeTimeout(lv, type, '', { labelOf, later: i > 0 })).join(sep);
}

/** 很短的版本（流程圖上的標籤）：「3天提醒 → 7天轉人 → 14天通知」 */
const SHORT_ACT = { remind: '提醒', notify: '通知', reassign: '轉人', reject: '自動駁回' };
export const timeoutShort = (to, type) => timeoutLevels(to)
  .map((lv) => `${lv.after}${lv.unit === 'hour' ? '小時' : '天'}${lv.action === 'pass' ? (PASS_TEXT[type] || '自動通過') : SHORT_ACT[lv.action] || ''}`).join(' → ');

/**
 * 檢查並整理逾時設定
 * @param {(slots: any[]) => string[]} cleanTargets 整理通知對象（流程設定那邊給）
 * @returns {{ timeout: object|null, errors: string[] }}
 */
export function cleanTimeout(raw, type, cleanTargets = (x) => x || []) {
  if (!raw || typeof raw !== 'object') return { timeout: null, errors: [] };
  if (!TIMEOUT_TYPES.includes(type)) return { timeout: null, errors: ['只有審核、處理、確認可以設定逾時'] };
  const more = Array.isArray(raw.then) ? raw.then : [];
  const many = more.length > 0;
  const { level: out, errors } = cleanLevel(raw, type, cleanTargets, many ? '逾時第 1 段' : '逾時', raw.set_by ? '預設' : '');
  // 期限由前面某一步的人定（是不是前面階段的步驟，由流程設定那邊檢查）
  const setBy = String(raw.set_by ?? '').trim();
  if (setBy) out.set_by = setBy;
  if (more.length > TIMEOUT_MAX_LEVELS - 1) errors.push(`逾時最多 ${TIMEOUT_MAX_LEVELS} 段`);
  const then = [];
  let prev = timeoutMs(out);
  more.slice(0, TIMEOUT_MAX_LEVELS - 1).forEach((x, i) => {
    const { level, errors: e } = cleanLevel(x || {}, type, cleanTargets, `逾時第 ${i + 2} 段`);
    errors.push(...e);
    if (!e.length && prev && timeoutMs(level) <= prev) errors.push(`逾時第 ${i + 2} 段：要比前一段晚（每一段都從輪到這一步開始算）`);
    prev = timeoutMs(level) || prev;
    then.push(level);
  });
  if (then.length) out.then = then;
  // 自動通過、自動駁回會結束這一步：後面的段就不會發生了
  if ([out, ...then].slice(0, -1).some((x) => TIMEOUT_ENDS.includes(x.action))) errors.push('逾時：「自動通過」「自動駁回」會結束這一步，要放在最後一段');
  return { timeout: out, errors };
}

/** 一段：多久、怎麼處理、通知／轉給誰 */
function cleanLevel(raw, type, cleanTargets, prefix, pre = '') {
  const errors = [];
  const after = Number(raw.after);
  const unit = TIMEOUT_UNITS[raw.unit] ? raw.unit : 'day';
  if (!Number.isInteger(after) || after < 1 || after > TIMEOUT_MAX[unit]) errors.push(`${prefix}：${pre}請填 1–${TIMEOUT_MAX[unit]} ${TIMEOUT_UNITS[unit]}`);
  const action = TIMEOUT_ACTIONS[raw.action]?.types.includes(type) ? raw.action : '';
  if (!action) errors.push(`${prefix}：請選要怎麼處理`);
  const level = { after, unit, action };
  if (action === 'notify') {
    level.targets = cleanTargets(raw.targets);
    if (!level.targets.length) errors.push(`${prefix}：請選要通知誰`);
  }
  if (action === 'reassign') {
    // 先給負責人的職務代理人（deputy，預設要）；沒有代理人就給 targets（例如單位主管）
    level.deputy = raw.deputy !== false;
    level.targets = cleanTargets(raw.targets);
    if (!level.deputy && !level.targets.length) errors.push(`${prefix}：請選要轉給誰`);
  }
  return { level, errors };
}
