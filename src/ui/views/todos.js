/**
 * 📌 待辦（🔔 通知中心最上面；每個人都有）
 *   上面：系統的待辦（輪到我處理的單、被退回等我補正、財產要接收／盤點、倉庫要補貨）——做完自動消失，點了前往
 *   下面：我自己記的（打一件事按 Enter 加入、可以選日期和時間；打勾＝做完、點文字直接改、✕ 刪掉，都可以 ↩ 復原）
 *   有日期的到時候會在 🔔 提醒一次（domain/todos.js）
 */
import { esc } from '../../shared/html.js';
import { sortTodos, todoState, todoDueText, todoCounts, TODO_LIMITS } from '../../domain/todos.js';

const INPUT = 'min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const CHECKBOX = 'w-6 h-6 accent-blue-700 shrink-0';
const ICON_BTN = 'shrink-0 w-11 h-11 rounded-xl border-2 border-slate-300 bg-white hover:bg-slate-100';
/** 日期的顏色：過期紅、今天橘、明天藍 */
const DUE_TONE = {
  overdue: 'border-red-400 bg-red-50 text-red-800',
  today: 'border-amber-400 bg-amber-50 text-amber-900',
  tomorrow: 'border-blue-300 bg-blue-50 text-blue-900',
  later: 'border-slate-300 bg-white text-slate-700',
};

/**
 * 新增、修改共用的日期＋時間：沒日期時只有一顆「📅 日期」，按了才出現日期（空的日期格 Safari 會顯示灰色的今天，像是已經選了）
 *   選了日期才出現時間；清掉日期＝時間也清掉
 */
const whenInputs = (due = '', time = '', idp = 'td-new') => `
  <button type="button" class="${due ? 'hidden' : ''} min-h-[48px] px-3 rounded-xl border-2 border-slate-300 bg-white font-semibold text-slate-700 hover:bg-slate-100"
    onclick="this.classList.add('hidden'); const d = this.form.due; d.classList.remove('hidden'); d.focus(); try { d.showPicker(); } catch (e) { /* 舊瀏覽器 */ }">📅 日期</button>
  <input type="date" name="due" id="${idp}-due" value="${esc(due)}" aria-label="哪一天（選填）" class="${INPUT} w-[10.5rem] ${due ? '' : 'hidden'}"
    onchange="this.form.time.classList.toggle('hidden', !this.value); if (!this.value) this.form.time.value = ''">
  <input type="time" name="time" id="${idp}-time" value="${esc(time)}" aria-label="幾點（選填）" class="${INPUT} w-[8rem] ${due ? '' : 'hidden'}">`;

/** 一件待辦（editing＝直接改的樣子：文字、日期、時間，Enter 存、Esc 不改） */
function todoRow(t, now, editing) {
  const id = esc(t.id);
  if (editing) {
    return `
      <li data-todo="${id}">
        <form onsubmit="event.preventDefault(); App.todoSave(this, '${id}')" onkeydown="if (event.key === 'Escape') { event.preventDefault(); App.todoEdit(''); }"
          class="rounded-xl border-2 border-blue-600 bg-blue-50 p-2 flex flex-wrap items-center gap-2">
          <input name="text" id="td-edit-text" value="${esc(t.text)}" maxlength="${TODO_LIMITS.text}" required aria-label="要做的事" class="${INPUT} flex-1 min-w-[12rem]">
          ${whenInputs(t.due, t.time, 'td-edit')}
          <button type="submit" class="min-h-[48px] px-4 rounded-xl bg-blue-700 text-white font-bold hover:bg-blue-800">儲存</button>
          <button type="button" onclick="App.todoEdit('')" class="min-h-[48px] px-3 rounded-xl border-2 border-slate-400 bg-white font-semibold">不改</button>
        </form>
      </li>`;
  }
  const st = todoState(t, now);
  const due = todoDueText(t, now);
  return `
    <li data-todo="${id}" class="flex items-center gap-2 rounded-xl border-2 ${st === 'overdue' ? 'border-red-300' : 'border-slate-200'} bg-white pl-2 pr-1 py-1">
      <label class="shrink-0 w-11 h-11 flex items-center justify-center cursor-pointer" title="${t.done ? '還沒做完（取消打勾）' : '做完了'}">
        <input type="checkbox" class="${CHECKBOX}" ${t.done ? 'checked' : ''} onchange="App.todoToggle('${id}', this.checked)" aria-label="${t.done ? '還沒做完' : '做完了'}：${esc(t.text)}">
      </label>
      <button type="button" onclick="App.todoEdit('${id}')" title="點一下修改" class="flex-1 min-w-0 min-h-[44px] text-left py-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span class="break-words ${t.done ? 'line-through text-slate-500' : 'font-semibold'}">${esc(t.text)}</span>
        ${due && !t.done ? `<span class="rounded-md border px-1.5 text-sm font-semibold whitespace-nowrap ${DUE_TONE[st] || DUE_TONE.later}">${st === 'overdue' ? '⚠ ' : '📅 '}${esc(due)}</span>` : ''}
      </button>
      <button type="button" onclick="App.todoRemove('${id}')" aria-label="刪掉：${esc(t.text)}" title="刪掉（可以 ↩ 復原）" class="${ICON_BTN} text-red-700">✕</button>
    </li>`;
}

/**
 * 📌 待辦這一區
 * @param {{ sys: {icon:string, text:string, go:string, tone?:string}[], todos: object[], editId?: string, open?: boolean, doneOpen?: boolean, now?: number }} p
 *   sys.go＝點了要做的事（App.todoGo(...)）
 */
export function todoSection({ sys = [], todos = [], editId = '', open = true, doneOpen = false, now = Date.now() }) {
  const list = sortTodos(todos, now);
  const undone = list.filter((t) => !t.done);
  const done = list.filter((t) => t.done);
  const c = todoCounts(todos, now);
  const chips = [
    sys.length && `<span class="rounded-full bg-red-600 text-white px-2 text-sm font-bold">${sys.length} 項要處理</span>`,
    c.open && `<span class="rounded-full border-2 border-slate-300 bg-white px-2 text-sm font-semibold">我的 ${c.open} 件</span>`,
    c.overdue && `<span class="rounded-full border-2 border-red-400 bg-red-50 px-2 text-sm font-bold text-red-800">⚠ 過期 ${c.overdue}</span>`,
    c.today && `<span class="rounded-full border-2 border-amber-400 bg-amber-50 px-2 text-sm font-bold text-amber-900">今天 ${c.today}</span>`,
  ].filter(Boolean).join('');
  const sysList = sys.length ? `
    <ul class="space-y-2 mb-3" aria-label="系統的待辦">
      ${sys.map((x) => `
        <li><button type="button" onclick="${x.go}" class="w-full min-h-[52px] text-left rounded-xl border-2 ${x.tone || 'border-blue-300 bg-blue-50'} px-3 py-2 flex items-center gap-2 hover:brightness-95">
          <span class="text-xl" aria-hidden="true">${x.icon}</span>
          <span class="flex-1 min-w-0 font-bold break-words">${esc(x.text)}</span>
          <span class="shrink-0 text-sm font-semibold text-blue-800">前往 →</span>
        </button></li>`).join('')}
    </ul>` : '';
  const add = `
    <form onsubmit="event.preventDefault(); App.todoAdd(this)" class="flex flex-wrap items-center gap-2" data-todo-add>
      <input name="text" id="td-new-text" maxlength="${TODO_LIMITS.text}" autocomplete="off" placeholder="＋ 記一件事，按 Enter 加入" aria-label="記一件事" class="${INPUT} flex-1 min-w-[12rem]">
      ${whenInputs()}
      <button type="submit" class="min-h-[48px] px-4 rounded-xl border-2 border-blue-600 bg-white font-bold text-blue-800 hover:bg-blue-50">加入</button>
    </form>`;
  const mine = `
    <h4 class="mt-1 mb-2 font-bold text-slate-800">📝 我自己記的<span class="ml-1 text-sm font-normal text-slate-600">（只有你看得到；有日期的到時候 🔔 提醒你）</span></h4>
    ${add}
    ${undone.length ? `<ul class="mt-2 space-y-1.5" aria-label="還沒做的">${undone.map((t) => todoRow(t, now, t.id === editId)).join('')}</ul>`
    : `<p class="mt-2 text-sm text-slate-600">${done.length ? '🎉 都做完了。' : '還沒有。例如「週五前交月報表」「打電話給廠商」，可以選日期。'}</p>`}
    ${done.length ? `
      <details class="mt-2" ${doneOpen ? 'open' : ''} ontoggle="App.todoDoneFold(this.open)">
        <summary class="cursor-pointer list-none min-h-[44px] flex items-center gap-2 text-sm font-semibold text-slate-700">✓ 做完的 ${done.length} 件<span class="font-normal text-slate-600">（${TODO_LIMITS.keepDoneDays} 天後自動清掉）</span><span class="ml-auto text-blue-800">${doneOpen ? '收起 ▴' : '展開 ▾'}</span></summary>
        <ul class="space-y-1.5">${done.map((t) => todoRow(t, now, t.id === editId)).join('')}</ul>
      </details>` : ''}`;
  return `
    <section class="px-3 pt-3" aria-labelledby="h-todos" data-todo-box>
      <details class="rounded-2xl border-2 ${sys.length || c.overdue ? 'border-amber-400' : 'border-slate-300'} bg-slate-50" ${open ? 'open' : ''} ontoggle="App.todoFold(this.open)">
        <summary class="cursor-pointer list-none min-h-[52px] px-3 py-2 flex flex-wrap items-center gap-2">
          <h3 id="h-todos" class="text-lg font-extrabold">📌 待辦</h3>
          ${chips || '<span class="text-sm text-slate-600">沒有要處理的</span>'}
          <span class="ml-auto text-sm font-semibold text-blue-800">${open ? '收起 ▴' : '展開 ▾'}</span>
        </summary>
        <div class="px-3 pb-3">
          ${sysList}
          ${mine}
        </div>
      </details>
    </section>`;
}

/** 🏠 首頁：自己記的待辦有今天、過期的才出現（點了打開 🔔 的 📌 待辦） */
export function todoHomeCard(todos = [], now = Date.now()) {
  const c = todoCounts(todos, now);
  if (!c.overdue && !c.today) return '';
  const first = sortTodos(todos, now).filter((t) => ['overdue', 'today'].includes(todoState(t, now))).slice(0, 2).map((t) => t.text);
  return `
    <button type="button" onclick="App.openTodos()" class="w-full mb-4 text-left rounded-2xl border-2 ${c.overdue ? 'border-red-400 bg-red-50' : 'border-amber-400 bg-amber-50'} p-4 flex flex-wrap items-center gap-2 hover:brightness-95">
      <span class="text-3xl" aria-hidden="true">📌</span>
      <span class="flex-1 min-w-[200px]">
        <span class="block font-bold ${c.overdue ? 'text-red-900' : 'text-amber-950'}">我的待辦：${[c.today && `今天 ${c.today} 件`, c.overdue && `過期 ${c.overdue} 件`].filter(Boolean).join('、')}</span>
        <span class="block text-sm text-slate-700 break-words">${esc(first.join('、'))}${c.today + c.overdue > first.length ? ' …' : ''}</span>
      </span>
      <span class="font-semibold text-blue-800 underline">打開 →</span>
    </button>`;
}
