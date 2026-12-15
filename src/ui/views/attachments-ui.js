/**
 * 📎 附件的畫面：表單裡的上傳框（申請、途中填寫、登記表）、單據和登記表上的檔案清單
 *   上傳框：按「📎 選檔案」（手機可以直接拍照）或把檔案拖進框裡；選了就上傳，✕ 拿掉
 *   值放在隱藏欄位 #id（JSON：[{ id, name, size, type }]），送出時跟其他欄位一起讀
 */
import { esc } from '../../shared/html.js';
import { cleanFiles, isImage, sizeText, FILE_ACCEPT, FILE_LIMITS } from '../../domain/attachments.js';

/** 檔案的網址（由 app.js 設定：後端＝/api/files/<id>，試用版＝瀏覽器裡的檔案） */
let srcOf = () => '';
export const setFileSrc = (fn) => { srcOf = fn; };
export const fileSrc = (id) => srcOf(id);

const iconOf = (m) => (isImage(m) ? '🖼️' : /pdf/i.test(m.type) || /\.pdf$/i.test(m.name) ? '📕' : /sheet|excel|csv/i.test(m.type) || /\.(xlsx?|csv|ods)$/i.test(m.name) ? '📗' : /word|document/i.test(m.type) || /\.(docx?|odt)$/i.test(m.name) ? '📘' : '📄');

/** 一個檔案的連結（圖片有小縮圖） */
function fileLink(m, { thumb = true } = {}) {
  const src = fileSrc(m.id);
  const dl = src.startsWith('data:') ? ` download="${esc(m.name)}"` : '';
  const pic = thumb && isImage(m) && src
    ? `<img src="${esc(src)}" alt="" loading="lazy" class="w-10 h-10 rounded-lg object-cover border border-slate-300 shrink-0">`
    : `<span class="text-2xl leading-none shrink-0" aria-hidden="true">${iconOf(m)}</span>`;
  return `<a href="${esc(src)}" target="_blank" rel="noopener"${dl} class="flex items-center gap-2 min-w-0 min-h-[44px] font-semibold text-blue-800 underline decoration-2 underline-offset-2 hover:text-blue-900" title="打開／下載「${esc(m.name)}」">
    ${pic}<span class="min-w-0 truncate">${esc(m.name)}</span><span class="shrink-0 text-sm font-normal text-slate-600 no-underline">${sizeText(m.size)}</span></a>`;
}

/** 單據、登記表上看附件：一個一行 */
export function filesView(v, { compact = false } = {}) {
  const list = cleanFiles(v);
  if (!list.length) return compact ? '' : '<span class="text-slate-500">（沒有附件）</span>';
  if (compact) return `<span class="inline-flex flex-wrap gap-x-3">${list.map((m) => fileLink(m, { thumb: false })).join('')}</span>`;
  return `<ul class="space-y-1">${list.map((m) => `<li>${fileLink(m)}</li>`).join('')}</ul>`;
}

/** 上傳框裡已經有的檔案（每個有 ✕） */
export function fileChips(list, id) {
  return list.map((m) => `
    <li class="flex items-center gap-2 rounded-xl border-2 border-slate-300 bg-white pl-2">
      <span class="flex-1 min-w-0">${fileLink(m)}</span>
      <button type="button" onclick="App.fileRemove('${esc(id)}', '${esc(m.id)}')" aria-label="拿掉「${esc(m.name)}」" title="拿掉這個檔案" class="shrink-0 w-11 h-11 rounded-xl text-lg text-red-700 hover:bg-red-50">✕</button>
    </li>`).join('');
}

/**
 * 表單裡的附件欄位
 * @param {string} id 隱藏欄位的 id（跟其他欄位一樣是 `${prefix}-${key}`）
 * @param {number} [max] 最多幾個檔案
 */
export function fileInputHtml(id, value, max = FILE_LIMITS.perField, attrs = '') {
  const list = cleanFiles(value);
  return `
    <div data-file-box="${esc(id)}" data-max="${max}" ondragover="App.fileDragOver(event)" ondragleave="App.fileDragLeave(event)" ondrop="App.fileDrop(event, '${esc(id)}')"
      class="rounded-xl border-2 border-dashed border-slate-400 bg-slate-50 p-2">
      <input type="hidden" id="${esc(id)}" data-files ${attrs} value="${esc(JSON.stringify(list))}">
      <ul id="${esc(id)}-list" class="space-y-2 ${list.length ? 'mb-2' : ''}">${fileChips(list, id)}</ul>
      <div class="flex flex-wrap items-center gap-2">
        <label class="inline-flex items-center gap-2 min-h-[48px] px-4 rounded-xl border-2 border-blue-600 bg-white font-bold text-blue-800 cursor-pointer hover:bg-blue-50 focus-within:ring-4 focus-within:ring-blue-300">
          📎 選檔案<input type="file" multiple accept="${FILE_ACCEPT}" class="sr-only" onchange="App.fileUpload(this, '${esc(id)}')">
        </label>
        <span id="${esc(id)}-status" class="text-sm text-slate-600" aria-live="polite">最多 ${max} 個、每個 ${sizeText(FILE_LIMITS.bytes)} 以內<span class="hidden md:inline">；也可以把檔案拖進這個框</span><span class="md:hidden">；可以直接拍照</span></span>
      </div>
    </div>`;
}

/** 讀隱藏欄位裡的檔案清單 */
export function readFiles(id) {
  try { return cleanFiles(JSON.parse(document.getElementById(id)?.value || '[]')); } catch { return []; }
}
