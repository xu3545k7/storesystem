/**
 * 🧑‍🤝‍🧑 職務代理人：請假、出差時，輪到我審核、處理的單由誰代理
 *
 *   - 「👤 我的帳號」：自己設定（從同單位的同事、單位主管裡選）、看我現在代理誰
 *   - 組織圖點人名（有「設定職務代理人」權限）：幫這個人設定、取消
 *
 * 放在 <div id="dl-box"> 裡：設定、取消之後只重畫這一塊
 */
import { titleLabel } from '../../domain/constants.js';
import { groupBy, unitGroupOf } from '../../domain/item-groups.js';
import { groupPicker } from './group-picker.js';
import { esc } from '../../shared/html.js';
import { fmtTime, toDateInput } from '../../shared/time.js';
import { DELEGATION_STATUS, DELEGATION_MAX_DAYS } from '../../domain/delegations.js';

const INPUT = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';

/** datetime-local 的值（本地時間） */
export const localInput = (ms) => {
  const d = new Date(ms);
  return `${toDateInput(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
/** 預設：現在開始，到明天下班（18:00） */
export function defaultRange(now = Date.now()) {
  const end = new Date(now);
  end.setDate(end.getDate() + 1);
  end.setHours(18, 0, 0, 0);
  return { from: localInput(now), until: localInput(end.getTime()) };
}

const chip = (status) => {
  const s = DELEGATION_STATUS[status] || DELEGATION_STATUS.ended;
  return `<span class="inline-block rounded-lg border-2 px-1.5 text-sm font-bold ${s.cls}">${esc(s.label)}</span>`;
};
const range = (d) => `${esc(fmtTime(d.from))} ～ ${esc(fmtTime(d.until))}`;

/** 一筆（代理中／預定） */
function row(d, { who, cancelLabel = '取消' }) {
  return `
    <li class="rounded-xl border-2 ${d.status === 'active' ? 'border-violet-400 bg-violet-50' : 'border-blue-300 bg-blue-50'} p-2">
      <div class="flex flex-wrap items-start gap-2">
        <div class="flex-1 min-w-[180px] space-y-0.5">
          <p>${chip(d.status)} <b class="text-lg">${esc(who(d))}</b></p>
          <p class="font-semibold text-slate-800">⏱ ${range(d)}</p>
          ${d.reason ? `<p class="text-sm text-slate-700">原因：${esc(d.reason)}</p>` : ''}
          ${d.createdBy !== d.userId ? `<p class="text-xs text-slate-600">${esc(d.createdByName)} 設定的</p>` : ''}
        </div>
        <button type="button" onclick="App.delegationCancel('${esc(d.id)}')" class="min-h-[44px] px-3 rounded-xl border-2 border-red-300 bg-white text-red-700 font-bold hover:bg-red-50">${esc(cancelLabel)}</button>
      </div>
    </li>`;
}

/** 過去的紀錄 */
function pastList(list, who) {
  if (!list.length) return '';
  return `
    <details class="text-sm">
      <summary class="cursor-pointer min-h-[40px] flex items-center font-semibold text-slate-700">過去的紀錄（${list.length}）</summary>
      <ul class="mt-1 space-y-1">
        ${list.slice(0, 20).map((d) => `
          <li class="rounded-lg border border-slate-200 bg-white p-2 text-slate-600">
            ${esc(who(d))}：${range(d)}${d.status === 'cancelled' ? `（${esc(d.cancelledByName || '')} 取消）` : ''}${d.reason ? `<span class="block text-xs">原因：${esc(d.reason)}</span>` : ''}
          </li>`).join('')}
      </ul>
    </details>`;
}

/** 📂 代理人：人少直接列；多的時候依單位收起來 */
function deputyPicker(candidates) {
  const item = (p) => ({ value: p.id, label: `${p.name}${titleLabel(p) ? ` ${titleLabel(p)}` : ''}`, sub: p.unitName || '' });
  const few = candidates.length < 8;
  const groups = few ? [] : groupBy(candidates, unitGroupOf(), { sort: false }).map((g) => ({ icon: '👥', label: g.name, items: g.list.map(item) }));
  return groupPicker({ id: 'dl-deputy', full: true, top: few ? candidates.map(item) : [], groups, input: { id: 'dl-deputy', value: '' } });
}

/**
 * 設定表單
 * @param {string} userId 被代理人（'' = 自己）
 * @param {{ id, name, title, unitName }[]} candidates
 */
function form(userId, candidates, { open = false, now = Date.now(), who = '你' } = {}) {
  const { from, until } = defaultRange(now);
  const uid = esc(userId);
  if (!candidates.length) {
    return `<p class="rounded-xl border-2 border-dashed border-slate-300 bg-white p-3 text-slate-700">${userId ? '沒有可以選的人。' : '你的單位沒有其他同事可以選；請有「設定職務代理人」權限的人（或系統管理員）幫你設定。'}</p>`;
  }
  return `
    <details id="dl-new" class="rounded-xl border-2 border-violet-300 bg-white" ${open ? 'open' : ''}>
      <summary class="cursor-pointer list-none min-h-[48px] px-3 flex items-center font-bold text-violet-900 hover:bg-violet-50 rounded-xl">＋ 設定職務代理人<span class="ml-2 text-sm font-normal text-slate-600">（${esc(who)}請假、出差時）</span></summary>
      <div class="p-3 pt-1 space-y-3">
        <div>
          <p class="block font-bold mb-1">由誰代理</p>
          ${deputyPicker(candidates)}
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label for="dl-from" class="block font-bold mb-1">從</label>
            <input id="dl-from" type="datetime-local" value="${from}" class="${INPUT}">
          </div>
          <div>
            <label for="dl-until" class="block font-bold mb-1">到</label>
            <input id="dl-until" type="datetime-local" value="${until}" min="${from}" class="${INPUT}">
          </div>
        </div>
        <div>
          <label for="dl-reason" class="block font-bold mb-1">原因<span class="font-normal text-sm text-slate-600">（選填，代理人會看到）</span></label>
          <input id="dl-reason" maxlength="100" placeholder="例：12/10～12/12 特休" onkeydown="if (event.key === 'Enter') { event.preventDefault(); App.delegationSubmit('${uid}'); }" class="${INPUT}">
        </div>
        <p class="text-sm text-slate-600">這段期間輪到${esc(who)}審核、處理的單，代理人也能處理（紀錄標「代 某某」），通知也會同時發給他。${esc(who === '你' ? '你自己' : '他自己')}提出的申請不會給代理人。一次最長 ${DELEGATION_MAX_DAYS} 天。</p>
        <p id="dl-err" class="hidden text-red-700 font-semibold" role="alert"></p>
        <button type="button" onclick="App.delegationSubmit('${uid}')" class="w-full min-h-[52px] rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-lg font-bold">🧑‍🤝‍🧑 設定</button>
      </div>
    </details>`;
}

/**
 * 「👤 我的帳號」裡的職務代理
 * @param {{ mine: object[], covering: object[], candidates: object[] }} data delegations.mine()
 */
export function myDelegationsSection({ mine = [], covering = [], candidates = [] } = {}, { open = false, now = Date.now() } = {}) {
  const current = mine.filter((d) => ['active', 'upcoming'].includes(d.status));
  const past = mine.filter((d) => !['active', 'upcoming'].includes(d.status));
  return `
    <div id="dl-box" class="space-y-3">
      <div>
        <p class="font-bold text-slate-700 mb-1">我不在時由誰代理</p>
        ${current.length ? `<ul class="space-y-2">${current.map((d) => row(d, { who: (x) => `由 ${x.delegateName} 代理` })).join('')}</ul>`
          : '<p class="text-sm text-slate-600">（沒有設定）</p>'}
      </div>
      ${form('', candidates, { open, now })}
      ${covering.length ? `
      <div>
        <p class="font-bold text-slate-700 mb-1">我現在代理的人</p>
        <ul class="space-y-2">${covering.map((d) => row(d, { who: (x) => `代理 ${x.principalName}`, cancelLabel: '不代理了' })).join('')}</ul>
        <p class="mt-1 text-sm text-slate-600">輪到他的單會出現在首頁「📥 我承辦的」，標「🧑‍🤝‍🧑 職務代理」。</p>
      </div>` : ''}
      ${pastList(past, (d) => `由 ${d.delegateName} 代理`)}
    </div>`;
}

/**
 * 組織圖點人名：這個人的職務代理（有「設定職務代理人」才能設定、取消）
 * @param {object} p
 * @param {{ id, name, active }} p.user
 * @param {object[]} p.list 跟他有關的（他是被代理人或代理人）
 * @param {object[]} p.candidates 可以選的人（全部啟用中的人，不含他）
 * @param {boolean} p.canManage
 */
export function userDelegationsSection({ user, list = [], candidates = [], canManage = false, open = false, now = Date.now() }) {
  const away = list.filter((d) => d.userId === user.id && ['active', 'upcoming'].includes(d.status));
  const covering = list.filter((d) => d.delegateId === user.id && ['active', 'upcoming'].includes(d.status));
  const past = list.filter((d) => d.userId === user.id && !['active', 'upcoming'].includes(d.status));
  const plain = (d, who) => `
    <li class="rounded-xl border-2 ${d.status === 'active' ? 'border-violet-400 bg-violet-50' : 'border-blue-300 bg-blue-50'} p-2">
      <p>${chip(d.status)} <b>${esc(who)}</b></p><p class="text-sm font-semibold text-slate-800">⏱ ${range(d)}</p>${d.reason ? `<p class="text-sm text-slate-700">原因：${esc(d.reason)}</p>` : ''}
    </li>`;
  return `
    <div id="dl-box" class="rounded-xl border-2 border-slate-200 bg-slate-50 p-3 space-y-3">
      <h3 class="font-extrabold text-lg">🧑‍🤝‍🧑 職務代理</h3>
      <div>
        <p class="font-bold text-slate-700 mb-1">他不在時由誰代理</p>
        ${away.length ? `<ul class="space-y-2">${away.map((d) => (canManage ? row(d, { who: (x) => `由 ${x.delegateName} 代理` }) : plain(d, `由 ${d.delegateName} 代理`))).join('')}</ul>`
          : '<p class="text-sm text-slate-600">（沒有設定）</p>'}
      </div>
      ${covering.length ? `
      <div>
        <p class="font-bold text-slate-700 mb-1">他現在代理的人</p>
        <ul class="space-y-2">${covering.map((d) => (canManage ? row(d, { who: (x) => `代理 ${x.principalName}` }) : plain(d, `代理 ${d.principalName}`))).join('')}</ul>
      </div>` : ''}
      ${!canManage ? '<p class="text-sm text-slate-600">要幫別人設定職務代理人，需要「設定職務代理人」這個權限（在「🔑 功能權限」依層級設定）；每個人也可以在「👤 我的帳號」自己設定。</p>'
        : user.active === false ? '<p class="text-sm text-slate-600">這個帳號已停用。</p>'
        : form(user.id, candidates, { open, now, who: user.name })}
      ${pastList(past, (d) => `由 ${d.delegateName} 代理`)}
    </div>`;
}
