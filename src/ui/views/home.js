/**
 * 🏠 首頁：公告 + 待辦 + 快速申請 + 我的申請（處理中）
 *
 * 待辦分兩區（先做自己職權內的）：
 *   📥 我承辦的：自己就是這一步的負責人（流程指定的人、職稱、單位主管、倉庫管理人員…）
 *   🤝 可代理的：不是自己負責，但有「代理處理」權限，承辦人請假或沒有人負責時再幫忙（預設收起來）
 * 兩區都可以排序：等最久的先（預設）、需要注意的先、最新的申請先、依申請業務
 */
import { esc } from '../../shared/html.js';
import { isActive, displayName } from '../../domain/constants.js';
import { flowOf, waitingSince, deductTaskOf } from '../../domain/workflows.js';
import { isNew } from '../../domain/announcements.js';
import { fmtTime } from '../../shared/time.js';
import { UI } from '../components.js';
import { recordCard } from './records.js';
import { announcementsSection } from './announcements.js';
import { helpFab } from './helpdesk.js';

const QUICK_LIMIT = 6;

/** 待辦的排序方式 */
export const TODO_SORTS = [
  ['wait', '⏳ 等最久的先'],
  ['attention', '⚠ 需要注意的先'],
  ['new', '🆕 最新的申請先'],
  ['wf', '📋 依申請業務'],
];

/** 需要注意的程度：沒有人負責 > 超量等主管審核 > 要扣庫存 */
const attention = (rec, tasks) => (tasks.some(({ state }) => state.unassigned) ? 4 : 0)
  + (rec.quota?.over && rec.quota?.decision === 'pending' ? 2 : 0)
  + (tasks.some(({ def }) => def.id === deductTaskOf(rec.snapshot)) ? 1 : 0);

/**
 * 待辦排序（同一種排序下，再用「等最久的先」排）
 * @param {(rec) => {def, state}[]} tasksOf 這張單裡要看的步驟（承辦的或代理的）
 */
export function sortTodo(list, sort, tasksOf) {
  const since = new Map(list.map((r) => [r.id, String(waitingSince(r, tasksOf(r)))]));
  const byWait = (a, b) => since.get(a.id).localeCompare(since.get(b.id));
  const arr = [...list];
  if (sort === 'new') return arr.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (sort === 'wf') return arr.sort((a, b) => String(flowOf(a).name).localeCompare(String(flowOf(b).name), 'zh-Hant') || byWait(a, b));
  if (sort === 'attention') return arr.sort((a, b) => attention(b, tasksOf(b)) - attention(a, tasksOf(a)) || byWait(a, b));
  return arr.sort(byWait);
}

/** 提醒開啟桌面通知的橫幅 */
const notifyBanner = () => `
  <div class="mb-5 rounded-2xl border-2 border-blue-400 bg-blue-50 p-4 flex flex-wrap items-center gap-3" role="region" aria-label="通知設定提醒">
    <span class="text-3xl" aria-hidden="true">🔔</span>
    <p class="flex-1 min-w-[200px]">開啟<b>系統通知</b>：視窗縮小、切到別的分頁或程式時，也會跳出提醒。</p>
    <button onclick="App.enableDesktopNotify()" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">開啟</button>
    <button onclick="App.dismissNotifyBanner()" class="min-h-[48px] px-4 rounded-xl border-2 border-slate-400 font-semibold hover:bg-white">不用了</button>
  </div>`;

/** ☑ 一次核准好幾張：選了之後浮在下面的列（App._batchPaint 也用這個更新） */
export function batchBarHtml(n, total, word = '核准') {
  if (!n) return '';
  return `
    <div class="pointer-events-auto max-w-full rounded-2xl border-2 border-green-700 bg-white shadow-xl p-2 flex flex-wrap items-center justify-center gap-2">
      <span class="px-2 font-bold" role="status">已選 ${n} 張</span>
      <button type="button" onclick="App.batchApprove()" class="min-h-[48px] px-4 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold">✔ 一起${esc(word)}（${n}）</button>
      ${n < total ? `<button type="button" onclick="App.batchAll(true)" class="min-h-[48px] px-3 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">全選（${total}）</button>` : ''}
      <button type="button" onclick="App.batchAll(false)" class="min-h-[48px] px-3 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">取消選取</button>
    </div>`;
}

export function homeView({ user, access, records, todo, proxyTodo = [], toFix = [], delegators = [], todoSort = 'wait', proxyOpen = false, workflows, announcements = [], expandedIds, annSeen = new Set(), showNotifyBanner = false, extraBanner = '', assetCard = '', batchIds = new Set(), batchSel = new Set(), batchWord = '核准' }) {
  const ctx = { user, access };
  const todoIds = new Set([...todo, ...proxyTodo, ...toFix].map((r) => r.id));
  const myActive = records.filter((r) => r.applicantId === user.id && isActive(r) && !todoIds.has(r.id));
  // 新上線的業務排前面
  const startable = workflows.filter((wf) => access.canStart(user, wf.id))
    .sort((a, b) => Number(isNew(b.createdAt)) - Number(isNew(a.createdAt)));
  const canStart = (id) => access.canStart(user, id);

  const own = sortTodo(todo, todoSort, (r) => access.ownTasks(user, r));
  const proxy = sortTodo(proxyTodo, todoSort, (r) => access.proxyTasks(user, r));
  const unassigned = proxy.filter((r) => access.proxyTasks(user, r).some(({ state }) => state.unassigned)).length;
  const sortControl = own.length + proxy.length > 1 ? `
    <label class="ml-auto flex items-center gap-2 text-base font-normal">
      <span class="text-slate-600">排序</span>
      <select onchange="App.setTodoSort(this.value)" class="min-h-[44px] rounded-xl border-2 border-slate-400 bg-white px-2 font-semibold">
        ${TODO_SORTS.map(([v, label]) => `<option value="${v}" ${todoSort === v ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
    </label>` : '';

  // 📥 我承辦的：有事情要做時放在最上面（手機打開就先看到），沒有時放在公告後面
  const ownSection = `
    <section class="mb-4" aria-labelledby="h-todo">
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <h2 id="h-todo" class="text-xl font-extrabold flex items-center gap-2">
          📥 我承辦的
          <span class="inline-flex min-w-[28px] h-7 items-center justify-center rounded-full px-2 text-base ${own.length ? 'bg-red-600 text-white' : 'bg-slate-300 text-slate-700'}">${own.length}</span>
        </h2>
        ${sortControl}
        <p class="w-full text-sm text-slate-600">流程交給你（或你的職稱、你管的單位或倉庫）的步驟，請優先處理。</p>
        ${delegators.length ? `<p class="w-full rounded-xl border-2 border-violet-300 bg-violet-50 px-3 py-2 text-violet-950">🧑‍🤝‍🧑 你現在是 <b>${delegators.map((p) => esc(displayName(p))).join('、')}</b> 的職務代理人${delegators.length === 1 && delegators[0].until ? `（到 ${esc(fmtTime(delegators[0].until))}）` : ''}：輪到他的單也列在這裡，標「職務代理」。<button onclick="App.go('account')" class="ml-1 font-semibold text-blue-800 underline">查看 ↗</button></p>` : ''}
      </div>
      ${batchIds.size > 1 ? '<p class="mb-2 text-sm text-slate-600">☑ 好幾張要核准：勾卡片右上角，再按下面的「一起核准」<span class="hidden sm:inline">（Shift 點＝選一段）</span><span class="sm:hidden">（也可以長按卡片）</span></p>' : ''}
      ${own.length
        ? `<div class="grid gap-3 md:grid-cols-2">${own.map((r) => recordCard(r, ctx, 'own', { batch: batchIds.size > 1 && batchIds.has(r.id) ? { on: batchSel.has(r.id) } : null })).join('')}</div>`
        : `<div class="bg-white rounded-2xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600 text-lg">🎉 目前沒有你承辦的單據${proxy.length ? `<span class="block text-base">下面有 ${proxy.length} 張可以代理</span>` : ''}</div>`}
    </section>`;

  // 🤝 可代理的：預設收起來，先做自己的；沒有人負責的會特別標出來
  const proxySection = proxy.length ? `
    <section class="mb-8" aria-labelledby="h-proxy">
      <details ${proxyOpen ? 'open' : ''} ontoggle="App.setProxyOpen(this.open)" class="rounded-2xl border-2 ${unassigned ? 'border-red-300' : 'border-slate-300'} bg-white">
        <summary class="cursor-pointer list-none p-4 flex flex-wrap items-center gap-2 min-h-[56px]">
          <h2 id="h-proxy" class="text-xl font-extrabold flex items-center gap-2">🤝 可代理的
            <span class="inline-flex min-w-[28px] h-7 items-center justify-center rounded-full px-2 text-base bg-slate-500 text-white">${proxy.length}</span></h2>
          ${unassigned ? `<span class="rounded-full border-2 border-red-400 bg-red-50 px-2 py-0.5 text-sm font-bold text-red-800">⚠ ${unassigned} 張沒有人負責</span>` : ''}
          <span class="ml-auto font-semibold text-blue-800"><span class="if-closed">▾ 展開</span><span class="if-open">▴ 收起</span></span>
          <span class="w-full text-sm text-slate-600">不是你承辦的，但你有「代理處理」權限：承辦人請假、或沒有人負責時再幫忙。處理紀錄會標「（代理）」。</span>
        </summary>
        <div class="px-4 pb-4 grid gap-3 md:grid-cols-2">${proxy.map((r) => recordCard(r, ctx, 'proxy')).join('')}</div>
      </details>
    </section>` : '';
  const todoSection = ownSection + (proxySection || '<div class="mb-8"></div>');

  // ↩ 被退回、等自己補正：放最上面（不改就一直卡著）
  const fixSection = toFix.length ? `
    <section class="mb-6" aria-labelledby="h-fix">
      <h2 id="h-fix" class="mb-1 text-xl font-extrabold flex items-center gap-2 text-orange-950">↩ 待你補正
        <span class="inline-flex min-w-[28px] h-7 items-center justify-center rounded-full px-2 text-base bg-orange-600 text-white">${toFix.length}</span></h2>
      <p class="mb-3 text-sm text-slate-600">審核或處理的人請你修改後重新送出；改好之後會從第 1 關重新審核。</p>
      <div class="grid gap-3 md:grid-cols-2">${toFix.map((r) => recordCard(r, ctx, false)).join('')}</div>
    </section>` : '';

  const selected = [...batchSel].filter((id) => batchIds.has(id)).length;
  return `
    ${batchIds.size > 1 ? `<div id="batch-bar" class="fixed inset-x-0 bottom-20 sm:bottom-6 z-40 flex justify-center px-3 pointer-events-none">${batchBarHtml(selected, batchIds.size, batchWord)}</div>` : ''}
    ${showNotifyBanner ? notifyBanner() : ''}${extraBanner}
    <p class="text-lg mb-4">您好，<b>${esc(displayName(user))}</b>${user.unitName ? `<span class="ml-2 text-slate-600">${esc(user.unitName)}</span>` : ''}</p>

    ${fixSection}
    ${assetCard}
    ${todo.length ? todoSection : ''}
    ${announcementsSection(announcements, { canStart, expandedIds, canManage: access.can(user, 'announcement.manage'), seenIds: annSeen })}
    ${todo.length ? '' : todoSection}



    <section class="mb-8" aria-labelledby="h-start">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 id="h-start" class="text-xl font-extrabold">✍️ 快速申請</h2>
        <button onclick="App.go('apply')" class="min-h-[44px] px-3 rounded-xl border-2 border-blue-700 text-blue-800 font-semibold hover:bg-blue-50">全部申請業務（${startable.length}）→</button>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        ${startable.slice(0, QUICK_LIMIT).map((wf) => `
          <button onclick="App.openForm('${esc(wf.id)}')"
            class="group text-left bg-white rounded-2xl border-2 border-slate-300 hover:border-blue-600 hover:shadow-md p-4 flex items-center gap-4 min-h-[88px] transition">
            <span class="text-4xl" aria-hidden="true">${esc(wf.icon)}</span>
            <span class="flex-1 min-w-0">
              <span class="flex flex-wrap items-center gap-2"><span class="text-lg font-extrabold">${esc(wf.name)}</span>${isNew(wf.createdAt) ? '<span class="rounded-md bg-red-600 px-2 py-0.5 text-sm font-bold text-white">NEW</span>' : ''}</span>
              ${wf.desc ? `<span class="block text-slate-700 truncate">${esc(wf.desc)}</span>` : ''}
            </span>
            <span class="text-3xl text-blue-700 group-hover:translate-x-1 transition" aria-hidden="true">›</span>
          </button>`).join('')}
      </div>
      ${startable.length ? '' : '<p class="bg-white rounded-2xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">您目前沒有可發起的申請項目</p>'}
    </section>

    ${myActive.length ? `
    <section aria-labelledby="h-mine">
      <h2 id="h-mine" class="text-xl font-extrabold mb-3">🕒 我的申請（處理中）</h2>
      <div class="grid gap-3 md:grid-cols-2">${myActive.map((r) => recordCard(r, ctx, false)).join('')}</div>
    </section>` : ''}
    ${helpFab()}
    <div class="h-20 sm:h-16" aria-hidden="true"></div>`;
}
