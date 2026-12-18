/** 畫面 3：動態填單（依流程配方 fields 產生表單）；也用於資料庫管理的「資料修正」 */
import { fileInputHtml, readFiles } from './attachments-ui.js';
import { calcText, evalFormula, refKey } from '../../domain/calc.js';
import { esc } from '../../shared/html.js';
import { jumpLink } from './links.js';
import { limitText } from '../../domain/units.js';
import { UNIT_SUPERVISOR, slotLabel } from '../../domain/assignees.js';
import { allTasks, namesOnRecord } from '../../domain/workflows.js';
import { deadlineTargets, describeTimeout, describeTimeouts, timeoutLevels, TIMEOUT_UNITS, TIMEOUT_MAX } from '../../domain/conditions.js';
import { flowPreview } from './workflow-editor.js';
import { t } from '../terms.js';
import { requestLimits } from '../../core/quota.js';
import { warehouseIdsOf } from '../../domain/warehouses.js';
import { normalizeLines, ITEMLIST_DEFAULT_MAX, ITEMLIST_MAX_LINES, coerceLines } from '../../domain/item-lines.js';
import { fold } from '../../shared/search.js';
import { typeIcon } from './item-types.js';
import { shouldGroup, groupItems, itemCategory } from '../../domain/item-groups.js';

const INPUT = 'w-full rounded-xl border-2 border-slate-400 px-3 text-lg focus:border-blue-700 bg-white';

/**
 * 一個欄位的輸入框
 * @param {object} f      欄位定義
 * @param {*} [value]     預先填入的值（修正資料時使用）
 * @param {string} [prefix] 元素 id 前綴，同一畫面有兩份表單時區分用
 */
/** 品項多到要捲很久：可以打字找 */
const PICK_SEARCH_FROM = 12;

/**
 * 品項的檢視方式（像檔案總管）：▦ 圖示（看圖點選）／☰ 詳細資料（一行一個：小圖、品名、單位）
 *   同一份卡片，只換外面盒子的 data-view，所以切換時選好的、搜尋、打開的倉庫都不變
 *   L('…')：詳細資料時才套用的樣式
 */
/** 👤 姓名欄位不是填自己的（職務代理人、交接、陪同…）：不先帶入申請人的名字 */
export const otherPerson = (f) => /代理|職代|交接|接手|陪同|同行|聯絡|對象|受訪|指定|轉給/.test(String(f?.label || ''));

export const PICK_VIEWS = { icons: '▦ 圖示', list: '☰ 詳細資料' };
const L = (cls) => cls.split(/\s+/).filter(Boolean).map((c) => `group-data-[view=list]/picks:${c}`).join(' ');
const pickView = (v) => (v === 'list' ? 'list' : 'icons');
const viewToggle = (id, view) => `<div role="group" aria-label="檢視方式" class="inline-flex shrink-0 rounded-xl border-2 border-slate-300 bg-white p-0.5">
    ${Object.entries(PICK_VIEWS).map(([v, label]) => `<button type="button" data-pick-viewbtn="${v}" data-for="${id}" aria-pressed="${view === v}" onclick="App.pickView('${id}', '${v}')"
      class="min-h-[40px] px-3 rounded-lg font-semibold text-slate-700 hover:bg-slate-100 aria-pressed:bg-slate-800 aria-pressed:text-white aria-pressed:hover:bg-slate-800">${label}</button>`).join('')}
  </div>`;
/** 搜尋框（品項多時）＋檢視方式，放同一排 */
/** 好幾個倉庫時：🏬 依倉庫／📂 依類型 分組 */
export const PICK_GROUPS = { wh: '🏬 依倉庫', type: '📂 依類型' };
const groupToggle = (id, group) => `<div role="group" aria-label="分組方式" class="inline-flex shrink-0 rounded-xl border-2 border-slate-300 bg-white p-0.5">
    ${Object.entries(PICK_GROUPS).map(([g, label]) => `<button type="button" data-pick-groupbtn="${g}" data-for="${id}" aria-pressed="${group === g}" onclick="App.pickGroup('${id}', '${g}')"
      class="min-h-[40px] px-3 rounded-lg font-semibold text-slate-700 hover:bg-slate-100 aria-pressed:bg-slate-800 aria-pressed:text-white aria-pressed:hover:bg-slate-800">${label}</button>`).join('')}
  </div>`;
/** 卡片帶的資料：搜尋用的字、倉庫、類型（切換分組時 App 照這些重新分） */
const cardAttrs = (c) => `data-pick="${esc(fold(`${c.name} ${itemCategory(c)} ${c.warehouseName || ''}`))}" data-wh="${esc(c.warehouseId || '')}" data-whname="${esc(c.warehouseName || '')}" data-whicon="${esc(c.warehouseIcon || '')}" data-type="${esc(itemCategory(c))}" data-typeat="${typeof c.typeAt === 'number' ? c.typeAt : ''}"`;
const pickTools = (id, f, many, total, view, group = '') => `
    <div class="flex flex-wrap items-center gap-2 mb-2">
      ${many ? `<input type="search" id="${id}-find" oninput="App.filterPicks('${id}', this.value)" placeholder="🔍 打字找品項（共 ${total} 項）" aria-label="找${esc(f.label)}" class="${INPUT.replace('w-full ', '')} min-h-[48px] flex-1 min-w-[12rem]">` : '<span class="flex-1"></span>'}
      ${group ? groupToggle(id, group) : ''}
      ${viewToggle(id, view)}
    </div>
    ${many ? `<p id="${id}-none" class="hidden mb-2 rounded-xl bg-slate-100 p-3 text-slate-700">找不到符合的品項，換個字試試。</p>` : ''}`;
/** 卡片的小圖（詳細資料時變小） */
const pickImage = (c, many) => (c.image
  ? `<img src="${esc(c.image)}" alt="" loading="lazy" class="w-full ${many ? 'h-20' : 'aspect-square'} object-cover rounded-xl ${L('w-10 h-10 shrink-0 aspect-auto rounded-lg')}">`
  : `<span class="w-full ${many ? 'h-10 text-2xl' : 'aspect-square text-4xl'} flex items-center justify-center bg-slate-50 rounded-xl ${L('w-10 h-10 text-xl shrink-0 aspect-auto rounded-lg')}" aria-hidden="true">📦</span>`);
/** 品名；詳細資料時下面多一行：剩餘可領、本單位上限（打開後由 App 填，見 pickInfoHtml） */
const pickName = (c) => `<span class="block mt-1 font-semibold leading-tight break-words ${L('mt-0 flex-1 min-w-0')}">${esc(c.name)}${c.warehouseName ? `<span class="hidden group-data-[gm=type]/picks:block text-xs font-normal text-slate-600">${esc(c.warehouseIcon || '📦')} ${esc(c.warehouseName)}</span>` : ''}
    <span data-pick-info="${esc(c.warehouseId || '')}" data-unit="${esc(c.unit || '')}" class="hidden ${L('block')} mt-0.5 text-sm font-normal text-slate-600">${c.unit ? `單位：${esc(c.unit)}` : ''}</span></span>`;

/**
 * 「☰ 詳細資料」每一行的第二行：📦 剩餘可領（看不到數字的人只說有沒有）、🏢 本單位上限
 * @param {{ available?: number, low?: boolean, out?: boolean, unit?: string }|null} s quota.items 的 stock
 * @param {{ perRequest: number|null, monthly: number|null, used: number }|null} r 這一樣的單位上限
 * @param {string} unitName 申請人單位
 * @param {string} unit 品項單位（例：包）
 */
export function pickInfoHtml(s, r, unitName, unit = '') {
  const u = esc(s?.unit || unit || '');
  const parts = [];
  if (s && typeof s.available === 'number') {
    const n = Math.max(s.available, 0);
    parts.push(n === 0
      ? `<span class="font-semibold text-red-700">📦 ${esc(t('stock.available'))} 0${u ? ` ${u}` : ''}（已無可領）</span>`
      : `<span class="${s.low ? 'font-semibold text-amber-800' : ''}">📦 ${esc(t('stock.available'))} <b>${n}</b>${u ? ` ${u}` : ''}</span>`);
  } else if (s) {
    parts.push(s.out ? '<span class="font-semibold text-red-700">📦 目前沒有庫存</span>' : `<span>📦 有庫存${u ? `（單位：${u}）` : ''}</span>`);
  } else if (u) parts.push(`<span>單位：${u}</span>`);
  if (r) {
    const left = r.monthly !== null ? Math.max(r.monthly - (r.used || 0), 0) : null;
    const bits = [];
    if (left !== null) bits.push(left === 0 ? '本月已領完' : `本月還可領 <b>${left}</b>`);
    if (r.perRequest !== null) bits.push(`單次最多 ${r.perRequest}`);
    if (bits.length) parts.push(`<span class="${left === 0 ? 'font-semibold text-amber-800' : 'text-blue-900'}">🏢 ${esc(unitName)}${bits.join('・')}${left === 0 ? '（再領要主管審核）' : ''}</span>`);
  }
  return parts.join('<span class="text-slate-400"> ｜ </span>');
}
export const pickGrid = (cards) => `<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 ${L('flex flex-col gap-1')}">${cards}</div>`;

/**
 * 業務連好幾個倉庫：每個倉庫一個下拉（點開才看到品項）；有選到東西的那個先打開
 * @param {object[]} cards 品項卡片（warehouseId、warehouseName、warehouseIcon）
 * @param {(list: object[]) => string} grid
 * @param {(c: object) => boolean} picked 這張卡片有沒有選
 */
export function pickGroups(cards, grid, picked, mode = 'wh', canTypes = []) {
  // 📂 點了可以設定：這一組的品項都在同一個自己能管理的倉庫
  const icon = (name, list) => { const w = [...new Set(list.map((c) => c.warehouseId))]; return typeIcon(name, w[0] || '', w.length === 1 && canTypes.includes(w[0])); };
  const ids = [...new Set(cards.map((c) => c.warehouseId))];
  const fold1 = (mark, name, list, flat = false) => {
    const n = list.filter(picked).length;
    return `<details data-pick-group class="group rounded-2xl border-2 border-slate-300 bg-white open:border-blue-400" ${n ? 'open' : ''}>
      <summary class="cursor-pointer min-h-[56px] px-3 flex items-center gap-2 rounded-2xl hover:bg-slate-50 font-bold text-lg">
        <span class="text-2xl">${mark === '📂' ? icon(name, list) : `<span aria-hidden="true">${esc(mark)}</span>`}</span>
        <span class="flex-1 min-w-0 break-words">${esc(name)}<span class="ml-1 text-base font-normal text-slate-600">${list.length} 項</span></span>
        <span data-pick-count class="${n ? '' : 'hidden'} shrink-0 rounded-full bg-blue-700 px-2.5 py-0.5 text-sm text-white">已選 ${n}</span>
        <span class="shrink-0 text-sm font-semibold text-blue-800 group-open:hidden" aria-hidden="true">展開 ▾</span><span class="shrink-0 text-sm font-semibold text-blue-800 hidden group-open:inline" aria-hidden="true">收起 ▴</span>
      </summary>
      <div class="px-2 pb-2">${flat ? grid(list) : body(list, false)}</div>
    </details>`;
  };
  // 一個倉庫裡品項多：再依分類分（只有一個倉庫＝每類一個下拉；好幾個倉庫＝倉庫下拉裡面用小標題）
  function body(list, top) {
    if (!shouldGroup(list)) return grid(list);
    const groups = groupItems(list);
    if (top) return groups.map((g) => fold1('📂', g.name, g.list)).join('');
    return groups.map((g) => {
      const n = g.list.filter(picked).length;
      return `<div data-pick-group class="mt-2">
        <h4 class="flex items-center gap-2 px-1 py-1 font-bold text-slate-700">${icon(g.name, g.list)} ${esc(g.name)}<span class="text-sm font-normal text-slate-600">${g.list.length} 項</span>
          <span data-pick-count class="${n ? '' : 'hidden'} rounded-full bg-blue-700 px-2 text-sm text-white">已選 ${n}</span></h4>
        ${grid(g.list)}</div>`;
    }).join('');
  }
  if (mode === 'type' && ids.length > 1) {
    // 依類型：好幾個倉庫的同一類放一起（卡片上會標是哪個倉庫的）
    return groupItems(cards).map((g) => fold1('📂', g.name, g.list, true)).join('');
  }
  if (ids.length < 2) return body(cards, true);
  return ids.map((g) => {
    const list = cards.filter((c) => c.warehouseId === g);
    return fold1(list[0].warehouseIcon || '📦', list[0].warehouseName || '其他', list);
  }).join('');
}

/**
 * 看圖選品項：卡片式單選，值存在隱藏欄位（讀值、驗證都跟下拉選單一樣）
 *   業務連好幾個倉庫 → 依倉庫分組；選到的倉庫存在 #<id>-wh（同名品項在兩個倉庫都有時分得清楚）
 */
function pickerHtml(f, id, value, warehouseId, catalog, stockLink, view = 'icons', group = 'wh', canTypes = []) {
  const has = value !== undefined && value !== null && value !== '';
  const cards = [
    ...catalog.filter((c) => f.options.includes(c.name)),
    // 選項有、目錄裡沒有的（理論上不會）也要能選
    ...f.options.filter((o) => !catalog.some((c) => c.name === o)).map((o) => ({ name: o, warehouseId: '', image: '' })),
  ];
  const chosen = has ? cards.find((c) => c.name === value && (!warehouseId || !c.warehouseId || c.warehouseId === warehouseId)) : null;
  const grouped = new Set(cards.map((c) => c.warehouseId)).size > 1 || shouldGroup(cards);
  const many = cards.length > PICK_SEARCH_FROM; // 品項多：沒照片的卡片矮一點、清單自己捲（數量欄位才不會被擠到很下面）
  const card = (c) => `<label class="cursor-pointer" ${cardAttrs(c)} data-item="${esc(c.name)}">
      <input type="radio" name="${id}-pick" value="${esc(c.name)}" class="peer sr-only" ${c === chosen ? 'checked' : ''} onchange="App.pickOption('${id}', this.value, '${esc(c.warehouseId || '')}')">
      <span class="block h-full rounded-2xl border-2 border-slate-300 bg-white p-2 text-center hover:border-blue-500 peer-checked:border-blue-700 peer-checked:bg-blue-50 peer-checked:ring-4 peer-checked:ring-blue-200 peer-focus-visible:ring-4 peer-focus-visible:ring-amber-400 ${L('flex items-center gap-3 text-left min-h-[52px] py-1 rounded-xl')}">
        ${pickImage(c, many)}
        ${pickName(c)}
      </span>
    </label>`;
  const grid = (list) => pickGrid(list.map(card).join(''));
  const multi = new Set(cards.map((c) => c.warehouseId)).size > 1;
  const body = pickGroups(cards, grid, (c) => c === chosen, group, canTypes);
  return `<input type="hidden" id="${id}" value="${chosen ? esc(chosen.name) : ''}">
    <input type="hidden" id="${id}-wh" value="${esc(chosen?.warehouseId || '')}">
    ${f.options.length ? '' : `<div class="rounded-xl border-2 border-amber-500 bg-amber-50 p-3 text-amber-900 flex flex-wrap items-center gap-2"><span class="flex-1 min-w-[200px]">目前沒有可以申請的品項${stockLink ? '' : '，請洽倉庫管理人員'}。</span>${stockLink ? jumpLink(`前往「${stockLink.name}」新增品項`, `App.jumpTo('inventory', { warehouseId: '${esc(stockLink.id)}', tab: 'items' })`) : ''}</div>`}
    ${pickTools(id, f, many, cards.length, view, multi ? group : '')}
    <div id="${id}-picks" data-view="${view}" data-gm="${group}" role="radiogroup" aria-label="${esc(f.label)}" class="group/picks ${grouped ? 'space-y-2' : 'space-y-4'} ${many && !grouped ? 'max-h-[55vh] overflow-y-auto overscroll-contain pr-1 rounded-xl border-2 border-slate-200 p-2' : ''}">${body}</div>`;
}

/* ---------- 品項清單：一張單可以選好幾樣，各填數量（像購物清單） ---------- */

/** 選好的東西：「🧺 已選 3 樣：原子筆 × 2、膠帶 × 1…」 */
export function linesSumHtml(id, lines) {
  if (!lines.length) return '<p class="text-slate-600">👆 點選要領的東西，可以選好幾樣；選了之後用 − ＋ 改數量。</p>';
  // 一直浮在上面：最多兩行（選很多樣時不會蓋住半個畫面；完整清單在下面的「這次要領」）
  return `<div class="flex items-center gap-2">
    <p class="flex-1 min-w-0 font-bold text-blue-900 line-clamp-2">🧺 已選 ${lines.length} 樣：<span class="font-normal">${lines.map((l) => `${esc(l.item)} × <b>${l.qty}</b>`).join('、')}</span></p>
    <button type="button" onclick="App.lineClear('${id}')" class="shrink-0 min-h-[40px] px-3 rounded-lg border-2 border-slate-300 text-sm font-semibold hover:bg-slate-100">全部取消</button>
  </div>`;
}

/** 卡片選到時的樣子（App 切換時也用這組 class） */
export const LINE_ON = ['border-blue-700', 'bg-blue-50', 'ring-4', 'ring-blue-200'];
export const LINE_OFF = ['border-slate-300', 'bg-white'];

function itemListHtml(f, id, value, catalog, stockLink, warehouseId = '', view = 'icons', group = 'wh', canTypes = []) {
  // 舊的寫法（一個品名）也當成一行；沒寫倉庫的用原本那張單的倉庫
  const lines = coerceLines(f, value).map((l) => ({ ...l, warehouseId: l.warehouseId || warehouseId }));
  const max = f.max ?? ITEMLIST_DEFAULT_MAX;
  const cards = [
    ...(catalog || []).filter((c) => f.options.includes(c.name)),
    ...f.options.filter((o) => !(catalog || []).some((c) => c.name === o)).map((o) => ({ name: o, warehouseId: '', image: '' })),
  ];
  // 原本選的（再申請一次、補正）：同一個倉庫的優先，沒寫倉庫就對第一張同名的卡片
  const qty = new Map();
  lines.forEach((l) => {
    const c = cards.find((x) => x.name === l.item && x.warehouseId === l.warehouseId) || cards.find((x) => x.name === l.item && !qty.has(x));
    if (c) qty.set(c, Math.min(max, l.qty));
  });
  const chosen = cards.filter((c) => qty.has(c)).map((c) => ({ item: c.name, qty: qty.get(c), warehouseId: c.warehouseId || '' }));
  const grouped = new Set(cards.map((c) => c.warehouseId)).size > 1 || shouldGroup(cards);
  const many = cards.length > PICK_SEARCH_FROM;
  const card = (c) => {
    const n = qty.get(c) || 0;
    return `<div data-line-card ${cardAttrs(c)} data-item="${esc(c.name)}" data-qty="${n}" data-max="${max}"
      class="rounded-2xl border-2 p-2 ${L('rounded-xl py-1')} ${(n ? LINE_ON : LINE_OFF).join(' ')}">
      <div class="text-center ${L('flex items-center gap-2 text-left')}">
      <button type="button" onclick="App.lineToggle(this)" aria-pressed="${n > 0}" class="block w-full rounded-xl focus-visible:ring-4 focus-visible:ring-amber-400 ${L('flex items-center gap-3 flex-1 min-w-0 min-h-[48px] text-left')}" aria-label="${esc(c.name)}${n ? `（已選 ${n}，再點一次取消）` : '（點一下加入）'}">
        ${pickImage(c, many)}
        ${pickName(c)}
      </button>
      <div data-line-step class="mt-1 flex items-center justify-center gap-1 ${L('mt-0 shrink-0')} ${n ? '' : 'hidden'}">
        <button type="button" onclick="App.lineStep(this, -1)" aria-label="減少 ${esc(c.name)}" class="w-10 h-10 rounded-lg bg-slate-200 hover:bg-slate-300 text-2xl font-bold">−</button>
        <input type="number" inputmode="numeric" min="0" max="${max}" value="${n || 1}" data-line-qty oninput="App.lineQty(this)" aria-label="${esc(c.name)} 數量"
          class="w-14 h-10 rounded-lg border-2 border-slate-400 text-center text-lg font-bold">
        <button type="button" onclick="App.lineStep(this, 1)" aria-label="增加 ${esc(c.name)}" class="w-10 h-10 rounded-lg bg-slate-200 hover:bg-slate-300 text-2xl font-bold">＋</button>
      </div>
      <p data-line-warn class="hidden mt-1 text-sm font-bold text-red-700 ${L('mt-0 shrink-0')}" role="alert"></p>
      </div>
    </div>`;
  };
  const grid = (list) => pickGrid(list.map(card).join(''));
  const multi = new Set(cards.map((c) => c.warehouseId)).size > 1;
  const body = pickGroups(cards, grid, (c) => qty.has(c), group, canTypes);
  return `<input type="hidden" id="${id}" value="${esc(JSON.stringify(chosen))}">
    ${f.options.length ? '' : `<div class="rounded-xl border-2 border-amber-500 bg-amber-50 p-3 text-amber-900 flex flex-wrap items-center gap-2"><span class="flex-1 min-w-[200px]">目前沒有可以申請的品項${stockLink ? '' : '，請洽倉庫管理人員'}。</span>${stockLink ? jumpLink(`前往「${stockLink.name}」新增品項`, `App.jumpTo('inventory', { warehouseId: '${esc(stockLink.id)}', tab: 'items' })`) : ''}</div>`}
    <div id="${id}-sum" class="sticky top-[76px] z-[5] mb-2 rounded-xl border-2 border-blue-300 bg-white/95 p-2" aria-live="polite">${linesSumHtml(id, chosen)}</div>
    ${pickTools(id, f, many, cards.length, view, multi ? group : '')}
    <div id="${id}-picks" data-view="${view}" data-gm="${group}" data-line-box="${id}" role="group" aria-label="${esc(f.label)}（可以選好幾樣，最多 ${ITEMLIST_MAX_LINES} 樣）" class="group/picks ${grouped ? 'space-y-2' : 'space-y-4'} ${many && !grouped ? 'max-h-[55vh] overflow-y-auto overscroll-contain pr-1 rounded-xl border-2 border-slate-200 p-2' : ''}">${body}</div>`;
}

/**
 * @param {{ catalog?, stockLink?, overRequired?: boolean, warehouseId?: string }} opts overRequired：超量時當需求說明的欄位（平常選填，超量時變必填）
 *   warehouseId：看圖選品項時，原本選的是哪個倉庫的（再申請一次、補正）
 */
/** 今天（日期欄位預設） */
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/**
 * @param {{ me?: string, myUnit?: string, unitNames?: string[] }} opts
 *   me：填的人的名字（姓名欄位先帶入）；myUnit：填的人的單位（單位欄位先帶入）；unitNames：單位欄位可以選的單位
 */
export function fieldHtml(f, value = undefined, prefix = 'f', { catalog = null, stockLink = null, overRequired = false, warehouseId = '', view = 'icons', group = 'wh', canTypes = [], me = '', myUnit = '', unitNames = [] } = {}) {
  const id = `${prefix}-${f.key}`;
  const has = value !== undefined && value !== null && value !== '';
  const req = f.required ? ' <span class="text-red-700">*</span>' : '';
  let input;
  if (f.type === 'calc') {
    // 🧮 自動計算：不用填，前面的數字一改就跟著算（送出時伺服器再算一次）
    return `<div>
      <p class="block font-bold mb-1">${esc(f.label)} <span class="font-normal text-sm text-slate-600">（自動計算）</span></p>
      <output id="${id}" data-calc="${esc(JSON.stringify(f.formula || []))}" data-prefix="${esc(prefix)}" data-dec="${f.decimals ?? 0}" data-suffix="${esc(f.suffix || '')}" data-value="${has ? esc(value) : ''}" aria-live="polite"
        class="flex items-center min-h-[52px] rounded-xl border-2 border-indigo-300 bg-indigo-50 px-3 text-2xl font-extrabold text-indigo-900">${esc(has ? calcText(f, value) : '—')}</output>
    </div>`;
  }
  if (f.type === 'file') {
    input = fileInputHtml(id, value, f.maxFiles);
  } else if (f.type === 'itemlist') {
    input = itemListHtml(f, id, value, catalog, stockLink, warehouseId, pickView(view), group, canTypes);
  } else if (f.type === 'select' && catalog) {
    input = pickerHtml(f, id, value, warehouseId, catalog, stockLink, pickView(view), group, canTypes);
  } else if (f.type === 'select') {
    const options = has && !f.options.includes(value) ? [...f.options, value] : f.options;
    input = `<select id="${id}" class="${INPUT} min-h-[52px]">
      <option value="">請選擇…</option>
      ${options.map((o) => `<option value="${esc(o)}" ${has && o === value ? 'selected' : ''}>${esc(o)}</option>`).join('')}
    </select>`;
  } else if (f.type === 'stepper') {
    input = `<div class="flex items-center gap-3">
      <button type="button" onclick="App.stepQty('${id}', -1)" aria-label="減少${esc(f.label)}" class="w-14 h-14 rounded-xl bg-slate-200 hover:bg-slate-300 text-3xl font-bold">−</button>
      <input id="${id}" type="number" inputmode="numeric" value="${esc(has ? value : (f.default ?? 1))}" min="${f.min ?? 0}" max="${f.max ?? 999}"
        data-min="${f.min ?? 0}" data-max="${f.max ?? 999}" class="w-24 h-14 rounded-xl border-2 border-slate-400 text-center text-2xl font-bold">
      <button type="button" onclick="App.stepQty('${id}', 1)" aria-label="增加${esc(f.label)}" class="w-14 h-14 rounded-xl bg-slate-200 hover:bg-slate-300 text-3xl font-bold">＋</button>
    </div>`;
  } else if (f.type === 'check') {
    // 是／否：一個大勾選框（必填＝一定要勾）
    return `<div>
      <label class="flex items-center gap-3 min-h-[52px] cursor-pointer rounded-xl border-2 border-slate-300 bg-white px-3">
        <input id="${id}" type="checkbox" ${value === '是' || value === true ? 'checked' : ''} class="w-7 h-7 accent-blue-700 shrink-0">
        <span class="font-bold">${esc(f.label)}${req}</span></label>
      <p id="${prefix}-err-${f.key}" class="hidden whitespace-pre-line mt-1 text-red-700 font-semibold"></p>
    </div>`;
  } else if (f.type === 'date' || f.type === 'time') {
    const v = has ? value : f.type === 'date' ? todayStr() : '';
    input = `<input id="${id}" type="${f.type}" value="${esc(v)}" class="${INPUT} min-h-[52px] max-w-xs">`;
  } else if (f.type === 'person' || f.type === 'unit' || f.type === 'phone' || f.type === 'text') {
    const v = has ? value : f.type === 'person' ? (otherPerson(f) ? '' : me) : f.type === 'unit' ? myUnit : '';
    const list = f.type === 'unit' && unitNames.length ? `list="${prefix}-units"` : f.type === 'person' ? `list="${prefix}-people"` : '';
    const attrs = f.type === 'phone' ? 'type="tel" inputmode="tel" autocomplete="tel" maxlength="30"' : `type="text" maxlength="${f.type === 'text' ? 100 : 30}"`;
    const ph = f.placeholder || { person: '姓名（打字，或點一下從同事裡選）', unit: '例：一堂', phone: '例：02-1234-5678 轉 12' }[f.type] || '';
    input = `<input id="${id}" ${attrs} ${list} value="${esc(v ?? '')}" placeholder="${esc(ph)}" class="${INPUT} min-h-[52px]">${f.type === 'unit' && list ? `<datalist id="${prefix}-units">${unitNames.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>` : ''}`;
  } else {
    input = `<textarea id="${id}" rows="3" maxlength="${f.maxLength ?? 500}" class="${INPUT} py-2" placeholder="${esc(f.placeholder || '')}">${has ? esc(value) : ''}</textarea>`;
  }
  const overMark = overRequired && !f.required
    ? ` <span id="${id}-optional" class="font-normal text-slate-600">（選填）</span><span id="${id}-over" class="hidden text-red-700">*（超量必填）</span>` : '';
  const overHint = overRequired
    ? `<p id="${id}-over-hint" class="hidden mt-1 rounded-lg border-2 border-amber-500 bg-amber-50 px-3 py-1.5 font-semibold text-amber-900">超過單位上限：請在這裡說明為什麼需要這麼多（例如新入住住民、特殊照護、活動用量），送出後先給單位主管審核。</p>` : '';
  return `<div>
    <label for="${id}" class="block font-bold mb-1">${esc(f.label)}${req}${overMark}</label>
    ${input}
    ${overHint}
    <p id="${prefix}-err-${f.key}" class="hidden whitespace-pre-line mt-1 text-red-700 font-semibold"></p>
  </div>`;
}

/** 流程是否有「申請人的單位主管」關卡 */
export const usesUnitSupervisor = (wf) => allTasks(wf).some((t) => (t.assignees || []).includes(UNIT_SUPERVISOR));

/** 「申請人的單位主管」對這位申請人來說是誰 */
export function unitApproverHtml(unitInfo) {
  if (!unitInfo?.unitName) {
    return '<p class="rounded-xl border-2 border-amber-500 bg-amber-50 p-3 text-amber-900">⚠ 此業務需要「單位主管」審核，但您尚未設定所屬單位，送出後會由管理員代理審核。如需設定請洽管理員。</p>';
  }
  if (unitInfo.self) {
    return `<p class="rounded-xl border-2 border-blue-300 bg-blue-50 p-3 text-blue-900">👤 你就是「${esc(unitInfo.unitName)}」的主管：「單位主管」審核那一關跳過，直接往下。</p>`;
  }
  if (!unitInfo.names.length) {
    return `<p class="rounded-xl border-2 border-amber-500 bg-amber-50 p-3 text-amber-900">⚠ 「${esc(unitInfo.unitName)}」沒有設主管：「單位主管」審核那一關會跳過。</p>`;
  }
  return `<p class="rounded-xl border-2 border-blue-300 bg-blue-50 p-3 text-blue-900">👤 ${unitInfo.upName ? '上級主管' : '單位主管'}審核：<b>${esc(unitInfo.names.join('、'))}</b>（${esc(unitInfo.upName || unitInfo.unitName)}）</p>`;
}

/** 申請單位：依申請人帳號自動帶入，不用填 */
function applicantUnitHtml(unitName) {
  return unitName
    ? `<p class="rounded-xl border-2 border-slate-300 bg-white p-3">🏢 申請單位：<b>${esc(unitName)}</b><span class="text-sm text-slate-600">（依您的帳號自動帶入）</span></p>`
    : `<p class="rounded-xl border-2 border-slate-300 bg-white p-3">🏢 申請單位：<b>尚未設定</b><span class="text-sm text-slate-600">（需要的話，請<button type="button" onclick="App.requestHelp()" class="underline font-semibold text-blue-800">🙋 請系統管理員設定</button>）</span></p>`;
}

/**
 * @param {{ unitInfo?, catalog?, stockLink?: {id, name}|null, applicant?: {unitName?: string} }} opts
 *   stockLink：能管理這個倉庫時，沒品項可以直接前往新增；applicant：申請人（顯示自動帶入的單位）
 */
/** @param {{ values?: object, warehouseId?: string }} opts values：預先帶入的內容（「再申請一次」用）；warehouseId：原本從哪個倉庫領 */
/**
 * 🤝 代誰申請（有「幫別人填單」權限才有）：選單打開表單後再補人（App.loadOnBehalf）
 * @param {{ value?: string, name?: string, me: string }} ob
 */
function onBehalfHtml(ob) {
  return `
    <div class="rounded-xl border-2 border-violet-300 bg-violet-50 p-3">
      <p class="block font-bold text-violet-950 mb-1">🤝 代誰申請</p>
      <div id="wf-onbehalf-box">
        <input type="hidden" id="wf-onbehalf" value="${esc(ob.value || '')}">
        <p class="min-h-[48px] flex items-center rounded-xl border-2 border-violet-400 bg-white px-3 text-lg text-slate-600">${ob.value ? esc(ob.name || '（載入中…）') : ob.selfOk === false ? '（載入中…）' : `我自己（${esc(ob.me)}）`}</p>
      </div>
      <p class="mt-1 text-sm text-violet-950">幫同事填單：單據記「由 ${esc(ob.me)} 代 某某 申請」；審核主管、領用上限、進度通知都照他的。</p>
    </div>`;
}

export function formModal(wf, { unitInfo = null, catalog = null, stockLink = null, applicant = null, values = {}, resubmit = null, warehouseId = '', view = 'icons', group = 'wh', canTypes = [], me = '', unitNames = [], draft = null, onBehalf = null, sched = null } = {}) {
  const reasonField = wf.quota?.enabled ? wf.quota.reason_field || '' : '';
  // 有庫存或數量管控的流程：品項欄位改成看圖選（有庫存連動時只看連到的倉庫的品項，依設定的倉庫順序，同名品項才不會拿錯圖）
  const pictureField = wf.inventory?.enabled ? wf.inventory.item_field : (wf.quota?.enabled ? wf.quota.item_field : null);
  if (catalog && wf.inventory?.enabled) {
    const ids = warehouseIdsOf(wf.inventory);
    catalog = catalog.filter((c) => ids.includes(c.warehouseId)).sort((a, b) => ids.indexOf(a.warehouseId) - ids.indexOf(b.warehouseId));
  }
  return `
    <form id="wf-form" class="flex flex-col" novalidate>
      <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3 z-10">
        <span class="text-4xl" aria-hidden="true">${esc(wf.icon)}</span>
        <h2 class="flex-1 text-2xl font-extrabold">${resubmit ? `補正：${esc(wf.name)}申請<span class="block text-base font-mono font-normal text-slate-600">${esc(resubmit.id)}</span>` : `${esc(wf.name)}申請`}</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <div class="px-5 py-4 space-y-5">
        ${resubmit ? `
        <div class="rounded-xl border-2 border-orange-500 bg-orange-50 p-3">
          <p class="font-bold text-orange-950">↩ ${esc(resubmit.returned.byName || '')}${resubmit.returned.label ? `（${esc(resubmit.returned.label)}）` : ''}退回，請修改：</p>
          <p class="mt-1 text-lg font-semibold text-orange-950 break-words">💬 ${esc(resubmit.returned.note || '')}</p>
          <p class="mt-1 text-sm text-slate-700">改好按「重新送出」，同一個單號從第 1 關重新審核。</p>
        </div>` : ''}
        <div class="rounded-xl bg-slate-50 border border-slate-200 p-3">
          <div class="text-sm font-bold text-slate-700 mb-2">流程預覽</div>
          <div class="flex flex-wrap items-center gap-1.5">${flowPreview(wf)}</div>
        </div>
        ${draft ? `
        <div class="rounded-xl border-2 border-sky-400 bg-sky-50 p-3 flex flex-wrap items-center gap-2" role="status">
          <p class="flex-1 min-w-[12rem] font-semibold text-sky-950">📝 接著上次填的（${esc(draft.when)} 自動存的草稿）</p>
          <button type="button" onclick="App.draftDiscard(${esc(JSON.stringify(wf.id))})" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-50">🗑 清掉重填</button>
        </div>` : ''}
        ${onBehalf ? onBehalfHtml({ ...onBehalf, me }) : ''}
        <div id="wf-who" class="space-y-3">
          ${applicant ? applicantUnitHtml(applicant.unitName) : ''}
          ${usesUnitSupervisor(wf) ? unitApproverHtml(unitInfo) : ''}
        </div>
        ${wf.fields.filter((f) => !f.fill_at).map((f) => fieldHtml(f, values[f.key], 'f', { catalog: catalog && f.key === pictureField ? catalog : null, stockLink, overRequired: f.key === reasonField, warehouseId, view, group, canTypes, me, myUnit: applicant?.unitName || '', unitNames })).join('')}
        ${laterFieldsNote(wf)}
        ${wf.fields.some((f) => f.type === 'person') ? '<datalist id="f-people"></datalist>' : ''}
        ${sched ? `<p class="rounded-xl border-2 border-slate-200 bg-slate-50 px-3 py-2 text-slate-800">${esc(sched.text)}
          <button type="button" onclick="App.recSchedOpen(${esc(JSON.stringify(wf.id))})" class="ms-1 font-bold text-blue-800 underline whitespace-nowrap">🗓️ 看排班表（哪天有空）↗</button></p>` : ''}
        ${wf.quota?.enabled || wf.inventory?.enabled ? `
          <div id="quota-box" class="space-y-2" aria-live="polite"></div>
          ${reasonField ? '' : `<div id="quota-reason-wrap" class="hidden">
            <label for="quota-reason" class="block font-bold mb-1">額外需求說明 <span class="text-red-700">*（超量必填）</span></label>
            <textarea id="quota-reason" rows="3" maxlength="300" class="${INPUT} py-2 border-amber-500" placeholder="請說明為什麼這次需要超過上限，例如：新入住住民、特殊照護需求、活動用量…"></textarea>
            <p id="quota-reason-err" class="hidden mt-1 text-red-700 font-semibold"></p>
          </div>`}` : ''}
      </div>
      <div class="sticky bottom-0 bg-white border-t-2 border-slate-200 px-5 py-3 flex flex-wrap gap-3">
        ${resubmit ? '' : '<p id="wf-draft-status" class="basis-full -mb-1 text-sm text-slate-600" aria-live="polite">📝 <span class="sm:hidden">會自動存草稿</span><span class="hidden sm:inline">填到一半關掉也沒關係，會自動存成草稿</span></p>'}
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">${resubmit ? '取消' : '先關掉'}</button>
        <button type="submit" id="wf-submit" class="flex-[2] min-h-[52px] rounded-xl ${resubmit ? 'bg-orange-600 hover:bg-orange-700' : 'bg-blue-700 hover:bg-blue-800'} text-white text-lg font-bold">${resubmit ? '↩ 重新送出' : '送出申請'}</button>
      </div>
    </form>`;
}

/** 填單時的庫存提示 */
function stockHtml(s) {
  if (!s) return '';
  const qty = s.qty || 0;
  const restock = (label) => `<button type="button" onclick="App.requestRestock('${esc(s.warehouseId || '')}', ${esc(JSON.stringify(s.name || ''))}, ${Number(qty) || 0})" class="mt-2 min-h-[44px] px-3 rounded-xl border-2 border-red-600 bg-white text-red-800 font-bold hover:bg-red-50">📣 ${label}</button>`;
  if (!s.found) {
    return `<div class="rounded-xl border-2 border-red-500 bg-red-50 p-3 text-red-900" role="alert"><p class="font-bold">⛔ 「${esc(s.name)}」目前不能申請（倉庫沒有這個品項，或已停用）。</p>${restock('通知倉庫管理人員')}</div>`;
  }
  if (s.restock) {
    // 🛒 補貨單：只是參考（看得到倉庫的人才有數字）
    return s.hidden ? '' : `<p class="rounded-xl border-2 border-slate-300 bg-slate-50 p-3">📦 ${s.warehouseName ? `${esc(s.warehouseName)}・` : ''}現在${esc(t('stock.available'))} <b>${Math.max(s.available, 0)}</b> ${esc(s.unit)}${s.safety ? `（${esc(t('stock.minimum'))} ${s.safety}）` : ''}；核准、到貨後會加 <b>${qty}</b></p>`;
  }
  if (s.hidden) {
    // 看不到這個倉庫的人：只說夠不夠，不給數字
    return s.blocked
      ? `<div class="rounded-xl border-2 border-red-500 bg-red-50 p-3 text-red-900" role="alert"><p class="font-bold">⛔ 庫存不夠這次申請的 ${qty} ${esc(s.unit)}，不能送出。請減少數量，或通知管理人員補貨。</p>
          <p class="text-sm">庫存數量只有倉庫管理人員看得到。</p>${restock(`通知${s.warehouseName ? `「${esc(s.warehouseName)}」` : '倉庫'}管理人員補貨`)}</div>`
      : '<p class="rounded-xl border-2 border-green-500 bg-green-50 p-3 font-semibold text-green-900">📦 庫存足夠</p>';
  }
  const [avail, onHand, reserved] = ['stock.available', 'stock.onHand', 'stock.reserved'].map((k) => esc(t(k)));
  const main = `📦 ${s.warehouseName ? `${esc(s.warehouseName)}・` : ''}${avail} <b class="text-xl">${Math.max(s.available, 0)}</b> ${esc(s.unit)}`;
  const sub = `<span class="block text-sm text-slate-600">${onHand} ${s.onHand} ${esc(s.unit)}${s.reserved ? `・${reserved} ${s.reserved} ${esc(s.unit)}` : ''}</span>`;
  if (qty > s.available) {
    // 剩餘可領不夠：不能送出（系統也會擋），可以減少數量或請倉庫管理人員補貨
    return `<div class="rounded-xl border-2 border-red-500 bg-red-50 p-3 text-red-900" role="alert"><p>${main}</p>${sub}
      <p class="mt-1 font-bold">⛔ ${avail}不夠這次的 ${qty} ${esc(s.unit)}，不能送出。${s.available > 0 ? '請減少數量，' : ''}或通知管理人員補貨。</p>
      ${restock(`通知${s.warehouseName ? `「${esc(s.warehouseName)}」` : '倉庫'}管理人員補貨`)}</div>`;
  }
  return `<div class="rounded-xl border-2 border-slate-300 bg-slate-50 p-3 text-slate-800"><p>${main}</p>${sub}</div>`;
}

/**
 * 「這次最多可以申請多少」：同時看庫存（硬上限）與單位上限（軟上限）
 *   例：不用主管審核最多 3 箱；超過的話最多 25 箱（要說明需求、主管審核）
 */
function limitsHtml(q) {
  if (!q?.item && !q?.stock?.name) return '';
  const { stockMax, quotaMax, perRequest, monthlyLeft, easyMax } = requestLimits(q);
  if (easyMax === null) return '';
  const unit = esc(q.stock?.unit || '');
  const n = (x) => `<b class="text-2xl">${x}</b>${unit ? ` ${unit}` : ''}`;
  let head;
  if (q.stock?.hidden && quotaMax !== null) {
    // 看不到庫存數字：只說單位上限；庫存夠不夠看下面
    head = quotaMax > 0
      ? `📏 在單位上限內（不用主管審核）最多 ${n(quotaMax)}<span class="block text-base">超過要說明需求、先給單位主管審核；另外也要庫存夠</span>`
      : '📏 單位上限已經用完，這次申請都要說明需求、先給單位主管審核';
  } else if (stockMax === 0) head = `📏 目前${esc(t('stock.available'))}是 0，<b>不能申請</b>`;
  else if (quotaMax !== null && (stockMax === null || quotaMax < stockMax)) {
    head = quotaMax > 0
      ? `📏 不用主管審核，最多可以申請 ${n(quotaMax)}${stockMax !== null ? `<span class="block text-base">超過的話最多 ${n(stockMax)}（要說明需求，先給單位主管審核）</span>` : '<span class="block text-base">超過要說明需求，先給單位主管審核</span>'}`
      : `📏 單位上限已經用完，這次申請都要說明需求、先給單位主管審核${stockMax !== null ? `<span class="block text-base">最多 ${n(stockMax)}（${esc(t('stock.available'))}）</span>` : ''}`;
  } else head = `📏 這次最多可以申請 ${n(easyMax)}${quotaMax !== null ? '<span class="block text-base">在單位上限內，不用主管審核</span>' : ''}`;
  const rows = [];
  if (stockMax !== null) rows.push(`📦 ${esc(t('stock.available'))} ${stockMax}${unit ? ` ${unit}` : ''} —— 超過就<b>不能送出</b>`);
  const quotaBits = [];
  if (perRequest !== null) quotaBits.push(`單次上限 ${perRequest}`);
  if (monthlyLeft !== null) quotaBits.push(`本月還可領 ${monthlyLeft}（每月上限 ${q.monthly}，已領 ${q.usedBefore}）`);
  if (quotaBits.length) rows.push(`📊 「${esc(q.unitName)}」${quotaBits.join('、')} —— 超過要說明需求、主管審核`);
  return `
    <div class="rounded-xl border-2 border-blue-400 bg-blue-50 p-3 text-blue-950">
      <p class="font-bold leading-snug">${head}</p>
      ${rows.length ? `<ul class="mt-1 text-sm space-y-0.5">${rows.map((r) => `<li>${r}</li>`).join('')}</ul>` : ''}
    </div>`;
}

/** 填單時的提示：最多可以申請多少 + 庫存 + 單位領用上限 */
export function quotaBoxHtml(q) {
  if (!q) return '';
  // 選了好幾樣：每一樣一行的一覽；只選一樣：照原本的詳細說明（最多可以領多少、要不要主管審核）
  if (q.lines && q.lines.length !== 1) return linesBoxHtml(q);
  return limitsHtml(q) + stockHtml(q.stock) + quotaPart(q);
}

/** 一張單好幾樣：每一樣的庫存、上限一覽；有不夠的不能送出，有超過上限的要說明需求 */
function linesBoxHtml(q) {
  const noUnit = !q.applies && q.why === 'no_unit'
    ? '<p class="rounded-xl border-2 border-slate-300 bg-slate-50 p-3 text-slate-700">ℹ️ 您尚未設定所屬單位，本申請不受單位領用上限限制。如需設定請洽管理員。</p>' : '';
  if (!q.lines.length) return noUnit;
  const avail = esc(t('stock.available'));
  const row = (l) => {
    const s = l.stock || {};
    const unit = esc(s.unit || '');
    let stock;
    if (!s.found) stock = '<span class="font-bold text-red-800">⛔ 目前不能申請（倉庫沒有，或已停用）</span>';
    else if (s.restock) stock = s.hidden ? '' : `<span class="text-slate-700">📦 現在${avail} ${s.available} ${unit}${s.safety ? `（${esc(t('stock.minimum'))} ${s.safety}）` : ''}</span>`;
    else if (s.hidden) stock = s.blocked ? '<span class="font-bold text-red-800">⛔ 庫存不夠</span>' : '<span class="text-green-800">📦 庫存足夠</span>';
    else if (s.blocked) stock = `<span class="font-bold text-red-800">⛔ ${avail}只有 ${Math.max(s.available, 0)} ${unit}，不夠</span>`;
    else stock = `<span class="text-slate-700">📦 ${avail} ${s.available} ${unit}</span>`;
    const over = l.quota?.over ? `<span class="block text-amber-900">⚠ 超過單位上限：${esc(l.quota.reasons.join('；'))}</span>` : '';
    const restock = s.blocked ? `<button type="button" onclick="App.requestRestock('${esc(s.warehouseId || '')}', ${esc(JSON.stringify(l.item))}, ${Number(l.qty) || 0})" class="mt-1 min-h-[40px] px-2 rounded-lg border-2 border-red-600 bg-white text-sm text-red-800 font-bold hover:bg-red-50">📣 通知管理人員補貨</button>` : '';
    return `<li class="py-2 ${s.blocked ? 'text-red-900' : ''}">
      <div class="flex flex-wrap items-baseline gap-x-3"><b class="text-lg">${esc(l.item)} × ${l.qty}</b>${s.warehouseName ? `<span class="text-sm text-slate-600">${esc(s.warehouseName)}</span>` : ''}</div>
      <div>${stock}${over}</div>${restock}
    </li>`;
  };
  const blocked = q.lines.filter((l) => l.stock?.blocked).length;
  const head = blocked
    ? `<p class="font-bold text-red-800">⛔ 有 ${blocked} 樣庫存不夠，不能送出：請減少數量或取消那一樣，或通知管理人員補貨。</p>`
    : `<p class="font-bold text-blue-950">${q.lines.some((l) => l.stock?.restock) ? '🛒 這次要補' : '🧺 這次要領'} ${q.lines.length} 樣</p>`;
  const overBox = q.over ? `
    <div class="rounded-xl border-2 ${q.overAction === 'reject' ? 'border-red-600 bg-red-50' : 'border-amber-500 bg-amber-50'} p-3" role="alert">
      <p class="font-extrabold ${q.overAction === 'reject' ? 'text-red-800' : 'text-amber-900'}">${q.overAction === 'reject' ? '⛔' : '⚠'} 有東西超過「${esc(q.unitName)}」的領用上限</p>
      <p class="mt-1 text-slate-800">${overNext(q)}</p>
    </div>` : '';
  return `<div class="rounded-xl border-2 ${blocked ? 'border-red-500 bg-red-50' : 'border-blue-400 bg-blue-50'} p-3" ${blocked ? 'role="alert"' : ''}>
      ${head}
      <ul class="divide-y divide-slate-200">${q.lines.map(row).join('')}</ul>
    </div>${overBox}${noUnit}`;
}

function quotaPart(q) {
  if (!q.applies) {
    return q.why === 'no_unit'
      ? '<p class="rounded-xl border-2 border-slate-300 bg-slate-50 p-3 text-slate-700">ℹ️ 您尚未設定所屬單位，本申請不受單位領用上限限制。如需設定請洽管理員。</p>'
      : '';
  }
  if (!q.item) return `<p class="rounded-xl border-2 border-slate-300 bg-slate-50 p-3 text-slate-700">📊 選擇品項後，會顯示「${esc(q.unitName)}」本月的領用狀況。</p>`;
  if (!q.limited) return `<p class="rounded-xl border-2 border-slate-300 bg-slate-50 p-3 text-slate-700">📊 「${esc(q.unitName)}」對「${esc(q.item)}」沒有設定上限。</p>`;
  const line = `「${esc(q.unitName)}」本月已領 <b>${q.usedBefore}</b>・單次上限 <b>${esc(limitText(q.perRequest))}</b>・每月上限 <b>${esc(limitText(q.monthly))}</b>`;
  if (!q.over) {
    return `<div class="rounded-xl border-2 border-green-500 bg-green-50 p-3"><p class="font-bold text-green-900">✓ 在上限內</p><p class="text-slate-800">${line}</p></div>`;
  }
  const reject = q.overAction === 'reject';
  return `
    <div class="rounded-xl border-2 ${reject ? 'border-red-600 bg-red-50' : 'border-amber-500 bg-amber-50'} p-3" role="alert">
      <p class="font-extrabold ${reject ? 'text-red-800' : 'text-amber-900'}">${reject ? '⛔' : '⚠'} 超過單位領用上限（超出 ${q.overBy}）</p>
      <p class="text-slate-800">${line}</p>
      <ul class="list-disc pl-6 ${reject ? 'text-red-900' : 'text-amber-900'}">${q.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
      <p class="mt-1 text-slate-800">${overNext(q)}</p>
    </div>`;
}

/** 超過上限之後怎麼走（照流程圖：🚫 駁回／超量審核／照常走） */
function overNext(q) {
  if (q.overAction === 'reject') return '<b>這個業務超過上限就不能送出</b>：請減少數量。';
  if (q.overAction === 'none') return '仍可送出，單上會標「超量」。';
  const who = q.supervisorNames?.length ? q.supervisorNames.join('、') : '管理員（單位尚未設定其他主管）';
  return `仍可送出，但需填寫額外需求說明；送出後會先傳給單位主管 <b>${esc(who)}</b> 審核，審核結果會永久記錄。`;
}

/** 看圖選品項時選到的是哪個倉庫的（業務連好幾個倉庫時送單要帶） */
export function readFormWarehouse(wf, prefix = 'f') {
  const key = wf.inventory?.enabled ? wf.inventory.item_field : '';
  return key ? document.getElementById(`${prefix}-${key}-wh`)?.value || '' : '';
}

/**
 * 途中才填的欄位：輪到的人按「核准／完成／確認」時跳出來填
 * @param {{ fields: object[], verb: string, needNote?: boolean, noteLabel?: string, notice?: string, me?: string, myUnit?: string, unitNames?: string[] }} o
 */
export function stepFillModal(rec, step, { fields, verb, needNote = false, noteLabel = '備註（選填）', notice = '', me = '', myUnit = '', unitNames = [] }) {
  const done = fields.map((f) => ({ f, v: rec.data?.[f.key] }));
  const dls = deadlineTargets(rec.snapshot, step.id);
  return `
    <form id="st-form" class="flex flex-col max-h-[90vh]" novalidate>
      <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3 z-10">
        <h2 class="flex-1 text-xl font-extrabold">${esc(step.label)}・${esc(verb)}<span class="block text-base font-mono font-normal text-slate-600">${esc(rec.id)}</span></h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <div class="px-5 py-4 space-y-4 overflow-y-auto">
        <p class="text-slate-700">${fields.length ? '這一步要填下面的資料' : '這一步要定後面的期限'}，填好按「${esc(verb)}」。</p>
        ${notice ? `<div class="rounded-xl border-2 border-blue-300 bg-blue-50 p-3 text-blue-950">${notice}</div>` : ''}
        ${done.map(({ f, v }) => fieldHtml(f, v === '' ? undefined : v, 'st', { me, myUnit, unitNames })).join('')}
        ${dls.map((t) => deadlineInput(rec, t)).join('')}
        <div>
          <label for="st-note" class="block font-bold mb-1">${esc(noteLabel)}${needNote ? ' <span class="text-red-700">*</span>' : ''}</label>
          <textarea id="st-note" rows="2" maxlength="500" class="${INPUT} py-2"></textarea>
          <p id="st-note-err" class="hidden mt-1 text-red-700 font-semibold"></p>
        </div>
      </div>
      <div class="sticky bottom-0 bg-white border-t-2 border-slate-200 px-5 py-3 flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">${esc(verb)}</button>
      </div>
    </form>`;
}

/**
 * ⏰ 定後面某一步的期限（流程設定：期限由這一步的人定）：先帶流程的預設值，也可以選「不設期限」
 *   id：dl-<步驟>-after／-unit／-off；讀的時候用 readDeadlines
 */
function deadlineInput(rec, t) {
  const cur = rec.deadlines?.[t.id];
  const to = t.timeout;
  const after = cur && !cur.off ? cur.after : to.after;
  const unit = cur && !cur.off ? cur.unit : to.unit;
  const id = `dl-${t.id}`;
  const IN = 'min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
  return `
    <fieldset class="rounded-xl border-2 border-orange-400 bg-orange-50 p-3 space-y-2" data-deadline="${esc(t.id)}">
      <legend class="px-1 font-extrabold text-orange-900">⏰「${esc(t.label)}」的期限</legend>
      <div class="flex flex-wrap items-center gap-2">
        <label class="sr-only" for="${id}-after">多久</label>
        <input id="${id}-after" type="number" inputmode="numeric" min="1" max="${TIMEOUT_MAX[unit] || 90}" value="${esc(after)}" ${cur?.off ? 'disabled' : ''} class="${IN} w-28 text-lg font-bold">
        <label class="sr-only" for="${id}-unit">單位</label>
        <select id="${id}-unit" ${cur?.off ? 'disabled' : ''} class="${IN}">${Object.entries(TIMEOUT_UNITS).map(([k, n]) => `<option value="${k}" ${unit === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <span class="font-semibold">內要處理</span>
        <label class="inline-flex items-center gap-2 min-h-[48px] px-2 cursor-pointer"><input id="${id}-off" type="checkbox" ${cur?.off ? 'checked' : ''} class="w-6 h-6 accent-orange-700"
          onchange="document.getElementById('${id}-after').disabled=this.checked;document.getElementById('${id}-unit').disabled=this.checked">不設期限</label>
      </div>
      ${timeoutLevels(to).length > 1
        ? `<p class="text-sm text-orange-950">從輪到「${esc(t.label)}」開始算。預設：${esc(describeTimeouts(to, t.type, { labelOf: (s) => slotLabel(s, namesOnRecord(rec), rec) }))}。你定的是第 1 段，後面幾段跟著挪一樣多。</p>`
        : `<p class="text-sm text-orange-950">從輪到「${esc(t.label)}」開始算；到了沒處理 → ${esc(describeTimeout(to, t.type, '', { labelOf: (s) => slotLabel(s, namesOnRecord(rec), rec) }).split('→').slice(1).join('→').trim())}。預設 ${esc(to.after)} ${esc(TIMEOUT_UNITS[to.unit])}。</p>`}
      <p id="${id}-err" class="hidden text-red-700 font-semibold"></p>
    </fieldset>`;
}

/** 讀「⏰ 期限」：{ 步驟: { after, unit } | { off: true } } */
export function readDeadlines(rec, taskId) {
  const out = {};
  deadlineTargets(rec.snapshot, taskId).forEach((t) => {
    const id = `dl-${t.id}`;
    if (!document.getElementById(`${id}-after`)) return;
    out[t.id] = document.getElementById(`${id}-off`)?.checked ? { off: true }
      : { after: Number(document.getElementById(`${id}-after`).value), unit: document.getElementById(`${id}-unit`).value };
  });
  return out;
}

/** 申請表下面：哪些欄位之後由誰填（申請人不用填） */
function laterFieldsNote(wf) {
  const tasks = allTasks(wf);
  const later = wf.fields.filter((f) => f.fill_at);
  if (!later.length) return '';
  const byTask = [...new Set(later.map((f) => f.fill_at))].map((id) => {
    const t = tasks.find((x) => x.id === id);
    return `「${esc(t?.label || '後面的步驟')}」時填：${later.filter((f) => f.fill_at === id).map((f) => esc(f.label)).join('、')}`;
  });
  return `<p class="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-3 text-slate-700">🕒 這些不用現在填，流程走到那一步時由經手的人填：<br>${byTask.join('<br>')}</p>`;
}

/** 讀取表單輸入（以 id 取值；不用 form.elements[name]，因為 'item' 會撞到內建方法） */
export function readFormInput(wf, prefix = 'f') {
  return Object.fromEntries(wf.fields.map((f) => {
    const el = document.getElementById(`${prefix}-${f.key}`);
    if (f.type === 'check') return [f.key, !!el?.checked];
    if (f.type === 'file') return [f.key, readFiles(`${prefix}-${f.key}`)];
    if (f.type === 'calc') return [f.key, '']; // 系統算
    const v = el?.value ?? '';
    return [f.key, f.type === 'itemlist' ? normalizeLines(v) : v]; // 品項清單：隱藏欄位裡是 JSON
  }));
}

/** 顯示欄位錯誤並聚焦第一個錯誤欄位 */
export function showFieldErrors(wf, errors = {}, prefix = 'f') {
  let first = null;
  for (const f of wf.fields) {
    const el = document.getElementById(`${prefix}-${f.key}`);
    const errEl = document.getElementById(`${prefix}-err-${f.key}`);
    if (!el || !errEl) continue;
    const msg = errors[f.key];
    errEl.textContent = msg ? `⚠ ${msg}` : '';
    errEl.classList.toggle('hidden', !msg);
    el.classList.toggle('border-red-600', !!msg);
    el.setAttribute('aria-invalid', msg ? 'true' : 'false');
    if (msg && !first) first = { el, errEl };
  }
  if (!first) return;
  // 捲到正中間（直接 focus 常停在下面「送出」列後面；品項這類隱藏欄位就捲到錯誤訊息）
  (first.el.type === 'hidden' ? first.errEl : first.el).scrollIntoView({ block: 'center', behavior: 'smooth' });
  first.el.focus({ preventScroll: true });
}

/**
 * 🧮 畫面上的計算欄位重算一次（打字、按 ＋／−、選品項之後）
 *   欄位不在畫面上（例如途中才填）＝算不出來，顯示「—」
 */
export function recalcOutputs(root = document) {
  root.querySelectorAll('output[data-calc]').forEach((out) => {
    let formula = [];
    try { formula = JSON.parse(out.dataset.calc || '[]'); } catch { /* 壞掉就不算 */ }
    const prefix = out.dataset.prefix || 'f';
    const valueOf = (k) => {
      const el = document.getElementById(`${prefix}-${k}`);
      if (!el) return null;
      if (el.dataset.calc !== undefined) return el.dataset.value === '' ? null : Number(el.dataset.value);
      const v = String(el.value ?? '').trim().replace(/,/g, '');
      if (v.startsWith('[')) { try { const lines = JSON.parse(v); return lines.length ? lines.reduce((s, l) => s + (Number(l?.qty) || 0), 0) : null; } catch { return null; } }
      if (v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    if (!formula.some(refKey)) return;
    const r = evalFormula(formula, valueOf);
    const dec = Number(out.dataset.dec) || 0;
    const f = { decimals: dec, suffix: out.dataset.suffix || '' };
    const value = r.ok && !r.missing && Number.isFinite(r.value) ? Math.round(r.value * 10 ** dec) / 10 ** dec : '';
    const text = value === '' ? '—' : calcText(f, value);
    if (out.dataset.value !== String(value)) out.dataset.value = String(value);
    if (out.textContent !== text) out.textContent = text; // 沒變就不動（避免一直觸發重算）
  });
}
