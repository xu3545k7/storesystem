/**
 * 🗄️ 歸檔設定：每個申請業務辦完後歸到哪、要不要印紙本、紙本放哪
 *
 * 兩種看法（右上角切換，會記住）：
 *   📋 清單（預設）：一個業務一列 —— 辦完歸到（直接選）・紙本放哪・保存幾年・駁回的也歸
 *       東西再多也好找：搜尋、只看某個地點
 *   🧩 拖曳：每個地點一格（💾 只做電子／📍 各存放地點），格子裡是歸檔目標，目標裡是業務
 *       - 業務拖到另一個目標＝之後辦完的單歸到那裡
 *       - 目標拖到另一格＝改成不用紙本，或紙本放到那裡
 *       - 點一下＝選取（可以選好幾個）；滑鼠在空白處拖出框框＝框選；手機按住再拖，或選好之後點「移到這裡」
 * 搜尋、地點篩選兩種看法共用。
 */
import { esc, jsArg } from '../../shared/html.js';
import { retentionLabel, DEFAULT_ARCHIVE_TARGET_ID, placesOf } from '../../domain/archives.js';
import { ARCHIVE_LOCATION_MAX } from '../../core/locations.js';

const INPUT = 'min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';
const SMALL = 'min-h-[40px] px-2.5 rounded-lg border-2 font-semibold whitespace-nowrap';
const ICON_BTN = 'w-10 h-10 shrink-0 rounded-lg hover:bg-slate-200/70 text-slate-700';
const isPaper = (t) => t.kind !== 'electronic';
export const ELECTRONIC_PLACE = '__e';

/** 存放地點的順序：清單上的，再加上紙本目標寫了、清單沒有的 */
const placeNames = (board) => {
  const { targets = [], locations = [] } = board || {};
  return [...locations, ...targets.filter((t) => t.active).flatMap(placesOf)]
    .filter((n, i, a) => a.indexOf(n) === i);
};
/** 這個目標在不在這一格（ELECTRONIC_PLACE = 只做電子；紙本可以同時在好幾格） */
const inPlace = (t, place) => !!t && (place === ELECTRONIC_PLACE ? !isPaper(t) : placesOf(t).includes(place));
const paperText = (t) => (!t ? '—' : isPaper(t) ? `🗄️ 要印，放「${placesOf(t).join('」「') || '未填'}」` : '💾 不用印');
const sortWf = (a, b) => (a.category || '').localeCompare(b.category || '', 'zh-Hant') || a.name.localeCompare(b.name, 'zh-Hant');

/** 「只看某個地點」的選項（新增、改名地點後要跟著更新） */
export function archivePlaceOptions(board, place = '') {
  return `<option value="" ${place ? '' : 'selected'}>全部地點</option>
    <option value="${ELECTRONIC_PLACE}" ${place === ELECTRONIC_PLACE ? 'selected' : ''}>💾 只做電子（不用印）</option>
    ${placeNames(board).map((n) => `<option value="${esc(n)}" ${place === n ? 'selected' : ''}>📍 ${esc(n)}</option>`).join('')}`;
}

/**
 * @param {object} p
 * @param {{ targets: object[], locations: string[], workflows: object[], canTargets: boolean, canWorkflows: boolean }} p.board
 * @param {'list'|'board'} p.mode
 * @param {string} p.q 搜尋
 * @param {string} p.place 只看某個地點：'' 全部、'__e' 只做電子、其他＝存放地點名稱
 * @param {{ kind: ''|'wf'|'at', ids: string[] }} p.sel 拖曳畫面選起來的（一次只選一種：業務或歸檔目標）
 * @param {string} p.editing 正在改名的存放地點
 */
export function archiveSetupView(p) {
  const { board, mode = 'board', q = '', place = '' } = p;
  const seg = (m, label) => `<button type="button" onclick="App.asMode('${m}')" aria-pressed="${mode === m}"
      class="min-h-[44px] px-3 font-bold ${mode === m ? 'bg-slate-800 text-white' : 'bg-white hover:bg-slate-100'}">${label}</button>`;
  return `
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="flex-1 min-w-[10rem] text-xl font-extrabold">🗄️ 歸檔設定</h2>
        <div class="inline-flex rounded-xl border-2 border-slate-800 overflow-hidden" role="group" aria-label="顯示方式">${seg('board', '🧩 拖曳')}${seg('list', '📋 清單')}</div>
        <button type="button" onclick="App.navTo('archive')" class="min-h-[44px] px-3 rounded-xl border-2 border-blue-300 bg-white text-blue-800 font-semibold hover:bg-blue-50 whitespace-nowrap">🗂️ 歸檔查詢 <span aria-hidden="true">↗</span></button>
        ${p.canStorage ? `<button type="button" onclick="App.jumpTo('storage')" class="min-h-[44px] px-3 rounded-xl border-2 border-blue-300 bg-white text-blue-800 font-semibold hover:bg-blue-50 whitespace-nowrap">💽 電子檔存放位置 <span aria-hidden="true">↗</span></button>` : ''}
      </div>
      <p class="text-slate-700">${mode === 'list'
        ? '每個申請業務辦完後歸到哪裡、要不要印紙本。改「辦完歸到」馬上生效（之後辦完的單）。<button type="button" onclick="App.asMode(\'board\')" class="ml-1 font-bold text-blue-800 underline">要用拖的：切到「🧩 拖曳」</button>'
        : '<b>把業務拖到別的歸檔目標</b>（或直接拖到某一格）；<b>把歸檔目標拖到別的格子</b>＝改成只做電子，或紙本放到那裡（<b>每一格都有電子檔</b>，紙本是另外多印一份，拖來拖去都可以）。<b>紙本要同時放兩個地方</b>：拖到另一個存放地點時，那一格會分成兩半，放在下半「📄 複製一份」就兩邊都放。點一下可以選好幾個，手機按住再拖；拖錯了按提示上的「↩ 復原」。'}</p>
      <div class="flex flex-wrap gap-2">
        <label for="as-q" class="sr-only">搜尋</label>
        <input id="as-q" type="search" value="${esc(q)}" oninput="App.asSearch(this.value)" placeholder="🔍 找業務、歸檔目標、地點" class="${INPUT} flex-1 min-w-[12rem]">
        <label for="as-place" class="sr-only">只看某個地點</label>
        <select id="as-place" onchange="App.asPlace(this.value)" class="${INPUT} max-w-full">${archivePlaceOptions(board, place)}</select>
      </div>
      <div id="as-body">${archiveSetupBody(p)}</div>
    </div>`;
}

export function archiveSetupBody(p) {
  return p.mode === 'list' ? listBody(p) : boardBody(p);
}

/** 搜尋：業務名稱、目標名稱／代碼、地點都可以找 */
const matcher = (q) => {
  const s = String(q || '').trim().toLowerCase();
  if (!s) return null;
  return (...texts) => texts.some((t) => String(t || '').toLowerCase().includes(s));
};

/* ======================= 📋 清單 ======================= */
function listBody({ board, q = '', place = '' }) {
  const { targets = [], workflows = [], canTargets = false, canWorkflows = false } = board || {};
  const tById = new Map(targets.map((t) => [t.id, t]));
  const names = placeNames(board);
  const hit = matcher(q);
  const rows = [...workflows].sort(sortWf).filter((w) => {
    const t = tById.get(w.targetId);
    if (place && !inPlace(t, place)) return false;
    return !hit || hit(w.name, w.category, t?.name, t?.code, placesOf(t).join(' '));
  });
  const live = targets.filter((t) => t.active);
  // 下拉：依地點分組，看選項就知道要不要紙本、放哪
  const options = (w) => {
    const cur = tById.get(w.targetId);
    const opt = (t) => `<option value="${esc(t.id)}" ${t.id === w.targetId ? 'selected' : ''}>${esc(t.name)}（${esc(t.code)}）${t.active ? '' : '〔已停用〕'}</option>`;
    const groups = [
      { label: '💾 只做電子（不用印紙本）', list: live.filter((t) => !isPaper(t)) },
      ...names.map((n) => ({ label: `🗄️ 紙本放「${n}」`, list: live.filter((t) => placesOf(t)[0] === n) })), // 放好幾個地點的列在第一個
    ].filter((g) => g.list.length);
    return `${cur ? '' : '<option value="" selected>⚠ 還沒設定，請選擇…</option>'}
      ${cur && !cur.active ? opt(cur) : ''}
      ${groups.map((g) => `<optgroup label="${esc(g.label)}">${g.list.map(opt).join('')}</optgroup>`).join('')}`;
  };
  const pick = (w, extra = '') => (canWorkflows
    ? `<select aria-label="「${esc(w.name)}」辦完歸到" onchange="App.asAssignOne('${esc(w.id)}', this.value)" class="${INPUT} w-full ${extra}">${options(w)}</select>`
    : `<span class="font-semibold">${esc(tById.get(w.targetId)?.name || '未設定')}</span>`);
  const edit = (t) => (canTargets && t
    ? `<button type="button" onclick="App.asEditTarget('${esc(t.id)}')" title="修改歸檔目標「${esc(t.name)}」（紙本放哪、保存幾年）" aria-label="修改歸檔目標「${esc(t.name)}」" class="${ICON_BTN}">✎</button>` : '');
  const shared = (t) => { const n = t ? workflows.filter((w) => w.targetId === t.id).length : 0; return n > 1 ? `<span class="block text-xs text-slate-500">${n} 個業務共用</span>` : ''; };
  const rej = (w) => `<input type="checkbox" class="w-6 h-6 accent-blue-700" ${w.includeRejected ? 'checked' : ''} ${canWorkflows ? `onchange="App.asRejected('${esc(w.id)}', this.checked)"` : 'disabled'} aria-label="「${esc(w.name)}」被駁回的單也歸檔">`;
  const name = (w) => `<span aria-hidden="true">${esc(w.icon)}</span> <b>${esc(w.name)}</b>${w.active ? '' : ' <span class="rounded bg-slate-200 px-1 text-sm">停用中</span>'}`;
  const unused = live.filter((t) => !workflows.some((w) => w.targetId === t.id));
  return `
    ${rows.length ? `
      <div class="hidden md:block rounded-2xl border-2 border-slate-200 bg-white overflow-hidden">
        <table class="w-full">
          <thead class="bg-slate-50 text-left text-sm text-slate-600"><tr>
            <th class="px-3 py-2">申請業務</th><th class="px-3 py-2 w-[30%]">辦完歸到</th><th class="px-3 py-2">紙本</th><th class="px-3 py-2 whitespace-nowrap">保存</th><th class="px-2 py-2 w-12"></th>
            <th class="px-3 py-2 text-center whitespace-nowrap">駁回的<br>也歸檔</th>
          </tr></thead>
          <tbody>${rows.map((w) => { const t = tById.get(w.targetId); return `
            <tr class="border-t border-slate-200 ${t ? '' : 'bg-amber-50'}">
              <td class="px-3 py-2">${name(w)}</td>
              <td class="px-3 py-1.5">${pick(w)}</td>
              <td class="px-3 py-2 ${t && isPaper(t) ? 'text-amber-900 font-semibold' : 'text-green-900'}">${esc(paperText(t))}${shared(t)}</td>
              <td class="px-3 py-2 whitespace-nowrap">${t ? esc(retentionLabel(t.retention_years).replace('保存 ', '')) : '—'}</td>
              <td class="px-2 py-1">${edit(t)}</td>
              <td class="px-3 py-2 text-center">${rej(w)}</td>
            </tr>`; }).join('')}</tbody>
        </table>
      </div>
      <div class="md:hidden space-y-2">${rows.map((w) => { const t = tById.get(w.targetId); return `
        <section class="rounded-2xl border-2 ${t ? 'border-slate-200 bg-white' : 'border-amber-400 bg-amber-50'} p-3 space-y-2">
          <p class="text-lg">${name(w)}</p>
          <div><span class="block text-sm font-semibold text-slate-600">辦完歸到</span>${pick(w)}</div>
          <div class="flex items-center gap-2">
            <p class="flex-1 ${t && isPaper(t) ? 'text-amber-900 font-semibold' : 'text-green-900'}">${esc(paperText(t))}${t ? `・${esc(retentionLabel(t.retention_years))}` : ''}${shared(t)}</p>
            ${edit(t)}
          </div>
          <label class="flex items-center gap-2 min-h-[44px]">${rej(w)} 被駁回的單也歸檔</label>
        </section>`; }).join('')}</div>`
    : `<p class="rounded-xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">${q || place ? '沒有符合的業務。' : '還沒有申請業務。'}</p>`}
    ${canTargets ? `
      <div class="flex flex-wrap items-center gap-2 text-sm">
        ${unused.length && !q && !place ? `<span class="text-slate-600">沒有業務在用的歸檔目標：</span>${unused.map((t) => `<button type="button" onclick="App.asEditTarget('${esc(t.id)}')" class="min-h-[40px] px-2 rounded-lg border-2 border-slate-300 bg-white hover:bg-slate-50">${isPaper(t) ? '🗄️' : '💾'} ${esc(t.name)} ✎</button>`).join('')}` : ''}
        <button type="button" onclick="App.asNewTarget('${place && place !== ELECTRONIC_PLACE ? 'paper' : place ? 'electronic' : 'paper'}', ${jsArg(place === ELECTRONIC_PLACE ? '' : place)})" class="${SMALL} ml-auto border-dashed border-blue-600 bg-white text-blue-800 hover:bg-blue-50">＋ 新增歸檔目標</button>
      </div>` : ''}
    <p class="text-sm text-slate-600">「紙本」「保存」是歸檔目標的設定，按 ✎ 修改（共用的業務一起變）。存放地點要整批搬、改名，用右上角「🧩 拖曳」比較快。已經送出的單照送出時的設定，已經歸檔的單不會變。</p>`;
}

/* ======================= 🧩 拖曳 ======================= */
function boardBody({ board, sel = { kind: '', ids: [] }, editing = '', q = '', place = '' }) {
  const { targets = [], workflows = [], canTargets = false, canWorkflows = false } = board || {};
  const live = targets.filter((t) => t.active);
  const off = targets.filter((t) => !t.active);
  const wfById = new Map(workflows.map((w) => [w.id, w]));
  const tById = new Map(targets.map((t) => [t.id, t]));
  const picked = sel.ids.filter((id) => (sel.kind === 'wf' ? wfById.has(id) : tById.has(id)));
  const wfSel = sel.kind === 'wf' ? picked : [];
  const atSel = sel.kind === 'at' ? picked : [];
  const hit = matcher(q);
  const usersOf = (t) => workflows.filter((w) => w.targetId === t.id).sort(sortWf);
  // 搜尋：目標本身符合 → 整張卡片；不然只留符合的業務（一個都沒有就不顯示這張卡片）
  const shownUsers = (t) => (!hit || hit(t.name, t.code, placesOf(t).join(' ')) ? usersOf(t) : usersOf(t).filter((w) => hit(w.name, w.category)));
  const shownTarget = (t) => !hit || hit(t.name, t.code, placesOf(t).join(' ')) || shownUsers(t).length > 0;

  const chip = (w) => {
    const on = wfSel.includes(w.id);
    return `
      <span ${canWorkflows ? 'draggable="true"' : ''} data-drag-kind="wf" data-sel-wf="${esc(w.id)}" ${on && wfSel.length > 1 ? `data-drag-count="${wfSel.length}"` : ''}
        ondragstart="event.stopPropagation(); App.asDragStart(event, 'wf', '${esc(w.id)}')" ondragend="App.asDragEnd()"
        onclick="App.asToggle('wf', '${esc(w.id)}')" onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); App.asToggle('wf', '${esc(w.id)}'); }"
        role="button" tabindex="0" aria-pressed="${on}" title="${esc(w.name)}${w.includeRejected ? '（被駁回的也歸檔）' : ''}：點一下選取${canWorkflows ? '；拖到別的歸檔目標就改歸到那裡' : ''}"
        class="inline-flex items-center gap-1 min-h-[40px] max-w-full rounded-full border-2 pl-2 pr-1 text-[15px] select-none ${canWorkflows ? 'cursor-grab' : ''} ${on ? 'border-purple-600 bg-purple-100 ring-2 ring-purple-300' : 'border-slate-300 bg-slate-50 hover:border-blue-500'} ${w.active ? '' : 'opacity-60'}">
        ${on ? '<span class="text-purple-700 font-bold" aria-hidden="true">✓</span>' : ''}
        <span aria-hidden="true">${esc(w.icon)}</span><span class="font-semibold truncate">${esc(w.name)}</span>${w.active ? '' : '<span class="text-xs text-slate-600">停用</span>'}
        ${canWorkflows ? `<button type="button" onclick="event.stopPropagation(); App.asWfSettings('${esc(w.id)}')" title="「${esc(w.name)}」的歸檔設定" aria-label="「${esc(w.name)}」的歸檔設定" class="w-8 h-8 shrink-0 rounded-full text-slate-500 hover:bg-slate-200">⚙</button>` : '<span class="w-1"></span>'}
      </span>`;
  };

  /** here：畫在哪一格（'' = 只做電子；null = 停用區）：紙本放好幾個地點的，每一格都有一張，拖的是那一份 */
  const card = (t, here = null) => {
    const on = atSel.includes(t.id);
    const mine = shownUsers(t);
    const away = wfSel.filter((id) => wfById.get(id)?.targetId !== t.id);
    // 預設的電子歸檔也可以拖：拖到紙本格子會先問（確認了就解開）
    const canDrag = canTargets && t.active;
    const others = here ? placesOf(t).filter((x) => x !== here) : [];
    const dropWf = canWorkflows && t.active;
    return `
      <article ${canDrag ? 'draggable="true"' : ''} data-drag-kind="at" data-at-card="${esc(t.id)}" ${on && atSel.length > 1 ? `data-drag-count="${atSel.length}"` : ''}
        ${dropWf ? `data-drop-zone="wf" ondragenter="App.asWfOver(event)" ondragover="App.asWfOver(event)" ondragleave="App.asLeave(event)" ondrop="App.asWfDrop(event, '${esc(t.id)}')"` : ''}
        ondragstart="App.asDragStart(event, 'at', '${esc(t.id)}', ${jsArg(here || '')})" ondragend="App.asDragEnd()" aria-label="歸檔目標：${esc(t.name)}"
        class="rounded-xl border-2 bg-white p-2 transition-colors ${on ? 'border-purple-600 bg-purple-50 ring-2 ring-purple-300' : 'border-slate-300'} ${t.active ? '' : 'opacity-70'}">
        <div class="flex items-center gap-1">
          <div data-sel-at="${esc(t.id)}" onclick="App.asToggle('at', '${esc(t.id)}')"
            onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); App.asToggle('at', '${esc(t.id)}'); }"
            role="button" tabindex="0" aria-pressed="${on}" title="${canDrag ? `點一下選取；拖到別的格子就搬過去${t.builtin ? '（預設的電子歸檔，改成紙本會先問你）' : ''}` : '點一下選取'}"
            class="flex-1 min-w-0 min-h-[40px] flex flex-wrap items-baseline gap-x-2 select-none ${canDrag ? 'cursor-grab' : 'cursor-pointer'}">
            ${on ? '<span class="text-purple-700 font-bold" aria-hidden="true">✓</span>' : canDrag ? '<span class="text-slate-400 font-bold" aria-hidden="true">⠿</span>' : ''}
            <span class="font-extrabold">${esc(t.name)}</span>
            <span class="font-mono text-sm text-slate-500">${esc(t.code)}</span>
            ${t.id === DEFAULT_ARCHIVE_TARGET_ID ? `<span class="rounded bg-green-100 px-1 text-xs font-semibold text-green-900">預設</span>` : ''}
            <span class="text-sm text-slate-600">${esc(retentionLabel(t.retention_years))}・已歸 ${t.filed} 張${t.expired ? `・<span class="text-red-800 font-semibold">逾期 ${t.expired}</span>` : ''}</span>
            ${others.length ? `<span class="basis-full text-sm font-semibold text-amber-900">📄 也放在：${esc(others.join('、'))}</span>` : ''}
          </div>
          ${canTargets ? `<button type="button" onclick="event.stopPropagation(); App.asEditTarget('${esc(t.id)}')" title="修改「${esc(t.name)}」" aria-label="修改「${esc(t.name)}」" class="${ICON_BTN}">✎</button>` : ''}
        </div>
        ${t.active ? `
          <div data-drop-slot="wf" class="flex flex-wrap gap-1.5 ${mine.length ? 'mt-1.5' : ''}">${mine.map(chip).join('')}</div>
          ${dropWf && away.length ? `<button type="button" onclick="App.asAssignHere('${esc(t.id)}')" class="mt-1.5 ${SMALL} border-purple-600 bg-purple-700 text-white hover:bg-purple-800">⬇ 歸到這裡（${away.length}）</button>` : ''}`
        : `<div class="mt-1 flex flex-wrap items-center gap-2">
            ${mine.length ? `<span class="text-sm text-amber-900">還有 ${mine.length} 個停用中的業務設在這裡</span>` : ''}
            ${canTargets ? `<button type="button" onclick="App.toggleArchiveTarget('${esc(t.id)}')" class="${SMALL} border-green-700 text-green-800 bg-white hover:bg-green-50">恢復啟用</button>` : ''}
          </div>`}
      </article>`;
  };

  /** 一格：「💾 只做電子」或某個存放地點；整格都可以放歸檔目標 */
  const box = (kind, name = '') => {
    const all = live.filter((t) => inPlace(t, kind === 'electronic' ? ELECTRONIC_PLACE : name));
    const list = all.filter(shownTarget);
    const away = atSel.filter((id) => { const t = tById.get(id); return t && (kind === 'electronic' ? isPaper(t) : !inPlace(t, name)); });
    const paper = kind === 'paper';
    const head = paper && editing === name
      ? `<form class="flex flex-wrap items-center gap-2" onsubmit="event.preventDefault(); App.asRenameLocation(${jsArg(name)})">
          <label for="as-rename" class="sr-only">新的存放地點名稱</label>
          <input id="as-rename" maxlength="${ARCHIVE_LOCATION_MAX}" value="${esc(name)}" class="${INPUT} flex-1 min-w-[8rem]">
          <button class="${SMALL} border-blue-700 bg-blue-700 text-white">✓ 儲存</button>
          <button type="button" onclick="App.asEditLocation('')" class="${SMALL} border-slate-400 bg-white">取消</button>
        </form>`
      : `<div class="flex items-center gap-1">
          <h3 class="flex-1 min-w-0 break-words font-extrabold">${paper ? `📍 ${esc(name)} <span class="text-sm font-semibold text-amber-800 whitespace-nowrap">電子＋紙本</span>` : '💾 只做電子 <span class="text-sm font-semibold text-green-800">不用印紙本</span>'}</h3>
          ${canTargets ? `
            ${paper ? `<button type="button" onclick="App.asEditLocation(${jsArg(name)})" title="改名" aria-label="改名：${esc(name)}" class="${ICON_BTN}">✎</button>` : ''}
            ${paper && !all.length ? `<button type="button" onclick="App.asRemoveLocation(${jsArg(name)})" title="刪除這個存放地點" aria-label="刪除存放地點：${esc(name)}" class="${ICON_BTN} text-red-800">🗑</button>` : ''}
            <button type="button" onclick="App.asNewTarget('${kind}', ${jsArg(name)})" title="在這裡新增歸檔目標" aria-label="在${paper ? `「${esc(name)}」` : '只做電子'}新增歸檔目標" class="${ICON_BTN} text-blue-800 font-bold text-xl">＋</button>` : ''}
        </div>`;
    // 整格收：歸檔目標（搬到這裡）、業務（歸到這一格的目標；放在卡片上就歸到那張卡片）
    const zones = [canTargets && 'at', canWorkflows && 'wf'].filter(Boolean).join(' ');
    return `
      <section ${zones ? `data-drop-zone="${zones}" ondragenter="App.asBoxOver(event)" ondragover="App.asBoxOver(event)" ondragleave="App.asLeave(event)" ondrop="App.asBoxDrop(event, '${kind}', ${jsArg(name)})"` : ''} data-as-zone="${kind}"
        aria-label="${paper ? `存放地點：${esc(name)}` : '只做電子歸檔'}"
        class="relative rounded-2xl border-2 p-2.5 space-y-2 transition-colors ${paper ? 'min-h-[160px] border-amber-300 bg-amber-50' : 'border-green-300 bg-green-50'}">
        ${head}
        ${paper && canTargets ? `
          <div class="as-split">
            <div data-as-half="move" ondragenter="App.asSplitOver(event)" ondragover="App.asSplitOver(event)" ondragleave="App.asSplitLeave(event)" ondrop="App.asSplitDrop(event, ${jsArg(name)}, false)">
              <span class="text-lg">📍 放這裡＝搬過來</span><span class="text-sm font-semibold">原本的地方就不放了</span></div>
            <div data-as-half="copy" ondragenter="App.asSplitOver(event)" ondragover="App.asSplitOver(event)" ondragleave="App.asSplitLeave(event)" ondrop="App.asSplitDrop(event, ${jsArg(name)}, true)">
              <span class="text-lg">📄 放這裡＝複製一份</span><span class="text-sm font-semibold">原本的地方也留著（兩邊都放）</span></div>
          </div>` : ''}
        <div data-drop-slot="at wf" class="space-y-2">${list.map((t) => card(t, kind === 'electronic' ? '' : name)).join('')}</div>
        ${!all.length ? `<p class="text-sm text-slate-500">${canTargets || canWorkflows ? `空的：把${[canTargets && '歸檔目標', canWorkflows && '業務'].filter(Boolean).join('或')}拖進來` : '空的'}</p>` : ''}
        ${canTargets && away.length ? `<button type="button" onclick="App.asPlaceHere('${kind}', ${jsArg(name)})" class="${SMALL} border-purple-600 bg-purple-700 text-white hover:bg-purple-800">⬇ 移到這裡（${away.length}）</button>` : ''}
      </section>`;
  };

  const names = placeNames(board);
  // 篩選：只看某個地點；搜尋時只留有符合的格子
  const boxes = [
    { kind: 'electronic', name: '' },
    ...names.map((n) => ({ kind: 'paper', name: n })),
  ].filter((b) => (!place || (place === ELECTRONIC_PLACE ? b.kind === 'electronic' : b.name === place))
    && (!hit || hit(b.name) || live.some((t) => inPlace(t, b.kind === 'electronic' ? ELECTRONIC_PLACE : b.name) && shownTarget(t))));
  const selNames = picked.map((id) => (sel.kind === 'wf' ? wfById.get(id)?.name : tById.get(id)?.name)).filter(Boolean);
  const unassigned = workflows.filter((w) => !targets.some((t) => t.id === w.targetId));
  return `
    ${selNames.length ? `
      <div class="sticky top-0 z-10 rounded-xl border-2 border-purple-400 bg-purple-50 p-2 flex flex-wrap items-center gap-2" role="status">
        <span class="font-bold text-purple-900">已選 ${selNames.length} 個${sel.kind === 'wf' ? '業務' : '歸檔目標'}：${esc(selNames.join('、'))}</span>
        <span class="text-purple-900">→ ${sel.kind === 'wf' ? '拖到歸檔目標，或點「歸到這裡」' : '拖到別的格子，或點「移到這裡」'}</span>
        <button type="button" onclick="App.asClearSel()" class="ml-auto ${SMALL} border-purple-400 bg-white">取消選取</button>
      </div>` : ''}
    <p id="as-err" class="hidden rounded-xl border-2 border-red-300 bg-red-50 p-2 text-red-800 font-semibold" role="alert"></p>
    ${unassigned.length ? `<p class="rounded-xl border-2 border-amber-400 bg-amber-50 p-2 text-amber-900">⚠ 還沒設定歸到哪裡：${unassigned.map((w) => `<button type="button" onclick="App.asWfSettings('${esc(w.id)}')" class="font-semibold underline">${esc(w.icon)} ${esc(w.name)}</button>`).join('、')}</p>` : ''}
    <div data-marquee="arc" data-pointer-drag class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 items-start pb-2">
      ${boxes.map((b) => box(b.kind, b.name)).join('')}
      ${canTargets && !q && !place ? `
        <form class="rounded-2xl border-2 border-dashed border-slate-300 p-2.5 space-y-2" onsubmit="event.preventDefault(); App.asAddLocation()">
          <label for="as-new-loc" class="block font-bold">＋ 新的存放地點${atSel.length ? `（把選的 ${atSel.length} 個搬進去）` : ''}</label>
          <div class="flex gap-2">
            <input id="as-new-loc" maxlength="${ARCHIVE_LOCATION_MAX}" placeholder="例如：B1 檔案室 C 櫃" class="${INPUT} flex-1 min-w-0">
            <button class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">新增</button>
          </div>
        </form>` : ''}
    </div>
    ${!boxes.length ? '<p class="rounded-xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">沒有符合的。</p>' : ''}
    ${off.length && !q && !place ? `
      <details class="rounded-2xl border-2 border-slate-200 bg-slate-50 p-3" ${off.some((t) => atSel.includes(t.id)) ? 'open' : ''}>
        <summary class="min-h-[44px] flex items-center cursor-pointer font-bold">已停用的歸檔目標（${off.length}）</summary>
        <p class="text-sm text-slate-600 mb-2">停用＝不能再把業務歸到這裡；已經歸檔的單照樣查得到。</p>
        <div data-pointer-drag class="grid gap-2 sm:grid-cols-2">${off.map((t) => card(t)).join('')}</div>
      </details>` : ''}
    <p class="text-sm text-slate-600">之後辦完的單照新的設定；已經送出的單照送出時的設定，已經歸檔的單不會變。${canTargets ? '' : '（歸檔目標、存放地點要有「歸檔設定」權限才能改）'}</p>`;
}

/**
 * ⚙ 單一業務的歸檔設定：歸到哪個目標、被駁回的也歸檔
 * @param {{ wf: object, targets: object[], locations: string[], canFlow?: boolean }} p canFlow：能不能前往流程設定
 */
export function archiveWfModal({ wf, targets, locations, canFlow = false }) {
  const live = targets.filter((t) => t.active);
  const opt = (t) => `
    <label class="flex items-start gap-3 min-h-[48px] py-1 cursor-pointer">
      <input type="radio" name="as-wf-target" value="${esc(t.id)}" class="w-6 h-6 mt-0.5 accent-blue-700" ${wf.targetId === t.id ? 'checked' : ''}>
      <span><b>${esc(t.name)}</b> <span class="font-mono text-sm text-slate-600">${esc(t.code)}</span>
        <span class="block text-sm text-slate-600">${esc(retentionLabel(t.retention_years))}${t.note ? `・${esc(t.note)}` : ''}</span></span>
    </label>`;
  const electronic = live.filter((t) => !isPaper(t));
  const groups = [...new Set([...locations, ...live.flatMap(placesOf)])]
    .map((name) => ({ name, list: live.filter((t) => placesOf(t)[0] === name) })).filter((g) => g.list.length);
  return `
    <form id="as-wf-form" class="p-5 space-y-4" novalidate>
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">${esc(wf.icon)} ${esc(wf.name)}：歸檔設定</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <fieldset class="space-y-2">
        <legend class="font-bold mb-1">辦完之後歸到哪裡？</legend>
        <div class="rounded-xl border-2 border-green-300 bg-green-50/60 p-2">
          <p class="font-bold">💾 只做電子歸檔（不用印紙本）</p>
          ${electronic.map(opt).join('') || '<p class="text-sm text-slate-500">（沒有）</p>'}
        </div>
        <div class="rounded-xl border-2 border-amber-300 bg-amber-50/60 p-2">
          <p class="font-bold">🗄️ 要實體歸檔（紙本＋電子）</p>
          ${groups.map((g) => `<p class="mt-1 text-sm font-semibold text-amber-900">📍 紙本放：${esc(g.name)}</p>${g.list.map(opt).join('')}`).join('') || '<p class="text-sm text-slate-500">（還沒有紙本的歸檔目標）</p>'}
        </div>
      </fieldset>
      <label class="flex items-center gap-3 min-h-[48px] cursor-pointer">
        <input id="as-wf-rej" type="checkbox" class="w-6 h-6 accent-blue-700" ${wf.includeRejected ? 'checked' : ''}>
        <span class="font-semibold">被駁回的單據也要歸檔</span>
      </label>
      <p class="text-sm text-slate-600">歸檔時通知誰：${wf.notify ? `${wf.notify} 個對象` : '沒有'}（在流程設定修改）。改了之後，之後辦完的單照新的設定；已經送出的單照原本的。</p>
      <p id="as-wf-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      <div class="flex flex-wrap gap-3">
        ${canFlow ? `<button type="button" onclick="App.asEditWorkflow('${esc(wf.id)}')" class="min-h-[48px] px-3 rounded-xl border-2 border-blue-300 bg-white text-blue-800 font-semibold hover:bg-blue-50">⚙️ 流程設定 <span aria-hidden="true">↗</span></button>` : ''}
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[48px] px-4 rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-1 min-h-[48px] px-4 rounded-xl border-2 border-blue-700 bg-blue-700 text-white font-bold hover:bg-blue-800">儲存</button>
      </div>
    </form>`;
}

/**
 * 業務拖到有好幾個歸檔目標的格子：選要歸到哪一個（也可以在這裡新增一個）
 * @param {{ names: string[], place: string, targets: object[] }} p place：'' ＝只做電子
 */
export function archivePickTargetModal({ names, place, targets }) {
  return `
    <div class="p-5 space-y-3">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">${place ? `📍 ${esc(place)}` : '💾 只做電子'}：歸到哪一個？</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <p class="text-slate-700">${esc(names.join('、'))} 之後辦完的單要歸到：</p>
      <div class="space-y-2">
        ${targets.map((t) => `<button type="button" onclick="App.asPickTarget('${esc(t.id)}')"
          class="w-full min-h-[56px] rounded-xl border-2 border-slate-300 bg-white px-3 text-left hover:border-blue-600 hover:bg-blue-50">
          <b>${esc(t.name)}</b> <span class="font-mono text-sm text-slate-500">${esc(t.code)}</span>
          <span class="block text-sm text-slate-600">${esc(retentionLabel(t.retention_years))}</span></button>`).join('')}
        <button type="button" onclick="App.asPickTarget('')" class="w-full min-h-[52px] rounded-xl border-2 border-dashed border-blue-600 bg-white px-3 text-left font-bold text-blue-800 hover:bg-blue-50">＋ 新增一個歸檔目標放這裡</button>
      </div>
    </div>`;
}
