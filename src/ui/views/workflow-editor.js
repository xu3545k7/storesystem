/** 流程設定：流程清單 + 流程編輯器（需 workflow.manage） */
import { esc } from '../../shared/html.js';
import { STEP_TYPES, APPROVE_MODES, EXECUTE_MODES, CONFIRM_MODES, modesOf, displayName } from '../../domain/constants.js';
import { EVERYONE, APPLICANT, UNIT_SUPERVISOR, WAREHOUSE_MANAGERS, parseSlot, slotLabel, namesOf, isOrgSlot, resolveSlot } from '../../domain/assignees.js';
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
import { autoMap, sourceOptions } from '../../domain/registers.js';
import { UI } from '../components.js';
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
  if (t.type === 'REGISTER') { const r = (editorCtx.registers || []).find((x) => x.id === t.register_id); return r ? `登記到「${r.icon || '📒'} ${r.name}」` : '登記到登記表'; }
  const modes = modesOf(t.type);
  const sep = t.mode === 'sequential' ? ' → ' : '、';
  return `${modes[t.mode]?.label || ''}：${who(t.assignees, names, sep)}`;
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

/** 流程預覽：填寫 → 階段 →（同時進行的步驟框起來）→ 歸檔 */
export function flowPreview(wf) {
  const arrow = '<span class="text-slate-500 font-bold" aria-hidden="true">→</span>';
  const parts = [UI.stepChip({ type: 'FORM', label: '填寫申請' })];
  const deductId = deductTaskOf(wf);
  (wf.stages || []).forEach((stage) => {
    // 扣庫存的步驟在預覽上標「📦 扣庫存」
    const chips = stage.tasks.map((t) => UI.stepChip(t.id === deductId ? { ...t, label: `${t.label}・${stockIcon(wf.inventory)}${stockVerb(wf.inventory)}` } : t)).join('');
    parts.push(stage.tasks.length > 1
      ? `<span class="inline-flex flex-wrap items-center gap-1 rounded-xl border-2 border-dashed border-blue-500 p-1"><span class="text-sm font-bold text-blue-800 px-1">⇉ 同時</span>${chips}</span>`
      : chips);
  });
  parts.push(UI.stepChip({ type: 'ARCHIVE', label: '歸檔' }));
  return parts.join(arrow);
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

export function workflowListView({ workflows, users, archives = [], warehouses = [], org = null, deleted = [] }) {
  const names = { ...namesOf(users), ...orgNames(org) };
  return `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-1">
      <h2 class="text-xl font-extrabold">⚙️ 流程設定</h2>
      <button onclick="App.openWorkflowEditor()" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 新增流程</button>
    </div>
    <p class="text-slate-700 mb-4">流程由「階段」組成：同一階段的步驟會<b>同時進行</b>，全部完成才進下一階段。審核可以排多位人員<b>依序審核</b>、<b>輪流分派</b>或<b>任一人審核</b>。</p>

    ${workflows.map((wf) => `
      <section class="${BOX} mb-3 ${wf.active ? '' : 'bg-slate-50'}">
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
              <p class="font-bold text-slate-700">第 ${i + 1} 階段${stage.tasks.length > 1 ? `<span class="ml-2 text-blue-800">⇉ ${stage.tasks.length} 個步驟同時進行</span>` : ''}</p>
              <ul class="mt-1 space-y-1">
                ${stage.tasks.map((t) => `<li class="flex flex-wrap items-center gap-2">${UI.stepChip(t)}<span class="text-slate-700">${esc(taskSummary(t, names))}</span></li>`).join('')}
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
function slotPicker({ path, slots, users, ordered = false, allowApplicant = false, allowUnitSupervisor = false, addLabel = '＋ 加入' }) {
  const { org } = editorCtx;
  const names = { ...namesOf(users), ...orgNames(org) };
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

  const opt = (value, label) => `<option value="${esc(value)}" ${chosen.has(value) ? 'disabled' : ''}>${esc(label)}</option>`;
  const allowWarehouse = allowUnitSupervisor && editorCtx.invEnabled;
  return `
    ${list}
    <select class="${INPUT}" aria-label="${esc(addLabel)}" onchange="App.wfAddSlot('${path}', this.value)">
      <option value="">${esc(addLabel)}…</option>
      ${allowUnitSupervisor ? opt(UNIT_SUPERVISOR, '申請人的單位主管（依申請人所屬單位自動決定）') : ''}
      ${allowWarehouse ? opt(WAREHOUSE_MANAGERS, `倉庫管理人員（${editorCtx.whs.length > 1 ? '申請的品項在哪個倉庫，就是那個倉庫' : editorCtx.warehouse?.name || '庫存連動所選倉庫'}的管理人，依「🔐 資料權限」設定）`) : ''}
      ${allowApplicant ? opt(APPLICANT, '申請人本人') : ''}
      ${unitGroups(org, active).map((g) => `<optgroup label="👥 ${esc(g.label)}">
        ${g.whole ? opt(g.whole, `整個${g.label}（${g.people.length} 人）`) : ''}
        ${g.titles.map((t) => opt(t.slot, `職稱：${t.title}（${t.count} 人，之後換人也適用）`)).join('')}
        ${g.people.map((u) => opt(`user:${u.id}`, displayName(u))).join('')}
      </optgroup>`).join('')}
    </select>
    ${orgPickRow(`op-${path.replace(/\./g, '-')}`, org, { allowApplicantUnit: allowUnitSupervisor, onAdd: `App.wfAddOrgSlot('${path}')` })}`;
}

/* ======================================================================
 * 欄位編輯
 * ====================================================================== */
function fieldEditor(f, i, draft) {
  const p = `fields.${i}`;
  const id = (s) => `ff-${i}-${s}`;
  let specific = '';
  const lineMax = f.type === 'itemlist' ? `
      <div>
        <label for="${id('lmax')}" class="block font-bold mb-1">每一樣最多領幾個</label>
        <input id="${id('lmax')}" type="number" inputmode="numeric" min="1" value="${esc(f.max ?? 99)}" class="${INPUT}" oninput="App.wfSet('${p}.max', this.value)">
      </div>
      <p class="sm:col-span-2 text-sm text-slate-600">申請人勾要的東西、各填數量，一張單最多 30 樣。</p>` : '';
  if (ITEM_TYPES.includes(f.type) && draft.inventory?.enabled && draft.inventory.item_field === f.key) {
    const whs = editorCtx.whs;
    specific = `
      <div class="sm:col-span-2 rounded-xl border-2 border-green-500 bg-green-50 p-3">
        <p class="font-bold text-green-900">📦 選項自動帶入${whs.length ? whs.map((w) => `「${esc(w.icon)} ${esc(w.name)}」`).join('') : '所選倉庫'}的品項${whs.length ? `（目前 ${whs.reduce((n, w) => n + (w.itemCount || 0), 0)} 個${whs.length > 1 ? '，申請時依倉庫分組' : ''}）` : ''}</p>
        <p class="text-sm text-green-900">倉庫新增或停用品項時，申請表單會馬上跟著變，不用回來改。</p>
      </div>${lineMax}`;
  } else if (ITEM_TYPES.includes(f.type)) {
    specific = `
      <div class="sm:col-span-2">
        <label for="${id('opt')}" class="block font-bold mb-1">選項（一行一個）</label>
        <textarea id="${id('opt')}" rows="4" class="${INPUT} py-2" oninput="App.wfOptions(${i}, this.value)">${esc((f.options || []).join('\n'))}</textarea>
      </div>${lineMax}`;
  } else if (f.type === 'stepper') {
    const num = (key, label, val) => `
      <div>
        <label for="${id(key)}" class="block font-bold mb-1">${label}</label>
        <input id="${id(key)}" type="number" inputmode="numeric" value="${esc(val ?? '')}" class="${INPUT}" oninput="App.wfSet('${p}.${key}', this.value)">
      </div>`;
    specific = `<div class="sm:col-span-2 grid grid-cols-3 gap-3">${num('min', '最小值', f.min)}${num('max', '最大值', f.max)}${num('default', '預設值', f.default)}</div>`;
  } else if (LINE_TYPES.includes(f.type)) {
    specific = `
      <div>
        <label for="${id('ph')}" class="block font-bold mb-1">提示文字（選填）</label>
        <input id="${id('ph')}" value="${esc(f.placeholder || '')}" maxlength="50" class="${INPUT}" oninput="App.wfSet('${p}.placeholder', this.value)">
      </div>
      <p class="text-sm text-slate-600 self-end">${{ person: '👤 先帶入填的人自己的名字，可以改。', unit: '🏢 先帶入填的人的單位，也可以從清單選別的單位。', phone: '📞 可以加分機，例如 02-1234-5678 轉 12。', text: '一行，最多 100 字。' }[f.type]}</p>`;
  } else if (['date', 'time', 'check'].includes(f.type)) {
    specific = `<p class="sm:col-span-2 text-sm text-slate-600">${{ date: '📅 先帶入今天，可以改。', time: '🕒 用時間選擇器填，例如 14:30。', check: '☑️ 打勾＝是。設成必填＝一定要勾（例如「已確認數量無誤」）。' }[f.type]}</p>`;
  } else {
    specific = `
      <div>
        <label for="${id('ph')}" class="block font-bold mb-1">提示文字（選填）</label>
        <input id="${id('ph')}" value="${esc(f.placeholder || '')}" maxlength="50" class="${INPUT}" oninput="App.wfSet('${p}.placeholder', this.value)">
      </div>
      <div>
        <label for="${id('max')}" class="block font-bold mb-1">字數上限</label>
        <input id="${id('max')}" type="number" inputmode="numeric" value="${esc(f.maxLength ?? 500)}" class="${INPUT}" oninput="App.wfSet('${p}.maxLength', this.value)">
      </div>`;
  }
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
          <label for="${id('type')}" class="block font-bold mb-1">類型</label>
          <select id="${id('type')}" class="${INPUT}" onchange="App.wfFieldType(${i}, this.value)">
            ${Object.entries(FIELD_TYPES).map(([k, v]) => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </div>
        ${specific}
        ${fillAtPicker(f, i, draft)}
      </div>
      <div class="flex flex-wrap gap-x-4 mt-2">
        <label class="${CHECK}"><input type="checkbox" class="${CHECKBOX}" ${f.required ? 'checked' : ''} onchange="App.wfSet('${p}.required', this.checked)">必填</label>
        ${draft.quota?.enabled && draft.quota.reason_field === f.key ? `<span class="text-sm font-semibold text-amber-800">${f.required ? '（已設為一律必填）' : '平常選填；超過單位上限時自動變必填，當作需求說明'}</span>` : ''}
        <label class="${CHECK}"><input type="checkbox" class="${CHECKBOX}" ${(draft.summary_fields || []).includes(f.key) ? 'checked' : ''} onchange="App.wfToggle('summary_fields', '${esc(f.key)}', this.checked)">顯示在卡片摘要</label>
      </div>
    </li>`;
}

/** 流程裡可以填欄位的步驟（審核、處理、確認），依階段順序 */
const fillTasks = (draft) => (draft.stages || []).flatMap((st, si) => st.tasks.map((t) => ({ ...t, si }))).filter((t) => FILL_TASK_TYPES.includes(t.type));

/** 「什麼時候填」：申請時（申請人）或流程中某一步（經手的人按下去時填） */
function fillAtPicker(f, i, draft) {
  const tasks = fillTasks(draft);
  const locked = [draft.inventory, draft.quota].some((c) => c?.enabled && [c.item_field, c.qty_field].includes(f.key));
  if (locked) return '';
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

/** 步驟設定裡：這一步要填的欄位，可以直接加（途中才填） */
function stepFieldsBox(t, draft) {
  if (!FILL_TASK_TYPES.includes(t.type) || !t.id) return '';
  const mine = (draft.fields || []).map((f, i) => ({ f, i })).filter(({ f }) => f.fill_at === t.id);
  const add = [['text', '🔤 一行文字'], ['textarea', '📝 多行文字'], ['date', '📅 日期'], ['time', '🕒 時間'], ['person', '👤 姓名'], ['stepper', '🔢 數字'], ['check', '☑️ 是／否'], ['select', '🔽 下拉選單']];
  return `
    <div class="mt-3 rounded-xl border-2 border-dashed border-slate-400 bg-white/70 p-2">
      <p class="font-bold">✏️ 這一步要填的欄位${mine.length ? `（${mine.length}）` : '（選填）'}</p>
      <p class="text-sm text-slate-600">輪到的人按下去時跳出來填，例如「處理結果」「完成日期」「經手人」。</p>
      ${mine.length ? `<ul class="mt-1 flex flex-wrap gap-1.5">${mine.map(({ f, i }) => `<li><button type="button" onclick="App.wfOpenBlock('field', ${i})" class="min-h-[40px] px-3 rounded-xl border-2 border-slate-300 bg-white font-semibold hover:bg-slate-50">${esc(f.label || '（未命名）')}${f.required ? ' <span class="text-red-700">*</span>' : ''}<span class="text-sm font-normal text-slate-600">・${esc(FIELD_TYPES[f.type] || '')}</span></button></li>`).join('')}</ul>` : ''}
      <div class="mt-1 flex flex-wrap gap-1">${add.map(([type, label]) => `<button type="button" onclick="App.wfAddStepField('${esc(t.id)}', '${type}')" class="min-h-[40px] px-2 rounded-lg border border-dashed border-blue-500 bg-white text-sm font-semibold text-blue-800 hover:bg-blue-50">＋ ${label}</button>`).join('')}</div>
    </div>`;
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

function taskEditor(t, si, ti, stage, users) {
  const p = `stages.${si}.tasks.${ti}`;
  const id = (k) => `tk-${si}-${ti}-${k}`;
  const type = STEP_TYPES[t.type];
  let body = '';

  if (t.type === 'REGISTER') {
    body = `
      <p class="mt-2 rounded-lg bg-white border-2 border-lime-500 px-3 py-2 text-lime-900">📒 流程走到這一步時，自動在登記表<b>登記一筆</b>（欄位從單據帶入），不用等到結案。例如「審核通過 → 先登記到鑰匙借用表」。</p>
      ${registerPicker({ path: p, regId: t.register_id, map: t.register_map, draft: editorCtx.draft, optional: false })}`;
  } else if (t.type === 'NOTIFY') {
    body = `
      <p class="font-bold mt-3 mb-1">要通知誰？</p>
      ${slotPicker({ path: `${p}.targets`, slots: t.targets || [], users, allowApplicant: true, allowUnitSupervisor: true, addLabel: '＋ 加入通知對象' })}
      <p class="text-sm text-slate-600 mt-1">選職稱會通知該職稱的所有人；被通知的人可以檢視這張單據。</p>`;
  } else if (t.type === 'CONFIRM') {
    body = `
      <p class="mt-2 rounded-lg bg-white border-2 border-teal-400 px-3 py-2 text-teal-900">「確認」和「審核」很像，但不是決定准不准，而是請某人<b>確認一件事</b>，例如東西有沒有領到、有沒有修好。按「⚠️ 有問題」不會結束這張單：會通知前一步實際經手的人（例如發東西的人）處理，處理好再確認一次。經手的人也可以按「🔔 提醒確認」。</p>
      <p class="font-bold mt-3 mb-1">確認方式</p>
      ${modeRadios(id('mode'), `${p}.mode`, t.mode, CONFIRM_MODES)}
      <p class="font-bold mt-3 mb-1">由誰確認</p>
      <p class="text-sm text-slate-600 mb-1">通常是申請人：確認自己有領到、有修好。</p>
      ${slotPicker({ path: `${p}.assignees`, slots: t.assignees || [], users, allowApplicant: true, allowUnitSupervisor: true, addLabel: '＋ 加入確認的人' })}
      <div class="mt-3">
        <label for="${id('btn')}" class="block font-bold mb-1">確認按鈕文字</label>
        <input id="${id('btn')}" value="${esc(t.action_text || '')}" maxlength="10" placeholder="例：已領到、已修好" class="${INPUT}" oninput="App.wfSet('${p}.action_text', this.value)">
      </div>
      <p class="font-bold mt-3 mb-1">有問題時，另外通知誰（選填）</p>
      <p class="text-sm text-slate-600 mb-1">一定會通知前一步實際經手的人；需要的話可以再加人，例如單位主管。</p>
      ${slotPicker({ path: `${p}.problem_notify`, slots: t.problem_notify || [], users, allowApplicant: false, allowUnitSupervisor: true, addLabel: '＋ 加入通知對象' })}
      <label class="${CHECK}"><input type="checkbox" class="${CHECKBOX}" ${t.notify_assignee !== false ? 'checked' : ''} onchange="App.wfSet('${p}.notify_assignee', this.checked)">輪到時通知確認的人</label>`;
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
      ${(t.assignees || []).includes(UNIT_SUPERVISOR) ? `<div class="text-sm text-blue-900 mt-1 flex flex-wrap items-center gap-2"><span>ℹ️「申請人的單位主管」會依申請人所屬單位，找「🏢 單位與上限」裡設定的主管；申請人自己是主管時會排除，沒有其他主管則由管理員代理。</span>${editorCtx.caps.editUnits ? jumpLink('前往設定各單位主管', "App.jumpTo('units')") : ''}</div>` : ''}
      ${(t.assignees || []).includes(WAREHOUSE_MANAGERS) ? `<div class="text-sm text-blue-900 mt-1 flex flex-wrap items-center gap-2"><span>ℹ️「倉庫管理人員」就是庫存連動所選倉庫的管理人${editorCtx.whs.length > 1 ? '（申請的品項在哪個倉庫，就交給那個倉庫的管理人：' + editorCtx.whs.map((w) => `${esc(w.name)} ${esc(w.managerNames?.join('、') || '尚未設定')}`).join('；') + '）' : editorCtx.warehouse ? `（目前：${esc(editorCtx.warehouse.managerNames?.join('、') || '尚未設定')}）` : ''}；換人時進行中的單也會跟著換。</span>${editorCtx.caps.editAccess ? editorCtx.whs.map((w) => setLink(editorCtx.whs.length > 1 ? `設定「${w.name}」管理人員` : '設定倉庫管理人員', `App.wfWarehouseAccess('${esc(w.id)}')`)).join('') : ''}</div>` : ''}
      ${isApprove ? '' : `
        <div class="mt-3">
          <label for="${id('btn')}" class="block font-bold mb-1">完成按鈕文字</label>
          <input id="${id('btn')}" value="${esc(t.action_text || '')}" maxlength="10" placeholder="例：已維修完成" class="${INPUT}" oninput="App.wfSet('${p}.action_text', this.value)">
        </div>
        <label class="${CHECK} mt-1"><input type="checkbox" class="${CHECKBOX}" ${t.require_note ? 'checked' : ''} onchange="App.wfSet('${p}.require_note', this.checked)">處理時必須填寫備註</label>`}
      <label class="${CHECK}"><input type="checkbox" class="${CHECKBOX}" ${t.notify_assignee !== false ? 'checked' : ''} onchange="App.wfSet('${p}.notify_assignee', this.checked)">輪到時通知${role}</label>`;
  }

  return `
    <div class="rounded-xl border-2 p-3 ${type.chip}">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-bold">${type.icon} ${esc(type.name)}</span>
        <span class="flex-1"></span>
        <button type="button" onclick="App.wfRemoveTask(${si}, ${ti})" aria-label="刪除這個步驟" class="${SMALL_BTN} border-red-600 text-red-700 hover:bg-red-50">刪除步驟</button>
      </div>
      ${deductToggle(t)}
      <div class="mt-2">
        <label for="${id('label')}" class="block font-bold mb-1">步驟名稱</label>
        <input id="${id('label')}" value="${esc(t.label)}" maxlength="20" class="${INPUT}" oninput="App.wfSet('${p}.label', this.value)">
      </div>
      ${body}
      ${stepFieldsBox(t, editorCtx.draft)}
    </div>`;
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
        ${parallel ? `<span class="rounded-full bg-blue-100 text-blue-900 px-3 py-0.5 font-bold">⇉ ${stage.tasks.length} 個步驟同時進行</span>` : ''}
        <span class="flex-1"></span>
        <button type="button" onclick="App.wfMove('stages', ${si}, -1)" ${si === 0 ? 'disabled' : ''} aria-label="第 ${si + 1} 階段往前" class="${SMALL_BTN}">↑</button>
        <button type="button" onclick="App.wfMove('stages', ${si}, 1)" ${si === draft.stages.length - 1 ? 'disabled' : ''} aria-label="第 ${si + 1} 階段往後" class="${SMALL_BTN}">↓</button>
        <button type="button" onclick="App.wfRemove('stages', ${si})" aria-label="刪除第 ${si + 1} 階段" class="${SMALL_BTN} border-red-600 text-red-700 hover:bg-red-50">刪除階段</button>
      </div>
      <div class="grid gap-3 ${parallel ? 'xl:grid-cols-2' : ''}">
        ${stage.tasks.map((t, ti) => taskEditor(t, si, ti, stage, users)).join('')}
      </div>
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

/** 數量管控：哪個欄位是品項、哪個是數量；上限在「單位與上限」設定 */
function quotaEditor(draft) {
  const q = draft.quota;
  const selects = draft.fields.filter((f) => ITEM_TYPES.includes(f.type));

  const opt = (f, cur) => `<option value="${esc(f.key)}" ${cur === f.key ? 'selected' : ''}>${esc(f.label || '（未命名欄位）')}</option>`;
  return `
    <section class="${BOX} mb-4" aria-labelledby="h-quota">
      <h3 id="h-quota" class="font-extrabold text-lg mb-1">📊 數量管控（單位領用上限）</h3>
      <p class="text-slate-700 mb-2">開啟後，會依申請人所屬單位的上限檢查；超量時申請人要說明額外需求，並先由單位主管審核（結果永久記錄）。各單位的上限在「🏢 單位與上限」設定。</p>
      <div class="flex flex-wrap items-center gap-3">${onOffSwitch(q.enabled, `App.wfSet('quota.enabled', ${!q.enabled}, true)`, '數量管控')}<span class="font-semibold">此流程要管控領用數量</span></div>
      ${q.enabled && editorCtx.caps.editUnits ? `<div class="mt-1 flex flex-wrap items-center gap-2">${draft.id
        ? jumpLink('前往設定各單位上限', "App.jumpTo('units')")
        : '<span class="text-sm text-slate-600">先儲存這個流程，才能到「🏢 單位與上限」設定各單位的上限。</span>'}</div>` : ''}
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
      <label class="${CHECK} mt-1"><input type="checkbox" class="${CHECKBOX}" ${a.include_rejected ? 'checked' : ''} onchange="App.wfSet('archive.include_rejected', this.checked)">被駁回的單據也要歸檔</label>
      <p class="font-bold mt-2 mb-1">歸檔時通知（選填，例如檔案保管人）</p>
      ${slotPicker({ path: 'archive.notify', slots: a.notify || [], users, allowApplicant: true, allowUnitSupervisor: true, addLabel: '＋ 加入歸檔通知對象' })}
      ${registerArchive(draft)}
    </li>`;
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
  const opts = sourceOptions(draft.fields || []);
  const map = rawMap || {};
  const sel = `wf-register-${path.replace(/\./g, '-')}`;
  const labelOf = (v) => opts.find((o) => o.v === v)?.label || '';
  const row = (f) => {
    const cur = map[f.key] ?? '';
    return `<tr class="border-t border-green-200">
      <th scope="row" class="py-1 pr-2 text-left font-semibold whitespace-nowrap">${esc(f.label)}${f.required ? '<span class="text-red-700">＊</span>' : ''}</th>
      <td class="py-1"><select aria-label="「${esc(f.label)}」從哪裡帶入" onchange="App.wfRegMap('${path}', '${esc(f.key)}', this.value)" class="w-full min-h-[44px] rounded-xl border-2 border-slate-400 px-2 bg-white">
        <option value="" ${cur === '' ? 'selected' : ''}>${auto[f.key] ? `自動：${esc(labelOf(auto[f.key]))}` : '（不帶入，之後人工補）'}</option>
        ${auto[f.key] ? `<option value="-" ${cur === '-' ? 'selected' : ''}>（不帶入，之後人工補）</option>` : ''}
        ${opts.map((o) => `<option value="${esc(o.v)}" ${cur === o.v ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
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
        <table class="w-full"><tbody>${reg.fields.map(row).join('')}</tbody></table>
        ${missing.length ? `<p class="text-sm font-semibold text-amber-800">⚠ 必填的「${esc(missing.map((f) => f.label).join('、'))}」沒有帶入：會先登記，標「待補」讓人補上。</p>` : ''}`
        : `<p class="text-sm text-slate-600">${optional ? '例如「鑰匙借用」申請結案後，自動記到「🔑 鑰匙借用登記」。' : '先選登記表，再設定每個欄位從哪裡帶入。'}</p>`}`;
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
export function workflowEditorView({ draft, users, errors = [], archives = [], registers = [], categories = [], warehouses = [], caps = {}, org = null, announce = { enabled: false, message: '' }, tplOpen = false }) {
  const isNewFlow = !draft.id;
  setEditorCtx({ draft, warehouses, caps, org, registers });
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
        <button type="button" onclick="App.wfAddField()" class="mt-3 min-h-[48px] px-4 rounded-xl border-2 border-dashed border-blue-600 text-blue-800 font-bold hover:bg-blue-50">＋ 新增欄位</button>
      </section>

      ${quotaEditor(draft)}
      ${inventoryEditor(draft, warehouses)}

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

function setEditorCtx({ draft, warehouses = [], caps = {}, org = null, registers = [] }) {
  editorCtx = {
    org, registers, draft,
    invEnabled: !!draft.inventory?.enabled, caps, direction: draft.inventory?.direction === 'in' ? 'in' : 'out',
    // 庫存連動勾的倉庫（可以好幾個，依勾的順序）；warehouse = 第一個（只有一個時的說明用）
    whs: warehouseIdsOf(draft.inventory).map((id) => warehouses.find((w) => w.id === id)).filter(Boolean),
    deductTaskId: draft.inventory?.enabled ? draft.inventory.deduct_task_id : null,
  };
  editorCtx.warehouse = editorCtx.whs[0] || null;
}

/** 上方：返回、標題、顯示方式切換（方塊／詳細）、📐 模板 */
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
        </div>
        <button type="button" onclick="App.wfTemplates()" aria-pressed="${tplOpen}" title="叫出模板放在旁邊：整段插入，或拿來當基底"
          class="min-h-[44px] px-3 rounded-xl border-2 font-bold ${tplOpen ? 'lg:bg-violet-700 lg:text-white' : ''} border-violet-600 bg-white text-violet-800 hover:bg-violet-50">📐 模板</button>
        <button type="button" onclick="App.saveAsTemplate()" title="把現在的流程存成模板，之後可以拿來用" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-300 bg-white font-bold hover:bg-slate-100">💾 存成模板</button>
        ${draft.id ? `<button type="button" onclick="App.deleteThing('workflow', '${esc(draft.id)}')" title="刪除這個申請業務（之後可以在流程設定最下面恢復）" class="min-h-[44px] px-3 rounded-xl border-2 border-red-600 bg-white text-red-700 font-bold hover:bg-red-50">🗑 刪除</button>` : ''}
      </div>
    </div>
    ${!draft.id ? `
      <div class="mb-3 rounded-2xl border-2 border-violet-300 bg-violet-50 p-3 flex flex-wrap items-center gap-2 ${tplOpen ? 'lg:hidden' : ''}">
        <span class="flex-1 min-w-[200px]">📐 不想從頭拉？可以拿<b>模板</b>或<b>現有的流程</b>當基底，或整段插入。</span>
        <button type="button" onclick="App.wfTemplates(true)" class="min-h-[44px] px-3 rounded-xl bg-violet-700 text-white font-bold hover:bg-violet-800">📐 看模板</button>
      </div>` : ''}`;
}

/* ======================================================================
 * 🧩 方塊模式（top-down）：先把流程拉出大概，再點每個方塊設定細節
 * ====================================================================== */
const PALETTE_TASKS = ['NOTIFY', 'APPROVE', 'EXECUTE', 'CONFIRM', 'REGISTER'];
const PALETTE_FIELDS = [['text', '🔤 一行文字'], ['textarea', '📝 多行文字'], ['date', '📅 日期'], ['time', '🕒 時間'], ['person', '👤 姓名'], ['unit', '🏢 單位'], ['phone', '📞 電話'], ['stepper', '🔢 數字'], ['check', '☑️ 是／否'], ['select', '🔽 下拉選單'], ['itemlist', '🧺 品項清單']];

/** 每個方塊還缺什麼（顯示 ⚠；完整檢查仍以 validateWorkflow 為準） */
export function blockIssues(draft) {
  const out = { basic: [], fields: {}, tasks: {}, archive: [], quota: [], inventory: [] };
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
    if (!['NOTIFY', 'REGISTER'].includes(t.type) && !(t.assignees || []).length) list.push(`還沒設定${{ APPROVE: '誰審核', CONFIRM: '誰確認' }[t.type] || '誰處理'}`);
    if (list.length) out.tasks[`${si}.${ti}`] = list;
  }));
  if (!draft.archive?.target_id) out.archive.push('還沒選歸檔到哪裡');
  // 數量在品項清單的每一行裡，不用另外的數量欄位
  if (draft.quota?.enabled && !draft.quota.item_field) out.quota.push('還沒選品項欄位');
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
export function workflowCanvasView({ draft, users, errors = [], archives = [], registers = [], warehouses = [], caps = {}, org = null, announce = { enabled: false }, tplOpen = false, sel = null }) {
  setEditorCtx({ draft, warehouses, caps, org, registers });
  const names = { ...namesOf(users), ...orgNames(org) };
  const iss = blockIssues(draft);
  const total = iss.basic.length + Object.keys(iss.fields).length + Object.keys(iss.tasks).length + iss.archive.length + iss.quota.length + iss.inventory.length;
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
  // 選好的方塊：紫色外框＋☑；一起拖曳移動（按住 Option／Alt＝複製），拖到 📐 模板＝存成模板
  const picked = (kind, id) => !!sel && (kind === 'task' ? sel.tasks : sel.fields).includes(id);
  const tick = (on) => (on ? '<span class="absolute bottom-1 right-2 text-xl leading-none text-violet-700" aria-hidden="true">☑</span>' : '');
  // 🗑 方塊右上角就能刪（不用先點開）；刪了可以按「↩ 復原」
  const trash = (onclick, label) => `<button type="button" onclick="${onclick}" aria-label="刪除${esc(label)}" title="刪除（可以復原）"
    class="absolute -top-3 -right-3 z-10 w-9 h-9 rounded-full border-2 border-slate-300 bg-white text-base leading-none shadow-sm hover:border-red-600 hover:bg-red-50 focus:border-red-600">🗑</button>`;
  const selCls = (on) => (on ? 'ring-4 ring-violet-500' : '');
  const allTasks = (draft.stages || []).flatMap((st) => st.tasks);
  const nSelT = sel ? allTasks.filter((t) => sel.tasks.includes(t.id)).length : 0;
  const nSelF = sel ? (draft.fields || []).filter((f) => sel.fields.includes(f.key)).length : 0;
  const hasSel = nSelT + nSelF > 0;

  const taskBlock = (t, si, ti) => {
    const bad = iss.tasks[`${si}.${ti}`];
    const type = STEP_TYPES[t.type];
    const on = picked('task', t.id);
    return `
      <div data-sel-task="${esc(t.id)}" ${on && nSelT > 1 ? `data-drag-count="${nSelT}"` : ''} draggable="true" data-drag-kind="task" ondragstart="App.wfTaskDragStart(event, ${si}, ${ti})" ondragend="App.wfDragEnd()" class="relative rounded-2xl"
        ${editorCtx.invEnabled && DEDUCT_TYPES.includes(t.type) ? `data-wf-drop data-drop-zone="deduct" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfDeductDrop(event, '${esc(t.id)}')"` : ''}>
        <button type="button" onclick="App.wfBlockClick(event, 'task', ${si}, ${ti}, '${esc(t.id)}')" ${hasSel ? `aria-pressed="${on}"` : ''} class="relative w-full ${blockCls(bad)} ${type.chip} ${selCls(on)}">
          ${tick(on)}
          <span class="block font-extrabold pr-6">${type.icon} ${esc(t.label || '（未命名）')}</span>
          <span class="block text-sm text-slate-700 ${on ? 'pr-6' : ''}">${bad ? '' : esc(taskSummary(t, names))}</span>
          ${warn(bad)}
        </button>
        ${trash(`App.wfDeleteBlock('task', ${si}, ${ti})`, `步驟「${t.label || '未命名'}」`)}
        ${t.id === deductId ? deductTag(t) : ''}
      </div>`;
  };
  // 兩個階段之間可以放（＝新的一個階段）。電腦：由左到右，中間 →；手機：由上到下，中間 ↓
  const dropZone = (pos) => `
    <div data-wf-drop data-drop-zone="task template" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfDropNewStage(event, ${pos})" data-flow-sep
      class="flex flex-col gap-1 md:self-stretch min-h-[36px] md:min-w-[44px] items-center justify-center rounded-xl border-2 border-dashed border-transparent hover:border-blue-400 text-2xl md:text-base leading-none text-slate-400" title="拖到這裡＝新的一個階段（模板也可以拖到這裡插入）"><span class="md:hidden" aria-hidden="true">↓</span><span class="hidden md:inline" data-flow-arrow aria-hidden="true">→</span></div>`;
  // 流程自動換行（電腦）：每一段＝「箭頭＋方塊」，換行時一起走；換行的地方由 flow-wrap.js 畫線接到下一排的第一個
  const unit = (inner) => `<div data-flow-unit class="flex flex-col md:flex-row items-stretch gap-1">${inner}</div>`;

  return `
    <div id="wf-editor" data-mode="blocks">
      ${editorHead(draft, 'blocks', tplOpen)}
      <p class="text-slate-700 mb-1">先把流程<b>拉出大概</b>：從下面把「通知／審核／處理／確認」方塊拖進流程<span class="md:hidden">（手機：按住再拖）</span>，或直接點一下加到最後；之後再<b>點每個方塊</b>設定細節。</p>
      <p class="text-sm text-slate-600 mb-3">黃色 ⚠ 表示還沒設定好；沒設定完也可以「先存草稿」，草稿不會上線。${draft.id ? '修改只套用到之後送出的新單據。' : ''}</p>
      ${errors.length ? `<div role="alert" class="rounded-2xl border-2 border-red-600 bg-red-50 p-3 mb-3"><p class="font-bold text-red-800">要上線前還需要：</p><ul class="list-disc pl-6 text-red-800">${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}

      <section class="mb-4" aria-label="基本資料">
        <h3 class="font-extrabold text-lg mb-2">① 這是什麼申請</h3>
        <button type="button" onclick="App.wfOpenBlock('basic')" class="w-full ${blockCls(iss.basic.length)}">
          <span class="text-3xl align-middle" aria-hidden="true">${esc(draft.icon || '📋')}</span>
          <span class="align-middle text-lg font-extrabold">${esc(draft.name || '（還沒命名）')}</span>
          ${draft.prefix ? `<span class="ml-2 font-mono text-slate-600">${esc(draft.prefix)}</span>` : ''}
          ${draft.category ? `<span class="ml-2 rounded-md bg-slate-100 px-2 py-0.5 text-sm">${esc(draft.category)}</span>` : ''}
          <span class="block text-sm text-slate-700">可以申請：${everyone ? '所有人' : esc((draft.start_by || []).map((x) => slotLabel(x, names)).join('、') || '（未設定）')}</span>
          ${warn(iss.basic)}
        </button>
      </section>

      <section class="mb-4" aria-label="表單" data-marquee>
        <div class="flex flex-wrap items-center gap-2 mb-2">
          <h3 class="font-extrabold text-lg">② 要填什麼</h3>
          <span class="text-sm text-slate-600">拖曳或點一下加入：</span>
          ${PALETTE_FIELDS.map(([type, label]) => `<button type="button" draggable="true" data-drag-kind="field" ondragstart="App.wfPaletteDragStart(event, 'field', '${type}')" ondragend="App.wfDragEnd()"
            onclick="App.wfPaletteAdd('field', '${type}')" class="min-h-[40px] px-3 rounded-xl border-2 border-dashed border-blue-500 bg-white font-semibold hover:bg-blue-50 cursor-grab">＋ ${label}</button>`).join('')}
        </div>
        <div data-wf-drop data-drop-zone="field" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfDropField(event)" class="flex flex-wrap gap-2 rounded-2xl border-2 border-dashed border-slate-300 p-2 min-h-[64px]">
          ${(draft.fields || []).map((f, i) => `
            <div data-sel-field="${esc(f.key)}" ${picked('field', f.key) && nSelF > 1 ? `data-drag-count="${nSelF}"` : ''} draggable="true" data-drag-kind="field" ondragstart="App.wfFieldDragStart(event, ${i})" ondragend="App.wfDragEnd()" class="relative">
            <button type="button" onclick="App.wfBlockClick(event, 'field', ${i}, null, '${esc(f.key)}')" ${hasSel ? `aria-pressed="${picked('field', f.key)}"` : ''} class="relative h-full ${blockCls(iss.fields[i])} min-w-[140px] ${selCls(picked('field', f.key))}">
              ${tick(picked('field', f.key))}
              <span class="block font-bold pr-6">${esc(f.label || '（未命名）')}${f.required ? ' <span class="text-red-700">*</span>' : ''}</span>
              <span class="block text-sm text-slate-600 ${picked('field', f.key) ? 'pr-6' : ''}">${esc(FIELD_TYPES[f.type] || '')}${ITEM_TYPES.includes(f.type) && f.key === (draft.inventory?.enabled ? draft.inventory.item_field : '') ? '・選項來自倉庫' : ''}${f.fill_at ? `<span class="block font-semibold text-slate-700">🕒 途中填：${esc(fillTasks(draft).find((t) => t.id === f.fill_at)?.label || '?')}</span>` : ''}</span>
              ${warn(iss.fields[i])}
            </button>${trash(`App.wfDeleteBlock('field', ${i})`, `欄位「${f.label || '未命名'}」`)}</div>`).join('') || '<p class="p-2 text-slate-500">把上面的欄位拖進來</p>'}
        </div>
      </section>

      <section class="mb-4" aria-label="流程" data-marquee>
        <div class="flex flex-wrap items-center gap-2 mb-2">
          <h3 class="font-extrabold text-lg">③ 誰來處理<span class="hidden md:inline">（由左到右，一排排下去；同一欄的步驟同時進行）</span><span class="md:hidden">（由上到下；同一格裡的步驟同時進行）</span></h3>
        </div>
        <p class="text-sm text-slate-600 mb-1">💡 一次選好幾個：<span class="hidden md:inline">在空白處按住滑鼠<b>拖出框框</b>，或按住 Shift／⌘ 點方塊</span><span class="md:hidden">按住方塊<b>不動再放開</b></span>。選好的可以<b>一起拖</b>到別的位置<span class="hidden md:inline">（按住 Option／Alt 拖＝複製一份）</span>，拖到 📐 模板＝存成模板<span class="hidden md:inline">，按 Delete 鍵＝刪除</span>。方塊右上角的 🗑＝刪除這一個。</p>
        <div class="flex flex-wrap items-center gap-2 mb-2">
          <span class="text-sm text-slate-600">拖進流程，或點一下加到最後：</span>
          ${PALETTE_TASKS.map((type) => `<button type="button" draggable="true" data-drag-kind="task" ondragstart="App.wfPaletteDragStart(event, 'task', '${type}')" ondragend="App.wfDragEnd()"
            onclick="App.wfPaletteAdd('task', '${type}')" class="min-h-[44px] px-3 rounded-xl border-2 border-dashed font-bold cursor-grab ${STEP_TYPES[type].chip}">${STEP_TYPES[type].icon} ${esc(STEP_TYPES[type].name)}</button>`).join('')}
          ${draft.inventory?.enabled && !host ? `<span draggable="true" data-drag-kind="deduct" ondragstart="App.wfDeductDragStart(event)" ondragend="App.wfDragEnd()" role="note"
            title="拖到某一步（審核、處理、確認）下面：那一步完成時自動${stockVerb(draft.inventory)}"
            class="min-h-[44px] inline-flex items-center px-3 rounded-xl border-2 border-amber-500 bg-amber-50 font-bold text-amber-900 cursor-grab select-none">${stockIcon(draft.inventory)} ${stockVerb(draft.inventory)}：拖到某一步上<span class="md:hidden font-normal">（或點步驟勾選）</span></span>` : ''}
        </div>
        <p class="md:hidden text-sm text-slate-600 mb-1">要調整位置：按住步驟拖到別的階段或兩個階段中間的 ↓；也可以點步驟，在裡面按「併到前／後一個階段」或「拆成自己一個階段」。</p>
        <div data-flow-wrap class="relative flex flex-col md:flex-row md:flex-wrap items-stretch gap-1 md:gap-y-8 p-1">
            ${unit(`<div data-flow-node class="md:w-40 rounded-2xl border-2 p-3 ${STEP_TYPES.FORM.chip}"><span class="font-bold">📝 填寫申請</span><span class="block text-sm">申請人送出表單</span></div>`)}
            ${(draft.stages || []).map((st, si) => unit(`${dropZone(si)}
              <div data-flow-node data-wf-drop data-drop-zone="task" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfDropStage(event, ${si})"
                class="w-full md:w-60 rounded-2xl border-2 ${st.tasks.length > 1 ? 'border-blue-500' : 'border-slate-300'} bg-slate-50 p-2 space-y-2">
                <div class="flex items-center gap-1">
                  <span class="flex-1 text-sm font-bold text-slate-600">第 ${si + 1} 階段${st.tasks.length > 1 ? `・${st.tasks.length} 個同時進行` : ''}</span>
                  <button type="button" onclick="App.wfMove('stages', ${si}, -1)" ${si === 0 ? 'disabled' : ''} aria-label="第 ${si + 1} 階段往前" class="w-10 h-10 rounded-lg hover:bg-white disabled:opacity-30"><span class="md:hidden">↑</span><span class="hidden md:inline">←</span></button>
                  <button type="button" onclick="App.wfMove('stages', ${si}, 1)" ${si === draft.stages.length - 1 ? 'disabled' : ''} aria-label="第 ${si + 1} 階段往後" class="w-10 h-10 rounded-lg hover:bg-white disabled:opacity-30"><span class="md:hidden">↓</span><span class="hidden md:inline">→</span></button>
                </div>
                ${st.tasks.map((t, ti) => taskBlock(t, si, ti)).join('')}
                <div data-drop-slot="task"></div>
                <div class="flex gap-1">${PALETTE_TASKS.map((type) => `<button type="button" onclick="App.wfAddTask(${si}, '${type}')" title="在這一欄加「${STEP_TYPES[type].name}」（同時進行）"
                  class="flex-1 min-h-[36px] rounded-lg border border-dashed border-slate-400 text-sm hover:bg-white">＋${STEP_TYPES[type].icon}</button>`).join('')}</div>
              </div>`)).join('')}
            ${unit(`${dropZone((draft.stages || []).length)}
            <button type="button" data-flow-node onclick="App.wfOpenBlock('archive')" class="w-full md:w-48 ${blockCls(iss.archive.length)} ${STEP_TYPES.ARCHIVE.chip}">
              <span class="block font-bold">🗄️ 歸檔</span>
              <span class="block text-sm">${target ? esc(target.name) : ''}</span>
              ${(() => { const r = (editorCtx.registers || []).find((x) => x.id === draft.archive?.register_id); return r ? `<span class="block text-sm font-semibold">＋ ${esc(r.icon || '📒')} ${esc(r.name)}</span>` : ''; })()}
              ${warn(iss.archive)}
            </button>`)}
        </div>
      </section>

      <section class="mb-4" aria-label="其他設定">
        <h3 class="font-extrabold text-lg mb-2">④ 其他（需要時再開）</h3>
        <div class="grid gap-2 sm:grid-cols-3">
          ${optionTile({ kind: 'quota', title: '📊 數量管控', on: !!draft.quota?.enabled, text: draft.quota?.enabled ? '依單位上限檢查' : '不管控數量', issues: iss.quota })}
          ${optionTile({ kind: 'inventory', title: '📦 庫存連動', on: !!draft.inventory?.enabled, text: draft.inventory?.enabled ? `從${editorCtx.whs.length ? editorCtx.whs.map((w) => `「${esc(w.name)}」`).join('') : '「？」'}${draft.inventory.direction === 'in' ? '入庫' : '領'}` : '不動庫存', issues: iss.inventory })}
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
        <span class="w-full text-sm ${total ? 'text-amber-800 font-semibold' : 'text-green-800 font-semibold'}">${total ? `⚠ 還有 ${total} 個方塊沒設定好（可以先存草稿）` : '✓ 方塊都設定好了'}</span>
        <button type="button" onclick="App.wfCancel()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">取消</button>
        <button type="button" onclick="App.wfSave(true)" class="flex-1 min-h-[52px] rounded-xl border-2 border-blue-600 bg-white text-blue-800 font-bold hover:bg-blue-50">先存草稿</button>
        <button type="button" onclick="App.wfSave()" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">儲存流程</button>
      </div>
    </div>`;
}

/** 方塊點開後的設定內容（共用詳細模式的表單） */
export function canvasBlockBody(block, { draft, users, archives = [], registers = [], warehouses = [], caps = {}, org = null, categories = [], announce = { enabled: false } }) {
  setEditorCtx({ draft, warehouses, caps, org, registers });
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
        <div class="flex flex-wrap gap-2">
          ${mv('⬆ 併到前一個階段', `App.wfTaskShift(${a}, ${b}, -1)`, a === 0)}
          ${mv('⬇ 併到後一個階段', `App.wfTaskShift(${a}, ${b}, 1)`, a === last)}
          ${mv('↕ 拆成自己一個階段', `App.wfTaskSplit(${a}, ${b})`, stage.tasks.length < 2)}
        </div>
      </div>
      ${taskEditor(stage.tasks[b], a, b, stage, users)}`;
  }
  if (kind === 'archive') return `<ol>${archiveEditor(draft, users, archives)}</ol>`;
  if (kind === 'quota') return quotaEditor(draft);
  if (kind === 'inventory') return inventoryEditor(draft, warehouses);
  if (kind === 'announce') return announceEditor(!draft.id, announce);
  return '';
}

export function canvasBlockModal(block, ctx) {
  const titles = { basic: '① 這是什麼申請', field: '② 欄位', task: '③ 步驟', archive: '🗄️ 歸檔', quota: '📊 數量管控', inventory: '📦 庫存連動', announce: '📢 公告' };
  return `
    <div class="p-4">
      <div class="flex items-center gap-3 mb-3">
        <h2 class="flex-1 text-xl font-extrabold">${esc(titles[block.kind] || '設定')}</h2>
        <button type="button" onclick="App.wfCloseBlock()" class="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">✓ 完成</button>
      </div>
      <div id="wf-modal-body">${canvasBlockBody(block, ctx)}</div>
    </div>`;
}
