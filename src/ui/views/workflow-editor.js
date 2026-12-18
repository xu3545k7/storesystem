/** 流程設定：流程清單 + 流程編輯器（需 workflow.manage） */
import { pageHelp, advancedOptions, fold } from './page-help.js';
import { esc } from '../../shared/html.js';
import { STEP_TYPES, APPROVE_MODES, EXECUTE_MODES, CONFIRM_MODES, modesOf, displayName } from '../../domain/constants.js';
import { EVERYONE, APPLICANT, UNIT_SUPERVISOR, WAREHOUSE_MANAGERS, ASSIGNEE_SUPERVISOR, parseSlot, slotLabel, namesOf, isOrgSlot, resolveSlot, resolveSlots, supervisorSlot, supervisorName, isSupervisorSlot, supLevel, fieldNames, fieldSlot } from '../../domain/assignees.js';
import { chainGaps, chainGapText } from '../../domain/units.js';
import { orgNames } from '../../domain/org.js';
import { orgPickRow } from './org-picker.js';
import { addLink, jumpLink, setLink } from './links.js';
import { deductTaskOf, DEDUCT_TYPES } from '../../domain/workflows.js';
import { warehouseIdsOf } from '../../domain/warehouses.js';
import { accessPicker, slotChips, START_BY_HINT } from './access-picker.js';

/**
 * 目前編輯中的流程：是否有庫存連動（決定能不能選「倉庫管理人員」）、所選倉庫、
 * 以及能用哪些「＋ 新增／前往」連結（caps，依權限）；由 workflowEditorView 設定
 */
let editorCtx = { invEnabled: false, warehouse: null, caps: {}, deductTaskId: null, org: null };
import { retentionLabel, kindOf, ARCHIVE_KINDS, DEFAULT_ARCHIVE_TARGET_ID, placesOf } from '../../domain/archives.js';
import { isNew } from '../../domain/announcements.js';
import { categoryOf } from '../../core/announcements.js';
import { FIELD_TYPES, ITEM_TYPES, FILL_TASK_TYPES, LINE_TYPES } from '../../core/workflow-rules.js';
import { groupPicker, fieldTypeGroups } from './group-picker.js';
import { CALC_OPS, CALC_SOURCE_TYPES, cleanCalc, refKey, evalFormula, calcText } from '../../domain/calc.js';
import { autoMap, sourceOptions } from '../../domain/registers.js';
import { condFields, COND_OPS, NO_VALUE_OPS, APPLICANT_UNIT_FIELD, MAX_RULES, describeWhen, cleanWhen, allStageTasks, cleanTimeout, describeTimeout, describeTimeouts, timeoutLevels, timeoutShort, nextLevelAfter, TIMEOUT_MAX_LEVELS, TIMEOUT_ENDS, TIMEOUT_TYPES, TIMEOUT_UNITS, TIMEOUT_ACTIONS, PASS_TEXT, stageElse, taskElse, stageGroups, groupConds, openElses, branchStart, TIME_PREFIX, QUOTA_FIELD, isTimeRule, timeTypeOf, onlyReject, quotaOverAction, flowChecks, stagesBeforeHuman, rejectExit, groupOnlyReject, isAny, leafRules, DUP_FIELD, SUM_FIELD, WHO_FIELD, NOW_FIELD, TODAY, SELF, REF_OPS, WEEKDAYS, TEXT_FORMATS, SUM_PER, SUM_SAME, DUP_TYPES, opsOfKind, condKind, needCount, needOf, needText, TIMEOUT_TEXT_MAX } from '../../domain/conditions.js';
import { subflowText, subflowMissing, subflowTargets, SUBFLOW_SPECIAL } from '../../domain/subflow.js';
import { BATCH_PER, WEEKDAY_NAMES, nextCutoff, cutoffText, scheduleText, batchText, pickupVar } from '../../domain/batch.js';
import { UI } from '../components.js';
import { optionsEditor } from './options-editor.js';
import { conflictSettings } from './conflict-settings.js';
import { describeConflict, conflictOn, RULE_N, RULE_PERIODS, RULE_TYPES, scopeText } from '../../domain/conflicts.js';
/** ⏱️ 時間規則跟誰比（「同一個人」）：條件的說法用 */
const scopeOf = (d) => scopeText(d?.conflict, d?.fields || []);
import { NOTIFY_TEXT_MAX, NOTIFY_TEXT_KEYS, fillNotifyText, notifyVarGroups, varNames, dateVar, knownVar, hasSummaryVar, hasApplicantVar, trimTail } from '../../domain/notify-vars.js';
import { deletedSection } from './trash.js';

const ICONS = ['📦', '🔧', '🧹', '🚗', '💊', '🍱', '🧾', '📋', '🛏️', '🔑', '🧺', '🖨️'];
const BOX = 'bg-white rounded-2xl border-2 border-slate-200 p-4';
const INPUT = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const SMALL_BTN = 'min-h-[44px] min-w-[44px] px-3 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed';
const CHECK = 'inline-flex items-center gap-2 min-h-[44px] pr-3 cursor-pointer';
const CHECKBOX = 'w-6 h-6 accent-blue-700 shrink-0';

/* ======================================================================
 * 共用：流程摘要文字、流程預覽
 * ====================================================================== */
const who = (slots, names, sep = '、') => (slots || []).map((s) => slotLabel(s, names)).join(sep) || '（未設定）';

/** 一個步驟的說明文字，例如「依序審核：陳美玲 堂長 → 張淑芬 主任」 */
export function taskSummary(t, names = {}) {
  if (t.type === 'NOTIFY') return `通知：${who(t.targets, names)}`;
  if (t.type === 'REJECT') return t.reject_notify ? `駁回，告訴申請人：${t.reject_notify}` : '符合條件就駁回（告訴申請人原因）';
  if (t.type === 'REGISTER') { const r = (editorCtx.registers || []).find((x) => x.id === t.register_id); return r ? `登記到「${r.icon || '📒'} ${r.name}」` : '登記到登記表'; }
  if (t.type === 'BATCH') return `${scheduleText(t.schedule)} 收單，一起往下送${(t.notify || []).length ? `・總表另外給：${who(t.notify, names)}` : ''}`;
  if (t.type === 'SUBFLOW') return subflowText(t, (editorCtx.caps?.flows || []).find((w) => w.id === t.workflow_id)?.name || (t.workflow_id ? String(t.label || '').replace(/^開/, '') : ''));
  const modes = modesOf(t.type);
  const sep = t.mode === 'sequential' ? ' → ' : '、';
  const wait = t.wait_field ? (editorCtx.draft?.fields || []).find((f) => f.key === t.wait_field) : null;
  return `${modes[t.mode]?.label || ''}：${who(t.assignees, names, sep)}${wait ? `・⏳「${wait.label}」過了才請他確認` : ''}`;
}

/** ⏳ 什麼時候請他確認：上一步好了就請／某個日期過了才請（請假「結束日期」過了才請申請人按「已銷假」） */
function confirmWaitPicker(t, p, id) {
  const dates = (editorCtx.draft?.fields || []).filter((f) => f.type === 'date' && !f.fill_at);
  if (!dates.length && !t.wait_field) return '';
  return `
      <label for="${id('wait')}" class="block font-bold mt-3 mb-1">什麼時候請他確認</label>
      <select id="${id('wait')}" onchange="App.wfSet('${p}.wait_field', this.value, true)" class="${INPUT} min-h-[48px]">
        <option value="">上一步好了就請他確認</option>
        ${dates.map((f) => `<option value="${esc(f.key)}" ${t.wait_field === f.key ? 'selected' : ''}>⏳ 等「${esc(f.label || '未命名')}」過了才請他確認</option>`).join('')}
      </select>
      <p class="text-sm text-slate-600 mt-1">例如請假：「結束日期」過了隔天才請申請人按「已銷假」。還沒到之前不會列在待辦；已經好了，打開單據也可以提早按。</p>`;
}

/** 扣庫存掛在這種步驟下面時，什麼時候扣 */
export const DEDUCT_WHEN = { APPROVE: '核准時', EXECUTE: '按完成時', CONFIRM: '確認時' };
/** 庫存連動的方向：領用＝扣庫存；🛒 補貨＝入庫 */
const stockVerb = (inv) => (inv?.direction === 'in' ? '入庫' : '扣庫存');
const stockIcon = (inv) => (inv?.direction === 'in' ? '📥' : '📦');

/** 流程裡可以掛扣庫存的步驟（審核、處理、確認） */
const deductCandidates = (draft) => (draft.stages || []).flatMap((s, si) => s.tasks.map((t, ti) => ({ ...t, si, ti }))).filter((t) => DEDUCT_TYPES.includes(t.type));

/** 扣庫存目前掛的步驟（找不到或是通知 → null） */
const deductHost = (draft) => (draft.inventory?.enabled ? deductCandidates(draft).find((t) => t.id === draft.inventory.deduct_task_id) || null : null);

/** 單位代碼 → 名稱（流程預覽上的條件用；app.js 載入單位後設定，編輯中則用編輯器的組織資料） */
let unitList = [];
export const setPreviewUnits = (list) => { unitList = Array.isArray(list) ? list : []; };
const unitNameOf = (id) => ((editorCtx.org?.units || []).find((u) => u.id === id) || unitList.find((u) => u.id === id))?.name || '（指定的單位）';

/**
 * 流程預覽：填寫 →（🚦 送出時檢查）→ 階段 →（同時進行的步驟框起來）→ 歸檔
 *   申請後面、還沒有人經手的 🚫 駁回＝送出時檢查：收成一個「🚦 送出時檢查：… 就不能送出 → ⛔ 流程結束」，不畫成「→ 條件 → 駁回」的一步
 *   後面的 🚫 駁回也一樣畫成「🔀 如果… 就駁回 → ⛔ 流程結束」，接下去的箭頭寫「↪ 都沒有／沒被駁回」：駁回不會往下一步
 *   審核被駁回＝結束（有「駁回時」的路就寫改走哪裡）
 */
export function flowPreview(wf) {
  const arrow = '<span class="text-slate-500 font-bold" aria-hidden="true">→</span>';
  const stages = wf.stages || [];
  const parts = [UI.stepChip({ type: 'FORM', label: '填寫申請' })];
  const via = [null]; // 進到 parts[k] 的箭頭：哪一個階段的條件；{ pass }＝前面是駁回，寫「沒被駁回」
  const deductId = deductTaskOf(wf);
  const tasksAll = allStageTasks(stages);
  const cond = (when) => describeWhen(when, wf.fields || [], unitNameOf, tasksAll, scopeOf(wf));
  const endBox = (html) => `<span class="inline-flex flex-wrap items-center gap-1 rounded-xl border-2 border-dashed border-red-400 bg-red-50 px-2 py-1 text-sm font-bold text-red-900">${html} <span aria-hidden="true">→</span> ${UI.flowEnd()}</span>`;
  const checks = [];
  let pass = null;
  const flushChecks = () => {
    if (!checks.length) return;
    parts.push(endBox(`🚦 送出時檢查：${esc(checks.join('、'))} 就不能送出`));
    via.push(null);
    pass = '↪ 都沒有';
    checks.length = 0;
  };
  const nextVia = (stage) => {
    const v = pass && !stage?.otherwise ? { pass, stage } : stage;
    pass = null;
    return v;
  };
  // 🚫 只有駁回的階段（有條件）：每個駁回各自的條件
  const rejectConds = (stage) => stage.tasks.map((t) => cond([...(stage.when || []), ...(t.when || [])])).filter(Boolean);
  const rejectStage = (stage) => onlyReject(stage) && !stage.otherwise && !stage.tasks.some((t) => t.otherwise) && rejectConds(stage).length === stage.tasks.length;
  const exitMini = (t, si) => {
    if (t.type === 'REJECT') return UI.flowEnd();
    if (t.type !== 'APPROVE') return '';
    const to = rejectExit(stages, si, t.id);
    return `<span class="whitespace-nowrap text-sm font-semibold ${to ? 'text-amber-800' : 'text-red-800'}">（${esc(t.reject_text || '駁回')}${to ? `改走第 ${to.si + 1} 階段` : '就結束'}）</span>`;
  };
  stages.forEach((stage, si) => {
    if (rejectStage(stage) && stagesBeforeHuman(stages, si)) { checks.push(...rejectConds(stage)); return; }
    flushChecks();
    if (rejectStage(stage)) {
      parts.push(endBox(`🔀 如果${esc(rejectConds(stage).join('，或'))} 就 🚫 駁回`));
      via.push(nextVia(null));
      pass = '↪ 沒被駁回';
      return;
    }
    // 扣庫存的步驟在預覽上標「📦 扣庫存」
    const chips = stage.tasks.map((t) => {
      let label = t.id === deductId ? `${t.label}・${stockIcon(wf.inventory)}${stockVerb(wf.inventory)}` : t.label;
      if (t.when?.length) label = `↳🔀 ${cond(t.when)}：${label}`;
      else if (t.otherwise) label = `↳ 否則：${label}`;
      if (t.type === 'BATCH') label = `${label}・${scheduleText(t.schedule)}`;
      if (t.timeout) label = `${label}・⏰${timeoutLevels(t.timeout).map((x) => `${x.after}${x.unit === 'hour' ? '小時' : '天'}`).join('→')}`;
      const end = exitMini(t, si);
      return end ? `<span class="inline-flex flex-wrap items-center gap-1">${UI.stepChip({ ...t, label })}${t.type === 'REJECT' ? '<span aria-hidden="true" class="text-red-700 font-bold">→</span>' : ''}${end}</span>` : UI.stepChip({ ...t, label });
    }).join('');
    parts.push(stage.tasks.length > 1
      ? `<span class="inline-flex flex-wrap items-center gap-1 rounded-xl border-2 border-dashed border-blue-500 p-1"><span class="text-sm font-bold text-blue-800 px-1">⇉ 同時</span>${chips}</span>`
      : chips);
    via.push(nextVia(stage));
  });
  flushChecks();
  parts.push(UI.stepChip({ type: 'ARCHIVE', label: '歸檔' }));
  via.push(nextVia(null));
  // 箭頭有條件就把條件寫在箭頭上
  const pill = (cls, text) => `<span class="inline-flex items-center gap-1 rounded-full border-2 ${cls} px-2 text-sm font-bold">→ ${text} →</span>`;
  return parts.map((p, k) => {
    if (!k) return p;
    const v = via[k];
    const st = v?.pass ? v.stage : v;
    const c = st && (st.when?.length || st.otherwise)
      ? (st.otherwise ? `↪ 否則${st.when?.length ? `如果 ${esc(cond(st.when))}` : ''}` : `🔀 ${esc(cond(st.when))}`) : '';
    if (v?.pass) return pill('border-slate-400 bg-white text-slate-700', `${esc(v.pass)}${c ? `，${c}` : ''}`) + p;
    return (c ? pill(st.otherwise ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-900', c) : arrow) + p;
  }).join('');
}

/* ======================================================================
 * 流程清單
 * ====================================================================== */
/** 歸檔設定的說明文字 */
function archiveSummary(wf, archives, names) {
  const t = archives.find((x) => x.id === wf.archive?.target_id);
  if (!t) return '⚠ 尚未指定歸檔目標';
  const extra = [
    kindOf(t) === 'electronic' ? ARCHIVE_KINDS.electronic.label : `存放：${placesOf(t).join('、') || '未填'}`,
    retentionLabel(t.retention_years),
    wf.archive.include_rejected ? '駁回的也歸檔' : '',
    wf.archive.notify?.length ? `通知：${who(wf.archive.notify, names)}` : '',
    wf.archive.register_id ? '📒 同時登記到登記表' : '',
  ].filter(Boolean).join('・');
  return `歸檔到「${t.name}」（${t.code}）${t.active ? '' : '〔目標已停用〕'}${extra ? `・${extra}` : ''}`;
}

/** 流程清單上的條件文字（跟流程圖、單據同一種說法） */
const listCond = (wf, when, org) => describeWhen(when, wf.fields || [], (id) => (org?.units || []).find((u) => u.id === id)?.name || unitNameOf(id), allStageTasks(wf.stages), scopeOf(wf));
/** 流程清單：這一階段什麼時候才走（🚦 送出時檢查／🔀 只在…時／↪ 否則） */
function listCondLine(wf, si, org) {
  const st = wf.stages[si];
  if (!st?.when?.length && !st?.otherwise) return '';
  const cond = st.when?.length ? esc(listCond(wf, st.when, org)) : '';
  if (onlyReject(st) && cond) {
    return stagesBeforeHuman(wf.stages, si)
      ? `<p class="flex flex-wrap items-center gap-1 text-sm font-semibold text-red-800">🚦 送出時檢查：${cond} 就不能送出 <span aria-hidden="true">→</span>${UI.flowEnd()}</p>`
      : `<p class="flex flex-wrap items-center gap-1 text-sm font-semibold text-red-800">🔀 如果 ${cond} 就駁回 <span aria-hidden="true">→</span>${UI.flowEnd()}</p>`;
  }
  return st.otherwise
    ? `<p class="text-sm font-semibold text-amber-800">↪ 否則${cond ? `，而且 ${cond}` : ''}才走這裡</p>`
    : `<p class="text-sm font-semibold text-fuchsia-800">🔀 只在 ${cond} 時才走這裡</p>`;
}

/** 這一階段是好幾個 🚫 駁回條件（不是同時進行的步驟） */
const rejectBranches = (st) => (st?.tasks || []).length > 1 && st.tasks.every((t) => t.type === 'REJECT' && t.when?.length);
/** 流程清單：會讓流程停下來的步驟寫到 ⛔ 流程結束（🚫 駁回；審核被駁回沒有別的路） */
function listExit(wf, si, t) {
  if (t.type === 'REJECT') return (wf.stages[si]?.when?.length && onlyReject(wf.stages[si])) ? '' : `<span aria-hidden="true" class="text-red-700 font-bold">→</span>${UI.flowEnd()}`; // 階段的條件那一行已經寫了
  if (t.type !== 'APPROVE') return '';
  const to = rejectExit(wf.stages, si, t.id);
  return `<span class="text-sm font-semibold ${to ? 'text-amber-800' : 'text-red-800'}">${esc(t.reject_text || '駁回')} → ${to ? `改走第 ${to.si + 1} 階段` : ''}</span>${to ? '' : UI.flowEnd()}`;
}

export function workflowListView({ workflows, users, archives = [], warehouses = [], org = null, deleted = [], justSaved = '' }) {
  const names = { ...namesOf(users), ...orgNames(org) };
  return `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-1">
      <h2 class="text-xl font-extrabold">⚙️ 流程設定</h2>
      <button onclick="App.openWorkflowWizard()" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 新增流程</button>
    </div>
    ${pageHelp('wf-list', '每個流程就是一種可以申請的業務：誰申請、誰審、做完通知誰、歸檔到哪。',
    '<p>流程由「階段」組成：同一階段的步驟會<b>同時進行</b>，全部完成才進下一階段。</p><p>審核可以排多位人員<b>依序審核</b>、<b>輪流分派</b>或<b>任一人審核</b>；也可以加條件分岔（例如金額大的給院長）。</p>')}

    ${workflows.map((wf) => `
      <section data-wf-card="${esc(wf.id)}" class="${BOX} mb-3 ${wf.active ? '' : 'bg-slate-50'} ${wf.id === justSaved ? 'ring-4 ring-green-500' : ''}">
        ${wf.id === justSaved ? '<p class="mb-2 inline-block rounded-full bg-green-600 px-3 py-0.5 text-sm font-bold text-white">✨ 剛存好的</p>' : ''}
        <div class="flex flex-wrap items-start gap-3">
          <span class="text-4xl" aria-hidden="true">${esc(wf.icon)}</span>
          <div class="flex-1 min-w-[200px]">
            <h3 class="text-xl font-extrabold flex flex-wrap items-center gap-2">${esc(wf.name)}
              <span class="rounded-md bg-slate-100 px-2 py-0.5 text-sm font-semibold text-slate-700">${esc(categoryOf(wf))}</span>
              ${isNew(wf.createdAt) ? '<span class="rounded-md bg-red-600 px-2 py-0.5 text-sm font-bold text-white">NEW</span>' : ''}
              ${wf.incomplete?.length
                ? `<span class="rounded-full border-2 border-amber-500 bg-amber-100 text-amber-900 px-3 py-0.5 text-sm font-bold">📝 草稿・還有 ${wf.incomplete.length} 個地方沒設定</span>`
                : wf.active
                  ? '<span class="rounded-full border-2 border-green-600 bg-green-100 text-green-900 px-3 py-0.5 text-sm font-bold">啟用中</span>'
                  : '<span class="rounded-full border-2 border-slate-400 bg-slate-200 text-slate-800 px-3 py-0.5 text-sm font-bold">未上線</span>'}
            </h3>
            ${wf.desc ? `<p class="text-slate-700">${esc(wf.desc)}</p>` : ''}
            <p class="text-sm text-slate-600 mt-1">單號前綴 ${esc(wf.prefix)}・第 ${esc(wf.version ?? 1)} 版・可發起：${esc(who(wf.start_by, names))}</p>
            ${(() => {
              if (!wf.inventory?.enabled) return '';
              const whs = warehouseIdsOf(wf.inventory).map((id) => warehouses.find((w) => w.id === id)).filter(Boolean);
              if (!whs.length) return '<div class="mt-1 text-slate-700">📦 從（倉庫已不存在）領</div>';
              const count = whs.reduce((n, w) => n + (w.itemCount || 0), 0);
              return `<div class="mt-1 flex flex-wrap items-center gap-2"><span class="text-slate-700">📦 從${whs.map((w) => `「${esc(w.icon)} ${esc(w.name)}」`).join('')}領，${count} 個品項</span>${whs.filter((w) => w.canView).map((w) => jumpLink(whs.length > 1 ? `前往${w.name}` : '前往倉庫', `App.jumpTo('inventory', { warehouseId: '${esc(w.id)}' })`)).join('')}</div>`;
            })()}
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="App.openWorkflowEditor('${esc(wf.id)}')" class="${SMALL_BTN}">編輯</button>
            <button onclick="App.saveAsTemplate('${esc(wf.id)}')" class="${SMALL_BTN}" title="把這個流程的樣子存起來，新增或修改流程時可以拿來用">📐 存成模板</button>
            <button onclick="App.toggleWorkflowActive('${esc(wf.id)}')"
              class="${SMALL_BTN} ${wf.active ? 'border-amber-600 text-amber-800 hover:bg-amber-50' : 'border-green-700 text-green-800 hover:bg-green-50'}">${wf.active ? '停用' : '啟用'}</button>
            <button onclick="App.deleteThing('workflow', '${esc(wf.id)}')" class="${SMALL_BTN} border-red-600 text-red-700 hover:bg-red-50">🗑 刪除</button>
          </div>
        </div>
        <ol class="mt-3 space-y-2">
          ${wf.stages.map((stage, i) => `
            <li class="rounded-xl border border-slate-200 p-2">
              <p class="font-bold text-slate-700">第 ${i + 1} 階段${stage.tasks.length > 1 ? (rejectBranches(stage) ? `<span class="ml-2 text-red-800">・${stage.tasks.length} 個駁回條件</span>` : `<span class="ml-2 text-blue-800">⇉ ${stage.tasks.length} 個步驟同時進行</span>`) : ''}</p>
              ${listCondLine(wf, i, org)}
              <ul class="mt-1 space-y-1">
                ${stage.tasks.map((t) => `<li class="flex flex-wrap items-center gap-2">${UI.stepChip(t)}<span class="text-slate-700">${t.when?.length ? (t.type === 'REJECT' ? `<b class="text-red-800">🔀 如果 ${esc(listCond(wf, t.when, org))}：</b>` : `<b class="text-fuchsia-800">🔀 只在 ${esc(listCond(wf, t.when, org))} 時：</b>`) : t.otherwise ? '<b class="text-amber-800">↪ 否則：</b>' : ''}${esc(taskSummary(t, names))}</span>${listExit(wf, i, t)}</li>`).join('')}
              </ul>
            </li>`).join('')}
          <li class="flex flex-wrap items-center gap-2 rounded-xl border border-green-300 bg-green-50 p-2">${UI.stepChip({ type: 'ARCHIVE', label: '歷史歸檔' })}<span class="text-slate-800">${esc(archiveSummary(wf, archives, names))}</span></li>
        </ol>
      </section>`).join('')}
    <p class="text-sm text-slate-600">「停用」＝暫時不開放申請，設定都留著；「刪除」＝從清單拿掉，進行中的單據照原本的流程跑完，之後可以在下面恢復。</p>
    ${deletedSection({ kind: 'workflow', title: '申請業務', rows: deleted, note: (r) => `<span class="font-mono text-sm">${esc(r.prefix)}</span>${r.wasActive ? '' : '（刪除前是停用）'}` })}`;
}

/**
 * 依單位分組：每個單位底下是「整個單位」、這個單位的職稱、這個單位的人（照組織圖的單位順序；沒有單位的放最後）
 * 職稱是單位底下的，所以跟人放在同一個單位裡，不另外集中
 */
export function unitGroups(org, activeUsers) {
  const units = (org?.units || []).filter((u) => u.active !== false);
  const known = new Set(units.map((u) => u.id));
  const others = [...new Set(activeUsers.map((u) => u.unitId || '').filter((id) => !known.has(id)))].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1));
  return [
    ...units.map((u) => {
      const people = activeUsers.filter((x) => x.unitId === u.id);
      return {
        label: u.name, people, whole: people.length ? `unit:${u.id}` : '',
        titles: (u.titles || []).map((t) => ({ slot: `pos:${u.id}:${t.title}`, title: t.title, count: people.filter((x) => x.title === t.title).length })),
      };
    }),
    ...others.map((id) => ({ label: id ? org?.unitName(id) || '（已刪除的單位）' : '沒有單位', people: activeUsers.filter((x) => (x.unitId || '') === id), whole: '', titles: [] })),
  ].filter((g) => g.titles.length || g.people.length);
}

/* ======================================================================
 * 對象選擇器：人員 / 職稱 / 申請人本人
 * 以索引操作（不把職稱文字放進 onclick），避免特殊字元問題
 * ====================================================================== */
function slotPicker({ path, slots, users, ordered = false, allowApplicant = false, allowUnitSupervisor = false, allowAssigneeSupervisor = false, addLabel = '＋ 加入' }) {
  const { org } = editorCtx;
  const names = { ...namesOf(users), ...orgNames(org), ...fieldNames(editorCtx.draft?.fields) };
  const active = users.filter((u) => u.active);
  const count = (t) => active.filter((u) => u.title === t).length;
  const chosen = new Set(slots);
  const inactive = (slot) => {
    const { kind, value } = parseSlot(slot);
    if (kind === 'user') return !active.some((u) => u.id === value);
    if (kind === 'title') return count(value) === 0;
    if ((isOrgSlot(slot) || kind === 'pos') && kind !== 'applicant_unit') return resolveSlot(slot, users, null, org).length === 0;
    return false;
  };
  const list = slots.length ? `
    <ol class="space-y-1 mb-2">
      ${slots.map((slot, i) => `
        <li class="flex flex-wrap items-center gap-2 rounded-lg bg-white border border-slate-300 pl-3">
          ${ordered ? `<span class="font-bold text-slate-600">${i + 1}.</span>` : ''}
          <span class="flex-1 min-w-[120px] py-2">${esc(slotLabel(slot, names))}${inactive(slot) ? ' <span class="text-red-700 text-sm font-semibold">（目前沒有符合的人員）</span>' : ''}</span>
          ${ordered ? `
            <button type="button" onclick="App.wfMove('${path}', ${i}, -1)" ${i === 0 ? 'disabled' : ''} aria-label="往前" class="${SMALL_BTN}">↑</button>
            <button type="button" onclick="App.wfMove('${path}', ${i}, 1)" ${i === slots.length - 1 ? 'disabled' : ''} aria-label="往後" class="${SMALL_BTN}">↓</button>` : ''}
          <button type="button" onclick="App.wfRemove('${path}', ${i})" aria-label="移除 ${esc(slotLabel(slot, names))}" class="${SMALL_BTN} border-red-600 text-red-700 hover:bg-red-50">✕</button>
        </li>`).join('')}
    </ol>` : '<p class="text-slate-600 mb-2">（尚未設定）</p>';

  const allowWarehouse = allowUnitSupervisor && editorCtx.invEnabled;
  // 📂 選項依分類收起來：常用（依申請人自動決定的）直接列，往上的主管、各單位點開才列
  const item = (value, label, extra = {}) => ({ value, label, disabled: chosen.has(value), ...extra });
  const top = [
    allowAssigneeSupervisor && item(ASSIGNEE_SUPERVISOR, '👔 負責這一步的人的主管', { sub: '依當時負責的人的單位找；他自己是主管就往上找' }),
    allowUnitSupervisor && item(UNIT_SUPERVISOR, '👔 申請人的單位主管', { sub: '依申請人所屬單位自動決定' }),
    allowApplicant && item(APPLICANT, '🙋 申請人本人'),
    // 👤 表單裡填的人（例：代理人確認、指定的審核人）：送出時對到系統裡的人
    ...(allowUnitSupervisor ? (editorCtx.draft?.fields || []).filter((f) => f.type === 'person').map((f) => item(fieldSlot(f.key), `👤「${f.label}」填的人`, { sub: '申請人在表單上選的那個人' })) : []),
    allowWarehouse && item(WAREHOUSE_MANAGERS, '📦 倉庫管理人員', { sub: editorCtx.whs.length > 1 ? '申請的品項在哪個倉庫，就是那個倉庫的管理人' : `${editorCtx.warehouse?.name || '庫存連動所選倉庫'}的管理人（依「🔐 資料權限」）` }),
  ].filter(Boolean);
  const groups = [
    allowUnitSupervisor && { icon: '⬆', label: '往上的主管', hint: '沿著「上級單位」往上找', items: [2, 3, 4, 5].map((n) => item(supervisorSlot(n), supervisorName(n))) },
    ...unitGroups(org, active).map((g) => ({
      icon: '👥', label: g.label,
      items: [
        g.whole && item(g.whole, `整個${g.label}`, { sub: `${g.people.length} 人，之後新來的也算` }),
        ...g.titles.map((t) => item(t.slot, `👔 職稱：${t.title}`, { sub: `${t.count} 人，之後換人也適用` })),
        ...g.people.map((u) => item(`user:${u.id}`, displayName(u))),
      ].filter(Boolean),
    })),
  ].filter(Boolean);
  const orgRow = orgPickRow(`op-${path.replace(/\./g, '-')}`, org, { allowApplicantUnit: allowUnitSupervisor, onAdd: `App.wfAddOrgSlot('${path}')`, bare: true });
  if (orgRow) groups.push({ icon: '🪜', label: '依單位與層級', hint: '例如「一堂 主管以上」', html: orgRow });
  return `
    ${list}
    ${groupPicker({ id: `slot-${path}`, label: addLabel, top, groups, pick: (v) => `App.wfAddSlot('${path}', ${JSON.stringify(v)})` })}`;
}

/* ======================================================================
 * 欄位編輯
 * ====================================================================== */
function fieldEditor(f, i, draft) {
  const p = `fields.${i}`;
  const id = (s) => `ff-${i}-${s}`;
  let specific = '';
  let adv = ''; // 收在「⚙️ 進階選項」的：提示文字、字數上限、範圍…
  const ph = `
      <div>
        <label for="${id('ph')}" class="block font-bold mb-1">提示文字（選填）</label>
        <input id="${id('ph')}" value="${esc(f.placeholder || '')}" maxlength="50" class="${INPUT}" oninput="App.wfSet('${p}.placeholder', this.value)">
      </div>`;
  const lineMax = f.type === 'itemlist' ? `
      <p class="sm:col-span-2 text-sm text-slate-600">申請人勾要的東西、各填數量，一張單最多 30 樣。</p>` : '';
  if (f.type === 'itemlist') {
    adv = `
      <div>
        <label for="${id('lmax')}" class="block font-bold mb-1">每一樣最多領幾個</label>
        <input id="${id('lmax')}" type="number" inputmode="numeric" min="1" value="${esc(f.max ?? 99)}" class="${INPUT}" oninput="App.wfSet('${p}.max', this.value)">
      </div>`;
  }
  if (ITEM_TYPES.includes(f.type) && draft.inventory?.enabled && draft.inventory.item_field === f.key) {
    const whs = editorCtx.whs;
    specific = `
      <div class="sm:col-span-2 rounded-xl border-2 border-green-500 bg-green-50 p-3">
        <p class="font-bold text-green-900">📦 選項自動帶入${whs.length ? whs.map((w) => `「${esc(w.icon)} ${esc(w.name)}」`).join('') : '所選倉庫'}的品項${whs.length ? `（目前 ${whs.reduce((n, w) => n + (w.itemCount || 0), 0)} 個${whs.length > 1 ? '，申請時依倉庫分組' : ''}）` : ''}</p>
        <p class="text-sm text-green-900">倉庫新增或停用品項時，申請表單會馬上跟著變，不用回來改。</p>
      </div>${lineMax}`;
  } else if (ITEM_TYPES.includes(f.type)) {
    specific = `${optionsEditor({ ns: 'wf', i, options: f.options, label: f.type === 'itemlist' ? '可以選的品項' : '選項（申請人從這裡選）', ph: f.type === 'itemlist' ? '打一個品項，按 Enter 加入（例：原子筆）' : '打一個選項，按 Enter 加入（例：特休）' })}${lineMax}`;
  } else if (f.type === 'stepper') {
    const num = (key, label, val) => `
      <div>
        <label for="${id(key)}" class="block font-bold mb-1">${label}</label>
        <input id="${id(key)}" type="number" inputmode="numeric" value="${esc(val ?? '')}" class="${INPUT}" oninput="App.wfSet('${p}.${key}', this.value)">
      </div>`;
    adv = `<div class="sm:col-span-2 grid grid-cols-3 gap-3">${num('min', '最小值', f.min)}${num('max', '最大值', f.max)}${num('default', '預設值', f.default)}</div>`;
  } else if (LINE_TYPES.includes(f.type)) {
    adv = ph;
    specific = `
      <p class="sm:col-span-2 text-sm text-slate-600">${{ person: '👤 先帶入填的人自己的名字，可以改；名稱像「職務代理人」「交接」「陪同」的不帶，打字或點一下從同事裡選。', unit: '🏢 先帶入填的人的單位，也可以從清單選別的單位。', phone: '📞 可以加分機，例如 02-1234-5678 轉 12。', text: '一行，最多 100 字。' }[f.type]}</p>`;
  } else if (f.type === 'calc') {
    specific = calcEditor(f, i, draft.fields || []);
  } else if (f.type === 'file') {
    adv = `
      <div>
        <label for="${id('fmax')}" class="block font-bold mb-1">最多幾個檔案</label>
        <input id="${id('fmax')}" type="number" inputmode="numeric" min="1" max="5" value="${esc(f.maxFiles ?? 5)}" class="${INPUT}" oninput="App.wfSet('${p}.maxFiles', this.value)">
      </div>`;
    specific = `
      <p class="sm:col-span-2 text-sm text-slate-600">📎 照片、PDF、Word、Excel 都可以，每個 10 MB 以內；手機可以直接拍照。看得到這張單的人才打得開。</p>`;
  } else if (['date', 'time', 'check'].includes(f.type)) {
    specific = `<p class="sm:col-span-2 text-sm text-slate-600">${{ date: '📅 先帶入今天，可以改。', time: '🕒 用時間選擇器填，例如 14:30。', check: '☑️ 打勾＝是。設成必填＝一定要勾（例如「已確認數量無誤」）。' }[f.type]}</p>`;
  } else {
    adv = `${ph}
      <div>
        <label for="${id('max')}" class="block font-bold mb-1">字數上限</label>
        <input id="${id('max')}" type="number" inputmode="numeric" value="${esc(f.maxLength ?? 500)}" class="${INPUT}" oninput="App.wfSet('${p}.maxLength', this.value)">
      </div>`;
  }
  const fillAt = fillAtPicker(f, i, draft);
  const inSummary = (draft.summary_fields || []).includes(f.key);
  const advSet = [
    f.placeholder && adv.includes(id('ph')) && '提示文字',
    adv.includes(id('max')) && f.maxLength && Number(f.maxLength) !== 500 && `最多 ${f.maxLength} 字`,
    f.type === 'stepper' && (f.min ?? '') !== '' && (f.max ?? '') !== '' && `範圍 ${f.min}～${f.max}`,
    f.type === 'stepper' && (f.default ?? '') !== '' && `預設 ${f.default}`,
    f.type === 'file' && f.maxFiles && Number(f.maxFiles) !== 5 && `最多 ${f.maxFiles} 個檔案`,
    f.type === 'itemlist' && f.max && Number(f.max) !== 99 && `每樣最多 ${f.max}`,
    fillAt && f.fill_at && '🕒 途中才填',
    inSummary && '顯示在卡片摘要',
  ].filter(Boolean);
  const lost = f.fill_at && !fillTasks(draft).some((t) => t.id === f.fill_at);
  return `
    <li class="rounded-xl border-2 border-slate-300 p-3">
      <div class="flex flex-wrap items-center gap-2 mb-2">
        <span class="font-bold">欄位 ${i + 1}</span>
        <span class="flex-1"></span>
        <button type="button" onclick="App.wfMove('fields', ${i}, -1)" ${i === 0 ? 'disabled' : ''} aria-label="欄位 ${i + 1} 上移" class="${SMALL_BTN}">↑</button>
        <button type="button" onclick="App.wfMove('fields', ${i}, 1)" ${i === draft.fields.length - 1 ? 'disabled' : ''} aria-label="欄位 ${i + 1} 下移" class="${SMALL_BTN}">↓</button>
        <button type="button" onclick="App.wfRemove('fields', ${i})" ${draft.fields.length <= 1 ? 'disabled' : ''} aria-label="刪除欄位 ${i + 1}" class="${SMALL_BTN} border-red-600 text-red-700 hover:bg-red-50">刪除</button>
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label for="${id('label')}" class="block font-bold mb-1">欄位名稱</label>
          <input id="${id('label')}" value="${esc(f.label)}" maxlength="20" class="${INPUT}" oninput="App.wfSet('${p}.label', this.value)">
        </div>
        <div>
          <p class="block font-bold mb-1">類型</p>
          ${groupPicker({ id: `ft-${i}`, full: true, groups: fieldTypeGroups(Object.entries(FIELD_TYPES)), input: { id: id('type'), value: f.type, onchange: `App.wfFieldType(${i}, this.value)` } })}
        </div>
        ${specific}
      </div>
      <div class="flex flex-wrap gap-x-4 mt-2">
        ${f.type === 'calc' ? '<span class="text-sm text-slate-600 self-center">🧮 系統自動算，不用填</span>' : `<label class="${CHECK}"><input type="checkbox" class="${CHECKBOX}" ${f.required ? 'checked' : ''} onchange="App.wfSet('${p}.required', this.checked)">必填</label>`}
        ${draft.quota?.enabled && draft.quota.reason_field === f.key ? `<span class="text-sm font-semibold text-amber-800">${f.required ? '（已設為一律必填）' : '平常選填；超過單位上限時自動變必填，當作需求說明'}</span>` : ''}
      </div>
      ${advancedOptions(`field-${f.key || i}`, advSet, `
        <div class="grid gap-3 sm:grid-cols-2">
          ${adv}
          ${fillAt}
          <label class="${CHECK} sm:col-span-2"><input type="checkbox" class="${CHECKBOX}" ${inSummary ? 'checked' : ''} onchange="App.wfToggle('summary_fields', '${esc(f.key)}', this.checked)">顯示在卡片摘要</label>
        </div>`, { cls: 'mt-2', open: !!lost, hint: [adv.includes(id('ph')) && '提示文字', adv.includes(id('max')) && '字數上限', fillAt && '什麼時候填（途中才填）', '卡片摘要'].filter(Boolean).join('、') })}
    </li>`;
}

/**
 * 🧮 計算欄位的公式：點欄位、點運算符號組起來（每一格點 ✕ 拿掉）
 *   只能用排在前面的數字／品項清單（總數量）／計算欄位
 */
/**
 * 🧮 公式編輯（流程的申請表、📒 登記表共用）
 * @param {object[]} fields 全部欄位（只能用排在這個欄位前面的數字／計算欄位）
 * @param {{ ns?: 'wf'|'reg', note?: string }} [opt] ns：按鈕呼叫 App.wfCalc… 或 App.regCalc…
 */
export function calcEditor(f, i, fields = [], { ns = 'wf', note = '' } = {}) {
  const before = fields.slice(0, i).filter((x) => CALC_SOURCE_TYPES.includes(x.type));
  const formula = f.formula || [];
  const labelOf = (k) => fields.find((x) => x.key === k)?.label || '（已刪除）';
  const { error } = cleanCalc(f, fields.slice(0, i));
  const chip = 'min-h-[40px] px-3 rounded-lg border-2 font-bold';
  const fn = (name) => `App.${ns}Calc${name}`;
  const pre = ns === 'wf' ? 'ff' : 'rc';
  const tokens = formula.map((t, ti) => {
    const k = refKey(t);
    const text = k ? labelOf(k) : CALC_OPS[t] || t;
    return `<button type="button" onclick="${fn('Del')}(${i}, ${ti})" title="點一下拿掉" class="${chip} ${k ? 'border-blue-500 bg-blue-50 text-blue-900' : 'border-slate-300 bg-white'}">${esc(text)} <span class="text-sm text-slate-500" aria-hidden="true">✕</span><span class="sr-only">（拿掉）</span></button>`;
  }).join('');
  // 範例：每個欄位帶 3、2500… 算給他看
  const sample = [3, 2500, 10, 4];
  const r = !error ? evalFormula(formula, (k) => sample[before.findIndex((x) => x.key === k) % sample.length] ?? 1) : null;
  const example = r?.ok && !r.missing ? `例：${before.filter((x) => formula.includes(`{${x.key}}`)).map((x) => `${x.label} ${sample[before.indexOf(x) % sample.length]}`).join('、')} → ${calcText(f, Math.round(r.value * 10 ** (f.decimals ?? 0)) / 10 ** (f.decimals ?? 0))}` : '';
  const setDec = ns === 'wf' ? `App.wfSet('fields.${i}.decimals', Number(this.value), true)` : `App.regDef(${i}, 'decimals', Number(this.value), true)`;
  const setSuf = ns === 'wf' ? `App.wfSet('fields.${i}.suffix', this.value)` : `App.regDef(${i}, 'suffix', this.value)`;
  return `
    <div class="sm:col-span-2 rounded-xl border-2 border-indigo-300 bg-indigo-50/60 p-3 space-y-2">
      <p class="font-bold">🧮 公式</p>
      <div class="flex flex-wrap items-center gap-1.5 min-h-[48px] rounded-lg border-2 border-dashed border-indigo-400 bg-white p-2" aria-label="目前的公式">
        <span class="font-bold text-indigo-900">${esc(f.label || '這一格')} ＝</span>${tokens || '<span class="text-slate-500">點下面的欄位和符號組公式</span>'}
      </div>
      ${error && formula.length ? `<p class="text-sm font-semibold text-red-700">⚠ ${esc(error)}</p>` : example ? `<p class="text-sm font-semibold text-green-800">✓ ${esc(example)}</p>` : ''}
      ${before.length ? `
        <div class="flex flex-wrap gap-1.5">${before.map((x) => `<button type="button" onclick="${fn('Add')}(${i}, '{${esc(x.key)}}')" class="${chip} border-blue-500 bg-white text-blue-900 hover:bg-blue-50">＋ ${esc(x.label || '（未命名）')}${x.type === 'itemlist' ? '（總數量）' : ''}</button>`).join('')}</div>`
        : `<div class="rounded-lg border-2 border-amber-400 bg-amber-50 p-2 text-sm"><p class="font-semibold text-amber-900">這個欄位前面還沒有數字欄位可以算。</p>
            <button type="button" onclick="${fn('Starter')}(${i})" class="mt-1 ${chip} border-blue-600 bg-white text-blue-800">＋ 在前面加「數量」「單價」，算「數量 × 單價」</button></div>`}
      <div class="flex flex-wrap gap-1.5">
        ${Object.entries(CALC_OPS).map(([op, t]) => `<button type="button" onclick="${fn('Add')}(${i}, '${op}')" aria-label="${{ '+': '加', '-': '減', '*': '乘', '/': '除', '(': '左括號', ')': '右括號' }[op]}" class="${chip} min-w-[44px] border-slate-400 bg-white text-lg">${t}</button>`).join('')}
        <span class="inline-flex items-center gap-1"><input id="${pre}-${i}-cnum" type="number" inputmode="decimal" placeholder="數字" aria-label="要加進公式的數字" class="w-24 min-h-[40px] rounded-lg border-2 border-slate-400 px-2 bg-white" onkeydown="if(event.key==='Enter'){event.preventDefault();${fn('Num')}(${i})}"><button type="button" onclick="${fn('Num')}(${i})" class="${chip} border-slate-400 bg-white">＋ 數字</button></span>
        ${formula.length ? `<button type="button" onclick="${fn('Del')}(${i}, ${formula.length - 1})" class="${chip} border-slate-400 bg-white">⌫ 退一格</button>` : ''}
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label for="${pre}-${i}-dec" class="block font-bold mb-1">小數點後幾位</label>
          <select id="${pre}-${i}-dec" class="${INPUT}" onchange="${setDec}">${[0, 1, 2, 3, 4].map((n) => `<option value="${n}" ${(f.decimals ?? 0) === n ? 'selected' : ''}>${n === 0 ? '整數（四捨五入）' : `${n} 位`}</option>`).join('')}</select></div>
        <div><label for="${pre}-${i}-suf" class="block font-bold mb-1">單位（選填）</label>
          <input id="${pre}-${i}-suf" value="${esc(f.suffix || '')}" maxlength="6" placeholder="例：元" class="${INPUT}" oninput="${setSuf}"></div>
      </div>
      <p class="text-sm text-slate-600">${esc(note || '申請人填的時候會即時算給他看，送出時系統再算一次存起來。可以拿來當箭頭上的 🔀 條件，例如「總額 > 10000 才給院長審」。')}</p>
    </div>`;
}

/** 流程裡可以填欄位的步驟（審核、處理、確認），依階段順序 */
const fillTasks = (draft) => (draft.stages || []).flatMap((st, si) => st.tasks.map((t) => ({ ...t, si }))).filter((t) => FILL_TASK_TYPES.includes(t.type));

/** 「什麼時候填」：申請時（申請人）或流程中某一步（經手的人按下去時填） */
function fillAtPicker(f, i, draft) {
  const tasks = fillTasks(draft);
  const locked = [draft.inventory, draft.quota].some((c) => c?.enabled && [c.item_field, c.qty_field].includes(f.key));
  if (locked || f.type === 'calc') return '';
  const cur = f.fill_at || '';
  const lost = cur && !tasks.some((t) => t.id === cur);
  return `
    <div class="sm:col-span-2">
      <label for="ff-${i}-fill" class="block font-bold mb-1">什麼時候填</label>
      <select id="ff-${i}-fill" class="${INPUT}" onchange="App.wfSet('fields.${i}.fill_at', this.value, true)">
        <option value="" ${cur ? '' : 'selected'}>📝 申請時（申請人填）</option>
        ${tasks.map((t) => `<option value="${esc(t.id)}" ${cur === t.id ? 'selected' : ''}>🕒 途中：第 ${t.si + 1} 階段「${esc(t.label || STEP_TYPES[t.type].name)}」${STEP_TYPES[t.type].icon} 的人按下去時填</option>`).join('')}
        ${lost ? `<option value="${esc(cur)}" selected>⚠ 原本的步驟不在了，請重新選</option>` : ''}
      </select>
      ${cur && !lost ? '<p class="text-sm text-slate-600 mt-1">申請人不會看到這一格；輪到那一步的人按「核准／完成／確認」時跳出來填。</p>' : ''}
    </div>`;
}

/** 收起來的小段落（⚙️ 進階選項、＋ 加欄位、按鈕文字…）：沒用到的不擺出來，要用時點開（共用 page-help.js 的 fold） */
const foldBox = (key, summary, inner, cls = '') => fold(key, `<span>${summary}</span>`, `<div class="pb-2">${inner}</div>`, { cls });

/**
 * ⚙️ 進階裡的一段：一行「標題：目前設了什麼」，點開才看到設定（打開／收起記住，重畫不會跳回去）
 *   force＝有沒填完的，自動打開
 */
const advSection = (key, { icon, title, state, set = false, force = false }, inner) => `
  <div class="border-t-2 border-slate-200 first:border-t-0" data-adv-sec="${esc(key)}">${fold(key,
    `<span class="min-w-0 flex-1 py-1"><span class="font-bold whitespace-nowrap">${icon} ${title}</span><span class="${set ? 'font-semibold text-slate-900' : 'text-sm text-slate-600'}">：${state}</span></span>`,
    `<div class="pb-3">${inner}</div>`, { open: force })}</div>`;
/** 各段打開／收起記的 key（App 也用：設定逾時時打開那一段） */
export const advSecKey = (t, si, ti, k) => `${t.id || `${si}:${ti}`}:${k}`;

/** ✏️ 這一步要填的欄位：可以直接加（途中才填） */
function stepFieldsBox(t, draft, si, ti) {
  if (!FILL_TASK_TYPES.includes(t.type) || !t.id) return '';
  const mine = (draft.fields || []).map((f, i) => ({ f, i })).filter(({ f }) => f.fill_at === t.id && f.type !== 'file'); // 附件在 🗄️ 歸檔設定
  const add = [['text', '🔤 一行文字'], ['textarea', '📝 多行文字'], ['date', '📅 日期'], ['time', '🕒 時間'], ['person', '👤 姓名'], ['stepper', '🔢 數字'], ['check', '☑️ 是／否'], ['select', '🔽 下拉選單']];
  const list = mine.length ? `<ul class="mb-2 flex flex-wrap gap-1.5">${mine.map(({ f, i }) => `<li><button type="button" onclick="App.wfOpenBlock('field', ${i})" class="min-h-[40px] px-3 rounded-xl border-2 border-slate-300 bg-white font-semibold hover:bg-slate-50">${esc(f.label || '（未命名）')}${f.required ? ' <span class="text-red-700">*</span>' : ''}<span class="text-sm font-normal text-slate-600">・${esc(FIELD_TYPES[f.type] || '')}</span></button></li>`).join('')}</ul>` : '';
  return advSection(advSecKey(t, si, ti, 'fields'), {
    icon: '✏️', title: '這一步要填的欄位',
    state: mine.length ? esc(mine.map(({ f }) => f.label || '（未命名）').join('、')) : '沒有（例如處理結果、完成日期）',
    set: mine.length > 0,
  }, `
    ${list}
    <p class="text-sm text-slate-600">輪到的人按下去時跳出來填，例如「處理結果」「完成日期」「經手人」。${mine.length ? '點上面的欄位可以修改。' : ''}</p>
    <div class="mt-1 flex flex-wrap gap-1">${add.map(([type, label]) => `<button type="button" onclick="App.wfAddStepField('${esc(t.id)}', '${type}')" class="min-h-[40px] px-2 rounded-lg border border-dashed border-blue-500 bg-white text-sm font-semibold text-blue-800 hover:bg-blue-50">＋ ${label}</button>`).join('')}</div>`);
}

/* ======================================================================
 * 步驟編輯
 * ====================================================================== */
function modeRadios(name, path, current, modes) {
  return `
    <div class="grid gap-2 sm:grid-cols-${Object.keys(modes).length}">
      ${Object.entries(modes).map(([k, m]) => `
        <label class="flex items-start gap-2 rounded-xl border-2 ${current === k ? 'border-blue-600 bg-blue-50' : 'border-slate-300 bg-white'} p-2 cursor-pointer min-h-[44px]">
          <input type="radio" name="${name}" value="${k}" ${current === k ? 'checked' : ''} class="${CHECKBOX} mt-0.5" onchange="App.wfSet('${path}', this.value, true)">
          <span><span class="font-bold">${esc(m.label)}</span><span class="block text-sm text-slate-600">${esc(m.desc)}</span></span>
        </label>`).join('')}
    </div>`;
}

/**
 * 🔘 按鈕與通知文字：每一步自己的說法（請假「准假／不准」、領用「已領到」…）；沒填＝預設
 *   NOTIFY 只有通知內容（放在步驟本身，不收進進階）
 *   通知文字可以放變數（{下週三}、{申請人}、欄位名稱…）：旁邊「＋ 插入變數」，下面即時預覽
 */
const NOTIFY_VERB = { APPROVE: '請審核', CONFIRM: '請確認' };
const NOTIFY_DEFAULT = (t, key) => ({
  notify_text: t.type === 'NOTIFY' ? (t.label || '步驟名稱') : `${NOTIFY_VERB[t.type] || '請處理'}「${t.label || '步驟名稱'}」`,
  reject_notify: '申請已被駁回',
  return_notify: '被退回補正',
}[key]);
/** 步驟在第幾階段（path：stages.2.tasks.0） */
const stageOfPath = (p) => Number(/^stages\.(\d+)\./.exec(p)?.[1] ?? -1);

/**
 * 💬 通知文字的預覽：變數換成範例（日期以今天送出算），給經手的人加「（申請人・單位）」、最後接申請摘要
 *   App.wfNotifyInput 打字時也呼叫這個，只換掉這一行
 */
export function notifyPreviewHtml(t, key, value, inputId) {
  const draft = editorCtx.draft || {};
  const raw = String(value || '').trim();
  const rec = { snapshot: draft, data: {}, applicantName: '王小明', unitName: '一堂', id: `${draft.prefix || 'XX'}-…` };
  let head = raw ? fillNotifyText(raw, rec, { sample: true }) : NOTIFY_DEFAULT(t, key);
  const slots = (t.type === 'NOTIFY' ? t.targets : t.assignees) || [];
  const onlyApplicant = slots.length > 0 && slots.every((x) => x === APPLICANT);
  let tail = '';
  if (key === 'notify_text') {
    tail = `${onlyApplicant || hasApplicantVar(raw) ? '' : '（申請人・單位）'}${hasSummaryVar(raw, draft) ? '' : '：申請摘要（品項全部列出）'}`;
  } else if (key === 'reject_notify') tail = '：駁回的原因';
  else tail = `（${t.label || '步驟名稱'}・經手人）：要補正什麼${raw ? '' : '。請修改後重新送出'}`;
  if (tail && key !== 'return_notify') head = trimTail(head); // 跟引擎一樣：後面還要接東西時，結尾的「：」拿掉
  const bad = [...new Set(varNames(raw))].filter((v) => !knownVar(v, draft.fields));
  const si = stageOfPath(t._path || '');
  const late = si < 0 ? [] : (draft.fields || []).filter((f) => f.fill_at && varNames(raw).includes(String(f.label || '').trim()))
    .filter((f) => (draft.stages || []).findIndex((st) => st.tasks.some((x) => x.id === f.fill_at)) >= si);
  return `<div id="${inputId}-pv" class="mt-1 text-sm" aria-live="polite">
    <p class="text-slate-600">👀 ${key === 'notify_text' ? '對方' : '申請人'}會收到<span class="whitespace-nowrap">（以今天送出為例）</span>：【${esc(draft.name || '流程名稱')}】單號｜<b class="text-slate-900">${esc(head)}</b>${esc(tail)}</p>
    ${bad.length ? `<p class="font-semibold text-red-700">⚠ ${bad.map((v) => `{${esc(v)}}`).join('、')} 系統不認得：要用欄位名稱，或從「＋ 插入變數」挑</p>` : ''}
    ${late.length ? `<p class="font-semibold text-red-700">⚠「${esc(late.map((f) => f.label).join('、'))}」要到後面才填，這時候還沒有：請把這一步移到填的那一步後面</p>` : ''}
  </div>`;
}

/** 通知文字下面：＋ 插入變數（分類收起來）＋ 預覽 */
function notifyVarsBox(t, p, key, inputId) {
  const draft = editorCtx.draft || {};
  const si = stageOfPath(p);
  const stageOf = (taskId) => (draft.stages || []).findIndex((st) => st.tasks.some((x) => x.id === taskId));
  const fillLabel = (taskId) => (draft.stages || []).flatMap((st) => st.tasks).find((x) => x.id === taskId)?.label || '後面的步驟';
  const groups = notifyVarGroups(draft.fields, {
    ready: (f) => stageOf(f.fill_at) >= 0 && stageOf(f.fill_at) < si,
    lateNote: (f) => `（「${fillLabel(f.fill_at)}」才填，這時候還沒有）`,
  });
  const picker = groupPicker({ id: `nv-${inputId}`, label: '＋ 插入變數（日期、申請人、欄位…）', groups, small: true, searchMin: 12, searchPh: '🔍 打字找（例：週三、申請人、時間）',
    pick: (v) => `App.wfInsertVar('${inputId}', '${p}.${key}', ${JSON.stringify(v)})` });
  return `${notifyPreviewHtml({ ...t, _path: p }, key, t[key], inputId)}<div class="mt-1">${picker}</div>`;
}

/**
 * 📝 通知完要對方回填（例如通知倉庫備貨 → 倉庫填「可提供時間」→ 再通知申請人這個時間）
 *   一鍵改成「處理」步驟＋這一步要填的欄位；同一階段通知申請人的步驟移到後面、帶上這個時間（App.wfNotifyToReply）
 */
function replyBox(t, si, ti) {
  if (!t.id) return '';
  const stage = editorCtx.draft?.stages?.[si];
  const toApplicant = (stage?.tasks || []).filter((x) => x !== t && x.type === 'NOTIFY' && (x.targets || []).includes(APPLICANT));
  return `
    <div class="mt-3 rounded-xl border-2 border-dashed border-slate-300 bg-white/70 px-3">
      ${foldBox(`${t.id}:reply`, '📝 <b>通知完要對方回填？</b><span class="text-sm text-slate-600">（例如倉庫填可提供的時間）</span>', `
        <p class="text-sm text-slate-600">改成「處理」步驟：被通知的人按「已回覆」時填一格「可提供時間」（欄位名稱、種類之後都可以改，例如改成 📅 日期）。後面的通知可以用 <b>{可提供時間}</b> 帶出這個時間。</p>
        ${toApplicant.length ? `<p class="mt-1 text-sm font-semibold text-slate-700">同一階段的「${esc(toApplicant.map((x) => x.label).join('、'))}」會移到後面，等填好再通知申請人，並帶上這個時間。</p>` : ''}
        <button type="button" onclick="App.wfNotifyToReply(${si}, ${ti})" class="mt-2 min-h-[44px] px-4 rounded-xl border-2 border-blue-600 bg-white font-semibold text-blue-800 hover:bg-blue-50">📝 改成要回填的步驟</button>`)}
    </div>`;
}

/** 按鈕、通知文字的輸入格；通知文字旁邊有「＋ 插入變數」和預覽 */
function textInput(t, p, id, key, label, ph, max, hint = '') {
  const vars = NOTIFY_TEXT_KEYS.includes(key);
  return `
    <div class="min-w-0 flex-1 ${vars ? 'basis-full' : 'basis-40'}">
      <label for="${id(key)}" class="block font-bold mb-1">${label}</label>
      <input id="${id(key)}" value="${esc(t[key] || '')}" maxlength="${max}" placeholder="${esc(ph)}" class="${INPUT}" oninput="${vars ? `App.wfNotifyInput(this, '${p}.${key}')` : `App.wfSet('${p}.${key}', this.value)`}">
      ${hint ? `<p class="text-sm text-slate-600 mt-1">${hint}</p>` : ''}
      ${vars ? notifyVarsBox(t, p, key, id(key)) : ''}
    </div>`;
}
const VAR_HINT = '可以放 <b>{下週三}</b>、<b>{申請人}</b>、欄位名稱（例：<b>{可提供時間}</b>）等變數，送出通知時換成真的值；固定的時間直接打，例：「請於{最近的週三} 下午 2 點到倉庫領取」。';
const notifyTextInput = (t, p, id) => textInput(t, p, id, 'notify_text', t.type === 'NOTIFY' ? '通知內容' : '輪到時的通知內容', NOTIFY_DEFAULT(t, 'notify_text'), NOTIFY_TEXT_MAX,
  `${VAR_HINT}沒填＝「${esc(NOTIFY_DEFAULT(t, 'notify_text'))}」。`);
/** 📣 通知步驟：通知內容放在步驟本身（不收進進階） */
const textsBox = (t, p, id) => `<div class="mt-3">${notifyTextInput(t, p, id)}</div>`;

/** 🔘 按鈕：每一步自己的說法（請假「准假／不准」、領用「已領到」…）；處理步驟另外可以要求必填備註 */
const BUTTON_KEYS = ['approve_text', 'reject_text', 'action_text', 'problem_text', 'return_text', 'fail_text'];
function buttonsSection(t, p, id, key) {
  const input = (k, label, ph, hint) => textInput(t, p, id, k, label, ph, 10, hint);
  const back = input('return_text', '退回按鈕', '退回', '例：請補資料、退回重做');
  const buttons = t.type === 'APPROVE'
    ? `${input('approve_text', '核准按鈕', '核准', '例：同意、准假')}${input('reject_text', '駁回按鈕', '駁回', '例：不同意、不准')}${back}`
    : t.type === 'CONFIRM'
      ? `${input('action_text', '確認按鈕', '確認沒問題', '例：已領到、已修好、已收到')}${input('problem_text', '「有問題」按鈕', '有問題', '例：沒收到、還沒修好')}`
      : `${input('action_text', '完成按鈕', '完成', '例：已發放、已訂好、已維修完成')}${back}`;
  const changed = BUTTON_KEYS.map((k) => t[k]).filter(Boolean);
  const note = t.type === 'EXECUTE';
  const state = `${changed.length ? changed.map((x) => `「${esc(x)}」`).join('、') : `用預設（${{ APPROVE: '核准／駁回', CONFIRM: '確認沒問題／有問題' }[t.type] || '完成／退回'}）`}${note && t.require_note ? '・處理時必填備註' : ''}${note && t.can_fail ? `・可以按「${esc(t.fail_text || '無法處理')}」` : ''}`;
  // 🚧 無法處理（例：零件停產、場地不能借）：要寫原因；後面可以用條件「這一步 無法處理」接另一條路，沒接就結束
  const fail = note ? `
    <div class="mt-3 rounded-lg border-2 ${t.can_fail ? 'border-red-400 bg-red-50/60' : 'border-dashed border-slate-300'} px-3 py-2">
      <div class="flex flex-wrap items-center gap-3">${onOffSwitch(!!t.can_fail, `App.wfSet('${p}.can_fail', ${!t.can_fail}, true)`, '可以按無法處理')}<span class="font-semibold">🚧 可以按「無法處理」</span></div>
      <p class="text-sm text-slate-700 mt-1">要寫原因。後面的箭頭條件寫「${esc(t.label || '這一步')}的結果 無法處理」就改走那條路（例：改請外包）；沒有就結束，申請人會收到原因。</p>
      ${t.can_fail ? `<div class="mt-2 max-w-xs">${input('fail_text', '「無法處理」按鈕', '無法處理', '例：沒辦法修、借不到')}</div>` : ''}
    </div>` : '';
  return advSection(key, { icon: '🔘', title: note ? '按鈕與備註' : '按鈕', state, set: changed.length > 0 || (note && (!!t.require_note || !!t.can_fail)) }, `
    <div class="flex flex-wrap gap-3">${buttons}</div>
    ${note ? `<label class="${CHECK} mt-2"><input type="checkbox" class="${CHECKBOX}" ${t.require_note ? 'checked' : ''} onchange="App.wfSet('${p}.require_note', this.checked, true)">處理時必須填寫備註</label>` : ''}${fail}`);
}

/** 🔔 通知：輪到時要不要通知、通知內容（可以放變數）、駁回／退回時跟申請人說什麼、有問題時另外通知誰 */
function notifySection(t, p, id, key, role, users) {
  const custom = NOTIFY_TEXT_KEYS.filter((k) => t[k]);
  const off = t.notify_assignee === false;
  const problem = t.type === 'CONFIRM' ? t.problem_notify || [] : [];
  const state = [off ? '輪到時不通知' : `輪到時通知${role}`, custom.length && '自訂內容', problem.length && '有問題另外通知'].filter(Boolean).join('・');
  const input = (k, label) => textInput(t, p, id, k, label, NOTIFY_DEFAULT(t, k), NOTIFY_TEXT_MAX);
  const rejectNotify = t.type === 'APPROVE' ? input('reject_notify', '駁回時通知申請人') : '';
  const returnNotify = t.type !== 'CONFIRM' ? input('return_notify', '退回補正時通知申請人') : '';
  return advSection(key, { icon: '🔔', title: '通知', state: esc(state), set: off || custom.length > 0 || problem.length > 0 }, `
    <label class="${CHECK}"><input type="checkbox" class="${CHECKBOX}" ${off ? '' : 'checked'} onchange="App.wfSet('${p}.notify_assignee', this.checked, true)">輪到時通知${role}</label>
    <div class="mt-2">${notifyTextInput(t, p, id)}</div>
    ${rejectNotify || returnNotify ? `<div class="mt-2 flex flex-wrap gap-3">${rejectNotify}${returnNotify}</div>` : ''}
    ${t.type === 'CONFIRM' ? `
      <p class="font-bold mt-3 mb-1">有問題時，另外通知誰（選填）</p>
      <p class="text-sm text-slate-600 mb-1">一定會通知前一步實際經手的人；需要的話可以再加人，例如單位主管。</p>
      ${slotPicker({ path: `${p}.problem_notify`, slots: problem, users, allowApplicant: false, allowUnitSupervisor: true, addLabel: '＋ 加入通知對象' })}` : ''}`);
}

/**
 * 🧩 開另一張單（子流程）：選業務 → 要不要等它辦完 → 那邊每一欄帶什麼過去（名稱一樣的先對好）
 */
/**
 * 📅 定時收單：多久收一次（每天／每週／每月）、星期幾／幾號、幾點；下一次是什麼時候；後面要不要接「通知申請人來領」
 */
function batchEditor(t, p, si) {
  const sc = t.schedule || {};
  const chip = (on) => `min-h-[44px] min-w-[44px] px-3 rounded-xl border-2 font-semibold ${on ? 'border-cyan-700 bg-cyan-700 text-white' : 'border-slate-400 bg-white hover:bg-slate-100'}`;
  const next = nextCutoff(sc, new Date());
  const nextStage = editorCtx.draft?.stages?.[si + 1];
  const pickup = pickupVar(sc);
  const pickIdx = (nextStage?.tasks || []).findIndex((x) => x.type === 'NOTIFY' && (x.targets || []).includes(APPLICANT));
  const hasPickup = pickIdx >= 0;
  const pickTask = hasPickup ? nextStage.tasks[pickIdx] : null;
  const pickText = String(pickTask?.notify_text || '').trim();
  const saysDay = varNames(pickText).some((n) => dateVar(n)) || /\d{1,2}\s*[\/月]\s*\d{1,2}|[週周][一二三四五六日天]|星期|禮拜/.test(pickText);
  return `
    <p class="mt-2 rounded-lg bg-white border-2 border-cyan-500 px-3 py-2 text-cyan-900">📅 單走到這裡<b>先等著</b>，到收單時間把這段時間送來的單<b>一起往下送</b>。下一步的人（例如倉庫）只收到<b>一則</b>通知：這一批幾張、品項合計，點了看總表、可以一次核准。例：每週二 17:00 收單 → 週三領物。</p>
    <fieldset class="mt-3">
      <legend class="font-bold mb-1">多久收一次</legend>
      <div class="flex flex-wrap gap-2">${Object.entries(BATCH_PER).map(([k, l]) => `<button type="button" onclick="App.wfBatchPer('${p}', '${k}')" aria-pressed="${sc.per === k}" class="${chip(sc.per === k)}">${l}</button>`).join('')}</div>
    </fieldset>
    ${sc.per === 'week' ? `<fieldset class="mt-3">
      <legend class="font-bold mb-1">星期幾收單</legend>
      <div class="flex flex-wrap gap-2">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" onclick="App.wfSet('${p}.schedule.day', ${d}, true)" aria-pressed="${sc.day === d}" aria-label="星期${WEEKDAY_NAMES[d]}" class="${chip(sc.day === d)}">${WEEKDAY_NAMES[d]}</button>`).join('')}</div>
    </fieldset>` : ''}
    ${sc.per === 'month' ? `<div class="mt-3">
      <label for="${p}-bday" class="block font-bold mb-1">每月幾號收單</label>
      <span class="flex items-center gap-2"><input id="${p}-bday" type="number" min="1" max="31" inputmode="numeric" value="${esc(sc.day ?? 1)}" onchange="App.wfSet('${p}.schedule.day', Math.min(31, Math.max(1, Math.round(Number(this.value) || 1))), true)" class="w-24 min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white"> 號<span class="text-sm text-slate-600">（那個月沒有這一天就用最後一天）</span></span>
    </div>` : ''}
    <div class="mt-3">
      <label for="${p}-btime" class="block font-bold mb-1">幾點收單</label>
      <input id="${p}-btime" type="time" value="${esc(sc.time || '17:00')}" onchange="this.value && App.wfSet('${p}.schedule.time', this.value, true)" class="w-40 min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white">
      <p class="mt-1 text-sm text-slate-700">⏭ 下一次收單：<b>${esc(cutoffText(next.toISOString()))}</b>；在那之前送到這一步的都算同一批，之後的算下一批。要提早收（例如放假），在這一批的總表按「⏩ 現在就收單」。</p>
    </div>
    <div class="mt-3 rounded-lg border-2 border-slate-200 bg-white px-3 py-2">
      ${hasPickup ? `<p class="text-green-800 font-semibold">✓ 後面接著「📣 ${esc(pickTask.label || '通知申請人')}」，申請人會收到：</p>
          <p class="mt-1 rounded-lg bg-slate-50 border border-slate-200 px-2 py-1 text-slate-800 break-words">${pickText ? esc(pickText) : '<span class="text-slate-600">（沒寫內容：會用系統預設的通知）</span>'}</p>
          ${saysDay ? '' : `<p class="mt-1 text-sm font-semibold text-amber-800">⚠ 沒寫哪天來領：可以加「${esc(pickup)}」（收單那天會換成真的日期）</p>`}
          <button type="button" onclick="App.wfOpenBlock('task', ${si + 1}, ${pickIdx})" class="mt-2 ${SMALL_BTN} border-cyan-700 text-cyan-900">✏️ 改這則通知</button>`
        : `<p class="text-slate-700">要告訴申請人什麼時候來領？在後面接一個「📣 通知申請人」，內容寫「已收單，請於${esc(pickup)} 14:00 到倉庫領取」（${esc(pickup)} 在收單那天會換成真的日期）。</p>
          <button type="button" onclick="App.wfBatchPickup(${si})" class="mt-2 ${SMALL_BTN} border-cyan-700 text-cyan-900">＋ 幫我接在後面</button>`}
    </div>`;
}

function subflowEditor(t, p) {
  const flows = editorCtx.caps?.flows || [];
  const w = flows.find((x) => x.id === t.workflow_id);
  const sel = 'min-h-[44px] rounded-xl border-2 border-slate-400 bg-white px-2 max-w-full';
  const src = [['', '（不帶）'], ['@id', `🔢 ${SUBFLOW_SPECIAL['@id']}`], ['@applicant', `🙋 ${SUBFLOW_SPECIAL['@applicant']}`],
    ...(editorCtx.draft?.fields || []).map((f) => [f.key, `「${f.label}」${f.fill_at ? '（途中填的）' : ''}`])];
  const miss = w ? subflowMissing(t, w.fields).map((f) => f.key) : [];
  const rows = w ? subflowTargets(w.fields).map((f) => `
    <li class="flex flex-wrap items-center gap-2 py-1 ${miss.includes(f.key) ? 'rounded-lg bg-amber-50 px-2' : ''}">
      <span class="min-w-[8rem] font-semibold">${esc(f.label)}${f.required ? '<span class="text-red-700">＊</span>' : ''}</span>
      <span aria-hidden="true">←</span>
      <select aria-label="「${esc(f.label)}」帶什麼過去" onchange="App.wfSubflowMap('${p}', ${esc(JSON.stringify(f.key))}, this.value)" class="${sel}">
        ${src.map(([v, l]) => `<option value="${esc(v)}" ${(t.field_map?.[f.key] || '') === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}
      </select>
      ${miss.includes(f.key) ? '<span class="text-sm font-semibold text-amber-800">⚠ 必填，要選</span>' : ''}
    </li>`).join('') : '';
  return `
    <p class="mt-2 rounded-lg bg-white border-2 border-violet-400 px-3 py-2 text-violet-900">🧩 流程走到這一步時，<b>幫申請人開另一個業務的單</b>（例：採購核准後開「請款」、報修修不好開「採購」）。那張單照它自己的流程跑。</p>
    <label class="block font-bold mt-3 mb-1" for="sf-${esc(t.id)}">開哪一個業務的單</label>
    <select id="sf-${esc(t.id)}" onchange="App.wfSubflowPick('${p}', this.value)" class="${sel} w-full sm:w-auto">
      <option value="">（請選）</option>
      ${flows.map((x) => `<option value="${esc(x.id)}" ${x.id === t.workflow_id ? 'selected' : ''}>${esc(`${x.icon || '📝'} ${x.name}`)}</option>`).join('')}
    </select>
    ${!flows.length ? '<p class="mt-1 text-sm font-semibold text-amber-800">⚠ 還沒有別的業務可以開（先建立那個業務並儲存）</p>' : ''}
    <p class="font-bold mt-3 mb-1">開了之後</p>
    <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="開了之後">
      ${[[true, '⏳ 等那張辦完才往下', '那張被駁回、撤回 → 這一步算「被駁回」'], [false, '➡ 開了就往下', '不管那張']].map(([v, l, sub]) => `
        <button type="button" role="radio" aria-checked="${(t.wait !== false) === v}" onclick="App.wfSet('${p}.wait', ${v}, true)" class="min-h-[44px] px-3 py-1 rounded-xl border-2 text-left ${(t.wait !== false) === v ? 'border-violet-600 bg-violet-50 font-bold' : 'border-slate-300 bg-white'}">${l}<span class="block text-sm font-normal text-slate-600">${sub}</span></button>`).join('')}
    </div>
    ${w ? `<p class="font-bold mt-3 mb-1">帶過去的資料</p>
      <p class="text-sm text-slate-600 mb-1">名稱一樣的已經先對好；＊是那邊必填的，一定要帶。</p>
      <ul class="rounded-xl border-2 border-slate-300 bg-white px-3 py-1">${rows || '<li class="py-2 text-slate-600">（那邊沒有要填的欄位）</li>'}</ul>` : ''}
    ${t.wait !== false ? `<p class="mt-2 text-sm text-slate-700">↪ 那張沒辦成時要走別條路：在後面的箭頭寫「「${esc(t.label || '這一步')}」的結果 那張被駁回」。沒寫就整張結束，申請人會收到原因。</p>` : ''}`;
}

function taskEditor(t, si, ti, stage, users) {
  const p = `stages.${si}.tasks.${ti}`;
  const id = (k) => `tk-${si}-${ti}-${k}`;
  const type = STEP_TYPES[t.type];
  let body = '';
  let extra = ''; // 收在「⚙️ 進階」裡的：🔘 按鈕、🔔 通知（各自一段，可以展開收起）

  if (t.type === 'REJECT') {
    // 🚫 駁回：條件是重點，直接放在上面（不收進進階）
    const early = stagesBeforeHuman(editorCtx.draft?.stages || [], si);
    return `
    <div class="rounded-xl border-2 p-3 ${type.chip}">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-bold">${type.icon} ${esc(type.name)}</span>
        <span class="flex-1"></span>
        <button type="button" onclick="App.wfRemoveTask(${si}, ${ti})" aria-label="刪除這個步驟" class="${SMALL_BTN} border-red-600 text-red-700 hover:bg-red-50">刪除步驟</button>
      </div>
      <p class="mt-2 rounded-lg bg-white border-2 border-red-400 px-3 py-2 text-red-900">${early
    ? '🚫 接在申請後面（還沒有人經手）：符合條件就<b>送出時擋下來</b>，不會產生單據；申請人當場看到原因，改了可以再送。'
    : '🚫 流程走到這裡、符合條件就<b>駁回這張單</b>，並通知申請人原因。'}
      <span class="mt-1 flex flex-wrap items-center gap-1 font-semibold">符合 <span aria-hidden="true">→</span>${UI.flowEnd()}<span>；不符合才往下一步</span></span></p>
      ${condEditor(t, si, ti)}
      <div class="mt-3 flex flex-wrap gap-3">
        ${textInput(t, p, id, 'reject_notify', '給申請人看的原因（選填）', '沒填＝寫哪個條件不符合', NOTIFY_TEXT_MAX, '例：「請改日期，或先撤回原本那一張」。系統會再接著寫哪個條件符合（例如跟哪一筆時間重疊）。')}
      </div>
      <div class="mt-2">
        <label for="${id('label')}" class="block font-bold mb-1">步驟名稱</label>
        <input id="${id('label')}" value="${esc(t.label)}" maxlength="20" class="${INPUT}" oninput="App.wfSet('${p}.label', this.value)">
      </div>
    </div>`;
  }
  if (t.type === 'SUBFLOW') {
    body = subflowEditor(t, p);
  } else if (t.type === 'BATCH') {
    body = batchEditor(t, p, si);
    extra = `<div class="mt-3"><p class="font-bold mb-1">另外要收到這一批總表的人（選填）</p>
      <p class="text-sm text-slate-600 mb-1">下一步輪到的人本來就會收到；這裡加的是只要看總表的人（例如總務主任）。他們也可以按「⏩ 現在就收單」。</p>
      ${slotPicker({ path: `${p}.notify`, slots: t.notify || [], users, allowApplicant: false, allowUnitSupervisor: false, addLabel: '＋ 加入要收到總表的人' })}</div>`;
  } else if (t.type === 'REGISTER') {
    body = `
      <p class="mt-2 rounded-lg bg-white border-2 border-lime-500 px-3 py-2 text-lime-900">📒 流程走到這一步時，自動在登記表<b>登記一筆</b>（欄位從單據帶入），不用等到結案。例如「審核通過 → 先登記到鑰匙借用表」。</p>
      ${registerPicker({ path: p, regId: t.register_id, map: t.register_map, draft: editorCtx.draft, optional: false })}`;
  } else if (t.type === 'NOTIFY') {
    body = `
      <p class="font-bold mt-3 mb-1">要通知誰？</p>
      ${slotPicker({ path: `${p}.targets`, slots: t.targets || [], users, allowApplicant: true, allowUnitSupervisor: true, addLabel: '＋ 加入通知對象' })}
      <p class="text-sm text-slate-600 mt-1">選職稱會通知該職稱的所有人；被通知的人可以檢視這張單據。</p>
      ${textsBox(t, p, id)}
      ${replyBox(t, si, ti)}`;
  } else if (t.type === 'CONFIRM') {
    body = `
      <p class="mt-2 rounded-lg bg-white border-2 border-teal-400 px-3 py-2 text-teal-900">「確認」和「審核」很像，但不是決定准不准，而是請某人<b>確認一件事</b>，例如東西有沒有領到、有沒有修好。按「⚠️ 有問題」不會結束這張單：會通知前一步實際經手的人（例如發東西的人）處理，處理好再確認一次。經手的人也可以按「🔔 提醒確認」。</p>
      <p class="font-bold mt-3 mb-1">確認方式</p>
      ${modeRadios(id('mode'), `${p}.mode`, t.mode, CONFIRM_MODES)}
      <p class="font-bold mt-3 mb-1">由誰確認</p>
      <p class="text-sm text-slate-600 mb-1">通常是申請人：確認自己有領到、有修好。</p>
      ${slotPicker({ path: `${p}.assignees`, slots: t.assignees || [], users, allowApplicant: true, allowUnitSupervisor: true, addLabel: '＋ 加入確認的人' })}
      ${confirmWaitPicker(t, p, id)}`;
    extra = `${buttonsSection(t, p, id, advSecKey(t, si, ti, 'texts'))}${notifySection(t, p, id, advSecKey(t, si, ti, 'notify'), '確認的人', users)}`;
  } else {
    const isApprove = t.type === 'APPROVE';
    const role = isApprove ? '審核人' : '處理人';
    const hint = {
      sequential: '依照下面的順序：第 1 位核准後才輪到第 2 位，全部通過才算通過；任何一位駁回，整張單就結束。',
      any: '下面任何一位處理即可。',
      round_robin: '每張單會輪流分派給下面其中一位（職稱會展開成該職稱的所有人），大家輪著來。',
    }[t.mode] || '';
    body = `
      <p class="font-bold mt-3 mb-1">${isApprove ? '審核' : '處理'}方式</p>
      ${modeRadios(id('mode'), `${p}.mode`, t.mode, isApprove ? APPROVE_MODES : EXECUTE_MODES)}
      <p class="font-bold mt-3 mb-1">${role}${t.mode === 'sequential' ? '（依序）' : ''}</p>
      <p class="text-sm text-slate-600 mb-1">${esc(hint)}</p>
      ${slotPicker({ path: `${p}.assignees`, slots: t.assignees || [], users, ordered: t.mode === 'sequential', allowApplicant: !isApprove, allowUnitSupervisor: true, addLabel: `＋ 加入${role}` })}
      ${(t.assignees || []).some(isSupervisorSlot) ? `<div class="text-sm text-blue-900 mt-1 flex flex-wrap items-center gap-2"><span>ℹ️「申請人的單位主管」依申請人所屬單位，找「🗺️ 組織圖」單位設定裡的主管（單位沒設主管就往<b>上級單位</b>找）。「主管的主管」再往上一層，以此類推。${t.type === 'APPROVE' ? '<b>申請人自己就是主管、或找不到主管＝這一關跳過</b>（主管自己送的單，「主管的主管」＝上級單位的主管）。' : '找不到人時由管理員代理。'}${t.mode === 'sequential' ? '' : '要一路往上簽：審核方式選「依序審核」，再依序加「申請人的單位主管」「主管的主管」…'}</span>${editorCtx.caps.editUnits && !supGaps(t).length ? jumpLink('前往設定主管、上級單位', "App.jumpTo('units')") : ''}</div>${supGapNote(t)}` : ''}
      ${(t.assignees || []).includes(WAREHOUSE_MANAGERS) ? `<div class="text-sm text-blue-900 mt-1 flex flex-wrap items-center gap-2"><span>ℹ️「倉庫管理人員」就是庫存連動所選倉庫的管理人${editorCtx.whs.length > 1 ? '（申請的品項在哪個倉庫，就交給那個倉庫的管理人：' + editorCtx.whs.map((w) => `${esc(w.name)} ${esc(w.managerNames?.join('、') || '尚未設定')}`).join('；') + '）' : editorCtx.warehouse ? `（目前：${esc(editorCtx.warehouse.managerNames?.join('、') || '尚未設定')}）` : ''}；換人時進行中的單也會跟著換。</span>${editorCtx.caps.editAccess ? editorCtx.whs.map((w) => setLink(editorCtx.whs.length > 1 ? `設定「${w.name}」管理人員` : '設定倉庫管理人員', `App.wfWarehouseAccess('${esc(w.id)}')`)).join('') : ''}</div>` : ''}
`;
    extra = `${buttonsSection(t, p, id, advSecKey(t, si, ti, 'texts'))}${notifySection(t, p, id, advSecKey(t, si, ti, 'notify'), role, users)}`;
  }

  return `
    <div class="rounded-xl border-2 p-3 ${type.chip}">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-bold">${type.icon} ${esc(type.name)}</span>
        <span class="flex-1"></span>
        <button type="button" onclick="App.wfRemoveTask(${si}, ${ti})" aria-label="刪除這個步驟" class="${SMALL_BTN} border-red-600 text-red-700 hover:bg-red-50">刪除步驟</button>
      </div>
      <div class="mt-2">
        <label for="${id('label')}" class="block font-bold mb-1">步驟名稱</label>
        <input id="${id('label')}" value="${esc(t.label)}" maxlength="20" class="${INPUT}" oninput="App.wfSet('${p}.label', this.value)">
      </div>
      ${body}
      ${advancedBox(t, si, ti, stage, `
        ${deductToggle(t)}
        <div class="mt-1">
          ${condSection(t, si, ti, stage)}
          ${timeoutEditor(t, si, ti, users)}
          ${stepFieldsBox(t, editorCtx.draft, si, ti)}
          ${extra}
        </div>`)}
    </div>`;
}

/**
 * ⚙️ 進階：條件、逾時、扣庫存、這一步要填的欄位、按鈕文字、通知…（預設收起來，標題列出已經設定了什麼）
 *   打開／收起會記住（重畫不會跳回去）；有沒填完的條件、找不到的「定期限的步驟」時自動打開
 */
export const ADV_OPEN = new Set();
/** 條件還沒填完（選了欄位沒選比較方式、沒填值） */
const ruleUnfinished = (r) => {
  if (!r.field || !r.op) return true;
  if (r.field === `${TIME_PREFIX}cross`) return !r.source;
  if (r.field === DUP_FIELD) return !(r.keys || []).length;
  if (r.field === SUM_FIELD) return !r.key || r.n === '' || r.n === undefined;
  if (r.field === WHO_FIELD || r.op === 'weekday') return !(Array.isArray(r.value) && r.value.length);
  if (NO_VALUE_OPS.includes(r.op) || r.ref) return false;
  return (r.value ?? '') === '';
};
const condUnfinished = (rules) => leafRules(rules).some(ruleUnfinished) || (rules || []).some((r) => isAny(r) && r.any.length < 2);
/** 🚦 條件可以用的送出時檢查：表單有日期（⏱️ 時間規則）、有品項（📊 超過單位上限）；選了會自動打開設定 */
const condChecks = (draft) => ({
  time: conflictOn(draft?.conflict) || (draft?.fields || []).some((f) => f.type === 'date' && !f.fill_at),
  quota: !!draft?.quota?.enabled || (draft?.fields || []).some((f) => ITEM_TYPES.includes(f.type) && !f.fill_at),
});
/** 檢查條件時要知道的：前面的步驟、時間設定、有沒有開數量管控（前端的 ⚠ 跟存檔時的檢查一樣） */
export const condOpt = (draft, si) => ({
  tasks: earlierTasks(draft, si), allTasks: allStageTasks(draft?.stages),
  time: { on: conflictOn(draft?.conflict), start: !!draft?.conflict?.start, end: !!draft?.conflict?.end },
  quota: !!draft?.quota?.enabled, self: draft?.id ? `wf:${draft.id}` : '',
});
/** ⏰ 期限原本由前面某一步定，那一步已經不在前面了 */
const timeoutSetterLost = (t, si) => !!(t.timeout?.set_by && !setterTasks(si).some((x) => x.id === t.timeout.set_by));
export const advKey = (t, si, ti) => t.id || `${si}:${ti}`;
function advancedBox(t, si, ti, stage, inner) {
  const draft = editorCtx.draft || {};
  const condOf = stage.tasks.length < 2 ? stage.when || [] : t.when || [];
  const fields = (draft.fields || []).filter((f) => t.id && f.fill_at === t.id && f.type !== 'file').length;
  const set = [
    (stage.otherwise || t.otherwise) && '↪ 否則的路',
    condOf.length && `🔀 ${condOf.length} 個條件`,
    t.timeout && `⏰ ${timeoutLevels(t.timeout).length > 1 ? timeoutShort(t.timeout, t.type) : describeTimeout(t.timeout, t.type).replace(' → ', '就')}${t.timeout.set_by ? '（前面的人可以改期限）' : ''}`,
    editorCtx.invEnabled && t.id && t.id === editorCtx.deductTaskId && (editorCtx.direction === 'in' ? '📥 入庫在這一步' : '📦 扣庫存在這一步'),
    fields && `✏️ 要填 ${fields} 個欄位`,
    t.type !== 'APPROVE' && t.action_text && `按鈕「${t.action_text}」`,
    (t.approve_text || t.reject_text) && `按鈕「${t.approve_text || '核准'}／${t.reject_text || '駁回'}」`,
    t.problem_text && `「${t.problem_text}」按鈕`,
    t.return_text && `「${t.return_text}」按鈕`,
    (t.notify_text && t.type !== 'NOTIFY' || t.reject_notify || t.return_notify) && '💬 自訂通知',
    t.require_note && '必填備註',
    t.type === 'EXECUTE' && t.can_fail && `🚧 可以按「${t.fail_text || '無法處理'}」`,
    (t.problem_notify || []).length && '有問題另外通知',
    t.notify_assignee === false && t.type !== 'NOTIFY' && t.type !== 'REGISTER' && '輪到時不通知',
  ].filter(Boolean);
  const unfinished = condUnfinished(condOf) || timeoutSetterLost(t, si);
  const key = advKey(t, si, ti);
  const open = ADV_OPEN.has(key) || unfinished;
  return `
    <details class="mt-3 rounded-xl border-2 ${set.length ? 'border-slate-400' : 'border-dashed border-slate-300'} bg-white/80" ${open ? 'open' : ''} ontoggle="App.wfAdvToggle('${esc(key)}', this.open)">
      <summary class="cursor-pointer list-none min-h-[48px] px-3 py-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl hover:bg-white">
        <span class="font-bold">⚙️ 進階</span>
        ${set.length ? set.map((x) => `<span class="rounded-md bg-slate-100 border border-slate-300 px-1.5 py-0.5 text-sm font-semibold">${esc(x)}</span>`).join('')
    : '<span class="text-sm text-slate-600">條件、逾時、這一步要填的欄位、按鈕、通知…（需要時再打開）</span>'}
        <span class="ml-auto text-sm font-semibold text-blue-800">${open ? '收起 ▴' : '展開 ▾'}</span>
      </summary>
      <div class="px-3 pb-3">${inner}</div>
    </details>`;
}

/** 🤝 同一階段好幾個要有人做的步驟：要幾個完成才往下（全部／其中一個／N 個）；剩下的自動收掉 */
export function needPick(st, si, { wide = true } = {}) {
  const n = needCount(st);
  if (n < 2 || rejectBranches(st)) return '';
  const cur = needOf(st);
  const opts = [[0, '全部完成才往下'], [1, '其中一個完成就往下'], ...Array.from({ length: n - 2 }, (_, k) => [k + 2, `${k + 2} 個完成就往下`])];
  return `<label class="${wide ? 'flex' : 'inline-flex'} items-center gap-1 text-sm font-semibold ${cur ? 'text-blue-900' : 'text-slate-700'}">🤝<span class="sr-only">同時的步驟要幾個完成才往下</span>
    <select onchange="App.wfStageNeed(${si}, this.value)" title="其中幾個完成就往下時，剩下的自動收掉（不用做了）" class="min-h-[40px] ${wide ? 'w-full' : ''} rounded-lg border-2 ${cur ? 'border-blue-500 bg-blue-50' : 'border-slate-300 bg-white'} px-1 font-semibold">
      ${opts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
}

/** 條件的說明文字（單位代碼 → 名稱、步驟代碼 → 名稱） */
export const condText = (when, draft = editorCtx.draft) => describeWhen(when, draft?.fields || [], unitNameOf, allStageTasks(draft?.stages), scopeOf(draft));

/** 箭頭之前就有結果的步驟（前面階段的） */
const earlierTasks = (draft, si) => (draft.stages || []).slice(0, si).flatMap((st) => st.tasks);

/** 條件寫在哪條箭頭：'s:階段'＝進到階段的箭頭；'t:階段:步驟'＝同一階段分岔到這一步的箭頭 */
export const condTarget = (draft, target) => {
  const [k, a, b] = String(target).split(':');
  const st = draft?.stages?.[Number(a)];
  if (!st) return null;
  return k === 's' ? st : st.tasks[Number(b)] || null;
};

/**
 * 條件的設定框（箭頭上的條件）
 * @param {{ target: string, rules: object[], si: number, title: string, hint?: string }} o
 */
function condRulesBox({ target, rules = [], si, title, hint = '' }) {
  const draft = editorCtx.draft || {};
  const fields = draft.fields || [];
  const cf = condFields(fields, earlierTasks(draft, si), condChecks(draft));
  const units = (editorCtx.org?.units || []).filter((u) => u.active !== false);
  const sel = 'min-h-[44px] rounded-xl border-2 border-slate-400 bg-white px-2 max-w-full';
  const NUM = 'w-24 min-h-[44px] rounded-xl border-2 border-slate-400 px-2 bg-white text-center tabular-nums';
  const T = `'${esc(target)}'`;
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(v) === String(cur ?? '') ? 'selected' : ''}>${esc(label)}</option>`;
  // 📂 依什麼判斷：分「申請內容」「申請人」「前面步驟的結果」「🚦 送出時檢查」收起來
  const items = (list) => list.map((x) => ({ value: x.key, label: `${x.label}${x.itemlist ? '（總數量）' : ''}`, icon: x.icon, sub: x.sub }));
  const groups = [
    { icon: '📝', label: '申請內容', items: items(cf.filter((x) => !x.task && !x.check && !x.who)) },
    { icon: '🙋', label: '申請人、送出的時間', items: items(cf.filter((x) => x.who)) },
    { icon: '✅', label: '前面步驟的結果', items: items(cf.filter((x) => x.task)) },
    { icon: '🚦', label: '送出時檢查（時間衝突、重複、累計、上限）', items: items(cf.filter((x) => x.check)) },
  ].filter((g) => g.items.length);
  /** 星期幾（點了切換） */
  const days = (r, path) => `<span class="inline-flex flex-wrap gap-1" role="group" aria-label="星期幾">${[1, 2, 3, 4, 5, 6, 0].map((d) => {
    const on = (r.value || []).map(Number).includes(d);
    return `<button type="button" aria-pressed="${on}" onclick="App.wfCondToggle(${T}, '${path}', 'value', ${d})" class="min-h-[40px] min-w-[40px] rounded-lg border-2 font-semibold ${on ? 'border-fuchsia-600 bg-fuchsia-600 text-white' : 'border-slate-400 bg-white'}">${WEEKDAYS[d]}</button>`;
  }).join('')}</span>`;
  /** 跟什麼比：一個值（自己填）、別的欄位、今天、申請人自己 */
  const refPick = (r, path, list) => `<select aria-label="跟什麼比" class="${sel}" onchange="App.wfCondSet(${T}, '${path}', 'ref', this.value)">${list.map(([v, l]) => opt(v, l, r.ref || '')).join('')}</select>`;
  const others = (kinds, self) => fields.filter((x) => x.key !== self && kinds.includes(condKind(x)) && !x.itemlist).map((x) => [x.key, `「${x.label}」`]);
  /** 🙋 申請人是誰：選了的人、職稱、單位（可以好幾個，符合其中一個就算） */
  const whoPicker = (r, path) => {
    const users = editorCtx.users || [];
    const active = users.filter((u) => u.active);
    const names = { ...namesOf(users), ...orgNames(editorCtx.org), ...fieldNames(editorCtx.draft?.fields) };
    const chosen = new Set(r.value || []);
    const item = (value, label, extra = {}) => ({ value, label, disabled: chosen.has(value), ...extra });
    const pg = unitGroups(editorCtx.org, active).map((g) => ({
      icon: '👥', label: g.label,
      items: [g.whole && item(g.whole, `整個${g.label}`), ...g.titles.map((t) => item(t.slot, `👔 職稱：${t.title}`, { sub: `${t.count} 人` })), ...g.people.map((u) => item(`user:${u.id}`, displayName(u)))].filter(Boolean),
    }));
    return `<span class="flex flex-wrap items-center gap-1">
      ${(r.value || []).map((slot, k) => `<span class="inline-flex items-center gap-1 rounded-lg border-2 border-fuchsia-400 bg-white pl-2">${esc(r.names?.[k] || slotLabel(slot, names))}<button type="button" onclick="App.wfCondWho(${T}, '${path}', ${esc(JSON.stringify(slot))}, false)" aria-label="拿掉" class="min-h-[36px] min-w-[36px] font-bold text-red-700">✕</button></span>`).join('<span class="text-sm">或</span>')}
      ${groupPicker({ id: `cw-${target}-${path}`, small: true, label: (r.value || []).length ? '＋ 再加一位（人、職稱、單位）' : '（選人、職稱、單位）', groups: pg, pick: (v) => `App.wfCondWho(${T}, '${path}', ${JSON.stringify(v)}, true)` })}
    </span>`;
  };
  /** 🧾 重複：比哪幾個欄位（可以好幾個一起，例如車牌＋日期）、跟哪裡比 */
  const dupParams = (r, path) => {
    const can = fields.filter((x) => DUP_TYPES.includes(x.type) && !x.fill_at);
    const srcs = (editorCtx.caps?.cfSources || []);
    return `<span class="flex flex-wrap items-center gap-1" role="group" aria-label="比哪幾個欄位">${can.map((x) => {
      const on = (r.keys || []).includes(x.key);
      return `<button type="button" aria-pressed="${on}" onclick="App.wfCondToggle(${T}, '${path}', 'keys', ${esc(JSON.stringify(x.key))})" class="min-h-[40px] px-2 rounded-lg border-2 font-semibold ${on ? 'border-fuchsia-600 bg-fuchsia-600 text-white' : 'border-slate-400 bg-white'}">${on ? '✓ ' : ''}${esc(x.label)}</button>`;
    }).join('')}</span>
      <select aria-label="跟哪裡比" class="${sel}" onchange="App.wfCondSet(${T}, '${path}', 'source', this.value)">
        ${opt('', '跟這個業務的其他單比', r.source)}${srcs.map((x) => opt(x.value, `${x.icon || ''} 跟「${x.label}」比（欄位名稱一樣的）`, r.source)).join('')}
      </select>`;
  };
  /** ➕ 累計：哪個數字、跟誰一起算、多久算一次、上限 */
  const sumParams = (r, path) => {
    const nums = fields.filter((x) => condKind(x) === 'num' && !x.itemlist && !ITEM_TYPES.includes(x.type) && !x.fill_at);
    return `<select aria-label="跟誰一起算" class="${sel}" onchange="App.wfCondSet(${T}, '${path}', 'same', this.value)">${Object.entries(SUM_SAME).map(([v, l]) => opt(v, l, r.same ?? '@applicant')).join('')}</select>
      <select aria-label="多久算一次" class="${sel}" onchange="App.wfCondSet(${T}, '${path}', 'per', this.value)">${Object.entries(SUM_PER).map(([v, l]) => opt(v, l, r.per || 'month')).join('')}</select>
      <select aria-label="哪個數字加起來" class="${sel}" onchange="App.wfCondSet(${T}, '${path}', 'key', this.value)">${opt('', '（選哪個數字）', r.key)}${nums.map((x) => opt(x.key, `「${x.label}」`, r.key)).join('')}</select>
      <label class="inline-flex items-center gap-1 text-sm font-semibold">加起來超過<input type="number" inputmode="decimal" value="${esc(r.n ?? '')}" aria-label="上限" onchange="App.wfCondSet(${T}, '${path}', 'n', this.value)" class="${NUM}"></label>`;
  };
  /** 比較的值（依欄位種類） */
  const valueHtml = (r, f, path) => {
    const set = (k) => `App.wfCondSet(${T}, '${path}', '${k}', this.value)`;
    if (f.kind === 'time') return timeCondParams(r, T, path);
    if (f.kind === 'quota') return quotaCondNote();
    if (f.kind === 'dup') return dupParams(r, path);
    if (f.kind === 'sum') return sumParams(r, path);
    if (f.kind === 'who') return whoPicker(r, path);
    if (NO_VALUE_OPS.includes(r.op)) return '';
    if (r.op === 'weekday') return days(r, path);
    if (r.op === 'fmtbad') return `<select aria-label="哪一種格式" class="${sel}" onchange="${set('value')}">${Object.entries(TEXT_FORMATS).map(([v, l]) => opt(v, l, r.value)).join('')}</select>`;
    const addBox = (unit) => `<label class="inline-flex items-center gap-1 text-sm font-semibold">＋<input type="number" inputmode="numeric" value="${esc(r.add ?? '')}" placeholder="0" aria-label="加多少" oninput="${set('add')}" class="${NUM} w-20">${unit}</label>`;
    if (f.kind === 'date') {
      const pick = refPick(r, path, [[TODAY, '今天'], ['', '某一天'], ...others(['date'], f.key)]);
      return `${pick}${r.ref ? addBox('天<span class="text-slate-600 font-normal">（負的＝往前）</span>') : `<input type="date" value="${esc(r.value ?? '')}" aria-label="哪一天" onchange="${set('value')}" class="${sel}">`}`;
    }
    if (f.kind === 'clock' || f.kind === 'now') {
      const pick = f.kind === 'clock' ? refPick(r, path, [['', '某個時間'], ...others(['clock'], f.key)]) : '';
      return `${pick}${r.ref ? '' : `<input type="time" value="${esc(r.value ?? '')}" aria-label="幾點" onchange="${set('value')}" class="${sel}">`}`;
    }
    if (f.kind === 'num') {
      const pick = refPick(r, path, [['', '一個數字'], ...others(['num'], f.key)]);
      return `${pick}${r.ref ? addBox('') : `<input type="number" inputmode="decimal" value="${esc(r.value ?? '')}" placeholder="數字" aria-label="要比較的值" oninput="${set('value')}" class="${sel} w-28">`}`;
    }
    if (f.key === APPLICANT_UNIT_FIELD) {
      return `<select aria-label="哪個單位" class="${sel}" onchange="${set('value')}"><option value="">（選單位）</option>${units.map((u) => opt(u.id, u.name, r.value)).join('')}</select>`;
    }
    if (f.kind === 'choice' && f.options?.length) {
      return `<select aria-label="哪個選項" class="${sel}" onchange="${set('value')}"><option value="">（選一個）</option>${f.options.map((o) => opt(o, o, r.value)).join('')}</select>`;
    }
    const canRef = (REF_OPS[f.kind] || []).includes(r.op);
    const pick = canRef ? refPick(r, path, [['', '一段文字'], ...(f.kind === 'person' ? [[SELF, '申請人自己']] : []), ...others(['text', 'person'], f.key)]) : '';
    return `${pick}${r.ref ? '' : `<input aria-label="要比較的值" maxlength="50" value="${esc(r.value ?? '')}" placeholder="文字" oninput="${set('value')}" class="${sel} w-32">`}`;
  };
  /** 一條規則 */
  const one = (r, path, lead, orBtn) => {
    const f = cf.find((x) => x.key === r.field);
    const ops = f ? opsOfKind(f.kind) : [];
    const check = f && ['time', 'quota', 'dup', 'sum'].includes(f.kind);
    return `
      <li class="flex flex-wrap items-center gap-2">
        <span class="text-sm font-bold w-10 shrink-0">${lead}</span>
        ${groupPicker({ id: `cf-${target}-${path}`, small: true, label: '（選要看什麼）', groups, input: { id: `cf-${target}-${path}-v`, value: r.field || '', onchange: `App.wfCondSet(${T}, '${path}', 'field', this.value)` } })}
        ${f && !check ? `<select aria-label="比較方式" class="${sel}" onchange="App.wfCondSet(${T}, '${path}', 'op', this.value)">${ops.map(([k, n]) => opt(k, n, r.op)).join('')}</select>` : ''}
        ${f ? valueHtml(r, f, path) : ''}
        ${orBtn ? `<button type="button" onclick="App.wfCondOr(${T}, ${orBtn.i})" title="這個或別的情況，符合其中一個就算" class="${SMALL_BTN} text-fuchsia-800">或…</button>` : ''}
        <button type="button" onclick="App.wfCondRemove(${T}, '${path}')" aria-label="刪除這個條件" class="${SMALL_BTN} border-red-600 text-red-700">✕</button>
      </li>`;
  };
  /** 「或」的一組：符合其中一個就算 */
  const anyBox = (r, i) => `
    <li class="rounded-xl border-2 border-dashed border-fuchsia-400 bg-white/70 p-2">
      <p class="text-sm font-bold text-fuchsia-900 mb-1">${i ? '而且，' : '如果'}下面符合其中一個：</p>
      <ul class="space-y-2">${r.any.map((x, k) => one(x, `${i}.${k}`, k ? '或' : '', null)).join('')}</ul>
      ${r.any.length < MAX_RULES ? `<button type="button" onclick="App.wfCondOr(${T}, ${i})" class="${SMALL_BTN} mt-2 text-fuchsia-800">＋ 或再一個</button>` : ''}
    </li>`;
  const late = leafRules(rules).flatMap((r) => [r.field, r.ref]).map((k) => cf.find((x) => x.key === k)).filter((f) => f?.fill_at);
  const rejectRoute = leafRules(rules).some((r) => r.op === 'rejected');
  const timeUsed = leafRules(rules).some((r) => isTimeRule(r.field));
  return `
    <div class="mt-2 rounded-lg border-2 ${rules.length ? 'border-fuchsia-500 bg-fuchsia-50' : 'border-dashed border-slate-300 bg-white'} px-3 py-2">
      <p class="font-bold text-fuchsia-900">🔀 ${esc(title)}</p>
      <p class="text-sm text-slate-700 mb-2">${hint || '流程走到這條箭頭時判斷；不符合就略過，單據上會記「條件不符略過」。'}</p>
      ${rules.length ? `<ul class="space-y-2">${rules.map((r, i) => (isAny(r) ? anyBox(r, i) : one(r, String(i), i ? '而且' : '如果', { i }))).join('')}</ul>` : ''}
      ${timeUsed ? timeSetupLine() : ''}
      ${rejectRoute ? '<p class="mt-1 text-sm font-semibold text-red-800">↪ 寫了「駁回了」：那一步駁回時不會直接結束，會走這條箭頭；核准後的路自動略過，走完這張單算駁回。</p>' : ''}
      ${leafRules(rules).some((r) => r.op === 'failed') ? '<p class="mt-1 text-sm font-semibold text-red-800">↪ 寫了「無法處理」：那一步按「無法處理」時不會直接結束，會走這條箭頭（寫「完成了」的路略過），走完照常往下。</p>' : ''}
      ${late.length ? `<p class="mt-1 text-sm font-semibold text-amber-800">⚠「${esc([...new Set(late.map((f) => f.label))].join('、'))}」是途中才填的欄位，要在這條箭頭之前的階段填好才能判斷</p>` : ''}
      <div class="mt-2 flex flex-wrap gap-2">
        ${rules.length < MAX_RULES ? `<button type="button" onclick="App.wfCondAdd(${T})" class="${SMALL_BTN} ${rules.length ? '' : 'border-fuchsia-600 text-fuchsia-800'}">${rules.length ? '＋ 再加一個條件（全部符合才走）' : '＋ 加條件'}</button>` : ''}
        ${rules.length ? `<button type="button" onclick="App.wfCondClear(${T})" class="${SMALL_BTN} border-red-600 text-red-700">拿掉條件（一定走）</button>` : ''}
      </div>
    </div>`;
}

/** ⏱️ 時間條件的參數：上限幾筆／幾小時、每天／每週／每月、跟哪一個表比 */
function timeCondParams(r, T, i) {
  const type = timeTypeOf(r.field);
  const NUM = 'w-20 min-h-[44px] rounded-xl border-2 border-slate-400 px-2 bg-white text-center tabular-nums';
  const MINI = 'min-h-[44px] rounded-xl border-2 border-slate-400 px-1 bg-white';
  const num = (label, unit) => {
    const [lo, hi, def] = RULE_N[type];
    return `<label class="inline-flex items-center gap-1 text-sm font-semibold">${label}<input type="number" inputmode="numeric" min="${lo}" max="${hi}" step="1" value="${esc(r.n ?? def)}" aria-label="${esc(label)}幾${unit}"
      onchange="App.wfCondSet(${T}, '${i}', 'n', this.value)" class="${NUM}">${unit}</label>`;
  };
  const per = () => `<select aria-label="多久算一次" onchange="App.wfCondSet(${T}, '${i}', 'per', this.value)" class="${MINI}">${Object.entries(RULE_PERIODS).map(([k, v]) => `<option value="${k}" ${(r.per || (type === 'count' ? 'month' : 'week')) === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
  const sources = editorCtx.caps?.cfSources || [];
  const src = sources.find((x) => x.value === r.source);
  const body = {
    overlap: () => `${num('同一時間最多', ' 筆')}<span class="text-sm text-slate-600">（1＝不能重疊）</span>`,
    count: () => `<span class="text-sm font-semibold">上限：</span>${per()}${num('', ' 筆')}`,
    hours: () => `<span class="text-sm font-semibold">上限：</span>${per()}${num('', ' 小時')}`,
    rest: () => num('至少要隔', ' 小時'),
    streak: () => num('最多連續', ' 天'),
    cross: () => `<select aria-label="跟哪一個表比" onchange="App.wfCondSet(${T}, '${i}', 'source', this.value)" class="${MINI} max-w-full">
        <option value="" ${r.source ? '' : 'selected'}>請選要跟哪一個表比…</option>
        ${sources.map((x) => `<option value="${esc(x.value)}" ${x.value === r.source ? 'selected' : ''} ${x.on ? '' : 'disabled'}>${esc(`${x.icon || ''} ${x.label}`)}${x.on ? '' : '（沒開時間・排班表）'}</option>`).join('')}
      </select>${r.source && !src ? '<span class="text-sm font-semibold text-amber-800">⚠ 找不到這個表（可能刪掉了）</span>' : ''}`,
  }[type]?.() || '';
  return `<span class="flex flex-wrap items-center gap-2">${body}</span>`;
}
/** 📊 超過單位上限：上限在組織圖設定 */
const quotaCondNote = () => `<span class="text-sm text-slate-700">各單位的上限在「🗺️ 組織圖」設定</span>${editorCtx.caps?.editUnits && editorCtx.draft?.id ? jumpLink('前往設定上限', "App.jumpTo('units')") : ''}`;
/** 條件用到 ⏱️ 時間規則：時間怎麼算（哪一天、同一個什麼）寫一行，可以點去改 */
function timeSetupLine() {
  const draft = editorCtx.draft || {};
  const c = draft.conflict;
  if (!conflictOn(c)) return `<p class="mt-2 text-sm font-semibold text-amber-800">⚠ 要先選哪個欄位是日期 <button type="button" onclick="App.wfOpenBlock('conflict')" class="underline">⚙️ 設定時間・排班表</button></p>`;
  const base = describeConflict({ ...c, rules: [] }, draft.fields || []);
  return `<p class="mt-2 text-sm text-slate-700">⏱️ 時間怎麼算：${esc(base)} <button type="button" onclick="App.wfOpenBlock('conflict')" class="min-h-[36px] px-1 font-semibold text-blue-800 underline">⚙️ 修改</button></p>`;
}

/** 「不符合…」的說明：同一組前面的條件 */
const notText = (conds) => (conds.length ? `不符合：${conds.map((w) => condText(w)).join('；也不符合：')}` : '上面的條件都不符合');
/** 加步驟的小按鈕（＋📣 ＋✅ …）：onclick(type) */
const miniAdds = (onclick, label) => ELSE_TASKS.map((type) => `<button type="button" onclick="${onclick(type)}" title="${esc(label)}加「${STEP_TYPES[type].name}」"
  class="min-h-[40px] px-2 rounded-lg border-2 border-dashed ${STEP_TYPES[type].chip} text-sm font-bold">＋${STEP_TYPES[type].icon}<span class="hidden sm:inline"> ${esc(STEP_TYPES[type].name)}</span></button>`).join('');

/**
 * 🔀「不符合時怎麼走」（排外）：箭頭有條件就一定要決定
 *   第 si 個階段（有條件）：下一個階段是「否則」＝走那裡；'skip'＝直接往下走；還沒決定＝黃色提醒
 */
function elseChoiceBox(si) {
  const stages = editorCtx.draft?.stages || [];
  const state = stageElse(stages, si);
  if (!state) return '';
  if (state === 'skip' && onlyReject(stages[si])) return '<p class="mt-2 text-sm text-slate-700">↪ 不符合就不駁回，繼續往下走。</p>';
  const not = notText(groupConds(stages, si));
  if (state === 'branch') {
    const nx = stages[si + 1];
    return `<div class="mt-2 rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-2">
      <p class="font-bold text-amber-900">↪ 否則（${esc(not)}）：走第 ${si + 2} 階段 ${esc(nx.tasks.map((t) => `「${t.label || '未命名'}」`).join('、'))}</p>
      <p class="text-sm text-slate-700">符合的走這一條、不符合的走「否則」那一條，兩條只會走一條。要改「否則」做什麼，點那一階段的步驟；刪掉那些步驟就回到還沒決定。</p></div>`;
  }
  const open = state === 'open';
  return `<div class="mt-2 rounded-lg border-2 ${open ? 'border-dashed border-amber-500 bg-amber-50' : 'border-slate-300 bg-white'} px-3 py-2" data-else-box="${si}">
    <p class="font-bold ${open ? 'text-amber-900' : 'text-slate-800'}">↪ 否則（${esc(not)}）怎麼走？${open ? ' <span class="text-sm">⚠ 還沒決定</span>' : ''}</p>
    <p class="text-sm text-slate-700 mb-2">有條件就要想好另一條路：例如「核准了」走採購，那「沒核准」呢？</p>
    <div class="flex flex-wrap items-center gap-1">
      <span class="text-sm font-semibold">加「否則」要做的步驟：</span>${miniAdds((type) => `App.wfElseAdd(${si}, '${type}')`, '否則')}
    </div>
    <div class="mt-2 flex flex-wrap gap-2">
      <button type="button" onclick="App.wfElseSkip(${si}, ${open})" aria-pressed="${!open}"
        class="min-h-[44px] px-3 rounded-xl border-2 font-bold ${open ? 'border-slate-400 bg-white hover:bg-slate-100' : 'border-slate-700 bg-slate-700 text-white'}">${open ? '⤵ 不用做什麼，直接往下走' : '✓ 直接往下走（按一下取消）'}</button>
    </div>
  </div>`;
}
/** 同一階段的分岔都不符合時：有「否則」的步驟／都不做／還沒決定 */
function branchElseBox(si) {
  const stage = editorCtx.draft?.stages?.[si];
  const state = taskElse(stage);
  if (!state) return '';
  const conds = stage.tasks.filter((t) => !t.otherwise && t.when?.length).map((t) => t.when);
  const not = notText(conds);
  if (state === 'branch') {
    return `<p class="mt-2 text-sm font-semibold text-amber-900">↳ 否則（${esc(not)}）：做 ${esc(stage.tasks.filter((t) => t.otherwise).map((t) => `「${t.label || '未命名'}」`).join('、'))}</p>`;
  }
  const open = state === 'open';
  return `<div class="mt-2 rounded-lg border-2 ${open ? 'border-dashed border-amber-500 bg-amber-50' : 'border-slate-300 bg-white'} px-3 py-2">
    <p class="font-bold ${open ? 'text-amber-900' : 'text-slate-800'}">↳ 分岔都不符合（${esc(not)}）時？${open ? ' <span class="text-sm">⚠ 還沒決定</span>' : ''}</p>
    <div class="mt-1 flex flex-wrap items-center gap-1"><span class="text-sm font-semibold">加「否則」要做的步驟：</span>${miniAdds((type) => `App.wfBranchElseAdd(${si}, '${type}')`, '否則')}</div>
    <button type="button" onclick="App.wfBranchElseSkip(${si}, ${open})" aria-pressed="${!open}"
      class="mt-2 min-h-[44px] px-3 rounded-xl border-2 font-bold ${open ? 'border-slate-400 bg-white hover:bg-slate-100' : 'border-slate-700 bg-slate-700 text-white'}">${open ? '都不符合就都不做' : '✓ 都不符合就都不做（按一下取消）'}</button>
  </div>`;
}

/** ⚙️ 進階裡的「🔀 條件」一段：標題列寫目前的條件；沒填完的自動打開 */
function condSection(t, si, ti, stage) {
  const stages = editorCtx.draft?.stages || [];
  const rules = stage.tasks.length < 2 ? stage.when || [] : t.when || [];
  const elseOpen = stage.tasks.length < 2 ? stageElse(stages, si) === 'open' : !!t.when?.length && taskElse(stage) === 'open';
  const state = [
    stage.otherwise && '↪ 否則的路',
    stage.tasks.length > 1 && t.otherwise ? '↳ 分岔都不符合才做' : rules.length ? !condUnfinished(rules) && condText(rules) : !stage.otherwise && '沒有（一定會走到）',
  ].filter(Boolean).join('：');
  const unfinished = condUnfinished(rules);
  return advSection(advSecKey(t, si, ti, 'cond'), {
    icon: '🔀', title: '條件',
    state: `${esc(state)}${unfinished ? ' <span class="font-bold text-amber-800">⚠ 條件還沒設定完</span>' : ''}${elseOpen && !unfinished ? ' <span class="font-bold text-amber-800">⚠ 否則怎麼走還沒決定</span>' : ''}`,
    set: rules.length > 0 || !!stage.otherwise || !!t.otherwise,
    force: unfinished || elseOpen,
  }, condEditor(t, si, ti));
}

/** 步驟設定裡的箭頭：只有一個步驟＝進到階段的箭頭；同時好幾個＝分岔到這一步的箭頭（另外可以點進階段的箭頭） */
function condEditor(t, si, ti) {
  const stages = editorCtx.draft?.stages || [];
  const stage = stages[si];
  if (!stage) return '';
  const otherwiseNote = stage.otherwise ? `<p class="mt-2 rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-2 font-bold text-amber-900">↪ 這是「否則」的路：${esc(notText(groupConds(stages, si - 1)))}才走${stage.when?.length ? '，而且還要符合下面的條件' : ''}</p>` : '';
  const rejectHint = '例：🚦 送出時檢查的「🧾 單號重複」「⏱️ 同一個人時間重疊」「➕ 每月累計超過」，或申請內容「天數 > 14」「手機 格式不對」「開始日期 早於 今天＋3 天」。好幾個條件＝全部符合才駁回；要「任一個」就按「或…」。';
  if (stage.tasks.length < 2) {
    return `${otherwiseNote}${condRulesBox({ target: `s:${si}`, rules: stage.when || [], si, title: t.type === 'REJECT' ? '什麼時候駁回（條件）' : stage.otherwise ? '否則如果…（可以不設：不設＝上面不符合就走這裡）' : '前面的箭頭：只在符合時才走到這一步', hint: t.type === 'REJECT' ? rejectHint : '條件寫在流程圖上「進到這一步的箭頭」上（也可以把「🔀 條件」拖到箭頭上）。' })}
      ${elseChoiceBox(si)}`;
  }
  if (t.otherwise) {
    return `${otherwiseNote}<div class="mt-2 rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-2">
      <p class="font-bold text-amber-900">↳ 否則：同一階段的分岔都不符合時才做這一步</p>
      <p class="text-sm text-slate-700">${esc(notText(stage.tasks.filter((x) => !x.otherwise && x.when?.length).map((x) => x.when)))}</p>
      <button type="button" onclick="App.wfTaskOtherwise(${si}, ${ti}, false)" class="${SMALL_BTN} mt-2">改成一定會做</button></div>`;
  }
  return `${otherwiseNote}${condRulesBox({ target: `t:${si}:${ti}`, rules: t.when || [], si, title: t.type === 'REJECT' ? '什麼時候駁回（條件）' : '分岔到這一步的箭頭：只在符合時才做這一步', hint: t.type === 'REJECT' ? rejectHint : '這一階段有好幾個步驟同時進行：每一步可以有自己的分岔條件（例如金額大的給院長、小的給主任）。' })}
    ${t.when?.length ? branchElseBox(si) : ''}
    ${stage.when?.length ? `<p class="mt-1 text-sm text-fuchsia-900">進到這一階段的箭頭也有條件：${esc(condText(stage.when))} <button type="button" onclick="App.wfOpenBlock('arrow', ${si})" class="underline font-semibold">修改</button></p>` : ''}`;
}

/** ⏰ 期限可以由哪些步驟的人定：前面階段的審核、處理、確認（要有代碼） */
const setterTasks = (si) => (editorCtx.draft?.stages || []).slice(0, si).flatMap((st) => st.tasks || []).filter((x) => x.id && FILL_TASK_TYPES.includes(x.type));
/** 逾時的說明（期限由前面的人定時加一句）；好幾段就每一段都寫 */
function timeoutText(t, users = []) {
  const to = t.timeout;
  if (!to) return '';
  const names = { ...namesOf(users), ...orgNames(editorCtx.org), ...fieldNames(editorCtx.draft?.fields) };
  const labelOf = (slot) => slotLabel(slot, names);
  const setter = to.set_by ? allStageTasks(editorCtx.draft?.stages || []).find((x) => x.id === to.set_by) : null;
  const all = describeTimeouts(to, t.type, { labelOf });
  return setter ? `期限由「${setter.label || '未命名'}」的人定（預設：${all}）` : all;
}

/** ⏰ 逾時：放太久沒人處理時怎麼辦；可以好幾段（3 天提醒 → 7 天轉代理人 → 14 天通知主管） */
function timeoutEditor(t, si, ti, users) {
  if (!TIMEOUT_TYPES.includes(t.type)) return '';
  const p = `stages.${si}.tasks.${ti}.timeout`;
  const to = t.timeout;
  const sel = 'min-h-[44px] rounded-xl border-2 border-slate-400 bg-white px-2';
  const key = advSecKey(t, si, ti, 'timeout');
  if (!to) {
    return advSection(key, { icon: '⏰', title: '逾時', state: '沒設定（放太久沒人處理時提醒、轉人…）' }, `
      <div class="flex flex-wrap items-center gap-2">
        <span class="flex-1 min-w-[12rem] text-sm text-slate-600">放太久沒人處理時，再提醒、轉給別人、通知主管或自動通過。也可以把上面的「⏰ 逾時」拖到步驟上。</span>
        <button type="button" onclick="App.wfTimeoutSet(${si}, ${ti})" class="${SMALL_BTN} border-orange-600 text-orange-800">＋ 設定逾時</button>
      </div>`);
  }
  const levels = timeoutLevels(to);
  const last = levels[levels.length - 1];
  const ended = TIMEOUT_ENDS.includes(last?.action);
  const verb = { APPROVE: '審核', CONFIRM: '確認' }[t.type] || '處理';
  // 一段：第幾天、怎麼處理、通知／轉給誰（自動通過、駁回會結束這一步：只有最後一段可以選）
  const row = (lv, k) => {
    const lp = k ? `${p}.then.${k - 1}` : p;
    const isLast = k === levels.length - 1;
    const acts = Object.entries(TIMEOUT_ACTIONS).filter(([key, a]) => a.types.includes(t.type) && (isLast || !TIMEOUT_ENDS.includes(key) || lv.action === key));
    return `
      <li class="rounded-lg ${levels.length > 1 ? 'border-2 border-orange-200 bg-white p-2' : ''}">
        <div class="flex flex-wrap items-center gap-2">
          ${levels.length > 1 ? `<span class="font-bold text-orange-900">第 ${k + 1} 段</span>` : ''}
          <input type="number" inputmode="numeric" min="1" aria-label="第 ${k + 1} 段：多久" value="${esc(lv.after ?? 3)}" class="${sel} w-24" oninput="App.wfSet('${lp}.after', Number(this.value))" onchange="App.renderEditor()">
          <select aria-label="第 ${k + 1} 段：單位" class="${sel}" onchange="App.wfSet('${lp}.unit', this.value, true)">${Object.entries(TIMEOUT_UNITS).map(([key, n]) => `<option value="${key}" ${lv.unit === key ? 'selected' : ''}>${n}</option>`).join('')}</select>
          <span class="font-semibold">${k ? `還沒${verb}就` : `沒人${verb}就`}</span>
          <select aria-label="第 ${k + 1} 段：怎麼處理" class="${sel}" onchange="App.wfSet('${lp}.action', this.value, true)">${acts.map(([key, a]) => `<option value="${key}" ${lv.action === key ? 'selected' : ''}>${key === 'pass' ? PASS_TEXT[t.type] : a.label}</option>`).join('')}</select>
          ${k ? `<button type="button" onclick="App.wfTimeoutRemoveLevel(${si}, ${ti}, ${k})" aria-label="拿掉第 ${k + 1} 段" title="拿掉這一段（可以復原）" class="${SMALL_BTN} border-red-600 text-red-700">✕</button>` : ''}
        </div>
        ${lv.action === 'notify' ? `<p class="font-bold mt-2 mb-1">通知誰</p>${slotPicker({ path: `${lp}.targets`, slots: lv.targets || [], users, allowApplicant: true, allowUnitSupervisor: true, allowAssigneeSupervisor: true, addLabel: '＋ 加入通知對象' })}` : ''}
        ${lv.action === 'reassign' ? `
          <label class="${CHECK} mt-2"><input type="checkbox" class="${CHECKBOX}" ${lv.deputy !== false ? 'checked' : ''} onchange="App.wfSet('${lp}.deputy', this.checked, true)">先轉給負責的人的<b>職務代理人</b>（有設定、正在代理期間的）</label>
          <p class="font-bold mt-2 mb-1">${lv.deputy !== false ? '沒有代理人時，轉給誰' : '轉給誰'}</p>
          ${slotPicker({ path: `${lp}.targets`, slots: lv.targets || [], users, allowApplicant: false, allowUnitSupervisor: true, allowAssigneeSupervisor: true, addLabel: '＋ 加入（例如負責的人的主管）' })}
          <p class="text-sm text-slate-600 mt-1">轉過去之後由他們處理（任何一位）；原本的人會收到「已轉給某某」的通知。</p>` : ''}
        ${['remind', 'notify', 'reassign'].includes(lv.action) ? `<details class="mt-2" ${lv.text ? 'open' : ''}>
          <summary class="cursor-pointer min-h-[40px] flex items-center text-sm font-semibold text-blue-800">💬 自己寫通知的話${lv.text ? `：「${esc(lv.text)}」` : '（選填，沒寫用系統的說法）'}</summary>
          <label class="sr-only" for="to-text-${esc(lp)}">逾時通知的話</label>
          <input id="to-text-${esc(lp)}" value="${esc(lv.text || '')}" maxlength="${TIMEOUT_TEXT_MAX}" placeholder="例：{申請人}的{假別}單已經放 3 天了，請今天看一下" oninput="App.wfSet('${lp}.text', this.value)" class="${INPUT}">
          <p class="text-sm text-slate-600 mt-1">可以放 <b>{申請人}</b>、欄位名稱（例：<b>{開始日期}</b>）、<b>{下週三}</b> 等變數；後面會自動接上這張單的摘要。</p>
        </details>` : ''}
      </li>`;
  };
  const multi = levels.length > 1;
  const unitText = last.unit === 'hour' ? '小時' : '天';
  const addLevel = levels.length >= TIMEOUT_MAX_LEVELS ? ''
    : ended ? `<span class="text-sm text-slate-600">「${esc(last.action === 'pass' ? PASS_TEXT[t.type] : '自動駁回')}」之後這一步就結束了，要再加一段請先改掉它。</span>`
      : `<button type="button" onclick="App.wfTimeoutAddLevel(${si}, ${ti})" class="${SMALL_BTN} border-dashed border-orange-600 text-orange-800">＋ ${multi ? '再加一段' : `還沒${verb}再做下一件事`}<span class="font-normal">（${esc(nextLevelAfter(last.after, last.unit === 'hour' ? 'hour' : 'day'))} ${unitText}${multi ? '通知主管' : '轉給代理人'}，可以改）</span></button>`;
  // 平常只要一段、期限流程固定：「再加一段」「期限由誰定」收在「⚙️ 進階選項」；用了才直接擺出來
  const canSet = !to.set_by && setterTasks(si).length > 0;
  const inside = [!multi && addLevel && `<div class="flex flex-wrap items-center gap-2">${addLevel}</div>`, canSet && deadlineSetterPicker(to, si, p)].filter(Boolean);
  const moreBox = inside.length ? foldBox(`${advKey(t, si, ti)}:to`,
    `<span class="text-sm font-semibold text-blue-800">⚙️ 進階選項：${[!multi && addLevel && `還沒${verb}再轉人、通知主管`, canSet && '讓前面的人定期限'].filter(Boolean).join('、')}</span>`,
    `<div class="space-y-2">${inside.join('')}</div>`, 'mt-2') : '';
  return advSection(key, {
    icon: '⏰', title: '逾時', set: true, force: timeoutSetterLost(t, si),
    state: esc(`${levels.length > 1 ? timeoutShort(to, t.type) : describeTimeout(to, t.type).replace(' → ', '就')}${to.set_by ? '（前面的人可以改期限）' : ''}`),
  }, `
    <div class="rounded-lg border-2 border-orange-500 bg-orange-50 px-3 py-2">
      ${levels.length > 1 || to.set_by ? `<p class="font-bold text-orange-900">${esc(timeoutText(t, users))}</p>` : ''}
      <p class="text-sm text-orange-900 mb-2">${multi ? '每一段都從輪到這一步開始算，一段比一段晚；每一段只處理一次。' : '從輪到這一步開始算，只處理一次。'}後面的箭頭可以用「這一步 逾時了」當條件。</p>
      <ol class="space-y-2">${levels.map(row).join('')}</ol>
      <div class="mt-2 flex flex-wrap items-center gap-2">
        ${multi ? addLevel : ''}
        <button type="button" onclick="App.wfTimeoutClear(${si}, ${ti})" class="${SMALL_BTN} border-red-600 text-red-700">拿掉逾時</button>
      </div>
      ${to.set_by ? deadlineSetterPicker(to, si, p) : ''}
      ${moreBox}
    </div>`);
}

/** 期限由誰定：流程固定，或前面某一步的人按核准／完成時定（上面的時間當預設） */
function deadlineSetterPicker(to, si, p) {
  const list = setterTasks(si);
  const lost = to.set_by && !list.some((x) => x.id === to.set_by);
  const radio = (v, title, hint) => `
    <label class="flex items-start gap-2 min-h-[44px] rounded-lg border-2 ${(to.set_by || '') === v ? 'border-orange-600 bg-white' : 'border-transparent'} px-2 py-1 cursor-pointer">
      <input type="radio" name="${esc(p)}-setby" value="${esc(v)}" ${(to.set_by || '') === v ? 'checked' : ''} onchange="App.wfSet('${p}.set_by', this.value, true)" class="w-5 h-5 mt-0.5 accent-orange-700">
      <span><b>${title}</b><span class="block text-sm text-slate-600">${hint}</span></span></label>`;
  const verb = (x) => ({ APPROVE: '核准', CONFIRM: '確認' }[x.type] || '完成');
  return `
    <fieldset class="mt-2" data-setby>
      <legend class="font-bold text-orange-900">期限由誰定</legend>
      ${radio('', '流程固定', '就是上面的時間，每張單都一樣')}
      ${list.map((x) => radio(x.id, `「${esc(x.label || '未命名')}」的人定`, `他按${verb(x)}時填這一步的期限（上面的時間當預設，也可以選不設期限${timeoutLevels(to).length > 1 ? '；他定的是第 1 段，後面幾段跟著挪一樣多' : ''}）`)).join('')}
      ${list.length ? '' : '<p class="text-sm text-slate-600 px-2">要讓前面的人定期限：這一步前面的階段要有審核、處理或確認。</p>'}
      ${lost ? '<p class="text-sm font-semibold text-red-700 px-2">⚠ 原本定期限的步驟已經不在前面了，請重新選。</p>' : ''}
    </fieldset>`;
}

/** 步驟設定裡的「📦 扣庫存掛在這一步」（不方便拖 📦 時用勾的） */
function deductToggle(t) {
  if (!editorCtx.invEnabled || !t.id || !DEDUCT_TYPES.includes(t.type)) return '';
  const on = t.id === editorCtx.deductTaskId;
  const from = editorCtx.whs.length > 1 ? '申請的品項所在的倉庫' : editorCtx.warehouse ? `「${esc(editorCtx.warehouse.name)}」` : '倉庫';
  const when = { APPROVE: '最後一位核准時', EXECUTE: '按完成時', CONFIRM: '按確認沒問題時' }[t.type];
  const restock = editorCtx.direction === 'in';
  const after = restock ? '數量照單上的；到貨數量不一樣時，先退回補正改數量，或入庫後再盤點調整。'
    : t.type === 'EXECUTE'
      ? '帳上不夠扣會擋下來，請先登記進貨。'
      : '帳上不夠扣不會擋住按的人，會自動多一步「⚠ 補扣帳」交給倉庫管理人員。';
  return `
    <label class="mt-2 flex items-start gap-2 rounded-lg border-2 ${on ? 'bg-blue-100 border-blue-400' : 'bg-white border-dashed border-slate-300'} px-3 py-2 cursor-pointer">
      <input type="checkbox" class="${CHECKBOX} mt-0.5" ${on ? 'checked' : ''} onchange="App.wfSetDeduct(this.checked ? '${esc(t.id)}' : '')">
      <span><b>${restock ? '📥 入庫' : '📦 扣庫存'}掛在這一步</b>${on ? `<span class="block text-blue-900">${when}，系統自動${restock ? `入庫到${from}` : `從${from}扣`}。${after}</span>` : `<span class="block text-sm text-slate-600">勾了就改成這一步完成時${restock ? '入庫' : '扣'}（原本掛的步驟會拿掉）。</span>`}</span>
    </label>`;
}

const addTaskButtons = (onclick, prefix) => `
  <button type="button" onclick="${onclick('NOTIFY')}" class="min-h-[48px] px-3 rounded-xl border-2 border-dashed border-sky-500 bg-white text-sky-900 font-bold hover:bg-sky-50">${prefix}📣 通知</button>
  <button type="button" onclick="${onclick('APPROVE')}" class="min-h-[48px] px-3 rounded-xl border-2 border-dashed border-amber-500 bg-white text-amber-900 font-bold hover:bg-amber-50">${prefix}✅ 審核</button>
  <button type="button" onclick="${onclick('EXECUTE')}" class="min-h-[48px] px-3 rounded-xl border-2 border-dashed border-blue-500 bg-white text-blue-900 font-bold hover:bg-blue-50">${prefix}🛠️ 處理</button>
  <button type="button" onclick="${onclick('CONFIRM')}" class="min-h-[48px] px-3 rounded-xl border-2 border-dashed border-teal-500 bg-white text-teal-900 font-bold hover:bg-teal-50">${prefix}👍 確認</button>
  <button type="button" onclick="${onclick('REGISTER')}" class="min-h-[48px] px-3 rounded-xl border-2 border-dashed border-lime-600 bg-white text-lime-900 font-bold hover:bg-lime-50">${prefix}📒 紀錄歸檔</button>`;

function stageEditor(stage, si, draft, users) {
  const parallel = stage.tasks.length > 1;
  return `
    <li class="rounded-2xl border-2 ${parallel ? 'border-blue-500' : 'border-slate-300'} bg-slate-50 p-3">
      <div class="flex flex-wrap items-center gap-2 mb-2">
        <span class="text-lg font-extrabold">第 ${si + 1} 階段</span>
        ${stage.otherwise ? `<span class="rounded-full bg-amber-100 text-amber-900 px-3 py-0.5 font-bold">↪ 否則（上面不符合才走）</span>` : ''}
        ${parallel ? (rejectBranches(stage) ? `<span class="rounded-full bg-red-100 text-red-900 px-3 py-0.5 font-bold">🚫 ${stage.tasks.length} 個駁回條件（符合任一個就駁回）</span>` : `<span class="rounded-full bg-blue-100 text-blue-900 px-3 py-0.5 font-bold">⇉ ${stage.tasks.length} 個步驟同時進行</span>${needPick(stage, si, { wide: false })}`) : ''}
        <span class="flex-1"></span>
        <button type="button" onclick="App.wfMove('stages', ${si}, -1)" ${si === 0 ? 'disabled' : ''} aria-label="第 ${si + 1} 階段往前" class="${SMALL_BTN}">↑</button>
        <button type="button" onclick="App.wfMove('stages', ${si}, 1)" ${si === draft.stages.length - 1 ? 'disabled' : ''} aria-label="第 ${si + 1} 階段往後" class="${SMALL_BTN}">↓</button>
        <button type="button" onclick="App.wfRemove('stages', ${si})" aria-label="刪除第 ${si + 1} 階段" class="${SMALL_BTN} border-red-600 text-red-700 hover:bg-red-50">刪除階段</button>
      </div>
      <div class="grid gap-3 ${parallel ? 'xl:grid-cols-2' : ''}">
        ${stage.tasks.map((t, ti) => taskEditor(t, si, ti, stage, users)).join('')}
      </div>
      ${(() => { // 審核被駁回：⛔ 流程結束（有「駁回時」的路就寫改走哪裡）
        const list = stage.tasks.filter((t) => t.type === 'APPROVE').map((t) => {
          const to = rejectExit(draft.stages, si, t.id);
          return `<span class="inline-flex flex-wrap items-center gap-1 ${to ? 'text-amber-900' : 'text-red-900'}">「${esc(t.label || '未命名')}」${esc(t.reject_text || '駁回')} <span aria-hidden="true">→</span>${to ? `改走第 ${to.si + 1} 階段` : UI.flowEnd()}</span>`;
        });
        return list.length ? `<p class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold">${list.join('')}</p>` : '';
      })()}
      <div class="flex flex-wrap items-center gap-2 mt-3">
        <span class="text-slate-700 font-semibold">在此階段加入「同時進行」的步驟：</span>
        ${addTaskButtons((type) => `App.wfAddTask(${si}, '${type}')`, '＋ ')}
      </div>
    </li>`;
}

/* ======================================================================
 * 編輯器
 * 文字輸入只更新草稿（不重繪，避免打字中斷）；新增 / 刪除 / 移動 / 換類型才重繪
 * ====================================================================== */
/** 領用一律一張單可以領好幾樣：數量在品項清單的每一行裡，不用另外選數量欄位 */
const qtyInLines = () => `
          <div>
            <span class="block font-bold mb-1">數量</span>
            <p class="min-h-[44px] flex items-center text-slate-700">一張單可以選好幾樣，每一樣各自填</p>
          </div>`;

function itemFieldWarn(selects) {
  return selects.length ? '' : '<p class="text-red-700 font-semibold mt-1">需要一個「品項清單」（或下拉選單）欄位當品項。</p>';
}

/** 數量管控：哪個欄位是品項、哪個是數量；上限在「組織圖」的清單（單位與上限）設定 */
function quotaEditor(draft) {
  const q = draft.quota;
  const selects = draft.fields.filter((f) => ITEM_TYPES.includes(f.type));

  const opt = (f, cur) => `<option value="${esc(f.key)}" ${cur === f.key ? 'selected' : ''}>${esc(f.label || '（未命名欄位）')}</option>`;
  return `
    <section class="${BOX} mb-4" aria-labelledby="h-quota">
      <h3 id="h-quota" class="font-extrabold text-lg mb-1">📊 數量管控（單位領用上限）</h3>
      <p class="text-slate-700 mb-2">開啟後，會依申請人所屬單位的上限檢查。各單位的上限在「🗺️ 組織圖」的「📋 清單」設定。<b>超過上限時怎麼走畫在流程圖上</b>：預設「🔀 📊 超過單位上限 → ✅ 超量審核（單位主管）」，要寫需求說明、審核結果永久記錄；也可以改成 🚫 駁回。</p>
      <div class="flex flex-wrap items-center gap-3">${onOffSwitch(q.enabled, `App.wfQuotaOn(${!q.enabled})`, '數量管控')}<span class="font-semibold">此流程要管控領用數量</span></div>
      ${q.enabled ? `<p class="mt-2 rounded-lg border-2 border-fuchsia-400 bg-fuchsia-50 px-3 py-2 text-fuchsia-950">🔀 超過上限時：${esc(quotaFlowText(draft))}</p>` : ''}
      ${q.enabled && editorCtx.caps.editUnits ? `<div class="mt-1 flex flex-wrap items-center gap-2">${draft.id
        ? jumpLink('前往設定各單位上限', "App.jumpTo('units')")
        : '<span class="text-sm text-slate-600">先儲存這個流程，才能到「🗺️ 組織圖」的「📋 清單」設定各單位的上限。</span>'}</div>` : ''}
      ${q.enabled ? `
        <div class="grid gap-3 sm:grid-cols-2 mt-2">
          <div>
            <label for="wf-q-item" class="block font-bold mb-1">品項欄位</label>
            <select id="wf-q-item" class="${INPUT}" onchange="App.wfSet('quota.item_field', this.value)">
              <option value="">請選擇…</option>${selects.map((f) => opt(f, q.item_field)).join('')}
            </select>
          </div>
          ${qtyInLines()}
        </div>
        ${itemFieldWarn(selects)}
        <div class="mt-3">
          <label for="wf-q-reason" class="block font-bold mb-1">超量時，用哪個欄位當「需求說明」</label>
          <select id="wf-q-reason" class="${INPUT}" onchange="App.wfSet('quota.reason_field', this.value, true)">
            <option value="" ${q.reason_field ? '' : 'selected'}>另外顯示一個「額外需求說明」欄</option>
            ${draft.fields.filter((f) => f.type === 'textarea').map((f) => `<option value="${esc(f.key)}" ${q.reason_field === f.key ? 'selected' : ''}>${esc(f.label || '（未命名欄位）')}（平常選填，超量時自動變必填）</option>`).join('')}
          </select>
          <p class="text-sm text-slate-600 mt-1">例如選「用途」：平常可以不填，超過單位上限時就必須填，並當作給主管看的需求說明。申請單位不用另外做欄位，會依申請人帳號自動帶入。</p>
        </div>` : ''}
    </section>`;
}

/** 流程圖上「📊 超過單位上限」接到哪（沒有＝照常走，只標超量） */
function quotaFlowText(draft) {
  const list = flowChecks(draft.stages || [], { scope: scopeOf(draft) }).filter((x) => x.rule.field === QUOTA_FIELD);
  if (!list.length) return '流程圖上沒有寫，照常走（單上標「超量」）。要主管先審：在流程最前面的箭頭加「📊 超過單位上限」→ 審核';
  return list.map((x) => (x.reject ? (x.early ? '🚫 不能送出' : '🚫 駁回') : `先走「${x.to.join('、')}」`)).join('；');
}
/** 🗓️ 時間・排班表（請假、借用、值班…）：設定畫面跟登記表共用（conflict-settings.js）；規則寫在流程圖的 🔀 條件上 */
function conflictEditor(draft) {
  return `<section class="${BOX} mb-4" aria-label="時間・排班表">${conflictSettings({ ns: 'wf', c: draft.conflict, fields: draft.fields || [], extra: ['@applicant'], sources: editorCtx.caps?.cfSources || [], flow: flowTimeList(draft) })}</section>`;
}
/** 流程圖上的時間規則（給 🗓️ 時間設定畫面列出來，點了去改那條箭頭）：[{ text, to, reject, open }] */
function flowTimeList(draft) {
  return flowChecks(draft.stages || [], { scope: scopeOf(draft) }).filter((x) => isTimeRule(x.rule.field)).map((x) => ({
    text: x.text, reject: x.reject, early: x.early, to: x.to.join('、'),
    open: x.ti === undefined ? `App.wfOpenBlock('arrow', ${x.si})` : `App.wfOpenBlock('task', ${x.si}, ${x.ti})`,
  }));
}

/** 所選倉庫的狀況：管理人員、品項數；缺什麼就給連結 */
function warehouseInfo(wh) {
  if (!wh) return editorCtx.caps.addWarehouse ? '<p class="text-sm text-slate-600 mt-1">清單裡沒有合適的倉庫？按「＋ 新增倉庫」，建好會自動選上，不會離開這個畫面。</p>' : '';
  const { caps } = editorCtx;
  const managers = wh.managerNames?.length ? esc(wh.managerNames.join('、')) : '<span class="font-semibold text-amber-800">尚未設定</span>';
  return `
    <div class="mt-2 rounded-xl border-2 border-slate-200 bg-slate-50 p-3 space-y-2">
      <div class="flex flex-wrap items-center gap-2">
        <span class="flex-1 min-w-[200px]">${esc(wh.icon)} <b>${esc(wh.name)}</b>・管理人員：${managers}</span>
        ${caps.editAccess ? setLink('誰可以管理／查看', `App.wfWarehouseAccess('${esc(wh.id)}')`) : ''}
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span class="flex-1 min-w-[200px] ${wh.itemCount ? '' : 'font-semibold text-amber-800'}">${wh.itemCount ? `目前 ${wh.itemCount} 個品項，會自動成為申請選項` : '⚠ 這個倉庫還沒有品項，同仁會沒有東西可以選'}</span>
        ${wh.canManage ? jumpLink(wh.itemCount ? '前往這個倉庫' : '前往新增品項', `App.jumpTo('inventory', { warehouseId: '${esc(wh.id)}', tab: '${wh.itemCount ? 'stock' : 'items'}' })`) : ''}
      </div>
    </div>`;
}

/** 庫存連動：從哪些倉庫領（可以好幾個，流程都一樣）、哪個步驟完成時扣庫存 */
function inventoryEditor(draft, warehouses) {
  const inv = draft.inventory;
  const picked = warehouseIdsOf(inv);
  const whOptions = warehouses.filter((w) => w.active || picked.includes(w.id));
  const selects = draft.fields.filter((f) => ITEM_TYPES.includes(f.type));
  const hosts = deductCandidates(draft);
  const opt = (value, label, cur) => `<option value="${esc(value)}" ${cur === value ? 'selected' : ''}>${esc(label)}</option>`;
  return `
    <section class="${BOX} mb-4" aria-labelledby="h-inv">
      <h3 id="h-inv" class="font-extrabold text-lg mb-1">📦 庫存連動</h3>
      <p class="text-slate-700 mb-2">開啟後，品項欄位的選項會自動等於所選倉庫的品項。扣庫存（或入庫）<b>不用另外一個步驟</b>：掛在某一步下面（例如申請人「確認已領到」），那一步完成時系統自動處理。</p>
      <div class="flex flex-wrap items-center gap-3">${onOffSwitch(inv.enabled, `App.wfSet('inventory.enabled', ${!inv.enabled}, true)`, '庫存連動')}<span class="font-semibold">此流程會動到庫存</span></div>
      ${inv.enabled ? `
        <fieldset class="mt-2">
          <legend class="block font-bold mb-1">這是</legend>
          <div class="grid gap-2 sm:grid-cols-2">
            ${[['out', '📦 領用', '完成時從倉庫扣；不能超過剩餘可領，可以設單位額度'], ['in', '🛒 補貨／請購', '完成時入庫（例如核准後倉庫管理人員「到貨入庫」）；數量不受庫存限制']].map(([v, l, d]) => `
              <label class="flex items-start gap-2 rounded-xl border-2 ${(inv.direction || 'out') === v ? 'border-blue-600 bg-blue-50' : 'border-slate-300 bg-white'} px-3 py-2 cursor-pointer">
                <input type="radio" name="wf-i-dir" class="w-5 h-5 mt-1" ${(inv.direction || 'out') === v ? 'checked' : ''} onchange="App.wfSet('inventory.direction', '${v}', true)">
                <span><b>${l}</b><span class="block text-sm text-slate-600">${d}</span></span>
              </label>`).join('')}
          </div>
        </fieldset>
        <fieldset class="mt-2">
          <legend class="block font-bold mb-1">${inv.direction === 'in' ? '補到哪些倉庫' : '從哪些倉庫領'} <span class="font-normal text-slate-600">（可以勾好幾個：流程一樣的就放在同一個業務，同仁申請時依倉庫分組選品項）</span></legend>
          <div class="grid gap-2 sm:grid-cols-2">
            ${whOptions.map((w) => `<label class="${CHECK} rounded-xl border-2 ${picked.includes(w.id) ? 'border-blue-600 bg-blue-50' : 'border-slate-300 bg-white'} px-3 py-2">
              <input type="checkbox" class="${CHECKBOX}" ${picked.includes(w.id) ? 'checked' : ''} onchange="App.wfToggleWarehouse('${esc(w.id)}', this.checked)">
              <span>${esc(w.icon)} ${esc(w.name)}（${w.itemCount} 個品項）${w.active ? '' : '〔已停用〕'}</span>
            </label>`).join('')}
          </div>
          ${whOptions.length ? '' : '<p class="text-slate-700">還沒有倉庫。</p>'}
          ${editorCtx.caps.addWarehouse ? `<div class="mt-2">${addLink('新增倉庫', 'App.wfNewWarehouse()')}</div>` : ''}
          ${picked.length ? editorCtx.whs.map((w) => warehouseInfo(w)).join('') : warehouseInfo(null)}
        </fieldset>
        <div class="grid gap-3 sm:grid-cols-3 mt-2">
          <div>
            <label for="wf-i-item" class="block font-bold mb-1">品項欄位</label>
            <select id="wf-i-item" class="${INPUT}" onchange="App.wfSet('inventory.item_field', this.value, true)">
              <option value="">請選擇…</option>${selects.map((f) => opt(f.key, f.label || '（未命名）', inv.item_field)).join('')}
            </select>
          </div>
          ${qtyInLines()}
          <div>
            <label for="wf-i-task" class="block font-bold mb-1">${stockIcon(inv)} ${stockVerb(inv)}掛在哪一步</label>
            <select id="wf-i-task" class="${INPUT}" onchange="App.wfSetDeduct(this.value)">
              <option value="">請選擇…</option>${hosts.map((t) => opt(t.id, `第 ${t.si + 1} 階段：${STEP_TYPES[t.type].icon} ${t.label || '（未命名）'}（${DEDUCT_WHEN[t.type]}${inv.direction === 'in' ? '入庫' : '扣'}）`, inv.deduct_task_id)).join('')}
            </select>
          </div>
        </div>
        ${itemFieldWarn(selects)}
        ${hosts.length ? '' : '<p class="text-red-700 font-semibold mt-1">流程中需要至少一個「審核」「處理」或「確認」步驟（例如申請人「確認已領到」），扣庫存才有地方掛。</p>'}` : ''}
    </section>`;
}

/** 最後一步：歸檔到哪裡 */
function archiveEditor(draft, users, archives) {
  const a = draft.archive;
  const options = archives.filter((t) => t.active || t.id === a.target_id);
  return `
    <li class="rounded-2xl border-2 p-3 ${STEP_TYPES.ARCHIVE.chip}">
      <p class="text-lg font-extrabold">🗄️ 結束・歷史歸檔（自動，固定在最後）</p>
      <div class="mt-2">
        <label for="wf-archive" class="block font-bold mb-1">歸檔到哪裡？</label>
        <div class="flex flex-wrap gap-2">
          <select id="wf-archive" class="${INPUT} flex-1 min-w-[220px]" onchange="App.wfSet('archive.target_id', this.value, true)">
            <option value="" ${a.target_id ? '' : 'selected'}>請選擇歸檔目標…</option>
            ${options.map((t) => `<option value="${esc(t.id)}" ${a.target_id === t.id ? 'selected' : ''}>${ARCHIVE_KINDS[kindOf(t)].icon} ${esc(t.name)}（${esc(t.code)}）・${esc(kindOf(t) === 'electronic' ? ARCHIVE_KINDS.electronic.label : placesOf(t).join('、') || '未填存放位置')}・${retentionLabel(t.retention_years)}${t.id === DEFAULT_ARCHIVE_TARGET_ID ? '（預設）' : ''}${t.active ? '' : '〔已停用〕'}</option>`).join('')}
          </select>
          ${editorCtx.caps.addArchive ? addLink('新增歸檔目標', 'App.wfNewArchiveTarget()') : ''}
          ${editorCtx.caps.archiveSetup ? jumpLink('⚙️ 歸檔設定', "App.jumpTo('archive-setup')") : ''}
        </div>
        ${(() => {
          const sel = archives.find((t) => t.id === a.target_id);
          if (!sel) return '';
          return kindOf(sel) === 'electronic'
            ? '<p class="mt-1 rounded-lg bg-white/70 px-2 py-1 font-semibold text-green-900">💾 只做電子歸檔：結案後自動存在系統裡，不需要印出紙本；隨時可在「🗄️ 歸檔查詢」找到。</p>'
            : `<p class="mt-1 rounded-lg bg-white/70 px-2 py-1 font-semibold text-amber-900">🗄️ 紙本＋電子：結案後系統會留一份，紙本請放到「${esc(placesOf(sel).join('」「') || '未填存放位置')}」${placesOf(sel).length > 1 ? `（各放一份，共 ${placesOf(sel).length} 份）` : ''}。只要電子檔的話，選「💾 電子歸檔」。</p>`;
        })()}
        <p class="text-sm text-slate-600 mt-1">歸檔時會自動產生歸檔編號（例如 ${esc((archives.find((t) => t.id === a.target_id) || archives[0] || { code: 'WH' }).code)}-${new Date().getFullYear()}-0001）並計算保存期限。要不要印紙本、紙本放哪、每個業務歸到哪，可以在「🗄️ 歸檔設定」用拖曳的方式一次看完、調整。</p>
      </div>
      ${archiveFilesEditor(draft)}
      ${advancedOptions('wf-archive', [a.include_rejected && '駁回的也歸檔', (a.notify || []).length && `歸檔時通知 ${(a.notify || []).length} 個`, a.register_id && '📒 同時登記到登記表'].filter(Boolean), `
        <label class="${CHECK} mt-1"><input type="checkbox" class="${CHECKBOX}" ${a.include_rejected ? 'checked' : ''} onchange="App.wfSet('archive.include_rejected', this.checked)">被駁回的單據也要歸檔</label>
        <p class="font-bold mt-2 mb-1">歸檔時通知（選填，例如檔案保管人）</p>
        ${slotPicker({ path: 'archive.notify', slots: a.notify || [], users, allowApplicant: true, allowUnitSupervisor: true, addLabel: '＋ 加入歸檔通知對象' })}
        ${registerArchive(draft)}`, { hint: '駁回的也歸檔、歸檔時通知、同時登記到登記表' })}
    </li>`;
}

/** 歸檔的附件可以在哪裡附：申請時，或流程裡的審核／處理／確認 */
const attachPlaces = (draft) => [['', '📝 申請時（申請人附）'], ...fillTasks(draft).map((t) => [t.id, `${STEP_TYPES[t.type]?.icon || ''} 「${t.label || '未命名'}」時（經手的人附）`])];

/**
 * 📎 要一起歸檔的附件：每一種一列（名稱、什麼時候附、一定要附嗎、最多幾個）
 *   其實是 type: 'file' 的欄位（申請時填，或 fill_at＝那一步）；在這裡統一設計
 */
function archiveFilesEditor(draft) {
  const list = (draft.fields || []).map((f, i) => ({ f, i })).filter(({ f }) => f.type === 'file');
  const sel = 'min-h-[44px] rounded-xl border-2 border-slate-400 bg-white px-2 max-w-full';
  const places = attachPlaces(draft);
  if (!list.length) { // 還沒有附件：只留一個小按鈕，需要時再加
    return `<div class="mt-3 flex flex-wrap items-center gap-2"><button type="button" onclick="App.wfAddArchiveFile()" class="${SMALL_BTN} border-blue-600 text-blue-800">＋ 📎 附件</button><span class="text-sm text-slate-600">需要報價單、收據、照片時再加</span></div>`;
  }
  return `
    <div class="mt-3 rounded-xl border-2 border-slate-300 bg-white/70 p-2">
      <p class="font-bold">📎 要一起歸檔的附件</p>
      <p class="text-sm text-slate-600 mb-2">例如報價單、收據、現場照片。設定好的才可以附；附的檔案跟著單據歸檔，看得到這張單的人才打得開。也可以把流程圖上 🗄️ 歸檔裡的附件拖到某一步，改成那一步附。</p>
      ${list.length ? `<ul class="space-y-2">${list.map(({ f, i }) => `
        <li class="flex flex-wrap items-center gap-2 rounded-lg border border-slate-300 bg-white p-2">
          <input aria-label="附件名稱" value="${esc(f.label)}" maxlength="20" placeholder="例：報價單" class="${sel} w-36" oninput="App.wfSet('fields.${i}.label', this.value)">
          <select aria-label="什麼時候附" class="${sel}" onchange="App.wfSet('fields.${i}.fill_at', this.value, true)">${places.map(([v, n]) => `<option value="${esc(v)}" ${(f.fill_at || '') === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
          <label class="${CHECK}"><input type="checkbox" class="${CHECKBOX}" ${f.required ? 'checked' : ''} onchange="App.wfSet('fields.${i}.required', this.checked, true)">一定要附</label>
          <label class="inline-flex items-center gap-1 text-sm">最多<input type="number" inputmode="numeric" min="1" max="5" value="${esc(f.maxFiles ?? 5)}" aria-label="最多幾個檔案" class="${sel} w-16" oninput="App.wfSet('fields.${i}.maxFiles', Number(this.value))">個</label>
          <button type="button" onclick="App.wfDeleteBlock('field', ${i})" aria-label="刪除附件「${esc(f.label || '未命名')}」" class="${SMALL_BTN} border-red-600 text-red-700">🗑</button>
        </li>`).join('')}</ul>` : ''}
      <button type="button" onclick="App.wfAddArchiveFile()" class="mt-2 ${SMALL_BTN} border-blue-600 text-blue-800">＋ 加一種附件</button>
    </div>`;
}

/**
 * 📒 同時登記到登記表（也是一種歸檔）：選一個登記表，每個欄位從單據的哪裡帶入
 *   沒選的欄位照名稱自動對應（例如登記表的「申請人」→ 單據的申請人）
 */
function registerArchive(draft) {
  const a = draft.archive;
  return `
    <div class="mt-3 rounded-xl border-2 border-green-300 bg-white/70 p-2 space-y-2">
      ${registerPicker({ path: 'archive', regId: a.register_id, map: a.register_map, draft, optional: true })}
    </div>`;
}

/**
 * 選登記表＋每個欄位從單據的哪裡帶入（歸檔時、流程中的 📒 紀錄歸檔步驟共用）
 * @param {{ path: string, regId: string, map: object, draft: object, optional: boolean }} o path：'archive' 或 'stages.0.tasks.1'
 */
function registerPicker({ path, regId, map: rawMap, draft, optional }) {
  const regs = (editorCtx.registers || []).filter((r) => r.active || r.id === regId);
  const reg = regs.find((r) => r.id === regId) || null;
  const caps = editorCtx.caps;
  const links = `${caps.addRegister ? addLink('新增登記表', `App.wfNewRegister('${path}')`) : ''}${reg && caps.registers ? jumpLink('看登記表', `App.regJump('${esc(reg.id)}')`) : ''}`;
  if (optional && !regs.length && !caps.addRegister) return '';
  const auto = reg ? autoMap(reg, draft.fields || []) : {};
  const optsOf = (f) => sourceOptions(draft.fields || [], f.type === 'file' ? 'file' : '');
  const allOpts = [...sourceOptions(draft.fields || []), ...sourceOptions(draft.fields || [], 'file')];
  const map = rawMap || {};
  const sel = `wf-register-${path.replace(/\./g, '-')}`;
  const labelOf = (v) => allOpts.find((o) => o.v === v)?.label || '';
  const row = (f) => {
    const cur = map[f.key] ?? '';
    return `<tr class="border-t border-green-200">
      <th scope="row" class="py-1 pr-2 text-left font-semibold whitespace-nowrap">${esc(f.label)}${f.required ? '<span class="text-red-700">＊</span>' : ''}</th>
      <td class="py-1"><select aria-label="「${esc(f.label)}」從哪裡帶入" onchange="App.wfRegMap('${path}', '${esc(f.key)}', this.value)" class="w-full min-h-[44px] rounded-xl border-2 border-slate-400 px-2 bg-white">
        <option value="" ${cur === '' ? 'selected' : ''}>${auto[f.key] ? `自動：${esc(labelOf(auto[f.key]))}` : '（不帶入，之後人工補）'}</option>
        ${auto[f.key] ? `<option value="-" ${cur === '-' ? 'selected' : ''}>（不帶入，之後人工補）</option>` : ''}
        ${optsOf(f).map((o) => `<option value="${esc(o.v)}" ${cur === o.v ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
      </select></td></tr>`;
  };
  const missing = reg ? reg.fields.filter((f) => f.required && f.type !== 'check' && !(map[f.key] && map[f.key] !== '-') && !(map[f.key] !== '-' && auto[f.key])) : [];
  return `
      <label for="${sel}" class="block font-bold mt-2">${optional ? '📒 同時登記到登記表（選填）' : '登記到哪個登記表'}</label>
      <div class="flex flex-wrap gap-2">
        <select id="${sel}" ${path === 'archive' ? 'data-wf-register' : ''} class="${INPUT} flex-1 min-w-[220px]" onchange="App.wfSet('${path}.register_id', this.value, true)">
          <option value="" ${reg ? '' : 'selected'}>${optional ? '不登記' : '請選擇登記表…'}</option>
          ${regs.map((r) => `<option value="${esc(r.id)}" ${r.id === regId ? 'selected' : ''}>${esc(r.icon || '📒')} ${esc(r.name)}（${r.fields.length} 個欄位）${r.active ? '' : '〔已停用〕'}</option>`).join('')}
        </select>
        ${links}
      </div>
      ${reg ? `
        <p class="text-sm text-slate-700">${optional ? '結案歸檔時' : '走到這一步時'}自動在「${esc(reg.name)}」登記一筆。每個欄位從哪裡帶入：</p>
        <table class="w-full"><tbody>${reg.fields.filter((f) => f.type !== 'calc').map(row).join('')}</tbody></table>
        ${missing.length ? `<p class="text-sm font-semibold text-amber-800">⚠ 必填的「${esc(missing.map((f) => f.label).join('、'))}」沒有帶入：會先登記，標「待補」讓人補上。</p>` : ''}
        ${registerFilesNote(reg, draft, path)}`
        : `<p class="text-sm text-slate-600">${optional ? '例如「鑰匙借用」申請結案後，自動記到「🔑 鑰匙借用登記」。' : '先選登記表，再設定每個欄位從哪裡帶入。'}</p>`}`;
}

/**
 * 📎 附件也一起登記：登記表有附件欄位＝照上面的對應帶過去；沒有＝可以一鍵幫登記表加一個
 *   這個業務還沒收附件 → 只有一個小按鈕，需要時再加
 */
function registerFilesNote(reg, draft, path) {
  const files = (draft.fields || []).filter((f) => f.type === 'file');
  const cols = reg.fields.filter((f) => f.type === 'file');
  const caps = editorCtx.caps;
  const addFile = `<button type="button" onclick="App.wfAddArchiveFile('${path}')" class="${SMALL_BTN} border-blue-600 text-blue-800">＋ 📎 附件</button>`;
  if (!files.length) {
    if (path === 'archive') return ''; // 歸檔方塊上面已經有「＋ 📎 附件」
    return `<div class="flex flex-wrap items-center gap-2"><span class="text-sm text-slate-600">要連附件一起登記？</span>${addFile}</div>`;
  }
  if (cols.length) {
    const names = cols.map((c) => c.label);
    return `<div class="flex flex-wrap items-center gap-2"><span class="text-sm font-semibold text-green-800">📎 附件會一起登記到「${esc(names.join('」「'))}」（同一個檔案，不另存一份）</span>${path === 'archive' ? '' : addFile}</div>`;
  }
  return `<div class="rounded-lg border-2 border-amber-400 bg-amber-50 p-2 text-sm">
      <p class="font-semibold text-amber-900">📎 「${esc(reg.name)}」沒有附件欄位：單據的附件（${esc(files.map((f) => f.label).join('、'))}）不會一起登記。</p>
      <div class="mt-1 flex flex-wrap gap-2">${caps.addRegister ? `<button type="button" onclick="App.wfRegAddFileCol('${path}')" class="${SMALL_BTN} border-green-700 text-green-800">＋ 幫登記表加「📎 附件」欄位</button>` : ''}${caps.registers ? jumpLink('看登記表', `App.regJump('${esc(reg.id)}')`) : ''}</div>
    </div>`;
}

/** 儲存時一併發布公告 */
function announceEditor(isNewFlow, announce) {
  return `
    <section class="${BOX} mb-4 border-blue-300" aria-labelledby="h-announce">
      <h3 id="h-announce" class="font-extrabold text-lg mb-1">📢 發布公告</h3>
      <div class="flex flex-wrap items-center gap-3">${onOffSwitch(announce.enabled, `App.wfAnnounce('enabled', ${!announce.enabled}, true)`, '發布公告')}
        <span class="font-semibold">${isNewFlow ? '儲存後自動在首頁發布「🆕 新業務上線」公告' : '儲存後在首頁發布「🔄 業務異動」公告'}</span></div>
      <label for="wf-ann-msg" class="block font-bold mt-2 mb-1">${isNewFlow ? '補充說明（選填）' : '這次改了什麼（選填）'}</label>
      <textarea id="wf-ann-msg" rows="2" maxlength="300" class="${INPUT} py-2" placeholder="${isNewFlow ? '例：每週二、四開放預約' : '例：新增「用途」欄位，審核改由保健組主任負責'}" oninput="App.wfAnnounce('message', this.value)">${esc(announce.message || '')}</textarea>
      <p class="text-sm text-slate-600 mt-1">公告會出現在所有人的首頁；只有流程是「啟用中」時才會發布。</p>
    </section>`;
}

/** 找不到要指定的人或職稱 → 原地新增人員 */
const newPersonHint = () => (editorCtx.caps.addUser
  ? `<div class="flex flex-wrap items-center gap-2 mt-1"><span class="text-sm text-slate-600">找不到要指定的人或職稱？</span>${addLink('新增人員', 'App.wfNewUser()')}</div>`
  : '');

/**
 * @param {object} p
 * @param {object} [p.caps] 能用哪些連結：addWarehouse、editAccess、addArchive、addUser、editUnits
 */
export function workflowEditorView({ draft, users, units = [], errors = [], archives = [], registers = [], categories = [], warehouses = [], caps = {}, org = null, announce = { enabled: false, message: '' }, tplOpen = false }) {
  const isNewFlow = !draft.id;
  setEditorCtx({ draft, warehouses, caps, org, registers, users, units });
  return `
    <div id="wf-editor" data-mode="detail">
      ${editorHead(draft, 'detail', tplOpen)}

      ${errors.length ? `
        <div role="alert" class="rounded-2xl border-2 border-red-600 bg-red-50 p-4 mb-4">
          <p class="font-bold text-red-800">請修正以下問題：</p>
          <ul class="list-disc pl-6 text-red-800">${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
        </div>` : ''}
      ${isNewFlow ? '' : '<p class="rounded-xl border-2 border-blue-300 bg-blue-50 p-3 mb-4">修改只套用到之後送出的新單據；進行中的單據會照原本的流程跑完。</p>'}

      ${basicSection(draft, users, categories)}

      <section class="${BOX} mb-4" aria-labelledby="h-fields">
        <h3 id="h-fields" class="font-extrabold text-lg mb-3">② 表單欄位</h3>
        <ol class="space-y-3">${draft.fields.map((f, i) => fieldEditor(f, i, draft)).join('')}</ol>
        <div class="mt-3">${groupPicker({ id: 'wf-add-field', label: '＋ 新增欄位（選種類）', close: true, groups: fieldTypeGroups(Object.entries(FIELD_TYPES)), pick: (t) => `App.wfAddField(${JSON.stringify(t)})` })}</div>
      </section>

      ${quotaEditor(draft)}
      ${inventoryEditor(draft, warehouses)}
      ${conflictEditor(draft)}

      <section class="${BOX} mb-4" aria-labelledby="h-steps">
        <h3 id="h-steps" class="font-extrabold text-lg mb-1">③ 流程：階段、審核人與通知人</h3>
        <p class="text-slate-700 mb-1">階段由上往下執行；<b>同一階段裡的步驟會同時進行</b>，全部完成才進下一階段。不需要通知就不要加「通知」步驟。</p>
        <div class="mb-3">${newPersonHint()}</div>
        <ol class="space-y-3">
          <li class="rounded-xl border-2 p-3 ${STEP_TYPES.FORM.chip}"><span class="font-bold">📝 開始・填寫申請</span>（申請人送出表單）</li>
          ${draft.stages.map((stage, si) => stageEditor(stage, si, draft, users)).join('')}
          <li class="rounded-2xl border-2 border-dashed border-slate-400 p-3">
            <span class="font-semibold text-slate-700 mr-2">＋ 新增一個階段：</span>
            ${addTaskButtons((type) => `App.wfAddStage('${type}')`, '')}
          </li>
          ${archiveEditor(draft, users, archives)}
        </ol>
      </section>

      <section class="${BOX} mb-4">
        <h3 class="font-extrabold text-lg mb-2">預覽</h3>
        <div class="flex flex-wrap items-center gap-1.5">${flowPreview(draft)}</div>
      </section>

      ${announceEditor(isNewFlow, announce)}

      <div class="sticky bottom-0 -mx-4 px-4 py-3 bg-slate-100/95 border-t-2 border-slate-300 flex gap-3">
        <button type="button" onclick="App.wfCancel()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">取消</button>
        <button type="button" onclick="App.wfSave(true)" class="flex-1 min-h-[52px] rounded-xl border-2 border-blue-600 bg-white text-blue-800 font-bold hover:bg-blue-50">先存草稿</button>
        <button type="button" onclick="App.wfSave()" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">儲存流程</button>
      </div>
    </div>`;
}


/* ======================================================================
 * 共用：基本資料、編輯器狀態、上方切換
 * ====================================================================== */
function basicSection(draft, users, categories = []) {
  const isNewFlow = !draft.id;
  const everyone = (draft.start_by || []).includes(EVERYONE);
  return `
    <section class="${BOX} mb-4" aria-labelledby="h-basic">
        <h3 id="h-basic" class="font-extrabold text-lg mb-3">① 基本資料</h3>
        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label for="wf-name" class="block font-bold mb-1">流程名稱</label>
            <input id="wf-name" value="${esc(draft.name)}" maxlength="20" placeholder="例：交通車預約" class="${INPUT}" oninput="App.wfSet('name', this.value)">
          </div>
          <div>
            <label for="wf-prefix" class="block font-bold mb-1">單號前綴（2–4 個英文字母）</label>
            ${isNewFlow
              ? `<input id="wf-prefix" value="${esc(draft.prefix)}" maxlength="4" autocapitalize="characters" placeholder="例：CAR" class="${INPUT} font-mono uppercase" oninput="App.wfSet('prefix', this.value.toUpperCase())">`
              : `<p id="wf-prefix" class="min-h-[48px] flex items-center font-mono font-bold">${esc(draft.prefix)}<span class="ml-2 font-sans font-normal text-slate-600">（建立後不可修改）</span></p>`}
          </div>
          <div>
            <label for="wf-cat" class="block font-bold mb-1">分類（申請頁用來分組）</label>
            <input id="wf-cat" value="${esc(draft.category || '')}" maxlength="10" list="wf-cat-list" placeholder="例：物品領用" class="${INPUT}" oninput="App.wfSet('category', this.value)">
            <datalist id="wf-cat-list">${categories.map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>
          </div>
          <div>
            <label for="wf-desc" class="block font-bold mb-1">說明（選填）</label>
            <input id="wf-desc" value="${esc(draft.desc || '')}" maxlength="60" placeholder="例：外出就醫、活動用車預約" class="${INPUT}" oninput="App.wfSet('desc', this.value)">
          </div>
          <div class="sm:col-span-2">
            <span class="block font-bold mb-1">圖示</span>
            <div class="flex flex-wrap items-center gap-2">
              <span class="w-14 h-14 rounded-xl border-2 border-blue-600 text-3xl flex items-center justify-center" aria-label="目前圖示">${esc(draft.icon)}</span>
              ${ICONS.map((ic) => `<button type="button" onclick="App.wfSet('icon', '${ic}', true)" aria-label="使用圖示 ${ic}"
                class="w-12 h-12 rounded-xl border-2 ${draft.icon === ic ? 'border-blue-600 bg-blue-50' : 'border-slate-300 hover:bg-slate-100'} text-2xl">${ic}</button>`).join('')}
            </div>
          </div>
        </div>
        <!-- 誰可以申請：跟 🔐 資料權限同一個勾選器、同一個設定；勾了就記到草稿（App.wfStartSync） -->
        <details class="group mt-3 rounded-xl border-2 border-slate-200 p-3" ${everyone ? '' : 'open'}>
          <summary class="cursor-pointer min-h-[44px] flex flex-wrap items-center gap-2">
            <span class="font-bold">📝 誰可以申請：</span>
            <span id="wf-start-chips">${slotChips(draft.start_by || [], { ...namesOf(users), ...orgNames(editorCtx.org) }, '（只有系統管理員）')}</span>
            <span class="ml-auto text-sm font-semibold text-blue-800 group-open:hidden" aria-hidden="true">設定 ▾</span>
            <span class="ml-auto text-sm font-semibold text-blue-800 hidden group-open:inline" aria-hidden="true">收起 ▴</span>
          </summary>
          <div class="mt-2" onchange="App.wfStartSync()">
            ${accessPicker('wf-start', draft.start_by || [], { users, org: editorCtx.org, legend: '📝 誰可以申請', hint: START_BY_HINT, allowEveryone: true })}
          </div>
          ${newPersonHint()}
        </details>
      </section>`;
}

function setEditorCtx({ draft, warehouses = [], caps = {}, org = null, registers = [], users = [], units = [] }) {
  editorCtx = {
    org, registers, draft, users, units,
    invEnabled: !!draft.inventory?.enabled, caps, direction: draft.inventory?.direction === 'in' ? 'in' : 'out',
    // 庫存連動勾的倉庫（可以好幾個，依勾的順序）；warehouse = 第一個（只有一個時的說明用）
    whs: warehouseIdsOf(draft.inventory).map((id) => warehouses.find((w) => w.id === id)).filter(Boolean),
    deductTaskId: draft.inventory?.enabled ? draft.inventory.deduct_task_id : null,
  };
  editorCtx.warehouse = editorCtx.whs[0] || null;
}

/**
 * ⬆ 這一步的「申請人的單位主管」「主管的主管」…：可以申請的人裡，哪些單位找不到這一層（組織圖沒設主管、上級單位）
 * @returns {{ level, units, people, total }[]}
 */
function supGaps(t) {
  const { users, units, draft } = editorCtx;
  if (!users?.length || !units?.length || !['APPROVE', 'EXECUTE', 'CONFIRM'].includes(t.type)) return [];
  const slots = (t.assignees || []).filter(isSupervisorSlot);
  if (!slots.length) return [];
  editorCtx.applicants ||= resolveSlots(draft.start_by || [], users, null, editorCtx.org);
  editorCtx.activeIds ||= new Set(users.filter((u) => u.active).map((u) => u.id));
  return slots.map((x) => chainGaps(supLevel(String(x).split(':')[1]), editorCtx.applicants, units, editorCtx.activeIds)).filter((g) => g.people);
}
const gapOpts = (t, short = false) => ({ shared: (t.assignees || []).length > 1, short });
/** 步驟設定裡：⚠ 哪些單位找不到主管＋前往組織圖 */
const supGapNote = (t) => {
  const gaps = supGaps(t);
  return gaps.length ? `<div role="note" class="mt-1 rounded-xl border-2 border-amber-500 bg-amber-50 px-3 py-2 text-sm text-amber-950 flex flex-wrap items-center gap-2">
    <span class="flex-1 min-w-[200px] font-semibold">${gaps.map((g) => `⚠ ${esc(chainGapText(g, t.type, gapOpts(t)))}`).join('<br>')}</span>
    ${editorCtx.caps.editUnits ? jumpLink('前往組織圖設定', "App.jumpTo('units')") : '<span>請管理員到「🗺️ 組織圖」設定</span>'}</div>` : '';
};

/** 上方：返回、標題、顯示方式切換（方塊／詳細）、📐 模板 */
/** 有條件分岔（箭頭上的條件、同一階段的分岔、否則） */
export const hasBranches = (draft) => (draft?.stages || []).some((st) => st.when?.length || st.otherwise || st.tasks.some((t) => t.when?.length || t.otherwise));
function editorHead(draft, mode, tplOpen = false) {
  const tab = (m, label, hint) => `<button type="button" onclick="App.wfSetMode('${m}')" aria-pressed="${mode === m}" title="${hint}"
    class="min-h-[44px] px-3 rounded-xl border-2 font-bold ${mode === m ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300 hover:bg-slate-100'}">${label}</button>`;
  return `
    <div class="flex flex-wrap items-center gap-3 mb-4">
      <button type="button" onclick="App.wfCancel()" class="${SMALL_BTN}">← 返回</button>
      <h2 class="flex-1 min-w-[160px] text-xl font-extrabold">${draft.id ? `編輯流程：${esc(draft.name)}` : '新增流程'}${draft.incomplete?.length ? ' <span class="rounded-md bg-amber-100 px-2 py-0.5 text-sm font-bold text-amber-900">📝 草稿</span>' : ''}</h2>
      <div class="flex flex-wrap gap-2">
        <div role="group" aria-label="顯示方式" class="flex gap-2">
          ${tab('blocks', '🧩 方塊', '先拉出大概，再點每個方塊設定')}
          ${tab('detail', '📝 詳細', '全部設定一次展開')}
          ${hasBranches(draft) || mode === 'tree' ? tab('tree', '🌳 樹狀', '有條件分岔時：由上往下畫成樹，看得出每條路走到哪') : ''}
        </div>
        <button type="button" onclick="App.wfTemplates()" aria-pressed="${tplOpen}" title="叫出模板放在旁邊：整段插入，或拿來當基底"
          class="min-h-[44px] px-3 rounded-xl border-2 font-bold ${tplOpen ? 'lg:bg-violet-700 lg:text-white' : ''} border-violet-600 bg-white text-violet-800 hover:bg-violet-50">📐 模板</button>
        <button type="button" onclick="App.saveAsTemplate()" title="把現在的流程存成模板，之後可以拿來用" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-300 bg-white font-bold hover:bg-slate-100">💾 存成模板</button>
        ${draft.id ? `<button type="button" onclick="App.deleteThing('workflow', '${esc(draft.id)}')" title="刪除這個申請業務（之後可以在流程設定最下面恢復）" class="min-h-[44px] px-3 rounded-xl border-2 border-red-600 bg-white text-red-700 font-bold hover:bg-red-50">🗑 刪除</button>` : ''}
      </div>
    </div>
    ${!draft.id ? `
      <div class="mb-3 rounded-2xl border-2 border-violet-300 bg-violet-50 p-3 flex flex-wrap items-center gap-2 ${tplOpen ? 'lg:hidden' : ''}">
        <span class="flex-1 min-w-[200px]">不想從頭拉？可以<b>一題一題回答</b>，自動拉好方塊；或拿<b>模板</b>、<b>現有的流程</b>當基底。</span>
        <button type="button" onclick="App.openWorkflowWizard()" class="min-h-[44px] px-3 rounded-xl bg-blue-700 text-white font-bold hover:bg-blue-800">💬 一題一題問我</button>
        <button type="button" onclick="App.wfTemplates(true)" class="min-h-[44px] px-3 rounded-xl bg-violet-700 text-white font-bold hover:bg-violet-800">📐 看模板</button>
      </div>` : ''}`;
}

/* ======================================================================
 * 🧩 方塊模式（top-down）：先把流程拉出大概，再點每個方塊設定細節
 * ====================================================================== */
const PALETTE_TASKS = ['NOTIFY', 'APPROVE', 'EXECUTE', 'CONFIRM', 'REGISTER', 'SUBFLOW', 'BATCH'];
/** 「否則」可以加的：一般步驟＋🚫 駁回（例：金額 ≤ 1000 給主任，否則駁回） */
const ELSE_TASKS = [...PALETTE_TASKS, 'REJECT'];
const PALETTE_FIELDS = [['text', '🔤 一行文字'], ['textarea', '📝 多行文字'], ['date', '📅 日期'], ['time', '🕒 時間'], ['person', '👤 姓名'], ['unit', '🏢 單位'], ['phone', '📞 電話'], ['stepper', '🔢 數字'], ['check', '☑️ 是／否'], ['select', '🔽 下拉選單'], ['itemlist', '🧺 品項清單'], ['calc', '🧮 計算']];

/** ＋ 加欄位：依種類分類收起來，點開分類才列；裡面的方塊一樣可以拖進下面，或點一下加到最後 */
function fieldPalette() {
  const chipBtn = (type, label) => `<button type="button" draggable="true" data-drag-kind="field" ondragstart="App.wfPaletteDragStart(event, 'field', '${type}')" ondragend="App.wfDragEnd()"
    onclick="App.wfPaletteAdd('field', '${type}')" class="min-h-[44px] px-3 rounded-xl border-2 border-dashed border-blue-500 bg-white font-semibold hover:bg-blue-50 cursor-grab">＋ ${label}</button>`;
  const groups = fieldTypeGroups(PALETTE_FIELDS.map(([k, l]) => [k, l.replace(/^\S+\s/, ''), l.split(' ')[0]]))
    .map((g) => ({ icon: g.icon, label: g.label, count: g.items.length, html: `<div class="flex flex-wrap gap-2 py-1">${g.items.map((x) => chipBtn(x.value, x.label)).join('')}</div>` }));
  return groupPicker({ id: 'wf-palette-field', label: '＋ 加欄位（拖到下面，或點一下加到最後）', groups, small: true });
}

/** 每個方塊還缺什麼（顯示 ⚠；完整檢查仍以 validateWorkflow 為準） */
export function blockIssues(draft) {
  const out = { basic: [], fields: {}, tasks: {}, archive: [], quota: [], inventory: [], conflict: [] };
  if (!String(draft.name || '').trim()) out.basic.push('還沒有名稱');
  if (!draft.id && !/^[A-Z]{2,4}$/.test(String(draft.prefix || ''))) out.basic.push('還沒有單號前綴');
  if (!(draft.start_by || []).length) out.basic.push('還沒設定誰可以申請');
  const autoField = draft.inventory?.enabled ? draft.inventory.item_field : '';
  const taskIds = new Set((draft.stages || []).flatMap((st) => st.tasks.map((t) => t.id)));
  (draft.fields || []).forEach((f, i) => {
    const list = [];
    if (f.fill_at && !taskIds.has(f.fill_at)) list.push('要在哪一步填？那一步不在了');
    if (!String(f.label || '').trim()) list.push('還沒有名稱');
    if (ITEM_TYPES.includes(f.type) && f.key !== autoField && !(f.options || []).length) list.push('還沒有選項');
    if (list.length) out.fields[i] = list;
  });
  (draft.stages || []).forEach((st, si) => st.tasks.forEach((t, ti) => {
    const list = [];
    if (!String(t.label || '').trim()) list.push('還沒有名稱');
    if (t.type === 'NOTIFY' && !(t.targets || []).length) list.push('還沒設定通知誰');
    if (t.type === 'REGISTER' && !t.register_id) list.push('還沒選登記到哪個登記表');
    if (t.type === 'SUBFLOW') { const w = (editorCtx.caps?.flows || []).find((x) => x.id === t.workflow_id); if (!w) list.push('還沒選要開哪一個業務的單'); else if (subflowMissing(t, w.fields).length) list.push(`「${w.name}」有必填的欄位還沒選要帶什麼過去`); }
    if (t.wait_field && !(draft.fields || []).some((f) => f.key === t.wait_field && f.type === 'date' && !f.fill_at)) list.push('要等的日期欄位不在了，請重新選');
    if (!['NOTIFY', 'REGISTER', 'REJECT', 'SUBFLOW', 'BATCH'].includes(t.type) && !(t.assignees || []).length) list.push(`還沒設定${{ APPROVE: '誰審核', CONFIRM: '誰確認' }[t.type] || '誰處理'}`);
    if (t.type === 'REJECT' && !(st.when?.length || t.when?.length || st.otherwise || t.otherwise)) list.push('前面還沒有條件（什麼時候駁回）');
    const opt = condOpt(draft, si);
    if (t.when?.length && cleanWhen(t.when, draft.fields || [], opt).errors.length) list.push('分岔的條件還沒設定完');
    if (si >= 0 && st.when?.length && ti === 0 && cleanWhen(st.when, draft.fields || [], opt).errors.length) list.push('前面箭頭的條件還沒設定完');
    if ((t.when?.length || st.when?.length) && draft.inventory?.enabled && t.id === draft.inventory.deduct_task_id) list.push('扣庫存的步驟前面不能有條件');
    if (t.timeout && cleanTimeout(t.timeout, t.type, (x) => x || []).errors.length) list.push('逾時還沒設定完');
    if (t.timeout?.set_by && !earlierTasks(draft, si).some((x) => x.id === t.timeout.set_by && FILL_TASK_TYPES.includes(x.type))) list.push('逾時：定期限的步驟不在前面了，請重新選');
    if (list.length) out.tasks[`${si}.${ti}`] = list;
  }));
  out.elses = openElses(draft.stages || []);
  if (!draft.archive?.target_id) out.archive.push('還沒選歸檔到哪裡');
  // 數量在品項清單的每一行裡，不用另外的數量欄位
  if (draft.quota?.enabled && !draft.quota.item_field) out.quota.push('還沒選品項欄位');
  if (draft.conflict?.enabled && !draft.conflict.date) out.conflict.push('還沒選哪一天（日期欄位）');
  if (draft.inventory?.enabled && (!warehouseIdsOf(draft.inventory).length || !draft.inventory.item_field || !deductHost(draft))) {
    out.inventory.push(deductHost(draft) ? '還沒設定完（倉庫或品項欄位）' : `還沒設定完（${stockIcon(draft.inventory)} ${stockVerb(draft.inventory)}要掛在某一步下面）`);
  }
  return out;
}

const warn = (list) => (list?.length ? `<span class="block text-sm font-semibold text-amber-800">⚠ ${esc(list.join('、'))}</span>` : '');
const blockCls = (bad) => `rounded-2xl border-2 ${bad ? 'border-amber-500 bg-amber-50' : 'border-slate-300 bg-white'} p-3 text-left hover:border-blue-600 hover:shadow`;

/** 明顯的開／關開關（role="switch"）：綠色、圓點在右＝開啟；灰色、圓點在左＝關閉 */
export function onOffSwitch(on, onclick, label) {
  return `<button type="button" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${esc(label)}：${on ? '開啟中，按一下關閉' : '關閉中，按一下開啟'}" onclick="event.stopPropagation(); ${onclick}"
    class="shrink-0 inline-flex items-center gap-2 min-h-[44px] rounded-full border-2 pl-1 pr-3 font-bold ${on ? 'border-green-700 bg-green-50 text-green-800' : 'border-slate-400 bg-white text-slate-600 hover:border-slate-600'}">
    <span aria-hidden="true" class="relative inline-block w-12 h-7 shrink-0 rounded-full transition-colors ${on ? 'bg-green-600' : 'bg-slate-300'}"><span class="absolute top-0.5 ${on ? 'left-[22px]' : 'left-0.5'} w-6 h-6 rounded-full bg-knob shadow transition-all"></span></span>
    ${on ? '開啟' : '關閉'}</button>`;
}

/** 🗓️ 時間・排班表的方塊：時間怎麼算＋流程圖上幾條時間規則 */
function conflictTileText(draft) {
  if (!conflictOn(draft.conflict)) return '還沒選哪一天';
  const n = flowChecks(draft.stages || []).filter((x) => isTimeRule(x.rule.field)).length;
  return `${describeConflict({ ...draft.conflict, rules: [] }, draft.fields || [], { short: true }) || '有排班表'}・${n ? `流程圖上 ${n} 條時間規則` : '流程圖上還沒有時間規則'}`;
}

/** 「④ 其他（需要時再開）」的一格：左邊點開設定，右邊直接開／關 */
const optionTile = ({ kind, title, on, text, issues = [] }) => `
  <div class="${blockCls(issues.length)} flex items-start gap-2 ${on ? '!border-green-600 bg-green-50/60' : ''}">
    <button type="button" onclick="App.wfOpenBlock('${kind}')" class="flex-1 min-w-0 text-left min-h-[44px]">
      <span class="block font-bold">${title}</span><span class="block text-sm ${on ? 'text-green-900 font-semibold' : 'text-slate-600'}">${text}</span>${warn(issues)}
    </button>
    ${onOffSwitch(on, `App.wfQuickToggle('${kind}', ${!on})`, title.replace(/^\S+\s/, ''))}
  </div>`;

/**
 * @param {object} p sel：選好的方塊（{ tasks: 步驟代碼[], fields: 欄位代碼[] }，可以是 null）
 *   不用切換模式：框選、Shift／⌘ 點、手機按住不動再放開就會選；有選的時候點方塊＝加選／取消
 */
export function workflowCanvasView({ draft, users, units = [], errors = [], archives = [], registers = [], warehouses = [], caps = {}, org = null, announce = { enabled: false }, tplOpen = false, sel = null, mode = 'blocks' }) {
  setEditorCtx({ draft, warehouses, caps, org, registers, users, units });
  const names = { ...namesOf(users), ...orgNames(org), ...fieldNames(editorCtx.draft?.fields) };
  const iss = blockIssues(draft);
  const nGap = allStageTasks(draft.stages || []).filter((t) => supGaps(t).length).length;
  const total = iss.basic.length + Object.keys(iss.fields).length + Object.keys(iss.tasks).length + iss.archive.length + iss.quota.length + iss.inventory.length + iss.conflict.length + iss.elses.length;
  const everyone = (draft.start_by || []).includes(EVERYONE);
  const target = archives.find((t) => t.id === draft.archive?.target_id);
  const host = deductHost(draft);
  const deductId = host?.id || null;
  const wh = editorCtx.warehouse;
  // 📦 扣庫存：掛在某一步下面的小牌子；拖到別的步驟（審核／處理／確認）就改掛那一步
  const deductTag = (t) => `
    <div draggable="true" data-drag-kind="deduct" ondragstart="App.wfDeductDragStart(event)" ondragend="App.wfDragEnd()"
      title="拖到別的步驟（審核、處理、確認）就改成那一步完成時扣；也可以點步驟，在裡面勾"
      class="relative -mt-1 mx-3 flex items-center gap-1 rounded-b-xl border-2 border-t-0 border-blue-500 bg-blue-50 px-2 py-1 text-sm font-bold text-blue-900 cursor-grab select-none">
      <span class="flex-1 min-w-0">${stockIcon(draft.inventory)} ${esc(DEDUCT_WHEN[t.type])}自動${stockVerb(draft.inventory)}</span><span class="shrink-0 text-lg leading-none text-blue-700" aria-hidden="true">⠿</span></div>`;
  // 🔀 條件寫在箭頭上：小牌子可以拖到別的箭頭（有的話互換），點一下修改，✕ 拿掉
  const condPill = (when, target, open, label) => `
    <span draggable="true" data-drag-kind="cond" ondragstart="App.wfCondDragStart(event, '${target}')" ondragend="App.wfDragEnd()"
      class="relative z-10 inline-flex items-center gap-0.5 max-w-full rounded-xl border-2 border-fuchsia-500 bg-fuchsia-50 text-sm font-bold text-fuchsia-900 cursor-grab select-none shadow-sm">
      <button type="button" onclick="event.stopPropagation(); ${open}" title="點一下修改；拖到別的箭頭＝搬過去" class="min-w-0 min-h-[36px] px-2 py-0.5 text-left leading-snug">🔀 ${esc(condText(when) || '（條件還沒設定）')}</button>
      <button type="button" onclick="event.stopPropagation(); App.wfCondClear('${target}')" aria-label="拿掉${esc(label)}的條件" title="拿掉條件（可以復原）" class="shrink-0 min-w-[32px] min-h-[36px] text-base leading-none text-fuchsia-700">✕</button>
    </span>`;
  // 同一階段好幾個步驟：分岔到這一步的箭頭（寫在步驟上面）
  const branchTag = (t, si, ti) => `
    <div class="flex items-start gap-1 mb-1"><span class="pt-1 text-lg leading-none text-fuchsia-700" aria-hidden="true">↳</span>${condPill(t.when, `t:${si}:${ti}`, `App.wfOpenBlock('task', ${si}, ${ti})`, `分岔到「${t.label || '未命名'}」`)}</div>`;
  // 同一階段的「否則」步驟：分岔都不符合才做（🔀 條件拖上來＝改成一般的分岔）
  const otherwiseTag = (si, ti) => `
    <div class="flex items-center gap-1 mb-1"><span class="pt-1 text-lg leading-none text-amber-700" aria-hidden="true">↳</span>
      <span class="inline-flex items-center rounded-xl border-2 border-amber-500 bg-amber-50 text-sm font-bold text-amber-900">
        <span class="px-2 py-0.5">否則（都不符合時）</span>
        <button type="button" onclick="event.stopPropagation(); App.wfTaskOtherwise(${si}, ${ti}, false)" aria-label="改成一定會做" title="不當「否則」：改成一定會做" class="min-w-[32px] min-h-[32px] text-amber-700">✕</button></span></div>`;
  // ⏰ 逾時：掛在步驟下面（點一下修改）
  const timeoutTag = (t, si, ti) => `
    <div class="relative -mt-1 mx-3 flex items-center gap-1 rounded-b-xl border-2 border-t-0 border-dashed border-orange-500 bg-orange-50 text-sm font-bold text-orange-900">
      <button type="button" onclick="App.wfOpenBlock('task', ${si}, ${ti})" title="${esc(timeoutText(t))}（點一下修改）" class="flex-1 min-w-0 min-h-[36px] px-2 py-1 text-left">⏰ ${esc(timeoutLevels(t.timeout).length > 1 ? timeoutShort(t.timeout, t.type) : timeoutText(t))} ⤳</button>
      <button type="button" onclick="App.wfTimeoutClear(${si}, ${ti})" aria-label="拿掉「${esc(t.label || '未命名')}」的逾時" title="拿掉逾時（可以復原）" class="shrink-0 min-w-[36px] min-h-[36px] text-lg leading-none text-orange-700">✕</button></div>`;
  // 📎 歸檔的附件：歸檔方塊下面一個個小牌子；拖到某一步＝那一步附，拖到「填寫申請」＝申請時附
  const archiveFileChips = () => {
    const files = (draft.fields || []).filter((f) => f.type === 'file');
    if (!files.length) return '';
    const where = (f) => (f.fill_at ? `「${fillTasks(draft).find((t) => t.id === f.fill_at)?.label || '?'}」時` : '申請時');
    return `<div class="md:w-48 mt-1 flex flex-col gap-1">
      ${files.map((f) => `<span draggable="true" data-drag-kind="filefield" ondragstart="App.wfFileFieldDragStart(event, '${esc(f.key)}')" ondragend="App.wfDragEnd()"
        class="flex items-center gap-1 rounded-xl border-2 border-green-500 bg-white px-2 py-1 text-sm cursor-grab select-none" title="拖到某一步＝那一步附；拖到「填寫申請」＝申請時附">
        <button type="button" onclick="App.wfOpenBlock('archive')" class="flex-1 min-w-0 min-h-[32px] text-left"><b>📎 ${esc(f.label || '（未命名）')}</b>${f.required ? ' <span class="text-red-700">*</span>' : ''}<span class="block text-slate-600">${esc(where(f))}附</span></button>
        <span class="shrink-0 text-lg leading-none text-green-700" aria-hidden="true">⠿</span></span>`).join('')}
    </div>`;
  };
  // 📎 這一步要附的檔案（在 🗄️ 歸檔設定）
  const attachTag = (t) => {
    if (t.type === 'REGISTER') { // 📒 紀錄歸檔：登記表有附件欄位＝附件一起登記
      const reg = (editorCtx.registers || []).find((r) => r.id === t.register_id);
      const has = (draft.fields || []).some((f) => f.type === 'file');
      if (!reg || !has) return '';
      return reg.fields.some((f) => f.type === 'file') ? '<span class="block text-sm font-semibold text-slate-700">📎 附件一起登記</span>' : '<span class="block text-sm font-semibold text-amber-800">📎 登記表沒有附件欄位</span>';
    }
    const list = (draft.fields || []).filter((f) => f.type === 'file' && f.fill_at === t.id);
    return list.length ? `<span class="block text-sm font-semibold text-slate-700">📎 這一步附：${esc(list.map((f) => f.label).join('、'))}</span>` : '';
  };
  // 選好的方塊：紫色外框＋☑；一起拖曳移動（按住 Option／Alt＝複製），拖到 📐 模板＝存成模板
  const picked = (kind, id) => !!sel && (kind === 'task' ? sel.tasks : sel.fields).includes(id);
  const tick = (on) => (on ? '<span class="absolute bottom-1 right-2 text-xl leading-none text-violet-700" aria-hidden="true">☑</span>' : '');
  // 🗑 方塊右上角就能刪（不用先點開）；刪了可以按「↩ 復原」
  const trash = (onclick, label) => `<button type="button" onclick="${onclick}" aria-label="刪除${esc(label)}" title="刪除（可以復原）"
    class="absolute -top-3 -right-3 z-10 w-9 h-9 rounded-full border-2 border-slate-300 bg-white text-base leading-none shadow-sm hover:border-red-600 hover:bg-red-50 focus:border-red-600">🗑</button>`;
  const selCls = (on) => (on ? 'ring-4 ring-violet-500' : '');
  const allTasks = (draft.stages || []).flatMap((st) => st.tasks);
  const groups = stageGroups(draft.stages || []);
  const nSelT = sel ? allTasks.filter((t) => sel.tasks.includes(t.id)).length : 0;
  const nSelF = sel ? (draft.fields || []).filter((f) => sel.fields.includes(f.key)).length : 0;
  const hasSel = nSelT + nSelF > 0;

  const taskBlock = (t, si, ti) => {
    const bad = iss.tasks[`${si}.${ti}`];
    const type = STEP_TYPES[t.type];
    const on = picked('task', t.id);
    return `
      <div data-sel-task="${esc(t.id)}" ${on && nSelT > 1 ? `data-drag-count="${nSelT}"` : ''} draggable="true" data-drag-kind="task" ondragstart="App.wfTaskDragStart(event, ${si}, ${ti})" ondragend="App.wfDragEnd()" class="relative rounded-2xl"
        data-wf-drop data-drop-zone="cond${TIMEOUT_TYPES.includes(t.type) ? ' timeout' : ''}${FILL_TASK_TYPES.includes(t.type) ? ' filefield newfile' : ''}${t.type === 'REGISTER' ? ' newfile' : ''}${editorCtx.invEnabled && DEDUCT_TYPES.includes(t.type) ? ' deduct' : ''}" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfTagDrop(event, '${esc(t.id)}')">
        ${t.when?.length && (draft.stages[si]?.tasks.length || 0) > 1 ? branchTag(t, si, ti) : ''}${t.otherwise ? otherwiseTag(si, ti) : ''}
        <button type="button" onclick="App.wfBlockClick(event, 'task', ${si}, ${ti}, '${esc(t.id)}')" ${hasSel ? `aria-pressed="${on}"` : ''} class="relative w-full ${blockCls(bad)} ${type.chip} ${selCls(on)}">
          ${tick(on)}
          <span class="block font-extrabold pr-6">${type.icon} ${esc(t.label || '（未命名）')}</span>
          <span class="block text-sm text-slate-700 ${on ? 'pr-6' : ''}">${bad ? '' : esc(taskSummary(t, names))}</span>
          ${bad ? '' : supGaps(t).map((g) => `<span class="block text-sm font-semibold text-amber-800">⚠ ${esc(chainGapText(g, t.type, gapOpts(t, true)))}</span>`).join('')}
          ${attachTag(t)}
          ${warn(bad)}
        </button>
        ${trash(`App.wfDeleteBlock('task', ${si}, ${ti})`, `步驟「${t.label || '未命名'}」`)}
        ${t.timeout ? timeoutTag(t, si, ti) : ''}
        ${t.id === deductId ? deductTag(t) : ''}
        ${exitTag(t, si)}
      </div>`;
  };
  // 會讓流程停下來的路畫到 ⛔ 流程結束（不往下一步）：🚫 駁回、審核被駁回；審核有「駁回時」的路就寫往哪裡
  const exitTag = (t, si) => {
    if (t.type === 'REJECT') return `<div class="mt-1 flex flex-wrap items-center gap-1 px-2 text-sm font-semibold text-red-900"><span aria-hidden="true">↳</span>${UI.flowEnd()}</div>`;
    if (t.type !== 'APPROVE') return '';
    const to = rejectExit(draft.stages, si, t.id);
    return `<div class="mt-1 flex flex-wrap items-center gap-1 px-2 text-sm font-semibold ${to ? 'text-amber-900' : 'text-red-900'}"><span aria-hidden="true">↳</span><span>${esc(t.reject_text || '駁回')} →</span>${to ? `<span>往第 ${to.si + 1} 階段${to.task ? `「${esc(to.task.label || '未命名')}」` : ''}</span>` : UI.flowEnd()}</div>`;
  };
  // 前一組全部是 🚫 駁回：箭頭寫「沒被駁回」（駁回的已經到 ⛔ 結束，走過來的只有沒被駁回的）
  const passTag = (pos) => {
    const g = groups.find((x) => x.includes(pos - 1));
    return pos > 0 && g && groupOnlyReject(draft.stages, g) ? '<span class="inline-flex items-center whitespace-nowrap rounded-full border-2 border-slate-400 bg-white px-2 text-sm font-bold text-slate-700">↪ 沒被駁回</span>' : '';
  };
  // 兩個階段之間可以放（＝新的一個階段）。電腦：由左到右，中間 →；手機：由上到下，中間 ↓
  // 箭頭上可以寫條件（🔀 拖到箭頭上；進到第 pos 階段的箭頭）
  const dropZone = (pos) => {
    const stage = draft.stages?.[pos];
    const when = stage?.when || [];
    const pill = `${passTag(pos)}${when.length ? condPill(when, `s:${pos}`, `App.wfOpenBlock('arrow', ${pos})`, `進到第 ${pos + 1} 階段的箭頭`) : ''}`;
    return `
    <div data-wf-drop data-drop-zone="task template${stage ? ' cond' : ''}" data-drop-float ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfArrowDrop(event, ${pos})" data-flow-sep
      class="relative flex flex-col gap-1 md:self-stretch min-h-[36px] ${pill ? `${when.length ? 'md:w-max md:min-w-[9rem]' : ''} md:max-w-[18rem] py-1` : 'md:min-w-[44px]'} items-center justify-center rounded-xl border-2 border-dashed border-transparent hover:border-blue-400 text-2xl md:text-base leading-none text-slate-400" title="拖到這裡＝新的一個階段；🔀 條件拖到這裡＝寫在這條箭頭上">${pill}<span class="md:hidden" aria-hidden="true">↓</span><span class="hidden md:inline" data-flow-arrow aria-hidden="true">→</span></div>`;
  };
  // 一個階段（一欄）：裡面的步驟同時進行
  const stageBox = (st, si, flowNode = true) => {
    const head = si === branchStart(draft.stages, si);
    const g = groups.find((x) => x.includes(si)) || [si];
    const gi = groups.indexOf(g);
    return `
    <div ${flowNode ? 'data-flow-node' : ''} data-wf-drop data-drop-zone="task" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfDropStage(event, ${si})"
      class="w-full md:w-60 rounded-2xl border-2 ${st.otherwise ? 'border-amber-400' : st.tasks.length > 1 ? 'border-blue-500' : 'border-slate-300'} bg-slate-50 p-2 space-y-2">
      <div class="flex items-center gap-1">
        <span class="flex-1 text-sm font-bold text-slate-600">第 ${si + 1} 階段${st.tasks.length > 1 ? (rejectBranches(st) ? `・${st.tasks.length} 個駁回條件` : `・${st.tasks.length} 個同時進行`) : ''}</span>
        ${head ? `<button type="button" onclick="App.wfMove('stages', ${si}, -1)" ${gi === 0 ? 'disabled' : ''} aria-label="第 ${si + 1} 階段往前${g.length > 1 ? '（連同否則的路）' : ''}" class="w-10 h-10 rounded-lg hover:bg-white disabled:opacity-30"><span class="md:hidden">↑</span><span class="hidden md:inline">←</span></button>
        <button type="button" onclick="App.wfMove('stages', ${si}, 1)" ${gi === groups.length - 1 ? 'disabled' : ''} aria-label="第 ${si + 1} 階段往後${g.length > 1 ? '（連同否則的路）' : ''}" class="w-10 h-10 rounded-lg hover:bg-white disabled:opacity-30"><span class="md:hidden">↓</span><span class="hidden md:inline">→</span></button>` : ''}
      </div>
      ${needPick(st, si)}
      ${st.tasks.map((t, ti) => taskBlock(t, si, ti)).join('')}
      ${branchElseSlot(st, si)}
      <div data-drop-slot="task"></div>
      <details class="group/add">
        <summary title="在這一欄再加一步（跟上面同時進行）" class="cursor-pointer list-none [&::-webkit-details-marker]:hidden min-h-[36px] flex items-center justify-center rounded-lg border border-dashed border-slate-300 text-sm font-semibold text-slate-500 hover:bg-white hover:text-slate-800 group-open/add:border-slate-400">＋<span class="ml-1">同時再做一件事</span></summary>
        <div class="mt-1 grid grid-cols-2 gap-1">${PALETTE_TASKS.map((type) => `<button type="button" onclick="App.wfAddTask(${si}, '${type}')" title="在這一欄加「${STEP_TYPES[type].name}」（同時進行）"
          class="min-h-[40px] px-2 rounded-lg border-2 border-dashed ${STEP_TYPES[type].chip} text-sm font-bold text-left">${STEP_TYPES[type].icon} ${esc(STEP_TYPES[type].name)}</button>`).join('')}</div>
      </details>
    </div>`;
  };
  // 同一階段的分岔都不符合時：還沒決定＝黃色虛線；決定都不做＝灰色一行
  const branchElseSlot = (st, si) => {
    const state = taskElse(st);
    if (state === 'skip' && st.tasks.filter((t) => !t.otherwise && t.when?.length).every((t) => t.type === 'REJECT')) return '<div class="rounded-xl border-2 border-dashed border-slate-300 px-2 py-1 text-sm font-semibold text-slate-700">↳ 都不符合：不駁回，往下一步</div>';
    if (state === 'skip') return `<div class="flex items-center gap-1 rounded-xl border-2 border-dashed border-slate-300 px-2 text-sm text-slate-600"><span class="flex-1 py-1">↳ 否則：都不做</span><button type="button" onclick="App.wfBranchElseSkip(${si}, false)" class="min-h-[36px] px-2 font-semibold underline">改</button></div>`;
    if (state !== 'open') return '';
    return `<div class="rounded-xl border-2 border-dashed border-amber-500 bg-amber-50 p-2">
      <p class="text-sm font-bold text-amber-900">↳ 否則（分岔都不符合）：⚠ 還沒決定</p>
      <div class="mt-1 flex flex-wrap gap-1">${ELSE_TASKS.map((type) => `<button type="button" onclick="App.wfBranchElseAdd(${si}, '${type}')" title="否則：做「${STEP_TYPES[type].name}」" class="min-h-[36px] px-2 rounded-lg border border-dashed border-amber-600 bg-white text-sm font-bold">＋${STEP_TYPES[type].icon}</button>`).join('')}
        <button type="button" onclick="App.wfBranchElseSkip(${si}, true)" class="min-h-[36px] px-2 rounded-lg border border-slate-400 bg-white text-sm font-semibold">都不做</button></div></div>`;
  };
  // 「否則」：有條件的箭頭不符合時走哪裡。還沒決定＝一條空的箭頭（黃色虛線）等著放步驟或選「直接往下走」
  const elseSlot = (si) => {
    const state = stageElse(draft.stages, si);
    const not = notText(groupConds(draft.stages, si));
    if (state === 'skip' && onlyReject(draft.stages[si])) return `<div class="rounded-xl border-2 border-dashed border-slate-300 px-2 py-1 text-sm text-slate-600" title="${esc(not)}"><span aria-hidden="true">↪</span> 否則（不符合）：不駁回，往下一步</div>`;
    if (state === 'skip') {
      return `<div class="flex items-center gap-1 rounded-xl border-2 border-dashed border-slate-300 px-2 text-sm text-slate-600" title="${esc(not)}">
        <span class="flex-1 py-1"><span aria-hidden="true">↪</span> 否則：直接往下走</span><button type="button" onclick="App.wfElseSkip(${si}, false)" class="min-h-[36px] px-2 font-semibold underline" aria-label="改「否則」怎麼走">改</button></div>`;
    }
    if (state !== 'open') return '';
    return `
      <div data-wf-drop data-drop-zone="task" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfElseDrop(event, ${si})" data-else-slot="${si}"
        class="rounded-2xl border-2 border-dashed border-amber-500 bg-amber-50 p-2">
        <p class="text-sm font-bold text-amber-900"><span aria-hidden="true">↪</span> 否則（${esc(not)}）</p>
        <p class="text-sm text-amber-900">⚠ 還沒決定：把步驟拖到這裡，或點</p>
        <div class="mt-1 flex flex-wrap gap-1">${ELSE_TASKS.map((type) => `<button type="button" onclick="App.wfElseAdd(${si}, '${type}')" title="否則：做「${STEP_TYPES[type].name}」" class="min-h-[36px] px-2 rounded-lg border border-dashed border-amber-600 bg-white text-sm font-bold">＋${STEP_TYPES[type].icon}</button>`).join('')}</div>
        <button type="button" onclick="App.wfElseSkip(${si}, true)" class="mt-1 w-full min-h-[36px] rounded-lg border border-slate-400 bg-white text-sm font-semibold">⤵ 直接往下走</button>
      </div>`;
  };
  // 「否則」那條路的入口（上面的條件都不符合才走）：可以把 🔀 條件拖上來＝否則如果…
  const otherwiseConn = (si) => {
    const st = draft.stages[si];
    const pill = st.when?.length ? condPill(st.when, `s:${si}`, `App.wfOpenBlock('arrow', ${si})`, `否則如果（第 ${si + 1} 階段）`) : '';
    return `
      <div data-wf-drop data-drop-zone="cond task" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfArrowDrop(event, ${si})"
        class="flex flex-wrap items-center gap-1 rounded-xl border-2 border-dashed border-transparent px-1 text-sm font-bold text-amber-800" title="上面的條件都不符合才走這裡；🔀 條件拖到這裡＝否則如果…">
        <span aria-hidden="true">↓</span><button type="button" onclick="App.wfOpenBlock('arrow', ${si})" class="min-h-[32px] text-left">↪ 否則${pill ? '如果' : `（${esc(notText(groupConds(draft.stages, si - 1)))}）`}</button>${pill}
      </div>`;
  };
  // 一組（有條件的階段＋接著的「否則」）直的排在一起；最後一個有條件就留「否則」的位置
  const groupColumn = (g, nodeHere) => g.map((si, k) => `${k ? otherwiseConn(si) : ''}${stageBox(draft.stages[si], si, nodeHere)}`).join('') + elseSlot(g[g.length - 1]);
  // 📝 填寫申請、🗄️ 歸檔：流程的頭和尾（方塊、樹狀共用）
  const formNode = (w) => `<div data-flow-node data-wf-drop data-drop-zone="filefield newfile" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfTagDrop(event, '')" class="${w} rounded-2xl border-2 p-3 ${STEP_TYPES.FORM.chip}"><span class="font-bold">📝 填寫申請</span><span class="block text-sm">申請人送出表單</span>${(() => { const l = (draft.fields || []).filter((f) => f.type === 'file' && !f.fill_at); return l.length ? `<span class="block text-sm font-semibold">📎 附：${esc(l.map((f) => f.label).join('、'))}</span>` : ''; })()}</div>`;
  const archiveNode = () => `
            <div class="flex flex-col">
            <button type="button" data-flow-node onclick="App.wfOpenBlock('archive')" class="w-full md:w-48 ${blockCls(iss.archive.length)} ${STEP_TYPES.ARCHIVE.chip}">
              <span class="block font-bold">🗄️ 歸檔</span>
              <span class="block text-sm">${target ? esc(target.name) : ''}</span>
              ${(() => { const r = (editorCtx.registers || []).find((x) => x.id === draft.archive?.register_id); return r ? `<span class="block text-sm font-semibold">＋ ${esc(r.icon || '📒')} ${esc(r.name)}</span>` : ''; })()}
              ${warn(iss.archive)}
            </button>
            ${archiveFileChips()}
            </div>`;
  // 🌳 樹狀：由上往下；有條件的地方分岔成「符合」「否則」兩（幾）條，看得出每條路走到哪
  const treeLine = '<span class="block mx-auto h-4 w-0 border-l-[3px] border-slate-500" aria-hidden="true"></span>';
  const treeV = (pos) => {
    const stage = draft.stages?.[pos];
    return `<div data-wf-drop data-drop-zone="task template${stage ? ' cond' : ''}" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfArrowDrop(event, ${pos})"
      class="mx-auto w-max min-w-[7rem] flex flex-col items-center rounded-xl border-2 border-dashed border-transparent hover:border-blue-400 text-slate-500" title="拖到這裡＝新的一個階段；🔀 條件拖到這裡＝從這裡分岔">
      <span class="block h-5 w-0 border-l-[3px] border-slate-500" aria-hidden="true"></span>${passTag(pos)}<span class="leading-none text-sm" aria-hidden="true">▼</span></div>`;
  };
  const branchChip = (yes, text) => `<span class="inline-block rounded-full border-2 ${yes ? 'border-green-600 bg-green-50 text-green-900' : 'border-amber-500 bg-amber-50 text-amber-900'} px-3 py-0.5 text-sm font-bold">${text}</span>`;
  // 電腦：各條路往下接回中間一起往下；🚫 駁回的路到 ⛔ 流程結束就停：沒有往下的直線，下面的橫線只連「會往下走的路」到中間
  //   位置用第幾條算（每條一樣寬）：中間＝(n-1)/2，橫線從最左邊會走的（或中間）畫到最右邊會走的（或中間）
  const bot = (live, k) => {
    const mid = (live.length - 1) / 2;
    const idx = live.map((x, i) => (x ? i : null)).filter((i) => i !== null);
    const lo = Math.min(mid, ...idx);
    const hi = Math.max(mid, ...idx);
    const left = lo < k && hi >= k;
    const right = hi > k && lo <= k;
    if (!live[k] && !left && !right) return '';
    return `<span class="wf-tree-bot${left ? '' : ' nl'}${right ? '' : ' nr'}${live[k] ? '' : ' nv'}" aria-hidden="true"></span>`;
  };
  const tail = (live, k) => (live[k] ? `<span class="wf-tree-tail" aria-hidden="true"></span>${bot(live, k)}`
    : bot(live, k)); // 駁回的那一步方塊下面已經寫 ⛔ 流程結束
  const treeGroup = (g) => {
    const stages = draft.stages;
    const head = stages[g[0]];
    if (!head.when?.length) return `<div class="mx-auto w-full md:w-72">${stageBox(head, g[0], false)}</div>`;
    const last = g[g.length - 1];
    const hasElse = !!stageElse(stages, last);
    const live = [...g.map((si) => !onlyReject(stages[si])), ...(hasElse ? [true] : [])];
    const branches = g.map((si, k) => {
      const st = stages[si];
      const label = !k ? branchChip(true, '✔ 符合')
        : `<div class="flex flex-col items-center gap-1">${branchChip(false, st.when?.length ? '↪ 否則，如果' : '↪ 否則')}${st.when?.length ? condPill(st.when, `s:${si}`, `App.wfOpenBlock('arrow', ${si})`, `否則如果（第 ${si + 1} 階段）`) : ''}</div>`;
      return `<li><div class="flex flex-col items-center">${label}${treeLine}<div class="w-full md:w-60">${stageBox(st, si, false)}</div></div>${tail(live, k)}</li>`;
    });
    if (hasElse) branches.push(`<li><div class="flex flex-col items-center">${branchChip(false, '↪ 否則')}${treeLine}<div class="w-full md:w-60">${elseSlot(last)}</div></div>${tail(live, g.length)}</li>`);
    return `
      <div class="flex flex-col items-center">
        <div class="max-w-full rounded-2xl border-2 border-fuchsia-500 bg-fuchsia-50 p-2 text-center">
          <span class="block text-sm font-bold text-fuchsia-900 mb-1">🔀 判斷</span>${condPill(head.when, `s:${g[0]}`, `App.wfOpenBlock('arrow', ${g[0]})`, `進到第 ${g[0] + 1} 階段的箭頭`)}
        </div>
        ${treeLine}
      </div>
      <ul class="wf-tree-br" role="list">${branches.join('')}</ul>`;
  };
  const treeFlow = () => `
    <style>
      .wf-tree-br{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px}
      .wf-tree-br>li{position:relative;padding-left:12px;border-left:3px solid rgb(var(--l-slate-500))}
      @media (min-width:768px){
        .wf-tree-br{flex-direction:row;justify-content:center;align-items:flex-start;gap:0}
        .wf-tree-br>li{border-left:0;padding:24px 10px 0}
        .wf-tree-br>li::before,.wf-tree-br>li::after{content:'';position:absolute;top:0;width:50%;height:24px;border-top:3px solid rgb(var(--l-slate-500))}
        .wf-tree-br>li::before{right:50%}
        .wf-tree-br>li::after{left:50%;border-left:3px solid rgb(var(--l-slate-500))}
        .wf-tree-br>li:first-child::before,.wf-tree-br>li:last-child::after{border-top:0}
        .wf-tree-br{align-items:stretch}
        .wf-tree-br>li{display:flex;flex-direction:column;padding-bottom:20px}
        .wf-tree-tail{display:block;flex:1;min-height:8px;width:0;margin:0 auto;border-left:3px solid rgb(var(--l-slate-500))}
        .wf-tree-bot::before,.wf-tree-bot::after{content:'';position:absolute;bottom:0;width:50%;height:20px;border-bottom:3px solid rgb(var(--l-slate-500))}
        .wf-tree-bot::before{right:50%}
        .wf-tree-bot::after{left:50%;border-left:3px solid rgb(var(--l-slate-500))}
        .wf-tree-bot.nl::before,.wf-tree-bot.nr::after{border-bottom:0}
        .wf-tree-bot.nv::after{border-left:0}
      }
      .wf-tree-bot{display:none}
      @media (min-width:768px){.wf-tree-bot{display:block}}
    </style>
    <div data-flow-tree class="p-1 overflow-x-auto">
      <div class="mx-auto w-full md:w-60">${formNode('w-full')}</div>
      ${stageGroups(draft.stages || []).map((g) => `${treeV(g[0])}${treeGroup(g)}`).join('')}
      ${treeV((draft.stages || []).length)}
      <div class="mx-auto w-full md:w-60 flex flex-col items-center">${archiveNode()}</div>
    </div>`;
  // 流程自動換行（電腦）：每一段＝「箭頭＋方塊」，換行時一起走；換行的地方由 flow-wrap.js 畫線接到下一排的第一個
  const unit = (inner) => `<div data-flow-unit class="flex flex-col md:flex-row items-stretch gap-1">${inner}</div>`;

  return `
    <div id="wf-editor" data-mode="${mode}">
      ${editorHead(draft, mode, tplOpen)}
      ${pageHelp('wf-canvas', `先把流程<b>拉出大概</b>，再<b>點每個方塊</b>設定細節。黃色 ⚠＝還沒設定好${draft.id ? '；修改只套用到之後送出的新單據' : ''}。`,
    `<p>從下面把「通知／審核／處理／確認」方塊拖進流程<span class="md:hidden">（手機：按住再拖）</span>，或直接點一下加到最後。</p>
     <p>每個步驟先設「誰、做什麼」；條件、逾時、這一步要填的欄位、按鈕文字收在步驟裡的「⚙️ 進階」，需要時再打開。</p>
     <p>一次選好幾個：<span class="hidden md:inline">在空白處按住滑鼠<b>拖出框框</b>，或按住 Shift／⌘ 點方塊</span><span class="md:hidden">按住方塊<b>不動再放開</b></span>。選好的可以<b>一起拖</b>到別的位置<span class="hidden md:inline">（按住 Option／Alt 拖＝複製一份）</span>，拖到 📐 模板＝存成模板<span class="hidden md:inline">，按 Delete 鍵＝刪除</span>。方塊右上角的 🗑＝刪除這一個。</p>
     <p>沒設定完也可以「先存草稿」，草稿不會上線。</p>`)}
      ${errors.length ? `<div role="alert" class="rounded-2xl border-2 border-red-600 bg-red-50 p-3 mb-3"><p class="font-bold text-red-800">要上線前還需要：</p><ul class="list-disc pl-6 text-red-800">${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}

      <section class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1" aria-label="基本資料">
        <h3 class="font-extrabold text-lg">① 這是什麼申請</h3>
        <button type="button" onclick="App.wfOpenBlock('basic')" class="flex-1 min-w-[16rem] !py-2 ${blockCls(iss.basic.length)}">
          <span class="text-2xl align-middle" aria-hidden="true">${esc(draft.icon || '📋')}</span>
          <span class="align-middle text-lg font-extrabold">${esc(draft.name || '（還沒命名）')}</span>
          ${draft.prefix ? `<span class="ml-2 align-middle font-mono text-slate-600">${esc(draft.prefix)}</span>` : ''}
          ${draft.category ? `<span class="ml-2 align-middle rounded-md bg-slate-100 px-2 py-0.5 text-sm">${esc(draft.category)}</span>` : ''}
          <span class="ml-2 align-middle text-sm text-slate-700">・可以申請：${everyone ? '所有人' : esc((draft.start_by || []).map((x) => slotLabel(x, names)).join('、') || '（未設定）')}</span>
          ${warn(iss.basic)}
        </button>
      </section>

      <section class="mb-4" aria-label="表單" data-marquee>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2">
          <h3 class="font-extrabold text-lg">② 要填什麼</h3>
          ${fieldPalette()}
        </div>
        <div data-wf-drop data-drop-zone="field" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfDropField(event)" class="flex flex-wrap gap-2 rounded-2xl border-2 border-dashed border-slate-300 p-2 min-h-[64px]">
          ${(draft.fields || []).map((f, i) => f.type === 'file' ? '' : `
            <div data-sel-field="${esc(f.key)}" ${picked('field', f.key) && nSelF > 1 ? `data-drag-count="${nSelF}"` : ''} draggable="true" data-drag-kind="field" ondragstart="App.wfFieldDragStart(event, ${i})" ondragend="App.wfDragEnd()" class="relative">
            <button type="button" onclick="App.wfBlockClick(event, 'field', ${i}, null, '${esc(f.key)}')" ${hasSel ? `aria-pressed="${picked('field', f.key)}"` : ''} class="relative h-full ${blockCls(iss.fields[i])} !py-2 min-w-[140px] max-w-[16rem] ${selCls(picked('field', f.key))}">
              ${tick(picked('field', f.key))}
              <span class="block font-bold pr-6">${esc(f.label || '（未命名）')}${f.required ? ' <span class="text-red-700">*</span>' : ''}</span>
              <span class="block truncate text-sm text-slate-600 ${picked('field', f.key) ? 'pr-6' : ''}">${esc(FIELD_TYPES[f.type] || '')}${ITEM_TYPES.includes(f.type) && f.key === (draft.inventory?.enabled ? draft.inventory.item_field : '') ? '・選項來自倉庫' : f.type === 'select' && f.options?.length ? `<span class="font-semibold text-slate-700">・${esc(f.options.slice(0, 3).join('／'))}${f.options.length > 3 ? ` 等 ${f.options.length} 個` : ''}</span>` : ''}${f.fill_at ? `<span class="block font-semibold text-slate-700">🕒 途中填：${esc(fillTasks(draft).find((t) => t.id === f.fill_at)?.label || '?')}</span>` : ''}</span>
              ${warn(iss.fields[i])}
            </button>${trash(`App.wfDeleteBlock('field', ${i})`, `欄位「${f.label || '未命名'}」`)}</div>`).join('') || '<p class="p-2 text-slate-500">把上面的欄位拖進來</p>'}
        </div>
      </section>

      <section class="mb-4" aria-label="流程" data-marquee>
        <div class="flex flex-wrap items-center gap-2 mb-2">
          <h3 class="font-extrabold text-lg">③ 誰來處理</h3>
          <span class="text-sm text-slate-600"><span class="hidden md:inline">由左到右，一排排下去；同一欄的步驟同時進行。</span><span class="md:hidden">由上到下；同一格裡的步驟同時進行。</span>方塊拖進流程（或點一下加到最後）；🔀 條件拖到箭頭上，⏰ 逾時、📎 附件拖到步驟上</span>
        </div>
        <div data-palette data-wheel-x class="palette-sticky -mx-2 px-2 py-2 mb-2 flex flex-nowrap md:flex-wrap overflow-x-auto md:overflow-visible items-center gap-2" aria-label="方塊：拖進流程或點一下加到最後">
          ${PALETTE_TASKS.map((type) => `<button type="button" draggable="true" data-drag-kind="task" ondragstart="App.wfPaletteDragStart(event, 'task', '${type}')" ondragend="App.wfDragEnd()"
            onclick="App.wfPaletteAdd('task', '${type}')" class="min-h-[44px] px-3 rounded-xl border-2 border-dashed font-bold cursor-grab ${STEP_TYPES[type].chip}">${STEP_TYPES[type].icon} ${esc(STEP_TYPES[type].name)}</button>`).join('')}
          <span class="hidden md:block w-px self-stretch bg-slate-300 mx-1" aria-hidden="true"></span>
          ${draft.inventory?.enabled && !host ? `<span draggable="true" data-drag-kind="deduct" ondragstart="App.wfDeductDragStart(event)" ondragend="App.wfDragEnd()" role="note"
            title="拖到某一步（審核、處理、確認）下面：那一步完成時自動${stockVerb(draft.inventory)}"
            class="min-h-[44px] inline-flex items-center px-3 rounded-xl border-2 border-amber-500 bg-amber-50 font-bold text-amber-900 cursor-grab select-none">${stockIcon(draft.inventory)} ${stockVerb(draft.inventory)}：拖到某一步上<span class="md:hidden font-normal">（或點步驟勾選）</span></span>` : ''}
          <button type="button" draggable="true" data-drag-kind="task" ondragstart="App.wfPaletteDragStart(event, 'task', 'REJECT')" ondragend="App.wfDragEnd()" onclick="App.wfPaletteAdd('task', 'REJECT')"
            title="接在條件後面：符合就駁回。點一下＝加在申請後面（送出時就擋下來，例如時間衝突）"
            class="min-h-[44px] inline-flex items-center px-3 rounded-xl border-2 border-dashed font-bold cursor-grab ${STEP_TYPES.REJECT.chip}">🚫 駁回</button>
          <button type="button" draggable="true" data-drag-kind="cond" ondragstart="App.wfCondDragStart(event, null)" ondragend="App.wfDragEnd()" onclick="App.wfCondHint()"
            title="拖到箭頭上：符合條件才往那裡走（可以看申請內容，或前面步驟核准／駁回／逾時…）"
            class="min-h-[44px] inline-flex items-center px-3 rounded-xl border-2 border-dashed border-fuchsia-500 bg-fuchsia-50 font-bold text-fuchsia-900 cursor-grab">🔀 條件<span class="md:hidden font-normal">（或點步驟設定）</span></button>
          <button type="button" draggable="true" data-drag-kind="timeout" ondragstart="App.wfTimeoutDragStart(event)" ondragend="App.wfDragEnd()" onclick="App.wfTimeoutHint()"
            title="拖到審核、處理或確認上：放太久沒人處理時，再提醒、通知主管或自動通過"
            class="min-h-[44px] inline-flex items-center px-3 rounded-xl border-2 border-dashed border-orange-500 bg-orange-50 font-bold text-orange-900 cursor-grab">⏰ 逾時</button>
          <button type="button" draggable="true" data-drag-kind="newfile" ondragstart="App.wfNewFileDragStart(event)" ondragend="App.wfDragEnd()" onclick="App.wfAddArchiveFile()"
            title="拖到「填寫申請」＝申請時附；拖到審核、處理、確認＝那一步附；拖到 📒 紀錄歸檔＝附件一起登記。點一下＝在 🗄️ 歸檔設定"
            class="min-h-[44px] inline-flex items-center px-3 rounded-xl border-2 border-dashed border-green-600 bg-green-50 font-bold text-green-900 cursor-grab">📎 附件</button>
        </div>
        <p class="md:hidden text-sm text-slate-600 mb-1">要調整位置：按住步驟拖到別的階段或兩個階段中間的 ↓；也可以點步驟，在裡面按「併到前／後一個階段」或「拆成自己一個階段」。</p>
        ${mode === 'tree' ? treeFlow() : `<div data-flow-wrap class="relative flex flex-col md:flex-row md:flex-wrap items-stretch gap-1 md:gap-y-8 p-1">
            ${unit(formNode('md:w-40'))}
            ${groups.map((g) => unit(`${dropZone(g[0])}<div ${g.length > 1 || stageElse(draft.stages, g[0]) ? 'data-flow-node' : ''} class="flex flex-col gap-1 w-full md:w-60">${groupColumn(g, g.length === 1 && !stageElse(draft.stages, g[0]))}</div>`)).join('')}
            ${unit(`${dropZone((draft.stages || []).length)}${archiveNode()}`)}
        </div>`}
      </section>

      <section class="mb-4" aria-label="其他設定">
        <h3 class="font-extrabold text-lg mb-2">④ 其他（需要時再開）</h3>
        <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          ${optionTile({ kind: 'quota', title: '📊 數量管控', on: !!draft.quota?.enabled, text: draft.quota?.enabled ? `依單位上限檢查・超過時${{ reject: '🚫 駁回', review: '先給主管審（超量審核）', none: '照常走' }[quotaOverAction(draft.stages || [])]}` : '不管控數量', issues: iss.quota })}
          ${optionTile({ kind: 'inventory', title: '📦 庫存連動', on: !!draft.inventory?.enabled, text: draft.inventory?.enabled ? `從${editorCtx.whs.length ? editorCtx.whs.map((w) => `「${esc(w.name)}」`).join('') : '「？」'}${draft.inventory.direction === 'in' ? '入庫' : '領'}` : '不動庫存', issues: iss.inventory })}
          ${optionTile({ kind: 'conflict', title: '🗓️ 時間・排班表', on: !!draft.conflict?.enabled, text: draft.conflict?.enabled ? esc(conflictTileText(draft)) : '請假、值班、借用可以開：有排班表，🔀 條件可以用「時間衝突」', issues: iss.conflict })}
          ${optionTile({ kind: 'announce', title: '📢 公告', on: !!announce?.enabled, text: announce?.enabled ? '儲存時發布公告' : '不發布' })}
        </div>
      </section>

      <div class="sticky bottom-0 z-20 -mx-4 px-4 py-3 bg-slate-100/95 border-t-2 border-slate-300 flex flex-wrap gap-3 items-center">
        ${hasSel ? `
        <div class="w-full -mt-1 flex items-center gap-2 rounded-xl border-2 border-violet-400 bg-violet-50 px-3 py-1.5" role="region" aria-label="已選的方塊">
          <span class="flex-1 min-w-0 font-bold text-violet-900">☑ 已選 ${[nSelT ? `${nSelT} 個步驟` : '', nSelF ? `${nSelF} 個欄位` : ''].filter(Boolean).join('、')}<span class="hidden md:inline font-normal text-sm">（拖曳一起移動；點方塊加選／取消）</span></span>
          <button type="button" onclick="App.wfSaveSelection()" aria-label="選好的存成模板" title="選好的存成模板" class="shrink-0 min-h-[44px] min-w-[44px] px-2 sm:px-3 rounded-xl bg-violet-700 hover:bg-violet-800 text-white font-bold">💾<span class="hidden sm:inline"> 存成模板</span></button>
          <button type="button" onclick="App.wfPickFlowFor()" class="lg:hidden shrink-0 min-h-[44px] px-2 rounded-xl border-2 border-violet-600 bg-white text-violet-800 font-bold hover:bg-violet-50" title="加到別的流程" aria-label="加到別的流程">📤</button>
          <button type="button" onclick="App.wfDeleteSel()" class="shrink-0 min-h-[44px] min-w-[44px] px-2 rounded-xl border-2 border-red-600 bg-white text-red-700 font-bold hover:bg-red-50" aria-label="刪除選好的" title="刪除選好的（Delete 鍵；可以復原）">🗑<span class="hidden md:inline"> 刪除</span></button>
          <button type="button" onclick="App.wfSelClear()" class="shrink-0 min-h-[44px] min-w-[44px] px-2 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100" aria-label="取消選取">✕</button>
        </div>` : ''}
        <span class="w-full text-sm ${total ? 'text-amber-800 font-semibold' : 'text-green-800 font-semibold'}">${total ? `⚠ 還有 ${total} 個方塊沒設定好（可以先存草稿）` : '✓ 方塊都設定好了'}${nGap ? `<span class="text-amber-800">・⚠ ${nGap} 個步驟在某些單位找不到主管（看方塊上的 ⚠）</span>` : ''}</span>
        <button type="button" onclick="App.wfCancel()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">取消</button>
        <button type="button" onclick="App.wfSave(true)" class="flex-1 min-h-[52px] rounded-xl border-2 border-blue-600 bg-white text-blue-800 font-bold hover:bg-blue-50">先存草稿</button>
        <button type="button" onclick="App.wfSave()" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">儲存流程</button>
      </div>
    </div>`;
}

/** 方塊點開後的設定內容（共用詳細模式的表單） */
export function canvasBlockBody(block, { draft, users, units = [], archives = [], registers = [], warehouses = [], caps = {}, org = null, categories = [], announce = { enabled: false } }) {
  setEditorCtx({ draft, warehouses, caps, org, registers, users, units });
  const { kind, a, b } = block;
  if (kind === 'basic') return basicSection(draft, users, categories);
  if (kind === 'field') return draft.fields[a] ? `<ol>${fieldEditor(draft.fields[a], a, draft)}</ol>` : '';
  if (kind === 'task') {
    const stage = draft.stages[a];
    if (!stage?.tasks[b]) return '';
    const last = draft.stages.length - 1;
    const mv = (label, onclick, disabled = false) => `<button type="button" onclick="${onclick}" ${disabled ? 'disabled' : ''}
      class="min-h-[44px] px-3 rounded-xl border-2 border-slate-300 bg-white font-semibold hover:bg-slate-50 disabled:opacity-40">${label}</button>`;
    // 移動（不方便拖曳時，也可以在這裡移）
    return `
      <div class="mb-3 rounded-xl bg-slate-50 border border-slate-200 p-2">
        <p class="text-sm font-semibold text-slate-700 mb-1">位置：第 ${a + 1} 階段${stage.tasks.length > 1 ? `（和其他 ${stage.tasks.length - 1} 個步驟同時進行）` : ''}</p>
        ${needPick(stage, a, { wide: false }) ? `<div class="mb-2">${needPick(stage, a, { wide: false })}</div>` : ''}
        <div class="flex flex-wrap gap-2">
          ${mv('⬆ 併到前一個階段', `App.wfTaskShift(${a}, ${b}, -1)`, a === 0)}
          ${mv('⬇ 併到後一個階段', `App.wfTaskShift(${a}, ${b}, 1)`, a === last)}
          ${mv('↕ 拆成自己一個階段', `App.wfTaskSplit(${a}, ${b})`, stage.tasks.length < 2)}
        </div>
      </div>
      ${taskEditor(stage.tasks[b], a, b, stage, users)}`;
  }
  if (kind === 'arrow') {
    const stage = draft.stages[a];
    if (!stage) return '';
    const names = stage.tasks.map((t) => `「${t.label || '未命名'}」`).join('、');
    const stages = draft.stages;
    const head = stage.otherwise ? `<p class="mb-2 rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-2 font-bold text-amber-900">↪ 這是「否則」的路：${esc(notText(groupConds(stages, a - 1)))}才走。可以再加條件（＝否則如果…），不加就是上面不符合都走這裡。</p>` : '';
    return `${head}${condRulesBox({ target: `s:${a}`, rules: stage.when || [], si: a, title: `進到第 ${a + 1} 階段（${names}）的箭頭`, hint: '只在符合時才走到這一階段。可以用申請內容，或前面步驟的結果（例如「主任審 核准了」）。不符合時怎麼走，在下面決定。' })}
      ${elseChoiceBox(a)}`;
  }
  if (kind === 'archive') return `<ol>${archiveEditor(draft, users, archives)}</ol>`;
  if (kind === 'quota') return quotaEditor(draft);
  if (kind === 'inventory') return inventoryEditor(draft, warehouses);
  if (kind === 'conflict') return conflictSettings({ ns: 'wf', c: draft.conflict, fields: draft.fields || [], extra: ['@applicant'], heading: false, sources: editorCtx.caps?.cfSources || [], flow: flowTimeList(draft) });
  if (kind === 'announce') return announceEditor(!draft.id, announce);
  return '';
}

/**
 * 方塊設定視窗
 * @param {object|null} back 從別的方塊打開的（例如步驟裡的「這一步要填的欄位」）：上面有「← 回到…」，按「✓ 完成」也回到那裡
 */
export function canvasBlockModal(block, ctx, back = null) {
  const titles = { basic: '① 這是什麼申請', field: '② 欄位', task: '③ 步驟', arrow: '🔀 箭頭上的條件', archive: '🗄️ 歸檔', quota: '📊 數量管控', inventory: '📦 庫存連動', conflict: '🗓️ 時間・排班表', announce: '📢 公告' };
  const backName = back ? back.name || titles[back.kind] || '上一個設定' : '';
  return `
    <div class="p-4">
      ${back ? `<button type="button" onclick="App.wfCloseBlock()" class="-mt-1 mb-1 min-h-[40px] text-left font-semibold text-blue-800 underline">← 回到${esc(backName)}</button>` : ''}
      <div class="flex items-center gap-3 mb-3">
        <h2 class="flex-1 text-xl font-extrabold">${esc(titles[block.kind] || '設定')}</h2>
        <button type="button" onclick="App.wfCloseBlock()" ${back ? `title="完成，回到${esc(backName)}"` : ''} class="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">✓ 完成${back ? '<span class="hidden sm:inline">，回上一層</span>' : ''}</button>
      </div>
      <div id="wf-modal-body">${canvasBlockBody(block, ctx)}</div>
    </div>`;
}
