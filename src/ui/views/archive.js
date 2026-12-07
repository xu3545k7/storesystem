/** 🗄️ 歸檔查詢：檔案櫃（歸檔目標 → 年度）＋ 歸檔清冊 */
import { esc } from '../../shared/html.js';
import { fmtDate, fmtTime } from '../../shared/time.js';
import { isExpired, retentionLabel, archivePlace, kindOf, ARCHIVE_KINDS, wantsFile, archiveFilePath } from '../../domain/archives.js';
import { jumpLink } from './links.js';
import { flowOf, summaryOf } from '../../domain/workflows.js';
import { pager } from './history.js';

const BTN = 'min-h-[44px] px-3 rounded-xl border-2 font-semibold';

/** 目前看的是哪一格 */
export function folderTitle(index, { targetId, year }) {
  if (!targetId) return '全部歸檔';
  const shelf = index.shelves.find((s) => s.id === targetId);
  return `${shelf ? `${shelf.name}（${shelf.code}）` : '歸檔目標'}${year ? `・${year} 年` : ''}`;
}

function cabinet(index, state) {
  const selected = (targetId, year = '') => state.targetId === targetId && String(state.year || '') === String(year || '');
  const drawer = (onclick, active, label, total, expired, extraCls = '') => `
    <button onclick="${onclick}" aria-pressed="${active}"
      class="w-full text-left min-h-[48px] px-3 rounded-xl flex items-center gap-2 ${active ? 'bg-blue-700 text-white' : 'hover:bg-slate-100'} ${extraCls}">
      <span class="flex-1 min-w-0">${label}</span>
      <span class="shrink-0 font-bold">${total} 件</span>
      ${expired ? `<span class="shrink-0 rounded-md px-1.5 text-sm font-bold ${active ? 'bg-white text-red-700' : 'bg-red-100 text-red-800'}">逾期 ${expired}</span>` : ''}
    </button>`;
  return `
    <nav aria-label="檔案櫃" class="space-y-3">
      <div class="bg-white rounded-2xl border-2 border-slate-200 p-2">
        ${drawer("App.arcSelect('', '')", selected('', ''), '🗂️ <b>全部歸檔</b>', index.total, index.expired)}
      </div>
      ${index.shelves.map((s) => `
        <section class="bg-white rounded-2xl border-2 ${state.targetId === s.id ? 'border-blue-600' : 'border-slate-200'} p-2">
          ${drawer(`App.arcSelect('${esc(s.id)}', '')`, selected(s.id, ''), `
            <span class="block font-extrabold">${ARCHIVE_KINDS[kindOf(s)].icon} ${esc(s.name)} <span class="font-mono text-sm ${state.targetId === s.id && !state.year ? '' : 'text-slate-600'}">${esc(s.code)}</span>${s.active ? '' : ' <span class="text-sm">〔已停用〕</span>'}</span>
            <span class="block text-sm ${state.targetId === s.id && !state.year ? 'text-blue-100' : 'text-slate-600'}">${esc(archivePlace(s))}・${esc(retentionLabel(s.retention_years))}</span>`, s.total, s.expired)}
          ${s.years.length ? `<div class="mt-1 pl-4 space-y-1">
            ${s.years.map((y) => drawer(`App.arcSelect('${esc(s.id)}', ${y.year})`, selected(s.id, y.year), `📂 ${y.year} 年`, y.total, y.expired)).join('')}
          </div>` : '<p class="px-3 py-1 text-sm text-slate-500">尚無歸檔</p>'}
        </section>`).join('')}
    </nav>`;
}

export function archiveView({ index, state, canSetup = false }) {
  return `
    <div class="no-print">
      <div class="flex flex-wrap items-center gap-2 mb-1">
        <h2 class="flex-1 text-xl font-extrabold">🗄️ 歸檔查詢</h2>
        ${canSetup ? `<button type="button" onclick="App.jumpTo('archive-setup')" class="min-h-[44px] px-3 rounded-xl border-2 border-blue-300 bg-white text-blue-800 font-semibold hover:bg-blue-50 whitespace-nowrap">⚙️ 歸檔設定 <span aria-hidden="true">↗</span></button>` : ''}
      </div>
      <p class="text-slate-700 mb-4">依「歸檔目標 → 年度」像檔案櫃一樣瀏覽已歸檔的單據；清冊依歸檔編號排序，可匯出或列印。只會列出您有權限檢視的單據。</p>
      <div class="grid gap-4 lg:grid-cols-[300px_1fr] items-start">
        <aside class="lg:sticky lg:top-36">${cabinet(index, state)}</aside>
        <section aria-labelledby="h-folder" class="min-w-0">
          <div class="bg-white rounded-2xl border-2 border-slate-200 p-3 mb-3">
            <h3 id="h-folder" class="text-lg font-extrabold mb-2">📂 ${esc(folderTitle(index, state))}</h3>
            <div class="flex flex-wrap gap-2">
              <label for="arc-q" class="sr-only">搜尋歸檔</label>
              <input id="arc-q" type="search" value="${esc(state.q)}" placeholder="🔍 歸檔編號、單號、申請人、內容…"
                class="flex-1 min-w-[200px] min-h-[48px] rounded-xl border-2 border-slate-400 px-3" oninput="App.arcSearch(this.value)">
              <label class="inline-flex items-center gap-2 min-h-[48px] px-2 cursor-pointer">
                <input type="checkbox" class="w-6 h-6 accent-red-600" ${state.expired ? 'checked' : ''} onchange="App.arcExpired(this.checked)">只看已逾保存期限
              </label>
            </div>
            <div class="flex flex-wrap gap-2 mt-2">
              <button onclick="App.arcPreview()" class="${BTN} border-green-700 text-green-800 hover:bg-green-50">👀 預覽清冊<span class="text-sm font-normal">（再下載 Excel／列印）</span></button>
            </div>
          </div>
          <div id="arc-results" aria-live="polite"></div>
        </section>
      </div>
    </div>`;
}

const statusText = (r) => (r.status === 'REJECTED' ? '已駁回' : '已結案');

/** 清冊（分頁） */
/** 💾 電子檔存在哪（💽 存放位置打開「電子歸檔存成檔案」才有） */
function filesBanner(af, canStorage) {
  if (!af?.folder) return '';
  return `
    <div class="mb-3 rounded-2xl border-2 ${af.error ? 'border-amber-500 bg-amber-50' : 'border-green-600 bg-green-50'} p-3 flex flex-wrap items-center gap-2">
      <p class="flex-1 min-w-[220px]"><b>💾 電子歸檔的檔案放在</b> <span class="font-mono break-all">${esc(af.folder)}</span>
        <span class="block text-sm text-slate-700">${af.error ? `⚠ ${esc(af.error)}${af.pending ? `（還有 ${af.pending} 張沒寫進去，連上後自動補）` : ''}` : '一張單一個 .html，另有「歸檔清冊.xlsx」；按「📋 路徑」複製某一張的位置'}</span></p>
      <button type="button" onclick="App.copyText(${esc(JSON.stringify(af.folder))})" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">📋 複製資料夾路徑</button>
      ${canStorage ? jumpLink('⚙️ 存放位置', "App.jumpTo('storage')") : ''}
    </div>`;
}
const filePath = (af, r) => (af?.folder && wantsFile(r) ? `${af.folder}${af.sep || '/'}${archiveFilePath(r).rel.split('/').join(af.sep || '/')}` : '');
const fileBtn = (af, r) => {
  const p = filePath(af, r);
  return p ? `<button type="button" onclick="event.stopPropagation(); App.copyText(${esc(JSON.stringify(p))})" title="${esc(p)}" aria-label="複製 ${esc(r.archive.archiveNo)} 的檔案路徑" class="${BTN} border-green-700 text-green-900 hover:bg-green-50 whitespace-nowrap">📋 路徑</button>` : '';
};

export function archiveResults(result, { canStorage = false } = {}) {
  const { items, total, page, pages } = result;
  const af = result.archiveFiles;
  const head = `${filesBanner(af, canStorage)}<p class="text-lg font-semibold mb-2">共 ${total} 件${pages > 1 ? `・第 ${page} / ${pages} 頁` : ''}</p>`;
  if (!items.length) return `${head}<div class="bg-white rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center text-slate-600 text-lg">這一格沒有符合的歸檔</div>`;
  return `${head}
    <div data-keep-scroll="archive-table" class="hidden md:block bg-white rounded-2xl border-2 border-slate-200 overflow-x-auto">
      <table class="w-full text-left min-w-[720px]">
        <thead class="bg-slate-100 text-slate-700">
          <tr><th class="p-3">歸檔編號</th><th class="p-3">單號 / 業務</th><th class="p-3">內容</th><th class="p-3">申請人</th><th class="p-3">歸檔日</th><th class="p-3">保存至</th><th class="p-3"><span class="sr-only">操作</span></th></tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
          ${items.map((r) => {
            const expired = isExpired(r.archive);
            return `<tr class="${expired ? 'bg-red-50' : 'hover:bg-blue-50'}">
              <td class="p-3 font-mono font-bold whitespace-nowrap">${esc(r.archive.archiveNo)}</td>
              <td class="p-3"><span class="font-mono text-sm">${esc(r.id)}</span><span class="block">${esc(flowOf(r).icon)} ${esc(flowOf(r).name)}${r.status === 'REJECTED' ? ' <span class="text-sm text-red-700">（駁回）</span>' : ''}</span></td>
              <td class="p-3 max-w-[220px] truncate" title="${esc(summaryOf(r))}">${esc(summaryOf(r))}</td>
              <td class="p-3 whitespace-nowrap">${esc(r.applicantName)}${r.unitName ? `<span class="block text-sm text-slate-600">${esc(r.unitName)}</span>` : ''}</td>
              <td class="p-3 whitespace-nowrap">${esc(fmtDate(r.archive.archivedAt))}</td>
              <td class="p-3 whitespace-nowrap ${expired ? 'text-red-700 font-bold' : ''}">${r.archive.retainUntil ? esc(fmtDate(r.archive.retainUntil)) : '永久'}${expired ? '<span class="block text-sm">已逾期</span>' : ''}</td>
              <td class="p-3"><div class="flex gap-2 justify-end"><button onclick="App.openDetail('${esc(r.id)}')" class="${BTN} border-slate-400 hover:bg-white whitespace-nowrap">查看</button>${fileBtn(af, r)}</div></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
    <ul class="md:hidden space-y-3">
      ${items.map((r) => {
        const expired = isExpired(r.archive);
        return `<li>
          <div class="rounded-2xl border-2 ${expired ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white hover:border-blue-600'}">
          <button onclick="App.openDetail('${esc(r.id)}')" class="w-full text-left p-4">
            <span class="block font-mono font-extrabold">${esc(r.archive.archiveNo)}</span>
            <span class="block">${esc(flowOf(r).icon)} ${esc(flowOf(r).name)}・<span class="font-mono text-sm">${esc(r.id)}</span>${r.status === 'REJECTED' ? '（駁回）' : ''}</span>
            <span class="block font-semibold break-words">${esc(summaryOf(r))}</span>
            <span class="block text-slate-700">${esc(r.applicantName)}・歸檔 ${esc(fmtDate(r.archive.archivedAt))}・保存至 ${r.archive.retainUntil ? esc(fmtDate(r.archive.retainUntil)) : '永久'}${expired ? '（已逾期）' : ''}</span>
          </button>
          ${fileBtn(af, r) ? `<div class="px-4 pb-3 -mt-1">${fileBtn(af, r)}</div>` : ''}
          </div>
        </li>`;
      }).join('')}
    </ul>
    ${pager(page, pages, 'App.arcPage')}`;
}

/** 列印用的歸檔清冊（不分頁） */
export function printRegister(items, { title, location = '', printedBy = '' }) {
  return `
    <h1 style="font-size:20px;font-weight:800;margin:0 0 4px">歸檔清冊：${esc(title)}</h1>
    <p style="margin:0 0 12px">${location ? `存放位置：${esc(location)}　` : ''}共 ${items.length} 件　列印：${esc(fmtTime(new Date().toISOString()))}${printedBy ? `　${esc(printedBy)}` : ''}</p>
    <table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr>${['歸檔編號', '單號', '業務', '內容', '申請人', '單位', '歸檔日', '保存至', '狀態', '核對'].map((h) => `<th style="border:1px solid #333;padding:4px;text-align:left">${h}</th>`).join('')}</tr></thead>
      <tbody>
        ${items.map((r) => `<tr>${[
          r.archive.archiveNo, r.id, flowOf(r).name, summaryOf(r), r.applicantName, r.unitName || '',
          fmtDate(r.archive.archivedAt), r.archive.retainUntil ? `${fmtDate(r.archive.retainUntil)}${isExpired(r.archive) ? '（逾期）' : ''}` : '永久',
          statusText(r), '',
        ].map((v) => `<td style="border:1px solid #333;padding:4px">${esc(v)}</td>`).join('')}</tr>`).join('')}
      </tbody>
    </table>`;
}

