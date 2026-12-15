/** 登入頁 */
import { esc } from '../../shared/html.js';

export function loginView({ demoAccounts = [], demoPassword = '', remember = false } = {}) {
  const input = 'w-full min-w-0 min-h-[52px] rounded-xl border-2 border-slate-400 px-3 text-lg focus:border-blue-700';
  return `
    <div class="max-w-md mx-auto mt-4 sm:mt-10">
      <form id="login-form" class="bg-white rounded-2xl border-2 border-slate-200 shadow-sm p-6 space-y-4" novalidate>
        <div class="text-center">
          <div class="text-5xl" aria-hidden="true">🔐</div>
          <h2 class="text-2xl font-extrabold mt-2">登入</h2>
          <p class="text-slate-600">請使用您的員工帳號登入</p>
        </div>
        <div>
          <label for="login-account" class="block font-bold mb-1">帳號</label>
          <input id="login-account" autocomplete="username" autocapitalize="off" spellcheck="false" class="${input}">
        </div>
        <div>
          <label for="login-password" class="block font-bold mb-1">密碼</label>
          <div class="flex gap-2">
            <input id="login-password" type="password" autocomplete="current-password" class="${input} flex-1">
            <button type="button" id="pw-toggle" onclick="App.togglePassword()" aria-pressed="false"
              class="shrink-0 min-h-[52px] px-3 rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">顯示</button>
          </div>
        </div>
        <label class="flex items-start gap-3 min-h-[48px] rounded-xl border-2 border-slate-300 px-3 py-2 cursor-pointer hover:bg-slate-50">
          <input id="login-remember" type="checkbox" ${remember ? 'checked' : ''} class="mt-1 w-6 h-6 shrink-0">
          <span><b>保持登入</b><span class="block text-sm text-slate-600">這台電腦／手機下次打開不用再登入（30 天沒用才要重新登入）。共用的電腦不要勾。</span></span>
        </label>
        <p id="login-err" class="hidden text-red-700 font-semibold" role="alert"></p>
        <button type="submit" class="w-full min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">登入</button>
        <div class="flex gap-2">
          <button type="button" onclick="App.openForgotPassword()" class="flex-1 min-h-[48px] rounded-xl text-blue-800 font-semibold underline hover:bg-blue-50">忘記密碼？</button>
          <button type="button" onclick="App.openSignup()" class="flex-1 min-h-[48px] rounded-xl border-2 border-blue-700 bg-white text-blue-800 font-bold hover:bg-blue-50">📝 申請帳號</button>
        </div>
      </form>
      ${demoAccounts.length ? `
        <details class="mt-4 rounded-xl border-2 border-amber-400 bg-amber-50 p-4">
          <summary class="cursor-pointer font-bold min-h-[44px] flex items-center">🧪 原型測試帳號（正式版請關閉 DEMO_MODE）</summary>
          <p class="text-slate-700 mt-2">密碼皆為 ${esc(demoPassword)}</p>
          <ul class="mt-2 grid grid-cols-2 gap-2">
            ${demoAccounts.map((a) => `<li><button type="button" onclick="App.fillDemo('${esc(a)}')" class="w-full min-h-[44px] rounded-lg border-2 border-amber-400 bg-white px-2 font-mono">${esc(a)}</button></li>`).join('')}
          </ul>
        </details>` : ''}
    </div>`;
}
