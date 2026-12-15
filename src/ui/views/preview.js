/**
 * 👀 表格預覽：清冊、總表先在畫面上看，確定了再下載 Excel 或列印（不用一按就印）
 *   sheet：{ title, sub?, headers, rows, numeric?: 欄位索引[]（靠右）, footer?: 最下面的合計列 }
 *   左邊可以放設定（例如要匯出哪些欄位），改了右邊的預覽馬上跟著變
 */
import { esc } from '../../shared/html.js';

export const PREVIEW_MAX_ROWS = 300;
/** 合計列的數字加千分位 */
const fmtCell = (v) => (typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 4 }) : v ?? '');

/** 預覽的表格本身（不含按鈕；設定改了只重畫這一塊） */
export function previewTable(sheet) {
  const { headers, rows, numeric = [], footer = null } = sheet;
  const shown = rows.slice(0, PREVIEW_MAX_ROWS);
  const right = new Set(numeric);
  if (!headers.length) return '<p class="p-6 text-center text-slate-600">還沒有選任何欄位</p>';
  return `
    <div class="overflow-auto max-h-[60vh] rounded-xl border-2 border-slate-200" data-keep-scroll="preview" tabindex="0" aria-label="預覽表格，可以左右捲動">
      <table class="min-w-full text-sm">
        <thead class="sticky top-0 z-10 bg-slate-100 text-slate-800">
          <tr>${headers.map((h, i) => `<th scope="col" class="px-3 py-2 font-bold whitespace-nowrap border-b-2 border-slate-300 ${right.has(i) ? 'text-right' : 'text-left'}">${esc(h)}</th>`).join('')}</tr>
        </thead>
        <tbody class="divide-y divide-slate-200 bg-white">
          ${shown.length ? shown.map((r) => `<tr class="hover:bg-blue-50">${r.map((v, i) => `<td class="px-3 py-2 align-top ${right.has(i) ? 'text-right tabular-nums whitespace-nowrap' : i === 0 ? 'font-semibold whitespace-nowrap' : 'break-words min-w-[6rem]'}">${esc(v ?? '')}</td>`).join('')}</tr>`).join('')
            : `<tr><td colspan="${headers.length}" class="px-3 py-6 text-center text-slate-600">沒有資料</td></tr>`}
        </tbody>
        ${footer && rows.length ? `<tfoot class="sticky bottom-0 bg-slate-100 font-bold border-t-2 border-slate-400"><tr>${footer.map((v, i) => `<td class="px-3 py-2 whitespace-nowrap ${right.has(i) ? 'text-right tabular-nums' : ''}">${esc(fmtCell(v))}</td>`).join('')}</tr></tfoot>` : ''}
      </table>
    </div>
    <p class="mt-2 text-sm text-slate-600">共 ${rows.length} 列${rows.length > PREVIEW_MAX_ROWS ? `（預覽只列前 ${PREVIEW_MAX_ROWS} 列，下載的 Excel 是完整的）` : ''}</p>`;
}

/**
 * 整個預覽視窗
 * @param {{ sheet, side?: string, onExcel: string, onPrint?: string, label?: string }} p onExcel／onPrint：按鈕的 onclick
 */
export function previewModal({ sheet, side = '', onExcel, onPrint = '', label = '' }) {
  return `
    <div class="p-4 sm:p-5 space-y-3" id="preview-modal">
      <div class="flex items-start gap-3">
        <div class="flex-1 min-w-0">
          <h2 class="text-xl font-extrabold">👀 ${esc(sheet.title)}</h2>
          <p class="text-sm text-slate-600">${esc(sheet.sub || '先看看對不對，再下載 Excel 或列印；也可以直接關掉')}</p>
        </div>
        <button onclick="UI.closeModal()" aria-label="關閉預覽" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl shrink-0">✕</button>
      </div>
      <div class="${side ? 'grid gap-3 lg:grid-cols-[260px_1fr] items-start' : ''}">
        ${side ? `<aside class="space-y-3 order-2 lg:order-1" aria-label="${esc(label || '設定')}">${side}</aside>` : ''}
        <div id="preview-table" class="min-w-0 order-1 lg:order-2">${previewTable(sheet)}</div>
      </div>
      <div class="flex flex-wrap gap-2 justify-end pt-1">
        <button type="button" onclick="UI.closeModal()" class="min-h-[48px] px-4 rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">關閉</button>
        ${onPrint ? `<button type="button" onclick="${onPrint}" class="min-h-[48px] px-4 rounded-xl border-2 border-slate-500 font-bold hover:bg-slate-100">🖨️ 列印</button>` : ''}
        <button type="button" onclick="${onExcel}" class="min-h-[48px] px-4 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold">⬇ 下載 Excel</button>
      </div>
    </div>`;
}

/** 列印用（不分頁）：跟預覽同一份內容 */
export function printSheet(sheet, printedBy = '') {
  const right = new Set(sheet.numeric || []);
  const cell = (v, i, tag) => `<${tag} style="border:1px solid #333;padding:4px;text-align:${right.has(i) ? 'right' : 'left'}">${esc(v ?? '')}</${tag}>`;
  return `
    <h1 style="font-size:20px;font-weight:800;margin:0 0 4px">${esc(String(sheet.title).replace(/^\S+\s/, ''))}</h1>
    <p style="margin:0 0 12px">共 ${sheet.rows.length} 列　列印：${esc(new Date().toLocaleString('zh-TW', { hour12: false }))}${printedBy ? `　${esc(printedBy)}` : ''}</p>
    <table style="width:100%;border-collapse:collapse;font-size:12px">
      <thead><tr>${sheet.headers.map((h, i) => cell(h, i, 'th')).join('')}</tr></thead>
      <tbody>${sheet.rows.map((r) => `<tr>${r.map((v, i) => cell(v, i, 'td')).join('')}</tr>`).join('')}</tbody>
      ${sheet.footer && sheet.rows.length ? `<tfoot style="font-weight:700"><tr>${sheet.footer.map((v, i) => cell(fmtCell(v), i, 'td')).join('')}</tr></tfoot>` : ''}
    </table>`;
}
