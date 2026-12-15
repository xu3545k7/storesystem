/**
 * 💬 客服小幫手的畫面：首頁右下角的「💬 客服」按鈕＋聊天視窗（跟 💬 流程精靈同一套泡泡）
 *   電腦：右下角的小視窗，開著也可以繼續操作；手機：整個畫面
 *   聽懂哪一句在 domain/helpdesk.js；回答什麼、按鈕做什麼在 App（_help…）
 *
 * 一則訊息：{ who: 'bot'|'me'|'typing', html, rows?: [{ html, acts }], acts?: [{ label, primary? }] }
 *   按鈕呼叫 App.helpAct(第幾則, 第幾列（-1＝訊息本身）, 第幾個)
 */
import { esc } from '../../shared/html.js';

const CHIP = 'min-h-[44px] px-4 rounded-full border-2 border-blue-600 bg-white text-blue-800 font-semibold hover:bg-blue-50';
const BTN = 'min-h-[40px] px-3 rounded-lg border-2 border-blue-700 bg-white text-blue-800 text-sm font-semibold hover:bg-blue-50';
const BTN_PRIMARY = 'min-h-[40px] px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold';

/** 輸入框上面一直都在的按鈕 */
export const HELP_QUICK = [
  ['apply', '📝 我要申請'],
  ['track', '🔎 我的單到哪了'],
  ['todo', '📥 我要處理的'],
  ['faq', '❓ 常見問題'],
  ['human', '🙋 找真人'],
];

/** 首頁右下角的按鈕 */
export function helpFab() {
  return `<button id="help-fab" type="button" onclick="App.openHelp()" aria-label="客服小幫手：問問題、查我的單到哪了"
    class="fixed right-3 bottom-24 sm:right-6 sm:bottom-6 z-30 min-h-[56px] px-5 rounded-full bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold shadow-xl flex items-center gap-2">
    <span aria-hidden="true">💬</span>客服</button>`;
}

/** 聊天視窗的外框（訊息在 #help-log，由 helpLog 畫） */
export function helpPanel() {
  return `
  <aside id="help-panel" aria-label="客服小幫手" onkeydown="if(event.key==='Escape'){App.closeHelp()}"
    class="hidden flex fixed z-50 inset-0 sm:inset-auto sm:right-6 sm:bottom-6 sm:w-[420px] sm:h-[min(680px,calc(100vh-7rem))] bg-white sm:rounded-2xl sm:border-2 border-slate-300 shadow-2xl flex-col">
    <header class="flex items-center gap-3 px-4 py-3 border-b-2 border-slate-200">
      <span class="shrink-0 w-10 h-10 rounded-full bg-blue-100 grid place-items-center text-xl" aria-hidden="true">💬</span>
      <div class="flex-1 min-w-0">
        <h2 class="font-extrabold text-lg leading-tight">客服小幫手</h2>
        <p class="text-sm text-slate-600 truncate">自動回答・也可以找真人</p>
      </div>
      <button type="button" onclick="App.helpRestart()" title="清掉對話，重新開始" class="min-h-[40px] px-2 rounded-lg text-sm font-semibold text-slate-700 hover:bg-slate-100">↺ 重來</button>
      <button type="button" onclick="App.closeHelp()" aria-label="關閉客服" class="w-11 h-11 shrink-0 rounded-full hover:bg-slate-100 text-2xl">✕</button>
    </header>
    <div id="help-log" class="flex-1 overflow-y-auto p-3 space-y-3" aria-live="polite"></div>
    <div class="border-t-2 border-slate-200 p-2 space-y-2" style="padding-bottom: max(0.5rem, env(safe-area-inset-bottom))">
      <div class="flex gap-2 overflow-x-auto sm:overflow-visible sm:flex-wrap pb-1" role="group" aria-label="常用">
        ${HELP_QUICK.map(([k, label]) => `<button type="button" onclick="App.helpQuick('${k}')" class="shrink-0 min-h-[40px] px-3 rounded-full border-2 border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 whitespace-nowrap">${label}</button>`).join('')}
      </div>
      <form onsubmit="App.helpSubmit(event)" class="flex gap-2">
        <label for="help-q" class="sr-only">打字問問題</label>
        <input id="help-q" type="text" autocomplete="off" enterkeyhint="send" maxlength="200" placeholder="打字問，例如：手套怎麼領"
          class="min-h-[48px] flex-1 min-w-0 rounded-xl border-2 border-slate-400 px-3 text-lg focus:border-blue-700">
        <button type="submit" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">送出</button>
      </form>
    </div>
  </aside>`;
}

const acts = (list, m, r) => (list?.length ? `<div class="mt-2 flex flex-wrap gap-2">${list.map((a, i) => `
  <button type="button" onclick="App.helpAct(${m},${r},${i})" class="${a.chip ? CHIP : a.primary ? BTN_PRIMARY : BTN}">${esc(a.label)}</button>`).join('')}</div>` : '');

const botBubble = (inner) => `
  <div class="flex gap-2 items-start">
    <span class="shrink-0 w-9 h-9 rounded-full bg-blue-100 grid place-items-center text-lg" aria-hidden="true">💬</span>
    <div class="max-w-[88%] min-w-0 rounded-2xl rounded-tl-sm bg-slate-100 px-3 py-2 text-slate-900 break-words">${inner}</div>
  </div>`;

/** 整段對話 */
export function helpLog(log) {
  return log.map((msg, m) => {
    if (msg.who === 'me') {
      return `<div class="flex justify-end"><div class="max-w-[85%] rounded-2xl rounded-tr-sm bg-blue-700 text-white px-3 py-2 break-words">${esc(msg.text)}</div></div>`;
    }
    if (msg.who === 'typing') {
      return botBubble('<span class="help-dots" aria-label="輸入中"><span></span><span></span><span></span></span>');
    }
    const rows = (msg.rows || []).map((row, r) => `
      <li class="rounded-xl bg-white border-2 border-slate-200 p-2">${row.html}${acts(row.acts, m, r)}</li>`).join('');
    return botBubble(`${msg.html || ''}${rows ? `<ul class="mt-2 space-y-2">${rows}</ul>` : ''}${acts(msg.acts, m, -1)}`);
  }).join('');
}

/** 常見問題的回答：純文字，\n 換行 */
export const helpText = (s) => esc(s).replace(/\n/g, '<br>');
