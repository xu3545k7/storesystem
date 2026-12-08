/**
 * 📥 從 Excel 匯入人員（👥 人員清單）
 *   1. 下載範本（第一張「人員」：姓名、單位、職稱、分機——給同事自己填；第二張「說明」：現有的單位、職稱）
 *      帳號不用填：系統給暫時帳號（u001…），第一次登入要換成自己的（連同密碼）
 *      層級、系統管理員不放在範本、也不讀：由管理員匯入後在 👥 人員清單／🗺️ 組織圖 設定
 *   2. 選檔案 → 👀 預覽：每一列會新增／已經有了／有問題（原因），會新增的單位、職稱
 *   3. 確定匯入 → 分批建立（每人一組暫時密碼，第一次登入要改）→ 帳號密碼清單：下載 Excel、列印（關掉就看不到了）
 */
import { esc } from '../../shared/html.js';
import { fmtTime } from '../../shared/time.js';

/** 欄名（第一個找得到「姓名」的那一列是欄名列） */
const COLS = {
  name: ['姓名', '名字', '名稱', 'name'],
  unit: ['單位', '部門', '處室', '組別', 'unit'],
  title: ['職稱', '職務', 'title'],
  ext: ['分機', '分機號碼', '電話分機', '電話', 'ext'],
};
export const IMPORT_HEADERS = ['姓名', '單位', '職稱', '分機'];

/**
 * 試算表 → 要匯入的列
 * @param {{ sheets: { name, rows }[] }} book readSpreadsheet 的結果
 * @returns {{ rows: object[], sheet: string } | { error: string }}
 */
export function importRowsFromBook(book) {
  const norm = (v) => String(v ?? '').replace(/\s+/g, '').toLowerCase();
  for (const sh of book.sheets || []) {
    const hi = (sh.rows || []).findIndex((r) => r.some((c) => COLS.name.includes(norm(c))));
    if (hi < 0) continue;
    const head = sh.rows[hi].map(norm);
    const idx = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]));
    const rows = sh.rows.slice(hi + 1).map((r, i) => {
      const o = { line: hi + i + 2 };
      Object.entries(idx).forEach(([k, j]) => { o[k] = j >= 0 ? String(r[j] ?? '').trim() : ''; });
      return o;
    }).filter((o) => Object.keys(COLS).some((k) => o[k]));
    return { rows, sheet: sh.name };
  }
  return { error: '找不到「姓名」這一欄。請用「⬇ 下載範本」的格式，第一列寫欄名：姓名、單位、職稱、分機' };
}

/** 範本：人員（空白，只有欄名：姓名、單位、職稱、分機）＋說明（怎麼填、現有的單位和職稱） */
export function importTemplateSheets({ units = [] }) {
  const help = [
    ['怎麼填', '在第一張「人員」從第 2 列開始填，一列一個人'],
    ['姓名', '必填，最多 20 字'],
    ['單位', '選填：照下面現有的單位名稱寫；寫了沒有的單位會自動新增（要有「設定單位」權限）'],
    ['職稱', '選填：例如 主任、組長、同仁。照下面現有的職稱寫最好；寫了新的職稱，系統管理員之後會設定它是哪一層'],
    ['分機', '選填：例如 1234。已經匯入過的人再匯入一次，只會補上或更新分機'],
    ['', ''],
    ['帳號、密碼', '不用填：系統會幫每個人產生暫時帳號（u001…）和暫時密碼，匯入後發給大家；第一次登入要兩個都換成自己的'],
    ['', ''],
    ['現有的單位', '職稱'],
    ...units.map((u) => [u.name, (u.titles || []).map((t) => t.title).join('、')]),
  ];
  return [
    { name: '人員', title: '人員匯入', noTitle: true, onlyColumns: true, headers: IMPORT_HEADERS, rows: [], widths: ['3cm', '3.5cm', '3cm', '2.5cm'] },
    { name: '說明', title: '怎麼填', headers: ['欄位', '說明'], rows: help, widths: ['3.5cm', '16cm'] },
  ];
}

/** 第一步：說明、下載範本、選檔案 */
export function importStartModal({ canUnits = false }) {
  return `
    <div class="p-5 space-y-4" id="imp-modal">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">📥 從 Excel 匯入人員</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <ol class="list-decimal pl-6 space-y-1 text-slate-800">
        <li>下載範本，一列填一個人：<b>姓名</b>（必填）、單位、職稱、分機（範本第二張「說明」有現有的單位和職稱）</li>
        <li>選填好的檔案（.xlsx、.ods、.csv 都可以；Mac 的 Numbers 要先「檔案 → 輸出至 → Excel」）→ 先 👀 預覽，確定了再匯入</li>
        <li>系統幫每個人產生<b>暫時帳號和暫時密碼</b>，匯入後下載或列印發給大家；第一次登入要兩個都換成自己的</li>
        <li>已經匯入過的人：再匯入一次只會<b>補上或更新分機</b>，不會重複建立</li>
        <li><b>層級、系統管理員</b>不在範本裡，匯入後由你在 👥 人員清單、🗺️ 組織圖 設定</li>
      </ol>
      ${canUnits ? '' : '<p class="rounded-lg bg-amber-50 border-2 border-amber-300 px-2 py-1 text-amber-950">你沒有「設定單位」權限：單位、職稱要照現有的寫，不能新增。</p>'}
      <div class="flex flex-wrap gap-2">
        <button type="button" onclick="App.userImportTemplate()" class="min-h-[48px] px-4 rounded-xl border-2 border-green-700 text-green-800 font-bold hover:bg-green-50">⬇ 下載範本（Excel）</button>
        <label class="inline-flex items-center min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold cursor-pointer focus-within:ring-4 focus-within:ring-blue-300">
          📂 選擇檔案…
          <input type="file" accept=".xlsx,.ods,.csv,.numbers,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.spreadsheet,text/csv" class="sr-only" onchange="App.userImportFile(this)">
        </label>
      </div>
      <p id="imp-err" class="hidden text-red-700 font-semibold whitespace-pre-line" role="alert"></p>
      <div id="imp-preview"></div>
    </div>`;
}

const STATUS = {
  new: ['＋ 會新增', 'bg-green-100 text-green-900'],
  ext: ['☎ 更新分機', 'bg-blue-100 text-blue-900'],
  skip: ['已經有了', 'bg-slate-100 text-slate-700'],
  error: ['⚠ 有問題', 'bg-red-100 text-red-900'],
};

/** 第二步：👀 預覽（dryRun 的結果） */
export function importPreview(sum, fileName = '') {
  const { rows, counts, newUnits = [], newTitles = [] } = sum;
  return `
    <section class="space-y-3" aria-label="匯入預覽">
      <p class="font-bold">👀 ${esc(fileName)}：<span class="text-green-800">${counts.new} 人會新增</span>${counts.ext ? `、<span class="text-blue-800">${counts.ext} 人更新分機</span>` : ''}${counts.skip ? `、${counts.skip} 人已經有了（略過）` : ''}${counts.error ? `、<span class="text-red-800">${counts.error} 列有問題（會略過，可以改好檔案再選一次）</span>` : ''}</p>
      ${newUnits.length ? `<p class="text-slate-800">🏢 會新增單位：<b>${newUnits.map(esc).join('、')}</b></p>` : ''}
      ${newTitles.length ? `<p class="text-slate-800">🏷️ 會加上職稱：${newTitles.map((t) => `${esc(t.unit)}・<b>${esc(t.title)}</b>`).join('、')} <span class="text-sm text-slate-600">（是哪一層，匯入後在 🗺️ 組織圖設定）</span></p>` : ''}
      <div class="overflow-auto max-h-[50vh] rounded-xl border-2 border-slate-200" tabindex="0" aria-label="要匯入的人員，可以捲動">
        <table class="min-w-full text-sm">
          <thead class="sticky top-0 bg-slate-100"><tr>${['列', '', '姓名', '單位', '職稱', '分機', '說明'].map((h) => `<th scope="col" class="px-2 py-2 text-left whitespace-nowrap">${h}</th>`).join('')}</tr></thead>
          <tbody class="divide-y divide-slate-200 bg-white">
            ${rows.map((r) => `<tr class="${r.status === 'error' ? 'bg-red-50/50' : ''}">
              <td class="px-2 py-1.5 text-slate-500 tabular-nums">${r.line}</td>
              <td class="px-2 py-1.5 whitespace-nowrap"><span class="rounded px-1.5 py-0.5 font-semibold ${STATUS[r.status][1]}">${STATUS[r.status][0]}</span></td>
              <td class="px-2 py-1.5 font-semibold whitespace-nowrap">${esc(r.name)}</td>
              <td class="px-2 py-1.5 whitespace-nowrap">${esc(r.unitName)}${r.unitNew ? ' <span class="text-xs text-green-800">新</span>' : ''}</td>
              <td class="px-2 py-1.5 whitespace-nowrap">${esc(r.title)}${r.titleNew ? ' <span class="text-xs text-green-800">新</span>' : ''}</td>
              <td class="px-2 py-1.5 whitespace-nowrap tabular-nums">${esc(r.ext || '')}</td>
              <td class="px-2 py-1.5 ${r.status === 'error' ? 'text-red-800 font-semibold' : 'text-slate-600'}">${esc(r.error)}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="flex flex-wrap gap-2 justify-end">
        <button type="button" onclick="UI.closeModal()" class="min-h-[48px] px-4 rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        ${counts.new || counts.ext ? `<button type="button" id="imp-go" onclick="App.userImportCommit()" class="min-h-[48px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">✓ ${[counts.new ? `匯入 ${counts.new} 人` : '', counts.ext ? `更新 ${counts.ext} 人的分機` : ''].filter(Boolean).join('、')}</button>` : ''}
      </div>
      <p id="imp-progress" class="hidden font-semibold text-blue-900" role="status" aria-live="polite"></p>
    </section>`;
}

/** 第三步：帳號、暫時密碼清單（下載 Excel、列印用同一份） */
export function importResultSheet(created = [], expiresAt = '') {
  return {
    title: `暫時帳號與密碼（${created.length} 人）`,
    sub: `⚠ 這份清單只會出現這一次，關掉就看不到了：請先下載 Excel 或列印，再一人一張發下去。暫時密碼${expiresAt ? `到 ${fmtTime(expiresAt)} 前` : ''}要登入，第一次登入會要求把帳號和密碼都換成自己的。`,
    headers: ['姓名', '單位', '職稱', '分機', '暫時帳號', '暫時密碼'],
    rows: created.map((r) => [r.name, r.unitName || '', r.title || '', r.ext || '', r.account, r.tempPassword]),
    widths: ['3cm', '3.5cm', '3cm', '2.5cm', '3cm', '3cm'],
  };
}
