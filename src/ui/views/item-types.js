/**
 * 🗂️ 類型設定（📦 庫存 → 某個倉庫）：品項分哪些類型、每類的「自動歸類關鍵字」、哪個品項放哪一類
 *
 * Top-down：先看到一個個類型方塊（裡面是品項），直接在方塊上改名、改關鍵字；
 *   品項拖到別的方塊＝指定到那一類（手機按住拖），或點品項選「移到…」
 *   指定過的品項實線框；依關鍵字自動歸類的虛線框、標「自動」
 * 改的東西先留在視窗裡（↩ 復原 可以一步步退回），按「儲存」才一次送出。
 */
import { esc, jsArg } from '../../shared/html.js';
import { OTHER_GROUP, TYPE_NAME_MAX, guessCategory } from '../../domain/item-groups.js';

/**
 * 每個品項現在會在哪一類
 * @param {{ items: {id, name, category}[], types: {name, words}[], cats: Record<string, string> }} st cats：視窗裡改過的指定（'' ＝自動）
 */
export function typeOfItem(st, item) {
  const cat = item.id in st.cats ? st.cats[item.id] : String(item.category || '').trim();
  const known = cat === OTHER_GROUP || st.types.some((t) => t.name === cat);
  return cat && known ? { name: cat, auto: false } : { name: guessCategory(item.name, st.types), auto: true };
}

/**
 * 類型的 📂 圖示：可以管理這個倉庫的人點了直接打開 🗂️ 類型設定（捲到這一類）；其他人只是圖示
 * @param {string} name 類型名稱（'' ＝打開就好）
 * @param {string} whId 哪個倉庫的類型
 * @param {boolean} can 可以設定
 */
export function typeIcon(name, whId, can, { label = '' } = {}) {
  if (!can) return `<span aria-hidden="true">📂</span>${label}`;
  return `<button type="button" data-type-icon onclick="event.preventDefault(); event.stopPropagation(); App.openItemTypes(${jsArg(name)}, ${jsArg(whId)})"
    title="設定類型${name ? `「${esc(name)}」` : ''}（名稱、關鍵字、哪些品項）" aria-label="設定類型${name ? ` ${esc(name)}` : ''}"
    class="inline-flex items-center gap-1 shrink-0 -my-1 min-h-[40px] min-w-[40px] justify-center rounded-lg px-1 hover:bg-blue-100 focus-visible:ring-4 focus-visible:ring-amber-400">📂${label}<span class="text-xs text-blue-800" aria-hidden="true">⚙</span></button>`;
}

const BTN = 'min-h-[40px] min-w-[40px] px-2 rounded-lg border-2 border-slate-300 bg-white font-bold hover:bg-slate-100 disabled:opacity-40';

/**
 * @param {{ wh: {name, icon}, items: object[], types: {name, words, from?}[], cats: Record<string, string>, undo: any[], dirty: boolean }} st
 */
export function itemTypesModal(st) {
  const by = new Map([...st.types.map((t) => [t.name, []]), [OTHER_GROUP, []]]);
  for (const it of st.items) {
    const t = typeOfItem(st, it);
    (by.get(t.name) || by.get(OTHER_GROUP)).push({ ...it, auto: t.auto });
  }
  const chip = (it) => `<button type="button" draggable="true" data-type-item="${esc(it.id)}" ondragstart="App.typesDrag(event, '${esc(it.id)}')" onclick="App.typesPick('${esc(it.id)}', this)"
      title="${it.auto ? '依關鍵字自動歸類；拖到別類或點一下可以指定' : '已指定這一類；點一下可以改或改回自動'}"
      class="inline-flex items-center gap-1 min-h-[40px] rounded-xl border-2 ${it.auto ? 'border-dashed border-slate-300' : 'border-blue-400'} bg-white px-2 text-left hover:bg-blue-50 cursor-grab">
      <span class="break-all">${esc(it.name)}</span>${it.auto ? '<span class="shrink-0 rounded bg-slate-100 px-1 text-xs text-slate-600">自動</span>' : ''}</button>`;
  const chips = (list) => (list.length
    ? `<div class="flex flex-wrap gap-1.5">${list.map(chip).join('')}</div>`
    : '<p class="rounded-xl border-2 border-dashed border-slate-300 p-3 text-center text-sm text-slate-500">還沒有品項；把品項拖到這裡</p>');
  const drop = (key) => `data-type-drop="${esc(key)}" ondragover="App.typesOver(event, this)" ondragleave="this.classList.remove('ring-4')" ondrop="App.typesDrop(event, this)"`;
  const card = (t, i) => {
    const list = by.get(t.name) || [];
    return `<section ${drop(t.name)} class="rounded-2xl border-2 border-slate-300 bg-white p-3 space-y-2 ring-blue-300" aria-label="類型：${esc(t.name)}">
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="text-xl" aria-hidden="true">📂</span>
        <input value="${esc(t.name)}" maxlength="${TYPE_NAME_MAX}" aria-label="類型名稱" onchange="App.typesRename(${i}, this.value)"
          class="flex-1 min-w-[10rem] min-h-[44px] rounded-xl border-2 border-slate-300 px-2 text-lg font-extrabold bg-white">
        <span class="ml-auto flex items-center gap-1.5">
        <span class="shrink-0 text-sm text-slate-600">${list.length} 項</span>
        <button type="button" onclick="App.typesMove(${i}, -1)" ${i === 0 ? 'disabled' : ''} aria-label="往前" title="往前（比對關鍵字也先比這類）" class="${BTN}">↑</button>
        <button type="button" onclick="App.typesMove(${i}, 1)" ${i === st.types.length - 1 ? 'disabled' : ''} aria-label="往後" class="${BTN}">↓</button>
        <button type="button" onclick="App.typesRemove(${i})" aria-label="刪除類型 ${esc(t.name)}" class="${BTN} border-red-400 text-red-700 hover:bg-red-50">✕</button></span>
      </div>
      <label class="block text-sm"><span class="font-semibold text-slate-700">自動歸類關鍵字</span>（品名有這些字就放這類，用空白或頓號分開）
        <input value="${esc((t.words || []).join('、'))}" placeholder="例：筆、橡皮擦" onchange="App.typesWords(${i}, this.value)"
          class="mt-0.5 w-full min-h-[44px] rounded-xl border-2 border-slate-300 px-2 bg-white text-base"></label>
      ${chips(list)}
    </section>`;
  };
  const other = by.get(OTHER_GROUP);
  return `
    <div class="flex flex-col max-h-[90vh]" data-types-modal>
      <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3 z-10">
        <h2 class="flex-1 text-xl font-extrabold">🗂️ 類型設定・${esc(st.wh.icon || '📦')} ${esc(st.wh.name)}</h2>
        <button type="button" onclick="App.typesClose()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <div class="px-5 py-3 overflow-y-auto space-y-3">
        <p class="text-slate-700">品項多時，清單、補貨清單、申請時選品項都會<b>依類型分組</b>。品名有某類的<b>關鍵字</b>就自動放那類（照順序，先符合的先算）；
          要特別指定的，把品項<b>拖到</b>別的類型（手機按住拖），或<b>點一下</b>選「移到…」。</p>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="App.typesAdd()" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 新增類型</button>
          <button type="button" onclick="App.typesUndo()" ${st.undo.length ? '' : 'disabled'} class="min-h-[48px] px-4 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100 disabled:opacity-40">↩ 復原</button>
          <span class="text-sm text-slate-600">共 ${st.items.length} 項・${st.types.length} 個類型${st.dirty ? '・<b class="text-amber-800">還沒儲存</b>' : ''}</span>
        </div>
        <div class="grid gap-3 md:grid-cols-2">
          ${st.types.map(card).join('')}
          <section ${drop(OTHER_GROUP)} class="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-3 space-y-2 ring-blue-300" aria-label="其他（沒有類型）">
            <p class="flex items-center gap-2 font-extrabold text-lg"><span aria-hidden="true">📦</span>${OTHER_GROUP}<span class="text-sm font-normal text-slate-600">${other.length} 項・沒有符合任何類型的放這裡</span></p>
            ${chips(other)}
          </section>
        </div>
      </div>
      <div class="sticky bottom-0 bg-white border-t-2 border-slate-200 px-5 py-3 flex gap-3">
        <button type="button" onclick="App.typesClose()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="button" onclick="App.typesSave()" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">儲存</button>
      </div>
    </div>`;
}
