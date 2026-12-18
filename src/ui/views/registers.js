/**
 * 📒 登記表（📋 紀錄 → 📒 登記表）
 *   清單：一個個登記表方塊（幾筆、待補幾筆）→ 點進去看表格、＋ 登記一筆、👀 預覽 → Excel／列印
 *   ⚙️ 設定欄位：欄位名稱、類型、必填、選項（直接在方塊上改，↑↓ 排順序，✕ 拿掉可以 ↩ 復原）、誰可以登記／看全部／管理
 *   流程歸檔時也可以登記一列（流程設定 → 🗄️ 歸檔 → 📒 同時登記到登記表）
 */
import { fileInputHtml, filesView } from './attachments-ui.js';
import { FILE_LIMITS } from '../../domain/attachments.js';
import { esc, jsArg } from '../../shared/html.js';
import { fmtTime } from '../../shared/time.js';
import { REG_FIELD_TYPES, REG_LIMITS, REG_ICONS, cellText, rowMatches, rowFilterMatch, activeFilters, FILTER_KIND, regPlaces, registerFilePath,
  sortRows, cleanSort, sortType, sortLabel, dirLabel, DEFAULT_SORT, SORT_EXTRA, isNumeric, regTotals, AGG_KINDS, aggOf } from '../../domain/registers.js';
import { calcText } from '../../domain/calc.js';
import { calcEditor } from './workflow-editor.js';
import { accessPicker } from './access-picker.js';
import { groupPicker, fieldTypeGroups } from './group-picker.js';
import { optionsEditor } from './options-editor.js';
import { conflictSettings } from './conflict-settings.js';
import { conflictOn, describeConflict, rulesOf } from '../../domain/conflicts.js';
import { onOffSwitch } from './workflow-editor.js';
import { scheduleView, regViewSwitch } from './register-schedule.js';
import { deletedSection } from './trash.js';

const BOX = 'rounded-2xl border-2 border-slate-200 bg-white p-4';
const INPUT = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const BTN = 'min-h-[48px] px-4 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100 disabled:opacity-40';
const PRIMARY = 'min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold';
const SMALL = 'min-h-[40px] min-w-[40px] px-2 rounded-lg border-2 border-slate-300 bg-white font-bold hover:bg-slate-100 disabled:opacity-40';

const typeIcon = (t) => REG_FIELD_TYPES[t]?.icon || '🔤';
/** 欄位種類依分類收起來（＋ 新增欄位、改種類共用） */
const regTypeGroups = () => fieldTypeGroups(Object.entries(REG_FIELD_TYPES).map(([k, t]) => [k, t.label, t.icon]));
const star = (f) => (f.required ? '<span class="text-red-700" aria-label="必填">＊</span>' : '');

/* ======================================================================
 * 頁面
 * ====================================================================== */
/**
 * @param {{ list: object[], canCreate: boolean, open: object|null, st: { q: string, missing: boolean, f?: object, fOpen?: boolean }, deleted?: object[], links?: object }} p
 *   open：點開的登記表 { register, rows, usedBy, files? }（files：💽 存成檔案打開時，資料夾在哪）
 *   st.f：依欄位找 { 欄位 key: 值 }（見 domain/registers.js rowFilterMatch）
 */
export function registersView({ list, canCreate, open, st, deleted = [], links = {} }) {
  if (open) return registerPage(open, st, links);
  const card = (r) => `
    <button type="button" onclick="App.regOpen(${jsArg(r.id)})" data-reg-card="${esc(r.id)}"
      class="text-left ${BOX} hover:border-blue-500 hover:bg-blue-50/40 flex flex-col gap-1 min-h-[120px] ${r.active ? '' : 'opacity-70'}">
      <span class="flex items-center gap-2 text-xl font-extrabold"><span aria-hidden="true">${esc(r.icon)}</span><span class="flex-1 min-w-0 break-words">${esc(r.name)}</span>
        ${r.active ? '' : '<span class="shrink-0 rounded-lg bg-slate-100 px-2 text-sm font-semibold text-slate-700">已停用</span>'}</span>
      ${r.desc ? `<span class="text-slate-700">${esc(r.desc)}</span>` : ''}
      <span class="mt-auto flex flex-wrap gap-x-3 gap-y-1 text-sm text-slate-600">
        <span><b class="text-slate-900">${r.count}</b> 筆${r.canViewAll ? '' : '（我登記的）'}</span>
        <span>${r.fields.length} 個欄位</span>
        ${r.lastAt ? `<span>最近：${esc(fmtTime(r.lastAt))}</span>` : ''}
        ${r.missing ? `<span class="font-bold text-amber-800">⚠ ${r.missing} 筆待補</span>` : ''}
        ${conflictOn(r.conflict) ? '<span>🗓️ 排班表</span>' : ''}
      </span>
    </button>`;
  return `
    <section class="space-y-4">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="flex-1 text-2xl font-extrabold">📒 登記表</h2>
        ${canCreate ? `<button type="button" onclick="App.regEdit()" class="${PRIMARY}">＋ 新增登記表</button>` : ''}
      </div>
      <p class="text-slate-700">自己設計欄位的紀錄表，例如訪客登記、鑰匙借用、冰箱溫度。每個欄位可以設定名稱、類型、是不是必填；申請流程結案歸檔時，也可以自動登記一筆。</p>
      ${list.length ? `<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">${list.map(card).join('')}</div>`
        : `<p class="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-6 text-center text-slate-600">${canCreate ? '還沒有登記表，按「＋ 新增登記表」開始。' : '目前沒有您可以使用的登記表。'}</p>`}
      ${deletedSection({ kind: 'register', title: '登記表', rows: deleted, note: (r) => `（${r.count} 筆）` })}
    </section>`;
}

/** 一個登記表：表格（電腦）／卡片（手機） */
function registerPage({ register: reg, rows, usedBy = [], files = null, dayCounts = null }, st, links) {
  const fields = reg.fields;
  const saved = cleanSort(reg.sort, fields) || DEFAULT_SORT;
  const sort = cleanSort(st.sort, fields) || saved;
  const visible = (r) => (!st.missing || r.missing.length) && (!st.clash || r.issues?.length) && rowMatches(reg, r, st.q) && rowFilterMatch(reg, r, st.f || {});
  const shown = sortRows(reg, rows.filter(visible), sort);
  // 🗓️ 排班表：有開 ⏱️ 時間規則的才有（預設就是排班表；切到清單會記在這台裝置）
  const hasGrid = conflictOn(reg.conflict);
  const grid = hasGrid && st.view !== 'list';
  // 📏 不符合時間規則的列（設定之前就有的、流程帶進來的、別的表後來才撞到的）：擋下來的規則紅色、只提醒的黃色
  const clashN = rows.filter((r) => r.issues?.length).length;
  const onlyOverlap = rulesOf(reg.conflict).length === 1 && rulesOf(reg.conflict)[0].type === 'overlap';
  const hard = (r) => r.issues?.some((i) => i.mode !== 'warn');
  const clashTag = (r) => (r.issues?.length ? `<span class="block text-sm font-bold ${hard(r) ? 'text-red-700' : 'text-amber-800'}">${[...new Map(r.issues.map((i) => [i.key, i])).values()].slice(0, 3).map((i) => esc(i.text)).join('<br>')}${r.issues.length > 3 ? '…' : ''}</span>` : '');
  // 表頭：點一下依這一欄排序，再點一下反過來
  const th = (key, inner, cls = '') => {
    const on = sort.key === key;
    return `<th scope="col" aria-sort="${on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}" class="px-1 py-1 ${cls}">
      <button type="button" onclick="App.regSort(${jsArg(key)})" title="依「${esc(sortLabel(reg, key))}」排序${on ? `（現在：${dirLabel(sortType(reg, key), sort.dir)}，再點一下反過來）` : ''}"
        class="w-full min-h-[40px] px-2 rounded-lg font-bold whitespace-nowrap inline-flex items-center gap-1 ${cls.includes('text-right') ? 'justify-end' : ''} hover:bg-slate-200 ${on ? 'text-blue-800' : ''}">${inner}<span aria-hidden="true" class="${on ? '' : 'opacity-30'}">${on ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}</span></button></th>`;
  };
  const missingN = rows.filter((r) => r.missing.length).length;
  // 📊 統計：筆數＋數字欄位的總和／平均（有搜尋、篩選就只算看得到的）
  const totals = regTotals(reg, shown);
  const filtered = shown.length !== rows.length;
  const firstText = fields.findIndex((f) => !isNumeric(f));
  const countText = `${filtered ? '符合' : '共'} ${totals.count} 筆`;
  const tfoot = `<tfoot class="bg-slate-100 border-t-2 border-slate-400" data-reg-total><tr>
      ${fields.map((f, i) => {
        if (i === firstText) return `<td class="px-3 py-2 font-extrabold whitespace-nowrap">📊 ${countText}</td>`;
        const c = totals.cols.find((x) => x.key === f.key);
        return `<td class="px-3 py-2 text-right tabular-nums whitespace-nowrap">${c && c.value !== null ? `<span class="block text-xs font-semibold text-slate-600">${AGG_KINDS[c.agg]}</span><b class="text-lg">${esc(c.text)}</b>` : ''}</td>`;
      }).join('')}
      <td class="px-3 py-2 font-extrabold whitespace-nowrap">${firstText < 0 ? `📊 ${countText}` : ''}</td><td></td><td></td><td></td></tr></tfoot>`;
  const statBar = `
    <div class="flex flex-wrap items-stretch gap-2" data-reg-stats aria-label="統計${filtered ? '（符合條件的列）' : ''}">
      <span class="rounded-xl border-2 border-slate-300 bg-white px-3 py-1.5"><span class="block text-xs font-semibold text-slate-600">📊 ${filtered ? '符合條件' : '筆數'}</span><b class="text-lg">${totals.count}</b> 筆${filtered ? `<span class="text-sm text-slate-600">（共 ${rows.length}）</span>` : ''}</span>
      ${totals.cols.map((c) => `<span class="rounded-xl border-2 border-indigo-200 bg-indigo-50 px-3 py-1.5"><span class="block text-xs font-semibold text-slate-600">${esc(c.label)}・${AGG_KINDS[c.agg]}${filtered ? '（符合的）' : ''}</span><b class="text-lg tabular-nums text-indigo-900">${c.value === null ? '—' : esc(c.text)}</b></span>`).join('')}
    </div>`;
  // 後端給的 canEdit／canRemove（舊的資料來源沒給：管理的人或自己登記的）
  const canEdit = (r) => r.canEdit ?? (reg.canManage || r.mine);
  const canRemove = (r) => r.canRemove ?? (reg.canManage || r.mine);
  const actions = (r) => (canEdit(r) || canRemove(r) ? `
    <span class="inline-flex gap-1">
      ${canEdit(r) ? `<button type="button" onclick="App.regRowEdit(${jsArg(r.id)})" aria-label="修改這一列" title="修改整列（附件也在這裡改）" class="${SMALL}">✏️</button>` : ''}
      ${canRemove(r) ? `<button type="button" onclick="App.regRowRemove(${jsArg(r.id)})" aria-label="刪除這一列" title="刪除" class="${SMALL} border-red-300 text-red-700 hover:bg-red-50">🗑</button>` : ''}
    </span>` : '');
  // ✏️ 點一下就改：可以改這一列、而且不是附件／自動計算的格子
  const inline = (f, r) => canEdit(r) && f.type !== 'file' && f.type !== 'calc';
  const editAttrs = (f, r) => (inline(f, r) ? `data-reg-cell="${esc(f.key)}" tabindex="0" onclick="App.regCellEdit(this)" onkeydown="App.regCellKeyOpen(event)" title="點一下直接改「${esc(f.label)}」"` : '');
  const anyInline = shown.some((r) => fields.some((f) => inline(f, r)));
  const src = (r) => (r.source?.recordId ? `<button type="button" onclick="App.openDetail(${jsArg(r.source.recordId)})" class="font-semibold text-blue-800 underline" title="${esc(r.source.workflowName || '')}">${esc(r.source.recordId)}</button>` : '');
  const miss = (r) => (r.missing.length ? `<span class="block text-sm font-bold text-amber-800">⚠ 待補：${esc(r.missing.join('、'))}</span>` : '');
  const cell = (f, r) => {
    const t = cellText(f, r.data?.[f.key]);
    const empty = !t && f.required && f.type !== 'check';
    if (f.type === 'file' && t) return `<td class="px-3 py-1 align-top">${filesView(r.data[f.key], { compact: true })}</td>`;
    const edit = inline(f, r) ? 'cursor-text hover:bg-blue-50 hover:ring-2 hover:ring-inset hover:ring-blue-400 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-700' : '';
    const clash = r.issues?.length && f.key === reg.conflict?.date;
    return `<td ${editAttrs(f, r)} class="px-3 py-2 align-top ${isNumeric(f) ? 'text-right tabular-nums' : ''} ${f.type === 'calc' ? 'font-semibold text-indigo-900' : ''} ${f.type === 'textarea' ? 'min-w-[12rem] whitespace-pre-wrap' : 'whitespace-nowrap'} ${empty ? 'bg-amber-50' : ''} ${clash ? (hard(r) ? 'bg-red-50' : 'bg-amber-50') : ''} ${edit}">${empty ? '<span class="text-amber-700">（待補）</span>' : esc(t)}${clash ? clashTag(r) : ''}</td>`;
  };
  const table = `
    <div class="hidden md:block overflow-x-auto rounded-2xl border-2 border-slate-200 bg-white" data-keep-scroll="reg-table">
      <table class="min-w-full text-left">
        <thead class="bg-slate-100 text-slate-800">
          <tr>${fields.map((f) => th(f.key, `${typeIcon(f.type)} ${esc(f.label)}${star(f)}`, isNumeric(f) ? 'text-right' : '')).join('')}
            ${th('@by', '登記人')}${th('@createdAt', '時間')}
            <th scope="col" class="px-3 py-2 font-bold whitespace-nowrap">來源單號</th><th scope="col" class="px-3 py-2"><span class="sr-only">動作</span></th></tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
          ${shown.map((r) => `<tr data-reg-row="${esc(r.id)}" class="hover:bg-slate-50">${fields.map((f) => cell(f, r)).join('')}
            <td class="px-3 py-2 align-top whitespace-nowrap">${esc(r.createdByName)}</td>
            <td class="px-3 py-2 align-top whitespace-nowrap text-sm text-slate-700">${esc(fmtTime(r.createdAt))}${r.updatedAt ? '<span class="block text-xs text-slate-500">（改過）</span>' : ''}</td>
            <td class="px-3 py-2 align-top whitespace-nowrap">${src(r)}</td>
            <td class="px-2 py-1 align-top text-right">${actions(r)}</td></tr>`).join('')}
        </tbody>
        ${tfoot}
      </table>
    </div>`;
  const cards = `
    <ul class="md:hidden space-y-2">
      ${shown.map((r) => `<li data-reg-row="${esc(r.id)}" class="rounded-2xl border-2 ${r.issues?.length ? (hard(r) ? 'border-red-400' : 'border-amber-400') : r.missing.length ? 'border-amber-400' : 'border-slate-200'} bg-white p-3">
        <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          ${fields.map((f) => {
            const t = cellText(f, r.data?.[f.key]);
            // 可以直接改的：空白的也列出來（點一下就能填）
            if (!t && !inline(f, r)) return '';
            const empty = !t ? `<span class="font-normal ${f.required && f.type !== 'check' ? 'text-amber-700' : 'text-slate-400'}">${f.required && f.type !== 'check' ? '（待補）' : '（空白）'}</span>` : '';
            const edit = inline(f, r) ? 'cursor-text rounded-lg -mx-1 px-1 min-h-[32px] hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-700' : '';
            return `<dt class="text-slate-600">${esc(f.label)}</dt><dd ${editAttrs(f, r)} class="font-semibold break-words ${f.type === 'file' ? 'min-w-0' : 'whitespace-pre-wrap'} ${edit}">${f.type === 'file' ? filesView(r.data[f.key]) : empty || esc(t)}</dd>`;
          }).join('')}
        </dl>
        ${miss(r)}${clashTag(r)}
        <div class="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <span class="flex-1">${esc(r.createdByName)}・${esc(fmtTime(r.createdAt))}${r.source?.recordId ? `・${src(r)}` : ''}</span>${actions(r)}
        </div>
      </li>`).join('')}
    </ul>`;
  const empty = `<p class="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-6 text-center text-slate-600">${rows.length ? '沒有符合的列' : reg.canAdd ? '還沒有人登記，按「＋ 登記一筆」開始。' : '還沒有資料。'}</p>`;
  return `
    <section class="space-y-3" id="reg-page">
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" onclick="App.regOpen('')" class="${BTN}">← 全部登記表</button>
        <h2 class="flex-1 min-w-[12rem] text-2xl font-extrabold">${esc(reg.icon)} ${esc(reg.name)}${reg.active ? '' : ' <span class="align-middle rounded-lg bg-slate-100 px-2 text-base font-semibold text-slate-700">已停用</span>'}</h2>
        ${reg.canAdd ? `<button type="button" onclick="App.regRowEdit('')" class="${PRIMARY}">＋ 登記一筆</button>` : ''}
        ${reg.canManage ? `<button type="button" onclick="App.regEdit(${jsArg(reg.id)})" class="${BTN}">⚙️ 設定欄位</button>` : ''}
        <button type="button" onclick="App.regPreview()" ${shown.length ? '' : 'disabled'} title="先預覽，再下載 Excel 或列印" class="${BTN}">⬇ 匯出・列印</button>
        ${reg.canAdd ? `<button type="button" onclick="App.regImport()" title="從 Excel、ODS、CSV 匯入" class="${BTN}">⬆ 匯入</button>` : ''}
      </div>
      ${reg.desc ? `<p class="text-slate-700">${esc(reg.desc)}</p>` : ''}
      ${placeBox(reg, files, links)}
      ${usedBy.length ? `<p class="rounded-xl bg-green-50 border-2 border-green-200 px-3 py-2 text-green-900 flex flex-wrap items-center gap-2">🗄️ 這些申請結案歸檔時會自動登記一筆：
        ${usedBy.map((w) => (links.settings ? `<button type="button" onclick="App.openWorkflowEditor(${jsArg(w.id)})" class="font-bold underline">${esc(w.icon || '')} ${esc(w.name)}</button>` : `<b>${esc(w.icon || '')} ${esc(w.name)}</b>`)).join('、')}</p>` : ''}
      ${reg.canViewAll ? '' : '<p class="text-sm text-slate-600">只列出您登記的資料。</p>'}
      <div class="flex flex-wrap items-center gap-2">
        ${hasGrid ? regViewSwitch(grid ? 'grid' : 'list') : ''}
        <label class="flex-1 min-w-[14rem]"><span class="sr-only">搜尋</span>
          <input id="reg-q" type="search" value="${esc(st.q)}" placeholder="🔍 搜尋任何欄位、登記人、單號" oninput="App.regFind(this.value)" class="${INPUT}"></label>
        ${missingN ? `<button type="button" onclick="App.regOnlyMissing()" aria-pressed="${st.missing ? 'true' : 'false'}"
          class="min-h-[48px] px-3 rounded-xl border-2 font-bold ${st.missing ? 'border-amber-600 bg-amber-100 text-amber-900' : 'border-amber-400 bg-white text-amber-800 hover:bg-amber-50'}">⚠ 待補 ${missingN} 筆</button>` : ''}
        ${clashN ? `<button type="button" onclick="App.regOnlyConflict()" aria-pressed="${st.clash ? 'true' : 'false'}" title="${onlyOverlap ? '時間跟別的列重疊' : '不符合 📏 時間規則'}（例如設定之前就有的）：點一下只看這些"
          class="min-h-[48px] px-3 rounded-xl border-2 font-bold ${st.clash ? 'border-red-600 bg-red-100 text-red-900' : 'border-red-400 bg-white text-red-800 hover:bg-red-50'}">${onlyOverlap ? '⏱️ 時間重疊' : '⚠ 不符合規則'} ${clashN} 筆</button>` : ''}
      </div>
      ${filterPanel(reg, rows, st)}
      ${grid ? scheduleView(reg, rows, st, visible, { counts: dayCounts, me: st.me }) : `
      ${sortBar(reg, sort, saved)}
      ${rows.length ? statBar : ''}
      ${anyInline ? `<p class="text-sm text-slate-700" data-reg-inline-hint>✏️ 點格子就能直接改：<b>Enter</b> 存、<b>Esc</b> 不改${fields.some((f) => f.type === 'textarea') ? '（多行的用 Ctrl＋Enter 存）' : ''}${fields.some((f) => f.type === 'file') ? '；附件要按那一列的 ✏️' : ''}。</p>` : ''}
      ${shown.length ? table + cards : empty}`}
    </section>`;
}

/** 📁 存放位置：紙本放哪、電子檔在哪（像歸檔一樣） */
function placeBox(reg, files, links) {
  const places = regPlaces(reg);
  const sep = files?.sep || '/';
  const path = files?.folder ? `${files.folder}${sep}${registerFilePath(reg).rel.split('/').join(sep)}` : '';
  const elec = path
    ? `<span class="block">💾 電子檔：<span class="font-mono break-all">${esc(path)}</span>
        ${files.error ? `<span class="block text-sm font-semibold text-red-800">⚠ 現在寫不進去：${esc(files.error)}</span>` : ''}</span>`
    : `<span class="block">💾 電子檔：只存在系統裡${links.storage ? '' : '（要另外存成 Excel 檔到資料夾、NAS，請找系統管理員打開「💽 存放位置 → 存成檔案」）'}</span>`;
  return `
    <div class="rounded-xl border-2 border-slate-200 bg-white px-3 py-2 flex flex-wrap items-start gap-2" data-reg-place>
      <span class="font-bold shrink-0">📁 存放位置</span>
      <span class="flex-1 min-w-[14rem] text-slate-800">
        <span class="block">${places.length ? `🗄️ 紙本：📍 ${places.map(esc).join('、')}` : '🗄️ 紙本：不用印（只做電子）'}</span>
        ${elec}
      </span>
      <span class="flex flex-wrap gap-1.5">
        ${path ? `<button type="button" onclick="App.copyText(${esc(JSON.stringify(path))})" class="${SMALL} px-3">📋 複製路徑</button>` : ''}
        ${!path && links.storage ? `<button type="button" onclick="App.jumpTo('storage')" class="${SMALL} px-3 border-blue-300 text-blue-800">💽 存成檔案 ↗</button>` : ''}
        ${reg.canManage ? `<button type="button" onclick="App.regEdit(${jsArg(reg.id)}, { focus: 'places' })" class="${SMALL} px-3">⚙️ 設定</button>` : ''}
      </span>
    </div>`;
}

/** ↕ 排序：選欄位、方向；跟預設不一樣時可以「💾 存成預設排序」（管理的人）或「↩ 回到預設」 */
function sortBar(reg, sort, saved) {
  const same = sort.key === saved.key && sort.dir === saved.dir;
  const type = sortType(reg, sort.key);
  const keys = [...reg.fields.map((f) => [f.key, `${REG_FIELD_TYPES[f.type]?.icon || '🔤'} ${f.label}`]), ...Object.entries(SORT_EXTRA).map(([k, x]) => [k, `${k === '@by' ? '✍️' : '🕒'} ${x.label}`])];
  const SEL = 'min-h-[44px] rounded-xl border-2 border-slate-300 px-2 bg-white font-semibold';
  return `
    <div class="flex flex-wrap items-center gap-2" data-reg-sort>
      <span class="font-extrabold">↕ 排序</span>
      <label class="sr-only" for="reg-sort-key">依哪一欄排序</label>
      <select id="reg-sort-key" onchange="App.regSort(this.value, '')" class="${SEL}">${keys.map(([k, l]) => `<option value="${esc(k)}" ${k === sort.key ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
      <label class="sr-only" for="reg-sort-dir">方向</label>
      <select id="reg-sort-dir" onchange="App.regSort(${jsArg(sort.key)}, this.value)" class="${SEL}">
        ${['asc', 'desc'].map((d) => `<option value="${d}" ${sort.dir === d ? 'selected' : ''}>${d === 'asc' ? '↑' : '↓'} ${dirLabel(type, d)}</option>`).join('')}</select>
      ${same ? `<span class="text-sm text-slate-600">${reg.sort ? '（這個登記表的預設排序）' : '（預設：新登記的在上面）'}</span>`
        : `${reg.canManage ? `<button type="button" onclick="App.regSortSave()" class="min-h-[44px] px-3 rounded-xl border-2 border-blue-700 bg-blue-700 text-white font-bold hover:bg-blue-800">💾 存成預設排序</button>` : ''}
          <button type="button" onclick="App.regSortReset()" class="${SMALL} px-3">↩ 回到預設</button>
          <span class="text-sm text-slate-600">${reg.canManage ? '存起來之後，大家打開都照這樣排，Excel 檔也一樣' : '已幫你記住，下次打開還是這樣排'}</span>`}
    </div>`;
}

/** 🔎 依欄位找：每個欄位照它的類型給篩選方式 */
function filterPanel(reg, rows, st) {
  const f0 = st.f || {};
  const n = activeFilters(reg, f0).length;
  const IN = 'w-full min-h-[44px] rounded-xl border-2 border-slate-300 px-2 bg-white';
  const val = (k, part) => esc((part ? f0[k]?.[part] : f0[k]) ?? '');
  const ctl = (f) => {
    const k = f.key;
    const id = (part = 'v') => `rf-${esc(k)}-${part}`;
    const set = (part) => `App.regFilter(${jsArg(k)}, this.value${part ? `, '${part}'` : ''})`;
    switch (FILTER_KIND[f.type] || 'text') {
      case 'yesno': {
        const seg = (v, label) => `<button type="button" onclick="App.regFilter(${jsArg(k)}, '${v}')" aria-pressed="${(f0[k] || '') === v}"
          class="flex-1 min-h-[44px] font-bold ${(f0[k] || '') === v ? 'bg-slate-800 text-white' : 'bg-white hover:bg-slate-100'}">${label}</button>`;
        return `<div class="flex rounded-xl border-2 border-slate-800 overflow-hidden" role="group" aria-label="${esc(f.label)}">${seg('', '全部')}${seg('yes', '是')}${seg('no', '否')}</div>`;
      }
      case 'pick': {
        const opts = [...new Set([...(f.options || []), ...rows.map((r) => cellText(f, r.data?.[k])).filter(Boolean)])];
        return `<select id="${id()}" onchange="${set()}" class="${IN}"><option value="">全部</option>${opts.map((o) => `<option ${String(f0[k] || '') === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      }
      case 'range': {
        const [a, b, ta, tb, type] = isNumeric(f) ? ['min', 'max', '最少', '最多', 'text" inputmode="decimal'] : ['from', 'to', '從', '到', f.type];
        const ev = isNumeric(f) ? 'oninput' : 'onchange';
        // 空的日期框瀏覽器會用淡色顯示今天，看起來像有填：上面寫清楚「不限」
        const one = (part, t) => {
          const empty = !String(f0[k]?.[part] ?? '').trim();
          return `<label class="block min-w-0"><span class="block text-sm ${empty ? 'text-slate-600' : 'font-bold text-blue-800'}">${t}${empty ? '（不限）' : ''}</span>
            <input id="${id(part)}" type="${type}" aria-label="${esc(f.label)} ${t}" placeholder="不限" value="${val(k, part)}" ${ev}="${set(part)}" class="${IN} ${empty && !isNumeric(f) ? 'text-slate-400' : ''}"></label>`;
        };
        return `<div class="grid grid-cols-2 gap-2">${one(a, ta)}${one(b, tb)}</div>`;
      }
      default:
        return `<input id="${id()}" type="search" placeholder="包含…" value="${val(k)}" oninput="${set()}" class="${IN}">`;
    }
  };
  const label = (f) => `${REG_FIELD_TYPES[f.type]?.icon || '🔤'} ${esc(f.label)}${f.type === 'date' || f.type === 'time' ? '<span class="font-normal text-slate-600">（範圍）</span>' : ''}`;
  const cell = (f) => `<div class="space-y-1 ${activeFilters(reg, { [f.key]: f0[f.key] }).length ? 'rounded-xl bg-blue-50 p-2 -m-2' : ''}"><span class="block font-semibold text-slate-800">${label(f)}</span>${ctl(f)}</div>`;
  return `
    <details class="rounded-2xl border-2 ${n ? 'border-blue-500' : 'border-slate-200'} bg-white" ${st.fOpen || n ? 'open' : ''} ontoggle="App.regFilterOpen(this.open)" data-reg-filter>
      <summary class="cursor-pointer list-none p-3 min-h-[52px] flex flex-wrap items-center gap-2">
        <span class="font-extrabold">🔎 依欄位找</span>
        ${n ? `<span class="rounded-full bg-blue-700 px-2 text-sm font-bold text-white">${n} 個條件</span>` : '<span class="text-sm text-slate-600">日期找範圍、選單直接選、是／否一鍵切換</span>'}
        <span class="ml-auto font-semibold text-blue-800"><span class="if-closed">▾ 展開</span><span class="if-open">▴ 收起</span></span>
      </summary>
      <div class="px-3 pb-3 space-y-3">
        <div class="grid gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          ${reg.fields.map(cell).join('')}
          <div class="space-y-1 ${f0['@by'] ? 'rounded-xl bg-blue-50 p-2 -m-2' : ''}"><span class="block font-semibold text-slate-800">✍️ 登記人</span>
            <input id="rf-by-v" type="search" placeholder="包含…" value="${esc(f0['@by'] || '')}" oninput="App.regFilter('@by', this.value)" class="${IN}"></div>
        </div>
        ${n ? `<button type="button" onclick="App.regFilterClear()" class="${SMALL} px-3">✕ 清除條件</button>` : ''}
      </div>
    </details>`;
}

/**
 * ✏️ 表格上直接改一格：依欄位類型給輸入框（Enter 存、Esc 不改、離開也會存）
 * @param {object} f 欄位 @param {any} v 現在的值 @param {{ unitNames?: string[] }} [opt]
 */
export function cellEditor(f, v, { unitNames = [] } = {}) {
  const BOX = 'w-full min-w-[7rem] min-h-[40px] rounded-lg border-2 border-blue-700 bg-white px-2 font-normal text-base';
  const common = `data-cell-input aria-label="${esc(f.label)}" onkeydown="App.regCellKey(event)" onblur="App.regCellSave(this)"`;
  const val = v === undefined || v === null ? '' : String(v);
  if (f.type === 'check') {
    const cur = v === undefined || v === '' ? '' : cellText(f, v) === '是' ? 'true' : 'false';
    return `<select ${common} onchange="App.regCellSave(this)" class="${BOX}">${f.required ? '' : `<option value="" ${cur === '' ? 'selected' : ''}>（空白）</option>`}
      <option value="true" ${cur === 'true' ? 'selected' : ''}>是</option><option value="false" ${cur === 'false' ? 'selected' : ''}>否</option></select>`;
  }
  if (f.type === 'select') {
    const opts = [...(f.options || [])];
    if (val && !opts.includes(val)) opts.unshift(val); // 流程帶進來、不在選項裡的值
    return `<select ${common} onchange="App.regCellSave(this)" class="${BOX}"><option value="">${f.required ? '請選擇…' : '（空白）'}</option>${opts.map((o) => `<option ${val === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  }
  if (f.type === 'textarea') return `<textarea ${common} rows="3" maxlength="${REG_LIMITS.textarea}" class="${BOX} min-w-[14rem] py-1">${esc(val)}</textarea>`;
  const type = { date: 'date', time: 'time', phone: 'tel' }[f.type] || 'text';
  const extra = f.type === 'number' ? 'inputmode="decimal"' : f.type === 'phone' ? 'inputmode="tel" maxlength="30"' : `maxlength="${REG_LIMITS.text}"`;
  const list = f.type === 'unit' && unitNames.length;
  return `<input type="${type}" ${common} ${extra} ${list ? 'list="reg-cell-units"' : ''} value="${esc(val)}" class="${BOX} ${isNumeric(f) ? 'text-right' : ''}">${list ? `<datalist id="reg-cell-units">${unitNames.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>` : ''}`;
}

/* ======================================================================
 * 登記一筆／修改
 * ====================================================================== */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** @param {object|null} row 修改的那一列（null＝新的：日期、時間先帶今天、現在） */
export function rowModal(reg, row = null, { me = '', myUnit = '', unitNames = [], prefill = {} } = {}, errors = {}) {
  const v = (f) => {
    if (row) return row.data?.[f.key];
    if (prefill[f.key] !== undefined) return prefill[f.key]; // 🗓️ 排班表的空白格 ＋：那天、那個人、上一筆的時間
    if (f.type === 'date') return today();
    if (f.type === 'time') return nowHM();
    if (f.type === 'person') return me;
    if (f.type === 'unit') return myUnit;
    return '';
  };
  const input = (f) => {
    const id = `reg-f-${f.key}`;
    const val = v(f);
    const attrs = `id="${id}" data-reg-field="${esc(f.key)}" ${f.required ? 'required aria-required="true"' : ''} ${errors[f.key] ? 'aria-invalid="true"' : ''}`;
    const err = `<p data-reg-err="${esc(f.key)}" class="${errors[f.key] ? '' : 'hidden'} mt-1 text-sm font-bold text-red-700">⚠ ${esc(errors[f.key] || '')}</p>`;
    const hint = f.hint ? `<p class="text-sm text-slate-600">${esc(f.hint)}</p>` : '';
    if (f.type === 'check') {
      return `<label class="flex items-center gap-3 min-h-[48px] cursor-pointer"><input type="checkbox" ${attrs} ${val === true ? 'checked' : ''} class="w-7 h-7 accent-blue-700">
        <span class="font-bold">${esc(f.label)}${star(f)}</span></label>${hint}${err}`;
    }
    if (f.type === 'calc') { // 🧮 不用填：上面的數字一改就跟著算（存的時候系統再算一次）
      const has = val !== undefined && val !== null && val !== '';
      return `<p class="font-bold mb-1">🧮 ${esc(f.label)} <span class="font-normal text-sm text-slate-600">（自動計算）</span></p>${hint}
        <output id="${id}" data-calc="${esc(JSON.stringify(f.formula || []))}" data-prefix="reg-f" data-dec="${f.decimals ?? 0}" data-suffix="${esc(f.suffix || '')}" data-value="${has ? esc(val) : ''}" aria-live="polite"
          class="flex items-center min-h-[52px] rounded-xl border-2 border-indigo-300 bg-indigo-50 px-3 text-2xl font-extrabold text-indigo-900">${esc(has ? calcText(f, val) : '—')}</output>`;
    }
    const label = `<label for="${id}" class="block font-bold mb-1">${esc(f.label)}${star(f)}</label>`;
    if (f.type === 'file') return `<p class="font-bold mb-1">📎 ${esc(f.label)}${star(f)}</p>${hint}${fileInputHtml(id, val, FILE_LIMITS.perField, `data-reg-field="${esc(f.key)}"`)}${err}`;
    if (f.type === 'textarea') return `${label}${hint}<textarea ${attrs} rows="3" maxlength="${REG_LIMITS.textarea}" class="${INPUT} py-2">${esc(val ?? '')}</textarea>${err}`;
    if (f.type === 'select') {
      const opts = [...(f.options || [])];
      if (val && !opts.includes(String(val))) opts.unshift(String(val)); // 流程帶進來、不在選項裡的值
      return `${label}${hint}<select ${attrs} class="${INPUT}"><option value="">請選擇…</option>${opts.map((o) => `<option ${String(val) === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>${err}`;
    }
    const type = { number: 'text', date: 'date', time: 'time', phone: 'tel' }[f.type] || 'text';
    const extra = f.type === 'number' ? 'inputmode="decimal"' : f.type === 'phone' ? 'inputmode="tel" maxlength="30"' : `maxlength="${REG_LIMITS.text}"`;
    const list = f.type === 'unit' && unitNames.length ? `list="reg-units"` : '';
    return `${label}${hint}<input type="${type}" ${attrs} ${extra} ${list} value="${esc(val ?? '')}" class="${INPUT}">${list ? `<datalist id="reg-units">${unitNames.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>` : ''}${err}`;
  };
  return `
    <form class="flex flex-col max-h-[90vh]" onsubmit="event.preventDefault(); App.regRowSave(${jsArg(row?.id || '')})" novalidate>
      <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3 z-10">
        <h2 class="flex-1 text-xl font-extrabold">${esc(reg.icon)} ${esc(reg.name)}・${row ? '修改' : '登記一筆'}</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <div class="px-5 py-4 overflow-y-auto space-y-4">
        ${row?.source?.recordId ? `<p class="rounded-xl bg-green-50 px-3 py-2 text-green-900">🗄️ 由申請 ${esc(row.source.recordId)}（${esc(row.source.workflowName || '')}）歸檔時登記</p>` : ''}
        ${reg.fields.map((f) => `<div>${input(f)}</div>`).join('')}
        <p class="text-sm text-slate-600"><span class="text-red-700">＊</span> 是必填${conflictOn(reg.conflict) ? `<span class="block">⏱️ ${esc(describeConflict(reg.conflict, reg.fields))}</span>` : ''}</p>
        <p data-reg-msg role="alert" class="hidden whitespace-pre-line rounded-xl border-2 border-red-500 bg-red-50 px-3 py-2 font-bold text-red-800"></p>
      </div>
      <div class="sticky bottom-0 bg-white border-t-2 border-slate-200 px-5 py-3 flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">${row ? '儲存修改' : '登記'}</button>
      </div>
    </form>`;
}

/* ======================================================================
 * ⚙️ 設定欄位
 * ====================================================================== */
/** 📁 存放位置（跟 🗄️ 歸檔目標一樣：💾 只做電子／🗄️ 紙本＋電子，紙本可以放好幾個地方） */
function placesEditor(d, locations) {
  const places = d.places || [];
  const paper = places.length > 0;
  const kind = (k, icon, label, hint) => `
    <label class="flex items-start gap-3 min-h-[48px] py-1 cursor-pointer">
      <input type="radio" name="reg-kind" value="${k}" ${(k === 'paper') === paper ? 'checked' : ''} onchange="App.regPlaceKind(this.value)" class="w-6 h-6 mt-0.5 accent-blue-700">
      <span><b>${icon} ${label}</b><span class="block text-sm text-slate-600">${hint}</span></span>
    </label>`;
  return `
    <fieldset class="rounded-2xl border-2 border-slate-300 bg-white p-3" data-reg-places>
      <legend class="px-1 font-extrabold">📁 存放位置</legend>
      ${kind('electronic', '💾', '只做電子', '只存在系統裡（和 💽 存成檔案的資料夾），不用印紙本')}
      ${kind('paper', '🗄️', '紙本＋電子', '系統裡有一份，紙本要印出來放到實體位置')}
      ${paper ? `<div class="mt-1 pl-9 space-y-2">
        <span class="block font-bold">紙本放在哪</span>
        ${places.map((n, i) => `<div class="flex gap-2">
          <input id="reg-place-${i}" value="${esc(n)}" maxlength="${REG_LIMITS.place}" list="reg-place-list" placeholder="例：秘書室 檔案櫃" aria-label="第 ${i + 1} 個存放地點" oninput="App.regPlace(${i}, this.value)" class="${INPUT} flex-1 min-w-0">
          ${i ? `<button type="button" onclick="App.regPlaceRemove(${i})" aria-label="不放這裡" class="w-12 h-12 shrink-0 rounded-xl border-2 border-slate-300 text-red-800 hover:bg-red-50">✕</button>` : ''}</div>`).join('')}
        ${places.length < REG_LIMITS.places ? `<button type="button" onclick="App.regPlaceAdd()" class="min-h-[44px] px-3 rounded-xl border-2 border-dashed border-amber-500 bg-white text-amber-900 font-semibold hover:bg-amber-50">＋ 再放一個地點</button>` : ''}
        ${locations.length ? `<datalist id="reg-place-list">${locations.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
          <p class="text-sm text-slate-600">可以直接選歸檔用的存放地點，或打一個新的。</p>` : ''}
      </div>` : ''}
      <p class="mt-2 text-sm text-slate-600">💾 電子檔：「💽 存放位置 → 存成檔案」打開時，會存成 <span class="font-mono">${esc(registerFilePath(d).rel)}</span>，有人登記就自動更新。</p>
    </fieldset>`;
}

/**
 * @param {{ draft: object, undo: any[], dirty: boolean, users: object[]|null, org: object, canDelete: boolean }} st
 *   users：null＝沒有權限看人員清單（就不顯示「誰可以用」）
 */
export function registerEditModal(st) {
  const d = st.draft;
  const fieldCard = (f, i) => `
    <li class="rounded-2xl border-2 ${f.required ? 'border-blue-400' : 'border-slate-300'} bg-white p-3 space-y-2" data-reg-def="${i}">
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="text-lg font-bold text-slate-500 w-7 text-center" aria-hidden="true">${i + 1}</span>
        <input value="${esc(f.label)}" maxlength="${REG_LIMITS.label}" aria-label="第 ${i + 1} 個欄位的名稱" placeholder="欄位名稱，例如：訪客姓名" oninput="App.regDef(${i}, 'label', this.value)"
          class="flex-1 min-w-[10rem] min-h-[44px] rounded-xl border-2 border-slate-300 px-2 text-lg font-bold bg-white">
        ${groupPicker({ id: `reg-ft-${i}`, small: true, groups: regTypeGroups(), input: { id: `reg-ftv-${i}`, value: f.type, onchange: `App.regDef(${i}, 'type', this.value, true)` } })}
      </div>
      <div class="flex flex-wrap items-center gap-2">
        ${f.type === 'calc' ? '<span class="inline-flex items-center min-h-[44px] pr-2 text-slate-700">🧮 系統算，不用填</span>' : `<label class="inline-flex items-center gap-2 min-h-[44px] pr-2 cursor-pointer font-semibold"><input type="checkbox" class="w-6 h-6 accent-blue-700" ${f.required ? 'checked' : ''} onchange="App.regDef(${i}, 'required', this.checked, true)">必填</label>`}
        <input value="${esc(f.hint || '')}" maxlength="${REG_LIMITS.hint}" aria-label="第 ${i + 1} 個欄位的說明" placeholder="說明（選填，填的時候會看到）" oninput="App.regDef(${i}, 'hint', this.value)"
          class="flex-1 min-w-[10rem] min-h-[44px] rounded-xl border-2 border-slate-300 px-2 bg-white">
        <span class="ml-auto flex gap-1">
          <button type="button" onclick="App.regDefMove(${i}, -1)" ${i === 0 ? 'disabled' : ''} aria-label="往前" class="${SMALL}">↑</button>
          <button type="button" onclick="App.regDefMove(${i}, 1)" ${i === d.fields.length - 1 ? 'disabled' : ''} aria-label="往後" class="${SMALL}">↓</button>
          <button type="button" onclick="App.regDefRemove(${i})" aria-label="拿掉欄位 ${esc(f.label)}" class="${SMALL} border-red-300 text-red-700 hover:bg-red-50">✕</button>
        </span>
      </div>
      ${f.type === 'select' ? optionsEditor({ ns: 'reg', i, options: f.options, label: '選項（登記的人從這裡選）', ph: '打一個選項，按 Enter 加入（例：已歸還）', max: REG_LIMITS.options, maxLen: REG_LIMITS.option }) : ''}
      ${f.type === 'calc' ? calcEditor(f, i, d.fields, { ns: 'reg', note: '登記的時候即時算給他看，存的時候系統再算一次；改了公式，舊的列也照新的算。' }) : ''}
      ${isNumeric(f) ? `<label class="flex flex-wrap items-center gap-2 text-sm"><span class="font-semibold text-slate-700">📊 表格最下面</span>
        <select onchange="App.regDef(${i}, 'agg', this.value, true)" aria-label="第 ${i + 1} 個欄位在表格最下面的統計" class="min-h-[40px] rounded-lg border-2 border-slate-300 px-2 bg-white">
          ${Object.entries(AGG_KINDS).map(([k, t]) => `<option value="${k}" ${aggOf(f) === k ? 'selected' : ''}>${k === 'sum' ? `${t}（預設）` : t}</option>`).join('')}</select>
        <span class="text-slate-600">有搜尋、篩選時只算符合的列</span></label>` : ''}
    </li>`;
  // ✏️ 登記的人能不能改／刪自己登記的（預設可以；關掉＝登記後只有下面「誰可以修改全部的列」和管理的人能改）
  const ownSwitch = `<div class="flex flex-wrap items-center gap-2">${onOffSwitch(d.own_edit !== false, 'App.regDef(-1, \'own_edit\', ' + (d.own_edit === false) + ', true)', '登記的人可以改自己登記的')}
      <span class="text-slate-700"><b>登記的人可以改、刪自己登記的</b>${d.own_edit !== false ? '' : '：<span class="font-semibold text-amber-800">關閉，登記之後只有「誰可以修改全部的列」和管理的人能改</span>'}</span></div>`;
  const pickers = st.users ? `
    <details class="rounded-2xl border-2 border-slate-300 bg-white" ${st.openAccess ? 'open' : ''} ontoggle="App.regAccessToggle(this.open)">
      <summary class="cursor-pointer list-none p-3 min-h-[52px] flex flex-wrap items-center gap-2"><span class="font-extrabold">👥 誰可以用</span>
        <span class="text-sm text-slate-600">登記：${d.add_by?.includes('everyone') ? '所有人' : `${(d.add_by || []).length} 項`}・看全部：${(d.view_by || []).length} 項・改全部：${(d.edit_by || []).length} 項・管理：${(d.managers || []).length} 項${d.own_edit === false ? '・自己登記的不能改' : ''}</span>
        <span class="ml-auto font-semibold text-blue-800"><span class="if-closed">▾ 展開</span><span class="if-open">▴ 收起</span></span></summary>
      <div class="px-3 pb-3 space-y-3">
        ${ownSwitch}
        <div class="grid gap-3 lg:grid-cols-2">
          ${accessPicker('reg-add', d.add_by || [], { users: st.users, legend: '✏️ 誰可以登記', hint: '沒有勾＝只有管理的人', allowEveryone: true, org: st.org })}
          ${accessPicker('reg-view', d.view_by || [], { users: st.users, legend: '👀 誰看得到全部的列', hint: '自己登記的每個人都看得到', allowEveryone: true, org: st.org })}
          ${accessPicker('reg-edit', d.edit_by || [], { users: st.users, legend: '📝 誰可以修改全部的列', hint: '在表格上直接點格子改任何一列（也看得到全部）；刪除別人的列還是只有管理的人', allowEveryone: true, org: st.org })}
          ${accessPicker('reg-mgr', d.managers || [], { users: st.users, legend: '⚙️ 誰可以管理', hint: '改欄位、改／刪任何一列；有「設定登記表」權限的人本來就可以', org: st.org })}
        </div>
      </div>
    </details>` : `${ownSwitch}<p class="text-sm text-slate-600">「誰可以登記／看全部／修改全部的列」要有「設定登記表」權限才能改。</p>`;
  return `
    <div class="flex flex-col max-h-[90vh]" data-reg-edit>
      <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3 z-10">
        <h2 class="flex-1 text-xl font-extrabold">⚙️ ${d.id ? `設定「${esc(d.name)}」` : '新增登記表'}</h2>
        <button type="button" onclick="App.regEditClose()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <div class="px-5 py-3 overflow-y-auto space-y-3">
        ${st.errors?.length ? `<div role="alert" class="rounded-xl border-2 border-red-400 bg-red-50 p-3 text-red-900"><p class="font-bold">⚠ 請修正：</p><ul class="list-disc pl-5">${st.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
        <div class="grid gap-2 sm:grid-cols-[auto_1fr]">
          <label class="block"><span class="block font-bold mb-1">圖示</span>
            <select onchange="App.regDef(-1, 'icon', this.value)" class="min-h-[48px] rounded-xl border-2 border-slate-400 px-2 bg-white text-xl">
              ${[...new Set([d.icon || '📒', ...REG_ICONS])].map((ic) => `<option ${ic === d.icon ? 'selected' : ''}>${ic}</option>`).join('')}</select></label>
          <label class="block"><span class="block font-bold mb-1">名稱</span>
            <input id="reg-name" value="${esc(d.name)}" maxlength="${REG_LIMITS.name}" placeholder="例：訪客登記" oninput="App.regDef(-1, 'name', this.value)" class="${INPUT} text-lg font-bold"></label>
        </div>
        <label class="block"><span class="block font-bold mb-1">說明（選填）</span>
          <input value="${esc(d.desc || '')}" maxlength="60" placeholder="例：外來訪客進出請登記" oninput="App.regDef(-1, 'desc', this.value)" class="${INPUT}"></label>
        ${placesEditor(d, st.locations || [])}
        ${d.id ? `<div class="flex flex-wrap items-center gap-2">${onOffSwitch(d.active !== false, 'App.regDef(-1, \'active\', ' + (d.active === false) + ', true)', '使用中')}<span class="text-slate-700">${d.active !== false ? '使用中：可以登記' : '停用：看得到舊資料，但不能再登記（流程歸檔也不會登記）'}</span></div>` : ''}
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="flex-1 text-lg font-extrabold">欄位（${d.fields.length}）</h3>
          <button type="button" onclick="App.regUndo()" ${st.undo.length ? '' : 'disabled'} class="${BTN}">↩ 復原</button>
        </div>
        <ol class="space-y-2">${d.fields.map(fieldCard).join('')}</ol>
        ${groupPicker({ id: 'reg-add-field', label: '＋ 新增欄位（選種類）', close: true, groups: regTypeGroups(), pick: (k) => `App.regDefAdd(${JSON.stringify(k)})` })}
        <div class="rounded-2xl border-2 ${d.conflict?.enabled ? 'border-green-600' : 'border-slate-300'} bg-white p-3">${conflictSettings({ ns: 'reg', c: d.conflict, fields: d.fields, extra: ['@by'], sources: st.cfSources || [] })}</div>
        ${pickers}
        ${d.id && st.canDelete ? `<div class="pt-2 border-t-2 border-slate-100"><button type="button" onclick="App.regRemove(${jsArg(d.id)})" class="min-h-[44px] px-3 rounded-xl border-2 border-red-600 text-red-700 font-semibold hover:bg-red-50">🗑 刪除這個登記表</button></div>` : ''}
      </div>
      <div class="sticky bottom-0 bg-white border-t-2 border-slate-200 px-5 py-3 flex gap-3">
        <button type="button" onclick="App.regEditClose()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="button" onclick="App.regSave()" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">${d.id ? '儲存' : '建立'}</button>
      </div>
    </div>`;
}

/* ======================================================================
 * ⬆ 匯入：選檔 → 欄位對應（自動對好，可以改）→ 預覽（新增／重複／有問題）→ 匯入
 * ====================================================================== */
/**
 * @param {{ reg: object, fileName?: string, sheets?: { name: string, rows: any[][] }[], sheetIdx?: number, plan?: object|null, loading?: boolean, error?: string, show?: 'all'|'bad' }} st
 *   plan：domain/registers.js importPlan 的結果
 */
export function importModal(st) {
  const { reg, plan } = st;
  const head = `
    <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3 z-10">
      <h2 class="flex-1 text-xl font-extrabold">⬆ 匯入到「${esc(reg.icon)} ${esc(reg.name)}」</h2>
      <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
    </div>`;
  const pick = `
    <label for="ri-file" ondragover="event.preventDefault(); this.classList.add('ring-4')" ondragleave="this.classList.remove('ring-4')" ondrop="App.regImportDrop(event)"
      class="block cursor-pointer rounded-2xl border-2 border-dashed border-blue-500 bg-blue-50/50 p-6 text-center ring-blue-300 hover:bg-blue-50">
      <span class="block text-4xl" aria-hidden="true">📄</span>
      <span class="block text-lg font-bold">把 Excel（.xlsx）、.ods、.csv 拖到這裡，或點一下選檔案</span>
      <span class="block text-sm text-slate-600 mt-1">第一列（或標題下面那一列）要是欄名，跟登記表的欄位名稱一樣就會自動對上</span>
      <input id="ri-file" type="file" accept=".xlsx,.ods,.csv,.numbers,text/csv" class="sr-only" onchange="App.regImportFile(this)">
    </label>`;
  const tips = `
    <div class="flex flex-wrap items-center gap-2 text-sm text-slate-700">
      <button type="button" onclick="App.regImportTemplate()" class="${SMALL} px-3">⬇ 下載空白範本</button>
      <span>「⬇ 匯出」的檔案也可以直接匯回來：一模一樣的列會略過，不會變兩份。</span>
    </div>`;
  if (!st.fileName || st.error) {
    return `<div class="flex flex-col max-h-[90vh]">${head}
      <div class="px-5 py-4 overflow-y-auto space-y-3">
        ${st.error ? `<p role="alert" class="rounded-xl border-2 border-red-400 bg-red-50 px-3 py-2 font-semibold text-red-900">⚠ ${esc(st.fileName ? `「${st.fileName}」：` : '')}${esc(st.error)}</p>` : ''}
        ${pick}${tips}
      </div></div>`;
  }
  if (st.loading || !plan) return `<div class="flex flex-col">${head}<p class="p-8 text-center text-lg">⏳ 讀取「${esc(st.fileName)}」…</p></div>`;
  const fields = reg.fields;
  const colName = (i) => (i >= 0 ? (plan.headers[i] || `第 ${i + 1} 欄`) : '');
  const mapRow = (f) => {
    const col = plan.map[f.key] ?? -1;
    const warn = col < 0 && f.required;
    return `<label class="flex flex-wrap items-center gap-2 rounded-xl border-2 ${col >= 0 ? 'border-green-300 bg-green-50' : warn ? 'border-amber-400 bg-amber-50' : 'border-slate-200 bg-white'} px-2 py-1">
      <span class="min-w-[7rem] font-bold">${typeIcon(f.type)} ${esc(f.label)}${star(f)}</span>
      <span aria-hidden="true">←</span>
      <select onchange="App.regImportMap(${jsArg(f.key)}, this.value)" aria-label="「${esc(f.label)}」從檔案的哪一欄來" class="flex-1 min-w-[8rem] min-h-[40px] rounded-lg border-2 border-slate-300 px-2 bg-white">
        <option value="-1" ${col < 0 ? 'selected' : ''}>— 不匯入（留空）—</option>
        ${plan.headers.map((h, i) => `<option value="${i}" ${col === i ? 'selected' : ''}>${esc(h || `第 ${i + 1} 欄`)}</option>`).join('')}
      </select>
      ${warn ? '<span class="w-full text-sm font-semibold text-amber-900">⚠ 必填的欄位沒有對上：這些列都會變成「有問題」</span>' : ''}
    </label>`;
  };
  const c = plan.counts;
  const order = { bad: 0, new: 1, dup: 2 };
  const list = plan.rows.filter((r) => st.show !== 'bad' || r.status === 'bad').slice().sort((a, b) => order[a.status] - order[b.status] || a.line - b.line);
  const LIMIT = 100;
  const badge = { new: '<span class="font-bold text-green-800">✓ 新增</span>', dup: '<span class="text-slate-600">↷ 重複</span>', bad: '<span class="font-bold text-red-800">⚠ 有問題</span>' };
  const cell = (r, f) => {
    const e = r.errors?.[f.key];
    const t = cellText(f, r.data?.[f.key]);
    return `<td class="px-2 py-1 align-top ${e ? 'bg-red-50' : ''} ${f.type === 'textarea' ? 'min-w-[10rem]' : 'whitespace-nowrap'}">${esc(t)}${e ? `<span class="block text-xs font-bold text-red-800">⚠ ${esc(e)}</span>` : ''}</td>`;
  };
  const table = `
    <div class="overflow-x-auto rounded-xl border-2 border-slate-200 bg-white">
      <table class="min-w-full text-left text-sm">
        <thead class="bg-slate-100"><tr><th class="px-2 py-1 whitespace-nowrap">檔案第幾列</th><th class="px-2 py-1">狀態</th>${fields.map((f) => `<th class="px-2 py-1 whitespace-nowrap">${esc(f.label)}</th>`).join('')}</tr></thead>
        <tbody class="divide-y divide-slate-200">${list.slice(0, LIMIT).map((r) => `<tr class="${r.status === 'dup' ? 'opacity-60' : ''}"><td class="px-2 py-1 tabular-nums">${r.line}</td><td class="px-2 py-1 whitespace-nowrap">${badge[r.status]}</td>${fields.map((f) => cell(r, f)).join('')}</tr>`).join('')}</tbody>
      </table>
    </div>
    ${list.length > LIMIT ? `<p class="text-sm text-slate-600">只列出前 ${LIMIT} 列（共 ${list.length} 列）；全部都會照上面的數字處理。</p>` : ''}`;
  return `
    <div class="flex flex-col max-h-[90vh]" data-reg-import>
      ${head}
      <div class="px-5 py-4 overflow-y-auto space-y-4">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-bold">📄 ${esc(st.fileName)}</span>
          ${st.sheets.length > 1 ? `<label class="inline-flex items-center gap-1">工作表
            <select onchange="App.regImportSheet(Number(this.value))" class="min-h-[40px] rounded-lg border-2 border-slate-300 px-2 bg-white">${st.sheets.map((s, i) => `<option value="${i}" ${i === st.sheetIdx ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>` : ''}
          <label class="${SMALL} px-3 inline-flex items-center cursor-pointer">換一個檔案<input type="file" accept=".xlsx,.ods,.csv,.numbers,text/csv" class="sr-only" onchange="App.regImportFile(this)"></label>
        </div>
        <section class="space-y-2">
          <h3 class="font-extrabold">① 欄位對應 <span class="font-normal text-sm text-slate-600">（名稱一樣的已經幫你對好；不對可以改）</span></h3>
          <div class="grid gap-2 md:grid-cols-2">${fields.filter((f) => f.type !== 'calc').map(mapRow).join('')}</div>
          ${plan.unused.length ? `<p class="text-sm text-slate-600">檔案裡這些欄沒有用到：${esc(plan.unused.join('、'))}</p>` : ''}
        </section>
        <section class="space-y-2">
          <h3 class="font-extrabold">② 預覽</h3>
          <div class="flex flex-wrap gap-2">
            <span class="rounded-xl border-2 border-green-600 bg-green-50 px-3 py-1 font-bold text-green-900">✓ 新增 ${c.new} 筆</span>
            ${c.dup ? `<span class="rounded-xl border-2 border-slate-300 bg-white px-3 py-1 text-slate-700">↷ 重複 ${c.dup} 筆（已經有了，略過）</span>` : ''}
            ${c.bad ? `<button type="button" onclick="App.regImportShow(${jsArg(st.show === 'bad' ? 'all' : 'bad')})" aria-pressed="${st.show === 'bad'}" class="rounded-xl border-2 border-red-500 ${st.show === 'bad' ? 'bg-red-100' : 'bg-red-50'} px-3 py-1 font-bold text-red-900">⚠ 有問題 ${c.bad} 筆（不會匯入）${st.show === 'bad' ? '・顯示全部' : '・只看這些'}</button>` : ''}
          </div>
          ${plan.tooMany ? `<p class="rounded-xl border-2 border-amber-400 bg-amber-50 px-3 py-2 text-amber-900">⚠ 一次最多匯入 ${plan.rows.length} 筆，後面的請分次匯入。</p>` : ''}
          ${c.bad ? '<p class="text-sm text-slate-700">有問題的列：可以在 Excel 改好再匯入一次（已經匯進來的會當成重複略過），或之後在登記表上「✏️ 修改」。</p>' : ''}
          ${plan.rows.length ? table : '<p class="rounded-xl border-2 border-dashed border-slate-300 p-4 text-center text-slate-600">檔案裡沒有資料（欄名下面是空的，或欄位都沒對上）</p>'}
        </section>
      </div>
      <div class="sticky bottom-0 bg-white border-t-2 border-slate-200 px-5 py-3 flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="button" id="ri-go" onclick="App.regImportGo()" ${c.new ? '' : 'disabled'} class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold disabled:opacity-40">⬆ 匯入 ${c.new} 筆</button>
      </div>
    </div>`;
}
