/** 📝 申請頁（前台）：申請業務目錄 + 我的申請 */
import { esc, jsArg } from '../../shared/html.js';
import { fmtDate, fmtTime } from '../../shared/time.js';
import { STEP_TYPES, isActive } from '../../domain/constants.js';
import { allTasks } from '../../domain/workflows.js';
import { isNew } from '../../domain/announcements.js';
import { categoryOf } from '../../core/announcements.js';
import { taskSummary, flowPreview } from './workflow-editor.js';
import { usesUnitSupervisor, unitApproverHtml } from './form.js';

const BTN = 'min-h-[44px] px-3 rounded-xl border-2 font-semibold';
const lower = (v) => String(v ?? '').toLowerCase();

/** 依搜尋字與分類篩選申請業務 */
export function filterServices(services, { q = '', category = '' }) {
  const k = lower(q).trim();
  return services.filter((wf) => (!category || categoryOf(wf) === category)
    && (!k || [wf.name, wf.desc, categoryOf(wf), ...wf.fields.map((f) => f.label)].some((v) => lower(v).includes(k))));
}

/** 需要經過的人工步驟（簡短說明） */
const manualSteps = (wf) => allTasks(wf).filter((t) => !STEP_TYPES[t.type].auto);

function serviceCard(wf) {
  const steps = manualSteps(wf);
  return `
    <article class="bg-white rounded-2xl border-2 border-slate-200 hover:border-blue-500 p-4 flex flex-col gap-2">
      <div class="flex items-start gap-3">
        <span class="text-5xl" aria-hidden="true">${esc(wf.icon)}</span>
        <div class="flex-1 min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-xl font-extrabold">${esc(wf.name)}</h3>
            ${isNew(wf.createdAt) ? '<span class="rounded-md bg-red-600 px-2 py-0.5 text-sm font-bold text-white">NEW</span>' : ''}
            ${wf.onlyBehalf ? '<span class="rounded-md bg-violet-100 px-2 py-0.5 text-sm font-semibold text-violet-900" title="你自己不能申請這個業務，但可以幫別人填">🤝 只能代別人申請</span>' : ''}
          </div>
          <span class="inline-block mt-0.5 rounded-md bg-slate-100 px-2 py-0.5 text-sm text-slate-700">${esc(categoryOf(wf))}</span>
        </div>
      </div>
      ${wf.desc ? `<p class="text-slate-800">${esc(wf.desc)}</p>` : ''}
      <p class="text-sm text-slate-600">${fieldsText(wf)}</p>
      <p class="text-sm text-slate-600">${steps.length ? `經過 ${steps.length} 個審核 / 處理步驟` : '送出後直接完成'}${wf.quotaLimited ? '・有單位領用上限' : ''}</p>
      <div class="flex flex-wrap gap-2 mt-auto pt-1">
        <button onclick="App.openForm('${esc(wf.id)}')" class="flex-1 min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">立即申請</button>
        <button onclick="App.openServiceInfo('${esc(wf.id)}')" class="${BTN} border-slate-400 hover:bg-slate-100">流程說明</button>
      </div>
    </article>`;
}

/** 申請頁的「📒 紀錄歸檔」分類：可以直接登記的登記表 */
export const REG_CATEGORY = '📒 紀錄歸檔';

function filterRegisters(registers, { q = '', category = '' }) {
  if (category && category !== REG_CATEGORY) return [];
  const k = lower(q).trim();
  return registers.filter((r) => !k || [r.name, r.desc, REG_CATEGORY, ...r.fields.map((f) => f.label)].some((v) => lower(v).includes(k)));
}

function registerCard(reg) {
  const must = reg.fields.filter((f) => f.required).map((f) => f.label);
  const opt = reg.fields.filter((f) => !f.required).map((f) => f.label);
  const fieldsLine = [must.length ? `要填：${esc(must.join('、'))}` : '', opt.length ? `選填：${esc(opt.join('、'))}` : ''].filter(Boolean).join('；');
  return `
    <article class="bg-white rounded-2xl border-2 border-lime-600 hover:border-lime-700 p-4 flex flex-col gap-2">
      <div class="flex items-start gap-3">
        <span class="text-5xl" aria-hidden="true">${esc(reg.icon || '📒')}</span>
        <div class="flex-1 min-w-0">
          <h3 class="text-xl font-extrabold">${esc(reg.name)}</h3>
          <span class="inline-block mt-0.5 rounded-md bg-lime-50 border border-lime-600 px-2 py-0.5 text-sm text-lime-900">${REG_CATEGORY}</span>
        </div>
      </div>
      ${reg.desc ? `<p class="text-slate-800">${esc(reg.desc)}</p>` : ''}
      <p class="text-sm text-slate-600">${fieldsLine}</p>
      <p class="text-sm text-slate-600">不用審核，登記了就記進登記表${reg.count ? `・目前 ${reg.count} 筆` : ''}</p>
      <div class="flex flex-wrap gap-2 mt-auto pt-1">
        <button onclick="App.applyRegAdd(${jsArg(reg.id)})" class="flex-1 min-h-[48px] px-4 rounded-xl bg-lime-700 hover:bg-lime-800 text-white font-bold">📝 登記一筆</button>
        <button onclick="App.regJump(${jsArg(reg.id)})" class="${BTN} border-slate-400 hover:bg-slate-100">看登記表 ↗</button>
      </div>
    </article>`;
}

/** 業務清單（搜尋時只重畫這塊）；registers＝可以直接登記的登記表 */
export function serviceList(services, filters, registers = []) {
  const list = filters.category === REG_CATEGORY ? [] : filterServices(services, filters);
  const regs = filterRegisters(registers, filters);
  if (!services.length && !registers.length) return '<p class="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-8 text-center text-slate-600 text-lg">目前沒有您可以申請的業務</p>';
  if (!list.length && !regs.length) return '<p class="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-8 text-center text-slate-600 text-lg">找不到符合的申請業務</p>';
  return `<div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">${list.map(serviceCard).join('')}${regs.map(registerCard).join('')}</div>`;
}

/** 我的申請（含我幫別人填的）：進行中（含退回補正）、已結案 */
function mineCounts(records, userId) {
  const mine = records.filter((r) => r.applicantId === userId || r.filedBy?.id === userId);
  return { active: mine.filter((r) => isActive(r) || r.status === 'RETURNED').length, done: mine.filter((r) => !isActive(r) && r.status !== 'RETURNED').length };
}

/** 草稿填了什麼（前幾個有填的欄位） */
function draftSummary(d, wf) {
  if (!wf) return '';
  const text = (f, v) => {
    if (v === null || v === undefined || v === '' || v === false) return '';
    if (Array.isArray(v)) return f.type === 'file' ? `📎 ${v.length} 個附件` : v.length ? `${v.length} 樣` : '';
    if (typeof v === 'object') return '';
    return f.type === 'check' ? (v ? f.label : '') : String(v);
  };
  return wf.fields.map((f) => text(f, d.data?.[f.key])).filter(Boolean).slice(0, 3).join('・');
}

/** 📝 草稿：填到一半自動存的（每個業務一張） */
function draftsHtml(drafts, workflows) {
  if (!drafts.length) return '';
  return `
    <div class="mb-4 rounded-2xl border-2 border-sky-300 bg-sky-50 p-3" aria-labelledby="h-drafts">
      <h3 id="h-drafts" class="text-lg font-extrabold mb-2">📝 草稿（${drafts.length}）<span class="text-sm font-normal text-slate-600">填到一半自動存的，送出後就不見</span></h3>
      <ul class="grid gap-2 md:grid-cols-2">
        ${drafts.map((d) => {
          const wf = workflows.find((w) => w.id === d.workflowId);
          const sum = draftSummary(d, wf);
          return `<li class="flex flex-wrap items-center gap-2 rounded-xl border-2 border-slate-200 bg-white p-3">
            <span class="text-3xl" aria-hidden="true">${esc(d.icon)}</span>
            <div class="flex-1 min-w-[10rem]">
              <p class="font-bold">${esc(d.workflowName)}${d.onBehalfName ? `<span class="ml-1 rounded-md bg-violet-100 px-1.5 text-sm font-semibold text-violet-900">🤝 代 ${esc(d.onBehalfName)}</span>` : ''}</p>
              <p class="text-sm text-slate-600">${sum ? `${esc(sum)}・` : ''}${esc(fmtTime(d.updatedAt))} 存的</p>
            </div>
            <button type="button" onclick="App.openDraft(${jsArg(d.workflowId)})" ${d.canStart ? '' : 'disabled'} class="${BTN} border-blue-700 bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50">✏️ 繼續填</button>
            <button type="button" onclick="App.deleteDraft(${jsArg(d.workflowId)})" aria-label="刪掉「${esc(d.workflowName)}」的草稿" class="${BTN} border-slate-300 bg-white hover:bg-red-50 text-red-700">🗑</button>
          </li>`;
        }).join('')}
      </ul>
    </div>`;
}

export function applyView({ services, registers = [], drafts = [], workflows = [], filters, records, ctx }) {
  const categories = [...new Set(services.map(categoryOf))].sort();
  if (registers.length) categories.push(REG_CATEGORY);
  const chip = (value, label) => `<button onclick="App.setApplyCategory(${jsArg(value)})" aria-pressed="${filters.category === value}"
    class="${BTN} ${filters.category === value ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-300 bg-white hover:bg-slate-100'}">${esc(label)}</button>`;
  const counts = mineCounts(records, ctx.user.id);
  return `
    <h2 class="text-xl font-extrabold mb-1">📝 申請業務</h2>
    <p class="text-slate-700 mb-3">選擇要申請的業務，填好表單送出即可，進度會即時通知您。新上線的業務會標示 <span class="rounded-md bg-red-600 px-1.5 text-sm font-bold text-white">NEW</span>。</p>
    <div class="bg-white rounded-2xl border-2 border-slate-200 p-3 mb-3">
      <label for="apply-q" class="sr-only">搜尋申請業務</label>
      <input id="apply-q" type="search" value="${esc(filters.q)}" placeholder="🔍 搜尋業務或登記表，例如：領貨、報修、鑰匙…"
        class="w-full min-h-[52px] rounded-xl border-2 border-slate-400 px-3 text-lg" oninput="App.setApplyQuery(this.value)">
      ${categories.length > 1 ? `<div class="flex flex-wrap gap-2 mt-3" role="group" aria-label="分類">${chip('', '全部')}${categories.map((c) => chip(c, c)).join('')}</div>` : ''}
    </div>
    <div id="apply-services">${serviceList(services, filters, registers)}</div>

    <section class="mt-8" aria-labelledby="h-mine-apply">
      <h2 id="h-mine-apply" class="sr-only">我的申請</h2>
      ${draftsHtml(drafts, workflows)}
      <button type="button" onclick="App.goHistory({ mine: '1' })" class="w-full text-left min-h-[56px] rounded-2xl border-2 border-slate-300 bg-white px-4 py-2 flex flex-wrap items-center gap-x-3 hover:border-blue-600">
        <span class="font-extrabold text-lg">🗂️ 我的申請</span>
        <span class="text-slate-700">進行中 <b>${counts.active}</b> 張・已結束 <b>${counts.done}</b> 張</span>
        <span class="ml-auto font-semibold text-blue-800">到紀錄看 →</span>
      </button>
    </section>`;
}

/** 「要填：品項、數量；選填：用途」（超量時才必填的欄位也算選填） */
const fieldsText = (wf) => {
  const must = wf.fields.filter((f) => f.required).map((f) => f.label);
  const opt = wf.fields.filter((f) => !f.required).map((f) => f.label);
  return [must.length ? `要填：${esc(must.join('、'))}` : '', opt.length ? `選填：${esc(opt.join('、'))}` : ''].filter(Boolean).join('；');
};

/** 業務說明：要填什麼、經過哪些步驟、誰審核 */
export function serviceInfoModal(wf, { canStart, unitInfo = null }) {
  const names = wf.people || {};
  return `
    <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3">
      <span class="text-4xl" aria-hidden="true">${esc(wf.icon)}</span>
      <h2 class="flex-1 text-xl font-extrabold">${esc(wf.name)}</h2>
      <button onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
    </div>
    <div class="p-5 space-y-4">
      ${wf.desc ? `<p class="text-lg">${esc(wf.desc)}</p>` : ''}
      <p class="text-sm text-slate-600">分類：${esc(categoryOf(wf))}・上線：${esc(fmtDate(wf.createdAt || wf.updatedAt || new Date().toISOString()))}・第 ${esc(wf.version ?? 1)} 版</p>
      <section>
        <h3 class="font-bold mb-1">要填寫的內容</h3>
        <ul class="list-disc pl-6">${wf.fields.map((f) => `<li>${esc(f.label)}${f.required ? '（必填）' : ''}${f.type === 'select' ? `：${esc(f.options.join('、'))}` : ''}</li>`).join('')}</ul>
      </section>
      <section>
        <h3 class="font-bold mb-1">處理流程</h3>
        <div class="flex flex-wrap items-center gap-1.5 mb-2">${flowPreview(wf)}</div>
        <ol class="space-y-1">
          ${wf.stages.map((s, i) => `<li><b>第 ${i + 1} 階段</b>${s.tasks.length > 1 ? '（同時進行）' : ''}：${s.tasks.map((t) => `${esc(t.label)}（${esc(taskSummary(t, names))}）`).join('；')}</li>`).join('')}
        </ol>
        ${usesUnitSupervisor(wf) ? `<div class="mt-2">${unitApproverHtml(unitInfo)}</div>` : ''}
        ${wf.quotaLimited ? '<p class="mt-2 text-slate-700">⚠ 此業務有單位領用上限，超過時要說明需求並由單位主管審核。</p>' : ''}
      </section>
      ${canStart ? `<button onclick="App.openForm('${esc(wf.id)}')" class="w-full min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">立即申請</button>` : ''}
    </div>`;
}

