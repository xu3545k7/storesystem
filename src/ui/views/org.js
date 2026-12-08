/**
 * 🗺️ 組織圖（需 unit.manage）：單位、位階、職稱、人員都在同一張圖上，先拉大概、再點進去設定
 *
 *   列 = 階層（上面最高）；欄 = 單位；方塊 = 職稱；方塊裡 = 人員
 *   同一個高度的職稱就是同一個位階（權限、「組長以上」這類設定都依此判斷）
 *
 * 方塊顯示：1 個人 →「張淑芬 主任」；2 個人以上 →「照服員（2位）」點開列出每個人；每個人都可以點進去設定
 * 操作：
 *   拖曳職稱方塊（⠿）上下移動 → 改位階（同一個單位內）；放在別的方塊上面／下面 → 排在它前面／後面
 *   拖曳人員到別的職稱方塊 → 換單位／職稱；放在別人上面／下面 → 改順序（需要帳號管理權限）
 *   拖曳單位（欄位標題）左右移動 → 改單位的順序（各處的單位清單也照這個順序）；或點 ◀ ▶
 *   拖曳階層（⠿）上下移動 → 改高低；或點 ↑ ↓
 *   拖的時候藍線＝會放在哪裡
 *   手機：按住再拖（ui/touch-drag.js）；也可以點「⇅」或「⇄」選取，再點「移到這一層」「移到這裡」「排前面」「排後面」（鍵盤也能用）
 *   點單位名稱 → 單位設定（主管、領用上限）；「＋ 新增單位」；每一格「＋」新增職稱；方塊裡「＋ 人員」
 * 改完按「儲存」一次寫入（人員新增、單位設定是在視窗裡直接存）
 */
import { titleLabel } from '../../domain/constants.js';
import { esc } from '../../shared/html.js';
import { grantSummary } from './grants.js';
import { grantAppliesTo } from '../../domain/permissions.js';

const BTN = 'min-h-[40px] px-2.5 rounded-lg border-2 font-semibold whitespace-nowrap';
const CHIP = 'flex items-center gap-1 rounded-lg bg-slate-50 border border-slate-300';
/** 電腦版組織圖的左欄（階層）：左右捲動時固定在左邊，捲到哪都看得出是哪一層。
 *  右邊的線用 inset 陰影畫（表格的框線不會跟著固定欄移動），外面再一點陰影表示後面還有東西 */
const STICKY_COL = 'sticky left-0 z-10 shadow-[inset_-2px_0_0_rgb(var(--l-slate-300)),6px_0_8px_-6px_rgb(var(--shadow)/0.3)]';

/**
 * @param {object} p
 * @param {{ ranks, units }} p.draft 編輯中的位階與職稱（位階由低到高）
 * @param {object[]} p.people 人員（已套用還沒儲存的移動）{ id, name, title, unitId, active, role, moved }
 * @param {{ kind: 'title'|'person', unit?, title?, userId? }|null} p.sel 點選中的方塊或人員
 * @param {Set<string>} p.open 展開的方塊（'單位id|職稱'）
 * @param {boolean} p.dirty
 * @param {{ editPeople: boolean, editUnits: boolean, grant?: boolean }} p.caps
 *   editUnits = false（只有「臨時開權限」）：只看，不能改架構；點人名可以開權限
 * @param {object[]} [p.grants] 有效中的臨時權限（人名旁邊標 ⏱）
 * @param {object[]} [p.delegations] 代理中的職務代理（人名旁邊標 🧑‍🤝‍🧑 由誰代理）
 */
export function orgView({ draft, people = [], sel = null, open = new Set(), dirty = false, caps = {}, mobileUnit = 0, grants = [], delegations = [] }) {
  const ro = !caps.editUnits;
  const ranks = draft.ranks;
  const units = draft.units.filter((u) => u.active !== false || u.titles.length);
  const top = ranks.length;
  const ui = (u) => draft.units.indexOf(u);
  const peopleIn = (u, t) => people.filter((p) => p.unitId === u.id && p.title === t.title);
  const placed = (p) => draft.units.some((u) => u.id === p.unitId && u.titles.some((t) => t.title === p.title));
  const loose = people.filter((p) => !placed(p));
  const hasUnit = (p) => draft.units.some((u) => u.id === p.unitId);
  const noUnit = loose.filter((p) => !hasUnit(p)); // 不屬於任何單位
  const misplaced = loose.filter(hasUnit); // 有單位，但職稱不在單位的方塊裡（沒有位階）
  const selPerson = sel?.kind === 'person' ? people.find((p) => p.id === sel.userId) : null;
  const canMoveOut = caps.editPeople && selPerson && hasUnit(selPerson);
  const moveOutBtn = (cls = '') => (canMoveOut ? `<button type="button" onclick="App.orgMovePersonOut()" class="${BTN} border-amber-500 bg-amber-50 text-amber-900 hover:bg-amber-100 ${cls}">🚪 ${esc(selPerson.name)} 移出單位</button>` : '');

  /** 人員列：點名字 → 設定；⇄ → 選取移動；可拖曳到別的職稱方塊 */
  const personRow = (p, title) => {
    const selected = sel?.kind === 'person' && sel.userId === p.id;
    const inBlock = !!title && caps.editPeople; // 方塊裡的人：可以排在他前面／後面
    const placeHere = inBlock && sel?.kind === 'person' && !selected;
    const temp = grants.filter((g) => grantAppliesTo(g, { id: p.id, unitId: p.unitId })); // 開給他的＋開給他整個單位的
    const away = [...new Set(delegations.filter((d) => d.userId === p.id).map((d) => d.delegateName))];
    const awayTag = away.length ? ` <span class="text-xs rounded border border-violet-500 bg-violet-100 text-violet-900 px-1 whitespace-nowrap" title="${esc(`職務代理：由 ${away.join('、')} 代理`)}">🧑‍🤝‍🧑 由 ${esc(away.join('、'))} 代理</span>` : '';
    return `
      <div class="${CHIP} flex-wrap ${selected ? 'ring-4 ring-amber-300 border-amber-500 bg-amber-50' : ''} ${p.moved ? 'border-dashed border-blue-500' : ''}"
        ${caps.editPeople ? `draggable="true" data-drag-kind="person" ondragstart="App.orgPersonDragStart(event, '${esc(p.id)}')" ondragend="App.orgDragEnd()"` : ''}
        ${inBlock ? `data-org-person="${esc(p.id)}" ondragover="App.orgPersonDragOver(event, '${esc(p.id)}')" ondrop="App.orgDropOnPerson(event, '${esc(p.id)}')"` : ''}>
        <button type="button" onclick="App.editUser('${esc(p.id)}')" class="flex-1 min-h-[36px] px-2 text-left font-semibold text-slate-900 hover:underline"
          aria-label="設定 ${esc(p.name)}${temp.length ? `（有臨時開啟的權限：${esc(grantSummary(temp))}）` : ''}">👤 ${esc(p.name)} ${esc(titleLabel({ ...p, title: title || p.title || '' }))}${p.ext ? ` <span class="text-xs font-normal text-slate-600 whitespace-nowrap">☎ ${esc(p.ext)}</span>` : ''}${temp.length ? ` <span class="text-xs rounded border border-amber-500 bg-amber-100 text-amber-900 px-1 whitespace-nowrap" title="${esc(`臨時開啟：${grantSummary(temp)}`)}">⏱ 臨時權限</span>` : ''}${awayTag}${p.moved ? ' <span class="text-xs text-blue-700">（移動中）</span>' : ''}</button>
        ${caps.editPeople ? `<button type="button" onclick="App.orgSelectPerson('${esc(p.id)}')" aria-pressed="${selected}" aria-label="移動 ${esc(p.name)}" title="移動到別的職稱"
          class="w-9 h-9 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50">⇄</button>` : ''}
        ${placeHere ? `<div class="basis-full flex gap-1 px-1 pb-1">
          <button type="button" onclick="App.orgPlaceSelPerson('${esc(p.id)}', false)" class="flex-1 min-h-[36px] rounded-lg border-2 border-amber-500 bg-amber-50 text-sm font-bold text-amber-900 hover:bg-amber-100" aria-label="排在 ${esc(p.name)} 前面">⬆ 排前面</button>
          <button type="button" onclick="App.orgPlaceSelPerson('${esc(p.id)}', true)" class="flex-1 min-h-[36px] rounded-lg border-2 border-amber-500 bg-amber-50 text-sm font-bold text-amber-900 hover:bg-amber-100" aria-label="排在 ${esc(p.name)} 後面">⬇ 排後面</button>
        </div>` : ''}
      </div>`;
  };

  const block = (u, t) => {
    const i = ui(u);
    const ti = u.titles.indexOf(t);
    const who = peopleIn(u, t);
    const key = `${u.id}|${t.title}`;
    const titleSel = sel?.kind === 'title' && sel.unit === i && sel.title === ti;
    const titlePlace = !ro && sel?.kind === 'title' && sel.unit === i && !titleSel; // 選了同單位的別的職稱：可以排在這個前面／後面
    const personMoving = sel?.kind === 'person' && !(people.find((p) => p.id === sel.userId)?.unitId === u.id && people.find((p) => p.id === sel.userId)?.title === t.title);
    const expanded = who.length > 1 && open.has(key);
    let body;
    if (!who.length) body = '<p class="px-2 py-1 text-sm text-slate-500">（還沒有人）</p>';
    else if (who.length === 1) body = personRow(who[0], t.title);
    else {
      body = `<button type="button" onclick="App.orgToggleOpen('${esc(key)}')" aria-expanded="${expanded}"
          class="w-full min-h-[36px] px-2 rounded-lg bg-slate-50 border border-slate-300 text-left font-semibold hover:bg-slate-100">👥 ${esc(t.title)}（${who.length}位） ${expanded ? '▴' : '▾'}</button>
        ${expanded ? `<div class="mt-1 space-y-1 pl-2 border-l-2 border-slate-200">${who.map((p) => personRow(p, t.title)).join('')}</div>` : ''}`;
    }
    return `
      <div data-org-block class="w-full rounded-xl border-2 ${titleSel ? 'border-amber-500 bg-amber-50 ring-4 ring-amber-300' : 'border-blue-500 bg-white'} shadow-sm p-1.5 space-y-1"
        data-drop-zone="person" ondragover="App.orgBlockDragOver(event, ${i}, ${ti})" ondrop="App.orgDropPerson(event, ${i}, ${ti})">
        <div class="flex items-center gap-1">
          ${ro ? '<span class="w-2"></span>' : `<span draggable="true" data-drag-kind="title" data-drag-ghost="[data-org-block]" ondragstart="App.orgDragStart(event, ${i}, ${ti})" ondragend="App.orgDragEnd()"
            class="inline-flex items-center justify-center w-8 h-9 cursor-grab active:cursor-grabbing select-none text-slate-500" title="拖曳改位階或順序（手機：按住再拖）" aria-hidden="true">⠿</span>`}
          <span class="flex-1 font-extrabold text-blue-950">${esc(t.title)}</span>
          ${ro ? '' : `<button type="button" onclick="App.orgSelect(${i}, ${ti})" aria-pressed="${titleSel}" aria-label="移動職稱 ${esc(t.title)} 到別的階層" title="移到別的階層"
            class="w-8 h-8 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50">⇅</button>
          <button type="button" onclick="App.orgRemoveTitle(${i}, ${ti})" aria-label="移除職稱 ${esc(t.title)}" class="w-8 h-8 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50">✕</button>`}
        </div>
        ${titlePlace ? `<div class="flex gap-1">
          <button type="button" onclick="App.orgPlaceSelTitle(${ti}, false)" class="flex-1 ${BTN} border-amber-500 bg-amber-50 text-amber-900 hover:bg-amber-100" aria-label="排在「${esc(t.title)}」前面">⬆ 排前面</button>
          <button type="button" onclick="App.orgPlaceSelTitle(${ti}, true)" class="flex-1 ${BTN} border-amber-500 bg-amber-50 text-amber-900 hover:bg-amber-100" aria-label="排在「${esc(t.title)}」後面">⬇ 排後面</button>
        </div>` : ''}
        <div data-drop-slot="person" class="space-y-1">${body}</div>
        <div class="flex flex-wrap gap-1">
          ${personMoving ? `<button type="button" onclick="App.orgMovePersonTo(${i}, ${ti})" class="${BTN} border-amber-500 bg-amber-50 text-amber-900 hover:bg-amber-100">⬅ 移到這裡</button>` : ''}
          ${caps.editPeople ? `<button type="button" onclick="App.orgAddPerson(${i}, ${ti})" class="min-h-[32px] px-2 rounded-lg text-sm font-semibold text-blue-800 hover:bg-blue-50" aria-label="在「${esc(u.name)}」新增一位${esc(t.title)}">＋ 人員</button>` : ''}
        </div>
      </div>`;
  };

  /** 某單位、某階層裡的內容（電腦版的格子、手機版的卡片共用） */
  const cellInner = (u, r) => {
    const i = ui(u);
    const here = u.titles.filter((t) => t.rankId === r.id);
    const moveHere = sel?.kind === 'title' && sel.unit === i && draft.units[i].titles[sel.title]?.rankId !== r.id;
    return `
      <div class="space-y-1.5 min-h-[44px]">
        ${here.map((t) => block(u, t)).join('')}
        <div data-drop-slot="title"></div>
        ${moveHere ? `<button type="button" onclick="App.orgMoveTo('${esc(r.id)}')" class="${BTN} border-amber-500 bg-amber-50 text-amber-900 hover:bg-amber-100">⬇ 移到這一層</button>` : ''}
        ${ro ? '' : `<button type="button" onclick="App.orgAddTitle(${i}, '${esc(r.id)}')" aria-label="在「${esc(u.name)}」的「${esc(r.name)}」新增職稱"
          class="w-full min-h-[40px] rounded-lg border-2 border-dashed border-slate-300 text-sm text-slate-500 hover:border-blue-500 hover:text-blue-700">＋ 職稱</button>`}
      </div>`;
  };
  const cell = (u, r) => {
    const i = ui(u);
    return `
      <td class="p-2 align-top border-l-2 border-slate-200 min-w-[200px]" data-drop-unit="${i}" data-drop-zone="title"
        ondragover="App.orgDragOver(event, ${i})" ondragleave="App.orgDragLeave(event)" ondrop="App.orgDrop(event, ${i}, '${esc(r.id)}')">
        ${cellInner(u, r)}
      </td>`;
  };

  /** 階層的名稱與操作（電腦版左欄、手機版卡片標題共用） */
  const rankHead = (r, level) => {
    const empty = !draft.units.some((u) => u.titles.some((t) => t.rankId === r.id));
    return `
      <div class="flex items-start gap-1">
        ${ro ? '' : `<span draggable="true" data-drag-kind="rank" data-drag-ghost="[data-org-rank]" ondragstart="App.orgRankDragStart(event, '${esc(r.id)}')" ondragend="App.orgDragEnd()"
          class="inline-flex items-center justify-center w-7 h-10 -ml-1 cursor-grab active:cursor-grabbing select-none text-slate-500" title="拖曳改高低（手機：按住再拖）" aria-hidden="true">⠿</span>`}
        <div class="min-w-0">
          <span class="block text-sm font-semibold text-slate-500">第 ${level} 級${level === top ? '（最高）' : level === 1 ? '（最低）' : ''}</span>
          <span class="block text-lg font-extrabold break-words">${esc(r.name)}</span>
        </div>
      </div>
      ${ro ? '' : `<div class="flex flex-wrap gap-1 mt-1">
        <button type="button" onclick="App.orgRenameRank('${esc(r.id)}')" class="${BTN} border-slate-300 hover:bg-white" aria-label="命名「${esc(r.name)}」">✏️</button>
        <button type="button" onclick="App.orgMoveRank('${esc(r.id)}', 1)" ${level === top ? 'disabled' : ''} class="${BTN} border-slate-300 hover:bg-white disabled:opacity-30" aria-label="「${esc(r.name)}」往上（變高）">↑</button>
        <button type="button" onclick="App.orgMoveRank('${esc(r.id)}', -1)" ${level === 1 ? 'disabled' : ''} class="${BTN} border-slate-300 hover:bg-white disabled:opacity-30" aria-label="「${esc(r.name)}」往下（變低）">↓</button>
        ${empty ? `<button type="button" onclick="App.orgRemoveRank('${esc(r.id)}')" class="${BTN} border-red-300 text-red-700 hover:bg-red-50" aria-label="刪除階層「${esc(r.name)}」">🗑</button>` : ''}
      </div>`}`;
  };

  /** 階層可以放的地方（拖曳 ⠿ 改高低） */
  const rankDrop = (r) => (ro ? '' : `data-org-rank="${esc(r.id)}" ondragover="App.orgRankDragOver(event, '${esc(r.id)}')" ondrop="App.orgDropRank(event, '${esc(r.id)}')"`);

  /** 單位可以拖（欄位標題、手機的單位分頁）＋放 */
  const unitDrag = (u) => (ro ? '' : `draggable="true" data-drag-kind="unit" data-org-unit="${ui(u)}" ondragstart="App.orgUnitDragStart(event, ${ui(u)})" ondragend="App.orgDragEnd()"
    ondragover="App.orgUnitDragOver(event, ${ui(u)})" ondrop="App.orgDropUnit(event, ${ui(u)})"`);
  /** ◀ ▶：單位往左／往右（不方便拖曳時用） */
  const unitArrows = (u, k, { hover = false } = {}) => (ro ? '' : `<span class="inline-flex gap-0.5 ${hover ? 'absolute right-1 top-1 rounded-lg bg-slate-100 p-0.5 shadow opacity-0 group-hover:opacity-100 focus-within:opacity-100' : ''}">
      <button type="button" onclick="App.orgMoveUnit(${ui(u)}, -1)" ${k === 0 ? 'disabled' : ''} class="w-8 h-8 rounded-lg border border-slate-300 bg-white text-sm hover:bg-blue-50 disabled:opacity-30" aria-label="「${esc(u.name)}」往左">◀</button>
      <button type="button" onclick="App.orgMoveUnit(${ui(u)}, 1)" ${k === units.length - 1 ? 'disabled' : ''} class="w-8 h-8 rounded-lg border border-slate-300 bg-white text-sm hover:bg-blue-50 disabled:opacity-30" aria-label="「${esc(u.name)}」往右">▶</button>
    </span>`);

  const rows = [...ranks].reverse().map((r, k) => `
      <tr class="border-t-2 border-slate-200">
        <th scope="row" class="${STICKY_COL} p-2 text-left align-top bg-slate-50 w-52" ${rankDrop(r)}>${rankHead(r, top - k)}</th>
        ${units.map((u) => cell(u, r)).join('')}
        <td class="border-l-2 border-slate-200 bg-slate-50/50"></td>
      </tr>`).join('');

  // 手機：一次看一個單位，階層由上往下排（拖曳在手機上不能用，改用 ⇅／⇄ 選取後點「移到…」）
  const mu = units[Math.min(mobileUnit, units.length - 1)] || null;
  const mobile = `
    <div class="md:hidden space-y-3">
      <div data-keep-scroll="org-units" class="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 pb-1" role="tablist" aria-label="選擇單位">
        ${units.map((u, k) => `<button type="button" role="tab" aria-selected="${u === mu}" onclick="App.orgMobileUnit(${k})" ${unitDrag(u)}
          class="shrink-0 min-h-[44px] px-3 rounded-xl border-2 font-bold ${u === mu ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300'}">${esc(u.name)}<span class="ml-1 text-sm font-normal">${people.filter((p) => p.unitId === u.id).length}人</span></button>`).join('')}
        ${caps.editUnits ? `<button type="button" onclick="App.openUnitForm()" class="shrink-0 ${BTN} border-dashed border-blue-600 text-blue-800">＋ 單位</button>` : ''}
      </div>
      ${sel ? `<div class="rounded-xl border-2 border-amber-500 bg-amber-50 p-2 font-semibold text-amber-900">${sel.kind === 'person' ? `已選人員：切換上面的單位，在要去的職稱點「⬅ 移到這裡」${canMoveOut ? '；或移出單位（不屬於任何單位）' : ''}` : '已選職稱：在要去的階層點「⬇ 移到這一層」'}
        <button type="button" onclick="${sel.kind === 'person' ? `App.orgSelectPerson('${esc(sel.userId)}')` : `App.orgSelect(${sel.unit}, ${sel.title})`}" class="ml-1 underline">取消</button>
        ${canMoveOut ? `<div class="mt-2">${moveOutBtn('w-full bg-white')}</div>` : ''}</div>` : ''}
      ${mu ? `
        <div class="flex items-center gap-2">
          <button type="button" onclick="App.openUnitForm('${esc(mu.id)}')" ${caps.editUnits ? '' : 'disabled'} class="flex-1 text-left rounded-2xl border-2 border-slate-300 bg-white p-3 font-extrabold">🏢 ${esc(mu.name)} <span class="text-sm font-normal text-blue-700">⚙️ 主管、領用上限</span></button>
          ${unitArrows(mu, units.indexOf(mu))}
        </div>
        ${ro ? '' : `<button type="button" onclick="App.orgAddRank('top')" class="w-full ${BTN} border-dashed border-blue-600 text-blue-800">＋ 新增最高階層</button>`}
        ${[...ranks].reverse().map((r, k) => `
          <section data-org-chart class="rounded-2xl border-2 border-slate-200 bg-white p-2">
            <div class="mb-2 rounded-xl bg-slate-50 p-2" ${rankDrop(r)}>${rankHead(r, top - k)}</div>
            <div class="rounded-xl" data-drop-unit="${ui(mu)}" data-drop-zone="title"
              ondragover="App.orgDragOver(event, ${ui(mu)})" ondragleave="App.orgDragLeave(event)" ondrop="App.orgDrop(event, ${ui(mu)}, '${esc(r.id)}')">${cellInner(mu, r)}</div>
          </section>`).join('')}
        ${ro ? '' : `<button type="button" onclick="App.orgAddRank('bottom')" class="w-full ${BTN} border-dashed border-blue-600 text-blue-800">＋ 新增最低階層</button>`}` : '<p class="text-slate-600">還沒有單位。</p>'}
    </div>`;

  return `
    <div id="org-view">
      <div class="flex flex-wrap items-center justify-between gap-3 mb-1">
        <h2 class="text-xl font-extrabold">🗺️ 組織圖</h2>
        ${dirty ? '<span class="rounded-full bg-amber-100 border-2 border-amber-500 px-3 py-0.5 font-bold text-amber-900">✏️ 有修改還沒儲存</span>' : ''}
      </div>
      <p class="text-slate-700 mb-1">先把架構拉出來，再點進去設定細節。<b>同一個高度＝同一個位階</b>，權限也跟著位階走（在「🔑 功能權限」依層級設定）。</p>
      ${ro ? `<p class="text-sm text-slate-600 mb-3">👀 你可以看組織圖；<b>點人名可以${esc([caps.grant && '臨時開權限', caps.delegate && '設定職務代理人'].filter(Boolean).join('、') || '查看')}</b>（人名旁邊標 ⏱ 臨時權限、🧑‍🤝‍🧑 由誰代理）。要改單位、位階、職稱，需要「設定單位」權限。</p>`
        : `<p class="text-sm text-slate-600 mb-3">拖曳 ⠿ 改職稱的位階或上下順序；拖曳人員到別的職稱換單位或職稱、放在別人上下改順序，<b>拖到圖外面的空白停一下，下方會出現「🚪 移出單位」</b>；拖曳單位名稱左右移動改單位順序（藍線＝會放在哪裡；手機：按住再拖，或點 ⇅／⇄ 選取後點「移到…」「排前面」）。點單位名稱設定主管與領用上限，點人名設定帳號${caps.grant ? '，也可以<b>臨時開權限</b>（有開的人名旁邊標 ⏱）' : ''}${caps.delegate ? '、<b>設定職務代理人</b>（請假的人旁邊標 🧑‍🤝‍🧑 由誰代理）' : ''}。</p>`}

      ${mobile}
      <p class="hidden md:block text-sm text-slate-600 mb-1">🖱️ 滑鼠在組織圖上滾輪＝左右移動（左邊的階層固定不動）；移到圖外面就是上下捲動。</p>
      <div data-keep-scroll="org-table" data-org-chart data-wheel-x class="hidden md:block overflow-x-auto bg-white rounded-2xl border-2 border-slate-200">
        <table class="w-full">
          <thead class="bg-slate-100">
            <tr>
              <th class="${STICKY_COL} p-2 text-left align-top bg-slate-100 w-52">
                <span class="block">階層（上面最高）</span>
                ${ro ? '' : `<button type="button" onclick="App.orgAddRank('top')" class="${BTN} mt-1 border-dashed border-blue-600 text-blue-800 bg-white hover:bg-blue-50">＋ 新增最高階層</button>`}
              </th>
              ${units.map((u, k) => `<th class="group relative p-2 text-left align-top border-l-2 border-slate-200 ${ro ? '' : 'cursor-grab active:cursor-grabbing'}" ${unitDrag(u)} ${ro ? '' : 'title="拖曳左右移動，改單位的順序"'}>
                <div class="flex items-start gap-1">
                  ${ro ? '' : '<span class="inline-flex items-center w-5 h-7 select-none text-slate-500" aria-hidden="true">⠿</span>'}
                  <button type="button" onclick="App.openUnitForm('${esc(u.id)}')" ${caps.editUnits ? '' : 'disabled'} class="flex-1 text-left font-extrabold hover:underline" title="單位設定：主管、領用上限">🏢 ${esc(u.name)}${u.active === false ? ' <span class="text-sm font-normal text-slate-500">（已停用）</span>' : ''} <span class="text-sm font-normal text-blue-700">⚙️</span></button>
                  ${unitArrows(u, k, { hover: true })}
                </div>
                <span class="block text-sm font-normal text-slate-600">${people.filter((p) => p.unitId === u.id).length} 人${u.location ? `・📍 ${esc(u.location)}` : ''}</span>
              </th>`).join('')}
              <th class="p-2 border-l-2 border-slate-200 align-top">
                ${caps.editUnits ? `<button type="button" onclick="App.openUnitForm()" class="${BTN} border-dashed border-blue-600 text-blue-800 hover:bg-blue-50">＋ 新增單位</button>` : ''}
              </th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
          ${ro ? '' : `<tfoot>
            <tr class="border-t-2 border-slate-200">
              <th class="${STICKY_COL} p-2 text-left bg-slate-50 w-52">
                <button type="button" onclick="App.orgAddRank('bottom')" class="${BTN} border-dashed border-blue-600 text-blue-800 bg-white hover:bg-blue-50">＋ 新增最低階層</button>
              </th>
              <td colspan="${units.length + 1}"></td>
            </tr>
          </tfoot>`}
        </table>
      </div>

      ${noUnit.length ? `
        <section class="mt-4 rounded-2xl border-2 border-dashed border-slate-400 bg-slate-50 p-3 transition-colors" aria-label="不屬於任何單位的人員"
          ${caps.editPeople ? 'data-drop-zone="person" ondragover="App.orgNoUnitDragOver(event)" ondragleave="App.orgDragLeave(event)" ondrop="App.orgDropNoUnit(event)"' : ''}>
          <p class="font-bold text-slate-900">🚪 不屬於任何單位（${noUnit.length} 位）${caps.editPeople ? '<span class="block text-sm font-normal text-slate-600">要放進單位：拖到職稱方塊，或點 ⇄ 再點「⬅ 移到這裡」</span>' : ''}</p>
          <div class="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">${noUnit.map((p) => personRow(p)).join('')}</div>
        </section>` : ''}

      ${misplaced.length ? `
        <section class="mt-4 rounded-2xl border-2 border-amber-400 bg-amber-50 p-3" aria-label="職稱不在組織圖裡的人員">
          <p class="font-bold text-amber-900">⚠ 職稱不在單位的方塊裡（沒有位階）${caps.editPeople ? '：拖到職稱方塊裡，或點 ⇄ 再點「移到這裡」' : ''}</p>
          <div class="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">${misplaced.map((p) => personRow(p, '')).join('')}</div>
        </section>` : ''}

      ${ro && !caps.editPeople ? '' : `<div class="sticky bottom-0 z-20 -mx-4 mt-4 px-4 py-3 bg-slate-100/95 border-t-2 border-slate-300">
        ${caps.editPeople ? `
          <div data-org-out data-drop-zone="person" ondragover="App.orgNoUnitDragOver(event)" ondragleave="App.orgNoUnitDragLeave(event)" ondrop="App.orgDropNoUnit(event)"
            class="hidden min-h-[52px] rounded-xl border-4 border-dashed border-amber-500 bg-amber-50 px-3 py-1 flex-col items-center justify-center text-center">
            <p class="font-extrabold text-amber-900">🚪 放在這裡＝移出單位</p>
            <p class="text-sm text-amber-900">變成不屬於任何處室單位（職稱保留，之後可以再拖回職稱方塊）</p>
            <span data-drop-slot="person" class="hidden"></span>
          </div>` : ''}
        <div data-org-foot-btns class="flex gap-3">
          <button type="button" onclick="App.orgDiscard()" ${dirty ? '' : 'disabled'} class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100 disabled:opacity-40">取消修改</button>
          ${moveOutBtn('hidden md:inline-flex items-center min-h-[52px]')}
          <button type="button" onclick="App.orgSave()" ${dirty ? '' : 'disabled'} class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold disabled:opacity-40">儲存組織圖</button>
        </div>
      </div>`}
    </div>`;
}
