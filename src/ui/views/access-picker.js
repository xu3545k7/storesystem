/**
 * 「誰」的勾選器：所有人 / 各單位（整個單位、單位的職稱、單位的人）/ 依單位與層級（用在倉庫的查看、管理，業務的查看全部單據）
 * 職稱是單位底下的（「保健組主任」），所以跟人一起放在那個單位裡，不另外集中成一區
 * 勾上面的（整個單位、職稱）→ 下面相關的一起打勾並標「符合職稱」；改了下面任何一個就拆開（ui/access-tree.js）
 * 勾選結果是 slot 陣列（domain/assignees.js），App 用 readAccessPicker 讀回
 */
import { esc } from '../../shared/html.js';
import { displayName } from '../../domain/constants.js';
import { EVERYONE, slotLabel, namesOf, isOrgSlot } from '../../domain/assignees.js';
import { orgNames } from '../../domain/org.js';
import { orgPickRow } from './org-picker.js';

const box = 'w-6 h-6 accent-blue-700 shrink-0';
const row = 'flex items-center gap-3 min-h-[44px] px-2 rounded-lg hover:bg-slate-50 cursor-pointer';

/**
 * @param {string} name 這組勾選框的名稱（同一個視窗有兩組時區分用）
 * @param {string[]} slots 目前的設定
 * @param {{ users: object[], legend: string, hint?: string, allowEveryone?: boolean, org?: object|null }} opts
 *   org：有的話可以「依單位與層級」指定（例如「秘書室 組長以上」）
 */
export function accessPicker(name, slots = [], { users, legend, hint = '', allowEveryone = false, org = null }) {
  const chosen = new Set(slots);
  const active = users.filter((u) => u.active);
  const legacyTitles = slots.filter((s) => String(s).startsWith('title:'));
  const check = (slot, label, extra = '') => `
    <label class="${row}">
      <input type="checkbox" class="${box}" data-picker="${esc(name)}" value="${esc(slot)}" ${chosen.has(slot) ? 'checked' : ''}>
      <span>${label}${extra}</span>
    </label>`;
  const count = (n) => `<span class="text-sm text-slate-600">（${n} 人）</span>`;
  /**
   * 單位裡的勾選框：整個單位（u）→ 職稱（t）→ 人（p）。上面勾了，下面就顯示打勾＋標注（存的時候只存上面那個）
   * @param {{ node: 'u'|'t'|'p', slot: string, label: string, extra?: string, title?: string, by?: {kind, name}|null, unitLabel?: string }} o
   */
  const treeCheck = ({ node, slot, label, extra = '', title = '', by = null, unitLabel = '' }) => `
    <label class="${row}">
      <input type="checkbox" class="${box}" data-picker="${esc(name)}" value="${esc(slot)}" data-ap-node="${node}" data-ap-title="${esc(title)}" ${node === 'u' ? `data-ap-label="${esc(unitLabel)}"` : ''}
        data-ap-on="${chosen.has(slot) && !by ? '1' : ''}" ${chosen.has(slot) || by ? 'checked' : ''} onchange="App.apChange(this)">
      <span>${label}${extra}<span data-ap-via class="${by ? '' : 'hidden'} ml-1 inline-block rounded-md bg-blue-50 px-1.5 text-sm font-semibold text-blue-800">${by ? esc(by.kind === 't' ? `✓ 符合職稱「${by.name}」` : `✓ 包含在「${by.name}」`) : ''}</span></span>
    </label>`;
  // 依單位分組：每個單位底下放「整個單位」、這個單位的職稱、這個單位的人（照組織圖的單位順序；沒有單位的放最後）
  const units = (org?.units || []).filter((u) => u.active !== false);
  const known = new Set(units.map((u) => u.id));
  const others = [...new Set(active.map((u) => u.unitId || '').filter((id) => !known.has(id)))].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1));
  const groups = [
    ...units.map((u) => ({ id: u.id, label: u.name, titles: u.titles || [], people: active.filter((x) => x.unitId === u.id) })),
    ...others.map((id) => ({ id, label: id ? org?.unitName(id) || '（已刪除的單位）' : '沒有單位', titles: [], people: active.filter((x) => (x.unitId || '') === id) })),
  ].filter((g) => g.titles.length || g.people.length);
  const group = (g) => {
    const hasWhole = !!(g.id && known.has(g.id) && g.people.length);
    const unitLabel = `整個${g.label}`;
    const unitOn = hasWhole && chosen.has(`unit:${g.id}`);
    const titleNames = new Set(g.titles.map((t) => t.title));
    const titleOn = (t) => chosen.has(`pos:${g.id}:${t}`);
    const byUnit = unitOn ? { kind: 'u', name: unitLabel } : null;
    const whole = hasWhole ? treeCheck({ node: 'u', slot: `unit:${g.id}`, label: esc(unitLabel), extra: count(g.people.length), unitLabel }) : '';
    const titles = g.titles.map((t) => treeCheck({
      node: 't', slot: `pos:${g.id}:${t.title}`, label: `職稱：${esc(t.title)}`, extra: count(g.people.filter((x) => x.title === t.title).length), title: t.title, by: byUnit,
    })).join('');
    // 人：被整個單位帶著（最上面的優先），不然看他的職稱有沒有勾
    const personBy = (u) => byUnit || (titleNames.has(u.title) && titleOn(u.title) ? { kind: 't', name: u.title } : null);
    const inner = `
        ${whole || titles ? `<div class="grid sm:grid-cols-2">${whole}${titles}</div>
          ${titles ? '<p class="px-2 text-xs text-slate-500">勾職稱＝這個職稱的人都算，之後換成這個職稱的人也適用；改了下面任何一個人，就變成一個一個指定</p>' : ''}` : ''}
        ${g.people.length ? `<div class="grid sm:grid-cols-2 ${whole || titles ? 'mt-1 border-t border-slate-200 pt-1' : ''}">${g.people.map((u) => treeCheck({
          node: 'p', slot: `user:${u.id}`, label: esc(displayName(u)), title: titleNames.has(u.title) ? u.title : '', by: personBy(u),
        })).join('')}</div>` : ''}`;
    // 📂 每個單位先收起來，點開才列；裡面有勾的就打開。標題旁顯示「已勾 N」（access-tree.js 勾了會更新）
    const picked = (unitOn ? 1 : 0) + g.titles.filter((t) => titleOn(t.title) || byUnit).length
      + g.people.filter((u) => chosen.has(`user:${u.id}`) || personBy(u)).length;
    const size = g.people.length ? `${g.people.length} 人` : '目前沒有人';
    return `
      <details data-ap-group class="group mt-2 rounded-xl border border-slate-200 p-2" ${picked ? 'open' : ''}>
        <summary class="cursor-pointer list-none [&::-webkit-details-marker]:hidden min-h-[44px] flex items-center gap-2 font-bold text-slate-700">
          <span class="text-slate-500 group-open:rotate-90 transition-transform" aria-hidden="true">▸</span>
          <span class="flex-1 min-w-0">👥 ${esc(g.label)}<span class="ml-1 text-sm font-normal text-slate-600">（${size}${g.titles.length ? `・${g.titles.length} 個職稱` : ''}）</span></span>
          <span data-ap-count class="${picked ? '' : 'hidden'} shrink-0 rounded-full bg-blue-50 border border-blue-300 px-2 text-sm font-semibold text-blue-800">已勾 ${picked}</span>
        </summary>
        ${inner}
      </details>`;
  };
  // 已經不在名單上的設定（例如帳號已刪除）也列出來，才能取消
  const orphan = slots.filter((s) => s.startsWith('user:') && !active.some((u) => `user:${u.id}` === s));
  // 「依單位與層級」：整個單位（不限層級）已經放在各單位底下，這裡只列其他的（例如「一堂 組長以上」）
  const inUnit = (s) => /^unit:[^:]+$/.test(s) && known.has(s.slice(5)) && groups.some((g) => g.id === s.slice(5) && g.people.length);
  return `
    <fieldset class="rounded-xl border-2 border-slate-300 p-3">
      <legend class="px-1 font-extrabold">${esc(legend)}</legend>
      ${hint ? `<p class="text-sm text-slate-600 mb-1">${esc(hint)}</p>` : ''}
      ${allowEveryone ? check(EVERYONE, '<b>所有人</b>') : ''}
      ${groups.map(group).join('')}
      ${legacyTitles.length ? `<p class="mt-2 text-sm font-bold text-slate-600">職稱（所有單位，舊設定）</p>
        <div class="grid sm:grid-cols-2">${legacyTitles.map((s) => check(s, esc(slotLabel(s, {})))).join('')}</div>` : ''}
      ${orphan.length ? `<p class="mt-2 text-sm font-bold text-red-700">已刪除的帳號</p>${orphan.map((s) => check(s, esc(slotLabel(s, namesOf(users))))).join('')}` : ''}
      ${org ? `<details class="group mt-2 rounded-xl border border-slate-200 p-2" ${slots.some((s) => isOrgSlot(s) && !inUnit(s)) ? 'open' : ''}>
        <summary class="cursor-pointer list-none [&::-webkit-details-marker]:hidden min-h-[44px] flex items-center gap-2 font-bold text-slate-700">
          <span class="text-slate-500 group-open:rotate-90 transition-transform" aria-hidden="true">▸</span>
          <span class="flex-1 min-w-0">🪜 依單位與層級<span class="ml-1 text-sm font-normal text-slate-600">（例如「一堂 主管以上」，之後符合的人也適用）</span></span>
        </summary>
        <div id="${esc(name)}-org-list" class="grid sm:grid-cols-2">${slots.filter((s) => isOrgSlot(s) && !inUnit(s)).map((s) => check(s, esc(slotLabel(s, orgNames(org))))).join('')}</div>
        ${orgPickRow(`${name}-op`, org, { onAdd: `App.pickerAddOrg('${esc(name)}')`, bare: true })}
      </details>` : ''}
    </fieldset>`;
}

/** 「誰可以申請」的說明：🔐 資料權限、⚙️ 流程設定共用（同一個設定） */
export const START_BY_HINT = '預設是所有人。只開放給某些單位、職稱或人：取消「所有人」，再勾要開放的。系統管理員一律可以申請。（「🔐 資料權限」和「⚙️ 流程設定」改的是同一個設定）';

/** 設定值 → 小標籤（列表顯示用） */
export function slotChips(slots = [], names = {}, empty = '（沒有）') {
  if (!slots.length) return `<span class="text-slate-500">${esc(empty)}</span>`;
  return slots.map((s) => `<span class="inline-flex rounded-full bg-slate-100 border border-slate-300 px-2 py-0.5 text-sm">${esc(slotLabel(s, names))}</span>`).join(' ');
}
