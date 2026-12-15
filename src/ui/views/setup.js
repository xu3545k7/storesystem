/**
 * 🚀 剛架好的系統（空資料夾第一次啟動）：管理員登入後先做這幾步
 *   1. 管理員密碼（能看到這頁就是改好了）
 *   2. 📥 匯入人員（Excel：姓名、單位、職稱）→ 每人一組暫時帳號密碼
 *   3. 📥 匯入領物紀錄（盤存表 .ods：每張工作表一個倉庫，本月餘存＝現在的數量）
 *   做完按「完成，開始使用」；還沒做完可以先跳過，下次登入再提醒
 *   換電腦／重新架設：直接 ⬆ 從備份還原（舊電腦的 db.json 或下載的備份檔），全部資料一次回來，不用再匯入
 */
import { esc } from '../../shared/html.js';
import { restoreFilePicker, RESTORE_FILES_HINT } from './database.js';

const BTN = 'inline-flex items-center justify-center min-h-[48px] px-4 rounded-xl font-bold';

function step(n, { done, title, body, actions }) {
  return `
    <li class="rounded-2xl border-2 ${done ? 'border-green-600 bg-green-50' : 'border-slate-300 bg-white'} p-4 flex gap-4">
      <div class="shrink-0 w-12 h-12 rounded-full flex items-center justify-center text-xl font-extrabold ${done ? 'bg-green-700 text-white' : 'bg-slate-800 text-white'}" aria-hidden="true">${done ? '✓' : n}</div>
      <div class="flex-1 min-w-0 space-y-2">
        <h3 class="text-lg font-extrabold">${title}${done ? ' <span class="text-green-800 text-base">（完成）</span>' : ''}</h3>
        <div class="text-slate-800">${body}</div>
        ${actions ? `<div class="flex flex-wrap gap-2">${actions}</div>` : ''}
      </div>
    </li>`;
}

/**
 * @param {{ people: number, warehouses: number, items: number }} setup
 * @param {object} user 目前登入的管理員
 */
export function setupView(setup, user, { canRestore = false } = {}) {
  const people = setup.people > 0;
  const stock = setup.items > 0;
  const all = people && stock;
  const left = [!people && '匯入人員', !stock && '匯入領物紀錄'].filter(Boolean);
  return `
    <section class="max-w-3xl mx-auto space-y-5" aria-labelledby="setup-h">
      <div>
        <h2 id="setup-h" class="text-2xl font-extrabold">🚀 開始使用：先把資料放進來</h2>
        <p class="text-slate-700">${esc(user.name)}，系統剛架好、裡面還是空的。照下面的順序做完，大家就可以登入申請、領物了。</p>
      </div>
      ${canRestore ? `
      <div class="rounded-2xl border-2 border-blue-600 bg-blue-50 p-4 space-y-2">
        <h3 class="text-lg font-extrabold">♻️ 換電腦、重新架設？直接從備份還原</h3>
        <p class="text-slate-800">以前用過這個系統，就不用再匯入：選舊電腦的資料檔，人員、帳號密碼、倉庫庫存、單據、流程<b>全部一次回來</b>。還原後用<b>以前的帳號密碼</b>重新登入（現在這個 admin 暫時帳號就不用了）。</p>
        <p class="text-sm text-slate-700">${RESTORE_FILES_HINT}</p>
        ${restoreFilePicker('⬆ 選備份檔還原…', 'min-h-[48px] px-4 rounded-xl font-bold bg-blue-700 hover:bg-blue-800 text-white')}
      </div>
      <p class="font-bold text-slate-700">第一次用這個系統：照下面的順序做</p>` : ''}
      <ol class="space-y-3">
        ${step(1, { done: true, title: '🔑 系統管理員密碼', body: '已經換成你自己的密碼了。' })}
        ${step(2, {
          done: people,
          title: '👥 匯入人員（Excel）',
          body: people
            ? `已經有 <b>${setup.people}</b> 個人。之後有新同事，可以再匯入一次（已經有的會略過），或在 👥 人員清單一個一個加。`
            : `<p>下載範本發給各單位填：<b>姓名、單位、職稱、分機</b>（分機選填）。收回來後選檔案 → 先 👀 預覽 → 匯入。</p>
               <p class="mt-1">系統幫每個人產生<b>暫時帳號和暫時密碼</b>，清單只出現一次：下載或列印發下去；本人第一次登入要換成自己的。</p>`,
          actions: `
            <button type="button" onclick="App.openUserImport()" class="${BTN} ${people ? 'border-2 border-blue-700 text-blue-800 bg-white hover:bg-blue-50' : 'bg-blue-700 hover:bg-blue-800 text-white'}">📥 從 Excel 匯入人員</button>
            ${people ? '' : `<button type="button" onclick="App.userImportTemplate()" class="${BTN} border-2 border-green-700 text-green-800 bg-white hover:bg-green-50">⬇ 下載範本</button>`}
            ${people ? `<button type="button" onclick="App.navTo('access')" class="${BTN} border-2 border-dashed border-slate-400 bg-white hover:bg-slate-100">👥 人員清單 ↗</button>` : ''}`,
        })}
        ${step(3, {
          done: stock,
          title: '📦 匯入領物紀錄（盤存表）',
          body: stock
            ? `已經有 <b>${setup.warehouses}</b> 個倉庫、<b>${setup.items}</b> 個品項。每個月的盤存表也可以在 📦 庫存 →「📋 盤存表」再匯入，數字會對齊。`
            : `<p>選原本的盤存表檔案（例如「1151202領物.ods」，.xlsx、.csv 也可以；自己的 Excel 庫存清單也行，要有「名稱」和「數量」欄）：<b>每張工作表＝一個倉庫</b>（文具用品、清潔用品、垃圾袋…），沒有的倉庫會一起建立。什麼都沒有就先下載空白範本來填。</p>
               <p class="mt-1"><b>本月餘存</b>會當成現在的數量；先看比對結果，按「確定匯入」才寫入。每個倉庫也會建好「○○領用」申請業務，同仁就能線上申請領物。</p>`,
          actions: `
            <button type="button" onclick="App.openStocktake('import')" class="${BTN} ${stock ? 'border-2 border-purple-700 text-purple-900 bg-white hover:bg-purple-50' : 'bg-purple-700 hover:bg-purple-800 text-white'}">📥 匯入盤存表</button>
            ${stock ? `<button type="button" onclick="App.navTo('inventory')" class="${BTN} border-2 border-dashed border-slate-400 bg-white hover:bg-slate-100">📦 庫存 ↗</button>` : `<button type="button" onclick="App.stTemplate()" class="${BTN} border-2 border-green-700 text-green-800 bg-white hover:bg-green-50">⬇ 下載空白範本</button>`}`,
        })}
      </ol>
      <div class="rounded-2xl border-2 ${all ? 'border-green-600' : 'border-slate-300'} bg-white p-4 space-y-3">
        ${all
          ? '<p class="font-semibold text-green-800">都做好了！按下面開始使用（之後還是可以到 👥 人員清單、📦 庫存 再匯入）。</p>'
          : `<p class="text-slate-800">還沒做：<b>${left.join('、')}</b>。可以先跳過，下次登入會再提醒。</p>`}
        <div class="flex flex-wrap gap-2">
          <button type="button" onclick="App.finishSetup()" ${all ? '' : 'disabled'} class="${BTN} flex-[2] bg-green-700 hover:bg-green-800 text-white text-lg disabled:bg-slate-300 disabled:text-slate-600">✓ 完成，開始使用</button>
          ${all ? '' : `<button type="button" onclick="App.setupLater()" class="${BTN} flex-1 border-2 border-slate-400 bg-white hover:bg-slate-100">先跳過</button>`}
        </div>
      </div>
    </section>`;
}
