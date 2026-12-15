/**
 * 🔑 臨時開權限：人員設定視窗裡的「這個人的權限」
 *   - 層級給的（跟著組織圖的層級走）
 *   - ⏱ 臨時開啟的：還沒到期也沒收回的，可以「收回」（🏢 開給他整個單位的也列出來，收回＝整個單位一起收回）
 *   - ＋ 臨時開啟權限：勾要開的權限（只列自己有、他還沒有的）→ 開多久（最長永久）→ 原因（選填）
 *   - 過去的紀錄：到期、收回的
 *
 * 放在 <div id="ue-grants"> 裡：開啟、收回之後只重畫這一塊，視窗裡改到一半的姓名、單位不會不見
 */
import { esc } from '../../shared/html.js';
import { fmtTime, relTime } from '../../shared/time.js';
import { PERMISSION_DEFS, GRANT_DURATIONS, grantRemaining } from '../../domain/permissions.js';
import { PERM_GROUP_STYLE } from './permissions.js';

const shortOf = (k) => PERMISSION_DEFS.find((p) => p.key === k)?.short || k;
const styleOf = (k) => PERM_GROUP_STYLE[PERMISSION_DEFS.find((p) => p.key === k)?.group] || { icon: '🔑', box: 'border-slate-400 bg-slate-50 text-slate-900' };
const chip = (k) => `<span class="inline-block rounded-lg border-2 px-1.5 text-sm font-semibold ${styleOf(k).box}">${styleOf(k).icon} ${esc(shortOf(k))}</span>`;
const chips = (keys) => keys.map(chip).join(' ');

/** 到什麼時候（文字） */
export const grantUntilText = (g, now = Date.now()) => (g.until ? `到 ${fmtTime(g.until)}（${grantRemaining(g, now)}）` : '永久（直到收回）');

/** 組織圖、權限圖上的一句話：「管理庫存、查看庫存（到 2026/12/10 18:00）」 */
export const grantSummary = (list = []) => list
  .map((g) => `${g.perms.map(shortOf).join('、')}（${g.until ? `到 ${fmtTime(g.until)}` : '永久'}）`).join('；');

/**
 * 「開多久？」：人員設定視窗、🔑 功能權限 👤 依人員（這個人／整個單位）共用
 * @param {string} [def] 預設選哪個（GRANT_DURATIONS 的 id）
 */
export function grantDurationFields(def = '1d', { legend = '開多久？' } = {}) {
  return `
          <fieldset>
            <legend class="font-bold mb-1">${legend}</legend>
            <div class="flex flex-wrap gap-1.5">
              ${GRANT_DURATIONS.map((d) => `
                <label class="cursor-pointer">
                  <input type="radio" name="grant-dur" value="${d.id}" ${d.id === def ? 'checked' : ''} onchange="App.grantDurationPicked()" class="peer sr-only">
                  <span class="inline-flex items-center min-h-[44px] px-3 rounded-xl border-2 border-slate-300 bg-white font-semibold peer-checked:border-blue-700 peer-checked:bg-blue-700 peer-checked:text-white peer-focus-visible:ring-4 peer-focus-visible:ring-blue-300">${esc(d.label)}</span>
                </label>`).join('')}
            </div>
            <div id="grant-custom-box" class="hidden mt-2">
              <label for="grant-custom" class="block text-sm font-bold mb-1">到什麼時候</label>
              <input id="grant-custom" type="datetime-local" class="w-full max-w-xs min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white">
            </div>
          </fieldset>`;
}
/** 「原因」（選填）；onEnter：按 Enter 要做什麼（不給＝送出表單） */
export const grantReasonField = (onEnter = '') => `
          <div>
            <label for="grant-reason" class="block font-bold mb-1">原因<span class="font-normal text-sm text-slate-600">（選填，會通知本人、留在紀錄裡）</span></label>
            <input id="grant-reason" maxlength="100" placeholder="例如：組長請假，代理審核領料" ${onEnter ? `onkeydown="if (event.key === 'Enter') { event.preventDefault(); ${onEnter} }"` : ''} class="w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white">
          </div>`;

/**
 * 「開多久、原因、開啟」：人員設定視窗用
 * 要開哪些權限：同一個畫面裡勾 name="grant-perm" 的方塊（App.grantSubmit 會讀）
 */
export function grantFormFields(user, { button = '🔑 開啟' } = {}) {
  return `${grantDurationFields('1d')}
          ${grantReasonField(`App.grantSubmit('${esc(user.id)}');`)}
          <p id="grant-err" class="hidden text-red-700 font-semibold" role="alert"></p>
          <button type="button" onclick="App.grantSubmit('${esc(user.id)}')" class="w-full min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">${esc(button)}</button>`;
}

/**
 * @param {object} p
 * @param {object} p.user 這個人 { id, name, role, active }
 * @param {string[]} p.byRank 層級給的權限
 * @param {string[]} [p.byPeople] 👤 指定給他的權限（指定人員裡有他，或他的單位、職稱）
 * @param {boolean} [p.permLink] 顯示「改他的功能權限 ↗」（看得到 🔑 功能權限頁）
 * @param {object[]} p.grants 這個人的全部紀錄（PermissionGrant，含 status）
 * @param {string[]} p.myPerms 我自己有的權限（只能開這些）
 * @param {object} p.me 我 { id, role }
 * @param {boolean} p.canGrant 我有「臨時開權限」
 * @param {boolean} [p.open] 「＋ 臨時開啟權限」展開
 * @param {number} [p.now]
 */
export function grantsSection({ user, byRank = [], byPeople = [], grants = [], myPerms = [], me = {}, canGrant = false, open = false, permLink = false, now = Date.now() }) {
  const head = `<div class="flex flex-wrap items-center gap-2"><h3 class="flex-1 font-extrabold text-lg">🔑 這個人的功能權限</h3>
    ${permLink ? `<button type="button" onclick="UI.closeModal(); App.daToPerm('${esc(user.id)}')" class="min-h-[40px] px-3 rounded-lg border-2 border-blue-300 bg-white text-sm font-semibold text-blue-800 hover:bg-blue-50">改他的功能權限 ↗</button>` : ''}</div>`;
  if (user.role === 'admin') {
    return `<div id="ue-grants" class="rounded-xl border-2 border-slate-200 bg-slate-50 p-3 space-y-2">${head}
      <p class="text-slate-700">👑 系統管理員：本來就有全部權限，不用另外開。</p></div>`;
  }
  const active = grants.filter((g) => g.status === 'active');
  const past = grants.filter((g) => g.status !== 'active');
  const has = new Set([...byRank, ...byPeople, ...active.flatMap((g) => g.perms)]);
  const canRevoke = (g) => canGrant && (me.role === 'admin' || g.grantedBy === me.id || g.perms.every((k) => myPerms.includes(k)));
  const isSelf = user.id === me.id;
  const offer = PERMISSION_DEFS.filter((p) => myPerms.includes(p.key) && !has.has(p.key));
  const groups = [...new Set(offer.map((p) => p.group))];

  const form = !canGrant ? '<p class="text-sm text-slate-600">要臨時開權限給別人，需要「臨時開權限」這個權限（在「🔑 功能權限」依層級設定）。</p>'
    : isSelf ? '<p class="text-sm text-slate-600">不能開權限給自己；需要的話請其他有「臨時開權限」的人幫忙。</p>'
    : user.active === false ? '<p class="text-sm text-slate-600">這個帳號已停用，開了也不能用。</p>'
    : `<details id="grant-new" class="rounded-xl border-2 border-blue-300 bg-white" ${open ? 'open' : ''}>
        <summary class="cursor-pointer list-none min-h-[48px] px-3 flex items-center font-bold text-blue-800 hover:bg-blue-50 rounded-xl">＋ 臨時開啟權限<span class="ml-2 text-sm font-normal text-slate-600">（他原本沒有的）</span></summary>
        <div class="p-3 pt-1 space-y-3">
          ${offer.length ? `
          <fieldset>
            <legend class="font-bold mb-1">要開哪些？<span class="font-normal text-sm text-slate-600">（只列你自己有、他還沒有的）</span></legend>
            ${groups.map((g) => `
              <p class="mt-2 text-sm font-bold text-slate-600">${esc(PERM_GROUP_STYLE[g]?.icon || '🔑')} ${esc(g)}</p>
              <div class="grid gap-1.5 sm:grid-cols-2">
                ${offer.filter((p) => p.group === g).map((p) => `
                  <label class="flex items-start gap-2 min-h-[48px] rounded-lg border-2 border-slate-200 px-2 py-1.5 cursor-pointer hover:border-blue-400 has-[:checked]:border-blue-600 has-[:checked]:bg-blue-50">
                    <input type="checkbox" name="grant-perm" value="${esc(p.key)}" class="mt-1 w-5 h-5 accent-blue-700 shrink-0">
                    <span><b>${esc(p.short)}</b><span class="block text-xs text-slate-600">${esc(p.label)}</span></span>
                  </label>`).join('')}
              </div>`).join('')}
          </fieldset>
          ${grantFormFields(user)}`
          : '<p class="text-slate-700">他已經有你能開的全部權限了。</p>'}
        </div>
      </details>`;

  const activeList = active.length ? `
    <ul class="space-y-2">
      ${active.map((g) => `
        <li class="rounded-xl border-2 border-amber-400 bg-amber-50 p-2">
          <div class="flex flex-wrap items-start gap-2">
            <div class="flex-1 min-w-[180px] space-y-1">
              <p>${chips(g.perms)}</p>
              ${g.unitId ? `<p class="font-semibold text-slate-800">🏢 開給整個${esc(g.unitName || '')}（他在這個單位）</p>` : ''}
              <p class="font-semibold text-amber-950">⏱ ${esc(grantUntilText(g, now))}</p>
              ${g.reason ? `<p class="text-sm text-slate-700">原因：${esc(g.reason)}</p>` : ''}
              <p class="text-xs text-slate-600">${esc(g.grantedByName)} 開的・${esc(relTime(g.grantedAt))}</p>
            </div>
            ${canRevoke(g) ? `<button type="button" onclick="App.grantRevoke('${esc(g.id)}', '${esc(user.id)}')" class="min-h-[44px] px-3 rounded-xl border-2 border-red-300 bg-white text-red-700 font-bold hover:bg-red-50">${g.unitId ? '收回（整個單位）' : '收回'}</button>` : ''}
          </div>
        </li>`).join('')}
    </ul>` : '<p class="text-sm text-slate-600">（沒有臨時開啟的權限）</p>';

  const pastList = past.length ? `
    <details class="text-sm">
      <summary class="cursor-pointer min-h-[40px] flex items-center font-semibold text-slate-700">過去的紀錄（${past.length}）</summary>
      <ul class="mt-1 space-y-1">
        ${past.slice(0, 20).map((g) => `
          <li class="rounded-lg border border-slate-200 bg-white p-2 text-slate-600">
            ${g.perms.map((k) => esc(shortOf(k))).join('、')}：${g.status === 'revoked' ? `${esc(g.revokedByName || '')} 在 ${esc(fmtTime(g.revokedAt))} 收回` : `${esc(fmtTime(g.until))} 到期`}
            <span class="block text-xs">${esc(g.grantedByName)} 在 ${esc(fmtTime(g.grantedAt))} 開的${g.reason ? `・原因：${esc(g.reason)}` : ''}</span>
          </li>`).join('')}
      </ul>
    </details>` : '';

  return `
    <div id="ue-grants" class="rounded-xl border-2 border-slate-200 bg-slate-50 p-3 space-y-3">
      ${head}
      <div>
        <p class="font-bold text-slate-700 mb-1">🪜 層級給的</p>
        <p>${byRank.length ? chips(byRank) : '<span class="text-sm text-slate-600">（他的層級沒有另外的權限）</span>'}</p>
      </div>
      ${byPeople.length ? `<div>
        <p class="font-bold text-slate-700 mb-1">👤 指定給他的</p>
        <p>${chips(byPeople)}</p>
      </div>` : ''}
      <div>
        <p class="font-bold text-slate-700 mb-1">⏱ 臨時開啟的</p>
        ${activeList}
      </div>
      ${form}
      ${pastList}
    </div>`;
}
