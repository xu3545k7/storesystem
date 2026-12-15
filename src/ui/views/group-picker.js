/**
 * 📂 分組選擇器：選項依分類收起來，點分類才展開（取代一次列出全部的 <select>、一整排 ＋ 按鈕）
 *
 *   ［＋ 加入審核人 ▾］          ← 平常只有一個按鈕
 *   點開：🔍 打字找（選項多才有）
 *         常用的幾個直接列（top）
 *         ▸ 👥 一堂　　　　5     ← 分類先收起來，點了才展開
 *         ▸ 👥 保健組　　　3
 *   打字找：符合的分類自動展開，沒有符合的藏起來（分類名稱也找得到，例如打「一堂」）
 *
 * 兩種用法：
 *   1. 選了就做事（加審核人、加欄位）：pick: (value) => `App.wfAddSlot('path', ${JSON.stringify(value)})`
 *      （回傳一般的 JS，這裡會做 HTML 跳脫）。開著的狀態會記住，畫面重畫後還開著，可以接著加
 *   2. 表單的值（代誰申請、品項…）：input: { id, value, onchange? }
 *      → 產生 <input type="hidden" id>，選了把值寫進去、按鈕換成選的名稱、觸發 change（原本讀 #id.value 的程式照用）
 *
 * 開關狀態記在 UI._gp（見 components.js 的 gpToggle／gpFilter／gpSet）
 */
import { esc } from '../../shared/html.js';
import { UI } from '../components.js';
import { categoryOf } from '../../core/announcements.js';

const ITEM = 'w-full text-left min-h-[44px] px-3 py-1.5 rounded-lg border border-transparent hover:border-blue-300 hover:bg-blue-50 font-semibold disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:border-transparent';

/**
 * @param {object} p
 * @param {string} p.id 這個畫面裡唯一
 * @param {string} [p.label] 按鈕文字（還沒選的時候）
 * @param {{ label: string, icon?: string, hint?: string, items?: Item[], html?: string }[]} [p.groups] 分類（先收起來）
 *   html：分類裡放自己的內容（例如「🪜 依單位與層級」兩個小下拉＋加入、可以拖曳的方塊），打字找時比對分類名稱；count：標題旁的數字
 * @param {Item[]} [p.top] 常用的：直接列在最上面（少放幾個）
 * @param {Item[]} [p.bottom] 放在最下面的（例如「＋ 新品項（自己輸入）」）
 * @param {(value: any) => string} [p.pick] 用法 1：選了要執行的 JS
 * @param {{ id: string, value?: any, onchange?: string, attrs?: string }} [p.input] 用法 2：表單的值（attrs：hidden input 要多的屬性，例如 data-k="item"）
 * @param {boolean} [p.inline] 不要外面的按鈕，分類直接放出來（還是收起來的）
 * @param {number} [p.searchMin] 選項超過幾個才有搜尋框
 * @param {string} [p.empty] 沒有選項時的說明
 * @param {boolean} [p.full] 按鈕撐滿一行（表單裡）
 * @param {boolean} [p.close] 用法 1：選了就收起來（例如加欄位：加完要先取名字）；預設開著，可以接著加
 * @param {boolean} [p.small] 小一點的按鈕（放在一行裡，例如欄位的種類）
 * @param {string} [p.searchPh] 搜尋框的提示（預設找人用的）
 * @typedef {{ value: any, label: string, sub?: string, icon?: string, disabled?: boolean, note?: string }} Item
 */
export function groupPicker({ id, label = '請選擇…', groups = [], top = [], bottom = [], pick = null, input = null, inline = false, searchMin = 10, empty = '沒有可以選的', full = false, close = false, small = false, searchPh = '🔍 打字找（名字、職稱、單位…）' }) {
  const gid = `gp-${id}`;
  const list = groups.filter((g) => g.items?.length || g.html);
  const total = top.length + bottom.length + list.reduce((n, g) => n + (g.items?.length || 0), 0);
  const all = [...top, ...list.flatMap((g) => g.items || []), ...bottom];
  const current = input ? all.find((x) => sameValue(x.value, input.value)) : null;
  const btn = (x, groupLabel = '') => {
    const q = `${x.label} ${x.sub || ''} ${groupLabel}`.toLowerCase();
    const chosen = input && sameValue(x.value, input.value);
    const action = input ? `UI.gpSet('${esc(input.id)}', this)`
      : close ? `UI.gpClose('${gid}');${esc(pick ? pick(x.value) : '')}` : `${esc(pick ? pick(x.value) : '')};UI.gpAfterPick('${gid}')`;
    return `<button type="button" data-gp-item data-q="${esc(q)}" data-v="${esc(JSON.stringify(x.value))}" data-label="${esc(x.label)}" ${x.disabled ? 'disabled' : ''}
      onclick="${action}" class="${ITEM} ${chosen ? 'border-blue-600 bg-blue-50' : ''}" ${chosen ? 'aria-current="true"' : ''}>
      ${x.icon ? `<span aria-hidden="true">${x.icon}</span> ` : ''}${esc(x.label)}${x.disabled ? `<span class="ml-1 text-sm font-normal text-slate-600">${esc(x.note || '（已加）')}</span>` : ''}
      ${x.sub ? `<span class="block text-sm font-normal text-slate-600">${esc(x.sub)}</span>` : ''}
    </button>`;
  };
  const groupHtml = (g, gi) => {
    const key = `${gid}:${gi}`;
    return `
      <details data-gp-group data-gp-key="${esc(key)}" data-q="${esc(`${g.label} ${g.hint || ''}`.toLowerCase())}" ${g.html ? 'data-gp-html' : ''} ${UI._gp?.has(key) ? 'open' : ''} ontoggle="UI.gpToggle('${esc(key)}', this.open, this)" class="group/gp rounded-lg">
        <summary class="cursor-pointer list-none [&::-webkit-details-marker]:hidden min-h-[44px] px-2 rounded-lg flex items-center gap-2 font-bold hover:bg-slate-100">
          <span class="text-slate-500 group-open/gp:rotate-90 transition-transform" aria-hidden="true">▸</span>
          <span class="flex-1 min-w-0">${g.icon ? `${g.icon} ` : ''}${esc(g.label)}${g.hint ? `<span class="block text-sm font-normal text-slate-600">${esc(g.hint)}</span>` : ''}</span>
          ${g.html && !g.count ? '' : `<span class="shrink-0 rounded-full bg-slate-100 px-2 text-sm font-semibold text-slate-700">${g.html ? g.count : g.items.length}</span>`}
        </summary>
        ${g.html ? `<div class="pl-5 pb-1">${g.html}</div>` : `<div class="pl-5 pb-1 grid gap-0.5 ${g.items.length > 6 ? 'sm:grid-cols-2' : ''}">${g.items.map((x) => btn(x, g.label)).join('')}</div>`}
      </details>`;
  };
  const panel = `
    <div data-gp-panel class="${inline ? '' : 'mt-1 rounded-xl border-2 border-slate-300 bg-white p-2 shadow-md'} text-slate-900 text-base font-normal text-left space-y-1 max-h-[60vh] overflow-y-auto">
      ${total > searchMin ? `
        <label class="sr-only" for="${gid}-q">打字找</label>
        <input id="${gid}-q" type="search" autocomplete="off" placeholder="${esc(searchPh)}" oninput="UI.gpFilter(this)"
          class="w-full min-h-[44px] rounded-lg border-2 border-slate-300 px-3 focus:border-blue-700">` : ''}
      ${top.length ? `<div class="grid gap-0.5 ${top.length > 3 ? 'sm:grid-cols-2' : ''}">${top.map((x) => btn(x)).join('')}</div>` : ''}
      ${list.map(groupHtml).join('')}
      ${bottom.length ? `<div class="grid gap-0.5 border-t border-slate-200 pt-1">${bottom.map((x) => btn(x)).join('')}</div>` : ''}
      <p data-gp-none class="${total || list.length ? 'hidden' : ''} px-2 py-2 text-slate-600">${total || list.length ? '找不到符合的' : esc(empty)}</p>
    </div>`;
  const hidden = input ? `<input type="hidden" id="${esc(input.id)}" value="${esc(input.value ?? '')}" ${input.attrs || ''} ${input.onchange ? `onchange="${esc(input.onchange)}"` : ''}>` : '';
  if (inline) return `${hidden}<div id="${gid}" data-gp>${panel}</div>`;
  const shown = input ? (current ? current.label : label) : label;
  return `${hidden}
    <details id="${gid}" data-gp ${UI._gp?.has(gid) ? 'open' : ''} ontoggle="UI.gpToggle('${gid}', this.open)" class="group/gpo ${full ? 'w-full' : 'max-w-full open:w-full'}">
      <summary class="cursor-pointer list-none [&::-webkit-details-marker]:hidden ${full ? 'w-full flex' : 'inline-flex max-w-full'} items-center gap-2 ${small ? 'min-h-[44px] px-3' : 'min-h-[48px] px-4'} rounded-xl border-2 ${input ? 'border-slate-400 bg-white' : 'border-blue-600 bg-white text-blue-800'} font-semibold hover:bg-blue-50">
        <span data-gp-label class="flex-1 min-w-0 truncate ${input && !current ? 'text-slate-500' : ''}">${esc(shown)}</span>
        <span class="shrink-0 text-sm" aria-hidden="true"><span class="group-open/gpo:hidden">▾</span><span class="hidden group-open/gpo:inline">▴</span></span>
      </summary>
      ${panel}
    </details>`;
}

const sameValue = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');

/** 人員依單位分組成選項（審核人、加簽、代誰申請…共用）：people = [{ id, name, title?, unitName? }] */
export function peopleGroups(people, { exclude = [], value = (p) => p.id, sub = null } = {}) {
  const map = new Map();
  people.forEach((p) => {
    const k = p.unitName || '沒有單位';
    if (!map.has(k)) map.set(k, []);
    map.get(k).push({ value: value(p), label: `${p.name}${p.title ? ` ${p.title}` : ''}`, sub: sub ? sub(p) : '', disabled: exclude.includes(value(p)) });
  });
  return [...map].map(([label, items]) => ({ icon: '👥', label, items }));
}

/**
 * 欄位種類的分類（流程的欄位、精靈、登記表共用）：沒有的種類自動略過
 * 不在分類裡的（例如之後新加的種類）放「其他」，不會漏掉
 */
export const FIELD_TYPE_ICON = { text: '🔤', textarea: '📝', phone: '📞', date: '📅', time: '🕒', stepper: '🔢', number: '🔢', calc: '🧮', select: '🔽', check: '☑️', itemlist: '🧺', person: '👤', unit: '🏢', file: '📎' };
const FIELD_TYPE_CATS = [
  { icon: '🔤', label: '文字', keys: ['text', 'textarea', 'phone'] },
  { icon: '📅', label: '日期與時間', keys: ['date', 'time'] },
  { icon: '🔢', label: '數字與計算', keys: ['stepper', 'number', 'calc'] },
  { icon: '🔽', label: '選擇', keys: ['select', 'check', 'itemlist'] },
  { icon: '👥', label: '人與單位', keys: ['person', 'unit'] },
  { icon: '📎', label: '附件', keys: ['file'] },
];

/**
 * @param {[string, string, string?][]} types [種類, 名稱, 圖示?]，照這個順序（沒給圖示用 FIELD_TYPE_ICON）
 * @param {(key: string) => boolean} [disabled]
 */
export function fieldTypeGroups(types, disabled = () => false) {
  const item = ([k, name, icon = FIELD_TYPE_ICON[k]]) => ({ value: k, label: `${icon ? `${icon} ` : ''}${name}`, disabled: disabled(k) });
  const used = new Set();
  const groups = FIELD_TYPE_CATS.map((c) => {
    const items = types.filter(([k]) => c.keys.includes(k));
    items.forEach(([k]) => used.add(k));
    return { icon: c.icon, label: c.label, items: items.map(item) };
  });
  const rest = types.filter(([k]) => !used.has(k));
  if (rest.length) groups.push({ icon: '➕', label: '其他', items: rest.map(item) });
  return groups.filter((g) => g.items.length);
}

/**
 * 流程（申請業務）依分類分組：少的時候（不到 8 個或只有一類）直接列在 top
 * @returns {{ top: Item[], groups: object[] }}
 */
export function workflowChoices(workflows, { top = [] } = {}) {
  const item = (w) => ({ value: w.id, label: `${w.icon || '📋'} ${w.name}`, sub: w.active === false ? '已停用' : '' });
  const cats = [...new Set(workflows.map((w) => categoryOf(w)))];
  if (workflows.length < 8 || cats.length < 2) return { top: [...top, ...workflows.map(item)], groups: [] };
  return { top, groups: cats.map((c) => ({ icon: '🗂', label: c, items: workflows.filter((w) => categoryOf(w) === c).map(item) })) };
}
