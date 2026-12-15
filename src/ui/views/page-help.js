/**
 * 頁面說明：一句重點一直顯示，操作細節收在「📖 怎麼操作」（打開／收起會記住，每一頁各自記）
 *   讓畫面乾淨，但需要時一點就看得到；新畫面的長說明都用這個
 */
import { esc } from '../../shared/html.js';

const KEY = 'wfproto.help.';
const isOpen = (key) => { try { return localStorage.getItem(KEY + key) === '1'; } catch { return false; } };

/**
 * @param {string} key 每一頁一個名字（記住打開／收起用）
 * @param {string} lead 一直顯示的一句（HTML，已經跳脫過）
 * @param {string} [more] 收起來的操作說明（HTML，已經跳脫過）；空的就只顯示 lead
 */
export function pageHelp(key, lead, more = '') {
  if (!more) return `<p class="text-slate-700 mb-3">${lead}</p>`;
  const open = isOpen(key);
  return `
    <div class="mb-3">
      <p class="text-slate-700">${lead}</p>
      <details data-help="${key}" class="mt-1 group" ${open ? 'open' : ''} ontoggle="App.helpToggle('${key}', this.open)">
        <summary class="inline-flex items-center gap-1 cursor-pointer list-none min-h-[36px] rounded-lg px-2 -ml-2 text-sm font-semibold text-blue-800 hover:bg-blue-50">📖 怎麼操作<span aria-hidden="true" class="group-open:rotate-180 transition-transform">▾</span></summary>
        <div class="mt-1 rounded-xl border-2 border-blue-100 bg-blue-50/50 px-3 py-2 text-sm text-slate-700 space-y-1">${more}</div>
      </details>
    </div>`;
}

/**
 * ⚙️ 進階選項：不常用的設定、篩選平常收起來；要用時點開（要的時候找得到，不要的時候看不到）
 *   收起來時標題列出已經設了什麼（不用打開也知道）；打開／收起記在 ADV_OPTS，重畫不會跳回去
 * @param {string} key 每個地方一個名字
 * @param {string[]} set 已經設定的（純文字，這裡會跳脫）
 * @param {string} inner 收起來的內容（HTML）
 * @param {{ hint?: string, cls?: string, open?: boolean }} [opts] hint：沒設定時標題旁的小字（HTML）；open：一定要打開（例如有錯）
 */
export const ADV_OPTS = new Set();
export function advancedOptions(key, set, inner, { hint = '', cls = 'mt-3', open = false } = {}) {
  const chips = set.length ? set.map((x) => `<span class="rounded-md bg-slate-100 border border-slate-300 px-1.5 py-0.5 text-sm font-semibold">${esc(x)}</span>`).join('')
    : hint ? `<span class="text-sm text-slate-600">${hint}</span>` : '';
  return fold(key, `<span class="font-bold">⚙️ 進階選項</span>${chips}`, `<div class="px-3 pb-3">${inner}</div>`, {
    open, cls: `${cls} rounded-xl border-2 ${set.length ? 'border-slate-400' : 'border-dashed border-slate-300'} bg-white`,
    sumCls: 'min-h-[48px] px-3 py-2 rounded-xl hover:bg-slate-50', indCls: 'ml-auto',
  });
}

/**
 * 收起來的一段（要用時才點開）：⚙️ 進階選項、改密碼、＋ 加欄位…都用這個
 *   打開／收起記在 ADV_OPTS（App.advToggle），重畫不會跳回去；重新整理後收起
 * @param {string} key
 * @param {string} summary 標題（HTML，呼叫的人負責跳脫）
 * @param {string} inner 內容（HTML）
 */
export function fold(key, summary, inner, { cls = '', open: force = false, sumCls = '', indCls = '' } = {}) {
  const open = force || ADV_OPTS.has(key);
  return `
    <details data-adv="${esc(key)}" class="${cls}" ${open ? 'open' : ''} ontoggle="App.advToggle('${esc(key)}', this.open)">
      <summary class="cursor-pointer list-none min-h-[44px] flex flex-wrap items-center gap-x-2 gap-y-1 ${sumCls}">
        ${summary}
        <span data-adv-ind class="${indCls} text-sm font-semibold text-blue-800">${open ? '收起 ▴' : '展開 ▾'}</span>
      </summary>
      ${inner}
    </details>`;
}
