/**
 * 📊 報表：📦 領用統計／📉 庫存概況／📝 申請統計
 *   - 上面選期間、倉庫、單位；三個分頁共用
 *   - 領用統計可以切「依單位」「依品項」（跟資料夾檢視一樣，一個按鈕切換）
 *   - 有「匯出報表」權限：⬇ 匯出（.ods 一個分頁一張工作表；.csv）
 *   - 看得到什麼由後端決定（report.view 全部；不然只有看得到的倉庫、自己管的單位、看得到全部單據的業務）
 */
import { esc } from '../../shared/html.js';
import { fold } from '../../shared/search.js';
import { typeIcon } from './item-types.js';
import { GROUP_FROM, shouldGroup, groupBy, itemCategory } from '../../domain/item-groups.js';

const INPUT = 'min-h-[44px] rounded-xl border-2 border-slate-400 px-3 bg-white';
export const REPORT_PERIODS = [
  { key: 'month', label: '本月' },
  { key: 'last', label: '上個月' },
  { key: '3m', label: '最近 3 個月' },
  { key: 'year', label: '今年' },
  { key: 'custom', label: '自訂日期' },
];
export const REPORT_TABS = [
  { key: 'consumption', label: '📦 領用統計' },
  { key: 'stock', label: '📉 庫存概況' },
  { key: 'records', label: '📝 申請統計' },
];
const STATUS_TAG = {
  short: ['bg-red-100 text-red-900 border-red-600', '申請量超過庫存'],
  empty: ['bg-red-100 text-red-900 border-red-600', '已無可領'],
  low: ['bg-amber-100 text-amber-900 border-amber-500', '低於最低庫存'],
  ok: ['bg-green-100 text-green-900 border-green-600', '充足'],
};

/** 期間 → 日期（YYYY-MM-DD，本地時間） */
export function reportRange(f, now = new Date()) {
  const d = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const y = now.getFullYear();
  const m = now.getMonth();
  if (f.period === 'custom') return { from: f.from || '', to: f.to || '' };
  if (f.period === 'last') return { from: d(new Date(y, m - 1, 1)), to: d(new Date(y, m, 0)) };
  if (f.period === '3m') return { from: d(new Date(y, m - 2, 1)), to: '' };
  if (f.period === 'year') return { from: d(new Date(y, 0, 1)), to: '' };
  return { from: d(new Date(y, m, 1)), to: '' };
}

const rangeText = (r) => (r.from && r.to ? `${r.from} ～ ${r.to}` : r.from ? `${r.from} 起` : r.to ? `到 ${r.to}` : '全部');
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('zh-TW'));

/** 匯出：一個分頁一張工作表 */
export function reportSheets(data, f) {
  const r = reportRange(f);
  const sheets = [];
  const c = data?.consumption;
  if (c) {
    sheets.push({
      name: '領用統計（依單位）', title: `領用統計（依單位）${rangeText(r)}`,
      headers: ['單位', '品項', '倉庫', '數量', '單位(量詞)', '次數'], widths: ['3.5cm', '6cm', '3.5cm', '2cm', '2cm', '2cm'],
      rows: c.byUnit.flatMap((u) => u.items.map((i) => [u.unitName, i.name, i.warehouseName, i.qty, i.unit, i.times])),
    });
    sheets.push({
      name: '領用統計（依品項）', title: `領用統計（依品項）${rangeText(r)}`,
      headers: ['品項', '倉庫', '總數量', '單位(量詞)', '各單位'], widths: ['6cm', '3.5cm', '2cm', '2cm', '10cm'],
      rows: c.byItem.map((i) => [i.name, i.warehouseName, i.qty, i.unit, i.units.map((u) => `${u.unitName} ${u.qty}`).join('、')]),
    });
  }
  if (data?.stock) {
    sheets.push({
      name: '庫存概況', title: `庫存概況（${new Date().toLocaleDateString('zh-TW')}）`,
      headers: ['品項', '倉庫', '分類', '狀態', '剩餘可領', '帳上', '已申請未領', '補貨中', '最低庫存', '近90天用量', '每月約用', '預估還能用(天)', '最後進貨', '單位(量詞)'],
      widths: ['6cm', '3.5cm', '3cm', '3cm', '2cm', '2cm', '2.4cm', '2cm', '2cm', '2.4cm', '2cm', '3cm', '2.6cm', '2cm'],
      rows: data.stock.rows.map((s) => [s.name, s.warehouseName, itemCategory(s), STATUS_TAG[s.status][1], s.available, s.stock, s.reserved, s.onOrder || 0, s.safety, s.out90, s.perMonth, s.daysLeft ?? '', s.lastIn, s.unit]),
    });
  }
  if (data?.records) {
    sheets.push({
      name: '申請統計', title: `申請統計 ${rangeText(r)}`,
      headers: ['業務', '總數', '待處理', '進行中', '退回補正', '已歸檔', '已駁回', '已撤回', '已作廢', '平均幾天辦完'], widths: ['6cm', '2cm', '2cm', '2cm', '2cm', '2cm', '2cm', '2cm', '2cm', '3cm'],
      rows: data.records.rows.map((w) => [w.name, w.total, w.PENDING, w.IN_PROGRESS, w.RETURNED, w.COMPLETED, w.REJECTED, w.WITHDRAWN, w.VOIDED || 0, w.avgDays ?? '']),
    });
  }
  return sheets;
}

function consumptionHtml(c, f) {
  if (!c.lines) return '<p class="rounded-xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">這段期間還沒有領用出庫（確認領到、扣了庫存才算）。</p>';
  const toggle = `<div class="inline-flex rounded-xl border-2 border-slate-300 bg-white p-1" role="group" aria-label="怎麼分">
      ${[['unit', '🏢 依單位'], ['item', '📦 依品項']].map(([k, l]) => `<button type="button" onclick="App.reportSet('group', '${k}')" aria-pressed="${f.group === k}"
        class="min-h-[40px] px-3 rounded-lg font-semibold ${f.group === k ? 'bg-slate-800 text-white' : 'hover:bg-slate-100'}">${l}</button>`).join('')}
    </div>`;
  const head = `<div class="flex flex-wrap items-center gap-3"><p class="flex-1 text-slate-700">${c.records} 張單、${c.lines} 筆出庫</p>${toggle}</div>`;
  if (f.group === 'item') {
    return `${head}
      <div class="overflow-x-auto rounded-2xl border-2 border-slate-200 bg-white">
        <table class="w-full">
          <thead class="bg-slate-50 text-left text-sm text-slate-600"><tr><th class="px-3 py-2">品項</th><th class="px-3 py-2 text-right">總數量</th><th class="px-3 py-2">各單位</th></tr></thead>
          <tbody>${c.byItem.map((i) => `<tr class="border-t border-slate-200">
            <td class="px-3 py-2"><b>${esc(i.name)}</b><span class="block text-sm text-slate-600">${esc(i.warehouseName)}</span></td>
            <td class="px-3 py-2 text-right whitespace-nowrap"><b>${num(i.qty)}</b> ${esc(i.unit)}</td>
            <td class="px-3 py-2">${i.units.map((u) => `<span class="inline-block mr-1 mb-1 rounded-full border border-slate-300 bg-slate-50 px-2 text-sm">${esc(u.unitName)} <b>${num(u.qty)}</b></span>`).join('')}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>`;
  }
  return `${head}
    <div class="space-y-2">${c.byUnit.map((u, k) => `
      <details data-rp-unit="${esc(u.unitId || '-')}" class="group rounded-2xl border-2 border-slate-200 bg-white" ${c.byUnit.length <= 3 || k === 0 ? 'open' : ''}>
        <summary class="flex items-center gap-2 cursor-pointer list-none p-3 min-h-[52px]">
          <span class="flex-1 font-extrabold">🏢 ${esc(u.unitName)}</span>
          <span class="text-sm text-slate-600">${u.records} 張單・${u.items.length} 樣</span>
          <span class="text-blue-800 font-semibold"><span class="group-open:hidden">展開 ▾</span><span class="hidden group-open:inline">收起 ▴</span></span>
        </summary>
        <div class="px-3 pb-3 overflow-x-auto">
          <table class="w-full">
            <thead class="text-left text-sm text-slate-600"><tr><th class="py-1">品項</th><th class="py-1">倉庫</th><th class="py-1 text-right">數量</th><th class="py-1 text-right">次數</th></tr></thead>
            <tbody>${u.items.map((i) => `<tr class="border-t border-slate-100"><td class="py-1.5 font-semibold">${esc(i.name)}</td><td class="py-1.5 text-sm text-slate-600">${esc(i.warehouseName)}</td>
              <td class="py-1.5 text-right whitespace-nowrap"><b>${num(i.qty)}</b> ${esc(i.unit)}</td><td class="py-1.5 text-right text-slate-600">${i.times}</td></tr>`).join('')}</tbody>
          </table>
        </div>
      </details>`).join('')}
    </div>`;
}

function stockHtml(s, { canRestock = false } = {}) {
  if (!s?.rows.length) return '<p class="rounded-xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">沒有品項。</p>';
  const tag = (k) => `<span class="whitespace-nowrap rounded-full border px-2 text-sm font-semibold ${STATUS_TAG[k][0]}">${STATUS_TAG[k][1]}</span>`;
  const days = (r) => (r.daysLeft == null ? '<span class="text-slate-500">最近沒人領</span>' : r.daysLeft <= 14 ? `<b class="text-red-800">約 ${r.daysLeft} 天</b>` : `約 ${r.daysLeft} 天`);
  return `
    <div class="flex flex-wrap items-center gap-2">
      <span class="rounded-full border-2 border-red-500 bg-red-50 px-3 py-1 font-bold text-red-900">缺貨 ${s.counts.empty}</span>
      <span class="rounded-full border-2 border-amber-500 bg-amber-50 px-3 py-1 font-bold text-amber-900">低於最低庫存 ${s.counts.low}</span>
      <span class="text-slate-600">共 ${s.counts.total} 項；「預估還能用」用最近 90 天的領用量估算</span>
      ${canRestock && (s.counts.empty + s.counts.low) ? '<button type="button" onclick="App.openRestock()" class="ml-auto min-h-[44px] px-3 rounded-xl border-2 border-blue-700 bg-blue-700 text-white font-bold hover:bg-blue-800">🛒 補貨清單 ↗</button>' : ''}
    </div>
    <div class="hidden md:block overflow-x-auto rounded-2xl border-2 border-slate-200 bg-white">
      <table class="w-full">
        <thead class="bg-slate-50 text-left text-sm text-slate-600"><tr>
          <th class="px-3 py-2">品項</th><th class="px-3 py-2">狀態</th><th class="px-3 py-2 text-right">剩餘可領</th><th class="px-3 py-2 text-right">最低庫存</th>
          <th class="px-3 py-2 text-right">近 90 天用量</th><th class="px-3 py-2 text-right">每月約用</th><th class="px-3 py-2">預估還能用</th><th class="px-3 py-2">最後進貨</th></tr></thead>
        <tbody>${s.rows.map((r) => `<tr class="border-t border-slate-200">
          <td class="px-3 py-2"><b>${esc(r.name)}</b><span class="block text-sm text-slate-600">${esc(r.warehouseName)}・📂 ${esc(itemCategory(r))}</span></td>
          <td class="px-3 py-2">${tag(r.status)}</td>
          <td class="px-3 py-2 text-right whitespace-nowrap"><b>${num(r.available)}</b> ${esc(r.unit)}${r.reserved ? `<span class="block text-xs text-slate-500">帳上 ${num(r.stock)}、已申請 ${num(r.reserved)}</span>` : ''}${r.onOrder ? `<span class="block text-xs font-semibold text-blue-900">🛒 補貨中 ${num(r.onOrder)}</span>` : ''}</td>
          <td class="px-3 py-2 text-right">${r.safety ? num(r.safety) : '—'}</td>
          <td class="px-3 py-2 text-right">${num(r.out90)}</td>
          <td class="px-3 py-2 text-right">${r.perMonth ? num(r.perMonth) : '—'}</td>
          <td class="px-3 py-2 whitespace-nowrap">${days(r)}</td>
          <td class="px-3 py-2 text-sm text-slate-600 whitespace-nowrap">${esc(r.lastIn || '—')}</td>
        </tr>`).join('')}</tbody>
      </table>
    </div>
    <div class="md:hidden space-y-2">${s.rows.map((r) => `
      <div class="rounded-xl border-2 border-slate-200 bg-white p-2">
        <div class="flex items-start gap-2"><b class="flex-1">${esc(r.name)}</b>${tag(r.status)}</div>
        <div class="text-sm text-slate-600">${esc(r.warehouseName)}・最低 ${r.safety ? num(r.safety) : '—'}・最後進貨 ${esc(r.lastIn || '—')}</div>
        <div>剩餘可領 <b>${num(r.available)}</b> ${esc(r.unit)}・每月約用 ${r.perMonth ? num(r.perMonth) : '—'}・${days(r)}</div>
        ${r.onOrder ? `<div class="text-sm font-semibold text-blue-900">🛒 補貨中 ${num(r.onOrder)} ${esc(r.unit)}</div>` : ''}
      </div>`).join('')}
    </div>`;
}

function recordsHtml(rs) {
  if (!rs?.total) return '<p class="rounded-xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">這段期間沒有申請。</p>';
  const cols = [['PENDING', '待處理'], ['IN_PROGRESS', '進行中'], ['RETURNED', '退回補正'], ['COMPLETED', '已歸檔'], ['REJECTED', '已駁回'], ['WITHDRAWN', '已撤回'], ['VOIDED', '已作廢']];
  return `
    <p class="text-slate-700">共 ${rs.total} 張</p>
    <div class="overflow-x-auto rounded-2xl border-2 border-slate-200 bg-white">
      <table class="w-full">
        <thead class="bg-slate-50 text-left text-sm text-slate-600"><tr><th class="px-3 py-2">業務</th><th class="px-3 py-2 text-right">總數</th>
          ${cols.map(([, l]) => `<th class="px-3 py-2 text-right whitespace-nowrap">${l}</th>`).join('')}<th class="px-3 py-2 text-right whitespace-nowrap">平均幾天辦完</th></tr></thead>
        <tbody>${rs.rows.map((w) => `<tr class="border-t border-slate-200">
          <td class="px-3 py-2"><button type="button" onclick="App.openHistoryFor('${esc(w.workflowId)}')" class="font-semibold text-blue-900 hover:underline text-left" title="看這個業務的單據">${esc(w.icon)} ${esc(w.name)} ↗</button></td>
          <td class="px-3 py-2 text-right font-bold">${w.total}</td>
          ${cols.map(([k]) => `<td class="px-3 py-2 text-right ${w[k] ? '' : 'text-slate-400'}">${w[k] || 0}</td>`).join('')}
          <td class="px-3 py-2 text-right">${w.avgDays == null ? '—' : `${w.avgDays} 天`}</td>
        </tr>`).join('')}</tbody>
      </table>
    </div>
    <h3 class="font-extrabold pt-2">🏢 各單位申請張數</h3>
    <div class="flex flex-wrap gap-2">${rs.byUnit.map((u) => `<span class="rounded-full border-2 border-slate-300 bg-white px-3 py-1">${esc(u.unitName)} <b>${u.total}</b></span>`).join('')}</div>`;
}

/**
 * @param {{ data: object, f: { tab, period, from, to, warehouseId, unitId, group }, canExport: boolean, canRestock: boolean }} p
 */
export function reportsView({ data, f, canExport = false, canRestock = false }) {
  const sc = data.scope;
  const tabs = REPORT_TABS.filter((t) => (t.key === 'stock' ? !!data.stock : t.key === 'records' ? !!data.records : true));
  const tab = tabs.some((t) => t.key === f.tab) ? f.tab : tabs[0].key;
  const r = reportRange(f);
  const sel = (id, label, key, opts, value, extra = '') => `<label for="${id}" class="sr-only">${label}</label>
    <select id="${id}" onchange="App.reportSet('${key}', this.value)" class="${INPUT} ${extra}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${value === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  return `
    <div class="space-y-3">
      <div>
        <h2 class="text-xl font-extrabold">📊 報表</h2>
        <p class="text-slate-700">${sc.all ? '全部倉庫、全部單位、全部業務。' : `你看得到：${[sc.warehouses.length && `倉庫 ${sc.warehouses.map((w) => w.name).join('、')}`, sc.units.length && `單位 ${sc.units.map((u) => u.name).join('、')}`].filter(Boolean).join('；') || '自己看得到全部單據的業務'}（要看全部，需要「看全部報表」權限）。`}</p>
      </div>
      <div class="flex flex-wrap gap-2" role="tablist">${tabs.map((t) => `<button type="button" role="tab" aria-selected="${tab === t.key}" onclick="App.reportSet('tab', '${t.key}')"
        class="min-h-[48px] px-4 rounded-xl border-2 font-bold ${tab === t.key ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 bg-white hover:bg-slate-50'}">${t.label}</button>`).join('')}</div>
      <div class="rounded-2xl border-2 border-slate-200 bg-white p-3 flex flex-wrap items-center gap-2">
        ${tab === 'stock' ? '<span class="font-semibold text-slate-700">現在的庫存</span>' : `
          ${sel('rp-period', '期間', 'period', REPORT_PERIODS.map((p) => [p.key, p.label]), f.period)}
          ${f.period === 'custom' ? `
            <label class="flex items-center gap-1">從 <input type="date" value="${esc(f.from)}" onchange="App.reportSet('from', this.value)" class="${INPUT}"></label>
            <label class="flex items-center gap-1">到 <input type="date" value="${esc(f.to)}" onchange="App.reportSet('to', this.value)" class="${INPUT}"></label>` : `<span class="text-sm text-slate-600">${esc(rangeText(r))}</span>`}`}
        ${tab !== 'records' && sc.warehouses.length > 1 ? sel('rp-wh', '倉庫', 'warehouseId', [['', '📦 全部倉庫'], ...sc.warehouses.map((w) => [w.id, `${w.icon} ${w.name}`])], f.warehouseId) : ''}
        ${tab !== 'stock' && sc.units.length ? sel('rp-unit', '單位', 'unitId', [['', '🏢 全部單位'], ...sc.units.map((u) => [u.id, u.name]), ...(sc.all ? [['-', '（沒有單位）']] : [])], f.unitId) : ''}
        ${canExport ? `<span class="ml-auto flex gap-2">
          <button type="button" onclick="App.reportExport('ods')" class="min-h-[44px] px-3 rounded-xl border-2 border-green-700 bg-white font-bold text-green-900 hover:bg-green-50">⬇ 匯出 Excel</button>
          <button type="button" onclick="App.reportExport('csv')" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-50">CSV</button></span>` : ''}
      </div>
      <div class="space-y-3">
        ${tab === 'consumption' ? consumptionHtml(data.consumption, f) : tab === 'stock' ? stockHtml(data.stock, { canRestock }) : recordsHtml(data.records)}
      </div>
    </div>`;
}

/**
 * 🛒 補貨清單：低於最低庫存（或已經沒有）的品項，勾好、改數量，一鍵帶入「補貨申請」
 * @param {{ wh: {id, name, icon}, rows: object[], flows: {id, name, icon}[], canDirect: boolean, canSetup: boolean, showAll: boolean }} p
 *   flows：可以用的補貨業務（連到這個倉庫、自己可以發起）；canDirect：可以直接登記進貨（倉庫管理人員）
 */
export function restockModal({ wh, rows, flows, canDirect = false, canSetup = false, showAll = false }) {
  const catOf = (r) => itemCategory(r);
  const need = rows.filter((r) => r.status !== 'ok');
  const list = showAll ? rows : need;
  const tag = (k) => `<span class="whitespace-nowrap rounded-full border px-2 text-sm font-semibold ${STATUS_TAG[k][0]}">${STATUS_TAG[k][1]}</span>`;
  const row = (r) => `
    <li data-rs-row data-item="${esc(r.name)}" data-pick="${esc(fold(`${r.name} ${catOf(r)}`))}" class="flex flex-wrap items-center gap-2 py-2 border-t border-slate-200 first:border-t-0">
      <label class="flex items-center gap-2 flex-1 min-w-[200px] cursor-pointer">
        <input type="checkbox" data-rs-on class="w-6 h-6 shrink-0" ${r.suggest > 0 && r.status !== 'ok' && (r.safety > 0 || r.perMonth > 0) ? 'checked' : ''} onchange="App.restockCount()">
        <span class="min-w-0"><b>${esc(r.name)}</b> ${tag(r.status)}
          <span class="block text-sm text-slate-600">剩餘可領 ${num(r.available)}・最低 ${r.safety ? num(r.safety) : '—'}・每月約用 ${r.perMonth ? num(r.perMonth) : '—'}${r.daysLeft != null ? `・約 ${r.daysLeft} 天` : ''}</span>
          ${r.onOrder ? `<span class="block text-sm font-semibold text-blue-900">🛒 已在補貨單上 ${num(r.onOrder)} ${esc(r.unit)}（${r.orderIds.map(esc).join('、')}）</span>` : ''}
        </span>
      </label>
      <label class="flex items-center gap-1 ml-8 sm:ml-0">補
        <input type="number" inputmode="numeric" min="1" max="99999" value="${Math.max(r.suggest, 1)}" data-rs-qty oninput="App.restockCount()"
          class="w-24 min-h-[44px] rounded-xl border-2 border-slate-400 px-2 text-right text-lg font-bold" aria-label="${esc(r.name)} 補多少">
        <span class="w-10">${esc(r.unit)}</span></label>
    </li>`;
  const flowBtn = flows.length
    ? flows.map((f) => `<button type="button" data-rs-go onclick="App.restockGo('${esc(f.id)}')" class="flex-1 min-h-[52px] px-4 rounded-xl bg-blue-700 text-white font-extrabold hover:bg-blue-800">${esc(f.icon)} 帶入「${esc(f.name)}」<span data-rs-n></span></button>`).join('')
    : `<p class="flex-1 rounded-xl border-2 border-amber-400 bg-amber-50 p-2 text-amber-900">還沒有可以補「${esc(wh.name)}」的補貨業務${canSetup ? '' : '，請系統管理員設定'}。
        ${canSetup ? '<button type="button" onclick="App.restockSetup()" class="ml-1 font-bold text-blue-900 underline">⚙️ 到流程設定建立 ↗</button>' : ''}</p>`;
  return `
    <div class="flex flex-col max-h-[90vh]">
      <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3 z-10">
        <h2 class="flex-1 text-xl font-extrabold">🛒 補貨清單・${esc(wh.icon || '📦')} ${esc(wh.name)}</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <div class="px-5 py-3 overflow-y-auto">
        <p class="text-slate-700">勾要補的、改數量，按下面的按鈕帶入補貨申請；送出後依流程核准，<b>到貨時倉庫管理人員按「到貨入庫」就會自動加庫存</b>。建議數量＝補到「最低庫存＋一個月用量」，扣掉已經在補貨單上的；沒設最低庫存、最近也沒人領的先不勾。</p>
        <div class="flex flex-wrap items-center gap-3 mt-2">
          ${list.length ? '<label class="inline-flex items-center gap-2 font-semibold cursor-pointer"><input type="checkbox" data-rs-all class="w-6 h-6" onchange="App.restockAll(this.checked)"> 全選</label>' : ''}
          <span class="font-semibold">${need.length ? `${need.length} 樣偏低或沒有了` : '目前沒有偏低的品項'}</span>
          <label class="inline-flex items-center gap-2"><input type="checkbox" class="w-5 h-5" ${showAll ? 'checked' : ''} onchange="App.restockShowAll(this.checked)"> 也列出充足的品項</label>
        </div>
        ${list.length >= GROUP_FROM ? `<input type="search" id="rs-find" oninput="App.restockFind(this.value)" placeholder="🔍 打字找品項（共 ${list.length} 項）" aria-label="找品項"
          class="mt-2 w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 text-lg bg-white">
          <p id="rs-none" class="hidden mt-2 rounded-xl bg-slate-100 p-3 text-slate-700">找不到符合的品項，換個字試試。</p>` : ''}
        ${!list.length ? '<p class="mt-3 rounded-xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">沒有要補的。</p>'
          : shouldGroup(list, catOf) ? groupBy(list, catOf).map((g, gi) => `
          <section data-rs-group class="mt-3 rounded-2xl border-2 border-slate-200">
            <div class="flex items-center gap-2 rounded-t-2xl bg-slate-100 px-3 py-1">
              <label class="flex flex-1 min-w-0 items-center gap-2 min-h-[48px] cursor-pointer font-extrabold text-lg">
                <input type="checkbox" data-rs-gall class="w-6 h-6 shrink-0" onchange="App.restockGroup(this)" aria-label="${esc(g.name)} 整組勾選">
                <span class="min-w-0 break-words inline-flex items-center gap-1">${typeIcon(g.name, wh.id, canDirect)} ${esc(g.name)}</span>
                <span data-rs-gn class="shrink-0 text-base font-normal text-slate-600"></span>
              </label>
              <button type="button" aria-expanded="true" aria-controls="rs-g${gi}" onclick="App.restockFold(this)" class="shrink-0 min-h-[44px] px-2 rounded-lg text-sm font-semibold text-blue-800 hover:bg-white">收起 ▴</button>
            </div>
            <ul id="rs-g${gi}" class="px-3">${g.list.map(row).join('')}</ul>
          </section>`).join('') : `<ul class="mt-2">${list.map(row).join('')}</ul>`}
      </div>
      <div class="sticky bottom-0 bg-white border-t-2 border-slate-200 px-5 py-3 flex flex-wrap gap-2">
        ${flowBtn}
        ${canDirect ? `<button type="button" onclick="App.restockDirect()" class="min-h-[52px] px-4 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-50" title="不用核准、東西已經到了">📥 已經到貨：直接登記進貨</button>` : ''}
      </div>
    </div>`;
}
