/** 📢 公告：首頁公告區、全部公告、後台公告管理 */
import { esc } from '../../shared/html.js';
import { fmtDate, fmtTime, toDateInput } from '../../shared/time.js';
import { ANNOUNCEMENT_TYPES, isNew, isVisible, daysLeft, latestExpiry, defaultExpiry, expiryChoices, maxDaysText, ANNOUNCE_MAX_OPTIONS } from '../../domain/announcements.js';
import { deletedSection } from './trash.js';
import { accessPicker } from './access-picker.js';
import { groupPicker, workflowChoices } from './group-picker.js';
import { advancedOptions } from './page-help.js';

const BOX = 'bg-white rounded-2xl border-2 border-slate-200 p-4';
const INPUT = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const BTN = 'min-h-[44px] px-3 rounded-xl border-2 font-semibold';
const PREVIEW_CHARS = 80;

const typeBadge = (type) => {
  const t = ANNOUNCEMENT_TYPES[type] || ANNOUNCEMENT_TYPES.general;
  return `<span class="inline-flex items-center gap-1 rounded-full border-2 px-2.5 py-0.5 text-sm font-bold whitespace-nowrap ${t.cls}">${t.icon} ${esc(t.label)}</span>`;
};

/** ⏳ 過期日的說明：「到 12/31（還有 5 天）」「今天到期」「已過期」「不會過期」 */
export function expiryText(a) {
  const n = daysLeft(a);
  if (n === null) return '不會過期';
  const d = a.expiresAt.slice(5).replace('-', '/');
  if (n < 0) return `已過期（${d}）`;
  return n === 0 ? `今天到期（${d}）` : `到 ${d}（還有 ${n} 天）`;
}
/** 管理公告的人在卡片上直接編輯、刪除 */
const manageBtns = (a) => `
  <span class="ml-auto inline-flex gap-1">
    <button type="button" onclick="App.openAnnouncementForm('${esc(a.id)}')" aria-label="編輯公告「${esc(a.title)}」" title="編輯" class="w-11 h-11 rounded-full border-2 border-slate-300 bg-white hover:bg-slate-100">✏️</button>
    <button type="button" onclick="App.deleteAnnouncement('${esc(a.id)}')" aria-label="刪除公告「${esc(a.title)}」" title="刪除（可以恢復）" class="w-11 h-11 rounded-full border-2 border-slate-300 bg-white hover:border-red-600 hover:bg-red-50">🗑</button>
  </span>`;

/** 看過的公告：首頁只留一行（點了展開） */
function announcementLine(a) {
  const t = ANNOUNCEMENT_TYPES[a.type] || ANNOUNCEMENT_TYPES.general;
  return `
    <button type="button" onclick="App.toggleAnnouncement('${esc(a.id)}')" aria-expanded="false"
      class="w-full text-left min-h-[52px] rounded-2xl border-2 ${a.pinned ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'} px-4 py-2 flex items-center gap-2 hover:border-blue-500">
      <span aria-hidden="true">${a.pinned ? '📌' : ''}${t.icon}</span>
      <span class="flex-1 min-w-0 truncate font-bold">${esc(a.title)}</span>
      <span class="shrink-0 text-sm text-slate-600">${esc(fmtDate(a.publishAt).slice(5))}</span>
      <span class="shrink-0 text-blue-800" aria-hidden="true">▸</span>
    </button>`;
}

/** 一則公告（首頁 / 全部公告共用）；canManage：顯示 ✏️ 🗑 和過期日；seen：看過的（可以收回一行） */
export function announcementCard(a, { canStart = () => false, expanded = false, canManage = false, seen = false } = {}) {
  if (seen && !expanded) return announcementLine(a);
  const long = a.body.length > PREVIEW_CHARS;
  const body = expanded || !long ? a.body : `${a.body.slice(0, PREVIEW_CHARS)}…`;
  return `
    <article class="rounded-2xl border-2 ${a.pinned ? 'border-amber-400 bg-amber-50' : 'border-slate-200 bg-white'} p-4">
      <div class="flex flex-wrap items-center gap-2">
        ${a.pinned ? '<span class="font-bold text-amber-800">📌 置頂</span>' : ''}
        ${typeBadge(a.type)}
        ${isNew(a.publishAt) ? '<span class="rounded-md bg-red-600 px-2 py-0.5 text-sm font-bold text-white">NEW</span>' : ''}
        <span class="text-slate-600 text-sm">${esc(fmtDate(a.publishAt))}・${esc(a.authorName)}${canManage ? `・⏳ ${esc(expiryText(a))}` : ''}</span>
        ${canManage ? manageBtns(a) : ''}
      </div>
      <h3 class="mt-1 text-lg font-extrabold break-words">${esc(a.title)}</h3>
      ${body ? `<p class="mt-1 text-slate-800 whitespace-pre-wrap break-words">${esc(body)}</p>` : ''}
      <div class="flex flex-wrap gap-2 mt-2">
        ${long || seen ? `<button onclick="App.toggleAnnouncement('${esc(a.id)}')" class="${BTN} border-slate-400 bg-white hover:bg-slate-100">${expanded ? '收合' : '看全文'}</button>` : ''}
        ${a.workflowId && canStart(a.workflowId) ? `<button onclick="App.openForm('${esc(a.workflowId)}')" class="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">立即申請 →</button>` : ''}
      </div>
    </article>`;
}

/**
 * 首頁的公告區：最多顯示 limit 則
 *   seenIds：這台裝置之前就看過的（內容沒改過）→ 只留一行標題，點了才展開；新的、改過的整篇顯示
 */
export function announcementsSection(list, { canStart, expandedIds = new Set(), canManage = false, limit = 3, seenIds = new Set() }) {
  if (!list.length && !canManage) return '';
  const shown = list.slice(0, limit);
  const fresh = list.filter((a) => !seenIds.has(a.id)).length;
  return `
    <section class="mb-6" aria-labelledby="h-ann">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 id="h-ann" class="text-xl font-extrabold">📢 公告${fresh && fresh < list.length ? `<span class="ml-2 align-middle rounded-full bg-red-600 px-2 py-0.5 text-sm text-white">${fresh} 則新的</span>` : ''}</h2>
        <div class="flex gap-2">
          ${list.length > limit ? `<button onclick="App.openAllAnnouncements()" class="${BTN} border-slate-400 bg-white hover:bg-slate-100">全部公告（${list.length}）</button>` : ''}
          ${canManage ? `<button onclick="App.openAnnouncementForm()" class="${BTN} border-blue-700 text-blue-800 bg-white hover:bg-blue-50">＋ 發布公告</button>` : ''}
        </div>
      </div>
      ${shown.length
        ? `<div class="grid gap-2">${shown.map((a) => announcementCard(a, { canStart, expanded: expandedIds.has(a.id), canManage, seen: seenIds.has(a.id) })).join('')}</div>`
        : '<p class="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-6 text-center text-slate-600">目前沒有公告</p>'}
    </section>`;
}

/** 全部公告（彈窗） */
export function allAnnouncementsModal(list, { canStart, canManage = false }) {
  return `
    <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3">
      <h2 class="flex-1 text-xl font-extrabold">📢 全部公告</h2>
      <button onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
    </div>
    <div class="p-4 space-y-3">${list.map((a) => announcementCard(a, { canStart, expanded: true, canManage })).join('')}</div>`;
}

/* ======================================================================
 * 後台：公告管理
 * ====================================================================== */
const stateOf = (a) => {
  if (!a.active) return '<span class="rounded-md bg-slate-200 px-2 py-0.5 text-sm font-semibold text-slate-800">已下架</span>';
  if (!isVisible(a)) return '<span class="rounded-md bg-slate-200 px-2 py-0.5 text-sm font-semibold text-slate-800">已過期</span>';
  return '<span class="rounded-md bg-green-100 px-2 py-0.5 text-sm font-semibold text-green-900">顯示中</span>';
};

/** ⏳ 公告期限規則：公告最長顯示幾天（有「公告期限規則」權限才能改） */
function policyBox({ maxDays, canPolicy }) {
  return advancedOptions('announce-policy', [`⏳ 公告最長顯示 ${maxDays ? `${maxDays} 天` : '不限制'}`], `
    <section class="flex flex-wrap items-center gap-2" aria-label="公告期限規則">
      <p class="flex-1 min-w-[14rem]"><b>⏳ 公告期限規則：</b>每則公告${maxDays ? `<b>最長顯示 ${maxDays} 天</b>（從發布或修改那天算），時間到自動下架、不再出現在首頁` : '<b>不限制</b>顯示多久（發布的人可以不設過期日）'}。發布的人在這個範圍內自己選過期日。</p>
      ${canPolicy ? `<label class="inline-flex items-center gap-2 font-bold">最長
        <select onchange="App.saveAnnounceMax(this.value)" class="min-h-[48px] rounded-xl border-2 border-slate-400 bg-white px-2 font-bold" aria-label="公告最長顯示幾天">
          ${ANNOUNCE_MAX_OPTIONS.map((d) => `<option value="${d}" ${d === maxDays ? 'selected' : ''}>${d ? `${d} 天` : '不限制'}</option>`).join('')}
        </select></label>` : '<span class="text-sm text-slate-600">（要改請找有「公告期限規則」權限的人）</span>'}
    </section>`, { cls: 'mb-4' });
}

export function announcementsAdminView({ list, workflows, canEditWorkflows = false, deleted = [], maxDays = 0, canPolicy = false }) {
  return `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-1">
      <h2 class="text-xl font-extrabold">📢 公告管理</h2>
      <button onclick="App.openAnnouncementForm()" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 發布公告</button>
    </div>
    <p class="text-slate-700 mb-3">公告會顯示在所有人的首頁，開著畫面的人會即時收到提示。新增申請業務時，也可以在流程設定勾選「自動發布新業務公告」。${canEditWorkflows ? `<button onclick="App.jumpTo('settings')" class="ml-1 underline font-semibold text-blue-800">前往流程設定 ↗</button>` : ''}</p>
    ${policyBox({ maxDays, canPolicy })}
    <div class="space-y-3">
      ${list.length ? list.map((a) => `
        <section class="${BOX} ${isVisible(a) ? '' : 'bg-slate-50'}">
          <div class="flex flex-wrap items-start gap-3">
            <div class="flex-1 min-w-[220px]">
              <div class="flex flex-wrap items-center gap-2">${a.pinned ? '<span class="font-bold text-amber-800">📌 置頂</span>' : ''}${typeBadge(a.type)}${stateOf(a)}</div>
              <h3 class="mt-1 text-lg font-extrabold break-words">${esc(a.title)}</h3>
              <p class="text-sm text-slate-600">發布：${esc(fmtTime(a.publishAt))}・${esc(a.authorName)}・⏳ ${esc(expiryText(a))}${a.workflowId ? `・連結：${esc(workflows.find((w) => w.id === a.workflowId)?.name || '（流程已不存在）')}` : ''}</p>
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

export function announcementModal(a = null, workflows = [], { maxDays = 0 } = {}) {
  const v = a || { type: 'general', title: '', body: '', workflowId: '', pinned: false, expiresAt: defaultExpiry(maxDays) };
  const latest = latestExpiry(maxDays);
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
      ${advancedOptions(`ann-${a?.id || 'new'}`, [
    `⏳ ${v.expiresAt ? `顯示到 ${String(v.expiresAt).slice(5).replace('-', '/')}` : '不過期'}`,
    v.workflowId && `連結「${workflows.find((w) => w.id === v.workflowId)?.name || '申請業務'}」`,
    v.pinned && '📌 置頂',
  ].filter(Boolean), `<div class="space-y-4">
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <p class="block font-bold mb-1">連結申請業務（選填）</p>
          ${groupPicker({ id: 'ann-wf', full: true, ...workflowChoices(workflows, { top: [{ value: '', label: '不連結' }] }), input: { id: 'ann-wf', value: v.workflowId || '' } })}
          <p class="text-sm text-slate-600 mt-1">連結後公告會出現「立即申請」按鈕</p>
        </div>
      </div>
      <fieldset class="rounded-xl border-2 border-rose-200 bg-rose-50/50 p-3">
        <legend class="px-1 font-bold">⏳ 過期日：顯示到哪一天</legend>
        <div class="flex flex-wrap items-center gap-2">
          <input id="ann-exp" type="date" value="${esc(v.expiresAt)}" min="${toDateInput(new Date())}" ${latest ? `max="${latest}" required` : ''} class="${INPUT} max-w-[12rem]" aria-describedby="ann-exp-hint">
          ${expiryChoices(maxDays).map((d) => `<button type="button" onclick="App.annExpiry(${d})" class="min-h-[44px] px-3 rounded-xl border-2 border-rose-300 bg-white font-semibold hover:bg-rose-50">${d < 30 ? `${d} 天` : d < 365 ? `${d / 30} 個月` : '1 年'}</button>`).join('')}
          ${latest ? `<button type="button" onclick="App.annExpiry(${maxDays})" class="min-h-[44px] px-3 rounded-xl border-2 border-rose-500 bg-white font-bold text-rose-800 hover:bg-rose-50">最長（${esc(latest.slice(5).replace('-', '/'))}）</button>`
            : '<button type="button" onclick="App.annExpiry(0)" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">不過期</button>'}
        </div>
        <p id="ann-exp-hint" class="text-sm text-slate-700 mt-1">過了這一天自動下架（之後在「📢 公告管理」還找得到，可以延長或刪除）。公告${esc(maxDaysText(maxDays))}${latest ? `：最晚 ${esc(latest)}` : ''}。</p>
      </fieldset>
      <label class="inline-flex items-center gap-2 min-h-[44px] cursor-pointer"><input id="ann-pin" type="checkbox" class="w-6 h-6 accent-blue-700" ${v.pinned ? 'checked' : ''}>📌 置頂（排在最前面）</label>
      </div>`, { cls: '' })}
      <p id="ann-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      <div class="flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">${a ? '儲存' : '發布'}</button>
      </div>
    </form>`;
}

/* ======================================================================
 * 📣 快速通知（需「快速通知」權限）：勾要通知誰（人、整個單位、職稱、所有人）＋內容 → 出現在對方的 🔔 通知
 * ====================================================================== */
export function quickNotifyModal({ users = [], org = null }) {
  return `
    <form id="qn-form" class="p-5 space-y-4" novalidate>
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">📣 快速通知</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <p class="text-slate-700 -mt-2">直接發通知給選的人：會出現在對方的 🔔 通知（開著畫面的人馬上看到；有開系統通知的會跳出提醒）。要長期公布的事情請用「📢 公告」。</p>
      <div>
        <label for="qn-msg" class="block font-bold mb-1">要說什麼</label>
        <textarea id="qn-msg" rows="3" maxlength="300" placeholder="例：今天下午 3 點消防演練，請各單位準時集合" class="${INPUT} py-2"></textarea>
      </div>
      <label class="inline-flex items-center gap-2 min-h-[44px] cursor-pointer"><input id="qn-imp" type="checkbox" class="w-6 h-6 accent-rose-600">⚠️ 標成【重要】</label>
      <div onchange="App.qnCount()">
        ${accessPicker('qn', [], { users, org, allowEveryone: true, legend: '通知誰', hint: '可以勾整個單位、某個職稱，或一個一個人。' })}
      </div>
      <p id="qn-count" class="font-bold text-rose-800" aria-live="polite"></p>
      <p id="qn-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      <div class="sticky bottom-0 -mx-5 px-5 py-3 bg-white border-t-2 border-slate-200 flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-[2] min-h-[52px] rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-lg font-bold">📣 送出通知</button>
      </div>
    </form>`;
}
