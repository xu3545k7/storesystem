/**
 * 🔑 匯出暫時帳密（👥 人員清單）：還沒登入設定的人，挑幾位 → 重新產生暫時密碼 → 一人一段訊息可以複製傳給他
 *   密碼只存雜湊、讀不回原本那組，所以匯出＝換一組新的：之前發給同一個人的紙條就不能用了
 *   1. 選人（依單位分組；勾單位＝整個單位，改下面的人就拆開）
 *   2. 產生 → 每人一段訊息（網址、暫時帳號、暫時密碼、期限）：📋 複製、📋 全部複製、⬇ Excel、🖨 列印
 */
import { esc } from '../../shared/html.js';
import { fmtTime } from '../../shared/time.js';
import { unitGroups } from './admin.js';

const BTN = 'min-h-[48px] px-4 rounded-xl font-bold';

/** 還沒登入設定的人（暫時帳號或暫時密碼還沒換掉） */
export const pendingPeople = (users) => users.filter((u) => u.active && !u.deleted && u.mustChangePassword);

/** 第一步：選人 */
export function tempExportPickModal(users, units) {
  const people = pendingPeople(users);
  const now = Date.now();
  const expired = (u) => u.tempPasswordExpiresAt && Date.parse(u.tempPasswordExpiresAt) < now;
  const groups = unitGroups(people, units);
  return `
    <div class="p-5 space-y-4" id="te-modal">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">🔑 匯出暫時帳密</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <p class="text-slate-800">這裡列的是<b>還沒登入、還沒設定自己帳號密碼</b>的 ${people.length} 個人。勾要發的人 → 產生 → 每個人一段訊息，複製後傳給他本人。</p>
      <p class="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-amber-950">⚠ 系統不保存原本的密碼，所以會<b>重新產生一組新的暫時密碼</b>：勾到的人，之前發的紙條就不能用了（沒勾的人不受影響）。</p>
      <label class="flex items-center gap-3 min-h-[48px] font-bold cursor-pointer">
        <input type="checkbox" id="te-all" class="w-6 h-6" onchange="App.tempPickAll(this.checked)"> 全選（${people.length} 人）
      </label>
      <div class="max-h-[50vh] overflow-auto space-y-3 pr-1" tabindex="0" aria-label="還沒設定的人，可以捲動">
        ${groups.map(({ unit, people: ps }, gi) => `
        <fieldset class="rounded-xl border-2 border-slate-200" data-te-group="${gi}">
          <legend class="sr-only">${unit ? esc(unit.name) : '還沒有單位'}</legend>
          <label class="flex items-center gap-3 min-h-[48px] px-3 bg-slate-50 rounded-t-xl font-extrabold cursor-pointer">
            <input type="checkbox" class="w-6 h-6" data-te-unit="${gi}" onchange="App.tempPickUnit(${gi}, this.checked)">
            <span class="flex-1">${unit ? `🏢 ${esc(unit.name)}` : '❔ 還沒有單位'}</span>
            <span class="text-sm font-semibold text-slate-600">${ps.length} 人</span>
          </label>
          <ul class="divide-y divide-slate-200 px-3">
            ${ps.map((u) => `<li><label class="flex items-center gap-3 min-h-[48px] py-1 cursor-pointer">
              <input type="checkbox" class="w-6 h-6" data-te-person="${esc(u.id)}" data-te-of="${gi}" onchange="App.tempPickSync()">
              <span class="flex-1"><b>${esc(u.name)}</b> ${esc(u.title || '')}${u.ext ? ` <span class="text-sm text-slate-600">☎ ${esc(u.ext)}</span>` : ''}
                <span class="block text-sm ${expired(u) ? 'text-red-800 font-semibold' : 'text-slate-600'}">帳號 <span class="font-mono">${esc(u.account)}</span>${u.mustChangeAccount ? '（暫時）' : ''}・${expired(u) ? '暫時密碼已過期' : `到 ${esc(fmtTime(u.tempPasswordExpiresAt))}`}</span></span>
            </label></li>`).join('')}
          </ul>
        </fieldset>`).join('')}
      </div>
      <p id="te-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      <p id="te-progress" class="hidden font-semibold text-blue-900" role="status" aria-live="polite"></p>
      <div class="flex flex-wrap gap-2 justify-end">
        <button type="button" onclick="UI.closeModal()" class="${BTN} border-2 border-slate-400 hover:bg-slate-100">取消</button>
        <button type="button" id="te-go" onclick="App.tempExportGo()" disabled class="${BTN} bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-40 disabled:cursor-not-allowed">🔑 產生暫時密碼</button>
      </div>
    </div>`;
}

/** 傳給本人的那段訊息 */
export function tempMessage(r, { url = '', expiresAt = '' } = {}) {
  return [
    `【行政管理系統】${r.name} 您好`,
    url ? `網址：${url}` : '',
    `${r.mustChangeAccount ? '暫時帳號' : '帳號'}：${r.account}`,
    `暫時密碼：${r.tempPassword}`,
    expiresAt ? `請在 ${fmtTime(expiresAt)} 前登入` : '',
    r.mustChangeAccount ? '第一次登入請把帳號和密碼都換成自己的。' : '第一次登入請換成自己的密碼。',
  ].filter(Boolean).join('\n');
}

/** 第二步：每個人一段訊息（只出現這一次） */
export function tempExportResultModal({ rows, urls = [], expiresAt = '', skipped = [] }) {
  const url = urls[0] || '';
  return `
    <div class="p-5 space-y-4">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">🔑 暫時帳密（${rows.length} 人）</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <p class="rounded-xl border-2 border-red-300 bg-red-50 p-3 text-red-900 font-semibold">這些密碼只會出現這一次，關掉就看不到了。請<b>一個人只傳給他本人</b>（私訊），不要貼在群組。</p>
      ${url ? '' : '<p class="text-amber-900">⚠ 找不到給同事的網址（系統只開在這台電腦）：訊息裡沒有網址，請另外告訴他。</p>'}
      ${urls.length > 1 ? `<p class="text-sm text-slate-600">訊息用的網址：${esc(url)}（這台還有：${urls.slice(1).map(esc).join('、')}）</p>` : ''}
      ${skipped.length ? `<p class="text-sm text-slate-700">沒有產生：${skipped.map((x) => `${esc(x.name || x.id)}（${esc(x.reason)}）`).join('、')}</p>` : ''}
      <div class="flex flex-wrap gap-2">
        <button type="button" onclick="App.tempCopyAll()" class="${BTN} border-2 border-blue-700 bg-white text-blue-800 hover:bg-blue-50">📋 全部複製</button>
        <button type="button" onclick="App.tempExcel()" class="${BTN} border-2 border-green-700 bg-white text-green-800 hover:bg-green-50">⬇ Excel</button>
        <button type="button" onclick="App.tempPrint()" class="${BTN} border-2 border-slate-400 bg-white hover:bg-slate-100">🖨 列印（一人一張剪開）</button>
      </div>
      <ul class="space-y-3 max-h-[55vh] overflow-auto pr-1" tabindex="0" aria-label="每個人的訊息，可以捲動">
        ${rows.map((r, i) => `
        <li class="rounded-xl border-2 border-slate-200 p-3">
          <div class="flex flex-wrap items-center gap-2 mb-2">
            <span class="flex-1 font-bold">${esc(r.name)} <span class="font-normal text-slate-600">${esc([r.unitName, r.title, r.ext ? `☎ ${r.ext}` : ''].filter(Boolean).join('・'))}</span></span>
            <button type="button" onclick="App.tempCopy(${i})" class="min-h-[44px] px-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">📋 複製</button>
          </div>
          <pre class="whitespace-pre-wrap break-all rounded-lg bg-slate-50 border border-slate-200 p-2 text-sm select-all">${esc(tempMessage(r, { url, expiresAt }))}</pre>
        </li>`).join('')}
      </ul>
      <button type="button" onclick="UI.closeModal()" class="w-full min-h-[52px] rounded-xl border-2 border-slate-400 font-bold hover:bg-slate-100">我發完了，關閉</button>
    </div>`;
}
