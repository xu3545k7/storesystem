/** 畫面 5：歷史紀錄搜尋與 CSV 匯出 */
import { esc } from '../../shared/html.js';
import { fmtTime, fmtDate } from '../../shared/time.js';
import { STATUS } from '../../domain/constants.js';
import { isExpired } from '../../domain/archives.js';
import { flowOf, activeTasks, summaryOf } from '../../domain/workflows.js';
import { RECORD_SORTS } from '../../core/query.js';
import { QUOTA_DECISIONS } from '../../domain/units.js';
import { UI } from '../components.js';
import { fieldText } from '../../domain/item-lines.js';
import { groupPicker, workflowChoices } from './group-picker.js';
import { advancedOptions } from './page-help.js';

const SEL = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const INP = 'w-full min-w-0 min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const CHIP = 'min-h-[44px] px-3 rounded-xl border-2 font-semibold';

/** 目前進行中的步驟（平行時以「、」分隔） */
const stepText = (r) => {
  if (r.status === 'COMPLETED') return '已結案';
  if (r.status === 'REJECTED') return '已終止';
  if (r.status === 'WITHDRAWN') return '已撤回';
  if (r.status === 'VOIDED') return '已作廢';
  if (r.status === 'RETURNED') return `退回補正（${r.returned?.label || ''}）`;
  return activeTasks(r).map(({ def }) => def.label).join('、') || '—';
};

const archiveText = (r) => (r.archive
  ? `${r.archive.archiveNo}${isExpired(r.archive) ? '（已逾保存期限）' : ''}`
  : '—');

export const DATE_RANGES = { today: '今天', '7d': '近 7 天', month: '本月', year: '今年', all: '不限' };

/** 依欄位篩選（選了流程類型才出現） */
function fieldFilters(wf, values) {
  if (!wf) return '';
  const inputs = wf.fields.map((f) => {
    const id = `ff-${f.key}`;
    const v = values[f.key] ?? '';
    let input;
    if (f.type === 'select') {
      input = `<select id="${id}" class="${SEL}" onchange="App.setFieldFilter('${esc(f.key)}', this.value)">
        <option value="">全部</option>
        ${f.options.map((o) => `<option value="${esc(o)}" ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
      </select>`;
    } else if (f.type === 'stepper') {
      input = `<input id="${id}" type="number" inputmode="numeric" value="${esc(v)}" placeholder="等於…" class="${INP}" oninput="App.setFieldFilter('${esc(f.key)}', this.value, true)">`;
    } else {
      input = `<input id="${id}" type="search" value="${esc(v)}" placeholder="包含…" class="${INP}" oninput="App.setFieldFilter('${esc(f.key)}', this.value, true)">`;
    }
    return `<div><label for="${id}" class="block font-bold mb-1">${esc(f.label)}</label>${input}</div>`;
  }).join('');
  return `
    <fieldset class="sm:col-span-2 lg:col-span-4 rounded-xl border-2 border-blue-300 bg-blue-50 p-3">
      <legend class="px-1 font-bold text-blue-900">${esc(wf.icon)} 依「${esc(wf.name)}」的欄位篩選</legend>
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">${inputs}</div>
    </fieldset>`;
}

export function historyView(filters, { user, access }, workflows, archives = [], units = [], { filtersOpen = false } = {}) {
  const wf = workflows.find((w) => w.id === filters.wf);
  const range = (key, label) => `<button type="button" onclick="App.setDateRange('${key}')"
    class="${CHIP} ${filters.range === key ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-400 bg-white hover:bg-slate-100'}">${label}</button>`;
  // ⚙️ 進階選項：不常用的篩選收起來，標題列出已經設的
  const archiveLabel = { __any: '已歸檔', __none: '尚未歸檔', __expired: '已逾保存期限' }[filters.archive] || archives.find((t) => t.id === filters.archive)?.name;
  const advSet = [
    filters.archive && `歸檔：${archiveLabel || filters.archive}`,
    filters.quota && { over: '只看超量', pending: '超量待審', approved: '超量已准', rejected: '超量被駁' }[filters.quota],
    filters.unitId && `單位：${units.find((u) => u.id === filters.unitId)?.name || filters.unitId}`,
    filters.sort && filters.sort !== 'newest' && `排序：${RECORD_SORTS[filters.sort] || filters.sort}`,
    filters.person && `人：${filters.person}`,
    (filters.from || filters.to) && !filters.range && `${filters.from || '…'}～${filters.to || '…'}`,
  ].filter(Boolean);
  return `
    <h2 class="text-xl font-extrabold mb-3">📋 歷史紀錄搜尋</h2>
    <div class="mb-3 flex flex-wrap gap-2" role="group" aria-label="看誰的單">
      ${[['', '全部'], ['1', '🙋 我申請的']].map(([v, label]) => `<button type="button" onclick="App.setFilter('mine', '${v}', true)" aria-pressed="${(filters.mine || '') === v}"
        class="${CHIP} ${(filters.mine || '') === v ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 bg-white hover:bg-slate-100'}">${label}</button>`).join('')}
    </div>
    ${(() => {
      // 手機：篩選條件先收起來，結果在第一個畫面就看得到
      const n = Object.entries(filters).filter(([k, v]) => !['sort', 'page', 'dir', 'range', 'mine'].includes(k)
        && v && (typeof v !== 'object' || Object.values(v).some(Boolean))).length;
      return `<button type="button" onclick="App.toggleFilters()" aria-expanded="${filtersOpen}" aria-controls="flt-panel"
        class="sm:hidden w-full mb-3 min-h-[52px] px-4 rounded-2xl border-2 ${n ? 'border-blue-600 bg-blue-50 text-blue-900' : 'border-slate-300 bg-white'} font-bold text-left flex items-center gap-2">
        <span class="flex-1">🔍 篩選與排序${n ? `（已設定 ${n} 個條件）` : ''}</span><span aria-hidden="true">${filtersOpen ? '▴' : '▾'}</span></button>`;
    })()}
    <section id="flt-panel" class="${filtersOpen ? 'grid' : 'hidden sm:grid'} bg-white rounded-2xl border-2 border-slate-200 p-4 gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="搜尋條件">
      <div>
        <p class="block font-bold mb-1">流程類型</p>
        ${groupPicker({ id: 'flt-wf', full: true, ...workflowChoices(workflows, { top: [{ value: '', label: '全部流程' }] }), input: { id: 'flt-wf', value: filters.wf || '', onchange: "App.setFilter('wf', this.value, true)" } })}
      </div>
      <div>
        <label for="flt-status" class="block font-bold mb-1">狀態</label>
        <select id="flt-status" class="${SEL}" onchange="App.setFilter('status', this.value)">
          <option value="">全部狀態</option>
          ${Object.entries(STATUS).map(([k, s]) => `<option value="${k}" ${filters.status === k ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
        </select>
      </div>
      <div class="sm:col-span-2">
        <label for="flt-kw" class="block font-bold mb-1">關鍵字</label>
        <input id="flt-kw" type="search" value="${esc(filters.kw)}" placeholder="單號、品項、地點、備註、歸檔編號…"
          class="${INP}" oninput="App.setFilter('kw', this.value, false, true)">
      </div>
      <div class="sm:col-span-2 lg:col-span-4">
        <span class="block font-bold mb-1">申請日期</span>
        <span class="flex flex-wrap gap-2">${Object.entries(DATE_RANGES).map(([k, l]) => range(k, l)).join('')}</span>
      </div>
      <div class="sm:col-span-2 lg:col-span-4">${advancedOptions('history', advSet, `
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <label for="flt-archive" class="block font-bold mb-1">歸檔</label>
        <select id="flt-archive" class="${SEL}" onchange="App.setFilter('archive', this.value, true)">
          <option value="">全部</option>
          <option value="__any" ${filters.archive === '__any' ? 'selected' : ''}>已歸檔（全部）</option>
          <option value="__none" ${filters.archive === '__none' ? 'selected' : ''}>尚未歸檔</option>
          <option value="__expired" ${filters.archive === '__expired' ? 'selected' : ''}>已逾保存期限</option>
          ${archives.length ? `<optgroup label="歸檔目標">${archives.map((t) => `<option value="${esc(t.id)}" ${filters.archive === t.id ? 'selected' : ''}>${esc(t.name)}（${esc(t.code)}）</option>`).join('')}</optgroup>` : ''}
        </select>
      </div>
      <div>
        <label for="flt-quota" class="block font-bold mb-1">超量申請</label>
        <select id="flt-quota" class="${SEL}" onchange="App.setFilter('quota', this.value, true)">
          <option value="">不限</option>
          <option value="over" ${filters.quota === 'over' ? 'selected' : ''}>只看超量申請</option>
          <option value="pending" ${filters.quota === 'pending' ? 'selected' : ''}>超量・待主管審核</option>
          <option value="approved" ${filters.quota === 'approved' ? 'selected' : ''}>超量・主管已核准</option>
          <option value="rejected" ${filters.quota === 'rejected' ? 'selected' : ''}>超量・主管已駁回</option>
        </select>
      </div>
      <div>
        <label for="flt-unit" class="block font-bold mb-1">申請單位</label>
        <select id="flt-unit" class="${SEL}" onchange="App.setFilter('unitId', this.value, true)">
          <option value="">全部單位</option>
          ${units.map((u) => `<option value="${esc(u.id)}" ${filters.unitId === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
        </select>
      </div>
      <div>
        <label for="flt-sort" class="block font-bold mb-1">排序</label>
        <select id="flt-sort" class="${SEL}" onchange="App.setFilter('sort', this.value, true)">
          ${Object.entries(RECORD_SORTS).map(([k, label]) => `<option value="${k}" ${filters.sort === k ? 'selected' : ''}>${esc(label)}</option>`).join('')}
        </select>
      </div>
      <div class="sm:col-span-2">
        <label for="flt-person" class="block font-bold mb-1">申請人 / 處理人</label>
        <input id="flt-person" type="search" value="${esc(filters.person)}" placeholder="例：王小明、組長"
          class="${INP}" oninput="App.setFilter('person', this.value, false, true)">
      </div>
      <div class="sm:col-span-2">
        <span class="block font-bold mb-1">自訂申請日期</span>
        <div class="flex flex-wrap items-center gap-2">
          <label class="sr-only" for="flt-from">起始日期</label>
          <input id="flt-from" type="date" value="${esc(filters.from)}" class="min-h-[48px] rounded-xl border-2 border-slate-400 px-2 bg-white" onchange="App.setFilter('from', this.value, true)">
          <span aria-hidden="true">～</span>
          <label class="sr-only" for="flt-to">結束日期</label>
          <input id="flt-to" type="date" value="${esc(filters.to)}" class="min-h-[48px] rounded-xl border-2 border-slate-400 px-2 bg-white" onchange="App.setFilter('to', this.value, true)">
        </div>
      </div>
        </div>`, { cls: '', hint: '歸檔、超量、申請單位、申請人／處理人、自訂日期、排序' })}</div>
      ${fieldFilters(wf, filters.fields || {})}
      <div class="sm:col-span-2 lg:col-span-4 flex flex-wrap justify-between gap-2">
        <button onclick="App.clearFilters()" class="${CHIP} border-slate-400 bg-white hover:bg-slate-100">清除全部條件</button>
        ${access.can(user, 'report.export') ? '<button onclick="App.exportCSV()" class="min-h-[48px] px-5 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold">⬇ 匯出符合條件的全部資料（CSV）</button>' : ''}
      </div>
    </section>
    <div id="history-results" class="mt-4" aria-live="polite"></div>`;
}

/** 搜尋結果（筆數 + 清單 + 分頁） */
export function historyResults(result, { scope = '', again = null } = {}) {
  const { items, total, page, pages } = result;
  const head = `<p class="text-lg font-semibold mb-3">共 ${total} 筆${esc(scope)}${pages > 1 ? `・第 ${page} / ${pages} 頁` : ''}</p>`;
  if (!items.length) {
    return `${head}<div class="bg-white rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center text-slate-600 text-lg">查無符合條件的單據</div>`;
  }
  return `${head}${historyList(items, { again })}${pager(page, pages)}`;
}

export function pager(page, pages, action = 'App.goPage') {
  if (pages <= 1) return '';
  const btn = (n, label, disabled) => `<button onclick="${action}(${n})" ${disabled ? 'disabled' : ''}
    class="min-h-[48px] px-4 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed">${label}</button>`;
  return `
    <nav class="mt-4 flex flex-wrap items-center justify-center gap-2" aria-label="分頁">
      ${btn(1, '« 第一頁', page <= 1)}
      ${btn(page - 1, '‹ 上一頁', page <= 1)}
      <span class="px-3 font-semibold">第 ${page} / ${pages} 頁</span>
      ${btn(page + 1, '下一頁 ›', page >= pages)}
      ${btn(pages, '最後一頁 »', page >= pages)}
    </nav>`;
}

/**
 * @param {{ again?: ((r: object) => boolean)|null }} [opts] again：這張可以「📝 照這張再申請」（自己的、已結束的、還能申請這個業務）
 */
export function historyList(rows, { again = null } = {}) {
  const againBtn = (r, cls = '') => (again?.(r)
    ? `<button onclick="App.reapply('${esc(r.id)}')" title="這張填的內容先帶入，改一改就能送出" class="${cls} min-h-[44px] px-3 rounded-lg border-2 border-blue-700 bg-white text-blue-800 font-semibold hover:bg-blue-50 whitespace-nowrap">📝 ${r.status === 'COMPLETED' ? '照這張再申請' : '再申請'}</button>` : '');
  return `
    <div class="hidden md:block bg-white rounded-2xl border-2 border-slate-200 overflow-hidden">
      <table class="w-full text-left">
        <thead class="bg-slate-100 text-slate-700">
          <tr><th class="p-3">單號</th><th class="p-3">類型</th><th class="p-3">內容</th><th class="p-3">申請人</th><th class="p-3">申請時間</th><th class="p-3">狀態</th><th class="p-3">目前步驟 / 歸檔編號</th><th class="p-3"><span class="sr-only">操作</span></th></tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
          ${rows.map((r) => {
            const w = flowOf(r);
            return `<tr class="hover:bg-blue-50">
              <td class="p-3 font-mono text-sm whitespace-nowrap">${esc(r.id)}</td>
              <td class="p-3 whitespace-nowrap">${esc(w.icon)} ${esc(w.name)}</td>
              <td class="p-3 max-w-[220px] truncate" title="${esc(summaryOf(r))}">${esc(summaryOf(r))}</td>
              <td class="p-3 whitespace-nowrap">${esc(r.applicantName)}${r.unitName ? `<span class="block text-sm text-slate-600">${esc(r.unitName)}</span>` : ''}</td>
              <td class="p-3 whitespace-nowrap text-slate-700">${esc(fmtTime(r.createdAt))}</td>
              <td class="p-3">${UI.statusBadge(r.status)}${r.quota?.over ? '<span class="block mt-1 text-sm font-bold text-amber-800">⚠ 超量</span>' : ''}</td>
              <td class="p-3 text-slate-700">${r.archive ? `<span class="font-mono ${isExpired(r.archive) ? 'text-red-700' : ''}">🗄️ ${esc(archiveText(r))}</span>` : esc(stepText(r))}</td>
              <td class="p-3"><div class="flex gap-2"><button onclick="App.openDetail('${esc(r.id)}')" class="min-h-[44px] px-3 rounded-lg border-2 border-slate-400 font-semibold hover:bg-white whitespace-nowrap">查看</button>${againBtn(r)}</div></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
    <ul class="md:hidden space-y-3">
      ${rows.map((r) => {
        const w = flowOf(r);
        return `<li>
          <button onclick="App.openDetail('${esc(r.id)}')" class="w-full text-left bg-white rounded-2xl border-2 border-slate-200 p-4 hover:border-blue-600">
            <span class="flex flex-wrap items-center gap-2"><span class="font-extrabold">${esc(w.icon)} ${esc(w.name)}</span>${UI.statusBadge(r.status)}</span>
            <span class="block font-mono text-sm text-slate-600">${esc(r.id)}</span>
            <span class="block font-semibold mt-1 break-words">${esc(summaryOf(r))}</span>
            <span class="block text-slate-700 mt-1">${esc(r.applicantName)}・${esc(fmtTime(r.createdAt))}</span>
            <span class="block text-slate-700">${r.archive ? `🗄️ ${esc(archiveText(r))}` : esc(stepText(r))}</span>
          </button>
          ${againBtn(r, 'mt-1 w-full')}
        </li>`;
      }).join('')}
    </ul>`;
}

const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@]/.test(s)) s = `'${s}`; // 防止 Excel 公式注入
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** 二維陣列 → CSV 文字（呼叫端需加上 UTF-8 BOM） */
export const toCsv = (rows) => rows.map((row) => row.map(csvCell).join(',')).join('\r\n');

/** 單據 → CSV 文字（呼叫端需加上 UTF-8 BOM） */
export function buildCsv(rows) {
  const header = ['單號', '流程類型', '流程版本', '申請人', '單位', '申請時間', '狀態', '目前步驟', '表單內容', '最後更新',
    '是否超量', '超出原因', '額外需求說明', '超量審核結果', '超量審核人', '主管意見',
    '歸檔目標', '歸檔編號', '存放位置', '歸檔時間', '保存至', '處理歷程'];
  const lines = rows.map((r) => {
    const w = flowOf(r);
    const a = r.archive;
    return [
      r.id, w.name, w.version, r.applicantName, r.unitName || '', fmtTime(r.createdAt), STATUS[r.status].label, stepText(r),
      w.fields.map((f) => `${f.label}：${fieldText(f, r.data[f.key])}`).join('；'),
      fmtTime(r.updatedAt),
      r.quota?.over ? '是' : '', r.quota?.over ? r.quota.reasons.join('；') : '', r.quota?.reason || '',
      r.quota?.over ? (QUOTA_DECISIONS[r.quota.decision] || '') : '', r.quota?.decidedBy || '', r.quota?.decisionNote || '',
      a?.targetName || '', a?.archiveNo || '', a?.location || '', a ? fmtTime(a.archivedAt) : '',
      a ? (a.retainUntil ? fmtDate(a.retainUntil) : '永久') : '',
      r.history.map((h) => `[${fmtTime(h.time)}] ${h.label}－${h.actorName}${h.note ? `（${h.note}）` : ''}`).join(' | '),
    ];
  });
  return toCsv([header, ...lines]);
}
