/** 單位與領用上限（需 unit.manage） */
import { pageHelp } from './page-help.js';
import { esc } from '../../shared/html.js';
import { jumpLink } from './links.js';
import { displayName } from '../../domain/constants.js';
import { limitText, quotaRule } from '../../domain/units.js';
import { deletedSection } from './trash.js';
import { stockStatus } from '../../domain/inventory.js';
import { t } from '../terms.js';
import { shouldGroup, groupItems, itemCategory } from '../../domain/item-groups.js';

const BOX = 'bg-white rounded-2xl border-2 border-slate-200 p-4';
const INPUT = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const BTN = 'min-h-[44px] px-3 rounded-xl border-2 font-semibold';

/** 有啟用數量管控的流程及其品項 */
export const quotaWorkflows = (workflows) => workflows
  .filter((w) => w.quota?.enabled)
  .map((w) => ({ wf: w, items: w.fields.find((f) => f.key === w.quota.item_field)?.options || [] }));

/**
 * 各業務可以設上限的品項，依倉庫分組（後端 units.quotaItems：附現在剩多少，看得到那個倉庫的人才有數字）
 * 還沒載入（或舊後端）就用品項欄位的選項，當成一組
 */
function quotaGroups(wf, items, quotaItems) {
  const got = quotaItems?.find((x) => x.id === wf.id)?.groups;
  if (got?.length) return got;
  return items.length ? [{ warehouseId: '', name: '品項', icon: '📋', canView: false, items: items.map((name) => ({ name })) }] : [];
}

/** 「剩餘可領 12 個」（偏低、沒有了就標顏色）；看不到這個倉庫的數字 → 空白 */
function stockLine(it) {
  if (typeof it?.available !== 'number') return '';
  const st = stockStatus(it);
  const cls = st.key === 'ok' ? 'text-slate-600' : st.key === 'low' ? 'text-amber-800 font-semibold' : 'text-red-700 font-semibold';
  return `<span class="block text-sm ${cls}">📦 ${esc(t('stock.available'))} ${Math.max(it.available, 0)}${it.unit ? ` ${esc(it.unit)}` : ''}${st.key === 'ok' ? '' : `（${esc(t(`stock.status.${st.key}`))}）`}</span>`;
}

/** 領用（庫存連動）但還沒開「數量管控」的業務：開了才能設單位上限 */
const quotaOffWorkflows = (workflows) => workflows.filter((w) => w.inventory?.enabled && w.inventory.direction !== 'in' && !w.quota?.enabled); // 🛒 補貨不算額度

/** 「還沒開數量管控」的提醒＋直接去開的按鈕（有流程設定權限才有按鈕） */
function quotaOffNotice(workflows, canEditWorkflows) {
  const off = quotaOffWorkflows(workflows);
  if (!off.length) return '';
  return `
    <div class="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 space-y-2">
      <p>${off.map((w) => `「${esc(w.name)}」`).join('')}還沒開啟<b>數量管控</b>，所以還不能設定各單位的領用上限（每次、每月最多領多少）。</p>
      <div class="flex flex-wrap gap-2">
        ${canEditWorkflows
          ? off.map((w) => `<button type="button" onclick="App.openQuotaSettings('${esc(w.id)}')" class="min-h-[44px] px-3 rounded-xl border-2 border-amber-600 bg-white font-bold text-amber-900 hover:bg-amber-100">⚙️ 開啟「${esc(w.name)}」的數量管控 ↗</button>`).join('')
          : '<span class="text-sm text-slate-700">請有「流程設定」權限的人到流程設定開啟。</span>'}
      </div>
    </div>`;
}

function usageBar(used, limit) {
  if (limit === null || limit === undefined) return `<span class="text-slate-700">${used}</span>`;
  const pct = limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100));
  const color = used > limit ? 'bg-red-600' : pct >= 80 ? 'bg-amber-500' : 'bg-green-600';
  return `
    <div class="flex items-center gap-2">
      <div class="flex-1 h-3 rounded-full bg-slate-200 overflow-hidden min-w-[80px]" role="progressbar" aria-valuenow="${used}" aria-valuemin="0" aria-valuemax="${limit}">
        <div class="h-full ${color}" style="width:${pct}%"></div>
      </div>
      <span class="whitespace-nowrap ${used > limit ? 'text-red-700 font-bold' : ''}">${used} / ${limit}</span>
    </div>`;
}

export function unitsView({ units, users, workflows, usage, canEditWorkflows = false, canEditUsers = false, deleted = [], quotaItems = null }) {
  const qwfs = quotaWorkflows(workflows);
  const stockOf = (wfId, name) => quotaItems?.find((x) => x.id === wfId)?.groups.flatMap((g) => g.items).find((i) => i.name === name);
  const nameOf = (id) => displayName(users.find((u) => u.id === id));
  return `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-1">
      <h2 class="text-xl font-extrabold">🏢 單位與領用上限</h2>
      <button onclick="App.openUnitForm()" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 新增單位</button>
    </div>
    ${pageHelp('units', `各單位的主管、上級單位、領用上限。統計月份：<b>${esc(usage.month)}</b>（不含被駁回的單）。<button onclick="App.jumpTo('org')" class="ml-1 underline font-semibold text-blue-800">🪜 各單位的職稱與層級 ↗</button>`,
    `<p>人員的單位在「🗺️ 組織圖」或「👥 人員清單」設定${canEditUsers ? `（<button onclick="App.jumpTo('access')" class="underline font-semibold text-blue-800">前往 ↗</button>）` : ''}。</p><p>申請超過單位上限時，申請人要說明額外需求，並先由<b>單位主管</b>審核；不論核准或駁回都會永久記錄。</p>`)}
    ${quotaOffWorkflows(workflows).length ? `<div class="mb-4">${quotaOffNotice(workflows, canEditWorkflows)}</div>`
      : qwfs.length ? '' : `<div class="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 mb-4 flex flex-wrap items-center gap-2"><span class="flex-1 min-w-[200px]">目前沒有流程啟用「數量管控」，請到「⚙️ 流程設定」的流程中開啟。</span>${canEditWorkflows ? jumpLink('前往流程設定', "App.jumpTo('settings')") : ''}</div>`}
    <div class="grid gap-3 lg:grid-cols-2">
      ${units.map((unit) => {
        const members = users.filter((u) => u.unitId === unit.id);
        const rows = unit.quotas.map((rule) => {
          const wf = workflows.find((w) => w.id === rule.workflow_id);
          const used = usage.rows.find((x) => x.unitId === unit.id && x.workflowId === rule.workflow_id && x.item === rule.item)?.used ?? 0;
          if (!wf?.quota?.enabled) { // 業務刪掉了、或關掉數量管控：這條上限不會檢查（下次儲存這個單位時拿掉）
            return `<tr class="border-t border-slate-200 text-slate-500">
              <td class="py-2 pr-2">${esc(rule.item)}</td>
              <td class="py-2" colspan="2">${wf ? `「${esc(wf.name)}」沒開數量管控` : '原本的申請業務已刪除'}，不會檢查</td>
            </tr>`;
          }
          return `<tr class="border-t border-slate-200">
            <td class="py-2 pr-2">${esc(rule.item)}${qwfs.length > 1 ? `<span class="block text-sm text-slate-600">${esc(wf?.name || '')}</span>` : ''}${stockLine(stockOf(rule.workflow_id, rule.item))}</td>
            <td class="py-2 pr-2 text-center">${esc(limitText(rule.per_request))}</td>
            <td class="py-2">${usageBar(used, rule.monthly)}</td>
          </tr>`;
        }).join('');
        return `
          <section class="${BOX} ${unit.active ? '' : 'bg-slate-50'}">
            <div class="flex flex-wrap items-start gap-2">
              <div class="flex-1 min-w-[180px]">
                <h3 class="text-lg font-extrabold">${esc(unit.name)}${unit.active ? '' : ' <span class="rounded-md bg-slate-200 px-2 py-0.5 text-sm text-slate-800">已停用</span>'}</h3>
                <p class="text-slate-700">👤 單位主管（審核者）：${unit.supervisors.length ? esc(unit.supervisors.map(nameOf).join('、')) : '<span class="text-red-700">未設定</span>'}</p>
                ${unit.parent_id && units.some((x) => x.id === unit.parent_id) ? `<p class="text-slate-700">⬆ 上級單位：${esc(units.find((x) => x.id === unit.parent_id).name)}</p>` : ''}
                <p class="text-slate-700">👥 成員 ${members.length} 人${members.length ? `：<span class="text-sm">${esc(members.map((m) => m.name).join('、'))}</span>` : ''}</p>
                ${unit.phone || unit.location ? `<p class="text-slate-700">${unit.phone ? `📞 ${esc(unit.phone)}` : ''}${unit.phone && unit.location ? '・' : ''}${unit.location ? `📍 ${esc(unit.location)}` : ''}</p>` : ''}
                ${unit.note ? `<p class="text-sm text-slate-600">${esc(unit.note)}</p>` : ''}
              </div>
              <div class="flex gap-2">
                <button onclick="App.openUnitForm('${esc(unit.id)}')" class="${BTN} border-slate-400 hover:bg-slate-100">編輯 / 設定上限</button>
                <button onclick="App.deleteUnit('${esc(unit.id)}')" class="${BTN} border-red-600 text-red-700 hover:bg-red-50">🗑 刪除</button>
              </div>
            </div>
            ${unit.quotas.length ? `
              <table class="w-full text-left mt-3">
                <thead><tr class="text-slate-600"><th class="py-1 pr-2">品項</th><th class="py-1 pr-2 text-center">單次上限</th><th class="py-1">本月已領 / 每月上限</th></tr></thead>
                <tbody>${rows}</tbody>
              </table>` : '<p class="mt-3 text-slate-600">沒有設定領用上限（不限量）</p>'}
            <button onclick="App.goHistory({ unitId: '${esc(unit.id)}', quota: 'over' })" class="mt-2 min-h-[44px] underline font-semibold text-blue-800">查看此單位的超量申請 →</button>
          </section>`;
      }).join('')}
    </div>
    ${deletedSection({ kind: 'unit', title: '單位', rows: deleted, hint: '恢復後職稱、主管、領用上限都和刪除前一樣。' })}`;
}

/**
 * ⬆ 上級單位：流程的「主管的主管」從這裡往上找；單位沒設主管時，「申請人的單位主管」也往這裡找
 *   自己底下的單位不能選（會繞成一圈）
 */
function parentPicker(u, units) {
  const list = units.filter((x) => x.active !== false && !x.deleted && x.id !== u.id);
  const below = new Set();
  if (u.id) { let grow = true; while (grow) { grow = false; list.forEach((x) => { if ((x.parent_id === u.id || below.has(x.parent_id)) && !below.has(x.id)) { below.add(x.id); grow = true; } }); } }
  const chain = [];
  for (let p = list.find((x) => x.id === u.parent_id), seen = new Set(); p && !seen.has(p.id); p = list.find((x) => x.id === p.parent_id)) { seen.add(p.id); chain.push(p.name); }
  return `
    <div>
      <label for="un-parent" class="block font-bold mb-1">⬆ 上級單位（選填）</label>
      <select id="un-parent" class="${INPUT}">
        <option value="">（沒有，最上層）</option>
        ${list.filter((x) => !below.has(x.id)).map((x) => `<option value="${esc(x.id)}" ${x.id === u.parent_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
      </select>
      <p class="text-sm text-slate-600 mt-1">流程裡的「主管的主管」從這裡往上找（主管自己送的單：「單位主管」那一關跳過，「主管的主管」就是上級單位的主管）；這個單位沒設主管時，「申請人的單位主管」也交給上級單位的主管。${chain.length ? `目前往上：${esc([u.name || '這個單位', ...chain].join(' → '))}` : ''}</p>
    </div>`;
}

/** 新增 / 編輯單位：名稱、單位主管、各品項上限 */
export function unitModal(unit, { users, workflows, canEditWorkflows = false, quotaItems = null, units = [] }) {
  const isNew = !unit;
  const u = unit || { name: '', supervisors: [], quotas: [], note: '' };
  const qwfs = quotaWorkflows(workflows);
  const active = users.filter((x) => x.active);
  const num = (id, value, label) => `<input id="${id}" type="number" inputmode="numeric" min="0" value="${value === null || value === undefined ? '' : esc(value)}" placeholder="不限" aria-label="${esc(label)}" class="w-20 sm:w-28 min-h-[48px] rounded-xl border-2 border-slate-400 px-2 text-center">`;
  const blocks = qwfs.map(({ wf, items }) => ({ wf, groups: quotaGroups(wf, items, quotaItems) }));
  const total = blocks.reduce((n, b) => n + b.groups.reduce((m, g) => m + g.items.length, 0), 0);
  const setIn = (wfId, names) => u.quotas.filter((q) => q.workflow_id === wfId && names.includes(q.item)).length;
  return `
    <form id="unit-form" class="flex flex-col" novalidate>
      <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3 z-10">
        <h2 class="flex-1 text-xl font-extrabold">${isNew ? '＋ 新增單位' : `編輯單位：${esc(u.name)}`}</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <div class="px-5 py-4 space-y-5">
        <div class="grid gap-3 sm:grid-cols-2">
          <div><label for="un-name" class="block font-bold mb-1">單位名稱</label><input id="un-name" value="${esc(u.name)}" maxlength="20" placeholder="例：四堂" class="${INPUT}"></div>
          <div><label for="un-loc" class="block font-bold mb-1">位置（選填）</label><input id="un-loc" value="${esc(u.location || '')}" maxlength="20" placeholder="例：行政大樓一樓" class="${INPUT}"></div>
          <div class="sm:col-span-2"><label for="un-phone" class="block font-bold mb-1">電話（選填）</label><input id="un-phone" value="${esc(u.phone || '')}" maxlength="60" placeholder="例：(03)365-1285 分機 260、256" class="${INPUT}"></div>
          <div class="sm:col-span-2"><label for="un-note" class="block font-bold mb-1">備註（選填）</label><input id="un-note" value="${esc(u.note || '')}" maxlength="60" class="${INPUT}"></div>
        </div>
        <fieldset>
          <legend class="font-bold">單位主管（可複選）</legend>
          <p class="text-sm text-slate-600">流程中設定為「申請人的單位主管」的關卡，以及超量審核，都會依申請人的單位交給這裡勾選的人；主管異動時，進行中的單據會改由新主管審核。</p>
          <div class="grid sm:grid-cols-2 gap-x-4 max-h-56 overflow-y-auto rounded-xl border border-slate-200 px-3 mt-1">
            ${active.map((x) => `
              <label class="inline-flex items-center gap-2 min-h-[44px] cursor-pointer">
                <input type="checkbox" class="w-6 h-6 accent-blue-700" data-supervisor="${esc(x.id)}" ${u.supervisors.includes(x.id) ? 'checked' : ''}>
                ${esc(displayName(x))}
              </label>`).join('')}
          </div>
        </fieldset>
        ${parentPicker(u, units)}
        ${quotaOffNotice(workflows, canEditWorkflows)}
        ${total > 10 ? `
          <div>
            <label for="un-q-find" class="block font-bold mb-1">🔍 找品項（領用上限）</label>
            <input id="un-q-find" type="search" placeholder="輸入品名的一部分，例如：膠帶" oninput="App.unitQuotaFilter(this.value)" class="${INPUT}">
            <p id="un-q-none" class="hidden mt-1 text-slate-600">找不到符合的品項</p>
          </div>` : ''}
        ${blocks.length ? blocks.map(({ wf, groups }, wi) => `
          <fieldset class="rounded-xl border-2 border-slate-300 p-3">
            <legend class="px-1 font-bold">${esc(wf.icon)} ${esc(wf.name)}：各品項上限（留空 = 不限）${setIn(wf.id, groups.flatMap((g) => g.items.map((i) => i.name))) ? `<span class="font-normal text-slate-600">・已設定 ${setIn(wf.id, groups.flatMap((g) => g.items.map((i) => i.name)))} 項</span>` : ''}</legend>
            <p class="text-sm text-slate-600">依倉庫分開，點倉庫展開。沒填的品項＝不限。</p>
            ${groups.map((g, gi) => {
              const set = setIn(wf.id, g.items.map((i) => i.name));
              const groupCats = shouldGroup(g.items);
              if (groupCats) g = { ...g, items: groupItems(g.items).flatMap((x) => x.list) }; // 同一類排在一起
              return `
              <details data-quota-group class="group mt-2 rounded-xl border-2 border-slate-200 bg-white">
                <summary class="cursor-pointer min-h-[52px] px-3 flex flex-wrap items-center gap-x-2 font-bold hover:bg-slate-50 rounded-xl">
                  <span>${esc(g.icon || '📦')} ${esc(g.name)}</span>
                  <span class="font-normal text-slate-600">${g.items.length} 項${set ? `・<b class="text-blue-800">已設定 ${set} 項</b>` : ''}</span>
                  <span class="ml-auto text-sm font-semibold text-blue-800 group-open:hidden" aria-hidden="true">展開 ▾</span><span class="ml-auto text-sm font-semibold text-blue-800 hidden group-open:inline" aria-hidden="true">收起 ▴</span>
                </summary>
                ${g.warehouseId && !g.canView ? '<p class="px-3 text-sm text-slate-600">沒有查看這個倉庫的權限，看不到剩多少。</p>' : ''}
                <table class="w-full text-left">
                  <thead><tr class="text-slate-600"><th class="py-1 pl-3">品項${g.canView ? `／${esc(t('stock.available'))}` : ''}</th><th class="py-1 text-center">單次上限</th><th class="py-1 pr-3 text-center">每月上限</th></tr></thead>
                  <tbody>
                    ${g.items.map((it, i) => {
                      // 品項多：依分類插一行小標題（打字找的時候整組沒有就藏起來，見 App 的 un-q 搜尋）
                      const cat = groupCats ? itemCategory(it) : '';
                      const head = cat && cat !== (i ? itemCategory(g.items[i - 1]) : null)
                        ? `<tr data-quota-cat="${esc(cat)}" class="bg-slate-100"><th colspan="3" scope="colgroup" class="py-1.5 pl-3 text-left font-extrabold">📂 ${esc(cat)}<span class="ml-2 text-sm font-normal text-slate-600">${g.items.filter((x) => itemCategory(x) === cat).length} 項</span></th></tr>` : '';
                      const rule = quotaRule(u, wf.id, it.name);
                      const id = `uq-${wi}-${gi}-${i}`;
                      return `${head}<tr class="border-t border-slate-200" data-quota-row data-cat="${esc(cat)}" data-wf="${esc(wf.id)}" data-item="${esc(it.name)}" data-id="${id}">
                        <td class="py-2 pl-3 pr-2">${esc(it.name)}${stockLine(it)}</td>
                        <td class="py-2 text-center">${num(`${id}-per`, rule?.per_request, `${it.name} 單次上限`)}</td>
                        <td class="py-2 pr-3 text-center">${num(`${id}-mon`, rule?.monthly, `${it.name} 每月上限`)}</td>
                      </tr>`;
                    }).join('')}
                  </tbody>
                </table>
              </details>`;
            }).join('')}
          </fieldset>`).join('') : quotaOffWorkflows(workflows).length ? '' : '<p class="text-slate-600">目前沒有流程啟用數量管控。</p>'}
        <p id="un-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      </div>
      ${isNew ? '' : `<div class="mx-5 mb-4 rounded-xl border-2 border-red-200 bg-red-50/50 p-3 flex flex-wrap items-center gap-2">
        <span class="flex-1 min-w-[200px] text-sm text-slate-700">單位裡沒有人、也沒有流程或倉庫設定用到它時才能刪除；以前的單據仍保留單位名稱。</span>
        <button type="button" onclick="App.deleteUnit('${esc(u.id)}')" class="min-h-[48px] px-4 rounded-xl border-2 border-red-600 text-red-700 font-bold hover:bg-red-50">🗑 刪除單位</button>
      </div>`}
      <div class="sticky bottom-0 bg-white border-t-2 border-slate-200 px-5 py-3 flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">儲存</button>
      </div>
    </form>`;
}
