/**
 * 📅 定時收單（BATCH）：單走到這一步先等著，到固定時間（例：每週二 17:00）把等著的單一起往下送
 *
 *   步驟：{ id, type: 'BATCH', label, schedule: { per: 'day'|'week'|'month', day, time: 'HH:MM' }, notify: [對象 slot…] }
 *     per 'week'：day＝星期幾（0＝日）；'month'：day＝幾號（1～31，那個月沒有就用最後一天）；'day'：每天
 *     notify：另外要收到這批總表的人（例：總務主任）；下一步輪到的人（例：倉庫）本來就會收到，不用加
 *   走到時：st.cutoff＝下一次收單時間（走到的時間之後的第一個）；之後才到的算下一批
 *     （不用 waitUntil：那是「確認」等到某天才通知的機制，收單是另一回事）
 *   到時間（伺服器的檢查，跟 ⏰ 逾時一起）：同一個流程、同一步、同一個收單時間的單＝同一批，一起往下送；
 *     這一批讓同一個人收到好幾則「輪到你」的通知 → 合成一則（幾張、品項合計、點了看這批的總表）；申請人的通知照舊一張一則
 *   這一批的代碼：`<步驟 id>@<收單時間>`（還沒收之前就知道，可以先看「下一批」累積了哪些）
 */
import { fmtNotifyDate } from './notify-vars.js';
import { normalizeLines, isItemList, recordLines } from './item-lines.js';

const pad = (n) => String(n).padStart(2, '0');
export const BATCH_PER = { day: '每天', week: '每週', month: '每月' };
export const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];
/** 新加的「定時收單」：週二 17:00 收（週三領物的例子） */
export const DEFAULT_BATCH_SCHEDULE = { per: 'week', day: 2, time: '17:00' };
const CLOCK_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 整理收單時間；不對 → { error } */
export function cleanSchedule(raw) {
  const per = BATCH_PER[raw?.per] ? raw.per : '';
  if (!per) return { error: '請選多久收一次單（每天、每週、每月）' };
  const time = String(raw?.time ?? '');
  if (!CLOCK_RE.test(time)) return { error: '請填幾點收單（例：17:00）' };
  const out = { per, time };
  if (per === 'week') {
    const d = Number(raw?.day);
    if (!Number.isInteger(d) || d < 0 || d > 6) return { error: '請選星期幾收單' };
    out.day = d;
  }
  if (per === 'month') {
    const d = Number(raw?.day);
    if (!Number.isInteger(d) || d < 1 || d > 31) return { error: '請填每月幾號收單（1～31）' };
    out.day = d;
  }
  return { schedule: out };
}

/** 聊天裡打的時間 → 'HH:MM'（17:00、17、5點、下午5點半、17：30）；看不懂 → '' */
export function parseClock(text) {
  const t = String(text ?? '').trim().replace(/：/g, ':');
  const m = /(\d{1,2})\s*(?:[:點時]\s*(\d{1,2}|半)?)?/.exec(t);
  if (!m) return '';
  let h = Number(m[1]);
  const mm = m[2] === '半' ? 30 : Number(m[2] || 0);
  if (/下午|晚上|傍晚/.test(t) && h < 12) h += 12;
  if (h > 23 || mm > 59) return '';
  return `${pad(h)}:${pad(mm)}`;
}
const clock = (time) => String(time).split(':').map(Number);
/** 某月幾號（那個月沒有那一天就用最後一天，例：每月 31 號 → 2 月 28／29 號） */
const monthDay = (y, m, d, time) => {
  const [hh, mm] = clock(time);
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(d, last), hh, mm, 0, 0);
};
/** 今天往後第 k 天（跨月、跨年交給 Date） */
const dayAfter = (y, m, d, k, time) => {
  const [hh, mm] = clock(time);
  return new Date(y, m, d + k, hh, mm, 0, 0);
};
/**
 * 下一次收單時間：from 之後（不含剛好那一刻）的第一個
 * @param {object} sc schedule @param {Date} from
 */
export function nextCutoff(sc, from = new Date()) {
  const s = cleanSchedule(sc).schedule || DEFAULT_BATCH_SCHEDULE;
  const y = from.getFullYear();
  const m = from.getMonth();
  const d = from.getDate();
  if (s.per === 'month') {
    for (let k = 0; k < 3; k++) {
      const t = monthDay(y, m + k, s.day, s.time);
      if (t > from) return t;
    }
  }
  for (let k = 0; k <= 8; k++) {
    const t = dayAfter(y, m, d, k, s.time);
    if (t <= from) continue;
    if (s.per === 'day' || t.getDay() === s.day) return t;
  }
  return dayAfter(y, m, d, 1, s.time);
}

/** 「每週二 17:00」 */
export function scheduleText(sc) {
  const s = cleanSchedule(sc).schedule;
  if (!s) return '（還沒設定收單時間）';
  if (s.per === 'day') return `每天 ${s.time}`;
  if (s.per === 'week') return `每週${WEEKDAY_NAMES[s.day]} ${s.time}`;
  return `每月 ${s.day} 號 ${s.time}`;
}
/** 收單時間：「12/22（二）17:00」 */
export const cutoffText = (iso) => {
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? '' : `${fmtNotifyDate(t)}${pad(t.getHours())}:${pad(t.getMinutes())}`;
};
/** 收單後「來領」的那天，給通知用的變數：每週二收 → {最近的週三}；每天／每月 → {明天} */
export const pickupVar = (sc) => {
  const s = cleanSchedule(sc).schedule;
  return s?.per === 'week' ? `{最近的週${WEEKDAY_NAMES[(s.day + 1) % 7]}}` : '{明天}';
};
/** 方塊上的一句話 */
export const batchText = (task) => `📅 ${scheduleText(task?.schedule)} 收單，一起往下送`;
/** 這一批的代碼 */
export const batchKey = (taskId, cutoffIso) => `${taskId}@${cutoffIso}`;
export const parseBatchKey = (key) => {
  const i = String(key || '').indexOf('@');
  return i > 0 ? { taskId: key.slice(0, i), cutoff: key.slice(i + 1) } : null;
};

/** 一張單要的東西：有連庫存的照庫存設定（品項＋數量欄位），沒有的看表單裡的品項清單 */
const linesFor = (r, fields) => {
  const inv = recordLines(r);
  if (inv.length) return inv;
  return (r.snapshot?.fields || fields).filter(isItemList).flatMap((f) => normalizeLines(r.data?.[f.key]));
};
/**
 * 這一批的品項合計（同一樣東西才加）；也分申請單位
 * @returns {{ item: string, qty: number, byUnit: Record<string, number> }[]}
 */
export function batchItemTotals(records = [], fields = []) {
  const map = new Map();
  records.forEach((r) => linesFor(r, fields).forEach((l) => {
    if (!l.item) return;
    const row = map.get(l.item) || { item: l.item, qty: 0, byUnit: {} };
    row.qty += Number(l.qty) || 0;
    const unit = r.unitName || '（沒有單位）';
    row.byUnit[unit] = (row.byUnit[unit] || 0) + (Number(l.qty) || 0);
    map.set(l.item, row);
  }));
  return [...map.values()].sort((a, b) => a.item.localeCompare(b.item, 'zh-Hant'));
}
/** 「A棟 3、B棟 2」 */
export const byUnitText = (byUnit = {}) => Object.entries(byUnit).map(([u, q]) => `${u} ${q}`).join('、');
/** 通知裡的品項合計：「成人紙尿褲(箱) 30、醫療手套(盒) 10…等 8 樣」 */
export function totalsShort(totals = [], max = 5) {
  if (!totals.length) return '';
  const head = totals.slice(0, max).map((t) => `${t.item} ${t.qty}`).join('、');
  return totals.length > max ? `${head}…等 ${totals.length} 樣` : head;
}
