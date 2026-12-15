/**
 * 🔗 資料關聯：不同倉庫的同一個品項（或同一種財產）連成一組
 *   🗺️ 關聯圖：一組一列、每個倉庫（單位）一欄，同一組的用線連起來；下面是還沒關聯的
 *   📋 清單：一組一列，各倉庫的數量並排、最右邊合計
 *   💡 系統建議：名稱很像的，按「✓ 是同一個」就連起來，「✕ 不是」之後不再建議
 *   直接操作：把品項拖到某一組＝加進去；拖到另一個沒關聯的品項上＝兩個連成新的一組；拖回「還沒關聯」＝拿出來
 *            點一下選取（可以選好幾個），下方會出現「🔗 連成一組」「放進這一組」等按鈕（手機、不方便拖的人用）
 *   👀 總表：選要哪幾組、哪些欄位（例如只要名稱和剩餘可領），先預覽，再下載 Excel 或列印
 */
import { pageHelp } from './page-help.js';
import { esc } from '../../shared/html.js';
import { t } from '../terms.js';
import { ASSET_STATUS } from '../../domain/assets.js';
import { RELATION_KINDS, pairKey } from '../../domain/relations.js';
import { jumpLink } from './links.js';

/** 總表可以選的欄位（num：數字，會算合計） */
export const RELATION_FIELDS = {
  item: [
    { key: 'name', label: () => '名稱' },
    { key: 'available', label: () => t('stock.available'), num: true },
    { key: 'stock', label: () => t('stock.onHand'), num: true },
    { key: 'reserved', label: () => t('stock.reserved'), num: true },
    { key: 'safety', label: () => t('stock.minimum'), num: true },
    { key: 'unit', label: () => '單位' },
    { key: 'monthIn', label: () => '本月進', num: true },
    { key: 'monthOut', label: () => '本月出', num: true },
  ],
  asset: [
    { key: 'count', label: () => '件數', num: true },
    { key: 'nos', label: () => '財產編號' },
    { key: 'custodian', label: () => '保管人' },
    { key: 'status', label: () => '狀態' },
  ],
};
export const DEFAULT_FIELDS = { item: ['name', 'available'], asset: ['count'] };

/**
 * 這一頁要的資料整理好：欄（倉庫／單位）、每一組的成員、還沒關聯的
 * @returns {{ cols, groups: [{ id, name, members: entity[], hidden }], free: entity[], entities: Map }}
 */
export function relationModel(data, kind) {
  const groupsAll = data.groups.filter((g) => g.kind === kind);
  if (kind === 'item') {
    const cols = data.warehouses.map((w) => ({ id: w.id, name: w.name, icon: w.icon }));
    const entities = new Map(data.items.map((i) => [i.id, { ...i, col: i.warehouseId, label: i.name }]));
    const groups = groupsAll.map((g) => ({ ...g, members: g.members.map((id) => entities.get(id)).filter(Boolean), hidden: g.members.filter((id) => !entities.has(id)).length }))
      .filter((g) => g.members.length);
    const used = new Set(groups.flatMap((g) => g.members.map((m) => m.id)));
    return { cols, groups, free: [...entities.values()].filter((e) => !used.has(e.id)), entities };
  }
  // 財產：同名的就是同一種；欄＝單位
  const byName = new Map();
  for (const a of data.assets) {
    if (!a.name) continue;
    if (!byName.has(a.name)) byName.set(a.name, { id: a.name, name: a.name, label: a.name, col: '', assets: [] });
    byName.get(a.name).assets.push(a);
  }
  const unitIds = [...new Set(data.assets.map((a) => a.unitId))];
  const cols = unitIds.map((id) => ({ id, name: data.assets.find((a) => a.unitId === id)?.unitName || '（沒有單位）', icon: '🏢' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  const groups = groupsAll.map((g) => ({ ...g, members: g.members.map((n) => byName.get(n)).filter(Boolean), hidden: g.members.filter((n) => !byName.has(n)).length }))
    .filter((g) => g.members.length);
  const used = new Set(groups.flatMap((g) => g.members.map((m) => m.id)));
  return { cols, groups, free: [...byName.values()].filter((e) => !used.has(e.id)), entities: byName };
}

/* ---------- 總表（預覽、Excel 共用） ---------- */
const sum = (list, k) => list.reduce((n, x) => n + (Number(x[k]) || 0), 0);
function itemCell(list, f) {
  if (!list.length) return '';
  if (f.num) return sum(list, f.key);
  return [...new Set(list.map((x) => x[f.key]).filter((v) => v !== '' && v != null))].join('、');
}
function assetCell(list, key) {
  if (!list.length) return key === 'count' ? '' : '';
  if (key === 'count') return list.length;
  if (key === 'nos') return list.map((a) => a.no).join('、');
  if (key === 'custodian') return [...new Set(list.map((a) => a.custodianName).filter(Boolean))].join('、');
  const counts = {};
  list.forEach((a) => { const l = ASSET_STATUS[a.status]?.label || a.status; counts[l] = (counts[l] || 0) + 1; });
  return Object.entries(counts).map(([l, n]) => `${l} ${n}`).join('、');
}

/**
 * 一組一列，各倉庫（單位）並排；數字欄最右邊加合計
 * @param {{ fields: string[], groupIds: string[], colIds: string[], withFree: boolean }} opt
 */
export function relationSheet(model, kind, opt) {
  const defs = RELATION_FIELDS[kind].filter((f) => opt.fields.includes(f.key));
  const cols = model.cols.filter((c) => opt.colIds.includes(c.id));
  const rows0 = model.groups.filter((g) => opt.groupIds.includes(g.id)).map((g) => ({ name: g.name, members: g.members }));
  if (opt.withFree) model.free.forEach((e) => rows0.push({ name: e.label, members: [e], free: true }));
  const headers = ['關聯組'];
  const numeric = [];
  cols.forEach((c) => defs.forEach((f) => { if (f.num) numeric.push(headers.length); headers.push(`${c.name}｜${f.label()}`); }));
  const totals = defs.filter((f) => f.num);
  totals.forEach((f) => { numeric.push(headers.length); headers.push(`合計｜${f.label()}`); });
  const rows = rows0.map((r) => {
    const out = [r.name];
    const inCol = (c) => (kind === 'item' ? r.members.filter((m) => m.col === c.id) : r.members.flatMap((m) => m.assets).filter((a) => a.unitId === c.id));
    cols.forEach((c) => defs.forEach((f) => out.push(kind === 'item' ? itemCell(inCol(c), f) : assetCell(inCol(c), f.key))));
    totals.forEach((f) => out.push(cols.reduce((n, c) => n + (Number(kind === 'item' ? itemCell(inCol(c), f) : assetCell(inCol(c), f.key)) || 0), 0)));
    return out;
  });
  const k = RELATION_KINDS[kind];
  return {
    name: `${k.label}總表`, title: `🔗 ${k.label}總表（${rows.length} 列・${cols.length} 個${k.col}）`,
    sub: '一組一列，各' + k.col + '並排；改左邊的選項，預覽馬上跟著變',
    headers, rows, numeric,
    widths: headers.map((h, i) => (i === 0 ? '5cm' : numeric.includes(i) ? '2.6cm' : '4cm')),
  };
}

/** 總表預覽左邊的選項 */
export function sheetOptions(model, kind, opt) {
  const box = (name, value, on, label, extra = '') => `
    <label class="flex items-center gap-2 min-h-[40px] cursor-pointer"><input type="checkbox" name="${name}" value="${esc(value)}" ${on ? 'checked' : ''} onchange="App.relSheetOpt()" class="w-5 h-5 shrink-0">
      <span class="min-w-0 break-words">${label}</span>${extra}</label>`;
  const k = RELATION_KINDS[kind];
  return `
    <form id="rel-sheet-opt" onsubmit="event.preventDefault()" class="space-y-3">
      <fieldset class="rounded-xl border-2 border-slate-200 p-3">
        <legend class="px-1 font-bold">要哪些欄位</legend>
        ${RELATION_FIELDS[kind].map((f) => box('field', f.key, opt.fields.includes(f.key), esc(f.label()))).join('')}
      </fieldset>
      <fieldset class="rounded-xl border-2 border-slate-200 p-3">
        <legend class="px-1 font-bold">哪些${k.col}</legend>
        ${model.cols.map((c) => box('col', c.id, opt.colIds.includes(c.id), `${esc(c.icon)} ${esc(c.name)}`)).join('')}
      </fieldset>
      <fieldset class="rounded-xl border-2 border-slate-200 p-3">
        <legend class="px-1 font-bold">哪幾組</legend>
        <div class="flex gap-2 mb-1 text-sm">
          <button type="button" onclick="App.relSheetAll(true)" class="min-h-[36px] px-2 rounded-lg border-2 border-slate-300 font-semibold hover:bg-slate-100">全選</button>
          <button type="button" onclick="App.relSheetAll(false)" class="min-h-[36px] px-2 rounded-lg border-2 border-slate-300 font-semibold hover:bg-slate-100">全不選</button>
        </div>
        <div class="max-h-[30vh] overflow-y-auto">${model.groups.map((g) => box('group', g.id, opt.groupIds.includes(g.id), `🔗 ${esc(g.name)}`, `<span class="ml-auto text-sm text-slate-600 shrink-0">${g.members.length}</span>`)).join('') || '<p class="text-sm text-slate-600">還沒有關聯組</p>'}</div>
        ${box('free', '1', opt.withFree, `也列出還沒關聯的（${model.free.length}）`)}
      </fieldset>
    </form>`;
}

/* ---------- 畫面 ---------- */
const qtyOf = (e, kind) => (kind === 'item' ? `${e.available}${esc(e.unit || '')}` : `${e.assets.length} 件`);
const colName = (model, id) => model.cols.find((c) => c.id === id)?.name || '';

function chip(e, kind, { sel, canManage, inGroup = '', showCol = false, model }) {
  const on = sel.includes(e.id);
  const id = esc(JSON.stringify(e.id));
  return `<span ${canManage ? 'draggable="true"' : ''} data-rel-chip="${esc(e.id)}" ${on && sel.length > 1 ? `data-drag-count="${sel.length}"` : ''}
      ondragstart="event.stopPropagation(); App.relDragStart(event, ${id}, '${esc(inGroup)}')" ondragend="App.relDragEnd()"
      ${canManage ? `ondragover="App.relChipOver(event)" ondragleave="App.relLeave(event)" ondrop="App.relChipDrop(event, ${id})"` : ''}
      ${canManage ? `onclick="App.relToggle(${id}, event)" onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); App.relToggle(${id}, event); }" role="button" tabindex="0" aria-pressed="${on}"` : ''}
      title="${esc(e.label)}${kind === 'asset' ? `：${e.assets.length} 件` : `（${esc(e.warehouseName)}）`}${canManage ? '。點一下選取；拖到某一組就加進去，拖到另一個上面就連成一組' : ''}"
      class="relative z-[1] inline-flex items-center gap-1 max-w-full min-h-[40px] rounded-full border-2 px-3 text-[15px] select-none ${canManage ? 'cursor-grab' : ''}
        ${on ? 'border-purple-600 bg-purple-100 ring-2 ring-purple-300' : inGroup ? 'border-blue-600 bg-blue-50' : 'border-slate-300 bg-white hover:border-blue-500'}">
      ${on ? '<span class="text-purple-700 font-bold" aria-hidden="true">✓</span>' : ''}
      <span class="font-semibold truncate">${esc(e.label)}</span>
      <span class="shrink-0 text-sm text-slate-600 tabular-nums">${qtyOf(e, kind)}</span>
      ${showCol && kind === 'item' ? `<span class="shrink-0 text-xs text-slate-600">・${esc(colName(model, e.col))}</span>` : ''}
    </span>`;
}

function suggestionsHtml(sugs, model, kind, canManage) {
  if (!canManage || !sugs.length) return '';
  const shown = sugs.slice(0, 8);
  return `
    <section class="rounded-2xl border-2 border-amber-400 bg-amber-50 p-3" aria-labelledby="rel-sug-h">
      <div class="flex flex-wrap items-center gap-2 mb-2">
        <h3 id="rel-sug-h" class="flex-1 min-w-[200px] font-extrabold text-lg">💡 系統找到 ${sugs.length} 組名稱很像的，是同一個東西嗎？</h3>
        ${sugs.length > 1 ? `<button type="button" onclick="App.relAcceptAll()" class="min-h-[44px] px-3 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold">✓ 全部都是（${sugs.length} 組）</button>` : ''}
      </div>
      <ul class="grid gap-2 md:grid-cols-2">
        ${shown.map((s, i) => `
          <li class="rounded-xl border-2 border-amber-300 bg-white p-2 flex flex-wrap items-center gap-2">
            <div class="flex-1 min-w-[180px]">
              <span class="block font-bold">🔗 ${esc(s.name)} <span class="text-sm font-normal text-slate-600">像 ${Math.round(s.score * 100)}%</span></span>
              <span class="block text-sm text-slate-700 break-words">${s.ids.map((id) => { const e = model.entities.get(id); return e ? `${esc(e.label)}${kind === 'item' ? `（${esc(colName(model, e.col))}）` : `（${e.assets.length} 件）`}` : ''; }).join('、')}</span>
            </div>
            <button type="button" onclick="App.relAccept(${i})" class="min-h-[44px] px-3 rounded-xl border-2 border-green-700 text-green-800 font-bold hover:bg-green-50">✓ 是同一個</button>
            <button type="button" onclick="App.relDismiss(${i})" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">✕ 不是</button>
          </li>`).join('')}
      </ul>
      ${sugs.length > shown.length ? `<p class="mt-1 text-sm text-slate-700">還有 ${sugs.length - shown.length} 組，處理完上面的會接著出現</p>` : ''}
    </section>`;
}

/** 選取了東西：下方浮出的操作列 */
function selectionBar(st, model, kind) {
  if (!st.sel.length) return '';
  const linked = st.sel.filter((id) => model.groups.some((g) => g.members.some((m) => m.id === id)));
  return `
    <div class="sticky bottom-20 md:bottom-4 z-30 mt-3 rounded-2xl border-2 border-purple-600 bg-white shadow-xl p-2 flex flex-wrap items-center gap-2" role="region" aria-label="選取的項目">
      <span class="font-bold px-2">已選 ${st.sel.length} 個</span>
      ${st.sel.length >= 2 ? '<button type="button" onclick="App.relLinkSelected()" class="min-h-[44px] px-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">🔗 連成一組</button>' : ''}
      ${model.groups.length ? '<span class="text-sm text-slate-700">或點某一組的「⤵ 放進這組」</span>' : ''}
      ${linked.length ? `<button type="button" onclick="App.relUnlinkSelected()" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-500 font-semibold hover:bg-slate-100">✂ 拿出來（${linked.length}）</button>` : ''}
      <button type="button" onclick="App.relClearSel()" class="ml-auto min-h-[44px] px-3 rounded-xl border-2 border-slate-300 font-semibold hover:bg-slate-100">取消選取</button>
    </div>`;
}

function groupHead(g, canManage, st) {
  const id = esc(JSON.stringify(g.id));
  return `
    <div class="flex items-start gap-1 min-w-0">
      <span class="text-lg" aria-hidden="true">🔗</span>
      <div class="flex-1 min-w-0">
        <span class="block font-extrabold break-words">${esc(g.name)}</span>
        <span class="block text-xs text-slate-600">${g.members.length} 筆${g.hidden ? `・另有 ${g.hidden} 筆你看不到` : ''}</span>
      </div>
      ${canManage ? `
        ${st.sel.length ? `<button type="button" onclick="App.relAddSelected(${id})" class="shrink-0 min-h-[40px] px-2 rounded-lg border-2 border-purple-600 text-purple-800 text-sm font-bold hover:bg-purple-50">⤵ 放進這組</button>` : ''}
        <button type="button" onclick="App.relRename(${id})" aria-label="改組名 ${esc(g.name)}" class="shrink-0 w-10 h-10 rounded-lg hover:bg-slate-100">✏️</button>
        <button type="button" onclick="App.relRemove(${id})" aria-label="解除關聯 ${esc(g.name)}" class="shrink-0 w-10 h-10 rounded-lg hover:bg-red-50">🗑</button>` : ''}
    </div>`;
}

/** 關聯圖（電腦）：一組一列、每個倉庫一欄，同一組用線連起來 */
function graphGrid(model, kind, st, canManage) {
  const n = model.cols.length;
  const tpl = `grid-template-columns: minmax(200px, 240px) repeat(${Math.max(n, 1)}, minmax(170px, 1fr))`;
  const head = `<div class="contents">
      <div class="sticky top-0 z-10 bg-slate-100 px-3 py-2 font-bold">${kind === 'item' ? '關聯組' : '關聯組／財產名稱'}</div>
      ${model.cols.map((c) => `<div class="sticky top-0 z-10 bg-slate-100 px-3 py-2 font-bold truncate" title="${esc(c.name)}">${esc(c.icon)} ${esc(c.name)}</div>`).join('')}
    </div>`;
  const opt = { sel: st.sel, canManage, model };
  const row = (g) => {
    const gid = esc(JSON.stringify(g.id));
    const drop = canManage ? `data-rel-row="${esc(g.id)}" ondragover="App.relRowOver(event)" ondragleave="App.relLeave(event)" ondrop="App.relRowDrop(event, ${gid})"` : '';
    if (kind === 'item') {
      const idx = model.cols.map((c, i) => (g.members.some((m) => m.col === c.id) ? i : -1)).filter((i) => i >= 0);
      const lo = Math.min(...idx); const hi = Math.max(...idx);
      return `<div class="contents group/row">
        <div ${drop} class="border-t-2 border-slate-200 bg-white px-3 py-2">${groupHead(g, canManage, st)}</div>
        ${model.cols.map((c, i) => {
          const here = g.members.filter((m) => m.col === c.id);
          const line = idx.length > 1 && i >= lo && i <= hi
            ? `<span aria-hidden="true" class="absolute top-1/2 h-1 -mt-0.5 rounded-full bg-blue-400 ${i === lo ? 'left-1/2 right-0' : i === hi ? 'left-0 right-1/2' : 'inset-x-0'}"></span>` : '';
          return `<div ${drop} class="relative border-t-2 border-slate-200 bg-white px-2 py-2 flex flex-col items-center justify-center gap-1 min-h-[64px]">${line}${here.map((m) => chip(m, kind, { ...opt, inGroup: g.id })).join('')}</div>`;
        }).join('')}
      </div>`;
    }
    // 財產：左邊放名稱，各單位顯示件數，同一組有的單位用線連起來
    const idx = model.cols.map((c, i) => (g.members.some((m) => m.assets.some((a) => a.unitId === c.id)) ? i : -1)).filter((i) => i >= 0);
    const lo = Math.min(...idx); const hi = Math.max(...idx);
    return `<div class="contents">
      <div ${drop} class="border-t-2 border-slate-200 bg-white px-3 py-2 space-y-1">${groupHead(g, canManage, st)}
        <div class="flex flex-wrap gap-1">${g.members.map((m) => chip(m, kind, { ...opt, inGroup: g.id })).join('')}</div></div>
      ${model.cols.map((c, i) => {
        const list = g.members.flatMap((m) => m.assets).filter((a) => a.unitId === c.id);
        const line = idx.length > 1 && i >= lo && i <= hi
          ? `<span aria-hidden="true" class="absolute top-1/2 h-1 -mt-0.5 rounded-full bg-blue-400 ${i === lo ? 'left-1/2 right-0' : i === hi ? 'left-0 right-1/2' : 'inset-x-0'}"></span>` : '';
        return `<div ${drop} class="relative border-t-2 border-slate-200 bg-white px-2 py-2 flex items-center justify-center min-h-[64px]">${line}${list.length
          ? `<span class="relative z-[1] rounded-full border-2 border-blue-600 bg-blue-50 px-3 py-1 font-bold tabular-nums" title="${esc(list.map((a) => a.no).join('、'))}">${list.length} 件</span>` : ''}</div>`;
      }).join('')}
    </div>`;
  };
  const freeRow = `<div class="contents">
      <div data-rel-pool ${canManage ? 'ondragover="App.relPoolOver(event)" ondragleave="App.relLeave(event)" ondrop="App.relPoolDrop(event)"' : ''} class="border-t-4 border-dashed border-slate-300 bg-slate-50 px-3 py-2">
        <span class="block font-extrabold">還沒關聯的</span><span class="block text-xs text-slate-600">${model.free.length} 筆${canManage ? '・拖到這裡＝拿出來' : ''}</span>
        ${kind === 'asset' ? `<div class="mt-1 flex flex-wrap gap-1">${model.free.map((e) => chip(e, kind, opt)).join('')}</div>` : ''}
      </div>
      ${model.cols.map((c) => `<div data-rel-pool ${canManage ? 'ondragover="App.relPoolOver(event)" ondragleave="App.relLeave(event)" ondrop="App.relPoolDrop(event)"' : ''} class="border-t-4 border-dashed border-slate-300 bg-slate-50 px-2 py-2 flex flex-col items-center gap-1">
        ${kind === 'item' ? model.free.filter((e) => e.col === c.id).map((e) => chip(e, kind, opt)).join('') : ''}</div>`).join('')}
    </div>`;
  return `
    <div class="hidden md:block overflow-x-auto rounded-2xl border-2 border-slate-200 bg-slate-200" data-keep-scroll="rel-graph" ${canManage ? 'data-pointer-drag' : ''}>
      <div class="grid gap-x-px min-w-max" style="${tpl}">${head}${model.groups.map(row).join('')}${freeRow}</div>
    </div>`;
}

/** 手機（和 📋 清單）：一組一張卡片 */
function groupCards(model, kind, st, canManage, mdHidden) {
  const opt = { sel: st.sel, canManage, model, showCol: true };
  return `
    <ul class="${mdHidden ? 'md:hidden' : ''} space-y-3" ${canManage ? 'data-pointer-drag' : ''}>
      ${model.groups.map((g) => `
        <li data-rel-row="${esc(g.id)}" ${canManage ? `ondragover="App.relRowOver(event)" ondragleave="App.relLeave(event)" ondrop="App.relRowDrop(event, ${esc(JSON.stringify(g.id))})"` : ''} class="rounded-2xl border-2 border-slate-200 bg-white p-3">
          ${groupHead(g, canManage, st)}
          <div class="mt-2 border-l-4 border-blue-400 pl-3 flex flex-wrap gap-2">${g.members.map((m) => chip(m, kind, { ...opt, inGroup: g.id })).join('')}</div>
          ${kind === 'item' ? `<p class="mt-2 text-sm text-slate-700">合計 ${t('stock.available')} <b class="tabular-nums">${sum(g.members, 'available')}</b>・${t('stock.onHand')} <span class="tabular-nums">${sum(g.members, 'stock')}</span></p>`
            : `<p class="mt-2 text-sm text-slate-700">合計 <b>${g.members.reduce((n, m) => n + m.assets.length, 0)}</b> 件，分在 ${new Set(g.members.flatMap((m) => m.assets.map((a) => a.unitId))).size} 個單位</p>`}
        </li>`).join('') || '<li class="rounded-2xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">還沒有關聯組</li>'}
      <li data-rel-pool ${canManage ? 'ondragover="App.relPoolOver(event)" ondragleave="App.relLeave(event)" ondrop="App.relPoolDrop(event)"' : ''} class="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-3">
        <span class="block font-extrabold">還沒關聯的（${model.free.length}）</span>
        <div class="mt-2 flex flex-wrap gap-2">${model.free.map((e) => chip(e, kind, opt)).join('')}</div>
      </li>
    </ul>`;
}

/** 📋 清單（電腦）：一組一列，各倉庫的主要數字並排 */
function listTable(model, kind, st, canManage) {
  const main = kind === 'item' ? { key: 'available', label: t('stock.available') } : { key: 'count', label: '件數' };
  const cell = (g, c) => {
    if (kind === 'item') {
      const here = g.members.filter((m) => m.col === c.id);
      return here.length ? `<span class="font-bold tabular-nums">${sum(here, 'available')}</span><span class="block text-xs text-slate-600 break-words">${esc(here.map((m) => m.name).join('、'))}</span>` : '<span class="text-slate-500">—</span>';
    }
    const n = g.members.flatMap((m) => m.assets).filter((a) => a.unitId === c.id).length;
    return n ? `<span class="font-bold tabular-nums">${n}</span>` : '<span class="text-slate-500">—</span>';
  };
  const total = (g) => (kind === 'item' ? sum(g.members, 'available') : g.members.reduce((n, m) => n + m.assets.length, 0));
  return `
    <div class="hidden md:block overflow-x-auto rounded-2xl border-2 border-slate-200 bg-white" data-keep-scroll="rel-list">
      <table class="min-w-full text-left">
        <thead class="bg-slate-100 text-slate-800"><tr>
          <th scope="col" class="p-3">關聯組</th>
          ${model.cols.map((c) => `<th scope="col" class="p-3 whitespace-nowrap">${esc(c.icon)} ${esc(c.name)}<span class="block text-xs font-normal text-slate-600">${esc(main.label)}</span></th>`).join('')}
          <th scope="col" class="p-3 whitespace-nowrap">合計</th>
        </tr></thead>
        <tbody class="divide-y divide-slate-200">
          ${model.groups.map((g) => `<tr data-rel-row="${esc(g.id)}" ${canManage ? `ondragover="App.relRowOver(event)" ondragleave="App.relLeave(event)" ondrop="App.relRowDrop(event, ${esc(JSON.stringify(g.id))})"` : ''} class="align-top hover:bg-blue-50">
            <td class="p-3 min-w-[220px]">${groupHead(g, canManage, st)}</td>
            ${model.cols.map((c) => `<td class="p-3">${cell(g, c)}</td>`).join('')}
            <td class="p-3 font-extrabold tabular-nums">${total(g)}</td>
          </tr>`).join('') || `<tr><td colspan="${model.cols.length + 2}" class="p-6 text-center text-slate-600">還沒有關聯組</td></tr>`}
        </tbody>
      </table>
    </div>
    ${model.free.length ? `
    <details class="hidden md:block mt-3 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-3">
      <summary class="cursor-pointer font-bold min-h-[40px] flex items-center">還沒關聯的（${model.free.length}）</summary>
      <div class="mt-2 flex flex-wrap gap-2" data-rel-pool ${canManage ? 'data-pointer-drag ondragover="App.relPoolOver(event)" ondragleave="App.relLeave(event)" ondrop="App.relPoolDrop(event)"' : ''}>${model.free.map((e) => chip(e, kind, { sel: st.sel, canManage, model, showCol: true })).join('')}</div>
    </details>` : ''}`;
}

/** @param {{ data, st: { tab, mode, q, sel }, model, sugs, links: { inventory, assets } }} p */
export function relationsView({ data, st, model, sugs, links = {} }) {
  const kind = st.tab;
  const canManage = data.canManage;
  const tabs = [['item', '📦 庫存品項', data.items.length], ['asset', '🏷️ 財產', data.assets.length]].filter(([, , n]) => n);
  const seg = (m, label) => `<button type="button" onclick="App.relMode('${m}')" aria-pressed="${st.mode === m}"
      class="min-h-[44px] px-3 font-bold ${st.mode === m ? 'bg-slate-800 text-white' : 'bg-white hover:bg-slate-100'}">${label}</button>`;
  const k = RELATION_KINDS[kind];
  return `
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="flex-1 min-w-[10rem] text-xl font-extrabold">🔗 資料關聯</h2>
        <div class="inline-flex rounded-xl border-2 border-slate-800 overflow-hidden" role="group" aria-label="顯示方式">${seg('graph', '🗺️ 關聯圖')}${seg('list', '📋 清單')}</div>
        <button type="button" onclick="App.relSheet()" class="min-h-[44px] px-3 rounded-xl bg-green-700 hover:bg-green-800 text-white font-bold">👀 總表（預覽→Excel）</button>
      </div>
      ${pageHelp('relations', `不同${k.col}裡其實是同一個東西的${kind === 'item' ? '品項（例如三個倉庫都有的紙尿褲）' : '財產（例如「輪椅」和「一般輪椅」）'}連成一組，就能一起看、匯出成一張總表。${canManage ? '' : '（要建立或修改關聯，需要「🔗 資料關聯」權限）'}`,
    canManage ? '<p><b>拖到某一組＝加進去</b>；<b>拖到另一個還沒關聯的上面＝連成新的一組</b>；拖回「還沒關聯的」＝拿出來。</p><p>也可以點一下選取，再按下面的按鈕。弄錯了按提示上的「↩ 復原」。</p>' : '')}
      <div class="flex flex-wrap items-center gap-2">
        <div class="inline-flex rounded-xl border-2 border-slate-300 overflow-hidden" role="tablist" aria-label="資料種類">
          ${tabs.map(([v, label, n]) => `<button type="button" role="tab" aria-selected="${kind === v}" onclick="App.relTab('${v}')" class="min-h-[44px] px-3 font-bold ${kind === v ? 'bg-blue-700 text-white' : 'bg-white hover:bg-slate-100'}">${label} <span class="text-sm font-normal">${n}</span></button>`).join('')}
        </div>
        <label for="rel-q" class="sr-only">搜尋</label>
        <input id="rel-q" type="search" value="${esc(st.q)}" oninput="App.relSearch(this.value)" placeholder="🔍 找名稱、${k.col}" class="flex-1 min-w-[12rem] min-h-[44px] rounded-xl border-2 border-slate-400 px-3 bg-white">
        ${kind === 'item' && links.inventory ? jumpLink('📦 庫存', "App.jumpTo('inventory')") : ''}
        ${kind === 'asset' && links.assets ? jumpLink('🏷️ 財產清冊', "App.jumpTo('assets')") : ''}
      </div>
      ${suggestionsHtml(sugs, model, kind, canManage)}
      ${st.mode === 'graph' ? graphGrid(model, kind, st, canManage) : listTable(model, kind, st, canManage)}
      ${groupCards(model, kind, st, canManage, true)}
      ${selectionBar(st, model, kind)}
    </div>`;
}

export { pairKey };
