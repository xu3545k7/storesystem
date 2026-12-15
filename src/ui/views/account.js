/**
 * 👤 我的帳號：基本資料、改帳號／密碼、我的職權
 * 🔒 用暫時密碼登入後：強制設定新密碼（帳號可改可不改）
 * 🔑 登入頁的「忘記密碼？」
 *
 * 我的職權：每一項都可以「雙擊」（手機：連點兩下，或點一下再點一次）→ 跳出確認 → 前往那個功能的頁面
 */
import { fold } from './page-help.js';
import { esc } from '../../shared/html.js';
import { titleLabel } from '../../domain/constants.js';
import { fmtTime } from '../../shared/time.js';
import { PERMISSION_DEFS } from '../../domain/permissions.js';
import { PERM_GROUP_STYLE } from './permissions.js';
import { PERM_DEST, destLabel } from './links.js';
import { slotLabel } from '../../domain/assignees.js';
import { myDelegationsSection } from './delegations.js';

const INPUT = 'w-full min-w-0 min-h-[52px] rounded-xl border-2 border-slate-400 px-3 text-lg bg-white focus:border-blue-700';
const BOX = 'bg-white rounded-2xl border-2 border-slate-200 p-4 mb-4';

/**
 * 我的職權 → 一項一項（含要前往哪裡）。App 記住這份清單，雙擊時用 index 找回去
 * @param {import('../../data/contracts.js').MyAccess} my
 * @returns {{ group: string, icon: string, title: string, desc: string, dest: object }[]}
 */
export function myAccessItems(my) {
  if (!my) return [];
  const items = [];
  const add = (group, icon, title, desc, dest) => items.push({ group, icon, title, desc, dest });
  my.canStart.forEach((w) => add('📝 可以申請', w.icon, w.name, '送出申請', { view: 'apply', form: w.id, formName: w.name }));
  if (my.assets?.mine || my.assets?.receive) {
    add('🏷️ 財產', '🏷️', `我保管的財產（${my.assets.mine} 件）`, my.assets.receive ? `另有 ${my.assets.receive} 件等你確認接收` : '盤點、回報問題都在這裡', { view: 'assets' });
  }
  my.steps.forEach((s) => add('✅ 流程裡我負責的步驟', s.icon, `${s.workflowName}：${s.label}`,
    s.type === 'APPROVE' ? '審核（輪到你時會出現在首頁的待辦）' : '處理（輪到你時會出現在首頁的待辦）', { view: 'home', label: '🏠 首頁的待辦' }));
  my.supervisorOf.forEach((u) => add('🏢 單位主管', '🏢', u.name, '「申請人的單位主管」審核、超過領用上限的申請會找你', { view: 'home', label: '🏠 首頁的待辦' }));
  my.warehouses.forEach((w) => add('📦 倉庫', w.icon, `${w.name}${w.active ? '' : '（已停用）'}`,
    w.manage ? '可以管理：進貨、盤點、品項與圖片' : '可以查看：剩餘數量與進出紀錄', { view: 'inventory', warehouseId: w.id, warehouseName: w.name }));
  my.viewAll.forEach((w) => add('📋 看得到全部單據的業務', w.icon, w.name, '這個業務所有人的單據都看得到', { view: 'history', wf: w.id, wfName: w.name }));
  PERMISSION_DEFS.filter((p) => my.permissions.includes(p.key)).forEach((p) => {
    const t = my.temporary?.[p.key]; // 臨時開給我的：標出到什麼時候、誰開的
    const note = t ? `${t.unitName ? `🏢 開給整個${t.unitName}` : '⏱ 另外開給你'}${t.until ? `，到 ${fmtTime(t.until)}` : '（永久，直到收回）'}・${t.grantedByName} 開的${t.reason ? `・原因：${t.reason}` : ''}。`
      : my.assigned?.includes(p.key) ? '👤 指定給你的（不是看層級）。'
        : my.rankOf?.[p.key] ? `🪜 ${my.rankOf[p.key]}以上都有。` : '';
    add('🔑 權限', PERM_GROUP_STYLE[p.group]?.icon || '🔑', t ? `${p.short}（${t.unitName ? `整個${t.unitName}` : t.until ? '臨時' : '另外開的'}）` : p.short, `${note}${p.label}`, PERM_DEST[p.key] || { view: 'home' });
  });
  return items;
}

/** 我的職權列表（依類別分組；每一項可雙擊前往） */
function myAccessList(items, my) {
  if (!items.length) return '<p class="text-slate-600">目前沒有特別的職權。需要的話可以請系統管理員協助。</p>';
  const groups = [...new Set(items.map((x) => x.group))];
  return `
    ${my?.isAdmin ? '<p class="mb-2 rounded-xl bg-slate-800 text-white px-3 py-2 font-semibold">👑 你是系統管理員：所有功能都有最高權限</p>' : ''}
    <p class="text-sm text-slate-600 mb-2">雙擊任一項（手機：連點兩下），確認後直接前往那個功能。</p>
    ${groups.map((g) => `
      <h4 class="mt-3 mb-1 font-bold text-slate-700">${esc(g)}</h4>
      <ul class="grid gap-2 sm:grid-cols-2">
        ${items.map((it, i) => (it.group !== g ? '' : `
          <li><button type="button" data-my-item="${i}" onclick="App.myItemTap(${i})" ondblclick="event.preventDefault()"
            class="touch-manipulation select-none w-full min-h-[56px] rounded-xl border-2 border-slate-200 bg-white px-3 py-2 text-left hover:border-blue-400 hover:bg-blue-50/50">
            <span class="block font-bold">${esc(it.icon)} ${esc(it.title)}</span>
            <span class="block text-sm text-slate-600">${esc(it.desc)}</span>
            <span data-tap-hint class="hidden mt-1 text-sm font-bold text-blue-800">再點一次前往 ${esc(destLabel(it.dest))} ↗</span>
          </button></li>`)).join('')}
      </ul>`).join('')}`;
}

/**
 * 👤 我的帳號
 * @param {{ session, my, items, canRename?: boolean }} p canRename：系統管理員（能管理人員的人）可以直接改自己的姓名
 */
export function accountView({ session, my, items = [], delegations = null, canRename = false }) {
  const u = session.user;
  return `
    <h2 class="text-xl font-extrabold mb-3">👤 我的帳號</h2>

    <section class="${BOX}" aria-labelledby="h-me">
      <div class="flex items-start gap-3">
        <span class="w-14 h-14 rounded-full bg-blue-900 text-white font-extrabold text-2xl flex items-center justify-center shrink-0" aria-hidden="true">${esc(u.avatar)}</span>
        <div class="flex-1 min-w-0">
          <h3 id="h-me" class="text-xl font-extrabold">${esc(u.name)}${titleLabel(u) ? ` <span class="font-semibold text-slate-700">${esc(titleLabel(u))}</span>` : ''}</h3>
          <p class="text-slate-700">${u.unitName ? `單位：${esc(u.unitName)}` : '還沒有單位'}${u.role !== 'admin' && u.rankName ? `・層級：${esc(u.rankName)}` : ''}</p>
          ${canRename ? `
            <form class="mt-2 flex flex-wrap items-end gap-2" novalidate onsubmit="event.preventDefault(); App.saveMyName()">
              <div class="flex-1 min-w-[10rem]"><label for="me-name" class="block font-bold mb-1">姓名</label>
                <input id="me-name" value="${esc(u.name)}" maxlength="20" autocomplete="name" class="${INPUT}"></div>
              <button class="min-h-[52px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">儲存姓名</button>
            </form>
            <p class="text-sm text-slate-600 mt-1">單位、職稱在「👥 人員清單」或「🗺️ 組織圖」改。${u.role === 'admin' ? '系統管理員會在職稱後面標「（系統管理員）」。' : ''}</p>`
          : '<p class="text-sm text-slate-600">姓名、單位、職稱由管理員設定；要改的話可以請系統管理員協助。</p>'}
          <form class="mt-3 flex flex-wrap items-end gap-2" novalidate onsubmit="event.preventDefault(); App.saveMyExt()">
            <div class="flex-1 min-w-[10rem] max-w-xs"><label for="me-ext" class="block font-bold mb-1">☎ 我的分機</label>
              <input id="me-ext" value="${esc(u.ext || '')}" maxlength="20" inputmode="tel" placeholder="例：1234" class="${INPUT}"></div>
            <button class="min-h-[52px] px-4 rounded-xl border-2 border-blue-700 bg-white text-blue-800 font-bold hover:bg-blue-50">儲存分機</button>
          </form>
        </div>
      </div>
    </section>

    <section class="${BOX}" aria-labelledby="h-me-acc">
      ${fold('me-account', `<h3 id="h-me-acc" class="font-extrabold text-lg">🔐 帳號與密碼</h3><span class="text-slate-700">帳號：<span class="font-mono font-semibold">${esc(u.account)}</span></span><span class="text-sm font-semibold text-blue-800">・改帳號或密碼</span>`, `
      <p class="text-slate-700 my-3">可以只改帳號、只改密碼，或兩個都改。為了確認是本人，要輸入目前的密碼。</p>
      <form id="me-form" class="grid gap-3 sm:grid-cols-2" novalidate onsubmit="event.preventDefault(); App.saveMyAccount()">
        <div class="sm:col-span-2"><label for="me-account" class="block font-bold mb-1">帳號（登入用）</label>
          <input id="me-account" value="${esc(u.account)}" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="20" class="${INPUT}">
          <p class="text-sm text-slate-600 mt-1">3–20 個英文、數字或 . _ -</p></div>
        <div><label for="me-password" class="block font-bold mb-1">新密碼 <span class="font-normal text-slate-600">（不改就留空）</span></label>
          <input id="me-password" type="password" autocomplete="new-password" class="${INPUT}"></div>
        <div><label for="me-password2" class="block font-bold mb-1">再輸入一次新密碼</label>
          <input id="me-password2" type="password" autocomplete="new-password" class="${INPUT}"></div>
        <div class="sm:col-span-2"><label for="me-current" class="block font-bold mb-1">目前的密碼 <span class="text-red-700">*</span></label>
          <input id="me-current" type="password" autocomplete="current-password" class="${INPUT}"></div>
        <p id="me-err" class="hidden sm:col-span-2 text-red-700 font-semibold" role="alert"></p>
        <button type="submit" class="sm:col-span-2 min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">儲存</button>
      </form>
`)}
    </section>

    <section class="${BOX}" aria-labelledby="h-me-access">
      <h3 id="h-me-access" class="font-extrabold text-lg mb-1">🎖️ 我的職權</h3>
      ${myAccessList(items, my)}
    </section>

    ${delegations ? `
    <section class="${BOX}" aria-labelledby="h-me-dl" id="me-delegations">
      <h3 id="h-me-dl" class="font-extrabold text-lg mb-1">🧑‍🤝‍🧑 職務代理</h3>
      <p class="text-slate-700 mb-3">請假、出差時，指定一位同事代理：這段期間輪到你審核、處理的單，他也能處理。</p>
      ${myDelegationsSection(delegations)}
    </section>` : ''}

    <div class="flex flex-wrap gap-2">
      ${u.role === 'admin' ? '' : '<button type="button" onclick="App.requestHelp()" class="min-h-[48px] px-4 rounded-xl border-2 border-blue-600 bg-white text-blue-800 font-bold hover:bg-blue-50">🙋 請系統管理員協助</button>'}
      <button type="button" onclick="App.logout()" class="min-h-[48px] px-4 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold">登出</button>
    </div>`;
}

/**
 * 雙擊後的確認：要前往嗎？
 * @param {{ icon, title, desc, dest }} item
 * @param {{ lead?: string }} [opts] lead：「你的職權」或「權限」
 */
export function jumpConfirmModal(item, { lead = '你的職權' } = {}) {
  return `
    <div class="p-5 space-y-4">
      <h2 class="text-xl font-extrabold">↗ 前往「${esc(destLabel(item.dest))}」？</h2>
      <p class="text-slate-700">${esc(lead)}：<b>${esc(item.icon)} ${esc(item.title)}</b></p>
      <p class="text-sm text-slate-600">${esc(item.desc)}</p>
      <div class="flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">取消</button>
        <button type="button" onclick="App.doMyJump()" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">前往</button>
      </div>
    </div>`;
}

/** 🔒 用暫時密碼登入：先設定新密碼（帳號可改可不改） */
export function forcePasswordView(user) {
  return `
    <div class="max-w-md mx-auto mt-4 sm:mt-10">
      <form id="force-pw-form" class="bg-white rounded-2xl border-2 border-slate-200 shadow-sm p-6 space-y-4" novalidate onsubmit="event.preventDefault(); App.submitForcedPassword()">
        <div class="text-center">
          <div class="text-5xl" aria-hidden="true">🔒</div>
          <h2 class="text-2xl font-extrabold mt-2">${user.mustChangeAccount ? '請設定自己的帳號和密碼' : '請設定新密碼'}</h2>
          <p class="text-slate-700">${esc(user.name)}，你是用<b>暫時${user.mustChangeAccount ? '帳號和' : ''}密碼</b>登入的${user.tempPasswordExpiresAt ? `（有效到 ${esc(fmtTime(user.tempPasswordExpiresAt))}）` : ''}。${user.mustChangeAccount ? '設定好' : '設定新密碼'}後才能繼續使用。</p>
        </div>
        <div>
          ${user.mustChangeAccount
            ? `<label for="fp-account" class="block font-bold mb-1">你的帳號 <span class="text-red-700">*</span></label>
          <input id="fp-account" value="" placeholder="例如 chen、mei.lin" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="20" class="${INPUT}">
          <p class="text-sm text-slate-600 mt-1">「${esc(user.account)}」是暫時帳號，請換成自己好記的：英文、數字或 . _ -，3–20 字。以後用這個登入</p>`
            : `<label for="fp-account" class="block font-bold mb-1">帳號 <span class="font-normal text-slate-600">（想改再改，不改也可以）</span></label>
          <input id="fp-account" value="${esc(user.account)}" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="20" class="${INPUT}">`}
        </div>
        <div>
          <label for="fp-password" class="block font-bold mb-1">新密碼 <span class="text-red-700">*</span></label>
          <input id="fp-password" type="password" autocomplete="new-password" class="${INPUT}">
          <p class="text-sm text-slate-600 mt-1">至少 4 碼，不能和暫時密碼一樣</p>
        </div>
        <div>
          <label for="fp-password2" class="block font-bold mb-1">再輸入一次新密碼 <span class="text-red-700">*</span></label>
          <input id="fp-password2" type="password" autocomplete="new-password" class="${INPUT}">
        </div>
        <p id="fp-err" class="hidden text-red-700 font-semibold" role="alert"></p>
        <button type="submit" class="w-full min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">儲存，開始使用</button>
        <button type="button" onclick="App.logout()" class="w-full min-h-[48px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">先登出</button>
      </form>
    </div>`;
}

/**
 * 📝 申請帳號（登入頁，平常不出現；按了才打開）
 *   送出後通知系統管理員，任何一位同意就建立帳號：照填的單位、職稱，層級最低（跟基層人員一樣）
 * @param {{ units?: {id, name, titles: string[]}[], sent?: boolean }} o
 */
export function signupModal({ units = [], sent = false } = {}) {
  if (sent) {
    return `
      <div class="p-5 space-y-4">
        <h2 class="text-xl font-extrabold">✅ 已送出，等系統管理員同意</h2>
        <p class="text-slate-700">已經通知系統管理員。任何一位確認後按「同意」，你就可以用<b>剛剛設定的帳號、密碼</b>登入；第一次登入會請你再設定一次密碼。</p>
        <p class="text-slate-700">資料打錯也沒關係，系統管理員同意時可以幫你改，會再告訴你。</p>
        <p class="text-slate-700">新帳號的權限跟基層人員一樣；需要更多權限，請跟系統管理員說。</p>
        <button type="button" onclick="UI.closeModal()" class="w-full min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">知道了</button>
      </div>`;
  }
  const req = '<span class="text-red-700">*</span>';
  const opt = '<span class="font-normal text-slate-600">（選填）</span>';
  return `
    <form id="signup-form" class="p-5 space-y-4" novalidate onsubmit="event.preventDefault(); App.submitSignup()">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">📝 申請帳號</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <p class="text-slate-700">填好送出後會通知系統管理員，<b>同意後就能用這組帳號密碼登入</b>。權限跟基層人員一樣。</p>
      <div>
        <label for="sg-name" class="block font-bold mb-1">姓名 ${req}</label>
        <input id="sg-name" maxlength="20" autocomplete="name" class="${INPUT}">
      </div>
      <div class="grid sm:grid-cols-2 gap-3">
        <div>
          <label for="sg-unit" class="block font-bold mb-1">單位 ${req}</label>
          <select id="sg-unit" class="${INPUT} bg-white" onchange="App.signupUnitChange()">
            <option value="">請選擇…</option>
            ${units.map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label for="sg-title" class="block font-bold mb-1">職稱 ${opt}</label>
          <select id="sg-title" class="${INPUT} bg-white" disabled><option value="">先選單位</option></select>
        </div>
      </div>
      <div>
        <label for="sg-ext" class="block font-bold mb-1">分機 ${opt}</label>
        <input id="sg-ext" maxlength="20" inputmode="tel" placeholder="例：213" class="${INPUT}">
      </div>
      <div class="grid sm:grid-cols-2 gap-3">
        <div>
          <label for="sg-account" class="block font-bold mb-1">想用的帳號 ${req}</label>
          <input id="sg-account" maxlength="30" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="英文或數字" class="${INPUT}">
        </div>
        <div>
          <label for="sg-password" class="block font-bold mb-1">密碼 ${req}</label>
          <input id="sg-password" type="password" autocomplete="new-password" class="${INPUT}">
        </div>
      </div>
      <div>
        <label for="sg-password2" class="block font-bold mb-1">再輸入一次密碼 ${req}</label>
        <input id="sg-password2" type="password" autocomplete="new-password" class="${INPUT}">
      </div>
      <div>
        <label for="sg-note" class="block font-bold mb-1">說明、怎麼聯絡你 ${opt}</label>
        <input id="sg-note" maxlength="100" placeholder="例：新進同仁，12/1 報到；分機 213" class="${INPUT}">
      </div>
      <p id="sg-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      <div class="flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">送出申請</button>
      </div>
    </form>`;
}

/** 🔑 忘記密碼（登入頁） */
export function forgotPasswordModal({ sent = false } = {}) {
  if (sent) {
    return `
      <div class="p-5 space-y-4">
        <h2 class="text-xl font-extrabold">✅ 已通知系統管理員</h2>
        <p class="text-slate-700">系統管理員確認是你本人後，會<b>當面或打電話</b>告訴你一組暫時密碼（<b>一天內有效</b>）。</p>
        <p class="text-slate-700">用暫時密碼登入後，要先設定新密碼；帳號想改也可以順便改。</p>
        <button type="button" onclick="UI.closeModal()" class="w-full min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">知道了</button>
      </div>`;
  }
  return `
    <form id="forgot-form" class="p-5 space-y-4" novalidate onsubmit="event.preventDefault(); App.submitForgotPassword()">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">🔑 忘記密碼</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <p class="text-slate-700">送出後會通知系統管理員。管理員確認是你本人後，會給你一組<b>一天內有效</b>的暫時密碼。</p>
      <div>
        <label for="fg-who" class="block font-bold mb-1">帳號或姓名 <span class="text-red-700">*</span></label>
        <input id="fg-who" maxlength="30" autocapitalize="off" spellcheck="false" placeholder="帳號也忘了，填姓名就可以" class="${INPUT}">
      </div>
      <div>
        <label for="fg-note" class="block font-bold mb-1">怎麼聯絡你 <span class="font-normal text-slate-600">（選填）</span></label>
        <input id="fg-note" maxlength="100" placeholder="例：分機 213、在 3 樓 A 區" class="${INPUT}">
      </div>
      <p id="fg-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      <div class="flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">通知系統管理員</button>
      </div>
    </form>`;
}

/**
 * 🧾 他能做什麼（人員視窗用；跟「🎖️ 我的職權」同一份資料，排成小牌子比較精簡）
 *   收起來時只顯示數字；打開看：可以申請（不能申請的列出「誰可以申請」）、流程裡負責的步驟、單位主管、倉庫、看得到全部單據的業務
 *   功能權限在下面「🔑 這個人的功能權限」，這裡不重複
 * @param {import('../../data/contracts.js').MyAccess} my
 * @param {{ user: object, names?: Record<string, string>, dataLink?: boolean }} p
 */
export function personAccessSection(my, { user, names = {}, dataLink = false }) {
  if (!my) return '';
  const chip = (text, cls = 'border-slate-300 bg-white') => `<span class="inline-flex items-center rounded-lg border-2 ${cls} px-2 py-0.5 text-sm font-semibold">${esc(text)}</span>`;
  const row = (title, list, empty = '（沒有）') => `
    <div><p class="font-bold text-slate-700 mb-1">${title}</p>
      <p class="flex flex-wrap gap-1.5">${list.length ? list.join('') : `<span class="text-sm text-slate-600">${empty}</span>`}</p></div>`;
  const verb = { APPROVE: '審核', EXECUTE: '處理', CONFIRM: '確認' };
  const no = my.cannotStart || [];
  const summary = my.isAdmin ? '👑 系統管理員：全部都有'
    : [`可以申請 ${my.canStart.length} 個業務`, `負責 ${my.steps.length} 個步驟`, my.warehouses.length && `看得到 ${my.warehouses.length} 個倉庫`, my.viewAll.length && `${my.viewAll.length} 個業務看得到全部單據`, my.supervisorOf.length && `${my.supervisorOf.map((x) => x.name).join('、')}的主管`].filter(Boolean).join('・');
  return `
    <details id="ue-access" class="group rounded-xl border-2 border-slate-200 bg-slate-50" data-keep-open="ue-access">
      <summary class="cursor-pointer list-none min-h-[52px] px-3 py-2 flex flex-wrap items-center gap-x-2 rounded-xl hover:bg-white">
        <span class="font-extrabold text-lg">🧾 ${esc(user.name)} 能做什麼</span>
        <span class="text-sm text-slate-600">${esc(summary)}</span>
        <span class="ml-auto text-sm font-semibold text-blue-800"><span class="group-open:hidden">展開 ▾</span><span class="hidden group-open:inline">收起 ▴</span></span>
      </summary>
      <div class="px-3 pb-3 space-y-3">
        ${row('📝 可以申請', my.canStart.map((w) => chip(`${w.icon} ${w.name}`, 'border-green-500 bg-green-50 text-green-950')))}
        ${no.length ? `<details class="rounded-lg border-2 border-slate-200 bg-white">
          <summary class="cursor-pointer min-h-[44px] px-2 flex items-center text-sm font-semibold text-slate-700">🚫 不能申請的 ${no.length} 個業務：為什麼？</summary>
          <ul class="px-2 pb-2 space-y-1 text-sm">${no.map((w) => `<li><b>${esc(w.icon)} ${esc(w.name)}</b>：只有 ${esc((w.startBy || []).map((x) => slotLabel(x, names)).join('、') || '系統管理員')} 可以申請</li>`).join('')}</ul>
        </details>` : ''}
        ${row('✅ 流程裡負責的步驟', my.steps.map((x) => chip(`${x.icon} ${x.workflowName}：${x.label}（${verb[x.type] || '處理'}）`)), '（流程裡沒有指定他）')}
        ${row('📦 看得到的倉庫', my.warehouses.map((w) => chip(`${w.icon} ${w.name}${w.manage ? '（可以管理）' : '（查看）'}`, w.manage ? 'border-amber-500 bg-amber-50 text-amber-950' : 'border-slate-300 bg-white')))}
        ${my.viewAll.length ? row('📋 看得到全部單據的業務', my.viewAll.map((w) => chip(`${w.icon} ${w.name}`))) : ''}
        ${dataLink ? `<button type="button" onclick="UI.closeModal(); App.personToData('${esc(user.id)}')" class="min-h-[40px] px-3 rounded-lg border-2 border-blue-300 bg-white text-sm font-semibold text-blue-800 hover:bg-blue-50">🔐 改他看得到的資料、可以申請的業務 ↗</button>` : ''}
        <p class="text-xs text-slate-600">自己申請、審核、處理過的單本來就看得到，這裡不列。</p>
      </div>
    </details>`;
}
