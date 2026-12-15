/**
 * 🗑 已刪除（可以恢復原狀）：每一種資料的頁面最下面都有一個
 *
 * 完整的生命循環：新增 → 修改 → 停用／啟用（暫時不用）→ 刪除（從清單消失）→ 恢復（回到刪除前的樣子）
 *   → 過了保留天數（預設 3 天）自動永久刪除；也可以直接按「永久刪除」
 * 刪除後跳出的訊息也有「↩ 復原」可以馬上反悔（見 App.deleteThing / App.restoreThing / App.purgeThing）
 */
import { esc } from '../../shared/html.js';
import { advancedOptions } from './page-help.js';
import { fmtTime } from '../../shared/time.js';
import { purgeLeftText, trashDaysLabel, TRASH_DAY_OPTIONS, TRASH_DEFAULT_DAYS } from '../../domain/trash.js';

/** 保留天數、能不能改（App 登入後設定一次；每一頁的「已刪除」都用） */
let ctx = { days: TRASH_DEFAULT_DAYS, canSet: false };
export const setTrashContext = (c = {}) => { ctx = { ...ctx, ...c }; };
export const trashContext = () => ctx;

/** 每一筆：什麼時候自動永久刪除 */
const purgeNote = (r, now) => {
  if (!r.purgeAt) return ctx.days ? '' : '不會自動永久刪除';
  const left = purgeLeftText(r.purgeAt, now);
  return left ? `⏳ ${left}後自動永久刪除（${fmtTime(r.purgeAt)}）` : '⏳ 即將自動永久刪除';
};

/**
 * @param {{ kind: string, title: string, rows: { id, name, icon?, deletedAt?, deletedByName? }[], note?: (row) => string, hint?: string }} p
 *   kind：App.restoreThing 用的種類（item / warehouse / workflow / workflowTemplate / archive / announcement / unit / user）
 */
export function deletedSection({ kind, title, rows = [], note = () => '', hint = '', open = false, now = Date.now() }) {
  if (!rows.length) return '';
  const keep = ctx.days ? `刪除 ${ctx.days} 天後自動永久刪除` : '不會自動永久刪除';
  return `
    <details class="mt-4 rounded-2xl border-2 border-slate-300 bg-white" data-trash="${esc(kind)}" ${open ? 'open' : ''}>
      <summary class="cursor-pointer list-none p-3 min-h-[52px] flex flex-wrap items-center gap-2">
        <span class="font-extrabold">🗑 已刪除的${esc(title)}（${rows.length}）</span>
        <span class="text-sm text-slate-600">可以恢復原狀・${esc(keep)}</span>
        <span class="ml-auto font-semibold text-blue-800"><span class="if-closed">▾ 展開</span><span class="if-open">▴ 收起</span></span>
      </summary>
      ${hint ? `<p class="px-3 text-sm text-slate-600">${esc(hint)}</p>` : ''}
      ${ctx.canSet ? `<p class="px-3 text-sm"><button type="button" onclick="App.navTo('trash')" class="min-h-[36px] font-semibold text-blue-800 underline">⚙️ 改保留天數</button></p>` : ''}
      <ul class="px-3 pb-3 divide-y divide-slate-200">
        ${rows.map((r) => `
          <li class="py-2 flex flex-wrap items-center gap-2" data-name="${esc(r.name)}">
            <span class="flex-1 min-w-[180px]">
              <span class="font-bold">${r.icon ? `${esc(r.icon)} ` : ''}${esc(r.name)}</span>${note(r) ? ` <span class="text-slate-700">${note(r)}</span>` : ''}
              <span class="block text-sm text-slate-600">${r.deletedAt ? esc(fmtTime(r.deletedAt)) : ''}${r.deletedByName ? `・${esc(r.deletedByName)} 刪除` : ''}</span>
              ${purgeNote(r, now) ? `<span class="block text-sm font-semibold text-red-800">${esc(purgeNote(r, now))}</span>` : ''}
            </span>
            <span class="flex flex-wrap gap-2">
              <button type="button" onclick="App.restoreThing('${esc(kind)}', '${esc(r.id)}')"
                class="min-h-[44px] px-3 rounded-xl border-2 border-green-700 bg-white text-green-800 font-bold hover:bg-green-50">↩ 恢復</button>
              <button type="button" onclick="App.purgeThing('${esc(kind)}', '${esc(r.id)}', this)"
                class="min-h-[44px] px-3 rounded-xl border-2 border-red-600 bg-white text-red-700 font-semibold hover:bg-red-50">永久刪除</button>
            </span>
          </li>`).join('')}
      </ul>
    </details>`;
}

/** 種類 → 名稱（「🗑 已刪除的資料」頁用） */
export const TRASH_KINDS = {
  workflow: '申請業務', workflowTemplate: '流程模板', warehouse: '倉庫', item: '品項', announcement: '公告',
  archive: '歸檔目標', unit: '單位', user: '人員', asset: '財產', assetCategory: '財產類別', register: '登記表',
};

/**
 * 🗑 已刪除的資料（系統管理）：保留天數＋全部的已刪除清單（有權限管理的種類）
 * @param {{ days: number, canSet: boolean, sections: { kind, title, rows, note? }[] }} p
 */
export function trashView({ days, canSet, sections = [], now = Date.now() }) {
  const total = sections.reduce((n, s) => n + s.rows.length, 0);
  return `
    <section class="space-y-4">
      <h2 class="text-2xl font-extrabold">🗑 已刪除的資料</h2>
      <p class="text-slate-700">刪除的東西先放這裡，保留期間可以恢復原狀；以前的單據、進出紀錄上的名字照樣顯示。</p>
      ${advancedOptions('trash', [`保留 ${trashDaysLabel(days)}`], `<div class="space-y-2">
        <label for="trash-days" class="block font-bold">刪除後保留幾天</label>
        <div class="flex flex-wrap items-center gap-2">
          <select id="trash-days" ${canSet ? '' : 'disabled'} onchange="App.saveTrashDays(this.value)"
            class="min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white font-bold">
            ${TRASH_DAY_OPTIONS.map((d) => `<option value="${d}" ${d === days ? 'selected' : ''}>${esc(trashDaysLabel(d))}</option>`).join('')}
          </select>
          <span class="text-slate-700">${days ? `之後自動永久刪除（不能再恢復）` : '只能手動按「永久刪除」'}</span>
        </div>
        ${canSet ? '' : '<p class="text-sm text-slate-600">要改天數需要「設定保留天數」權限（在「🔑 功能權限」依層級設定）。</p>'}
            </div>`, { cls: '' })}
      ${total ? sections.map((s) => deletedSection({ ...s, open: true, now })).join('')
        : '<p class="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-6 text-center text-slate-600">目前沒有已刪除的資料。</p>'}
    </section>`;
}

/** 刪除按鈕（清單上用） */
export const deleteBtn = (onclick, label = '🗑 刪除', disabled = '') => `
  <button type="button" onclick="${onclick}" ${disabled ? `disabled title="${esc(disabled)}"` : ''}
    class="min-h-[44px] px-3 rounded-xl border-2 border-red-600 text-red-700 font-semibold hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed">${esc(label)}</button>`;
