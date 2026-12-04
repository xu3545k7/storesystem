/**
 * 📍 地點管理：倉庫依地點分類，把倉庫拖到別的地點就整個搬過去
 *   - 點一下倉庫＝選取／取消；滑鼠在空白處拖出框框＝框選好幾個；拖曳選好的會一起搬
 *   - 手機：按住倉庫再拖（ui/touch-drag.js）；或點選倉庫，再點地點的「移到這裡」
 *   - 每個地點：✎ 改名（裡面的倉庫一起改）、🗑 刪除（倉庫變成未指定地點）、＋ 新增倉庫（直接放在這個地點）
 */
import { esc, jsArg } from '../../shared/html.js';
import { groupByLocation, LOCATION_MAX } from '../../core/locations.js';

const INPUT = 'min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const SMALL = 'min-h-[40px] px-2.5 rounded-lg border-2 font-semibold whitespace-nowrap';

/**
 * @param {object} p
 * @param {string[]} p.locations
 * @param {{id, name, icon, location, active, itemCount}[]} p.warehouses 全部倉庫
 * @param {string[]} p.sel 選起來的倉庫
 * @param {string} p.editing 正在改名的地點
 * @param {boolean} p.canAddWarehouse
 */
export function locationsModal(p) {
  return `
    <div class="p-5 space-y-4" id="loc-root">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">📍 地點管理</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <div id="loc-body">${locationsBody(p)}</div>
    </div>`;
}

export function locationsBody({ locations, warehouses, sel = [], editing = '', canAddWarehouse = false }) {
  const byId = new Map(warehouses.map((w) => [w.id, w]));
  const chosen = sel.filter((id) => byId.has(id));
  const groups = groupByLocation(warehouses, locations);
  const chip = (w) => {
    const on = chosen.includes(w.id);
    return `
      <div draggable="true" data-drag-kind="wh" data-sel-wh="${esc(w.id)}" ${on && chosen.length > 1 ? `data-drag-count="${chosen.length}"` : ''}
        ondragstart="App.locDragStart(event, '${esc(w.id)}')" ondragend="App.locDragEnd()"
        onclick="App.locToggle('${esc(w.id)}')" onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); App.locToggle('${esc(w.id)}'); }"
        role="button" tabindex="0" aria-pressed="${on}" title="點一下選取；拖到別的地點就搬過去"
        class="min-h-[52px] rounded-xl border-2 px-3 py-1 flex items-center gap-2 cursor-grab select-none ${on ? 'border-purple-600 bg-purple-50 ring-2 ring-purple-300' : 'border-slate-300 bg-white hover:border-blue-500'} ${w.active ? '' : 'opacity-70'}">
        <span class="w-5 text-purple-700 font-bold" aria-hidden="true">${on ? '✓' : ''}</span>
        <span class="text-2xl" aria-hidden="true">${esc(w.icon || '📦')}</span>
        <span class="font-bold">${esc(w.name)}</span>
        <span class="text-sm text-slate-600">${w.itemCount} 項${w.active ? '' : '・已停用'}</span>
        <button type="button" onclick="event.stopPropagation(); App.locGo('${esc(w.id)}')" title="前往「${esc(w.name)}」" aria-label="前往「${esc(w.name)}」"
          class="ml-auto w-10 h-10 rounded-lg hover:bg-slate-100 text-blue-800 font-bold">↗</button>
      </div>`;
  };
  const card = (g) => {
    const named = !!g.name;
    const away = chosen.filter((id) => (byId.get(id).location || '') !== g.name);
    const head = editing && editing === g.name
      ? `<form class="flex flex-wrap items-center gap-2" onsubmit="event.preventDefault(); App.locRename(${jsArg(g.name)})">
          <label for="loc-rename" class="sr-only">新的地點名稱</label>
          <input id="loc-rename" maxlength="${LOCATION_MAX}" value="${esc(g.name)}" class="${INPUT} flex-1 min-w-[8rem]" autofocus>
          <button class="${SMALL} border-blue-700 bg-blue-700 text-white">✓ 儲存</button>
          <button type="button" onclick="App.locEdit('')" class="${SMALL} border-slate-400">取消</button>
        </form>`
      : `<div class="flex items-start gap-2">
          <h3 class="flex-1 min-w-0 break-words font-extrabold text-lg">${named ? `📍 ${esc(g.name)}` : '<span class="text-slate-600">未指定地點</span>'}
            <span class="block text-sm font-normal text-slate-600">${g.warehouses.length} 個倉庫</span></h3>
          ${named ? `
            <button type="button" onclick="App.locEdit(${jsArg(g.name)})" title="改名" aria-label="改名：${esc(g.name)}" class="w-10 h-10 shrink-0 rounded-lg border-2 border-slate-300 bg-white hover:bg-slate-100">✎</button>
            <button type="button" onclick="App.locRemove(${jsArg(g.name)})" title="刪除地點" aria-label="刪除地點：${esc(g.name)}" class="w-10 h-10 shrink-0 rounded-lg border-2 border-red-300 bg-white text-red-800 hover:bg-red-50">🗑</button>` : ''}
        </div>`;
    return `
      <section data-drop-zone="wh" data-loc-zone="${esc(g.name)}" aria-label="${named ? `地點：${esc(g.name)}` : '未指定地點'}"
        ondragover="App.locDragOver(event)" ondragleave="App.locDragLeave(event)" ondrop="App.locDrop(event, ${jsArg(g.name)})"
        class="rounded-2xl border-2 ${named ? 'border-slate-300 bg-slate-50' : 'border-dashed border-slate-300 bg-white'} p-3 space-y-2 transition-colors">
        ${head}
        <div class="space-y-2">
          ${g.warehouses.map(chip).join('')}
          <p data-drop-slot="wh" class="${g.warehouses.length ? 'hidden' : ''} rounded-xl border-2 border-dashed border-slate-300 p-3 text-center text-slate-500">${named ? '把倉庫拖到這裡' : '拖到這裡＝不指定地點'}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          ${away.length ? `<button type="button" onclick="App.locMoveHere(${jsArg(g.name)})" class="${SMALL} border-purple-600 bg-purple-700 text-white hover:bg-purple-800">⬇ ${named ? '移到這裡' : '移出地點'}（${away.length}）</button>` : ''}
          ${named && canAddWarehouse ? `<button type="button" onclick="App.locNewWarehouse(${jsArg(g.name)})" class="${SMALL} border-dashed border-blue-600 text-blue-800 hover:bg-blue-50">＋ 新增倉庫</button>` : ''}
        </div>
      </section>`;
  };
  const names = chosen.map((id) => byId.get(id).name);
  return `
    <p class="text-slate-700">倉庫依地點分類。<b>把倉庫拖到別的地點就整個搬過去</b>（品項、數量、申請業務都跟著，不用另外改）。
      點一下倉庫可以選好幾個、滑鼠在空白處拖出框框也可以框選；手機按住倉庫再拖，或選好之後點「移到這裡」。</p>
    <form class="flex flex-wrap gap-2" onsubmit="event.preventDefault(); App.locAdd()">
      <label for="loc-new" class="sr-only">新的地點名稱</label>
      <input id="loc-new" maxlength="${LOCATION_MAX}" placeholder="新的地點，例如：行政大樓5樓" class="${INPUT} flex-1 min-w-[12rem]">
      <button class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 新增地點${names.length ? `，把選的 ${names.length} 個搬進去` : ''}</button>
    </form>
    ${names.length ? `
      <div class="sticky top-0 z-10 rounded-xl border-2 border-purple-400 bg-purple-50 p-2 flex flex-wrap items-center gap-2" role="status">
        <span class="font-bold text-purple-900">已選 ${names.length} 個：${esc(names.join('、'))}</span>
        <span class="text-purple-900">→ 拖到地點，或點地點的「移到這裡」</span>
        <button type="button" onclick="App.locClearSel()" class="ml-auto ${SMALL} border-purple-400 bg-white">取消選取</button>
      </div>` : ''}
    <p id="loc-err" class="hidden text-red-700 font-semibold" role="alert"></p>
    <div data-marquee="wh" class="grid sm:grid-cols-2 gap-3 pb-2">${groups.filter((g) => g.name || warehouses.length).map(card).join('')}</div>
    ${!warehouses.length ? '<p class="text-slate-600">還沒有倉庫。</p>' : ''}`;
}
