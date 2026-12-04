/** 📢 公告：首頁公告區、全部公告、後台公告管理 */
import { esc } from '../../shared/html.js';
import { fmtDate, fmtTime, toDateInput } from '../../shared/time.js';
import { ANNOUNCEMENT_TYPES, isNew, isVisible } from '../../domain/announcements.js';
import { deletedSection } from './trash.js';

const BOX = 'bg-white rounded-2xl border-2 border-slate-200 p-4';
const INPUT = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const BTN = 'min-h-[44px] px-3 rounded-xl border-2 font-semibold';
const PREVIEW_CHARS = 80;

const typeBadge = (type) => {
  const t = ANNOUNCEMENT_TYPES[type] || ANNOUNCEMENT_TYPES.general;
  return `<span class="inline-flex items-center gap-1 rounded-full border-2 px-2.5 py-0.5 text-sm font-bold whitespace-nowrap ${t.cls}">${t.icon} ${esc(t.label)}</span>`;
};

/** 一則公告（首頁 / 全部公告共用） */
export function announcementCard(a, { canStart = () => false, expanded = false } = {}) {
  const long = a.body.length > PREVIEW_CHARS;
  const body = expanded || !long ? a.body : `${a.body.slice(0, PREVIEW_CHARS)}…`;
  return `
    <article class="rounded-2xl border-2 ${a.pinned ? 'border-amber-400 bg-amber-50' : 'border-slate-200 bg-white'} p-4">
      <div class="flex flex-wrap items-center gap-2">
        ${a.pinned ? '<span class="font-bold text-amber-800">📌 置頂</span>' : ''}
        ${typeBadge(a.type)}
        ${isNew(a.publishAt) ? '<span class="rounded-md bg-red-600 px-2 py-0.5 text-sm font-bold text-white">NEW</span>' : ''}
        <span class="text-slate-600 text-sm">${esc(fmtDate(a.publishAt))}・${esc(a.authorName)}</span>
      </div>
      <h3 class="mt-1 text-lg font-extrabold break-words">${esc(a.title)}</h3>
      ${body ? `<p class="mt-1 text-slate-800 whitespace-pre-wrap break-words">${esc(body)}</p>` : ''}
      <div class="flex flex-wrap gap-2 mt-2">
        ${long ? `<button onclick="App.toggleAnnouncement('${esc(a.id)}')" class="${BTN} border-slate-400 bg-white hover:bg-slate-100">${expanded ? '收合' : '看全文'}</button>` : ''}
        ${a.workflowId && canStart(a.workflowId) ? `<button onclick="App.openForm('${esc(a.workflowId)}')" class="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">立即申請 →</button>` : ''}
      </div>
    </article>`;
}

/** 首頁的公告區：最多顯示 limit 則 */
export function announcementsSection(list, { canStart, expandedIds = new Set(), canManage = false, limit = 3 }) {
  if (!list.length && !canManage) return '';
  const shown = list.slice(0, limit);
  return `
    <section class="mb-6" aria-labelledby="h-ann">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 id="h-ann" class="text-xl font-extrabold">📢 公告</h2>
        <div class="flex gap-2">
          ${list.length > limit ? `<button onclick="App.openAllAnnouncements()" class="${BTN} border-slate-400 bg-white hover:bg-slate-100">全部公告（${list.length}）</button>` : ''}
          ${canManage ? `<button onclick="App.openAnnouncementForm()" class="${BTN} border-blue-700 text-blue-800 bg-white hover:bg-blue-50">＋ 發布公告</button>` : ''}
        </div>
      </div>
      ${shown.length
        ? `<div class="grid gap-3">${shown.map((a) => announcementCard(a, { canStart, expanded: expandedIds.has(a.id) })).join('')}</div>`
        : '<p class="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-6 text-center text-slate-600">目前沒有公告</p>'}
    </section>`;
}

/** 全部公告（彈窗） */
export function allAnnouncementsModal(list, { canStart }) {
  return `
    <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3">
      <h2 class="flex-1 text-xl font-extrabold">📢 全部公告</h2>
      <button onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
    </div>
    <div class="p-4 space-y-3">${list.map((a) => announcementCard(a, { canStart, expanded: true })).join('')}</div>`;
}

/* ======================================================================
 * 後台：公告管理
 * ====================================================================== */
const stateOf = (a) => {
  if (!a.active) return '<span class="rounded-md bg-slate-200 px-2 py-0.5 text-sm font-semibold text-slate-800">已下架</span>';
  if (!isVisible(a)) return '<span class="rounded-md bg-slate-200 px-2 py-0.5 text-sm font-semibold text-slate-800">已過期</span>';
  return '<span class="rounded-md bg-green-100 px-2 py-0.5 text-sm font-semibold text-green-900">顯示中</span>';
};

export function announcementsAdminView({ list, workflows, canEditWorkflows = false, deleted = [] }) {
  return `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-1">
      <h2 class="text-xl font-extrabold">📢 公告管理</h2>
      <button onclick="App.openAnnouncementForm()" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 發布公告</button>
    </div>
    <p class="text-slate-700 mb-4">公告會顯示在所有人的首頁，開著畫面的人會即時收到提示。新增申請業務時，也可以在流程設定勾選「自動發布新業務公告」。${canEditWorkflows ? `<button onclick="App.jumpTo('settings')" class="ml-1 underline font-semibold text-blue-800">前往流程設定 ↗</button>` : ''}</p>
    <div class="space-y-3">
      ${list.length ? list.map((a) => `
        <section class="${BOX} ${isVisible(a) ? '' : 'bg-slate-50'}">
          <div class="flex flex-wrap items-start gap-3">
            <div class="flex-1 min-w-[220px]">
              <div class="flex flex-wrap items-center gap-2">${a.pinned ? '<span class="font-bold text-amber-800">📌 置頂</span>' : ''}${typeBadge(a.type)}${stateOf(a)}</div>
              <h3 class="mt-1 text-lg font-extrabold break-words">${esc(a.title)}</h3>
              <p class="text-sm text-slate-600">發布：${esc(fmtTime(a.publishAt))}・${esc(a.authorName)}${a.expiresAt ? `・顯示到 ${esc(a.expiresAt)}` : ''}${a.workflowId ? `・連結：${esc(workflows.find((w) => w.id === a.workflowId)?.name || '（流程已不存在）')}` : ''}</p>
              ${a.body ? `<p class="mt-1 text-slate-800 whitespace-pre-wrap break-words">${esc(a.body)}</p>` : ''}
            </div>
            <div class="flex flex-wrap gap-2">
              <button onclick="App.openAnnouncementForm('${esc(a.id)}')" class="${BTN} border-slate-400 hover:bg-slate-100">編輯</button>
              <button onclick="App.toggleAnnouncementActive('${esc(a.id)}')" class="${BTN} ${a.active ? 'border-amber-600 text-amber-800 hover:bg-amber-50' : 'border-green-700 text-green-800 hover:bg-green-50'}">${a.active ? '下架' : '上架'}</button>
              <button onclick="App.deleteAnnouncement('${esc(a.id)}')" class="${BTN} border-red-600 text-red-700 hover:bg-red-50">刪除</button>
            </div>
          </div>
        </section>`).join('') : '<p class="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-8 text-center text-slate-600">還沒有公告</p>'}
    </div>
    ${deletedSection({ kind: 'announcement', title: '公告', rows: deleted })}`;
}

export function announcementModal(a = null, workflows = []) {
  const v = a || { type: 'general', title: '', body: '', workflowId: '', pinned: false, expiresAt: '' };
  return `
    <form id="ann-form" class="p-5 space-y-4" novalidate>
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">${a ? '編輯公告' : '＋ 發布公告'}</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <fieldset>
        <legend class="font-bold mb-1">類型</legend>
        <div class="flex flex-wrap gap-2">
          ${Object.entries(ANNOUNCEMENT_TYPES).map(([k, t]) => `
            <label class="inline-flex items-center gap-2 min-h-[44px] rounded-xl border-2 ${v.type === k ? 'border-blue-600 bg-blue-50' : 'border-slate-300'} px-3 cursor-pointer">
              <input type="radio" name="ann-type" value="${k}" ${v.type === k ? 'checked' : ''} class="w-5 h-5 accent-blue-700">${t.icon} ${esc(t.label)}
            </label>`).join('')}
        </div>
      </fieldset>
      <div><label for="ann-title" class="block font-bold mb-1">標題</label><input id="ann-title" value="${esc(v.title)}" maxlength="40" placeholder="例：新增申請業務：交通車預約" class="${INPUT}"></div>
      <div><label for="ann-body" class="block font-bold mb-1">內容（選填）</label><textarea id="ann-body" rows="5" maxlength="1000" class="${INPUT} py-2">${esc(v.body)}</textarea></div>
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label for="ann-wf" class="block font-bold mb-1">連結申請業務（選填）</label>
          <select id="ann-wf" class="${INPUT}">
            <option value="">不連結</option>
            ${workflows.map((w) => `<option value="${esc(w.id)}" ${v.workflowId === w.id ? 'selected' : ''}>${esc(w.icon)} ${esc(w.name)}${w.active ? '' : '（已停用）'}</option>`).join('')}
          </select>
          <p class="text-sm text-slate-600 mt-1">連結後公告會出現「立即申請」按鈕</p>
        </div>
        <div>
          <label for="ann-exp" class="block font-bold mb-1">顯示到（選填）</label>
          <input id="ann-exp" type="date" value="${esc(v.expiresAt)}" min="${toDateInput(new Date())}" class="${INPUT}">
          <p class="text-sm text-slate-600 mt-1">空白 = 一直顯示，直到下架</p>
        </div>
      </div>
      <label class="inline-flex items-center gap-2 min-h-[44px] cursor-pointer"><input id="ann-pin" type="checkbox" class="w-6 h-6 accent-blue-700" ${v.pinned ? 'checked' : ''}>📌 置頂（排在最前面）</label>
      <p id="ann-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      <div class="flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">${a ? '儲存' : '發布'}</button>
      </div>
    </form>`;
}
