/**
 * 📐 流程模板：編輯流程時放在旁邊的模板面板，以及「存成模板」「修改模板」的視窗
 *
 * 來源代碼：'tpl:<模板 id>'（內建或自己存的模板）、'wf:<流程 id>'（現有的流程，不用先存成模板）
 * - ＋ 插入：整段加到流程最後；電腦上也可以把卡片拖到流程裡兩個階段中間的 → 位置
 * - 以此為基底：取代現在的欄位和步驟（名稱、單號前綴不變），可以按「復原」
 * - 卡片裡的步驟、欄位：一個一個拖進現在的流程（點一下＝加到最後）
 * - 反過來：把現在流程裡的方塊（選好的）拖到「現有的流程」卡片上＝加進那個流程；拖到面板其他地方＝存成模板
 * 桌機：放在編輯器右邊；手機：按「📐 模板」打開視窗
 */
import { esc } from '../../shared/html.js';
import { STEP_TYPES } from '../../domain/constants.js';
import { templateStats } from '../../domain/workflow-templates.js';
import { deletedSection } from './trash.js';

const BTN = 'min-h-[40px] px-2 rounded-lg border-2 font-semibold text-sm';
const INPUT = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';

/** 🚫 駁回的後面：駁回的到 ⛔ 就停，接下去的是「否則」（沒被駁回）那條 */
const END_MINI = '<span class="text-xs font-bold text-red-800 whitespace-nowrap">→⛔結束</span>';
const isRejectStage = (st) => (st.tasks || []).length > 0 && st.tasks.every((t) => t.type === 'REJECT');
/** 一個個階段接起來：駁回的階段後面接「；否則→」 */
const joinStages = (flow, parts) => parts.map((p, i) => (i ? `<span class="text-xs text-slate-500" ${isRejectStage(flow.stages[i - 1]) ? '' : 'aria-hidden="true"'}>${isRejectStage(flow.stages[i - 1]) ? '；否則→' : '→'}</span>` : '') + p).join('');

/** 小小的流程預覽：通知 → 審核 ＋ 處理 → 確認（🚫 駁回 →⛔結束；否則→ 下一步） */
export function miniFlow(flow = {}) {
  const chip = (t) => `<span class="inline-block rounded-md border px-1.5 text-xs font-semibold ${STEP_TYPES[t.type]?.chip || ''}">${STEP_TYPES[t.type]?.icon || ''} ${esc(t.label || STEP_TYPES[t.type]?.name || '')}</span>`;
  const stages = (flow.stages || []).map((s) => (s.tasks || []).map(chip).join('<span class="text-xs text-blue-800 font-bold">＋</span>') + (isRejectStage(s) ? END_MINI : ''));
  return stages.length ? joinStages(flow, stages) : '<span class="text-xs text-slate-500">（沒有步驟）</span>';
}

const FIELD_ICONS = { select: '🔽', stepper: '🔢', textarea: '📝' };

/**
 * 卡片裡的步驟、欄位：可以一個一個拖進現在的流程，點一下＝加到最後
 * （拖的是裡面的小方塊，不是整張卡片：stopPropagation）
 */
function partChips(src, flow = {}, drag = true) {
  const chip = (kind, id, label, cls, text) => `<span ${drag ? `draggable="true" data-drag-kind="${kind}" ondragstart="event.stopPropagation(); App.wfForeignDragStart(event, '${esc(src)}', '${kind}', '${esc(id)}')" ondragend="App.wfDragEnd()"` : ''} class="inline-block">
      <button type="button" onclick="App.wfForeignAdd('${esc(src)}', '${kind}', '${esc(id)}')" title="${drag ? '拖進流程，或點一下加到最後' : '點一下加到流程最後'}：${esc(label)}"
        class="rounded-md border px-1.5 min-h-[28px] text-xs font-semibold hover:ring-2 hover:ring-violet-400 ${drag ? 'cursor-grab' : ''} ${cls}">${text}</button></span>`;
  const steps = (flow.stages || []).map((st) => (st.tasks || []).map((t) => chip('task', t.id, t.label || '', STEP_TYPES[t.type]?.chip || '', `${STEP_TYPES[t.type]?.icon || ''} ${esc(t.label || STEP_TYPES[t.type]?.name || '')}`))
    .join('<span class="text-xs text-blue-800 font-bold">＋</span>') + (isRejectStage(st) ? END_MINI : ''));
  const fields = (flow.fields || []).map((f) => chip('field', f.key, f.label || '', 'border-slate-400 bg-white text-slate-800', `${FIELD_ICONS[f.type] || ''} ${esc(f.label || '（未命名）')}`));
  return `
    ${steps.length ? `<div class="mt-1 flex flex-wrap items-center gap-1">${joinStages(flow, steps)}</div>` : ''}
    ${fields.length ? `<div class="mt-1 flex flex-wrap items-center gap-1"><span class="text-xs text-slate-500">欄位</span>${fields.join('')}</div>` : ''}`;
}

/**
 * @param {object} p dropFlow：現有流程的 id → 這張卡片可以收「現在流程裡的方塊」（加進那個流程）
 */
function card({ src, icon, name, desc, flow, badge = '', mine = null, draggable = true, dropFlow = null }) {
  const n = templateStats(flow);
  const drop = dropFlow && draggable
    ? `data-wf-drop data-drop-zone="block" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfDropToFlow(event, '${esc(dropFlow)}')"` : '';
  return `
    <li class="rounded-xl border-2 border-slate-200 bg-white p-2" ${drop} ${draggable ? `draggable="true" data-drag-kind="template" ondragstart="App.wfTplDragStart(event, '${esc(src)}')" ondragend="App.wfDragEnd()"` : ''}>
      <div class="flex items-start gap-2">
        <span class="text-2xl leading-none" aria-hidden="true">${esc(icon || '📐')}</span>
        <div class="flex-1 min-w-0">
          <p class="font-bold leading-snug">${esc(name)}${badge}</p>
          ${desc ? `<p class="text-sm text-slate-700">${esc(desc)}</p>` : ''}
          <p class="text-xs text-slate-500">${n.stages} 個階段・${n.tasks} 個步驟・${n.fields} 個欄位</p>
          ${partChips(src, flow, draggable)}
        </div>
        ${draggable ? '<span class="hidden lg:inline text-slate-400 cursor-grab select-none" title="可以拖到流程裡" aria-hidden="true">⠿</span>' : ''}
      </div>
      <div class="mt-2 flex flex-wrap gap-1">
        <button type="button" onclick="App.wfInsertTemplate('${esc(src)}')" class="${BTN} flex-1 border-violet-600 bg-violet-600 text-white hover:bg-violet-700" title="把這些步驟和欄位加到現在的流程後面">＋ 插入</button>
        <button type="button" onclick="App.wfUseTemplate('${esc(src)}')" class="${BTN} flex-1 border-violet-600 bg-white text-violet-800 hover:bg-violet-50" title="用它取代現在的欄位和步驟">以此為基底</button>
        ${mine ? `
          <button type="button" onclick="App.editTemplate('${esc(mine)}')" class="${BTN} border-slate-400 bg-white hover:bg-slate-100" aria-label="修改模板「${esc(name)}」">✏️</button>
          <button type="button" onclick="App.deleteThing('workflowTemplate', '${esc(mine)}')" class="${BTN} border-red-600 bg-white text-red-700 hover:bg-red-50" aria-label="刪除模板「${esc(name)}」">🗑</button>` : ''}
      </div>
    </li>`;
}

/**
 * 模板面板
 * @param {{ templates: object[], deleted: object[], workflows: object[], draft: object, inModal?: boolean, error?: string, selCount?: number, flowsOpen?: boolean }} p
 *   selCount：流程裡選好幾個方塊（可以拖到這裡存成模板、拖到流程卡片加進那個流程）
 */
export function templatePanelBody({ templates = [], deleted = [], workflows = [], draft = {}, inModal = false, error = '', selCount = 0, flowsOpen = false }) {
  const builtIn = templates.filter((t) => t.builtIn);
  const mine = templates.filter((t) => !t.builtIn);
  const others = workflows.filter((w) => w.id !== draft.id);
  const drag = !inModal;
  return `
 ${!inModal ? `<p class="mb-2 rounded-xl border-2 border-dashed ${selCount ? 'border-violet-600 bg-white font-bold text-violet-900' : 'border-violet-300 text-sm text-slate-600'} p-2">⬇ 把流程裡的方塊拖到這裡＝存成模板；拖到下面「現有的流程」的卡片上＝加進那個流程${selCount ? `（已選 ${selCount} 個，拖其中一個就一起帶過來）` : ''}</p>` : ''}
    ${error ? `<p role="alert" class="mb-2 rounded-xl border-2 border-amber-500 bg-amber-50 p-2 text-sm font-semibold text-amber-900">⚠ ${esc(error)}</p>` : ''}
    <p class="text-sm text-slate-700 mb-2"><b>＋ 插入</b>：整段加到流程最後${drag ? '<span class="hidden lg:inline">（也可以把卡片拖到流程裡的 → 位置）</span>' : ''}。<br><b>以此為基底</b>：取代現在的欄位和步驟，名稱、單號前綴不變。兩個都可以按「↩ 復原」。<br>只要其中幾個：卡片裡的步驟、欄位${drag ? '可以一個一個<b>拖進流程</b>，或' : ''}點一下加到最後。</p>
    <h4 class="font-bold text-slate-700 mt-3 mb-1">我存的模板</h4>
    ${mine.length
      ? `<ul class="space-y-2">${mine.map((t) => card({ src: `tpl:${t.id}`, icon: t.icon, name: t.name, desc: t.desc, flow: t.flow, mine: t.id, draggable: drag })).join('')}</ul>`
      : '<p class="text-sm text-slate-600 rounded-xl border-2 border-dashed border-slate-300 p-2">還沒有。流程做好後按「💾 存成模板」，下次就能直接拿來用。</p>'}
    <h4 class="font-bold text-slate-700 mt-3 mb-1">內建模板</h4>
    <ul class="space-y-2">${builtIn.map((t) => card({ src: `tpl:${t.id}`, icon: t.icon, name: t.name, desc: t.desc, flow: t.flow, badge: ' <span class="ml-1 rounded bg-slate-100 px-1.5 text-xs font-semibold text-slate-600">內建</span>', draggable: drag })).join('')}</ul>
    ${others.length ? `
      <details class="mt-3 rounded-xl border-2 border-slate-200 bg-white" ${flowsOpen || (selCount && drag) ? 'open' : ''} ontoggle="App.wfFlowsToggle(this.open)">
        <summary class="cursor-pointer list-none p-2 min-h-[44px] flex items-center gap-2 font-bold text-slate-700">
          <span class="flex-1">現有的流程（${others.length}）</span><span class="text-sm text-blue-800"><span class="if-closed">▾ 展開</span><span class="if-open">▴ 收起</span></span>
        </summary>
        ${drag ? '<p class="px-2 pb-1 text-xs text-slate-600">把現在流程裡的方塊拖到卡片上＝加進那個流程</p>' : ''}
        <ul class="space-y-2 p-2 pt-0">${others.map((w) => card({ src: `wf:${w.id}`, icon: w.icon, name: w.name, desc: w.active ? '' : '（未上線）', flow: w, draggable: drag, dropFlow: w.id })).join('')}</ul>
      </details>` : ''}
    <button type="button" onclick="App.saveAsTemplate()" class="mt-3 w-full min-h-[48px] rounded-xl border-2 border-violet-600 bg-white text-violet-800 font-bold hover:bg-violet-50">💾 把目前的流程存成模板</button>
    ${deletedSection({ kind: 'workflowTemplate', title: '模板', rows: deleted, note: (r) => (r.desc ? esc(r.desc) : '') })}`;
}

/** 桌機：編輯器右邊的面板（手機上隱藏，改用視窗） */
export function templateSidebar(p) {
  return `
    <aside id="wf-tpl-panel" data-keep-scroll="wf-tpl-panel" aria-label="模板" data-wf-drop data-drop-zone="block" ondragover="App.wfDragOver(event)" ondragleave="App.wfDragLeave(event)" ondrop="App.wfDropToTemplates(event)" class="hidden lg:block lg:col-start-2 lg:row-start-1 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto rounded-2xl border-2 border-violet-300 bg-violet-50 p-3">
      <div class="flex items-center gap-2 mb-1">
        <h3 class="flex-1 font-extrabold text-lg">📐 模板</h3>
        <button type="button" onclick="App.wfTemplates(false)" class="w-10 h-10 rounded-lg hover:bg-white text-xl" aria-label="收起模板">✕</button>
      </div>
      ${templatePanelBody(p)}
    </aside>`;
}

/** 手機：模板視窗 */
export function templateModal(p) {
  return `
    <div class="p-4 sm:p-5">
      <div class="flex items-center gap-2 mb-2">
        <h2 class="flex-1 text-xl font-extrabold">📐 模板</h2>
        <button type="button" onclick="UI.closeModal()" class="w-11 h-11 rounded-lg hover:bg-slate-100 text-xl" aria-label="關閉">✕</button>
      </div>
      <div id="wf-tpl-body">${templatePanelBody({ ...p, inModal: true })}</div>
    </div>`;
}

/**
 * 存成模板：新的一個，或覆蓋自己存過的（覆蓋只換內容，名稱、說明不變）
 * @param {{ name: string, icon: string, desc: string, mine: object[], part?: { flow, counts, autoFields }|null }} p
 *   mine = 自己存的模板（可以選來覆蓋）；part = 選好的部分（只存選到的）
 */
export function saveTemplateForm({ name = '', icon = '📐', desc = '', mine = [], part = null }) {
  return `
    <form onsubmit="event.preventDefault(); App.submitSaveTemplate(this)" class="p-4 sm:p-5 space-y-3">
      <h2 class="text-xl font-extrabold">💾 ${part ? '把選的存成模板' : '存成模板'}</h2>
      ${part ? `
        <div class="rounded-xl border-2 border-violet-300 bg-violet-50 p-3">
          <p class="font-bold text-violet-900">只存選好的部分：${part.counts.stages} 個階段、${part.counts.tasks} 個步驟、${part.counts.fields} 個欄位</p>
          <div class="mt-1 flex flex-wrap items-center gap-1">${miniFlow(part.flow)}</div>
          ${part.counts.fields ? `<p class="mt-1 text-sm text-slate-700">欄位：${(part.flow.fields || []).map((f) => esc(f.label || '（未命名）')).join('、')}</p>` : ''}
          ${part.autoFields.length ? `<p class="mt-1 text-sm text-slate-700">有選到「扣庫存」的步驟，所以庫存連動和它要用的「${part.autoFields.map(esc).join('」「')}」欄位也一起帶上。</p>` : ''}
          <p class="mt-1 text-sm text-slate-600">之後在別的流程「＋ 插入」，就會把這一段加進去。</p>
        </div>`
        : '<p class="text-slate-700">只存流程的樣子（欄位、步驟和由誰處理、歸檔、數量管控、庫存連動）；名稱、單號前綴、誰可以查看全部單據不會存進去。</p>'}
      ${mine.length ? `
        <fieldset class="space-y-1">
          <legend class="font-bold mb-1">要存成</legend>
          <label class="flex items-center gap-2 min-h-[44px]"><input type="radio" name="saveAs" value="new" checked class="w-6 h-6 accent-violet-700"> 新的模板</label>
          <label class="flex flex-wrap items-center gap-2 min-h-[44px]"><input type="radio" name="saveAs" value="overwrite" class="w-6 h-6 accent-violet-700"> 覆蓋舊的：
            <select name="overwrite" class="min-h-[44px] rounded-xl border-2 border-slate-400 px-2 bg-white" onchange="this.form.elements.saveAs.value='overwrite'">
              ${mine.map((t) => `<option value="${esc(t.id)}">${esc(t.icon || '')} ${esc(t.name)}</option>`).join('')}
            </select>
            <span class="w-full text-sm text-slate-600 pl-8">覆蓋：名稱、說明不變，只換成現在的內容</span>
          </label>
        </fieldset>` : ''}
      <div class="grid grid-cols-[5rem_1fr] gap-2">
        <label class="block"><span class="block font-bold mb-1">圖示</span><input name="icon" value="${esc(icon)}" maxlength="8" class="${INPUT} text-center text-2xl"></label>
        <label class="block"><span class="block font-bold mb-1">模板名稱</span><input name="name" value="${esc(name)}" maxlength="20" class="${INPUT}" placeholder="例：物品領用（要主任審核）"></label>
      </div>
      <label class="block"><span class="block font-bold mb-1">說明（選填）</span><textarea name="desc" maxlength="80" rows="2" class="w-full rounded-xl border-2 border-slate-400 p-3 bg-white" placeholder="例：什麼時候用這個模板">${esc(desc)}</textarea></label>
      <div class="flex gap-3 pt-1">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">取消</button>
        <button class="flex-[2] min-h-[52px] rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-lg font-bold">💾 存成模板</button>
      </div>
    </form>`;
}

/** 修改模板的名稱、圖示、說明（內容要換：用流程「存成模板」覆蓋） */
export function editTemplateForm(tpl) {
  return `
    <form onsubmit="event.preventDefault(); App.submitEditTemplate(this, '${esc(tpl.id)}')" class="p-4 sm:p-5 space-y-3">
      <h2 class="text-xl font-extrabold">✏️ 修改模板</h2>
      <div class="grid grid-cols-[5rem_1fr] gap-2">
        <label class="block"><span class="block font-bold mb-1">圖示</span><input name="icon" value="${esc(tpl.icon || '📐')}" maxlength="8" class="${INPUT} text-center text-2xl"></label>
        <label class="block"><span class="block font-bold mb-1">模板名稱</span><input name="name" value="${esc(tpl.name)}" maxlength="20" required class="${INPUT}"></label>
      </div>
      <label class="block"><span class="block font-bold mb-1">說明（選填）</span><textarea name="desc" maxlength="80" rows="2" class="w-full rounded-xl border-2 border-slate-400 p-3 bg-white">${esc(tpl.desc || '')}</textarea></label>
      <div class="rounded-xl bg-slate-50 border border-slate-200 p-2"><div class="flex flex-wrap items-center gap-1">${miniFlow(tpl.flow)}</div>
        <p class="text-sm text-slate-600 mt-1">要換內容：打開一個流程，按「💾 存成模板」選「覆蓋舊的」。</p></div>
      <div class="flex gap-3 pt-1">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">取消</button>
        <button class="flex-[2] min-h-[52px] rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-lg font-bold">儲存</button>
      </div>
    </form>`;
}

/** 手機：選好的方塊要加到哪個流程（電腦是拖到右邊「現有的流程」的卡片上） */
export function flowPickForm({ flows = [], what = '' }) {
  return `
    <div class="p-4 sm:p-5">
      <div class="flex items-center gap-2 mb-2">
        <h2 class="flex-1 text-xl font-extrabold">📤 加到別的流程</h2>
        <button type="button" onclick="UI.closeModal()" class="w-11 h-11 rounded-lg hover:bg-slate-100 text-xl" aria-label="關閉">✕</button>
      </div>
      <p class="text-slate-700 mb-3">把選好的 ${esc(what)} 加到哪個流程？欄位加在表單最後，步驟加在流程最後。</p>
      ${flows.length ? `<ul class="space-y-2">${flows.map((w) => `
        <li><button type="button" onclick="App.wfAddSelTo('${esc(w.id)}')" class="w-full min-h-[56px] rounded-xl border-2 border-slate-300 bg-white px-3 text-left hover:border-violet-600">
          <span class="text-2xl align-middle" aria-hidden="true">${esc(w.icon || '📋')}</span>
          <span class="font-bold align-middle">${esc(w.name)}</span>${w.active ? '' : ' <span class="text-sm text-slate-500">（未上線）</span>'}
        </button></li>`).join('')}</ul>` : '<p class="text-slate-600">沒有別的流程。</p>'}
    </div>`;
}
