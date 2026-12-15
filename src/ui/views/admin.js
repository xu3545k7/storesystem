/** 帳號與權限管理（需 user.manage） */
import { pageHelp, advancedOptions } from './page-help.js';
import { titleLabel, displayName } from '../../domain/constants.js';
import { esc } from '../../shared/html.js';
import { jumpLink } from './links.js';
import { groupPicker } from './group-picker.js';
import { fmtTime, relTime } from '../../shared/time.js';
import { deletedSection } from './trash.js';

/**
 * 🪜 人的層級只給系統管理員看（層級跟職稱的叫法常常對不起來，一般人看到會誤會）
 * app 每次重畫時設定（跟 setTrashContext 一樣）
 */
let rankVisible = false;
export const setRankVisible = (on) => { rankVisible = !!on; };

const unitSelect = (id, units, current = '', { canEditUnits = false, onchange = '' } = {}) => `
  <select id="${id}" class="w-full min-h-[52px] rounded-xl border-2 border-slate-400 px-3 text-lg bg-white" ${onchange ? `onchange="${onchange}"` : ''}>
    <option value="">（未設定，不受領用上限限制）</option>
    ${units.filter((u) => u.active || u.id === current).map((u) => `<option value="${esc(u.id)}" ${u.id === current ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
  </select>
  ${canEditUnits ? `<div class="mt-1 flex flex-wrap items-center gap-2"><span class="text-sm text-slate-600">沒有合適的單位？</span>${jumpLink('前往新增單位', "App.jumpTo('units')")}</div>` : ''}`;

/**
 * 職稱欄：依所選單位提示這個單位有哪些職稱（🪜 層級與職稱的方塊），並即時顯示層級
 * @param {string} p 'uf'（新增）或 'ue'（編輯）
 */
export function titleField(p, org, unitId = '', title = '', { canEditOrg = false } = {}) {
  const input = 'w-full min-h-[52px] rounded-xl border-2 border-slate-400 px-3 text-lg bg-white';
  return `
    <label for="${p}-title" class="block font-bold mb-1">職稱</label>
    <input id="${p}-title" value="${esc(title)}" maxlength="10" list="${p}-title-list" placeholder="例：主任、組長、同仁、堂長、照服員" class="${input}" oninput="App.refreshTitleHint('${p}')">
    <datalist id="${p}-title-list">${titleOptions(org, unitId)}</datalist>
    <p id="${p}-rank" class="mt-1 text-sm">${rankHint(org, unitId, title, canEditOrg)}</p>`;
}
export const titleOptions = (org, unitId) => (org?.units.find((u) => u.id === unitId)?.titles || [])
  .map((t) => `<option value="${esc(t.title)}">${rankVisible ? esc(org.rankName(t.rankId)) : ''}</option>`).join('');
/** 「層級：組長」或「這個職稱不在單位的方塊裡」 */
export function rankHint(org, unitId, title, canEditOrg = false) {
  if (!org || !unitId) return '<span class="text-slate-600">選了單位之後，會提示這個單位有哪些職稱。</span>';
  if (!title) return `<span class="text-slate-600">「${esc(org.unitName(unitId))}」的職稱：${esc((org.units.find((u) => u.id === unitId)?.titles || []).map((t) => t.title).join('、') || '（還沒設定）')}</span>`;
  const rankId = org.rankIdOf({ unitId, title });
  const fix = canEditOrg ? ` <button type="button" onclick="App.jumpTo('org')" class="underline font-semibold text-blue-800">前往${rankVisible ? '層級與' : ''}職稱 ↗</button>` : '';
  if (!rankVisible) { // 不是系統管理員：只說職稱對不對，不講層級
    return rankId
      ? `<span class="font-semibold text-green-800">✓ 「${esc(org.unitName(unitId))}」有這個職稱</span>`
      : `<span class="font-semibold text-amber-800">⚠ 「${esc(title)}」不在「${esc(org.unitName(unitId))}」的職稱裡（依職務自動有的權限不會有）。</span>${fix}`;
  }
  return rankId
    ? `<span class="font-semibold text-green-800">🪜 層級：${esc(org.rankName(rankId))}</span>`
    : `<span class="font-semibold text-amber-800">⚠ 「${esc(title)}」不在「${esc(org.unitName(unitId))}」的職稱方塊裡，目前沒有層級。</span>${fix}`;
}

/** 人員依單位分組：照單位的順序（和組織圖一樣），還沒有單位的放最後；組裡照人員順序 */
export function unitGroups(users, units) {
  const known = new Set(units.map((u) => u.id));
  const groups = units.map((unit) => ({ unit, people: users.filter((u) => u.unitId === unit.id) })).filter((g) => g.people.length);
  const none = users.filter((u) => !u.unitId || !known.has(u.unitId));
  return none.length ? [...groups, { unit: null, people: none }] : groups;
}

export function adminView({ me, users, units = [], org = null, resets = [], deleted = [], signups = [] }) {
  const btn = 'min-h-[44px] px-3 rounded-xl border-2 font-semibold';
  const rankBadge = (u) => {
    if (me?.role !== 'admin') return ''; // 🪜 層級只給系統管理員看
    if (u.role === 'admin') return ''; // 已經標在職稱上：「主管（系統管理員）」
    const rk = org?.rankIdOf(u);
    return rk ? ` <span class="rounded-md bg-violet-100 px-2 py-0.5 text-sm text-violet-900">🪜 ${esc(org.rankName(rk))}</span>`
      : ' <span class="rounded-md bg-amber-100 px-2 py-0.5 text-sm text-amber-900">沒有層級</span>';
  };
  const pending = users.filter((u) => u.active && u.mustChangePassword).length; // 還沒登入設定自己帳密的人
  return `
    <h2 class="text-xl font-extrabold mb-1">👥 人員清單</h2>
    ${pageHelp('users', '點人名＝打開這個人：基本資料、能做什麼、功能權限、職務代理都在裡面。',
    '<p>權限跟著<b>層級</b>走（單位＋職稱決定層級）：到「🔑 功能權限」設定每個權限從哪一層開始有，或指定給某些人。</p><p>「系統管理員」在人員的「編輯 → ⚙️ 進階選項」打勾，打勾的人擁有全部權限。也可以在「🗺️ 組織圖」直接看到每個人在哪個單位、哪一層。</p>')}
    ${signupRequests(signups)}
    ${resetRequests(resets, users, me, units)}

    <section class="bg-white rounded-2xl border-2 border-slate-200 p-4 mb-4" aria-labelledby="h-users">
      <div class="flex flex-wrap items-center justify-between gap-3 mb-2">
        <h3 id="h-users" class="font-extrabold text-lg">人員帳號（${users.length}）</h3>
        <div class="flex flex-wrap gap-2">
          ${pending ? `<button onclick="App.openTempExport()" class="min-h-[48px] px-4 rounded-xl border-2 border-amber-600 bg-white text-amber-900 font-bold hover:bg-amber-50">🔑 匯出暫時帳密（${pending} 人還沒設定）</button>` : ''}
          <button onclick="App.openUserImport()" class="min-h-[48px] px-4 rounded-xl border-2 border-blue-700 bg-white text-blue-800 font-bold hover:bg-blue-50">📥 從 Excel 匯入人員</button>
          <button onclick="App.openUserForm()" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 新增人員</button>
        </div>
      </div>
      <label class="block mb-3"><span class="sr-only">找人</span>
        <input type="search" oninput="App.filterPeople(this.value)" placeholder="🔍 找人：姓名、職稱、分機或帳號" class="w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 text-lg bg-white">
      </label>
      <p id="people-none" class="hidden py-3 text-slate-700">找不到符合的人。</p>
      ${unitGroups(users, units).map(({ unit, people }) => `
      <details open class="people-group mb-3 rounded-xl border-2 border-slate-200" data-group>
        <summary class="cursor-pointer min-h-[48px] px-3 flex items-center gap-2 bg-slate-50 rounded-xl font-extrabold text-lg">
          <span class="flex-1">${unit ? `🏢 ${esc(unit.name)}${unit.active === false ? ' <span class="text-sm font-semibold text-slate-600">（已停用）</span>' : ''}` : '❔ 還沒有單位'}</span>
          <span class="text-base font-semibold text-slate-600" data-count>${people.length} 人</span>
        </summary>
        <ul class="divide-y divide-slate-200 px-3">
        ${people.map((u) => {
          const self = u.id === me.id;
          return `<li class="py-3 flex flex-wrap items-center gap-3" data-person="${esc([u.name, u.title, u.ext, u.account].filter(Boolean).join(' ').toLowerCase())}">
            <span class="w-11 h-11 rounded-full ${u.active ? 'bg-blue-900 text-white' : 'bg-slate-300 text-slate-700'} font-extrabold text-lg flex items-center justify-center shrink-0" aria-hidden="true">${esc(u.avatar)}</span>
            <div class="flex-1 min-w-[150px]">
              <div class="font-bold">${esc(u.name)}${titleLabel(u) ? ` <span class="font-semibold text-slate-700">${esc(titleLabel(u))}</span>` : ''}${rankBadge(u)}${self ? ' <span class="text-blue-800">（您）</span>' : ''}${u.active ? '' : ' <span class="rounded-md bg-slate-200 px-2 py-0.5 text-sm text-slate-800">已停用</span>'}${u.mustChangePassword ? ` <span class="rounded-md bg-amber-100 px-2 py-0.5 text-sm text-amber-900">🔑 暫時${u.mustChangeAccount ? '帳號、' : ''}密碼（到 ${esc(fmtTime(u.tempPasswordExpiresAt))}），等本人登入改${u.mustChangeAccount ? '成自己的' : '密碼'}</span>` : ''}</div>
              <div class="text-sm text-slate-600">${u.ext ? `<span class="font-bold text-slate-900">☎ 分機 ${esc(u.ext)}</span>・` : ''}<span class="font-mono">帳號：${esc(u.account)}</span></div>
            </div>
            <button onclick="App.editUser('${esc(u.id)}')" class="${btn} border-slate-400 hover:bg-slate-100" title="姓名、單位、職稱；⚙️ 進階選項：系統管理員、刪除">編輯</button>
            <button onclick="App.resetPassword('${esc(u.id)}')" class="${btn} border-slate-400 hover:bg-slate-100">重設密碼</button>
          </li>`;
        }).join('')}
        </ul>
        <div class="px-3 pb-3"><button type="button" onclick="App.openUserForm({ preset: { unitId: '${unit ? esc(unit.id) : ''}' } })" class="min-h-[44px] px-3 rounded-xl border-2 border-dashed border-slate-400 text-slate-700 font-semibold hover:bg-slate-100">＋ 新增人員${unit ? `到「${esc(unit.name)}」` : ''}</button></div>
      </details>`).join('')}
    </section>
    <p class="text-slate-700">「誰可以發起、誰審核、通知誰」在 <button onclick="App.jumpTo('settings')" class="underline font-semibold text-blue-800 min-h-[44px]">⚙️ 流程設定</button>；「看得到哪個倉庫、哪個業務的全部單據」在 <button onclick="App.jumpTo('data-access')" class="underline font-semibold text-blue-800 min-h-[44px]">🔐 資料權限</button>。</p>
    ${deletedSection({ kind: 'user', title: '人員', rows: deleted, note: (r) => `<span class="text-sm">（帳號 ${esc(r.originalAccount)}）</span>`, hint: '恢復後帳號、密碼、單位主管都和刪除前一樣；原本的帳號被別人用了的話，會請你換一個。' })}`;
}

/** 編輯姓名與職稱 */
export function userEditModal(u, units = [], { canEditUnits = false, org = null, canEditOrg = false, canDelete = false, canEdit = true, grantsHtml = '', delegationsHtml = '', accessHtml = '', canAudit = false, isSelf = false } = {}) {
  const input = 'w-full min-h-[52px] rounded-xl border-2 border-slate-400 px-3 text-lg bg-white';
  const head = (title) => `
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">${title}</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      ${canAudit ? `<button type="button" onclick="App.openAuditFor('${esc(u.id)}')" class="min-h-[40px] px-3 rounded-lg border-2 border-slate-300 bg-white text-sm font-semibold text-blue-900 hover:bg-blue-50">📜 ${esc(u.name)} 的操作紀錄 ↗</button>` : ''}`;
  // 只有「臨時開權限」、不能改人員資料：只看、只管權限
  if (!canEdit) {
    const unitName = units.find((x) => x.id === u.unitId)?.name || '';
    return `
    <div id="user-edit-form" class="p-5 space-y-4">
      ${head(`👤 ${esc(u.name)}`)}
      <p class="text-slate-700">${esc([unitName, titleLabel(u), u.ext ? `☎ 分機 ${u.ext}` : ''].filter(Boolean).join('・') || '還沒有單位、職稱')}</p>
      ${accessHtml}
      ${grantsHtml}
      ${delegationsHtml}
      <button type="button" onclick="UI.closeModal()" class="w-full min-h-[48px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">關閉</button>
    </div>`;
  }
  return `
    <form id="user-edit-form" class="p-5 space-y-4" novalidate>
      ${head(`編輯 ${esc(u.name)}`)}
      <div><label for="ue-name" class="block font-bold mb-1">姓名</label><input id="ue-name" value="${esc(u.name)}" maxlength="20" class="${input}"></div>
      <div><label for="ue-unit" class="block font-bold mb-1">所屬單位</label>${unitSelect('ue-unit', units, u.unitId || '', { canEditUnits, onchange: "App.refreshTitleHint('ue')" })}</div>
      <div>${titleField('ue', org, u.unitId || '', u.title || '', { canEditOrg })}</div>
      <div><label for="ue-ext" class="block font-bold mb-1">☎ 分機 <span class="font-normal text-slate-600">（選填）</span></label><input id="ue-ext" value="${esc(u.ext || '')}" maxlength="20" inputmode="tel" placeholder="例：1234" class="${input}"></div>
      <p class="text-sm text-slate-600">單位決定領用上限與超量時由誰審核；職稱決定層級（權限跟著層級走）。舊單據上的姓名會保留當時的紀錄。</p>
      ${accessHtml}
      ${grantsHtml}
      ${delegationsHtml}
      ${advancedOptions(`user-${u.id}`, [u.role === 'admin' && '👑 系統管理員'].filter(Boolean), `<div class="space-y-3">
        <label class="flex items-center gap-3 min-h-[48px] ${isSelf ? 'opacity-60' : 'cursor-pointer'}"><input type="checkbox" class="w-6 h-6 accent-slate-800" ${u.role === 'admin' ? 'checked' : ''} ${isSelf ? 'disabled title="不能變更自己的系統管理員身分"' : ''}
          onchange="App.setAdmin('${esc(u.id)}', this.checked, this)">
          <span><b>系統管理員</b><span class="block text-sm text-slate-600">擁有全部權限（馬上生效）。一般人員的權限跟著層級走（🔑 功能權限）。${isSelf ? '不能變更自己的。' : ''}</span></span></label>
        ${canDelete ? `<div class="rounded-xl border-2 border-red-200 bg-red-50/50 p-3 flex flex-wrap items-center gap-2">
          <span class="flex-1 min-w-[200px] text-sm text-slate-700">刪除後這個人從所有清單消失、不能登入；以前的單據仍保留他的姓名。</span>
          <button type="button" onclick="App.deleteUser('${esc(u.id)}')" class="min-h-[48px] px-4 rounded-xl border-2 border-red-600 text-red-700 font-bold hover:bg-red-50">🗑 刪除這個人</button>
        </div>` : ''}
      </div>`, { cls: '', hint: '系統管理員、刪除這個人' })}
      <p id="ue-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      <div class="flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[48px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-1 min-h-[48px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">儲存</button>
      </div>
    </form>`;
}

export function userFormModal(units = [], { canEditUnits = false, org = null, canEditOrg = false } = {}) {
  const input = 'w-full min-h-[52px] rounded-xl border-2 border-slate-400 px-3 text-lg bg-white';
  return `
    <form id="user-form" class="p-5 space-y-4" novalidate>
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">＋ 新增人員</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <div><label for="uf-name" class="block font-bold mb-1">姓名</label><input id="uf-name" maxlength="20" class="${input}"></div>
      <div><label for="uf-unit" class="block font-bold mb-1">所屬單位</label>${unitSelect('uf-unit', units, '', { canEditUnits, onchange: "App.refreshTitleHint('uf')" })}</div>
      <div>${titleField('uf', org, '', '', { canEditOrg })}</div>
      <div><label for="uf-ext" class="block font-bold mb-1">☎ 分機 <span class="font-normal text-slate-600">（選填）</span></label><input id="uf-ext" maxlength="20" inputmode="tel" placeholder="例：1234" class="${input}"></div>
      <div><label for="uf-account" class="block font-bold mb-1">帳號（英數 3–20 字）</label><input id="uf-account" maxlength="20" autocapitalize="off" spellcheck="false" class="${input} font-mono"></div>
      <div><label for="uf-password" class="block font-bold mb-1">暫時密碼（至少 4 碼）<span class="block text-sm font-normal text-slate-600">告訴本人；第一次登入會要他改成自己的密碼（7 天內要登入）</span></label><input id="uf-password" type="text" autocomplete="new-password" class="${input} font-mono"></div>
      ${advancedOptions('user-new', [], `
        <label class="flex items-center gap-3 min-h-[48px] cursor-pointer"><input id="uf-admin" type="checkbox" class="w-6 h-6 accent-slate-800">
          <span><b>系統管理員</b><span class="block text-sm text-slate-600">擁有全部權限。一般人員的權限跟著層級走（🔑 功能權限）。</span></span></label>`, { cls: '', hint: '系統管理員' })}
      <p id="uf-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      <div class="flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[48px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-1 min-h-[48px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">建立</button>
      </div>
    </form>`;
}

/**
 * 📝 登入頁的「申請帳號」：任何一位系統管理員同意就建立帳號（照填的單位、職稱，一般人員、層級最低）
 *   沒有待審核、也沒有最近處理過的就不出現
 */
function signupRequests(signups = []) {
  const pending = signups.filter((r) => r.status === 'PENDING');
  const done = signups.filter((r) => r.status !== 'PENDING').slice(0, 10);
  if (!pending.length && !done.length) return '';
  const btn = 'min-h-[44px] px-3 rounded-xl border-2 font-semibold';
  return `
    <section class="rounded-2xl border-2 ${pending.length ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white'} p-4 mb-4" aria-labelledby="h-signups">
      <h3 id="h-signups" class="font-extrabold text-lg">📝 帳號申請${pending.length ? `（${pending.length} 件待審核）` : ''}</h3>
      ${pending.length ? `<p class="text-slate-700 mb-2">確認是本人就按「同意」：打錯的地方可以先改，再建立帳號。預設<b>權限跟基層人員一樣</b>；密碼是暫時的，本人第一次登入要改成自己的。</p>
      <ul class="space-y-2">${pending.map((r) => `
        <li class="rounded-xl border-2 border-blue-300 bg-white p-3">
          <p class="font-bold">${esc(r.name)}<span class="font-normal text-sm text-slate-600">・${esc(relTime(r.createdAt))}</span></p>
          <p class="text-slate-700">${esc(r.unitName || '（單位已刪除）')}${r.title ? `・${esc(r.title)}` : ''}・帳號 <span class="font-mono">${esc(r.account)}</span>${r.ext ? `・分機 ${esc(r.ext)}` : ''}</p>
          ${r.note ? `<p class="text-slate-700">說明：${esc(r.note)}</p>` : ''}
          <div class="mt-2 flex flex-wrap gap-2">
            <button type="button" onclick="App.approveSignup('${esc(r.id)}')" class="${btn} border-blue-700 bg-blue-700 text-white hover:bg-blue-800">✓ 同意…</button>
            <button type="button" onclick="App.rejectSignup('${esc(r.id)}')" class="${btn} border-slate-400 bg-white hover:bg-slate-100">不同意</button>
          </div>
        </li>`).join('')}</ul>` : ''}
      ${done.length ? `<details class="mt-2"><summary class="cursor-pointer font-semibold text-slate-700 min-h-[44px] flex items-center">最近處理過的（${done.length}）</summary>
        <ul class="text-sm text-slate-700 space-y-1">${done.map((r) => `<li>${esc(r.name)}（${esc(r.account)}）：${r.status === 'APPROVED' ? '✓ 已建立帳號' : '✕ 不同意'}・${esc(r.handledByName)}・${esc(fmtTime(r.handledAt))}</li>`).join('')}</ul></details>` : ''}
    </section>`;
}

/**
 * 📝 同意帳號申請：先看一次、可以改（本人打錯也能補救），再建立帳號
 *   密碼一律是暫時的（跟新增人員一樣）；空白＝用本人申請時設的
 */
export function signupApproveModal(r, units = [], { org = null, canEditOrg = false } = {}) {
  const input = 'w-full min-h-[52px] rounded-xl border-2 border-slate-400 px-3 text-lg bg-white';
  return `
    <form id="signup-approve-form" class="p-5 space-y-4" novalidate onsubmit="event.preventDefault(); App.submitApproveSignup('${esc(r.id)}')">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">✓ 同意 ${esc(r.name)} 的帳號申請</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <p class="text-slate-700">下面是本人填的，<b>打錯了可以直接改</b>，改好再按「建立帳號」。${r.note ? `<span class="block">說明：${esc(r.note)}</span>` : ''}</p>
      <div><label for="sa-name" class="block font-bold mb-1">姓名</label><input id="sa-name" value="${esc(r.name)}" maxlength="20" class="${input}"></div>
      <div><label for="sa-unit" class="block font-bold mb-1">所屬單位</label>${unitSelect('sa-unit', units, r.unitId || '', { onchange: "App.refreshTitleHint('sa')" })}</div>
      <div>${titleField('sa', org, r.unitId || '', r.title || '', { canEditOrg })}</div>
      <div><label for="sa-ext" class="block font-bold mb-1">☎ 分機 <span class="font-normal text-slate-600">（選填）</span></label><input id="sa-ext" value="${esc(r.ext || '')}" maxlength="20" inputmode="tel" class="${input}"></div>
      <div><label for="sa-account" class="block font-bold mb-1">帳號（英數 3–20 字）</label><input id="sa-account" value="${esc(r.account)}" maxlength="20" autocapitalize="off" spellcheck="false" class="${input} font-mono"></div>
      <div><label for="sa-password" class="block font-bold mb-1">暫時密碼 <span class="font-normal text-slate-600">（選填）</span>
        <span class="block text-sm font-normal text-slate-600">空白＝用本人申請時設的密碼；本人忘了或打錯，就在這裡填一組告訴他。不管哪一種都是暫時的：第一次登入要改成自己的（7 天內要登入）。</span></label>
        <input id="sa-password" type="text" autocomplete="new-password" class="${input} font-mono"></div>
      <p id="sa-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      <div class="flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[48px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-[2] min-h-[48px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">建立帳號</button>
      </div>
    </form>`;
}

/**
 * 忘記密碼的申請：先確認是本人（當面或電話），再按「同意」發暫時密碼
 * 符合的人不只一位、或找不到時，可以從清單選是誰
 */
function resetRequests(resets = [], users = [], me = null, units = []) {
  const pending = resets.filter((r) => r.status === 'PENDING');
  const done = resets.filter((r) => r.status !== 'PENDING').slice(0, 10);
  if (!pending.length && !done.length) return '';
  const btn = 'min-h-[44px] px-3 rounded-xl border-2 font-semibold';
  const others = users.filter((u) => u.active && u.id !== me?.id);
  const pick = (r) => {
    if (r.people.length === 1) {
      const p = r.people[0];
      return `<p class="mt-1">是 <b>${esc(p.name)}</b><span class="text-slate-600">（帳號 ${esc(p.account)}${p.unitName ? `・${esc(p.unitName)}` : ''}）</span></p>`;
    }
    // 符合的幾位直接列；找不到時從全部的人選（依單位收起來）
    const top = r.people.map((p) => ({ value: p.id, label: p.name, sub: `帳號 ${p.account}${p.unitName ? `・${p.unitName}` : ''}` }));
    const groups = r.people.length ? [] : unitGroups(others, units).map(({ unit, people }) => ({
      icon: '👥', label: unit?.name || '（沒有單位）', items: people.map((u) => ({ value: u.id, label: displayName(u), sub: `帳號 ${u.account}` })),
    }));
    return `
      <p class="block mt-1 font-semibold">${r.people.length ? `有 ${r.people.length} 位符合，是哪一位？` : '找不到這個帳號或姓名，確認是哪一位：'}</p>
      <div class="mt-1 max-w-md">${groupPicker({ id: `pr-${r.id}`, full: true, top, groups, input: { id: `pr-user-${r.id}`, value: '' } })}</div>`;
  };
  return `
    <section class="rounded-2xl border-2 ${pending.length ? 'border-amber-500 bg-amber-50' : 'border-slate-200 bg-white'} p-4 mb-4" aria-labelledby="h-resets">
      <h3 id="h-resets" class="font-extrabold text-lg">🔑 忘記密碼的申請${pending.length ? `（${pending.length} 件待處理）` : ''}</h3>
      <p class="text-slate-700 mb-2">請先<b>當面或打電話確認是本人</b>，再按「同意」。系統會產生一組<b>一天內有效</b>的暫時密碼給你轉告本人；本人登入後要馬上設定新密碼。</p>
      ${pending.length ? `<ul class="space-y-2">${pending.map((r) => `
        <li class="rounded-xl border-2 border-amber-300 bg-white p-3">
          <p class="font-bold">「${esc(r.who)}」<span class="font-normal text-sm text-slate-600">・${esc(relTime(r.createdAt))}</span></p>
          ${r.note ? `<p class="text-slate-700">說明：${esc(r.note)}</p>` : ''}
          ${pick(r)}
          <div class="mt-2 flex flex-wrap gap-2">
            <button type="button" onclick="App.approveReset('${esc(r.id)}')" class="${btn} border-blue-700 bg-blue-700 text-white hover:bg-blue-800">✓ 同意，發暫時密碼</button>
            <button type="button" onclick="App.rejectReset('${esc(r.id)}')" class="${btn} border-slate-400 bg-white hover:bg-slate-100">不同意</button>
          </div>
        </li>`).join('')}</ul>` : ''}
      ${done.length ? `<details class="mt-2"><summary class="cursor-pointer font-semibold text-slate-700 min-h-[44px] flex items-center">最近處理過的（${done.length}）</summary>
        <ul class="text-sm text-slate-700 space-y-1">${done.map((r) => `<li>「${esc(r.who)}」：${r.status === 'APPROVED' ? '✓ 已發暫時密碼' : '✕ 不同意'}・${esc(r.handledByName)}・${esc(fmtTime(r.handledAt))}</li>`).join('')}</ul></details>` : ''}
    </section>`;
}

/** 同意後：顯示暫時密碼（只顯示這一次） */
export function tempPasswordModal({ name, account, tempPassword, expiresAt }) {
  return `
    <div class="p-5 space-y-4">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">🔑 ${esc(name)} 的暫時密碼</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <p class="rounded-xl border-2 border-red-300 bg-red-50 p-3 text-red-900 font-semibold">請<b>當面或打電話</b>告訴本人，不要用群組或公開的地方傳。這個視窗關掉後就看不到這組密碼了。</p>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 items-baseline">
        <dt class="font-bold">帳號</dt><dd class="font-mono text-xl">${esc(account)}</dd>
        <dt class="font-bold">暫時密碼</dt><dd class="font-mono text-3xl font-extrabold tracking-widest select-all" id="temp-password">${esc(tempPassword)}</dd>
        <dt class="font-bold">有效到</dt><dd>${esc(fmtTime(expiresAt))}（一天）</dd>
      </dl>
      <p class="text-slate-700">本人用這組登入後，系統會要求馬上設定新密碼；帳號想改也可以順便改。原本的密碼已經不能用了。</p>
      <button type="button" onclick="UI.closeModal()" class="w-full min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">我記下來了</button>
    </div>`;
}
