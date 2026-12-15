/** 📋 盤存表：⬇ 匯出（.ods／.csv）、📥 匯入（先比對、確定了才寫入） */
import { advancedOptions } from './page-help.js';
import { esc } from '../../shared/html.js';
import { rocMonthText, planHasWork, STOCKTAKE_TITLE_MAX } from '../../core/stocktake.js';

const INPUT = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const CHIP = 'inline-flex items-center gap-1 rounded-full border-2 px-3 py-0.5 text-sm font-bold whitespace-nowrap';

/**
 * @param {object} p
 * @param {'export'|'import'} p.tab
 * @param {{id, name, icon, canView, canManage}[]} p.warehouses 看得到的倉庫
 * @param {string[]} p.selected 要匯出的倉庫
 * @param {{value, label}[]} p.months
 * @param {string} p.month
 * @param {string} p.title
 * @param {string} p.format 'ods' | 'csv'
 */
export function stocktakeModal(p) {
  const canImport = p.warehouses.some((w) => w.canManage) || !!p.canAddWarehouse; // 剛架好還沒有倉庫：匯入時一起建
  const tabBtn = (id, label) => `<button type="button" role="tab" aria-selected="${p.tab === id}" onclick="App.stTab('${id}')"
    class="flex-1 min-h-[48px] px-4 rounded-xl font-bold border-2 ${p.tab === id ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300 hover:bg-slate-100'}">${label}</button>`;
  return `
    <div class="p-5 space-y-4" id="st-root">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">📋 盤存表</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <p class="text-slate-700">跟原本的試算表一樣：編號、名稱、單位、本月盤存、本月進庫、本月領用、本月餘存、備考（本月餘存 ＝ 盤存 ＋ 進庫 − 領用）。</p>
      ${canImport ? `<div role="tablist" class="flex gap-2">${tabBtn('export', '⬇ 匯出')}${tabBtn('import', '📥 匯入')}</div>` : ''}
      <div id="st-panel" class="space-y-4">${p.tab === 'import' && canImport ? importPanel({ hasWarehouses: p.warehouses.some((w) => w.canView) }) : exportPanel(p)}</div>
    </div>`;
}

function exportPanel({ warehouses, selected, months, month, title, format }) {
  const radio = (v, label, hint) => `
    <label class="flex-1 min-h-[52px] rounded-xl border-2 ${format === v ? 'border-blue-700 bg-blue-50' : 'border-slate-300 bg-white'} px-3 py-1 flex items-center gap-2 cursor-pointer">
      <input type="radio" name="st-format" value="${v}" ${format === v ? 'checked' : ''} onchange="App.stFormat('${v}')" class="w-5 h-5">
      <span><b>${label}</b><span class="block text-sm text-slate-600">${hint}</span></span></label>`;
  const views = warehouses.filter((w) => w.canView);
  return `
    <div><label for="st-month" class="block font-bold mb-1">月份</label>
      <select id="st-month" onchange="App.stRefresh()" class="${INPUT}">${months.map((m) => `<option value="${m.value}" ${m.value === month ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></div>
    ${views.length > 1 ? `
    <fieldset>
      <legend class="font-bold mb-1">倉庫 <span class="font-normal text-slate-600">（一個倉庫一張工作表）</span>
        <button type="button" onclick="App.stAll()" class="ml-2 underline font-semibold text-blue-800">${views.every((w) => selected.includes(w.id)) ? '只留目前的' : '全選'}</button></legend>
      <div class="flex flex-wrap gap-2">
        ${views.map((w) => `
          <label class="min-h-[48px] rounded-xl border-2 ${selected.includes(w.id) ? 'border-blue-700 bg-blue-50' : 'border-slate-300 bg-white'} px-3 flex items-center gap-2 cursor-pointer">
            <input type="checkbox" name="st-wh" value="${esc(w.id)}" ${selected.includes(w.id) ? 'checked' : ''} onchange="App.stRefresh()" class="w-5 h-5">
            <span aria-hidden="true">${esc(w.icon || '📦')}</span><span class="font-semibold">${esc(w.name)}</span></label>`).join('')}
      </div>
    </fieldset>` : ''}
    ${advancedOptions('stocktake', [`格式 .${format}`, title && `標題「${title}」`].filter(Boolean), `<div class="space-y-3">
      <div><span class="block font-bold mb-1">格式</span>
        <div class="flex gap-2">${radio('ods', '.ods', 'LibreOffice、Excel 都能開，有公式和框線')}${radio('csv', '.csv', '純文字')}</div></div>
      <div><label for="st-title" class="block font-bold mb-1">標題 <span class="font-normal text-slate-600">（印在表的最上面）</span></label>
        <input id="st-title" maxlength="${STOCKTAKE_TITLE_MAX}" value="${esc(title)}" placeholder="例：○○機關物品盤存表" class="${INPUT}"></div>
    </div>`, { cls: '' })}
    <div id="st-preview" aria-live="polite"><p class="text-slate-600">讀取中…</p></div>
    <p id="st-err" class="hidden text-red-700 font-semibold whitespace-pre-line" role="alert"></p>
    <div class="flex gap-3">
      <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">關閉</button>
      <button type="button" id="st-download" onclick="App.stDownload()" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">⬇ 下載盤存表</button>
    </div>`;
}

/** 匯出前的預覽：每個倉庫的合計，點開看每一列 */
export function stocktakePreview(sheets) {
  if (!sheets.length) return '<p class="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 font-semibold text-amber-900">請至少選一個倉庫</p>';
  const num = (n) => (n ? n : '<span class="text-slate-400">–</span>');
  return `<div class="space-y-2">${sheets.map((s) => `
    <details class="rounded-xl border-2 border-slate-200 bg-white">
      <summary class="cursor-pointer p-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <b>${esc(s.warehouseIcon || '📦')} ${esc(s.warehouseName)}</b>
        <span class="text-slate-600">《${esc(s.label)}》${s.rows.length} 項</span>
        <span class="text-slate-800">盤存 ${s.totals.opening}・進庫 ${s.totals.in}・領用 ${s.totals.out}・餘存 <b>${s.totals.closing}</b></span>
      </summary>
      <div class="max-h-72 overflow-auto border-t-2 border-slate-200">
        <table class="w-full text-sm">
          <thead class="sticky top-0 bg-slate-100"><tr>${['名稱', '單位', '盤存', '進庫', '領用', '餘存', '備考'].map((h, i) => `<th class="px-2 py-1 ${i > 1 && i < 6 ? 'text-right' : 'text-left'}">${h}</th>`).join('')}</tr></thead>
          <tbody>${s.rows.map((r) => `<tr class="border-t border-slate-200">
            <td class="px-2 py-1">${esc(r.name)}</td><td class="px-2 py-1">${esc(r.unit)}</td>
            <td class="px-2 py-1 text-right">${r.opening}</td><td class="px-2 py-1 text-right">${num(r.in)}</td><td class="px-2 py-1 text-right">${num(r.out)}</td>
            <td class="px-2 py-1 text-right font-bold">${r.closing}</td><td class="px-2 py-1 text-slate-700">${esc(r.note)}</td></tr>`).join('') || '<tr><td colspan="7" class="px-2 py-3 text-center text-slate-600">這個月沒有品項</td></tr>'}</tbody>
        </table>
      </div>
    </details>`).join('')}</div>`;
}

/**
 * 📥 庫存匯入範本（還沒有庫存、沒有盤存表的時候）：一張工作表＝一個倉庫（工作表名稱就是倉庫名稱）＋說明
 *   欄名用匯入認得的：名稱、單位、數量（＝本月餘存）、備考
 */
export function stocktakeTemplateSheets(warehouseName = '文具用品') {
  const sheet = String(warehouseName || '文具用品').replace(/[[\]*?:/\\]/g, '').slice(0, 31) || '文具用品';
  const help = [
    ['怎麼填', `一張工作表＝一個倉庫，工作表的名字就是倉庫名稱（現在是「${sheet}」，可以改）。要好幾個倉庫：複製這張工作表、改名字`],
    ['名稱', '必填：品項名稱，例如 原子筆（藍）、A4 影印紙'],
    ['單位', '例如 支、盒、包、箱'],
    ['數量', '現在實際有多少；沒填數量的那一列會略過'],
    ['備考', '選填'],
    ['', ''],
    ['已經有 Excel 清單？', '不用照這個範本：只要有「名稱」（或品名）和「數量」（或本月餘存、結存）這兩欄，直接匯入就認得；原本的盤存表也可以'],
    ['匯入', '📦 庫存 →「📥 從 Excel 匯入」→ 選這個檔案 → 先看比對結果（會新增哪些倉庫、品項）→ 按「確定匯入」才寫入'],
  ];
  return [
    { name: sheet, title: '庫存匯入', noTitle: true, onlyColumns: true, headers: ['名稱', '單位', '數量', '備考'], rows: [], widths: ['6cm', '2cm', '2.5cm', '5cm'] },
    { name: '說明', title: '怎麼填', headers: ['項目', '說明'], rows: help, widths: ['4cm', '18cm'] },
  ];
}

function importPanel({ hasWarehouses = true } = {}) {
  return `
    <label for="st-file" id="st-drop" class="block rounded-2xl border-2 border-dashed border-blue-500 bg-blue-50 p-5 text-center cursor-pointer hover:bg-blue-100"
      ondragover="event.preventDefault(); this.classList.add('ring-4')" ondragleave="this.classList.remove('ring-4')" ondrop="App.stDrop(event)">
      <span class="text-4xl" aria-hidden="true">📥</span>
      <span class="block font-bold text-lg text-blue-900">選擇 Excel 檔案（盤存表、庫存清單）</span>
      <span class="block text-slate-700">.ods、.xlsx、.csv（電腦上也可以把檔案拖到這裡）</span>
      <input id="st-file" type="file" accept=".ods,.xlsx,.csv,.tsv,.txt,.numbers" class="sr-only" onchange="App.stPickFile(this)">
    </label>
    <p class="text-sm text-slate-700">原本的盤存表、自己的 Excel 清單都可以：要有「名稱」（或品名）和「數量」（或本月餘存）欄，單位、備考選填；一張工作表＝一個倉庫。<b>數量會當成現在的實際數量</b>：跟系統不一樣的記成盤點調整、表上的新品名直接新增品項${hasWarehouses ? '' : '、還沒有的倉庫一起建立'}。先看比對結果，按「確定匯入」才寫入。</p>
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <span class="text-slate-700">沒有檔案？</span>
      <button type="button" onclick="App.stTemplate()" class="min-h-[44px] px-3 rounded-xl border-2 border-green-700 bg-white text-green-800 font-bold hover:bg-green-50">⬇ 下載空白範本（Excel）</button>
      ${hasWarehouses ? '<button type="button" onclick="App.stTab(\'export\')" class="min-h-[44px] px-2 underline font-semibold text-blue-800">或先匯出現在的一份來填</button>' : ''}
    </div>
    <div id="st-import" class="space-y-3" aria-live="polite"></div>`;
}

const listBox = (title, open, cls, inner) => `
  <details ${open ? 'open' : ''} class="rounded-xl border-2 ${cls}">
    <summary class="cursor-pointer px-3 py-2 font-bold">${title}</summary>
    <div class="border-t-2 ${cls} max-h-64 overflow-auto">${inner}</div>
  </details>`;
const tableOf = (heads, rows) => `<table class="w-full text-sm bg-white"><thead class="sticky top-0 bg-slate-100"><tr>${heads.map((h) => `<th class="px-2 py-1 text-left">${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r) => `<tr class="border-t border-slate-200">${r.map((c) => `<td class="px-2 py-1 align-top">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

/** 一張表的比對結果 */
function planHtml(t, { sharedNotice = '' } = {}) {
  if (!t.target) return '<p class="text-slate-600">不匯入這張表</p>';
  if (t.loading) return '<p class="text-slate-600">比對中…</p>';
  if (t.error) return `<p class="rounded-xl border-2 border-red-400 bg-red-50 p-3 font-semibold text-red-800" role="alert">⚠ ${esc(t.error)}</p>`;
  const p = t.plan;
  if (!p) return '';
  const qty = p.change.filter((c) => c.diff);
  const info = p.change.filter((c) => c.unitFrom !== undefined || c.note !== undefined);
  const problems = [...p.errors, ...t.skipped];
  const diff = (n) => `<b class="${n > 0 ? 'text-green-800' : 'text-red-800'}">${n > 0 ? '+' : '−'}${Math.abs(n)}</b>`;
  return `
    ${p.monthNotice && p.monthNotice !== sharedNotice ? `<p class="rounded-xl border-2 border-amber-400 bg-amber-50 p-2 text-amber-900">📅 ${esc(p.monthNotice)}</p>` : ''}
    <div class="flex flex-wrap gap-2">
      ${p.create.length ? `<span class="${CHIP} border-green-600 bg-green-50 text-green-900">＋ 新增 ${p.create.length} 個品項</span>` : ''}
      ${qty.length ? `<span class="${CHIP} border-purple-600 bg-purple-50 text-purple-900">± 數量不同 ${qty.length} 個</span>` : ''}
      ${info.length ? `<span class="${CHIP} border-blue-600 bg-blue-50 text-blue-900">✎ 單位／備考更新 ${info.length} 個</span>` : ''}
      ${p.same ? `<span class="${CHIP} border-slate-400 bg-white text-slate-800">✓ 一樣 ${p.same} 個</span>` : ''}
      ${problems.length ? `<span class="${CHIP} border-red-600 bg-red-50 text-red-800">⚠ 略過 ${problems.length} 列</span>` : ''}
    </div>
    ${planHasWork(p) ? '' : '<p class="font-semibold text-green-800">✓ 表上的數字跟系統一樣，沒有要改的</p>'}
    ${p.warnings.map((w) => `<p class="rounded-xl border-2 border-amber-400 bg-amber-50 p-2 text-amber-900">⚠ ${esc(w)}</p>`).join('')}
    ${problems.length ? listBox(`⚠ 略過的列（${problems.length}）`, true, 'border-red-300', tableOf(['列', '名稱', '原因'], problems.map((e) => [e.line ? `第 ${e.line} 列` : '', esc(e.name), esc(e.message)]))) : ''}
    ${qty.length ? listBox(`± 數量不同（${qty.length}）：改成表上的數字`, qty.length <= 15, 'border-purple-300', tableOf(['名稱', '系統', '表上', '差額'], qty.map((c) => [esc(c.name), `${c.stock} ${esc(c.unit)}`, `<b>${c.count}</b>`, diff(c.diff)]))) : ''}
    ${p.create.length ? listBox(`＋ 新增品項（${p.create.length}）`, p.create.length <= 15, 'border-green-300', tableOf(['名稱', '單位', '數量', '備考'], p.create.map((c) => [esc(c.name), esc(c.unit), String(c.count), esc(c.note)]))) : ''}
    ${info.length ? listBox(`✎ 單位／備考更新（${info.length}）`, false, 'border-blue-300', tableOf(['名稱', '改成'], info.map((c) => [esc(c.name), [
      c.unitFrom !== undefined ? `單位 ${esc(c.unitFrom)} → <b>${esc(c.unit)}</b>` : '',
      c.note !== undefined ? `備考 ${c.noteFrom ? `「${esc(c.noteFrom)}」` : '（空白）'} → <b>「${esc(c.note)}」</b>` : '',
    ].filter(Boolean).join('<br>')]))) : ''}
    ${p.missing.length ? listBox(`系統有、表上沒有（${p.missing.length}）：不會動`, false, 'border-slate-300', tableOf(['名稱', '目前'], p.missing.map((m) => [esc(m.name), `${m.stock} ${esc(m.unit)}`]))) : ''}`;
}

/**
 * 匯入：讀到的每一張表、要匯到哪個倉庫、比對結果
 * @param {{ fileName, tables: {sheet, title, label, month, rows, skipped, target, plan, loading, error}[] }} st
 * @param {{id, name, icon}[]} manageable 能管理的倉庫
 * @param {boolean} canAddWarehouse 可以新增倉庫（給「＋ 新增倉庫」連結）
 */
export function stocktakeImportBody(st, manageable, { canAddWarehouse = false } = {}) {
  if (st.error) return `<p class="rounded-xl border-2 border-red-400 bg-red-50 p-3 font-semibold text-red-800" role="alert">⚠ ${esc(st.error)}</p>`;
  if (st.loading) return '<p class="text-slate-600">讀取檔案中…</p>';
  if (!st.tables) return '';
  if (!st.tables.length) {
    return `<p class="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-amber-900">「${esc(st.fileName)}」裡找不到盤存表：要有一列表頭寫「名稱」和「本月餘存」（或「數量」）。</p>`;
  }
  const used = st.tables.map((t) => t.target).filter(Boolean);
  const dup = used.find((id, i) => used.indexOf(id) !== i);
  const ready = st.tables.filter((t) => t.target && t.plan && !t.error);
  const work = ready.filter((t) => planHasWork(t.plan));
  const busy = st.tables.some((t) => t.target && t.loading);
  const total = (k) => ready.reduce((n, t) => n + (k === 'qty' ? t.plan.change.filter((c) => c.diff).length : k === 'info' ? t.plan.change.filter((c) => c.unitFrom !== undefined || c.note !== undefined).length : t.plan.create.length), 0);
  // 每張表的月份提醒都一樣 → 只在上面講一次
  const notices = [...new Set(st.tables.filter((t) => t.target && t.plan).map((t) => t.plan.monthNotice || ''))];
  const sharedNotice = st.tables.filter((t) => t.target && t.plan).length > 1 && notices.length === 1 ? notices[0] : '';
  const tables = st.tables.map((t, i) => `
    <section class="rounded-2xl border-2 ${t.target ? 'border-slate-300' : 'border-dashed border-slate-300 opacity-80'} bg-white p-3 space-y-2" aria-label="${esc(t.sheet)}">
      <div class="flex flex-wrap items-baseline gap-x-2">
        <h3 class="font-extrabold">📄 ${esc(t.sheet)}${t.label && !t.sheet.includes(t.label) ? `《${esc(t.label)}》` : ''}</h3>
        <span class="text-slate-600">${t.month ? `${esc(rocMonthText(t.month))}・` : ''}${t.rows.length} 個品項</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label for="st-to-${i}" class="font-bold">匯入到</label>
        <select id="st-to-${i}" onchange="App.stTarget(${i}, this.value)" class="min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white font-semibold">
          ${manageable.map((w) => `<option value="${esc(w.id)}" ${w.id === t.target ? 'selected' : ''}>${esc(w.icon || '📦')} ${esc(w.name)}</option>`).join('')}
          ${canAddWarehouse ? `<option value="new:${i}" ${t.target === `new:${i}` ? 'selected' : ''}>＋ 新增倉庫「${esc(t.newName || '')}」</option>` : ''}
          <option value="" ${t.target ? '' : 'selected'}>（不匯入）</option>
        </select>
        ${t.target === `new:${i}` ? `<label for="st-new-${i}" class="font-bold">倉庫名稱</label>
        <input id="st-new-${i}" value="${esc(t.newName || '')}" maxlength="20" onchange="App.stNewName(${i}, this.value)" class="min-h-[48px] w-48 rounded-xl border-2 border-slate-400 px-3 bg-white font-semibold">
        <span class="text-sm text-green-800">按「確定匯入」時一起建立</span>` : ''}
      </div>
      ${planHtml(t, { sharedNotice })}
    </section>`).join('');
  return `
    <p class="font-semibold">「${esc(st.fileName)}」：${st.tables.length} 張表
      ${canAddWarehouse ? '<span class="font-normal text-slate-700">・要匯到新的倉庫？</span><button type="button" onclick="App.openWarehouseForm()" class="underline font-semibold text-blue-800">＋ 新增倉庫</button>' : ''}</p>
    ${sharedNotice ? `<p class="rounded-xl border-2 border-amber-400 bg-amber-50 p-2 text-amber-900">📅 ${esc(sharedNotice)}</p>` : ''}
    ${tables}
    ${dup ? '<p class="rounded-xl border-2 border-red-400 bg-red-50 p-3 font-semibold text-red-800" role="alert">⚠ 兩張表匯到同一個倉庫，請改掉其中一張</p>' : ''}
    <p id="st-err" class="hidden text-red-700 font-semibold whitespace-pre-line" role="alert"></p>
    <div class="sticky bottom-0 bg-white pt-2 pb-1 space-y-2">
      ${ready.length && !dup ? `<p class="text-slate-800">${work.length
        ? `會寫入 ${work.map((t) => esc(t.target.startsWith('new:') ? `${t.newName}（新倉庫）` : manageable.find((w) => w.id === t.target)?.name || '')).join('、')}：${[total('create') && `新增 ${total('create')} 個品項`, total('qty') && `調整 ${total('qty')} 個數量`, total('info') && `更新 ${total('info')} 個單位／備考`].filter(Boolean).join('、')}`
        : '沒有要改的數字；確定匯入會記下表的標題、類別和品項順序，下次匯出跟這張表一樣'}</p>` : ''}
      <div class="flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="button" id="st-apply" onclick="App.stApply()" ${ready.length && !dup && !busy ? '' : 'disabled'}
          class="flex-[2] min-h-[52px] rounded-xl bg-purple-700 hover:bg-purple-800 disabled:bg-slate-300 disabled:text-slate-600 text-white text-lg font-bold">✓ 確定匯入</button>
      </div>
    </div>`;
}
