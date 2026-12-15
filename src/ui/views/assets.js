/**
 * 🏷️ 財產（像「📦 庫存」一樣的頁面：上方是要處理的事，下面分頁）
 *
 *   📋 財產清冊：電腦是表格、手機是卡片；點一件看詳情（保管人、異動紀錄、能做的事）
 *   📜 異動紀錄：所有財產的登錄、移交、狀態、盤點、回報（像庫存的進出紀錄）
 *   🔍 盤點：開始／結束盤點、進度、異常；盤點明細（每一件的結果，可以篩選、匯出 CSV）（看得到全部的人才有）
 *   🗂️ 類別：新增、修改、停用、刪除類別（「管理財產類別」權限，可以下放給別的層級）
 *
 * 財產管理人員：登錄、移交（指定任何單位的任何人）、改狀態、報廢、開始盤點、刪除／恢復
 * 保管人：看自己保管的、確認接收、盤點確認、回報問題；單位主管看得到自己單位的
 */
import { advancedOptions } from './page-help.js';
import { esc } from '../../shared/html.js';
import { fmtTime, fmtDate, toDateInput } from '../../shared/time.js';
import { displayName } from '../../domain/constants.js';
import { ASSET_STATUS, CHECK_RESULTS, REPORT_KINDS, usedYears, overLife } from '../../domain/assets.js';
import { pager } from './history.js';
import { deletedSection } from './trash.js';
import { groupPicker } from './group-picker.js';

const BOX = 'bg-white rounded-2xl border-2 border-slate-200 p-4';
const INPUT = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const BTN = 'min-h-[44px] px-3 rounded-xl border-2 font-semibold';
const badge = (cls, text) => `<span class="inline-flex items-center rounded-full border-2 px-2 py-0.5 text-sm font-bold ${cls}">${esc(text)}</span>`;
const money = (n) => (Number(n) ? `$${Number(n).toLocaleString('en-US')}` : '—');

/** 一件財產的小標籤：狀態、移交中、回報、逾年限、盤點 */
function flags(a) {
  const out = [badge(ASSET_STATUS[a.status]?.cls || '', ASSET_STATUS[a.status]?.label || a.status)];
  if (a.pending) out.push(badge('bg-blue-100 text-blue-900 border-blue-500', `移交中 → ${a.pending.toName}`));
  if (a.openReport) out.push(badge('bg-purple-100 text-purple-900 border-purple-500', `📣 回報：${REPORT_KINDS[a.openReport.kind]}`));
  if (overLife(a)) out.push(badge('bg-orange-100 text-orange-900 border-orange-500', '逾使用年限'));
  if (a.checkPending) out.push(badge('bg-sky-100 text-sky-900 border-sky-500', '待盤點'));
  else if (a.lastCheck && a.lastCheck.result !== 'ok') out.push(badge(CHECK_RESULTS[a.lastCheck.result].cls, `盤點：${CHECK_RESULTS[a.lastCheck.result].label}`));
  return out.join(' ');
}

/** 盤點的快速確認（保管人在清單上就能按） */
const quickCheck = (a) => `
  <div class="flex flex-wrap gap-1.5">
    ${Object.entries(CHECK_RESULTS).map(([k, r]) => `<button type="button" onclick="App.assetConfirm('${esc(a.id)}', '${k}')" class="${BTN} min-h-[40px] text-sm ${r.cls}">${r.icon} ${esc(r.label)}</button>`).join('')}
  </div>`;

/** 上方「要處理的事」 */
function assetAttention(summary, list, checks) {
  const forMe = list.items.filter((a) => a.forMe);
  const parts = [];
  if (forMe.length) {
    parts.push(`
      <section class="rounded-2xl border-2 border-blue-500 bg-blue-50 p-3 mb-3" aria-label="等你確認接收">
        <h3 class="font-extrabold text-lg text-blue-950">📥 有 ${forMe.length} 件財產等你確認接收</h3>
        <ul class="mt-2 space-y-2">${forMe.map((a) => `
          <li class="rounded-xl bg-white border-2 border-blue-200 p-3 flex flex-wrap items-center gap-2">
            <span class="flex-1 min-w-[200px]"><b>${esc(a.categoryIcon || '📦')} ${esc(a.name)}</b> <span class="font-mono text-sm">${esc(a.no)}</span>
              <span class="block text-sm text-slate-700">${esc(a.pending.byName)} 移交給你${a.pending.location ? `・放在 ${esc(a.pending.location)}` : ''}${a.pending.note ? `・${esc(a.pending.note)}` : ''}</span></span>
            <button type="button" onclick="App.assetRespond('${esc(a.id)}', true)" class="${BTN} border-blue-700 bg-blue-700 text-white hover:bg-blue-800">✓ 確認接收</button>
            <button type="button" onclick="App.assetRespond('${esc(a.id)}', false)" class="${BTN} border-slate-400 bg-white hover:bg-slate-100">不接收</button>
          </li>`).join('')}</ul>
      </section>`);
  }
  if (checks?.current && summary.check) {
    parts.push(`
      <section class="rounded-2xl border-2 border-sky-500 bg-sky-50 p-3 mb-3" aria-label="盤點">
        <h3 class="font-extrabold text-lg text-sky-950">🔍 ${esc(checks.current.title)}：你還有 ${summary.check} 件要確認</h3>
        <p class="text-sm text-sky-900">在下面清單上，每一件按「還在・狀況良好」「損壞」或「找不到」。</p>
      </section>`);
  }
  if (summary.canManage && summary.reports) {
    parts.push(`
      <button type="button" onclick="App.assetFilter('flag', 'problem')" class="w-full text-left rounded-2xl border-2 border-purple-500 bg-purple-50 p-3 mb-3 font-bold text-purple-950 hover:bg-purple-100">
        📣 有 ${summary.reports} 件保管人回報待處理 <span class="font-normal underline">只看這些 →</span></button>`);
  }
  return parts.join('');
}

/**
 * @param {object} p
 * @param {string} p.tab 'list' | 'history' | 'check'
 * @param {object} p.summary ds.assets.summary()
 * @param {object} p.list ds.assets.list() 的分頁結果
 */
export function assetsView({ tab = 'list', summary, list, filters = {}, units = [], history = null, checks = null, deleted = [], categories = [], deletedCategories = [], checkItems = null, checkFilters = {} }) {
  const all = summary.canViewAll || summary.canManage;
  const tabBtn = (id, label) => `<button role="tab" aria-selected="${tab === id}" onclick="App.assetTab('${id}')"
    class="min-h-[48px] px-4 rounded-xl font-bold border-2 ${tab === id ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300 hover:bg-slate-100'}">${label}</button>`;
  let body = '';
  if (tab === 'history') body = historyTab(history, filters);
  else if (tab === 'check' && all) body = checkTab(checks, summary) + checkDetail(checkItems, checkFilters, checks, units, categories);
  else if (tab === 'categories' && summary.canCategories) body = categoriesTab(categories, deletedCategories);
  else body = listTab(list, filters, units, summary, categories) + (summary.canManage ? deletedSection({ kind: 'asset', title: '財產', rows: deleted, note: (r) => `<span class="text-sm">（保管人 ${esc(r.custodianName)}）</span>`, hint: '登錄錯誤才刪除；不再使用的財產請用「報廢」。' }) : '');
  return `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-1">
      <h2 class="text-xl font-extrabold">🏷️ ${all ? '財產' : '我保管的財產'}</h2>
      <div class="flex flex-wrap gap-2">
        ${all ? `<button type="button" onclick="App.jumpTo('relations', { tab: 'asset' })" class="min-h-[48px] px-4 rounded-xl border-2 border-blue-300 bg-white text-blue-800 font-semibold hover:bg-blue-50">🔗 資料關聯・總表 <span aria-hidden="true">↗</span></button>` : ''}
        ${summary.canManage ? '<button type="button" onclick="App.openAssetForm()" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 登錄財產</button>' : ''}
      </div>
    </div>
    <p class="text-slate-700 mb-3">${all
      ? '耐用的東西一件一件登記，每一件都有<b>保管人</b>（任何單位的任何人）。移交要新保管人確認接收；每年可以開始一次盤點。'
      : '這裡是你保管（或你當主管的單位）的財產。有問題可以按「📣 回報」，財產管理人員會收到通知。'}</p>
    ${assetAttention(summary, list, checks)}
    <div role="tablist" class="flex flex-wrap gap-2 mb-4">
      ${tabBtn('list', '📋 財產清冊')}
      ${tabBtn('history', '📜 異動紀錄')}
      ${all ? tabBtn('check', `🔍 盤點${checks?.current ? '（進行中）' : ''}`) : ''}
      ${summary.canCategories ? tabBtn('categories', '🗂️ 類別') : ''}
    </div>
    ${body}`;
}

function listTab(list, f, units, summary, categories = []) {
  const all = summary.canViewAll || summary.canManage;
  const sel = (id, key, label, opts) => `
    <div><label for="${id}" class="block font-bold mb-1">${label}</label>
      <select id="${id}" class="${INPUT}" onchange="App.assetFilter('${key}', this.value)">
        ${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(f[key] || '') === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}
      </select></div>`;
  const FLAGS = [['', '全部'], ['problem', '📣 回報／盤點異常'], ['pending', '移交中'], ['over', '逾使用年限']];
  // 狀態、保管單位、需要注意：不常用，收在「⚙️ 進階選項」（標題寫已經選的）
  const advSet = [
    f.status && `狀態：${ASSET_STATUS[f.status]?.label || f.status}`,
    f.unitId && `保管：${units.find((u) => u.id === f.unitId)?.name || f.unitId}`,
    f.flag && FLAGS.find(([v]) => v === f.flag)?.[1],
  ].filter(Boolean);
  const filtersHtml = all ? `
    <section class="${BOX} mb-3" aria-label="篩選">
      <div class="grid gap-3 sm:grid-cols-2">
        <div><label for="as-kw" class="block font-bold mb-1">搜尋</label>
          <input id="as-kw" type="search" value="${esc(f.keyword || '')}" placeholder="編號、名稱、地點、保管人" class="${INPUT}" oninput="App.assetFilter('keyword', this.value, true)"></div>
        ${sel('as-cat', 'category', '類別', [['', '全部類別'], ...categories.map((c) => [c.code, `${c.icon} ${c.name}${c.active === false ? '（停用）' : ''}`])])}
      </div>
      ${advancedOptions('assets-filter', advSet, `
        <div class="grid gap-3 sm:grid-cols-3">
          ${sel('as-st', 'status', '狀態', [['', '全部狀態'], ...Object.entries(ASSET_STATUS).map(([k, s]) => [k, s.label])])}
          ${sel('as-unit', 'unitId', '保管單位', [['', '全部單位'], ...units.map((u) => [u.id, u.name])])}
          ${sel('as-flag', 'flag', '需要注意', FLAGS)}
        </div>`, { hint: '狀態、保管單位、需要注意（回報、移交中、逾年限）' })}
    </section>` : `
    <div class="mb-3"><label for="as-kw" class="sr-only">搜尋</label>
      <input id="as-kw" type="search" value="${esc(f.keyword || '')}" placeholder="搜尋編號、名稱、地點" class="${INPUT}" oninput="App.assetFilter('keyword', this.value, true)"></div>`;
  if (!list.items.length) {
    return `${filtersHtml}<p class="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-6 text-center text-slate-600">${list.total ? '' : '沒有符合的財產'}${!all && !f.keyword ? '你目前沒有保管任何財產。' : ''}</p>`;
  }
  const yearText = (a) => (a.acquiredAt ? `${esc(a.acquiredAt.slice(0, 4))} 年・已用 ${usedYears(a.acquiredAt)} 年${a.lifeYears ? `／年限 ${a.lifeYears}` : ''}` : '—');
  const open = (a) => `App.openAsset('${esc(a.id)}')`;
  return `
    ${filtersHtml}
    <div class="flex flex-wrap items-center gap-2 mb-2">
      <p class="flex-1 text-lg font-semibold">共 ${list.total} 件${list.pages > 1 ? `・第 ${list.page} / ${list.pages} 頁` : ''}</p>
      <button type="button" onclick="App.exportAssets()" class="${BTN} border-green-700 text-green-800 hover:bg-green-50" title="照上面的篩選，全部匯出">⬇ 匯出 CSV（${list.total} 件）</button>
    </div>
    <ul class="md:hidden space-y-2">
      ${list.items.map((a) => `
        <li class="${BOX} ${a.status === 'SCRAPPED' ? 'bg-slate-50' : ''}">
          <button type="button" onclick="${open(a)}" class="w-full text-left">
            <span class="flex items-start gap-2">
              <span class="text-3xl" aria-hidden="true">${esc(a.categoryIcon || '📦')}</span>
              <span class="flex-1 min-w-0"><span class="block font-extrabold text-lg">${esc(a.name)}</span>
                <span class="block font-mono text-sm text-slate-600">${esc(a.no)}</span></span>
            </span>
            <span class="block mt-1 text-slate-700">👤 ${esc(a.custodianName)}${a.unitName ? `（${esc(a.unitName)}）` : ''}</span>
            ${a.location ? `<span class="block text-slate-700">📍 ${esc(a.location)}</span>` : ''}
            <span class="block mt-1">${flags(a)}</span>
          </button>
          ${a.checkPending && (a.isMine || a.canManage) ? `<div class="mt-2">${quickCheck(a)}</div>` : ''}
        </li>`).join('')}
    </ul>
    <div data-keep-scroll="assets-table" class="hidden md:block bg-white rounded-2xl border-2 border-slate-200 overflow-x-auto">
      <table class="w-full text-left min-w-[860px]">
        <thead class="bg-slate-100 text-slate-700">
          <tr><th class="p-3">財產</th><th class="p-3">保管人（單位）</th><th class="p-3">存放地點</th><th class="p-3">取得／使用</th><th class="p-3">狀態</th><th class="p-3"></th></tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
          ${list.items.map((a) => `
            <tr class="${a.status === 'SCRAPPED' ? 'bg-slate-50 text-slate-600' : ''}">
              <td class="p-3"><button type="button" onclick="${open(a)}" class="text-left hover:underline">
                <span class="font-bold">${esc(a.categoryIcon || '📦')} ${esc(a.name)}</span>
                <span class="block font-mono text-sm text-slate-600">${esc(a.no)}${a.spec ? ` <span class="font-sans">・${esc(a.spec)}</span>` : ''}</span></button></td>
              <td class="p-3">${esc(a.custodianName)}<span class="block text-sm text-slate-600">${esc(a.unitName || '—')}</span></td>
              <td class="p-3">${esc(a.location || '—')}</td>
              <td class="p-3 text-sm">${yearText(a)}<span class="block">${money(a.cost)}</span></td>
              <td class="p-3">${flags(a)}${a.checkPending && (a.isMine || a.canManage) ? `<div class="mt-1">${quickCheck(a)}</div>` : ''}</td>
              <td class="p-3"><button type="button" onclick="${open(a)}" class="${BTN} border-slate-400 hover:bg-slate-100 whitespace-nowrap">詳情</button></td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>
    ${pager(list.page, list.pages, 'App.assetPage')}`;
}

/** 異動紀錄的種類 */
export const ASSET_ACTIONS = {
  create: '📝 登錄', edit: '✏️ 修改', transfer_start: '🔁 移交（等確認）', transfer: '✅ 移交完成', transfer_declined: '✕ 不接收',
  transfer_cancel: '↩ 取消移交', status: '🔄 狀態', report: '📣 回報', report_done: '✔ 回報已處理', check: '🔍 盤點', restore: '↩ 恢復',
};

function historyTab(h, f) {
  if (!h) return '';
  return `
    <div class="mb-3 grid gap-3 sm:grid-cols-2">
      <div><label for="ah-kw" class="block font-bold mb-1">搜尋</label>
        <input id="ah-kw" type="search" value="${esc(f.hkeyword || '')}" placeholder="編號、名稱、內容、經手人" class="${INPUT}" oninput="App.assetFilter('hkeyword', this.value, true)"></div>
      <div><label for="ah-act" class="block font-bold mb-1">種類</label>
        <select id="ah-act" class="${INPUT}" onchange="App.assetFilter('action', this.value)">
          <option value="">全部</option>${Object.entries(ASSET_ACTIONS).map(([k, v]) => `<option value="${k}" ${f.action === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}
        </select></div>
    </div>
    <p class="text-lg font-semibold mb-2">共 ${h.total} 筆${h.pages > 1 ? `・第 ${h.page} / ${h.pages} 頁` : ''}</p>
    ${h.items.length ? `<ul class="space-y-2">${h.items.map((x) => `
      <li class="${BOX} flex flex-wrap items-start gap-2">
        <span class="w-full sm:w-44 shrink-0 text-sm text-slate-600">${esc(fmtTime(x.at))}<span class="block">${esc(x.byName)}</span></span>
        <span class="flex-1 min-w-[200px]">
          <span class="font-bold">${esc(ASSET_ACTIONS[x.action] || x.action)}</span>
          <button type="button" onclick="App.openAsset('${esc(x.assetId)}')" class="ml-1 underline font-semibold text-blue-800">${esc(x.no)} ${esc(x.name)}</button>${x.deleted ? ' <span class="text-sm text-slate-500">（已刪除）</span>' : ''}
          ${x.note ? `<span class="block text-slate-700 break-words">${esc(x.note)}</span>` : ''}
        </span>
      </li>`).join('')}</ul>` : '<p class="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-6 text-center text-slate-600">沒有符合的紀錄</p>'}
    ${pager(h.page, h.pages, 'App.assetHistoryPage')}`;
}

function checkTab(checks, summary) {
  const c = checks?.current;
  const pct = c ? Math.round((c.done / Math.max(c.total, 1)) * 100) : 0;
  return `
    ${c ? `
      <section class="${BOX} mb-3" aria-label="進行中的盤點">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="flex-1 font-extrabold text-lg">🔍 ${esc(c.title)} <span class="text-sm font-normal text-slate-600">・${esc(fmtDate(c.startedAt))} 由 ${esc(c.byName)} 開始</span></h3>
          ${summary.canManage ? `<button type="button" onclick="App.closeAssetCheck('${esc(c.id)}')" class="${BTN} border-slate-500 hover:bg-slate-100">結束盤點</button>` : ''}
        </div>
        <p class="mt-2 font-semibold">已確認 ${c.done} / ${c.total} 件（${pct}%）</p>
        <div class="mt-1 h-4 rounded-full bg-slate-200 overflow-hidden" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div class="h-full bg-green-600" style="width:${pct}%"></div></div>
        ${c.problems.length ? `<h4 class="mt-3 font-bold text-red-800">異常 ${c.problems.length} 件</h4>
          <ul class="mt-1 space-y-1">${c.problems.map((p) => `<li>${badge(CHECK_RESULTS[p.result].cls, CHECK_RESULTS[p.result].label)}
            <button type="button" onclick="App.openAsset('${esc(p.assetId)}')" class="underline font-semibold text-blue-800">${esc(p.no)} ${esc(p.name)}</button>
            <span class="text-slate-700">・${esc(p.custodianName)}：${esc(p.note)}</span></li>`).join('')}</ul>` : '<p class="mt-2 text-green-800">目前沒有異常</p>'}
        ${c.waiting.length ? `<h4 class="mt-3 font-bold">還沒確認</h4><p class="text-slate-700">${c.waiting.map((w) => `${esc(w.name)}（${w.count} 件）`).join('、')}</p>` : ''}
      </section>` : `
      <section class="${BOX} mb-3">
        <p class="text-slate-700">目前沒有進行中的盤點。${summary.canManage ? '開始後，每位保管人會收到通知，逐件確認自己保管的財產。' : ''}</p>
        ${summary.canManage ? `<form class="mt-2 flex flex-wrap items-end gap-2" onsubmit="event.preventDefault(); App.startAssetCheck()">
          <div class="flex-1 min-w-[200px]"><label for="ck-title" class="block font-bold mb-1">盤點名稱</label>
            <input id="ck-title" maxlength="30" placeholder="${new Date().getFullYear()} 年財產盤點" class="${INPUT}"></div>
          <button type="submit" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">🔍 開始盤點</button>
        </form>` : ''}
      </section>`}
    ${checks?.past?.length ? `
      <section class="${BOX}"><h3 class="font-extrabold mb-2">以前的盤點</h3>
        <ul class="divide-y divide-slate-200">${checks.past.map((p) => `<li class="py-2 flex flex-wrap items-center gap-2"><span class="flex-1 font-semibold">${esc(p.title)}</span>
          <span class="text-slate-700">${esc(fmtDate(p.startedAt))}～${esc(fmtDate(p.closedAt))}・確認 ${p.done}/${p.total}${p.problems.length ? `・<span class="text-red-800">異常 ${p.problems.length}</span>` : ''}</span>
          <button type="button" onclick="App.assetCheckFilter('checkId', '${esc(p.id)}')" class="${BTN} border-slate-400 hover:bg-slate-100">📋 看明細</button></li>`).join('')}</ul>
      </section>` : ''}`;
}

/** 盤點結果的小標籤（還沒確認＝灰色） */
const checkBadge = (result) => (result === 'waiting'
  ? badge('bg-slate-100 text-slate-700 border-slate-400', '⏳ 還沒確認')
  : badge(CHECK_RESULTS[result].cls, `${CHECK_RESULTS[result].icon} ${CHECK_RESULTS[result].label}`));

/** 篩選「結果」的按鈕：全部／還沒確認／還在／損壞／找不到 */
export const CHECK_RESULT_FILTERS = [
  ['', '全部', 'all'], ['waiting', '⏳ 還沒確認', 'waiting'], ['ok', '✅ 還在', 'ok'], ['damaged', '⚠️ 損壞', 'damaged'], ['missing', '❓ 找不到', 'missing'],
];

/**
 * 📋 盤點明細：每一件＋這次的結果；可以選哪一次盤點、篩選結果／類別／單位／搜尋，匯出 CSV
 * @param {object|null} ci ds.assets.checkItems 的結果（{ error } ＝ 拿不到）
 */
function checkDetail(ci, f = {}, checks = null, units = [], categories = []) {
  if (!ci) return '';
  if (ci.error) return `<section class="${BOX} mt-3" aria-label="盤點明細"><p class="font-semibold text-amber-900">⚠ ${esc(ci.error)}</p></section>`;
  const which = [checks?.current, ...(checks?.past || [])].filter(Boolean);
  const curId = ci.check.id;
  const sel = (id, key, label, opts) => `
    <div><label for="${id}" class="block font-bold mb-1">${label}</label>
      <select id="${id}" class="${INPUT}" onchange="App.assetCheckFilter('${key}', this.value)">
        ${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(f[key] || '') === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}
      </select></div>`;
  const chip = ([v, label, key]) => {
    const on = String(f.result || '') === v;
    return `<button type="button" onclick="App.assetCheckFilter('result', '${v}')" aria-pressed="${on}"
      class="min-h-[44px] px-3 rounded-xl border-2 font-bold ${on ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300 hover:bg-slate-100'}">${esc(label)} <span class="ml-1 rounded-full px-2 text-sm ${on ? 'bg-white/20' : 'bg-slate-100'}">${ci.counts[key]}</span></button>`;
  };
  const when = (r) => (r.at ? `${esc(fmtTime(r.at))}・${esc(r.byName)}` : '—');
  const open = (r) => (r.deleted ? '' : `onclick="App.openAsset('${esc(r.assetId)}')"`);
  const nameCell = (r) => `<button type="button" ${open(r)} class="text-left font-bold ${r.deleted ? 'text-slate-500' : 'underline text-blue-800'}">${esc(r.name)}</button>${r.deleted ? ' <span class="text-sm text-slate-500">（已刪除）</span>' : ''}`;
  return `
    <section class="${BOX} mt-3" aria-labelledby="h-ck-detail" id="ck-detail">
      <div class="flex flex-wrap items-end gap-2 mb-3">
        <h3 id="h-ck-detail" class="flex-1 min-w-[160px] font-extrabold text-lg">📋 盤點明細</h3>
        ${which.length > 1 ? `<div class="min-w-[220px]"><label for="ck-which" class="block text-sm font-bold mb-1">要看哪一次</label>
          <select id="ck-which" class="${INPUT}" onchange="App.assetCheckFilter('checkId', this.value)">
            ${which.map((c) => `<option value="${esc(c.id)}" ${c.id === curId ? 'selected' : ''}>${esc(c.title)}${c.status === 'open' ? '（進行中）' : `（${esc(fmtDate(c.startedAt))}～${esc(fmtDate(c.closedAt))}）`}</option>`).join('')}
          </select></div>` : `<p class="text-slate-700">${esc(ci.check.title)}${ci.check.status === 'open' ? '（進行中）' : ''}</p>`}
        <button type="button" onclick="App.exportAssetCheck()" class="${BTN} border-green-700 text-green-800 hover:bg-green-50" title="照下面的篩選，全部匯出">⬇ 匯出 CSV（${ci.total} 件）</button>
      </div>
      <div role="group" aria-label="盤點結果" class="flex flex-wrap gap-2 mb-3">${CHECK_RESULT_FILTERS.map(chip).join('')}</div>
      <div class="grid gap-3 sm:grid-cols-3 mb-3" aria-label="篩選">
        <div><label for="ck-kw" class="block font-bold mb-1">搜尋</label>
          <input id="ck-kw" type="search" value="${esc(f.keyword || '')}" placeholder="編號、名稱、保管人、地點、說明" class="${INPUT}" oninput="App.assetCheckFilter('keyword', this.value, true)"></div>
        ${sel('ck-cat', 'category', '類別', [['', '全部類別'], ...categories.map((c) => [c.code, `${c.icon} ${c.name}`])])}
        ${sel('ck-unit', 'unitId', '保管單位', [['', '全部單位'], ...units.map((u) => [u.id, u.name])])}
      </div>
      <p class="font-semibold mb-2">共 ${ci.total} 件${ci.pages > 1 ? `・第 ${ci.page} / ${ci.pages} 頁` : ''}</p>
      ${ci.items.length ? `
      <ul class="md:hidden space-y-2">${ci.items.map((r) => `
        <li class="rounded-xl border-2 border-slate-200 p-3">
          <div class="flex flex-wrap items-center gap-2"><span class="font-mono text-sm text-slate-600">${esc(r.no)}</span> ${nameCell(r)}</div>
          <div class="mt-1">${checkBadge(r.result)}</div>
          <div class="text-sm text-slate-700 mt-1">${esc(r.categoryIcon || '')} ${esc(r.categoryName)}・${esc(r.unitName || '—')}・保管人 ${esc(r.custodianName || '—')}${r.location ? `・📍 ${esc(r.location)}` : ''}</div>
          ${r.note ? `<div class="text-sm mt-1 break-words">💬 ${esc(r.note)}</div>` : ''}
          ${r.at ? `<div class="text-sm text-slate-600 mt-1">確認：${when(r)}</div>` : ''}
        </li>`).join('')}</ul>
      <div data-keep-scroll="ck-table" class="hidden md:block overflow-x-auto">
        <table class="w-full text-left">
          <thead class="bg-slate-100"><tr>
            <th class="p-2">編號</th><th class="p-2">名稱</th><th class="p-2">類別</th><th class="p-2">保管單位／保管人</th><th class="p-2">存放地點</th><th class="p-2">結果</th><th class="p-2">說明</th><th class="p-2">確認</th>
          </tr></thead>
          <tbody class="divide-y divide-slate-200">${ci.items.map((r) => `
            <tr class="${r.result === 'damaged' || r.result === 'missing' ? 'bg-red-50/60' : ''}">
              <td class="p-2 font-mono text-sm whitespace-nowrap">${esc(r.no)}</td>
              <td class="p-2">${nameCell(r)}</td>
              <td class="p-2 whitespace-nowrap">${esc(r.categoryIcon || '')} ${esc(r.categoryName)}</td>
              <td class="p-2">${esc(r.unitName || '—')}<span class="block text-sm text-slate-600">${esc(r.custodianName || '—')}</span></td>
              <td class="p-2">${esc(r.location || '—')}</td>
              <td class="p-2 whitespace-nowrap">${checkBadge(r.result)}</td>
              <td class="p-2 break-words max-w-[16rem]">${esc(r.note || '')}</td>
              <td class="p-2 text-sm text-slate-700">${when(r)}</td>
            </tr>`).join('')}</tbody>
        </table>
      </div>
      ${pager(ci.page, ci.pages, 'App.assetCheckPage')}` : '<p class="rounded-2xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">沒有符合的財產</p>'}
    </section>`;
}

/** 🗂️ 類別（「管理財產類別」權限） */
function categoriesTab(categories = [], deleted = []) {
  return `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
      <p class="flex-1 min-w-[220px] text-slate-700">類別用在登錄、篩選，代碼會用在財產編號（例：MED-0001）。<b>停用</b>＝新登錄不能選，已經登錄的不受影響；還有財產用到的類別不能刪除。</p>
      <button type="button" onclick="App.openAssetCategoryForm()" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 新增類別</button>
    </div>
    <ul class="grid gap-3 md:grid-cols-2">
      ${categories.map((c) => `
        <li class="${BOX} ${c.active === false ? 'bg-slate-50' : ''} flex flex-wrap items-center gap-3">
          <span class="text-4xl" aria-hidden="true">${esc(c.icon)}</span>
          <span class="flex-1 min-w-[140px]">
            <span class="block font-extrabold text-lg">${esc(c.name)}${c.active === false ? ' <span class="rounded-md bg-slate-200 px-2 py-0.5 text-sm text-slate-800">已停用</span>' : ''}</span>
            <span class="block text-slate-600"><span class="font-mono">${esc(c.code)}</span>・${c.count} 件財產</span>
          </span>
          <span class="flex flex-wrap gap-2">
            <button type="button" onclick="App.openAssetCategoryForm('${esc(c.code)}')" class="${BTN} border-slate-400 hover:bg-slate-100">✏️ 修改</button>
            <button type="button" onclick="App.toggleAssetCategory('${esc(c.code)}')" class="${BTN} ${c.active === false ? 'border-green-700 text-green-800 hover:bg-green-50' : 'border-amber-600 text-amber-800 hover:bg-amber-50'}">${c.active === false ? '啟用' : '停用'}</button>
            <button type="button" onclick="App.deleteThing('assetCategory', '${esc(c.code)}')" ${c.count ? `disabled title="還有 ${c.count} 件財產，請改用停用"` : ''}
              class="${BTN} border-red-600 text-red-700 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed">🗑 刪除</button>
          </span>
        </li>`).join('')}
    </ul>
    ${deletedSection({ kind: 'assetCategory', title: '類別', rows: deleted, note: (r) => `<span class="font-mono text-sm">${esc(r.code)}</span>` })}`;
}

/** 新增／修改類別（代碼建立後不能改） */
export function assetCategoryModal(c = null) {
  const ICONS = ['🩺', '💻', '⚡', '🪑', '🛏️', '🚑', '🖨️', '📺', '🧺', '🍽️', '🔧', '📦'];
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(c ? `✏️ 修改類別：${esc(c.name)}` : '＋ 新增類別')}
      <div class="grid gap-3 sm:grid-cols-2">
        <div><label for="cf-code" class="block font-bold mb-1">代碼 ${c ? '' : '<span class="text-red-700">*</span>'}</label>
          ${c ? `<p class="min-h-[48px] flex items-center font-mono text-lg">${esc(c.code)}</p><p class="text-sm text-slate-600">建立後不能改（財產編號用到）</p>`
            : `<input id="cf-code" maxlength="6" placeholder="例：BED" autocapitalize="characters" class="${INPUT} font-mono"><p class="text-sm text-slate-600 mt-1">2–6 個英文或數字；會用在財產編號（BED-0001）</p>`}</div>
        <div><label for="cf-name" class="block font-bold mb-1">名稱 <span class="text-red-700">*</span></label>
          <input id="cf-name" value="${esc(c?.name || '')}" maxlength="10" placeholder="例：病床" class="${INPUT}"></div>
      </div>
      <fieldset><legend class="font-bold mb-1">圖示</legend>
        <div class="flex flex-wrap gap-2">${ICONS.map((i) => `<label class="cursor-pointer"><input type="radio" name="cf-icon" value="${i}" class="peer sr-only" ${(c?.icon || '📦') === i ? 'checked' : ''}>
          <span class="w-12 h-12 flex items-center justify-center text-2xl rounded-xl border-2 border-slate-300 bg-white peer-checked:border-blue-700 peer-checked:ring-4 peer-checked:ring-blue-200">${i}</span></label>`).join('')}</div>
      </fieldset>
      ${modalFoot(c ? '儲存' : '新增')}
    </form>`;
}

/* ====================================================================== 視窗 */
const modalHead = (title) => `
  <div class="flex items-center gap-3">
    <h2 class="flex-1 text-xl font-extrabold">${title}</h2>
    <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
  </div>`;
const modalFoot = (label, cls = 'bg-blue-700 hover:bg-blue-800') => `
  <p id="inv-err" class="hidden text-red-700 font-semibold whitespace-pre-line" role="alert"></p>
  <div class="flex gap-3">
    <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
    <button type="submit" class="flex-[2] min-h-[52px] rounded-xl text-white text-lg font-bold ${cls}">${label}</button>
  </div>`;

/** 選人：任何單位的任何人，依單位分組 */
export function personSelect(id, users = [], units = [], { selected = '', exclude = '' } = {}) {
  const groups = [...units.map((u) => ({ label: u.name, list: users.filter((x) => x.unitId === u.id) })), { label: '沒有單位', list: users.filter((x) => !units.some((u) => u.id === x.unitId)) }]
    .map((g) => ({ ...g, list: g.list.filter((x) => x.active && x.id !== exclude) })).filter((g) => g.list.length);
  // 📂 依單位收起來，點開才列
  return groupPicker({ id: `ps-${id}`, full: true, groups: groups.map((g) => ({ icon: '👥', label: g.label, items: g.list.map((x) => ({ value: x.id, label: displayName(x) })) })), input: { id, value: selected } });
}

/** 登錄／修改財產（canAddCategory：有「管理財產類別」權限 → 表單裡就能新增類別，不用離開） */
export function assetFormModal(a = null, { users = [], units = [], suggestedNo = '', categories = [], canAddCategory = false } = {}) {
  const choices = categories.filter((c) => c.active !== false || c.code === a?.category);
  const v = a || { category: choices[0]?.code || '', no: suggestedNo, name: '', spec: '', location: '', acquiredAt: toDateInput(new Date()), cost: '', lifeYears: '', note: '' };
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(a ? `✏️ 修改：${esc(a.name)}` : '＋ 登錄財產')}
      <div class="grid gap-3 sm:grid-cols-2">
        <div><label for="af-cat" class="block font-bold mb-1">類別 <span class="text-red-700">*</span></label>
          <select id="af-cat" class="${INPUT}" ${a ? '' : 'onchange="App.assetSuggestNo(this.value)"'}>${choices.map((c) => `<option value="${esc(c.code)}" ${v.category === c.code ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('')}</select>
          ${canAddCategory ? `<details id="af-newcat" class="mt-1 rounded-xl border-2 border-dashed border-blue-400 px-2">
            <summary class="cursor-pointer min-h-[44px] flex items-center font-bold text-blue-800">＋ 新增類別</summary>
            <div class="pb-2 space-y-2">
              <div class="grid grid-cols-[5.5rem_1fr_4.5rem] gap-2 items-end">
                <div><label for="nc-code" class="block text-sm font-bold mb-1">代碼</label><input id="nc-code" maxlength="6" placeholder="BED" autocapitalize="characters" class="${INPUT} font-mono px-2"></div>
                <div><label for="nc-name" class="block text-sm font-bold mb-1">名稱</label><input id="nc-name" maxlength="10" placeholder="例：病床" class="${INPUT}"></div>
                <div><label for="nc-icon" class="block text-sm font-bold mb-1">圖示</label><input id="nc-icon" maxlength="4" placeholder="🛏️" class="${INPUT} px-2 text-center"></div>
              </div>
              <p class="text-sm text-slate-600">代碼會用在財產編號（例：BED-0001），建立後不能改</p>
              <p id="nc-err" class="hidden text-red-700 font-semibold" role="alert"></p>
              <button type="button" onclick="App.assetQuickAddCategory()" class="${BTN} border-blue-600 bg-white text-blue-800 hover:bg-blue-50">加入並選好</button>
            </div>
          </details>` : ''}</div>
        <div><label for="af-no" class="block font-bold mb-1">財產編號 <span class="text-red-700">*</span></label>
          <input id="af-no" value="${esc(v.no)}" maxlength="20" class="${INPUT} font-mono" autocapitalize="characters">
          ${a ? '' : '<p class="text-sm text-slate-600 mt-1">依類別自動編號，可以改成貼在財產上的編號</p>'}</div>
        <div class="sm:col-span-2"><label for="af-name" class="block font-bold mb-1">名稱 <span class="text-red-700">*</span></label>
          <input id="af-name" value="${esc(v.name)}" maxlength="30" placeholder="例：三馬達電動床" class="${INPUT}"></div>
        <div class="sm:col-span-2"><label for="af-spec" class="block font-bold mb-1">規格／型號</label>
          <input id="af-spec" value="${esc(v.spec)}" maxlength="60" class="${INPUT}"></div>
        ${a ? `<div class="sm:col-span-2 rounded-xl bg-slate-50 border-2 border-slate-200 p-3">保管人：<b>${esc(a.custodianName)}</b>${a.unitName ? `（${esc(a.unitName)}）` : ''}<span class="block text-sm text-slate-600">要換保管人請用「🔁 移交」（要新保管人確認接收）</span></div>`
          : `<div class="sm:col-span-2"><label for="af-cust" class="block font-bold mb-1">保管人 <span class="text-red-700">*</span></label>
              ${personSelect('af-cust', users, units)}
              <p class="text-sm text-slate-600 mt-1">任何單位的任何人都可以；保管單位會跟著保管人的單位</p></div>`}
        <div class="sm:col-span-2"><label for="af-loc" class="block font-bold mb-1">存放地點</label>
          <input id="af-loc" value="${esc(v.location)}" maxlength="30" placeholder="例：一堂 101 房" class="${INPUT}"></div>
        <div><label for="af-date" class="block font-bold mb-1">取得日期</label><input id="af-date" type="date" value="${esc(v.acquiredAt)}" class="${INPUT}"></div>
        <div><label for="af-cost" class="block font-bold mb-1">取得金額（元）</label><input id="af-cost" type="number" inputmode="numeric" min="0" value="${esc(v.cost)}" class="${INPUT}"></div>
        <div><label for="af-life" class="block font-bold mb-1">使用年限（年）</label><input id="af-life" type="number" inputmode="numeric" min="0" max="100" value="${esc(v.lifeYears)}" class="${INPUT}"></div>
        <div class="sm:col-span-2"><label for="af-note" class="block font-bold mb-1">備註</label><input id="af-note" value="${esc(v.note)}" maxlength="200" class="${INPUT}"></div>
      </div>
      ${modalFoot(a ? '儲存' : '登錄')}
    </form>`;
}

/** 移交：選新保管人（任何單位的任何人）、新地點 */
export function assetTransferModal(a, { users = [], units = [] } = {}) {
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(`🔁 移交：${esc(a.name)}`)}
      <p class="rounded-xl bg-slate-50 border-2 border-slate-200 p-3">目前保管人：<b>${esc(a.custodianName)}</b>${a.unitName ? `（${esc(a.unitName)}）` : ''}<span class="block text-sm text-slate-600">送出後，新保管人要按「確認接收」才算移交完成；不接收就退回。</span></p>
      <div><label for="at-to" class="block font-bold mb-1">新的保管人 <span class="text-red-700">*</span></label>${personSelect('at-to', users, units, { exclude: a.custodianId })}
        <p class="text-sm text-slate-600 mt-1">任何單位的任何人都可以</p></div>
      <div><label for="at-loc" class="block font-bold mb-1">新的存放地點</label><input id="at-loc" value="${esc(a.location || '')}" maxlength="30" class="${INPUT}"></div>
      <div><label for="at-note" class="block font-bold mb-1">說明</label><input id="at-note" maxlength="200" placeholder="例：調到 2 樓使用" class="${INPUT}"></div>
      ${modalFoot('送出移交')}
    </form>`;
}

/** 改狀態（報廢、撤銷報廢要寫原因） */
export function assetStatusModal(a) {
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(`🔄 狀態：${esc(a.name)}`)}
      <fieldset><legend class="font-bold mb-1">改成</legend>
        <div class="grid grid-cols-2 gap-2">${Object.entries(ASSET_STATUS).filter(([k]) => k !== a.status).map(([k, s], i) => `
          <label class="cursor-pointer"><input type="radio" name="as-status" value="${k}" class="peer sr-only" ${i === 0 ? 'checked' : ''}>
            <span class="block min-h-[48px] rounded-xl border-2 p-2 text-center font-bold peer-checked:ring-4 peer-checked:ring-blue-300 ${s.cls}">${esc(k === 'SCRAPPED' ? '🗑 報廢' : s.label)}</span></label>`).join('')}</div>
      </fieldset>
      <div><label for="as-note" class="block font-bold mb-1">說明${a.status === 'SCRAPPED' ? ' <span class="text-red-700">*（撤銷報廢要寫原因）</span>' : '（報廢一定要寫原因）'}</label>
        <input id="as-note" maxlength="200" placeholder="例：送原廠維修、已無法使用" class="${INPUT}"></div>
      ${modalFoot('儲存')}
    </form>`;
}

/** 保管人回報 */
export function assetReportModal(a) {
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(`📣 回報：${esc(a.name)}`)}
      <p class="text-slate-700">財產管理人員會收到通知。</p>
      <fieldset><legend class="font-bold mb-1">要回報什麼</legend>
        <div class="grid grid-cols-2 gap-2">${Object.entries(REPORT_KINDS).map(([k, t], i) => `
          <label class="cursor-pointer"><input type="radio" name="ar-kind" value="${k}" class="peer sr-only" ${i === 0 ? 'checked' : ''}>
            <span class="block min-h-[48px] rounded-xl border-2 border-slate-300 bg-white p-2 text-center font-semibold peer-checked:border-blue-700 peer-checked:bg-blue-50">${esc(t)}</span></label>`).join('')}</div>
      </fieldset>
      <div><label for="ar-note" class="block font-bold mb-1">說明</label><input id="ar-note" maxlength="200" placeholder="例：想移交給 二堂的陳小姐；量起來不準" class="${INPUT}"></div>
      ${modalFoot('送出')}
    </form>`;
}

/** 一件財產的詳情：資料、要處理的事、能做的操作、異動紀錄 */
export function assetDetailModal(a) {
  const row = (k, v) => `<div class="py-1.5 grid grid-cols-3 gap-2"><dt class="text-slate-600 font-semibold">${esc(k)}</dt><dd class="col-span-2 font-semibold break-words">${v}</dd></div>`;
  const id = esc(a.id);
  return `
    <div class="p-5 space-y-4">
      ${modalHead(`${esc(a.categoryIcon || '📦')} ${esc(a.name)} <span class="font-mono text-base text-slate-600">${esc(a.no)}</span>`)}
      <p>${flags(a)}</p>
      ${a.forMe ? `<div class="rounded-xl border-2 border-blue-500 bg-blue-50 p-3"><p class="font-bold text-blue-950">${esc(a.pending.byName)} 要把這件移交給你</p>
        <div class="mt-2 flex flex-wrap gap-2"><button type="button" onclick="App.assetRespond('${id}', true)" class="${BTN} border-blue-700 bg-blue-700 text-white">✓ 確認接收</button>
        <button type="button" onclick="App.assetRespond('${id}', false)" class="${BTN} border-slate-400 bg-white">不接收</button></div></div>` : ''}
      ${a.pending && !a.forMe ? `<div class="rounded-xl border-2 border-blue-300 bg-blue-50 p-3">🔁 移交中：等 <b>${esc(a.pending.toName)}</b> 確認接收${a.pending.note ? `・${esc(a.pending.note)}` : ''}
        ${a.canManage ? `<button type="button" onclick="App.assetCancelTransfer('${id}')" class="ml-2 underline font-semibold text-blue-800">取消移交</button>` : ''}</div>` : ''}
      ${a.openReport ? `<div class="rounded-xl border-2 border-purple-400 bg-purple-50 p-3">📣 <b>${esc(a.openReport.byName)}</b> 回報：${esc(REPORT_KINDS[a.openReport.kind])}${a.openReport.note ? `：${esc(a.openReport.note)}` : ''}
        <span class="block text-sm text-slate-600">${esc(fmtTime(a.openReport.at))}</span>
        ${a.canManage ? `<button type="button" onclick="App.assetResolveReport('${id}')" class="mt-1 ${BTN} border-purple-600 bg-white text-purple-900">✔ 已處理</button>` : ''}</div>` : ''}
      ${a.checkPending && (a.isMine || a.canManage) ? `<div class="rounded-xl border-2 border-sky-400 bg-sky-50 p-3"><p class="font-bold mb-1">🔍 盤點：這件還在嗎？</p>${quickCheck(a)}</div>` : ''}
      <dl class="divide-y divide-slate-200">
        ${row('類別', esc(a.categoryName || a.category))}
        ${a.spec ? row('規格', esc(a.spec)) : ''}
        ${row('保管人', `${esc(a.custodianName)}${a.unitName ? `<span class="font-normal text-slate-600">（${esc(a.unitName)}）</span>` : ''}`)}
        ${row('存放地點', esc(a.location || '—'))}
        ${row('取得', `${esc(a.acquiredAt || '—')}・${money(a.cost)}`)}
        ${row('使用年限', a.lifeYears ? `${a.lifeYears} 年（已用 ${usedYears(a.acquiredAt)} 年${overLife(a) ? '，<span class="text-orange-800">已超過</span>' : ''}）` : '未設定')}
        ${a.lastCheck ? row('最後盤點', `${esc(CHECK_RESULTS[a.lastCheck.result].label)}・${esc(fmtDate(a.lastCheck.at))}・${esc(a.lastCheck.byName)}${a.lastCheck.note ? `：${esc(a.lastCheck.note)}` : ''}`) : ''}
        ${a.note ? row('備註', esc(a.note)) : ''}
      </dl>
      <div class="flex flex-wrap gap-2">
        ${a.canManage ? `
          <button type="button" onclick="App.openAssetForm('${id}')" class="${BTN} border-slate-400 hover:bg-slate-100">✏️ 修改</button>
          ${a.status !== 'SCRAPPED' && !a.pending ? `<button type="button" onclick="App.openAssetTransfer('${id}')" class="${BTN} border-blue-600 text-blue-800 hover:bg-blue-50">🔁 移交</button>` : ''}
          <button type="button" onclick="App.openAssetStatus('${id}')" class="${BTN} border-amber-600 text-amber-900 hover:bg-amber-50">${a.status === 'SCRAPPED' ? '↩ 撤銷報廢' : '🔄 狀態／報廢'}</button>
          <button type="button" onclick="App.deleteThing('asset', '${id}')" class="${BTN} border-red-600 text-red-700 hover:bg-red-50">🗑 刪除（登錄錯誤）</button>` : ''}
        ${a.canReport && a.status !== 'SCRAPPED' ? `<button type="button" onclick="App.openAssetReport('${id}')" class="${BTN} border-purple-600 text-purple-900 hover:bg-purple-50">📣 回報問題</button>` : ''}
      </div>
      <section><h3 class="font-extrabold mb-1">📜 異動紀錄</h3>
        <ol class="space-y-2">${(a.history || []).map((h) => `<li class="rounded-xl bg-slate-50 border border-slate-200 p-2">
          <span class="font-bold">${esc(ASSET_ACTIONS[h.action] || h.action)}</span> <span class="text-sm text-slate-600">${esc(fmtTime(h.at))}・${esc(h.byName)}</span>
          ${h.note ? `<span class="block text-slate-700 break-words">${esc(h.note)}</span>` : ''}</li>`).join('')}</ol>
      </section>
    </div>`;
}

/** 首頁的「🏷️ 財產」待辦（接收、盤點、回報） */
export function assetTodoCard(s) {
  if (!s) return '';
  const parts = [s.receive ? `${s.receive} 件等你確認接收` : '', s.check ? `${s.check} 件要盤點確認` : '', s.canManage && s.reports ? `${s.reports} 件回報待處理` : ''].filter(Boolean);
  if (!parts.length) return '';
  return `
    <button type="button" onclick="App.navTo('assets')" class="w-full mb-4 text-left rounded-2xl border-2 border-teal-500 bg-teal-50 p-4 flex flex-wrap items-center gap-2 hover:bg-teal-100">
      <span class="text-3xl" aria-hidden="true">🏷️</span>
      <span class="flex-1 min-w-[200px] font-bold text-teal-950">財產：${esc(parts.join('、'))}</span>
      <span class="font-semibold text-teal-900 underline">前往 →</span>
    </button>`;
}

