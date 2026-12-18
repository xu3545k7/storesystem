/**
 * 📌 我的待辦：每個人自己記的事情（放在 🔔 通知中心最上面，跟系統的待辦一起）
 *   一件：{ id, userId, text, due?: 'YYYY-MM-DD', time?: 'HH:MM', done, doneAt?, remindedAt?, createdAt, updatedAt }
 *   有日期的到時候提醒一次（🔔 通知）：有時間＝那個時間；只有日期＝那天早上 8 點
 *   做完的留 30 天（可以看、可以 ↩ 復原），之後自動清掉
 */
import { fmtNotifyDate } from './notify-vars.js';

export const TODO_LIMITS = { text: 100, perUser: 300, keepDoneDays: 30 };
/** 只有日期、沒有時間：那天幾點提醒 */
export const TODO_REMIND_AT = '08:00';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * 檢查、整理一件待辦（新增或修改；修改時只改有送來的）
 * @returns {{ value: object, errors: string[] }}
 */
export function cleanTodo(input = {}, prev = null) {
  const errors = [];
  const has = (k) => Object.prototype.hasOwnProperty.call(input, k);
  const text = has('text') ? String(input.text ?? '').replace(/\s+/g, ' ').trim() : prev?.text || '';
  if (!text) errors.push('要寫做什麼');
  else if (text.length > TODO_LIMITS.text) errors.push(`最多 ${TODO_LIMITS.text} 個字`);
  const due = has('due') ? String(input.due ?? '').trim() : prev?.due || '';
  if (due && !validDate(due)) errors.push('日期不對');
  let time = has('time') ? String(input.time ?? '').trim() : prev?.time || '';
  if (time && !TIME_RE.test(time)) errors.push('時間不對');
  if (!due) time = ''; // 沒有日期就不用時間
  const done = has('done') ? !!input.done : !!prev?.done;
  return { value: { text, due, time, done }, errors };
}

/** 提醒的時間（ms）；沒有日期＝null */
export const todoRemindAt = (t) => (t?.due ? new Date(`${t.due}T${t.time || TODO_REMIND_AT}:00`).getTime() : null);

/** 那天的 YYYY-MM-DD（本地時間） */
const ymdOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** 真的有這一天（2/31 不行） */
const validDate = (s) => DATE_RE.test(s) && ymdOf(new Date(`${s}T00:00:00`)) === s;
const dayDiff = (a, b) => Math.round((new Date(`${a}T00:00:00`) - new Date(`${b}T00:00:00`)) / 86400000);

/**
 * 狀態：done 做完了｜overdue 過期｜today 今天｜tomorrow 明天｜later 之後｜none 沒有日期
 *   有時間的：今天但時間過了＝overdue
 */
export function todoState(t, now = Date.now()) {
  if (t.done) return 'done';
  if (!t.due) return 'none';
  const today = ymdOf(new Date(now));
  const d = dayDiff(t.due, today);
  if (d < 0 || (d === 0 && t.time && todoRemindAt(t) < now)) return 'overdue';
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  return 'later';
}

/** 日期的說法：今天 14:00、明天、12/19（五）、過期 2 天 */
export function todoDueText(t, now = Date.now()) {
  if (!t.due) return '';
  const today = ymdOf(new Date(now));
  const d = dayDiff(t.due, today);
  const time = t.time ? ` ${t.time}` : '';
  if (d === 0) return `今天${time}`;
  if (d === 1) return `明天${time}`;
  if (d === -1) return `昨天${time}`;
  if (d < 0) return `${fmtNotifyDate(new Date(`${t.due}T00:00:00`))}${time}（過了 ${-d} 天）`;
  return `${fmtNotifyDate(new Date(`${t.due}T00:00:00`))}${time}`;
}

/**
 * 排序：還沒做的在前面（過期、今天、明天、之後照日期；沒有日期的照加入的順序，新的在前面）；做完的最後（新做完的在前面）
 */
export function sortTodos(list = [], now = Date.now()) {
  const rank = { overdue: 0, today: 1, tomorrow: 2, later: 3, none: 4, done: 5 };
  return [...list].sort((a, b) => {
    const sa = todoState(a, now); const sb = todoState(b, now);
    if (rank[sa] !== rank[sb]) return rank[sa] - rank[sb];
    if (sa === 'done') return String(b.doneAt || '').localeCompare(String(a.doneAt || ''));
    if (sa === 'none') return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    return (todoRemindAt(a) - todoRemindAt(b)) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
}

/** 還沒做的裡面：過期、今天的有幾件（首頁、🔔 標題用） */
export function todoCounts(list = [], now = Date.now()) {
  const open = list.filter((t) => !t.done);
  const st = open.map((t) => todoState(t, now));
  return { open: open.length, overdue: st.filter((s) => s === 'overdue').length, today: st.filter((s) => s === 'today').length, done: list.length - open.length };
}

/** 到期提醒的通知文字 */
export const todoReminderText = (t) => `📌 待辦${t.time ? `（${t.time}）` : '（今天）'}：${t.text}`;
