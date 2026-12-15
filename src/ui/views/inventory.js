/** 📦 庫存：目前庫存、進出紀錄、品項設定、進貨登記、盤點調整 */
import { esc, jsArg } from '../../shared/html.js';
import { fmtTime, toDateInput } from '../../shared/time.js';
import { MOVEMENT_TYPES, stockStatus } from '../../domain/inventory.js';
import { queryItems, defaultSortDir } from '../../domain/item-query.js';
import { markWords } from '../../shared/search.js';
import { pager } from './history.js';
import { t } from '../terms.js';
import { accessPicker } from './access-picker.js';
import { advancedOptions, pageHelp } from './page-help.js';
import { deletedSection } from './trash.js';
import { typeIcon } from './item-types.js';
import { groupByLocation } from '../../core/locations.js';
import { groupPicker } from './group-picker.js';
import { guessCategory, itemCategory, groupItems, shouldGroup, OTHER_GROUP } from '../../domain/item-groups.js';

const BOX = 'bg-white rounded-2xl border-2 border-slate-200 p-4';
const INPUT = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const BTN = 'min-h-[44px] px-3 rounded-xl border-2 font-semibold';

/** 品項縮圖：有圖點了放大；沒圖時，管理者可以直接點「上傳」 */
export const thumb = (item, size = 'w-14 h-14', { canManage = false } = {}) => {
  if (item.image) {
    return `<button type="button" onclick="App.previewImage('${esc(item.id)}')" aria-label="放大預覽：${esc(item.name)}"
      class="${size} shrink-0 rounded-xl border-2 border-slate-200 overflow-hidden bg-white hover:border-blue-600"><img src="${esc(item.image)}" alt="${esc(item.name)}" class="w-full h-full object-cover"></button>`;
  }
  if (canManage) {
    return `<label class="${size} shrink-0 rounded-xl border-2 border-dashed border-blue-500 bg-blue-50 flex flex-col items-center justify-center text-blue-800 text-sm font-bold cursor-pointer hover:bg-blue-100" title="上傳 ${esc(item.name)} 的圖片">
      <span class="text-xl" aria-hidden="true">📷</span>上傳<input type="file" accept="image/*" class="sr-only" aria-label="上傳 ${esc(item.name)} 的圖片" onchange="App.uploadItemImage('${esc(item.id)}', this)"></label>`;
  }
  return `<span class="${size} shrink-0 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-2xl" aria-hidden="true">📦</span>`;
};

const statusBadge = (st) => badge(st.cls, t(`stock.status.${st.key}`));

const badge = (cls, label) => `<span class="inline-flex rounded-full border-2 px-3 py-0.5 text-sm font-bold whitespace-nowrap ${cls}">${esc(label)}</span>`;

/**
 * @param {object} p
 * @param {string} p.tab
 * @param {object|null} p.summary 目前倉庫的總覽（沒有倉庫時為 null）
 * @param {object[]} p.warehouses 看得到的倉庫（ds.warehouses.list）
 * @param {object|null} p.current 目前的倉庫
 * @param {boolean} p.canManage 能否管理目前的倉庫
 * @param {boolean} p.canEditWarehouse 能否新增倉庫、改倉庫資料（warehouse.manage）
 * @param {boolean} p.canEditAccess 能否設定誰能看／管（access.manage）
 * @param {boolean} p.canCreateWorkflow 能否一鍵建立申請業務（warehouse.manage + workflow.manage）
 * @param {object} p.list 清單的搜尋、篩選、排序（emptyInvList 的格式）
 * @param {string[]} p.locations 📍 地點順序（倉庫依地點分組）
 * @param {boolean} p.canLocations 能不能管理地點（location.manage 或 warehouse.manage）
 */
export function inventoryView({ tab, summary, warehouses = [], current = null, canManage = false, canEditWarehouse = false, canEditAccess = false, canCreateWorkflow = false, canEditWorkflows = false, deletedItems = [], deletedWarehouses = [], joinable = [], list = emptyInvList(), locations = [], canLocations = false }) {
  const tabBtn = (id, label) => `<button role="tab" aria-selected="${tab === id}" onclick="App.invTab('${id}')"
    class="min-h-[48px] px-4 rounded-xl font-bold border-2 ${tab === id ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300 hover:bg-slate-100'}">${label}</button>`;
  const head = `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
      <h2 class="text-xl font-extrabold">📦 庫存</h2>
      <div class="flex flex-wrap gap-2">
        ${warehouses.length > 1 ? `<button onclick="App.jumpTo('relations')" class="min-h-[48px] px-4 rounded-xl border-2 border-blue-300 bg-white text-blue-800 font-semibold hover:bg-blue-50">🔗 各倉庫比對・總表 <span aria-hidden="true">↗</span></button>` : ''}
        ${canLocations ? '<button onclick="App.openLocations()" class="min-h-[48px] px-4 rounded-xl border-2 border-slate-400 bg-white font-bold hover:bg-slate-100">📍 地點管理</button>' : ''}
        ${canEditWarehouse ? '<button onclick="App.openWarehouseForm()" class="min-h-[48px] px-4 rounded-xl border-2 border-dashed border-blue-600 text-blue-800 font-bold hover:bg-blue-50">＋ 新增倉庫</button>' : ''}
      </div>
    </div>
    ${warehouseSwitcher(warehouses, current, locations)}`;
  const trashWh = deletedSection({ kind: 'warehouse', title: '倉庫', rows: deletedWarehouses, note: (r) => `（${r.itemCount} 個品項跟著一起恢復）` });
  if (!current || !summary) {
    if (!warehouses.length && canEditWarehouse) return `${head}${emptyInventory()}${trashWh}`;
    return `${head}<p class="rounded-2xl border-2 border-slate-300 bg-white p-6 text-center text-slate-700">${warehouses.length ? '請選擇倉庫' : '目前沒有您可以查看的倉庫。需要的話，請系統管理員在「🔐 資料權限」開放。'}</p>${trashWh}`;
  }
  let body = '';
  if (tab === 'ledger') body = '<div id="inv-ledger"></div>';
  else if (tab === 'items') body = itemsTab(summary, canManage, deletedItems, list);
  else body = stockTab(summary, canManage, list);
  return `
    ${head}
    ${warehouseCard(current, summary, { canManage, canSettings: canEditWarehouse || canEditAccess, canEditAccess, canEditWorkflows, canLocations })}
    ${noServiceNotice(current, summary, canCreateWorkflow, joinable)}
    <div class="hidden sm:block">${pageHelp('inventory', `<b>${esc(t('stock.available'))}</b>＝還能讓人申請的數量（${esc(t('stock.onHand'))}扣掉${esc(t('stock.reserved'))}）。`, '<p>申請單在「發放並扣帳」步驟完成時自動出庫；每一筆進貨、出庫、盤點都留有紀錄。</p>')}</div>
    <div role="tablist" class="flex flex-wrap gap-2 mb-4">
      ${tabBtn('stock', '📊 目前庫存')}
      ${tabBtn('ledger', '📜 進出紀錄')}
      ${tabBtn('items', '⚙️ 品項設定')}
    </div>
    ${body}
    ${trashWh}`;
}

/**
 * 倉庫切換（只有一個倉庫時也顯示，讓人知道目前在哪個倉庫）
 * 有設定地點 → 依地點分組（📍 行政大樓5樓：文具庫存、清潔用品庫存…），沒有地點的放最後
 */
function warehouseSwitcher(warehouses, current, locations = []) {
  if (!warehouses.length) return '';
  const btn = (w) => {
    const on = w.id === current?.id;
    return `<button onclick="App.invWarehouse('${esc(w.id)}')" aria-pressed="${on}"
      class="min-h-[52px] px-4 rounded-2xl border-2 font-bold flex items-center gap-2 ${on ? 'bg-blue-800 border-blue-800 text-white' : 'bg-white border-slate-300 hover:bg-slate-100'} ${w.active ? '' : 'opacity-70'}">
      <span class="text-2xl" aria-hidden="true">${esc(w.icon)}</span>${esc(w.name)}
      <span class="text-sm font-normal ${on ? 'text-blue-100' : 'text-slate-600'}">${w.itemCount} 項${w.active ? '' : '・已停用'}${w.canManage ? '' : '・唯讀'}</span>
      ${w.restockCount ? `<span class="inline-flex min-w-[24px] h-6 items-center justify-center rounded-full bg-red-600 px-1.5 text-sm text-white" title="${w.restockCount} 個品項需要補貨" aria-label="${w.restockCount} 個品項需要補貨">${w.restockCount}</span>` : ''}
    </button>`;
  };
  const groups = groupByLocation(warehouses, locations).filter((g) => g.warehouses.length);
  if (groups.length < 2 && !groups[0]?.name) {
    return `<nav aria-label="選擇倉庫" class="flex flex-wrap gap-2 mb-3">${warehouses.map(btn).join('')}</nav>`;
  }
  return `
    <nav aria-label="選擇倉庫" class="space-y-2 mb-3">
      ${groups.map((g) => `
        <div class="flex flex-wrap items-center gap-2" role="group" aria-label="${g.name ? `地點：${esc(g.name)}` : '未指定地點'}">
          <span class="w-full sm:w-auto sm:min-w-[8rem] font-bold ${g.name ? 'text-slate-800' : 'text-slate-500'}">${g.name ? `📍 ${esc(g.name)}` : '未指定地點'}</span>
          ${g.warehouses.map(btn).join('')}
        </div>`).join('')}
    </nav>`;
}

/** 目前倉庫：位置、管理人員、從這裡申請的業務、操作按鈕 */
function warehouseCard(wh, summary, { canManage, canSettings, canEditAccess = false, canEditWorkflows = false, canLocations = false }) {
  const services = summary.linkedWorkflows || [];
  // 申請業務：能設定流程的人點了直接開流程編輯器
  const chip = (w) => (canEditWorkflows
    ? `<button onclick="App.openWorkflowEditor('${esc(w.id)}')" title="編輯這個申請業務" class="inline-flex rounded-full bg-blue-50 border border-blue-300 px-2 py-0.5 text-sm font-semibold text-blue-900 hover:bg-blue-100 underline">${esc(w.icon || '📦')} ${esc(w.name)} ✎</button>`
    : `<span class="inline-flex rounded-full bg-blue-50 border border-blue-300 px-2 py-0.5 text-sm font-semibold text-blue-900">${esc(w.icon || '📦')} ${esc(w.name)}</span>`);
  return `
    <section class="${BOX} mb-3 flex flex-wrap items-start gap-3" aria-label="目前倉庫">
      <span class="text-5xl" aria-hidden="true">${esc(wh.icon)}</span>
      <div class="flex-1 min-w-[200px]">
        <h3 class="text-xl font-extrabold">${esc(wh.name)}${wh.active ? '' : ' <span class="rounded-md bg-slate-200 px-2 py-0.5 text-sm text-slate-800">已停用</span>'}</h3>
        <p class="text-slate-700">${wh.location
          ? (canLocations ? `<button onclick="App.openLocations('${esc(wh.id)}')" title="地點管理：把倉庫搬到別的地點" class="underline font-semibold text-slate-800">📍 ${esc(wh.location)}</button>・` : `📍 ${esc(wh.location)}・`)
          : (canLocations ? `<button onclick="App.openLocations('${esc(wh.id)}')" class="underline font-semibold text-blue-800">📍 指定地點</button>・` : '')}管理人員：${wh.managerNames?.length ? esc(wh.managerNames.join('、')) : '<span class="text-amber-800">尚未設定</span>'}
          ${canEditAccess ? `<button onclick="App.openWarehouseAccess('${esc(wh.id)}')" class="ml-1 underline font-semibold text-blue-800">${wh.managerNames?.length ? '更改' : '設定'}</button>` : ''}</p>
        ${services.length ? `<p class="text-slate-700">申請業務：${services.map(chip).join(' ')}</p>` : ''}
        ${canManage ? '' : `<p class="text-sm text-slate-600">您可以查看這個倉庫；進貨、盤點需要管理權限。
          <button onclick="App.requestRestock('${esc(wh.id)}', '', 0)" class="ml-1 underline font-semibold text-blue-800">📣 請管理人員補貨</button>
          <button onclick="App.requestHelp(${jsArg(`📦 ${wh.name}`)})" class="ml-1 underline font-semibold text-blue-800">🙋 請系統管理員協助</button></p>`}
      </div>
      <div class="flex flex-wrap gap-2">
        ${canManage ? `
          <button onclick="App.openReceive()" class="min-h-[48px] px-4 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold">＋ 進貨單</button>
          <button onclick="App.openAdjust()" class="${BTN} border-purple-600 text-purple-800 hover:bg-purple-50">盤點調整</button>` : ''}
        <button onclick="App.openStocktake()" class="${BTN} border-teal-600 text-teal-900 hover:bg-teal-50" title="${canManage ? '直接改本月的數量、單位、備考；匯出、匯入盤存表（.ods／.xlsx／.csv）' : '匯出盤存表（.ods／.csv）'}">📋 盤存表${canManage ? '修改／匯出／匯入' : ''}</button>
      </div>
      ${canManage || canSettings ? advancedOptions('wh-actions', [], `<div class="flex flex-wrap gap-2">
        ${canManage ? `
          <button onclick="App.openTransfer()" class="${BTN} border-amber-600 text-amber-900 hover:bg-amber-50">🔁 移轉到其他倉庫</button>
          <button onclick="App.openItemTypes()" class="${BTN} border-blue-600 text-blue-900 hover:bg-blue-50" title="品項分哪些類型、自動歸類的關鍵字">🗂️ 類型設定</button>` : ''}
        ${canSettings ? `<button onclick="App.openWarehouseForm('${esc(wh.id)}')" class="${BTN} border-slate-400 hover:bg-slate-100">⚙️ 倉庫設定</button>` : ''}
      </div>`, { cls: 'mt-2', hint: [canManage && '移轉到其他倉庫、類型設定', canSettings && '倉庫設定（名稱、管理人員、停用、刪除）'].filter(Boolean).join('、') }) : ''}
    </section>`;
}

/**
 * 還沒有申請業務從這個倉庫領：同仁不能申請 → 一鍵建立，或加到現有的領用業務（流程一樣就放一起）
 * @param {{id, name, icon}[]} joinable 現有、有庫存連動的申請業務
 */
function noServiceNotice(wh, summary, canCreateWorkflow, joinable = []) {
  if (!wh.active || summary.linkedWorkflows?.length) return '';
  return `
    <div class="rounded-2xl border-2 border-blue-400 bg-blue-50 p-3 mb-3">
      <p class="font-bold text-blue-900">📝 還沒有申請業務從「${esc(wh.name)}」領，同仁目前不能申請這裡的品項。</p>
      ${canCreateWorkflow
        ? `<div class="mt-2 flex flex-wrap gap-2">
             ${joinable.map((w) => `<button onclick="App.joinWarehouseWorkflow('${esc(wh.id)}', '${esc(w.id)}')" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 加到「${esc(w.icon || '')} ${esc(w.name)}」</button>`).join('')}
             <button onclick="App.createWarehouseWorkflow('${esc(wh.id)}')" class="min-h-[48px] px-4 rounded-xl ${joinable.length ? 'border-2 border-blue-700 bg-white text-blue-800 hover:bg-blue-100' : 'bg-blue-700 hover:bg-blue-800 text-white'} font-bold">建立新的申請業務（單位主管審核 → 倉庫管理人員扣帳）</button>
           </div>
           <p class="text-sm text-blue-900 mt-1">${joinable.length ? '流程一樣的話加到現有業務就好：同仁在同一個業務選品項，依倉庫分組。' : ''}品項選項會自動等於倉庫的品項；可再到「⚙️ 流程設定」調整。</p>`
        : '<p class="text-sm text-blue-900 mt-1">需要的話，請系統管理員到「⚙️ 流程設定」新增業務並開啟「📦 庫存連動」選這個倉庫。</p>'}
    </div>`;
}

/* ---------- 庫存清單：搜尋、篩選、排序（「目前庫存」「品項設定」共用） ---------- */

/** 清單的條件（App.state.inv.list） */
export const emptyInvList = () => ({ q: '', stock: '', items: '', sort: '', dir: '', cat: '' });

/** 排序方向的說明 */
const dirText = (sort, dir) => {
  if (sort === 'name') return dir === 'desc' ? '⬇ 倒過來' : '⬆ 照筆畫';
  if (sort === 'status') return dir === 'desc' ? '⬇ 充足的在前' : '⬆ 最缺的在前';
  return dir === 'desc' ? '⬇ 多的在前' : '⬆ 少的在前';
};

/** 排序選項（標籤用「🔤 用詞設定」的名稱） */
const sortOptions = (kind) => (kind === 'items'
  ? [['', '原本順序'], ['name', '名稱'], ['available', t('stock.available')], ['stock', t('stock.onHand')], ['safety', t('stock.minimum')]]
  : [['', '原本順序'], ['status', '狀態（最缺的在前）'], ['name', '名稱'], ['available', t('stock.available')], ['stock', t('stock.onHand')],
    ['reserved', t('stock.reserved')], ['monthOut', '本月領出'], ['monthIn', '本月進貨'], ['safety', t('stock.minimum')]]);

/** 篩選鈕（數字＝符合目前搜尋的有幾個） */
const filterLabels = (kind) => (kind === 'items'
  ? [['active', '啟用中'], ['inactive', '已停用'], ['noimage', '還沒有圖片'], ['nosafety', `沒設${t('stock.minimum')}`]]
  : [['restock', '🔔 要補貨'], ['empty', t('stock.status.empty')], ['low', t('stock.status.low')], ['ok', t('stock.status.ok')],
    ['reserved', `有${t('stock.reserved')}`], ['moved', '本月有進出']]);

/** 搜尋框（不在 #inv-results 裡，打字時不會被重畫） */
function searchBox(list, count) {
  return `
    <div class="mb-2">
      <label for="inv-q" class="sr-only">搜尋品項</label>
      <input id="inv-q" type="search" value="${esc(list.q)}" autocomplete="off" enterkeyhint="search"
        placeholder="🔍 打字找品項（共 ${count} 項）" title="名稱、備註都找得到；空白分開＝每個詞都要有" class="${INPUT} text-lg"
        oninput="App.invList('q', this.value)" onkeydown="if (event.key === 'Escape' && this.value) { this.value = ''; App.invList('q', ''); }">
    </div>`;
}

/** 篩選鈕＋排序＋筆數 */
function listTools(kind, list, r, canManage = false) {
  const sel = list[kind];
  const chip = (key, label, n) => {
    const on = sel === key;
    return `<button type="button" id="inv-f-${key || 'all'}" aria-pressed="${on}" onclick="App.invList('${kind}', '${key}', true)"
      class="shrink-0 min-h-[44px] px-3 rounded-full border-2 font-bold whitespace-nowrap ${on ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300 hover:bg-slate-100'}">${esc(label)}
      <span class="ml-1 inline-flex min-w-[24px] justify-center rounded-full px-1.5 text-sm ${on ? 'bg-white/20' : 'bg-slate-100 text-slate-700'}">${n}</span></button>`;
  };
  const chips = filterLabels(kind).filter(([k]) => r.counts[k] || sel === k).map(([k, label]) => chip(k, label, r.counts[k] || 0)).join('');
  const dir = list.dir || defaultSortDir(list.sort);
  return `
    ${catChips(r, canManage)}
    <div role="group" aria-label="篩選" class="flex gap-2 overflow-x-auto no-scrollbar sm:flex-wrap -mx-1 px-1">
      ${chip('', '全部', r.matched)}${chips}
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2 my-2">
      <p class="font-semibold" aria-live="polite">${r.filtered ? `顯示 <b class="text-lg">${r.rows.length}</b> 項（共 ${r.total} 項）` : `共 ${r.total} 項`}
        ${r.filtered ? '<button type="button" id="inv-clear" onclick="App.invListClear()" class="ml-2 min-h-[44px] px-2 underline font-bold text-blue-800">✕ 清除搜尋和篩選</button>' : ''}</p>
      <div class="flex items-center gap-2">
        <label for="inv-sort" class="font-bold whitespace-nowrap">排序</label>
        <select id="inv-sort" onchange="App.invSort(this.value)" class="min-h-[44px] rounded-xl border-2 border-slate-400 px-2 bg-white">
          ${sortOptions(kind).map(([k, label]) => `<option value="${k}" ${list.sort === k ? 'selected' : ''}>${esc(label)}</option>`).join('')}
        </select>
        ${list.sort ? `<button type="button" id="inv-dir" onclick="App.invSortDir()" title="排序反過來" class="${BTN} border-slate-400 bg-white hover:bg-slate-100 whitespace-nowrap">${dirText(list.sort, dir)}</button>` : ''}
      </div>
    </div>`;
}

/** 📂 分類鈕（品項夠多才有）：點了只看這一類，再點一次＝全部 */
function catChips(r, canManage = false) {
  if (r.cats.length < 2 && !r.cat) return '';
  const chip = (name, label, n) => {
    const on = r.cat === name;
    return `<button type="button" data-cat="${esc(name)}" aria-pressed="${on}" onclick="App.invList('cat', this.dataset.cat, true)"
      class="shrink-0 min-h-[44px] px-3 rounded-xl border-2 font-semibold whitespace-nowrap ${on ? 'bg-blue-700 border-blue-700 text-white' : 'bg-white border-blue-200 text-blue-900 hover:bg-blue-50'}">${esc(label)}
      <span class="ml-1 text-sm ${on ? '' : 'text-slate-600'}">${n}</span></button>`;
  };
  return `<div role="group" aria-label="分類" class="mb-2 flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap -mx-1 px-1">
      <span class="shrink-0 font-bold inline-flex items-center">${typeIcon('', r.whId || '', canManage, { label: ' 類型' })}</span>
      ${chip('', '全部', r.cats.reduce((n, c) => n + c.n, 0))}${r.cats.map((c) => chip(c.name, c.name, c.n)).join('')}
      ${canManage ? '<button type="button" onclick="App.openItemTypes()" class="shrink-0 min-h-[44px] px-3 rounded-xl border-2 border-dashed border-blue-500 font-semibold text-blue-800 hover:bg-blue-50 whitespace-nowrap">⚙️ 類型設定</button>' : ''}
    </div>`;
}

/**
 * 依分類分組畫（原本順序、品項夠多時）；不分組就直接畫
 * @param {{ groups: {name, list}[]|null, rows: object[] }} r
 * @param {(list: object[]) => string} body 一組的內容
 * @param {(g: {name, list}) => string} head 組的標題
 */
const byGroups = (r, body, head) => (r.groups ? r.groups.map((g) => head(g) + body(g.list)).join('') : body(r.rows));
const groupTitle = (g, whId = '', can = false) => `<span class="inline-flex items-center gap-1">${typeIcon(g.name, whId, can)} ${esc(g.name)}</span><span class="ml-2 text-base font-normal text-slate-600">${g.list.length} 項</span>`;

/** 找不到 */
const noMatch = (list, r, kind) => {
  const f = filterLabels(kind).find(([k]) => k === list[kind]);
  return `<div class="rounded-2xl border-2 border-slate-300 bg-white p-6 text-center text-slate-700">
    <p class="text-lg">找不到${r.words.length ? `「${esc(list.q.trim())}」` : '符合條件的品項'}${f ? `（篩選：${esc(f[1])}）` : ''}</p>
    <button type="button" onclick="App.invListClear()" class="mt-2 min-h-[48px] px-4 rounded-xl border-2 border-blue-700 text-blue-800 font-bold hover:bg-blue-50">✕ 清除搜尋和篩選</button>
  </div>`;
};

/** 表頭：點了依這一欄排序，再點一次反過來 */
const sortTh = (key, label, list, { right = false, cls = '' } = {}) => {
  const on = list.sort === key;
  const dir = on ? (list.dir || defaultSortDir(key)) : '';
  return `<th class="p-0 ${cls}" ${on ? `aria-sort="${dir === 'desc' ? 'descending' : 'ascending'}"` : ''}>
    <button type="button" id="inv-th-${key}" onclick="App.invSort('${key}', true)" title="依「${esc(label)}」排序${on ? '（再點一次反過來）' : ''}"
      class="w-full min-h-[48px] px-3 font-bold flex items-center gap-1 hover:underline ${right ? 'justify-end text-right' : ''}">${esc(label)}<span aria-hidden="true" class="${on ? '' : 'text-slate-400 font-normal'}">${on ? (dir === 'desc' ? '▼' : '▲') : '↕'}</span></button></th>`;
};

/** 📥 從 Excel 匯入（盤存表、自己的清單都可以）＋ ⬇ 空白範本 */
const importButtons = (label = '📥 從 Excel 匯入') => `
  <button type="button" onclick="App.openStocktake('import')" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">${label}</button>
  <button type="button" onclick="App.stTemplate()" class="min-h-[48px] px-4 rounded-xl border-2 border-green-700 bg-white text-green-800 font-bold hover:bg-green-50">⬇ 下載空白範本</button>`;
const IMPORT_HINT = '原本的盤存表、自己的 Excel 清單都可以（.xlsx、.ods、.csv）：要有「名稱」（或品名）和「數量」欄。先看比對結果，按「確定匯入」才寫入。';

/** 還沒有任何倉庫（剛架好）：從 Excel 匯入最快，一張工作表＝一個倉庫 */
function emptyInventory() {
  return `
    <div class="rounded-2xl border-2 border-blue-600 bg-white p-6 space-y-3">
      <p class="text-xl font-extrabold">📦 還沒有庫存資料</p>
      <p class="text-slate-700">有 Excel 的庫存清單就直接匯入：<b>一張工作表＝一個倉庫</b>（工作表名稱就是倉庫名稱），倉庫、品項、數量一次建好。</p>
      <div class="flex flex-wrap gap-2">
        ${importButtons()}
        <button type="button" onclick="App.openWarehouseForm()" class="min-h-[48px] px-4 rounded-xl border-2 border-dashed border-blue-600 bg-white text-blue-800 font-bold hover:bg-blue-50">＋ 一個一個建：新增倉庫</button>
      </div>
      <p class="text-sm text-slate-600">${IMPORT_HINT}</p>
    </div>`;
}

/** 倉庫裡還沒有品項 */
const emptyItems = (canManage) => (canManage ? `
    <div class="rounded-2xl border-2 border-slate-300 bg-white p-6 space-y-3 text-center">
      <p class="text-lg font-bold">這個倉庫還沒有品項</p>
      <div class="flex flex-wrap justify-center gap-2">${importButtons('📥 從 Excel 匯入品項')}</div>
      <p class="text-sm text-slate-600">${IMPORT_HINT}也可以用「＋ 進貨單」直接新增品項，或在「⚙️ 品項設定」一個一個建立。</p>
    </div>` : '<p class="rounded-2xl border-2 border-slate-300 bg-white p-6 text-center text-slate-700">這個倉庫還沒有品項。</p>');

function stockTab(summary, canManage, list) {
  const items = summary.items.filter((i) => i.active);
  const warn = items.filter((i) => stockStatus(i).key !== 'ok').length;
  if (!items.length) return emptyItems(canManage);
  return `
    ${warn ? `<div class="rounded-xl border-2 border-red-400 bg-red-50 p-3 mb-3 flex flex-wrap items-center gap-2">
      <p class="flex-1 min-w-[200px] font-semibold text-red-900">🔔 有 ${warn} 個品項${esc(t('stock.available'))}偏低或已經沒有，請安排進貨</p>
      <button type="button" onclick="App.invList('stock', 'restock')" class="${BTN} border-red-600 bg-white text-red-800 hover:bg-red-100">只看這些 →</button>
      ${canManage ? `<button type="button" onclick="App.openRestock()" class="${BTN} border-blue-700 bg-blue-700 text-white hover:bg-blue-800">🛒 補貨清單</button>` : ''}
    </div>` : ''}
    ${searchBox(list, items.length)}
    <div id="inv-results">${stockResults(summary, canManage, list)}</div>
    <p class="text-sm text-slate-600 mt-2">「${esc(t('stock.onHand'))}」包含已經有人申請、還沒領走的；「${esc(t('stock.available'))}」才是還能讓人申請的量。${esc(t('stock.minimum'))}與補貨通知都以${esc(t('stock.available'))}判斷。</p>`;
}

/** 目前庫存：篩選鈕＋表格（電腦）／卡片（手機）；搜尋、篩選時只重畫這一塊 */
export function stockResults(summary, canManage, list = emptyInvList()) {
  const r = queryItems(summary.items.filter((i) => i.active), { q: list.q, filter: list.stock, sort: list.sort, dir: list.dir, cat: list.cat }, 'stock');
  const name = (i) => `<span class="font-semibold">${markWords(i.name, r.words)}</span>${i.note ? `<span class="block text-sm text-slate-600">${markWords(i.note, r.words)}</span>` : ''}`;
  return `
    ${listTools('stock', list, r, canManage)}
    ${r.rows.length ? `
    <div data-keep-scroll="inv-table-1" class="hidden md:block bg-white rounded-2xl border-2 border-slate-200 overflow-x-auto">
      <table class="w-full text-left">
        <thead class="bg-slate-100 text-slate-700">
          <tr>
            ${sortTh('name', '品項', list)}${sortTh('available', t('stock.available'), list, { right: true, cls: 'bg-blue-50 text-blue-900' })}${sortTh('status', '狀態', list)}
            ${sortTh('stock', t('stock.onHand'), list, { right: true })}${sortTh('reserved', t('stock.reserved'), list, { right: true })}${sortTh('safety', t('stock.minimum'), list, { right: true })}
            <th class="p-0 text-right" ${['monthIn', 'monthOut'].includes(list.sort) ? `aria-sort="${(list.dir || 'desc') === 'desc' ? 'descending' : 'ascending'}"` : ''}><div class="flex justify-end">
              <button type="button" id="inv-th-monthIn" onclick="App.invSort('monthIn', true)" title="依本月進貨排序" class="min-h-[48px] pl-3 pr-1 font-bold hover:underline">本月進${list.sort === 'monthIn' ? ((list.dir || 'desc') === 'desc' ? '▼' : '▲') : ''}</button>
              <span class="self-center">/</span>
              <button type="button" id="inv-th-monthOut" onclick="App.invSort('monthOut', true)" title="依本月領出排序" class="min-h-[48px] pl-1 pr-3 font-bold hover:underline">出${list.sort === 'monthOut' ? ((list.dir || 'desc') === 'desc' ? '▼' : '▲') : ''}</button>
            </div></th>
            <th class="p-3"><span class="sr-only">操作</span></th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
          ${byGroups(r, (rows) => rows.map((i) => {
            const st = stockStatus(i);
            return `<tr class="hover:bg-blue-50">
              <td class="p-3"><div class="flex items-center gap-3">${thumb(i, 'w-14 h-14', { canManage })}<div>${name(i)}</div></div></td>
              <td class="p-3 text-right bg-blue-50/60 text-3xl font-extrabold ${st.key === 'ok' ? 'text-blue-900' : 'text-red-700'}">${i.available}<span class="text-base font-normal text-slate-600"> ${esc(i.unit)}</span></td>
              <td class="p-3">${statusBadge(st)}</td>
              <td class="p-3 text-right text-slate-700">${i.stock}</td>
              <td class="p-3 text-right text-slate-700">${i.reserved}</td>
              <td class="p-3 text-right text-slate-700">${i.safety_stock || '—'}</td>
              <td class="p-3 text-right whitespace-nowrap"><span class="text-green-800">+${i.monthIn}</span> / <span class="text-red-800">−${i.monthOut}</span></td>
              <td class="p-3"><div class="flex gap-1 justify-end">
                ${canManage ? `<button onclick="App.openReceive('${esc(i.id)}')" class="${BTN} border-green-700 text-green-800 hover:bg-green-50 whitespace-nowrap">進貨</button>` : ''}
                <button onclick="App.invLedgerFor('${esc(i.id)}')" class="${BTN} border-slate-400 hover:bg-slate-100 whitespace-nowrap">紀錄</button>
              </div></td>
            </tr>`;
          }).join(''), (g) => `<tr class="bg-slate-100"><th colspan="8" scope="colgroup" class="px-3 py-2 text-left text-lg font-extrabold">${groupTitle(g, summary.warehouseId, canManage)}</th></tr>`)}
        </tbody>
      </table>
    </div>
    <div class="md:hidden">${byGroups(r, (rows) => `<ul class="space-y-3 mb-3">
      ${rows.map((i) => {
        const st = stockStatus(i);
        return `<li class="${BOX}">
          <div class="flex items-start gap-3">
            ${thumb(i, 'w-20 h-20', { canManage })}
            <div class="flex-1 min-w-0">
              <div class="flex flex-wrap items-center justify-between gap-2"><span class="font-extrabold text-lg">${markWords(i.name, r.words)}</span>${statusBadge(st)}</div>
              <p class="mt-1"><span class="text-slate-600">${esc(t('stock.available'))}</span> <span class="text-3xl font-extrabold ${st.key === 'ok' ? 'text-blue-900' : 'text-red-700'}">${i.available}</span> <span class="text-slate-600">${esc(i.unit)}</span></p>
              ${i.note ? `<p class="text-sm text-slate-600">${markWords(i.note, r.words)}</p>` : ''}
            </div>
          </div>
          <p class="text-sm text-slate-600 mt-1">${esc(t('stock.onHand'))} ${i.stock}・${esc(t('stock.reserved'))} ${i.reserved}・${esc(t('stock.minimum'))} ${i.safety_stock || '—'}・本月 +${i.monthIn} / −${i.monthOut}</p>
          <div class="flex gap-2 mt-2">
            ${canManage ? `<button onclick="App.openReceive('${esc(i.id)}')" class="${BTN} border-green-700 text-green-800 hover:bg-green-50">進貨</button>` : ''}
            <button onclick="App.invLedgerFor('${esc(i.id)}')" class="${BTN} border-slate-400 hover:bg-slate-100">紀錄</button>
          </div>
        </li>`;
      }).join('')}
    </ul>`, (g) => `<h3 class="pt-2 pb-2 text-lg font-extrabold">${groupTitle(g, summary.warehouseId, canManage)}</h3>`)}</div>` : noMatch(list, r, 'stock')}`;
}

/** 進出紀錄：篩選 + 清單 + 分頁 */
/** 進出紀錄：移轉單號（點了只看這張移轉單）＋從哪裡來／到哪裡去 */
const transferRef = (m) => (m.transferNo ? `
  <button onclick="App.invLedgerReceipt('${esc(m.transferNo)}')" class="min-h-[44px] underline font-mono font-semibold text-amber-800" aria-label="只看移轉單 ${esc(m.transferNo)}">🔁 ${esc(m.transferNo)}</button>
  <span class="block font-semibold">${m.type === 'TRANSFER_OUT' ? `→ 移到「${esc(m.counterpartName)}」` : `← 從「${esc(m.counterpartName)}」移入`}</span>` : '');

export function ledgerView({ query, result, items }) {
  const sel = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
  return `
    <section class="${BOX} grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="篩選條件">
      <div>
        <p class="block font-bold mb-1">品項</p>
        ${itemPicker('lg-item', items, { value: query.itemId || '', top: [{ value: '', label: '全部品項' }], onchange: "App.invFilter('itemId', this.value)" })}
      </div>
      <div>
        <label for="lg-type" class="block font-bold mb-1">類型</label>
        <select id="lg-type" class="${sel}" onchange="App.invFilter('type', this.value)">
          <option value="">全部</option>
          ${Object.entries(MOVEMENT_TYPES).map(([k, mt]) => `<option value="${k}" ${query.type === k ? 'selected' : ''}>${esc(mt.label)}</option>`).join('')}
        </select>
      </div>
      <div>
        <label for="lg-from" class="block font-bold mb-1">日期起</label>
        <input id="lg-from" type="date" value="${esc(query.from)}" class="${sel}" onchange="App.invFilter('from', this.value)">
      </div>
      <div>
        <label for="lg-to" class="block font-bold mb-1">日期迄</label>
        <input id="lg-to" type="date" value="${esc(query.to)}" class="${sel}" onchange="App.invFilter('to', this.value)">
      </div>
      <div class="sm:col-span-2 lg:col-span-3">
        <label for="lg-kw" class="block font-bold mb-1">關鍵字（供應商、單號、倉庫、經手人、備註）</label>
        <input id="lg-kw" type="search" value="${esc(query.keyword)}" class="${sel}" oninput="App.invFilter('keyword', this.value, true)">
      </div>
      <div class="flex items-end">
        <button onclick="App.exportLedger()" class="w-full min-h-[48px] px-4 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold">⬇ 匯出 CSV</button>
      </div>
    </section>
    <p class="text-lg font-semibold my-3">共 ${result.total} 筆${result.pages > 1 ? `・第 ${result.page} / ${result.pages} 頁` : ''}</p>
    ${result.items.length ? `
    <ul class="md:hidden space-y-2">
      ${result.items.map((m) => {
        // 手機：一筆一張卡片
        const mt = MOVEMENT_TYPES[m.type];
        const negative = m.type === 'OUT' || m.qty < 0;
        return `<li class="${BOX}">
          <div class="flex flex-wrap items-center gap-2">
            ${badge(mt.cls, mt.label)}
            <span class="flex-1 font-bold">${esc(m.itemName)}</span>
            <span class="text-xl font-extrabold ${negative ? 'text-red-700' : 'text-green-800'}">${negative ? '−' : '+'}${Math.abs(m.qty)}</span>
          </div>
          <p class="text-sm text-slate-600 mt-1">${esc(fmtTime(m.createdAt))}・結存 ${m.balanceAfter}・${esc(m.actorName)}</p>
          ${m.recordId ? `<button onclick="App.openDetail('${esc(m.recordId)}')" class="min-h-[44px] underline font-mono font-semibold text-blue-800">${esc(m.recordId)}</button>` : ''}
          ${m.receiptNo ? `<button onclick="App.invLedgerReceipt('${esc(m.receiptNo)}')" class="min-h-[44px] underline font-mono font-semibold text-green-800">🧾 ${esc(m.receiptNo)}</button>` : ''}
          ${transferRef(m)}
          ${m.supplier ? `<p>🏭 ${esc(m.supplier)}</p>` : ''}
          ${m.note ? `<p class="text-slate-700 break-words">${esc(m.note)}</p>` : ''}
        </li>`;
      }).join('')}
    </ul>
    <div data-keep-scroll="inv-table-2" class="hidden md:block bg-white rounded-2xl border-2 border-slate-200 overflow-x-auto">
      <table class="w-full text-left min-w-[720px]">
        <thead class="bg-slate-100 text-slate-700">
          <tr><th class="p-3">時間</th><th class="p-3">類型</th><th class="p-3">品項</th><th class="p-3 text-right">數量</th><th class="p-3 text-right">結存</th><th class="p-3">單號 / 供應商 / 說明</th><th class="p-3">經手人</th></tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
          ${result.items.map((m) => {
            const mt = MOVEMENT_TYPES[m.type];
            const negative = m.type === 'OUT' || m.qty < 0;
            return `<tr>
              <td class="p-3 whitespace-nowrap">${esc(fmtTime(m.createdAt))}${m.date && m.type === 'IN' ? `<span class="block text-sm text-slate-600">進貨日 ${esc(m.date)}</span>` : ''}</td>
              <td class="p-3">${badge(mt.cls, mt.label)}</td>
              <td class="p-3">${esc(m.itemName)}</td>
              <td class="p-3 text-right font-bold ${negative ? 'text-red-700' : 'text-green-800'}">${negative ? '−' : '+'}${Math.abs(m.qty)}</td>
              <td class="p-3 text-right font-semibold">${m.balanceAfter}</td>
              <td class="p-3">
                ${m.recordId ? `<button onclick="App.openDetail('${esc(m.recordId)}')" class="min-h-[44px] underline font-mono font-semibold text-blue-800">${esc(m.recordId)}</button>` : ''}
                ${m.receiptNo ? `<button onclick="App.invLedgerReceipt('${esc(m.receiptNo)}')" class="min-h-[44px] underline font-mono font-semibold text-green-800" aria-label="只看進貨單 ${esc(m.receiptNo)}">🧾 ${esc(m.receiptNo)}</button>` : ''}
                ${transferRef(m)}
                ${m.supplier ? `<span class="block">🏭 ${esc(m.supplier)}</span>` : ''}
                ${m.note ? `<span class="block text-slate-700 break-words">${esc(m.note)}</span>` : ''}
              </td>
              <td class="p-3 whitespace-nowrap">${esc(m.actorName)}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>` : '<div class="bg-white rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center text-slate-600 text-lg">沒有符合的紀錄</div>'}
    ${pager(result.page, result.pages, 'App.invPage')}`;
}

function itemsTab(summary, canManage, deleted = [], list = emptyInvList()) {
  return `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
      <p class="text-slate-700 flex-1 min-w-[240px]">啟用中的品項會自動成為申請業務的選項。「停用」＝暫時不能申請；「刪除」＝這個倉庫不再有這個品項（要先移轉或盤點成 0），之後可以在下面恢復。</p>
      ${canManage ? '<button onclick="App.openItemForm()" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 新增品項</button>' : ''}
    </div>
    ${summary.items.length ? `${searchBox(list, summary.items.length)}<div id="inv-results">${itemsResults(summary, canManage, list)}</div>` : emptyItems(canManage)}
    ${canManage ? deletedSection({ kind: 'item', title: '品項', rows: deleted, note: (r) => `（${esc(r.unit)}）` }) : ''}`;
}

/** 品項設定：篩選鈕＋卡片 */
export function itemsResults(summary, canManage, list = emptyInvList()) {
  const r = queryItems(summary.items, { q: list.q, filter: list.items, sort: list.sort, dir: list.dir, cat: list.cat }, 'items');
  return `
    ${listTools('items', list, r, canManage)}
    ${r.rows.length ? byGroups(r, (rows) => `<div class="grid gap-3 md:grid-cols-2 mb-4">
      ${rows.map((i) => `
        <section class="${BOX} ${i.active ? '' : 'bg-slate-50'}">
          <div class="flex flex-wrap items-start gap-3">
            ${thumb(i, 'w-24 h-24', { canManage })}
            <div class="flex-1 min-w-[140px]">
              <h3 class="text-lg font-extrabold">${markWords(i.name, r.words)}${i.active ? '' : ' <span class="rounded-md bg-slate-200 px-2 py-0.5 text-sm text-slate-800">已停用</span>'}</h3>
              <p class="text-slate-700">單位：${esc(i.unit)}・${esc(t('stock.minimum'))}：${i.safety_stock || '未設定'}・📂 ${esc(itemCategory(i))}${i.category ? '' : '<span class="text-sm text-slate-500">（自動）</span>'}</p>
              <p class="text-slate-700">${esc(t('stock.available'))} <b>${i.available}</b>（${esc(t('stock.onHand'))} ${i.stock}）</p>
              ${i.image ? '' : '<p class="text-sm text-amber-800">尚未上傳圖片</p>'}
              ${i.note ? `<p class="text-sm text-slate-600">${markWords(i.note, r.words)}</p>` : ''}
            </div>
            ${canManage ? `<div class="flex flex-col gap-2">
              <button onclick="App.openItemForm('${esc(i.id)}')" class="${BTN} border-slate-400 hover:bg-slate-100">編輯</button>
              <button onclick="App.deleteThing('item', '${esc(i.id)}')" class="${BTN} border-red-600 text-red-700 hover:bg-red-50">🗑 刪除</button>
            </div>` : ''}
          </div>
        </section>`).join('')}
    </div>`, (g) => `<h3 class="pt-2 pb-2 text-lg font-extrabold">${groupTitle(g, summary.warehouseId, canManage)}</h3>`) : noMatch(list, r, 'items')}`;
}

const modalHead = (title) => `
  <div class="flex items-center gap-3">
    <h2 class="flex-1 text-xl font-extrabold">${title}</h2>
    <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
  </div>`;
const modalFoot = (label, cls) => `
  <p id="inv-err" class="hidden text-red-700 font-semibold whitespace-pre-line" role="alert"></p>
  <div class="flex gap-3">
    <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
    <button type="submit" class="flex-[2] min-h-[52px] rounded-xl text-white text-lg font-bold ${cls}">${label}</button>
  </div>`;
/**
 * 📂 品項選擇器：依品項分類收起來（少的時候直接列），可以打字找
 * @param {string} id 讀值用的 hidden input id（原本選單的 id，讀法不變）
 * @param {object[]} list 品項
 * @param {(i: object) => string} sub 每一樣下面的小字（例：現有 3 盒）
 */
export function itemPicker(id, list, { value = '', sub = () => '', top = [], bottom = [], label = '請選擇…', onchange = '', attrs = '' } = {}) {
  const item = (i) => ({ value: i.id, label: i.name, sub: sub(i) });
  const grouped = shouldGroup(list);
  return groupPicker({
    id: `ip-${id}`, full: true, label, bottom,
    top: [...top, ...(grouped ? [] : list.map(item))],
    groups: grouped ? groupItems(list).map((g) => ({ icon: '🗂', label: g.name, items: g.list.map(item) })) : [],
    input: { id, value, onchange, attrs },
    empty: '沒有品項',
  });
}

/** 進貨單「品項」下拉的「新品項」選項值 */
export const NEW_ITEM = '__new';

/* ---------- 單位：下拉選單（單位就那幾個），清單裡沒有就自己輸入 ---------- */
export const OTHER_UNIT = '__other';
/** 常用單位（倉庫裡已經在用的會排在最前面） */
export const COMMON_UNITS = ['個', '盒', '包', '箱', '瓶', '罐', '支', '條', '片', '捲', '袋', '雙', '組', '台', '本', '張', '桶', '件'];

/**
 * 單位的下拉選單：「這個倉庫在用的」＋「常用」＋「＋ 自己輸入」
 * 選「＋ 自己輸入」會出現輸入框（id＝選單 id 加 -other）；讀值用 readUnitPick
 * @param {string} id 選單的 id
 * @param {object[]} items 這個倉庫的品項（拿來列出在用的單位）
 * @param {string} current 目前的單位（編輯時）
 */
export function unitPicker(id, items = [], current = '', { label = '單位' } = {}) {
  const used = [...new Set([...items.map((i) => String(i.unit || '').trim()).filter(Boolean), ...(current ? [current] : [])])];
  const common = COMMON_UNITS.filter((u) => !used.includes(u));
  // 📂 這個倉庫在用的直接列；其他常用的收起來；最下面「＋ 自己輸入」
  const opt = (u) => ({ value: u, label: u });
  return `
    ${groupPicker({ id: `up-${id}`, full: true, top: used.map(opt), groups: [{ icon: '📏', label: used.length ? '其他常用單位' : '常用單位', items: common.map(opt) }],
      bottom: [{ value: OTHER_UNIT, label: '＋ 清單裡沒有，自己輸入' }], input: { id, value: current, onchange: `App.unitPicked('${id}')`, attrs: `data-k="unit" aria-label="${esc(label)}"` } })}
    <input id="${id}-other" data-k="unit-other" maxlength="4" placeholder="自己輸入，例：盒" aria-label="自己輸入${esc(label)}" class="hidden mt-2 ${INPUT}">`;
}

/** 讀單位：選「其他」就用輸入框的字 */
export function readUnitPick(sel, other) {
  if (!sel) return '';
  return sel.value === OTHER_UNIT ? String(other?.value || '') : String(sel.value || '');
}

/**
 * 進貨單的一行：選現有品項，或選「＋ 新品項」自己輸入名稱與單位
 * @param {number} n 行的編號（只用來產生 id，不是畫面上的行號）
 */
export function receiptLineHtml(items, n, selected = '', qty = '') {
  const id = `rc-${n}`;
  const unit = items.find((i) => i.id === selected)?.unit;
  return `
    <div class="rounded-xl border-2 border-slate-300 bg-white p-3" data-rc-line="${n}">
      <div class="flex flex-wrap items-end gap-2">
        <span class="w-8 h-12 flex items-center justify-center rounded-lg bg-slate-100 font-extrabold" data-rc-no aria-hidden="true">1</span>
        <div class="flex-1 min-w-[180px]"><p class="block font-bold mb-1">品項</p>
          ${itemPicker(`${id}-item`, items.filter((i) => i.active), { value: selected, sub: (i) => `現有 ${i.stock} ${i.unit}`, bottom: [{ value: NEW_ITEM, label: '＋ 新品項（清單裡沒有，自己輸入名稱）' }], onchange: `App.receiptLineChanged(${n})`, attrs: 'data-k="item"' })}</div>
        <div class="w-32"><label for="${id}-qty" class="block font-bold mb-1">數量<span id="${id}-unit" class="font-normal text-slate-600">${unit ? `（${esc(unit)}）` : ''}</span></label>
          <input id="${id}-qty" data-k="qty" type="number" inputmode="numeric" min="1" value="${esc(qty)}" class="${INPUT} text-xl font-bold"></div>
        <button type="button" onclick="App.removeReceiptLine(${n})" aria-label="刪除這一行" class="w-12 h-12 rounded-xl border-2 border-slate-300 text-xl hover:bg-red-50 hover:border-red-500">🗑</button>
      </div>
      <div id="${id}-new" class="hidden mt-2 rounded-xl bg-blue-50 border-2 border-blue-300 p-3">
        <div class="grid grid-cols-[1fr_9rem] gap-2">
          <div><label for="${id}-name" class="block font-bold mb-1">新品項名稱</label><input id="${id}-name" data-k="name" maxlength="30" placeholder="例：口罩(盒)" class="${INPUT}"></div>
          <div><label for="${id}-newunit" class="block font-bold mb-1">單位</label>${unitPicker(`${id}-newunit`, items, '', { label: '新品項的單位' })}</div>
        </div>
        <p class="text-sm text-blue-900 mt-1">登記後直接加入品項清單（${esc(t('stock.minimum'))} 0、沒有圖片），之後可以在「⚙️ 品項設定」補上。</p>
      </div>
    </div>`;
}

/** @param {{ itemId: string, qty: number }[]} [preset] 預先帶入好幾行（🛒 補貨清單「已經到貨：直接登記進貨」） */
export function receiveModal(items, selected = '', preset = []) {
  const lines = preset.length ? preset.map((p, i) => receiptLineHtml(items, i + 1, p.itemId, p.qty)).join('') : receiptLineHtml(items, 1, selected);
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead('＋ 進貨單')}
      <div class="grid sm:grid-cols-2 gap-3">
        <div><label for="rc-date" class="block font-bold mb-1">進貨日期</label><input id="rc-date" type="date" value="${toDateInput(new Date())}" class="${INPUT}"></div>
        <div><label for="rc-supplier" class="block font-bold mb-1">供應商（選填）</label><input id="rc-supplier" maxlength="30" placeholder="例：安心醫材有限公司" class="${INPUT}"></div>
      </div>
      <div><label for="rc-note" class="block font-bold mb-1">備註（選填）</label><input id="rc-note" maxlength="100" placeholder="例：發票號碼、批號" class="${INPUT}"></div>
      <section aria-label="進貨品項">
        <h3 class="font-extrabold text-lg mb-2">進貨品項</h3>
        <div id="rc-lines" class="space-y-2">${lines}</div>
        <button type="button" onclick="App.addReceiptLine()" class="mt-2 w-full min-h-[48px] rounded-xl border-2 border-dashed border-green-600 text-green-800 font-bold hover:bg-green-50">＋ 再加一個品項</button>
        <p class="text-sm text-slate-600 mt-1">空白的行會自動略過。</p>
      </section>
      ${modalFoot('登記進貨', 'bg-green-700 hover:bg-green-800')}
    </form>`;
}

/**
 * 移轉單的一行：選這個倉庫的品項（只列還有剩餘可領的）＋數量
 * @param {number} n 行的編號（只用來產生 id）
 */
export function transferLineHtml(items, n, selected = '') {
  const id = `tf-${n}`;
  const list = items.filter((i) => i.available > 0 || i.id === selected);
  return `
    <div class="rounded-xl border-2 border-slate-300 bg-white p-3" data-tf-line="${n}">
      <div class="flex flex-wrap items-end gap-2">
        <span class="w-8 h-12 flex items-center justify-center rounded-lg bg-slate-100 font-extrabold" data-tf-no aria-hidden="true">1</span>
        <div class="flex-1 min-w-[180px]"><p class="block font-bold mb-1">品項</p>
          ${itemPicker(`${id}-item`, list, { value: selected, sub: (i) => `${t('stock.available')} ${i.available} ${i.unit}`, attrs: 'data-k="item"' })}</div>
        <div class="w-28"><label for="${id}-qty" class="block font-bold mb-1">數量</label>
          <input id="${id}-qty" data-k="qty" type="number" inputmode="numeric" min="1" class="${INPUT} text-xl font-bold"></div>
        <button type="button" onclick="App.removeTransferLine(${n})" aria-label="刪除這一行" class="w-12 h-12 rounded-xl border-2 border-slate-300 text-xl hover:bg-red-50 hover:border-red-500">🗑</button>
      </div>
    </div>`;
}

/**
 * 🔁 移轉到其他倉庫
 * @param {object} from 目前的倉庫
 * @param {object[]} targets 可以移入的倉庫（自己能管理、啟用中、不是目前這個）
 * @param {{ canAddWarehouse?: boolean }} opts
 */
export function transferModal(from, items, targets = [], { selected = '', canAddWarehouse = false } = {}) {
  const movable = items.filter((i) => i.available > 0);
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(`🔁 從「${esc(from.name)}」移轉到其他倉庫`)}
      <p class="rounded-xl border-2 border-amber-300 bg-amber-50 p-3">最多只能移<b>${esc(t('stock.available'))}</b>（已經有人申請、還沒領的不能移）。目的倉庫有同名品項就把數量加上去；沒有的話會新增這個品項（名稱、單位、圖片沿用，${esc(t('stock.minimum'))} 0）。</p>
      ${targets.length ? `
        <div><label for="tf-to" class="block font-bold mb-1">移到哪個倉庫 <span class="text-red-700">*</span></label>
          <select id="tf-to" class="${INPUT}">
            ${targets.length > 1 ? '<option value="">請選擇…</option>' : ''}
            ${targets.map((w) => `<option value="${esc(w.id)}">${esc(w.icon)} ${esc(w.name)}</option>`).join('')}
          </select></div>`
        : `<div class="rounded-xl border-2 border-slate-300 bg-slate-50 p-3">
            <p class="font-semibold">沒有其他可以移入的倉庫。移轉需要兩邊倉庫的管理權限。</p>
            <div class="mt-2 flex flex-wrap gap-2">
              ${canAddWarehouse ? '<button type="button" onclick="UI.closeModal(); App.openWarehouseForm()" class="min-h-[44px] px-3 rounded-xl border-2 border-dashed border-blue-600 text-blue-800 font-bold hover:bg-blue-50">＋ 新增倉庫</button>' : ''}
              <button type="button" onclick="UI.closeModal(); App.requestHelp('🔁 倉庫移轉')" class="min-h-[44px] px-3 rounded-xl border-2 border-blue-600 text-blue-800 font-bold hover:bg-blue-50">🙋 請系統管理員協助</button>
            </div>
          </div>`}
      ${movable.length ? `
      <section aria-label="要移轉的品項">
        <h3 class="font-extrabold text-lg mb-2">要移轉的品項</h3>
        <div id="tf-lines" class="space-y-2">${transferLineHtml(items, 1, selected)}</div>
        <button type="button" onclick="App.addTransferLine()" class="mt-2 w-full min-h-[48px] rounded-xl border-2 border-dashed border-amber-600 text-amber-900 font-bold hover:bg-amber-50">＋ 再加一個品項</button>
        <p class="text-sm text-slate-600 mt-1">空白的行會自動略過。</p>
      </section>` : `<p class="rounded-xl border-2 border-slate-300 bg-white p-3">這個倉庫目前沒有可以移轉的品項（${esc(t('stock.available'))}都是 0）。</p>`}
      <div><label for="tf-note" class="block font-bold mb-1">說明（選填）</label><input id="tf-note" maxlength="100" placeholder="例：水電維修臨時需要手套" class="${INPUT}"></div>
      ${targets.length && movable.length ? modalFoot('確認移轉', 'bg-amber-600 hover:bg-amber-700') : modalFoot('確認移轉', 'bg-slate-400 pointer-events-none')}
    </form>`;
}

export function adjustModal(items, selected = '') {
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead('盤點調整')}
      <p class="rounded-xl border-2 border-purple-300 bg-purple-50 p-3">輸入倉庫裡實際點到的數量（包含${esc(t('stock.reserved'))}的），系統會算出差額並留下紀錄。
        <button type="button" onclick="App.openStocktake('import')" class="block mt-1 underline font-semibold text-purple-900">整批盤點？用 📋 盤存表匯入（.ods／.xlsx／.csv）</button></p>
      <div><p class="block font-bold mb-1">品項</p>
        ${itemPicker('aj-item', items.filter((i) => i.active), { value: selected, sub: (i) => `${t('stock.onHand')} ${i.stock} ${i.unit}` })}</div>
      <div><label for="aj-count" class="block font-bold mb-1">實際數量</label><input id="aj-count" type="number" inputmode="numeric" min="0" class="${INPUT} text-xl font-bold"></div>
      <div><label for="aj-reason" class="block font-bold mb-1">調整原因 <span class="text-red-700">*</span></label>
        <input id="aj-reason" maxlength="100" placeholder="例：月底盤點，2 箱受潮報廢" class="${INPUT}"></div>
      ${modalFoot('確認調整', 'bg-purple-700 hover:bg-purple-800')}
    </form>`;
}

/** @param {object[]} items 這個倉庫的品項（單位的下拉選單列出在用的） */
/** 類型下拉的「自動」選項：依關鍵字會歸到哪一類 */
export const autoLabel = (guess) => `自動（依關鍵字${guess === OTHER_GROUP ? '：目前沒有符合的，放「其他」' : `：${guess}`}）`;

/**
 * @param {{name, words}[]} types 這個倉庫的類型（🗂️ 類型設定）
 * @param {boolean} canTypes 可以改類型設定（倉庫管理人員）
 */
export function itemModal(item = null, presetName = '', items = [], types = [], canTypes = false) {
  const isNew = !item;
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(isNew ? '＋ 新增品項' : `編輯品項：${esc(item.name)}`)}
      <div><label for="it-name" class="block font-bold mb-1">品項名稱（同一個倉庫內不可重複，建立後不可改）</label>
        ${isNew ? `<input id="it-name" maxlength="30" value="${esc(presetName)}" oninput="App.itemCatGuess(this.value)" placeholder="例：成人紙尿褲(箱)" class="${INPUT}">`
          : `<p class="min-h-[48px] flex items-center font-bold">${esc(item.name)}<span class="ml-2 font-normal text-slate-600">（建立後不可改）</span></p>`}</div>
      <div class="grid grid-cols-2 gap-3">
        <div><label for="it-unit" class="block font-bold mb-1">單位</label>${unitPicker('it-unit', items, item?.unit || '')}</div>
        <div><label for="it-safety" class="block font-bold mb-1">${esc(t('stock.minimum'))}</label><input id="it-safety" type="number" inputmode="numeric" min="0" value="${esc(item?.safety_stock ?? 0)}" class="${INPUT}"></div>
      </div>
      <div><div class="flex flex-wrap items-end justify-between gap-2 mb-1"><label for="it-cat" class="font-bold">類型（品項多時依類型分組）</label>
          ${canTypes ? '<button type="button" onclick="App.openItemTypes()" class="min-h-[40px] px-2 rounded-lg text-sm font-semibold text-blue-800 underline hover:bg-blue-50">⚙️ 類型設定 ↗</button>' : ''}</div>
        <select id="it-cat" class="${INPUT}">
          <option value="" data-auto>${esc(autoLabel(guessCategory(item?.name || presetName, types)))}</option>
          ${types.map((x) => `<option value="${esc(x.name)}" ${item?.category === x.name ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
          ${item?.category && !types.some((x) => x.name === item.category) ? `<option value="${esc(item.category)}" selected>${esc(item.category)}</option>` : ''}
        </select></div>
      <div><label for="it-note" class="block font-bold mb-1">備註（選填）</label><input id="it-note" maxlength="60" value="${esc(item?.note || '')}" class="${INPUT}"></div>
      <div>
        <span class="block font-bold mb-1">品項圖片（同仁填單時看圖選品項）</span>
        <div class="flex flex-wrap items-center gap-3">
          <div id="it-img-preview" class="w-28 h-28 rounded-xl border-2 border-slate-300 bg-slate-50 overflow-hidden flex items-center justify-center text-3xl">
            ${item?.image ? `<img src="${esc(item.image)}" alt="目前圖片" class="w-full h-full object-cover">` : '<span aria-hidden="true">📦</span>'}
          </div>
          <div class="flex flex-col gap-2">
            <label class="min-h-[44px] px-3 rounded-xl border-2 border-blue-700 text-blue-800 font-semibold hover:bg-blue-50 inline-flex items-center cursor-pointer">
              📷 選擇照片<input id="it-img" type="file" accept="image/*" class="sr-only" onchange="App.pickItemImage(this)">
            </label>
            <button type="button" onclick="App.clearItemImage()" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">移除圖片</button>
          </div>
        </div>
        <p class="text-sm text-slate-600 mt-1">手機可以直接拍照；圖片會自動縮小後儲存。</p>
      </div>
      ${isNew ? '<p class="text-slate-600">新品項的庫存從 0 開始，建立後請用「進貨登記」入庫。</p>' : `
        <label class="inline-flex items-center gap-2 min-h-[44px]"><input id="it-active" type="checkbox" class="w-6 h-6 accent-blue-700" ${item.active ? 'checked' : ''}>啟用</label>`}
      ${modalFoot('儲存', 'bg-blue-700 hover:bg-blue-800')}
      ${isNew ? '' : `
        <div class="rounded-xl border-2 border-red-300 bg-red-50 p-3">
          <p class="font-bold text-red-900">刪除品項</p>
          <p class="text-sm text-red-900">刪除後這個倉庫就沒有「${esc(item.name)}」了（申請選項也會拿掉）。還有數量要先移轉或盤點成 0；以前的進出紀錄都會保留，之後可以恢復。</p>
          <button type="button" onclick="App.deleteThing('item', '${esc(item.id)}')" class="mt-2 min-h-[44px] px-3 rounded-xl border-2 border-red-600 bg-white text-red-700 font-bold hover:bg-red-100">🗑 刪除這個品項</button>
        </div>`}
    </form>`;
}

/** 圖片放大預覽；管理者可以在這裡直接更換或移除 */
export function imagePreviewModal(item, { canManage = false } = {}) {
  return `
    <div class="p-4" data-image-preview>
      <div class="flex items-center gap-3 mb-3">
        <h2 class="flex-1 text-xl font-extrabold">${esc(item.name)}</h2>
        <button onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <img src="${esc(item.image)}" alt="${esc(item.name)}" class="w-full max-h-[65vh] object-contain rounded-xl bg-slate-50">
      ${canManage ? `
        <div class="flex flex-wrap gap-2 mt-3">
          <label class="flex-1 min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold inline-flex items-center justify-center cursor-pointer">
            📷 更換圖片<input type="file" accept="image/*" class="sr-only" onchange="App.uploadItemImage('${esc(item.id)}', this)">
          </label>
          <button onclick="App.removeItemImage('${esc(item.id)}')" class="min-h-[48px] px-4 rounded-xl border-2 border-red-600 text-red-700 font-semibold hover:bg-red-50">移除圖片</button>
        </div>
        <p class="text-sm text-slate-600 mt-1">手機可以直接拍照；圖片會自動縮小後儲存。</p>` : ''}
    </div>`;
}

/**
 * 新增倉庫／倉庫設定
 * @param {object|null} wh
 * @param {{ users: object[], canBasic: boolean, canAccess: boolean, canCreateWorkflow: boolean }} opts
 */
export function warehouseModal(wh, { users = [], canBasic = false, canAccess = false, canCreateWorkflow = false, org = null, joinable = [], locations = [], presetLocation = '' }) {
  const isNew = !wh;
  const ICONS = ['📦', '🩺', '🔧', '✏️', '🧹', '🍽️', '🧺', '💊', '🛏️', '🖨️'];
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(isNew ? '＋ 新增倉庫' : `⚙️ 倉庫設定：${esc(wh.name)}`)}
      ${canBasic ? `
        <div class="grid sm:grid-cols-2 gap-3">
          <div><label for="wh-name" class="block font-bold mb-1">倉庫名稱</label><input id="wh-name" maxlength="12" value="${esc(wh?.name || '')}" placeholder="例：文具庫存" class="${INPUT}"></div>
          <div><label for="wh-loc" class="block font-bold mb-1">📍 地點（選填）</label><input id="wh-loc" maxlength="30" list="wh-loc-list" autocomplete="off" value="${esc(wh?.location || presetLocation)}" placeholder="例：行政大樓5樓" class="${INPUT}">
            <datalist id="wh-loc-list">${locations.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist></div>
        </div>
`
      : `<p class="rounded-xl bg-slate-50 border border-slate-300 p-3">${esc(wh.icon)} <b>${esc(wh.name)}</b>${wh.location ? `・📍 ${esc(wh.location)}` : ''}</p>`}
      ${canAccess ? accessPicker('wh-managers', wh?.managers || [], { users, org, legend: '誰可以管理', hint: '進貨、盤點、品項與圖片；流程中的「倉庫管理人員」就是他們，低於最低庫存時也會收到通知。' })
      : (isNew ? '<p class="text-sm text-slate-600">誰可以查看、管理，請系統管理員到「🔐 資料權限」設定。</p>' : '')}
      ${canBasic || canAccess ? advancedOptions(`wh-${wh?.id || 'new'}`, [
    canBasic && `圖示 ${wh?.icon || '📦'}`,
    canBasic && wh?.note && '有備註',
    canBasic && wh && !wh.active && '⏸ 已停用',
    canAccess && (wh?.viewers || []).length && `可以查看：${(wh.viewers || []).length} 個設定`,
  ].filter(Boolean), `<div class="space-y-4">
        ${canBasic ? `
        <div>
          <span class="block font-bold mb-1">圖示</span>
          <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="倉庫圖示">
            ${ICONS.map((ic, i) => `<label class="cursor-pointer"><input type="radio" name="wh-icon" value="${ic}" class="peer sr-only" ${(wh?.icon || '📦') === ic ? 'checked' : ''}>
              <span class="w-12 h-12 rounded-xl border-2 border-slate-300 text-2xl flex items-center justify-center peer-checked:border-blue-700 peer-checked:bg-blue-50 peer-focus-visible:ring-4 peer-focus-visible:ring-amber-400" aria-label="圖示 ${i + 1}">${ic}</span></label>`).join('')}
          </div>
        </div>
        <div><label for="wh-note" class="block font-bold mb-1">備註（選填）</label><input id="wh-note" maxlength="60" value="${esc(wh?.note || '')}" class="${INPUT}"></div>
        ${isNew ? '' : `<label class="flex items-center gap-3 min-h-[44px]"><input id="wh-active" type="checkbox" class="w-6 h-6 accent-blue-700" ${wh.active ? 'checked' : ''}>啟用中（停用前要先停用從這裡領的申請業務）</label>`}` : ''}
        ${canAccess ? accessPicker('wh-viewers', wh?.viewers || [], { users, org, legend: '誰可以查看', hint: '只能看數量與進出紀錄。可以管理的人本來就看得到。', allowEveryone: true }) : ''}
        ${!isNew && canBasic ? `
        <div class="rounded-xl border-2 border-red-300 bg-red-50 p-3">
          <p class="font-bold text-red-900">刪除倉庫</p>
          <p class="text-sm text-red-900">東西要先移轉出去或盤點成 0。從這裡領的申請業務會問你要不要一起刪除；刪除後可以在庫存頁最下面一起恢復。</p>
          <button type="button" onclick="App.deleteThing('warehouse', '${esc(wh.id)}')" class="mt-2 min-h-[44px] px-3 rounded-xl border-2 border-red-600 bg-white text-red-700 font-bold hover:bg-red-100">🗑 刪除這個倉庫</button>
        </div>` : ''}
      </div>`, { cls: '', hint: '圖示、備註、誰可以查看、停用或刪除' }) : ''}
      ${isNew && canCreateWorkflow ? `
        <fieldset class="rounded-xl border-2 border-blue-300 bg-blue-50 p-3 space-y-1">
          <legend class="px-1 font-bold">同仁怎麼申請這個倉庫的東西</legend>
          ${joinable.map((w, i) => `<label class="flex items-start gap-3 min-h-[44px] cursor-pointer">
            <input type="radio" name="wh-wf-mode" value="join:${esc(w.id)}" class="w-6 h-6 mt-0.5 accent-blue-700 shrink-0" ${i === 0 ? 'checked' : ''}>
            <span><b>加到現有的「${esc(w.icon || '')} ${esc(w.name)}」</b><span class="block text-sm text-slate-700">流程一樣就放一起：同仁在同一個業務選品項（依倉庫分組），扣帳交給品項所在倉庫的管理人員。</span></span>
          </label>`).join('')}
          <label class="flex items-start gap-3 min-h-[44px] cursor-pointer">
            <input type="radio" name="wh-wf-mode" value="new" class="w-6 h-6 mt-0.5 accent-blue-700 shrink-0" ${joinable.length ? '' : 'checked'}>
            <span><b>建立新的申請業務「○○領用」</b><span class="block text-sm text-slate-700">單位主管審核 → 倉庫管理人員扣帳；品項選項自動等於這個倉庫的品項。之後可在「⚙️ 流程設定」修改。</span></span>
          </label>
          <label class="flex items-start gap-3 min-h-[44px] cursor-pointer">
            <input type="radio" name="wh-wf-mode" value="none" class="w-6 h-6 mt-0.5 accent-blue-700 shrink-0">
            <span><b>先不要</b><span class="block text-sm text-slate-700">之後在庫存頁或「⚙️ 流程設定」再設定。</span></span>
          </label>
        </fieldset>` : ''}
      ${modalFoot(isNew ? '建立倉庫' : '儲存設定', 'bg-blue-700 hover:bg-blue-800')}
    </form>`;
}
