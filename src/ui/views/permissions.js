/**
 * 🔑 功能權限：每個權限用「🪜 依層級」或「👤 指定人員」其中一種設定（只能選一種）
 *
 *   🪜 依層級（圖）：
 *     📥 還沒設定：最上面一區（只有系統管理員有）—— 拖到某一層＝依層級；拖到「👤 指定人員」或點方塊＝選誰可以用
 *     👤 指定人員：一區，方塊上寫指定了誰；點進去改，或拖回某一層改成依層級
 *     各層級：方塊放在「從這一層開始有」的那一層，上面的層級自動也有；點層級名稱＝到 🗺️ 組織圖看這一層的人
 *   🗺️ 組織圖：跟「🗺️ 組織圖」同一個樣子（列 = 層級、欄 = 單位），每個人標出他的權限；
 *     預設只看特殊的（👤 指定給他的、⏱ 另外開的），打開「顯示層級預設的權限」就全部列出；點人＝改他
 *   👤 依人員（表）：一列一個人、一欄一個權限
 *   最上面的篩選：找「有這些權限」的人（全部都有／有任一個），三種檢視都能用
 *
 * 操作：拖曳方塊（手機：按住再拖；或點 ⇅ 選取，再點「⬇ 移到這一層」）；點方塊 → 說明、誰可以用（兩種選一種）
 *       雙擊方塊 → 「要前往嗎？」→ 直接到這個權限的功能頁面（沒有那個頁面的權限就不會跳）
 * 系統管理員一律擁有全部權限。看得到哪個倉庫、哪個業務的全部單據，另外在「🔐 資料權限」設定。
 * 層級的名稱、順序在「🗺️ 組織圖」調整。
 */
import { pageHelp } from './page-help.js';
import { esc } from '../../shared/html.js';
import { PERMISSION_DEFS, permissionsFor, grantAppliesTo, permModeOf, permPeople } from '../../domain/permissions.js';
import { displayName, titleLabel } from '../../domain/constants.js';
import { fmtTime } from '../../shared/time.js';
import { grantDurationFields, grantReasonField, grantUntilText } from './grants.js';
import { slotLabel, namesOf, slotMatches } from '../../domain/assignees.js';
import { orgNames } from '../../domain/org.js';
import { accessPicker } from './access-picker.js';
import { onOffSwitch } from './workflow-editor.js';
import { groupPicker } from './group-picker.js';

export const PERM_GROUP_STYLE = {
  單據: { icon: '📋', box: 'border-sky-500 bg-sky-50 text-sky-950' },
  報表: { icon: '📊', box: 'border-emerald-600 bg-emerald-50 text-emerald-950' },
  庫存: { icon: '📦', box: 'border-amber-500 bg-amber-50 text-amber-950' },
  財產: { icon: '🏷️', box: 'border-teal-600 bg-teal-50 text-teal-950' },
  公告通知: { icon: '📣', box: 'border-rose-500 bg-rose-50 text-rose-950' },
  系統管理: { icon: '⚙️', box: 'border-violet-500 bg-violet-50 text-violet-950' },
};
const styleOf = (p) => PERM_GROUP_STYLE[p.group] || { icon: '🔑', box: 'border-slate-400 bg-slate-50 text-slate-900' };
/** 依類別分組（單據、報表、庫存、財產、公告通知、系統管理的順序），同一類放在一起比較好找 */
const GROUP_ORDER = Object.keys(PERM_GROUP_STYLE);
export function byGroup(defs) {
  const groups = [...GROUP_ORDER, ...new Set(defs.map((p) => p.group).filter((g) => !GROUP_ORDER.includes(g)))];
  return groups.map((g) => ({ group: g, icon: PERM_GROUP_STYLE[g]?.icon || '🔑', list: defs.filter((p) => p.group === g) })).filter((x) => x.list.length);
}
/** 權限的格子／小牌子顏色：R 層級給的（淡）、P 指定人員、G 另外開給他、U 開給整個單位 */
const PERM_CELL = { R: 'bg-violet-50 text-violet-900', P: 'bg-blue-700 text-white font-bold', G: 'bg-violet-600 text-white font-bold', U: 'bg-violet-600 text-white font-bold' };
const defOf = (k) => PERMISSION_DEFS.find((p) => p.key === k);
const shortOf = (k) => defOf(k)?.short || k;
/** 上方切換：🪜 依層級／🗺️ 組織圖／👤 依人員 */
const modeSwitch = (mode) => {
  const seg = (m, label) => `<button type="button" onclick="App.permMode('${m}')" aria-pressed="${mode === m}"
    class="min-h-[44px] px-3 font-bold ${mode === m ? 'bg-slate-800 text-white' : 'bg-white hover:bg-slate-100'}">${label}</button>`;
  return `<div class="inline-flex rounded-xl border-2 border-slate-800 overflow-hidden divide-x-2 divide-slate-800" role="group" aria-label="顯示方式">${seg('level', '🪜 依層級')}${seg('org', '🗺️ 組織圖')}${seg('people', '👤 依人員')}</div>`;
};
const BTN = 'min-h-[40px] px-3 rounded-lg border-2 font-semibold whitespace-nowrap';
const pageHead = (mode, canEditOrg) => `
  <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
    <h2 class="flex-1 text-xl font-extrabold">🔑 功能權限</h2>
    ${modeSwitch(mode)}
    ${canEditOrg ? `<button type="button" onclick="App.go('org')" class="${BTN} border-blue-300 bg-white text-blue-800 hover:bg-blue-50">🗺️ 調整層級名稱、順序 ↗</button>` : ''}
  </div>`;

/* ======================================================================
 * 🔍 篩選：找有某些權限的人（f = { keys: [], match: 'all'|'any', only: boolean }）
 * ====================================================================== */
export const permFilterOn = (f) => !!f?.keys?.length;
/** 這個人符合篩選嗎（系統管理員全部都有） */
export function personHas(u, f, ctx) {
  if (!permFilterOn(f)) return true;
  const pp = personPerms(u, ctx);
  const has = (k) => pp.admin || pp.byRank.includes(k) || pp.byPeople.includes(k) || pp.temp.has(k);
  return f.match === 'any' ? f.keys.some(has) : f.keys.every(has);
}
/**
 * 篩選列：選好的條件（✕ 拿掉）＋「＋ 加條件」＋全部都有／有任一個＋結果
 * @param {{ f, users, ctx: { rankPermissions, org, grants }, mode }} p
 */
export function permFilterBar({ f = {}, users = [], ctx = {}, mode = 'level' }) {
  const keys = f.keys || [];
  const on = keys.length > 0;
  const hits = on ? users.filter((u) => u.active && u.role !== 'admin' && personHas(u, f, ctx)) : [];
  const chip = (k) => {
    const p = defOf(k);
    return p ? `<span class="inline-flex items-center rounded-full border-2 ${styleOf(p).box} text-sm font-bold">
      <span class="pl-2.5 py-0.5">${styleOf(p).icon} ${esc(p.short)}</span>
      <button type="button" onclick="App.permFilterKey('${esc(k)}', false)" aria-label="拿掉條件「${esc(p.short)}」" class="w-9 h-9 rounded-full">✕</button></span>` : '';
  };
  const left = PERMISSION_DEFS.filter((p) => !keys.includes(p.key));
  const seg = (v, label) => `<button type="button" onclick="App.permFilterSet('match', '${v}')" aria-pressed="${(f.match || 'all') === v}"
    class="min-h-[40px] px-3 text-sm font-bold ${(f.match || 'all') === v ? 'bg-slate-800 text-white' : 'bg-white hover:bg-slate-100'}">${label}</button>`;
  return `
    <section id="perm-filter" class="mb-3 rounded-2xl border-2 ${on ? 'border-green-600 bg-green-50' : 'border-slate-200 bg-white'} p-2.5" aria-label="找有某些權限的人">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-bold">🔍 找有這些權限的人：</span>
        ${keys.map(chip).join('')}
        ${left.length ? groupPicker({ id: 'perm-filter-add', small: true, label: `＋ ${on ? '再加一個' : '選權限'}…`,
          groups: byGroup(left).map((g) => ({ icon: g.icon, label: g.group, items: g.list.map((p) => ({ value: p.key, label: p.short })) })),
          pick: (k) => `App.permFilterKey(${JSON.stringify(k)}, true)` }) : ''}
        ${keys.length > 1 ? `<div class="inline-flex rounded-xl border-2 border-slate-800 overflow-hidden divide-x-2 divide-slate-800" role="group" aria-label="怎麼算符合">${seg('all', '全部都有')}${seg('any', '有任一個')}</div>` : ''}
        ${on ? `<button type="button" onclick="App.permFilterClear()" class="${BTN} border-slate-400 bg-white hover:bg-slate-100">清除</button>` : ''}
      </div>
      ${on ? `<div class="mt-2 flex flex-wrap items-center gap-2">
        <p class="flex-1 min-w-[14rem]" aria-live="polite">符合 <b class="text-lg">${hits.length}</b> 人${hits.length ? `：${esc(hits.slice(0, 12).map((u) => u.name || displayName(u)).join('、'))}${hits.length > 12 ? ` 等` : ''}` : ''}<span class="text-sm text-slate-600">（系統管理員全部都有，不列出）</span></p>
        ${mode === 'org' ? onOffSwitch(!!f.only, `App.permFilterSet('only', ${!f.only})`, '只顯示符合的人').replace(/(開啟|關閉)<\/button>$/, '只顯示符合的人</button>')
          : `<button type="button" onclick="App.permMode('org')" class="${BTN} border-green-700 bg-white text-green-800 hover:bg-green-100">🗺️ 在組織圖上看這些人</button>`}
      </div>` : ''}
    </section>`;
}

/* ======================================================================
 * 🪜 依層級（圖）
 * ====================================================================== */
/**
 * @param {{ rankPermissions: Object, org: object, users: object[], grants?: object[], canEdit: boolean, canEditOrg?: boolean, sel?: string, mode?: string, f?: object, showDefault?: boolean, focusRank?: string }} p
 *   sel：點 ⇅ 選取中的權限 key（手機用的移動方式）
 */
export function permissionsView({ rankPermissions = {}, org, users = [], grants = [], units = [], canEdit = false, canEditOrg = false, sel = '', mode = 'level', people = null, f = {}, showDefault = false, focusRank = '' }) {
  const ctx = { rankPermissions, org, grants };
  if (mode === 'people') return permissionsPeopleView({ rankPermissions, org, users, canEditOrg, ...(people || {}), filter: f });
  if (mode === 'org') return permOrgView({ rankPermissions, org, users, grants, units, canEditOrg, f, showDefault, focusRank, ctx });
  const ranks = org?.ranks || [];
  const top = ranks.length;
  const active = users.filter((u) => u.active);
  const admins = active.filter((u) => u.role === 'admin');
  const at = (key) => rankPermissions[key] || '';
  const modeOf = (key) => permModeOf(rankPermissions, key);
  const names = { ...namesOf(users), ...orgNames(org) };
  const selDef = canEdit ? PERMISSION_DEFS.find((p) => p.key === sel) || null : null;
  const fKeys = new Set(f.keys || []);
  /** 👤 指定人員：指定了誰、實際幾個人 */
  const peopleOf = (key) => {
    const slots = permPeople(rankPermissions, key);
    const n = active.filter((u) => u.role !== 'admin' && slots.some((s) => slotMatches(s, u, null, org))).length;
    return { slots, n, text: slots.map((s) => slotLabel(s, names)).join('、') };
  };

  const block = (p) => {
    const s = styleOf(p);
    const selected = selDef?.key === p.key;
    const ppl = modeOf(p.key) === 'people' ? peopleOf(p.key) : null;
    return `
      <div class="flex items-center gap-0.5 rounded-xl border-2 shadow-sm ${s.box} ${selected ? 'ring-4 ring-amber-300 border-amber-500' : fKeys.has(p.key) ? 'ring-4 ring-green-400' : ''}" data-perm="${esc(p.key)}"
        ${canEdit ? `draggable="true" data-drag-kind="perm" ondragstart="App.permDragStart(event, '${esc(p.key)}')" ondragend="App.permDragEnd()"` : ''}>
        ${canEdit ? '<span class="hidden md:inline pl-1.5 cursor-grab active:cursor-grabbing select-none text-slate-500" aria-hidden="true" title="拖曳到別的層級">⠿</span>' : ''}
        <button type="button" onclick="App.permTap('${esc(p.key)}')" title="${esc(p.label)}${ppl ? `\n👤 指定：${ppl.text}` : ''}（點一下設定誰可以用，雙擊前往）"
          class="touch-manipulation flex-1 min-w-0 min-h-[44px] px-1.5 md:px-2 text-left text-[15px] md:text-base font-bold hover:underline">
          <span class="whitespace-nowrap"><span class="hidden sm:inline">${s.icon} </span>${esc(p.short)}</span>
          ${ppl ? `<span class="block max-w-[16rem] truncate text-sm font-semibold opacity-90">👤 ${esc(ppl.text)}<span class="font-normal">（${ppl.n} 人）</span></span>` : ''}
        </button>
        ${canEdit ? `<button type="button" onclick="App.permSelect('${esc(p.key)}')" aria-pressed="${selected}" aria-label="移動「${esc(p.short)}」到別的地方" title="移到別的層級，或改成指定人員"
          class="shrink-0 w-8 md:w-9 h-10 mr-0.5 rounded-lg text-slate-600 hover:bg-white/70">⇅</button>` : ''}
      </div>`;
  };

  /** 一列裡面依類別分行（只有一類就不用分） */
  const groupedBlocks = (list, dark) => {
    const groups = byGroup(list);
    if (groups.length < 2) return list.map(block).join('');
    return groups.map((g) => `
      <div class="col-span-2 md:w-full md:flex md:items-start md:gap-2">
        <p class="text-sm font-bold md:w-28 md:shrink-0 md:pt-2.5 ${dark ? 'text-slate-300' : 'text-slate-600'}">${g.icon} ${esc(g.group)}</p>
        <div class="grid grid-cols-2 gap-1.5 md:flex md:flex-1 md:flex-wrap md:gap-2">${g.list.map(block).join('')}</div>
      </div>`).join('');
  };

  /** 一區：id '' = 還沒設定（只有系統管理員）、'@people' = 👤 指定人員、其他 = 層級 */
  const zone = (id) => {
    const isRank = id && id !== '@people';
    const r = isRank ? ranks.find((x) => x.id === id) : null;
    const level = isRank ? org.levelOf(id) : 0;
    const here = id === '@people' ? PERMISSION_DEFS.filter((p) => modeOf(p.key) === 'people')
      : PERMISSION_DEFS.filter((p) => modeOf(p.key) !== 'people' && at(p.key) === id);
    const total = isRank ? PERMISSION_DEFS.filter((p) => modeOf(p.key) === 'rank' && org.levelOf(at(p.key)) <= level).length : 0;
    const who = isRank ? active.filter((u) => u.role !== 'admin' && org.rankIdOf(u) === id) : admins;
    const moveHere = selDef && (id === '@people' ? modeOf(selDef.key) !== 'people' : at(selDef.key) !== id || modeOf(selDef.key) === 'people');
    const dark = id === '';
    const head = isRank
      ? `<button type="button" onclick="App.permOrgAt('${esc(id)}')" title="在 🗺️ 組織圖看這一層的人和他們的權限" class="w-full text-left rounded-lg hover:bg-white">
           <span class="block text-sm font-semibold text-slate-500">第 ${level} 級${level === top ? '（最高）' : level === 1 ? '（最低）' : ''}</span>
           <span class="block text-lg font-extrabold">${esc(r.name)}<span class="text-base font-semibold">以上</span></span>
           <span class="block text-sm text-slate-600">這層的人共有 ${total} 項</span>
           <span class="block text-sm font-semibold text-blue-800">🗺️ 看這層的 ${who.length} 人 ›</span>
         </button>`
      : id === '@people'
        ? `<span class="block text-lg font-extrabold">👤 指定人員</span>
           <span class="block text-sm text-slate-700">不看層級，只給指定的人（可以是一個一個人、整個單位或某個職稱）${canEdit ? '：把方塊拖到這裡，或點方塊選人' : ''}</span>`
        : `<span class="block text-lg font-extrabold">📥 還沒設定</span>
           <span class="block text-sm text-slate-300">只有系統管理員有${canEdit ? '：拖到某一層＝依層級；拖到「👤 指定人員」或點方塊＝選誰可以用' : ''}</span>
           <details class="mt-1 text-sm"><summary class="cursor-pointer min-h-[32px] font-semibold text-sky-200">👑 系統管理員 ${who.length} 人</summary><p class="mt-1">${who.length ? who.map((u) => esc(displayName(u))).join('、') : '（沒有人）'}</p></details>`;
    const boxCls = isRank ? 'border-slate-200 bg-white' : id === '@people' ? 'border-blue-400 bg-blue-50' : 'border-slate-700 bg-slate-800 text-white';
    const headCls = isRank ? `bg-slate-50 rounded-t-2xl md:rounded-l-2xl md:rounded-tr-none ${focusRank === id ? 'ring-4 ring-amber-300' : ''}` : '';
    const empty = id === '@people' ? '（還沒有指定人員的權限）' : isRank ? '（這層沒有新增權限）' : '（全部都設定好了）';
    return `
      <section class="md:flex rounded-2xl border-2 ${boxCls}"
        data-perm-level="${esc(id)}" data-drop-zone="perm" aria-label="${isRank ? `${esc(r.name)}以上` : id === '@people' ? '指定人員' : '還沒設定'}"
        ${canEdit ? `ondragover="App.permDragOver(event)" ondragleave="App.permDragLeave(event)" ondrop="App.permDrop(event, '${esc(id)}')"` : ''}>
        <div class="p-3 md:w-56 shrink-0 ${headCls}">${head}</div>
        <div data-drop-slot="perm" class="flex-1 px-2 pb-2 md:p-3 grid grid-cols-2 gap-1.5 md:flex md:flex-wrap md:content-start md:items-start md:gap-2 md:min-h-[64px]">
          ${moveHere ? `<button type="button" onclick="App.permMoveTo('${esc(id)}')" class="col-span-2 ${BTN} border-amber-500 bg-amber-50 text-amber-900 hover:bg-amber-100">${id === '@people' ? `👤 「${esc(selDef.short)}」改成指定人員…` : `⬇ 「${esc(selDef.short)}」移到這裡`}</button>` : ''}
          ${groupedBlocks(here, dark) || `<p class="col-span-2 py-2 ${dark ? 'text-slate-300' : 'text-slate-500'}">${empty}</p>`}
        </div>
      </section>`;
  };
  const arrow = '<div class="pl-8 text-slate-400 leading-none select-none" aria-hidden="true">▲</div>';

  return `
    <div id="perm-view">
      ${pageHead('level', canEditOrg)}
      ${pageHelp('perm-level', '每個權限<b>兩種選一種</b>：<b>🪜 依層級</b>（放在哪一層，那一層以上都有）或 <b>👤 指定人員</b>（只給選的人）。',
    `<p>🪜 依層級：方塊放在「從這一層開始有」的那一層，上面的層級自動也有；人換了職稱或單位，權限自動跟著變。</p>
     <p>${canEdit ? '拖曳方塊到別的地方（手機：按住方塊再拖，或點 ⇅ 再點「⬇ 移到這裡」）；' : ''}點方塊設定誰可以用，<b>雙擊直接前往那個功能</b>；點層級名稱＝在組織圖看那一層的人。</p>
     <p>看得到哪個倉庫、哪個業務的全部單據，在「🔐 資料權限」個別設定。</p>`)}
      ${permFilterBar({ f, users, ctx, mode: 'level' })}
      ${selDef ? `<p class="sticky top-2 z-20 mb-2 rounded-xl border-2 border-amber-500 bg-amber-50 p-2 font-semibold text-amber-900">已選「${esc(selDef.short)}」：在要去的地方點「⬇ 移到這裡」
        <button type="button" onclick="App.permSelect('${esc(selDef.key)}')" class="ml-1 underline min-h-[32px]">取消</button></p>` : ''}
      <div class="space-y-1">
        ${zone('')}
        ${zone('@people')}
        <p class="pt-2 font-extrabold text-slate-700">🪜 依層級<span class="font-normal text-sm text-slate-600">（上面最高；上面的層級也有下面各層的權限）</span></p>
        ${[...ranks].reverse().map((r, i) => (i ? arrow : '') + zone(r.id)).join('')}
      </div>
      <p class="mt-3 flex flex-wrap gap-2 text-sm" aria-label="顏色說明">
        ${Object.entries(PERM_GROUP_STYLE).map(([g, s]) => `<span class="rounded-lg border-2 px-2 py-0.5 ${s.box}">${s.icon} ${esc(g)}</span>`).join('')}
      </p>
    </div>`;
}

/**
 * 點權限方塊：說明、誰可以用（🪜 依層級／👤 指定人員／📥 先不設定，三選一）、目前有誰、前往這個功能
 * @param {string} [goLabel] 可以前往的頁面名稱（沒有那個頁面的權限就是空的，不顯示前往）
 * @param {string} [tab] 一打開選哪一種（拖到「👤 指定人員」→ 'people'）
 */
export function permissionModal(key, { rankPermissions = {}, org, users = [], canEdit = false, goLabel = '', grants = [], tab = '' }) {
  const p = PERMISSION_DEFS.find((x) => x.key === key);
  if (!p) return '';
  const s = styleOf(p);
  const cur = rankPermissions[key] || '';
  const mode = permModeOf(rankPermissions, key);
  const pick = tab || mode || 'rank';
  const slots = permPeople(rankPermissions, key);
  const names = { ...namesOf(users), ...orgNames(org) };
  const who = users.filter((u) => u.active && u.role !== 'admin' && permissionsFor(u, rankPermissions, org).includes(key));
  // 沒有、但另外開給他（或他整個單位）的（還沒到期）
  const temp = grants.filter((g) => g.status === 'active' && g.perms.includes(key) && (g.unitId
    || (!who.some((u) => u.id === g.userId) && users.some((u) => u.id === g.userId && u.active && u.role !== 'admin'))));
  const ranks = [...(org?.ranks || [])].reverse();
  const seg = (v, label) => `
    <label class="flex-1 cursor-pointer">
      <input type="radio" name="perm-mode" value="${v}" ${pick === v ? 'checked' : ''} onchange="App.permModeSec(this.value)" class="peer sr-only">
      <span class="flex items-center justify-center text-center min-h-[48px] px-2 font-bold bg-white peer-checked:bg-slate-800 peer-checked:text-white peer-focus-visible:ring-4 peer-focus-visible:ring-blue-300">${label}</span>
    </label>`;
  const nowText = mode === 'people' ? `👤 指定人員：${slots.map((x) => slotLabel(x, names)).join('、')}` : mode === 'rank' ? `🪜 ${org.rankName(cur)}以上` : '📥 還沒設定（只有系統管理員）';
  return `
    <div class="p-5 space-y-4">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold"><span class="inline-block rounded-lg border-2 px-2 ${s.box}">${s.icon} ${esc(p.short)}</span></h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <p class="text-slate-800">${esc(p.label)}</p>
      ${goLabel ? `<button type="button" onclick="App.goPermDest('${esc(key)}')" class="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-xl border-2 border-blue-300 bg-white text-blue-800 font-semibold hover:bg-blue-50">前往 ${esc(goLabel)} <span aria-hidden="true">↗</span></button>` : ''}
      ${canEdit ? `
      <fieldset>
        <legend class="font-bold mb-1">誰可以用（兩種選一種）</legend>
        <div class="flex rounded-xl border-2 border-slate-800 overflow-hidden divide-x-2 divide-slate-800" role="radiogroup">
          ${seg('rank', '🪜 依層級')}${seg('people', '👤 指定人員')}${seg('none', '📥 先不設定')}
        </div>
      </fieldset>
      <div data-perm-sec="rank" class="${pick === 'rank' ? '' : 'hidden'}">
        <label class="block font-bold mb-1" for="perm-level">從哪一層開始有</label>
        <select id="perm-level" class="w-full min-h-[52px] rounded-xl border-2 border-slate-400 px-3 text-lg bg-white">
          ${ranks.map((r) => `<option value="${esc(r.id)}" ${cur === r.id ? 'selected' : ''}>${esc(r.name)}以上</option>`).join('')}
        </select>
        <p class="text-sm text-slate-600 mt-1">這一層和上面各層的人都有；人換了職稱或單位，自動跟著變。</p>
      </div>
      <div data-perm-sec="people" class="${pick === 'people' ? '' : 'hidden'}">
        ${accessPicker('perm-people', slots, { users, org, legend: '指定誰可以用', hint: '可以一個一個人勾，也可以勾整個單位或某個職稱（之後調進來的人自動也有）。' })}
      </div>
      <p data-perm-sec="none" class="${pick === 'none' ? '' : 'hidden'} rounded-xl bg-slate-100 p-3 text-slate-800">只有系統管理員有，方塊放回「📥 還沒設定」。</p>`
    : `<p><b>誰可以用：</b>${esc(nowText)}</p>`}
      <div class="rounded-xl bg-slate-50 border-2 border-slate-200 p-3">
        <p class="font-bold">目前有這個權限的人<span class="font-normal text-sm text-slate-600">（${esc(nowText)}）</span></p>
        <p class="text-slate-700">${who.length ? `${who.map((u) => esc(displayName(u))).join('、')}（另加系統管理員）` : '只有系統管理員'}</p>
        ${temp.length ? `<p class="mt-1 text-amber-900"><b>⏱ 另外開的：</b>${temp.map((g) => `${g.unitId ? '🏢 ' : ''}${esc(g.userName)}（${esc(g.until ? `到 ${fmtTime(g.until)}` : '永久')}）`).join('、')}</p>
        <p class="text-xs text-slate-600">在「👤 依人員」可以收回或再開（🏢＝整個單位）。</p>` : ''}
      </div>
      <p id="perm-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      <div class="sticky bottom-0 -mx-5 px-5 py-3 bg-white border-t-2 border-slate-200 flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">${canEdit ? '取消' : '關閉'}</button>
        ${canEdit ? `<button type="button" onclick="App.savePermissionConfig('${esc(key)}')" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">儲存</button>` : ''}
      </div>
    </div>`;
}

/* ======================================================================
 * 👤 依人員：跟「🔐 資料權限 👤 依人員」同一種表 —— 一列一個人（依單位分組）、一欄一個權限
 *   每個單位上面一列「🏢 整個單位」（現在和以後在這個單位的人）：格子直接開／收回，單位名稱旁的 ＋ 一次改
 *   淡色 ✓＝層級給的（整層一起變）；深色 ✓＝另外開的（開給他，或開給整個單位；⏱＝有期限）
 *   點格子或人名＝改這個人
 * ====================================================================== */
const INPUT = 'min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';

/**
 * 某個人的權限：byRank 層級給的、byPeople 👤 指定給他的（直接選他，或選了他的單位、職稱）、
 * temp 另外開的（開給他、開給他整個單位；還在有效期間）；系統管理員全部
 */
export function personPerms(u, { rankPermissions = {}, org, grants = [] }) {
  if (u.role === 'admin') return { admin: true, byRank: PERMISSION_DEFS.map((p) => p.key), byPeople: [], temp: new Map() };
  const all = permissionsFor(u, rankPermissions, org);
  const byPeople = all.filter((k) => permModeOf(rankPermissions, k) === 'people');
  const byRank = all.filter((k) => !byPeople.includes(k));
  const temp = new Map();
  // 開給他本人的優先（可以只收回他的），再來是整個單位的
  grants.filter((g) => g.status === 'active' && grantAppliesTo(g, u)).sort((a, b) => (a.unitId ? 1 : 0) - (b.unitId ? 1 : 0))
    .forEach((g) => g.perms.forEach((k) => { if (!all.includes(k) && !temp.has(k)) temp.set(k, g); }));
  return { admin: false, byRank, byPeople, temp };
}
/** 👤 指定人員裡，是不是直接選了他（不是因為單位、職稱） */
const directlyListed = (rankPermissions, key, u) => permPeople(rankPermissions, key).includes(`user:${u.id}`);
/** 整個單位另外開著的：權限 → 那一筆 */
export function unitGrantsOf(unitId, grants = []) {
  const m = new Map();
  grants.filter((g) => g.status === 'active' && g.unitId === unitId).forEach((g) => g.perms.forEach((k) => { if (!m.has(k)) m.set(k, g); }));
  return m;
}
const untilShort = (g) => (g.until ? `到 ${fmtTime(g.until).slice(5, 16)}` : '永久');

/** 篩選列（搜尋時只重畫下面的表，打字不會中斷） */
export function permPeopleFilters({ users = [], units = [], f = {} }) {
  const unitOpts = units.filter((x) => x.active !== false && users.some((u) => u.active && u.unitId === x.id));
  const seg = (v, label) => `<button type="button" onclick="App.ppSet('group', '${esc(v)}')" aria-pressed="${(f.group || '') === v}"
    class="min-h-[44px] px-3 font-semibold whitespace-nowrap ${(f.group || '') === v ? 'bg-slate-800 text-white' : 'bg-white hover:bg-slate-100'}">${label}</button>`;
  return `
    <div id="pp-filters" class="flex flex-wrap items-center gap-2 mb-3">
      <label for="pp-q" class="sr-only">找人</label>
      <input id="pp-q" type="search" value="${esc(f.q || '')}" oninput="App.ppSet('q', this.value)" placeholder="🔍 姓名、職稱、單位" class="${INPUT} flex-1 min-w-[12rem]">
      ${unitOpts.length > 1 ? `
        <label for="pp-unit" class="sr-only">單位</label>
        <select id="pp-unit" onchange="App.ppSet('unitId', this.value)" class="${INPUT} max-w-full">
          <option value="">全部單位</option>
          ${unitOpts.map((x) => `<option value="${esc(x.id)}" ${f.unitId === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
        </select>` : ''}
      <div class="inline-flex flex-wrap rounded-xl border-2 border-slate-400 overflow-hidden" role="group" aria-label="顯示哪一類">
        ${seg('', '全部')}${byGroup(PERMISSION_DEFS).map((g) => seg(g.group, `${g.icon} ${esc(g.group)}`)).join('')}
      </div>
      <label class="inline-flex items-center gap-2 min-h-[44px] cursor-pointer">
        <input type="checkbox" class="w-6 h-6 accent-blue-700" ${f.all ? 'checked' : ''} onchange="App.ppSet('all', this.checked)"> 也列出沒有任何權限的人
      </label>
    </div>`;
}

/**
 * 表（電腦）＋卡片（手機）＋說明
 * @param {object} p.me 我 { id, role, unitId }；p.myPerms 我有的權限；p.canGrant 我有「臨時開權限」
 */
export function permPeopleBody({ rankPermissions = {}, org, users = [], grants = [], units = [], f = {}, canGrant = false, me = {}, myPerms = [], filter = {} }) {
  const groups = byGroup(PERMISSION_DEFS.filter((p) => !f.group || p.group === f.group));
  const cols = groups.flatMap((g) => g.list);
  const unitName = new Map(units.map((x) => [x.id, x.name]));
  const meta = (u) => [titleLabel(u), unitName.get(u.unitId)].filter(Boolean).join('・');
  const q = String(f.q || '').trim().toLowerCase();
  const admins = users.filter((u) => u.active && u.role === 'admin').length;
  const rows = users.filter((u) => u.active && u.role !== 'admin')
    .filter((u) => !f.unitId || u.unitId === f.unitId)
    .filter((u) => !q || `${u.name || ''} ${u.account || ''} ${meta(u)}`.toLowerCase().includes(q))
    .filter((u) => personHas(u, filter, { rankPermissions, org, grants })) // 🔍 上面的「找有這些權限的人」
    .map((u) => {
      const pp = personPerms(u, { rankPermissions, org, grants });
      const cells = cols.map((p) => {
        if (pp.byRank.includes(p.key)) return { v: 'R' };
        if (pp.byPeople.includes(p.key)) return { v: 'P' };
        const g = pp.temp.get(p.key);
        return g ? { v: g.unitId ? 'U' : 'G', g } : { v: '' };
      });
      return { u, cells, any: cells.some((c) => c.v) };
    });
  const hidden = rows.filter((r) => !(f.all || r.any)).length;
  const note = [
    admins ? `👑 系統管理員（${admins} 人）全部都有，不列出來。` : '',
    hidden ? `另外 ${hidden} 人沒有任何管理權限（一般同仁：可以申請、看自己的單），已隱藏；勾「也列出沒有任何權限的人」可以顯示。` : '',
  ].filter(Boolean).join(' ');
  const noteHtml = note ? `<p class="text-sm text-slate-600 mb-2">${note}</p>` : '';
  if (!rows.length) return `${noteHtml}<p class="rounded-xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">沒有符合的人。</p>`;

  // 依單位分組（照單位順序；沒有單位的放最後）。有單位的一律有「🏢 整個單位」那一列（裡面的人都被隱藏也在，才能開給整個單位）
  const order = new Map(units.map((x, i) => [x.id, i]));
  const ugroups = [];
  rows.forEach((r) => {
    const k = r.u.unitId && unitName.has(r.u.unitId) ? r.u.unitId : '';
    let gr = ugroups.find((x) => x.id === k);
    if (!gr) ugroups.push(gr = { id: k, name: unitName.get(k) || '（沒有單位）', rows: [], total: 0 });
    gr.total += 1;
    if (f.all || r.any) gr.rows.push(r);
  });
  ugroups.sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));

  const CELL = PERM_CELL;
  const mark = (c) => (c.v ? `<span class="inline-block min-w-[2.6rem] rounded-lg px-1.5 py-1 text-sm ${CELL[c.v]}">✓${c.v === 'U' ? '<span class="text-xs">🏢</span>' : c.v === 'P' ? '<span class="text-xs">👤</span>' : ''}${c.g?.until ? '<span class="text-xs">⏱</span>' : ''}</span>` : '');
  const pNames = { ...namesOf(users), ...orgNames(org) };
  const rankFrom = (k) => (rankPermissions[k] && org ? `${org.rankName(rankPermissions[k])}以上都有` : '');
  const why = (c, p, u) => (c.v === 'R' ? `層級給的：${rankFrom(p.key)}`
    : c.v === 'P' ? `👤 指定人員：${permPeople(rankPermissions, p.key).map((x) => slotLabel(x, pNames)).join('、')}`
    : c.v === 'G' ? `另外開給${u.name}的（${untilShort(c.g)}，${c.g.grantedByName} 開的）`
      : c.v === 'U' ? `開給整個${unitName.get(c.g.unitId) || ''}的（${untilShort(c.g)}，${c.g.grantedByName} 開的）` : '沒有');
  // 點格子＝改這個人的權限（打開「這個人有哪些功能」，那一列標出來）
  const td = (r, p, c) => `<td class="p-0.5 text-center">
      <button type="button" onclick="App.ppPerson('${esc(r.u.id)}', '${esc(p.key)}')" aria-label="${esc(`${r.u.name}・${p.short}：${why(c, p, r.u)}，點一下修改`)}"
        title="${esc(`${p.short}：${why(c, p, r.u)}（點一下修改）`)}"
        class="group w-full min-h-[40px] rounded-lg hover:ring-2 hover:ring-blue-500 focus-visible:ring-4 focus-visible:ring-blue-300">
        ${c.v ? mark(c) : '<span class="text-slate-400 group-hover:hidden" aria-hidden="true">·</span><span class="hidden group-hover:inline text-blue-700 font-bold" aria-hidden="true">＋</span>'}
      </button></td>`;
  // 🏢 整個單位那一列：格子直接改（跳出「開多久／收回」）
  const tdUnit = (gr, p, g) => `<td class="p-0.5 text-center bg-slate-50 border-t-2 border-slate-200">
      <button type="button" onclick="App.ppUnitCell('${esc(gr.id)}', '${esc(p.key)}', this)" aria-label="${esc(`整個${gr.name}・${p.short}：${g ? `開著（${untilShort(g)}），點一下修改` : '沒有，點一下開給整個單位'}`)}"
        title="${esc(`整個${gr.name}・${p.short}：${g ? `開著（${untilShort(g)}，${g.grantedByName} 開的）` : '按 ＋ 開給整個單位'}`)}"
        class="group w-full min-h-[40px] rounded-lg hover:ring-2 hover:ring-blue-500 focus-visible:ring-4 focus-visible:ring-blue-300">
        ${g ? mark({ v: 'G', g }) : '<span class="text-blue-300 font-bold group-hover:text-blue-700" aria-hidden="true">＋</span>'}
      </button></td>`;
  const unitHead = (gr) => (gr.id
    ? `<div class="flex items-center gap-1">
        <span class="flex-1 min-w-0 px-1 text-sm font-bold text-slate-700">🏢 ${esc(gr.name)}<span class="font-normal text-slate-600">（${gr.total} 人${gr.total > gr.rows.length ? `，${gr.total - gr.rows.length} 人沒有權限` : ''}）</span></span>
        <button type="button" onclick="App.ppUnit('${esc(gr.id)}')" title="修改整個${esc(gr.name)}的功能權限（現在和以後在這個單位的人）" aria-label="修改整個${esc(gr.name)}的功能權限"
          class="shrink-0 w-10 h-10 rounded-full border-2 border-blue-500 bg-white text-blue-700 text-xl font-bold hover:bg-blue-50">＋</button>
      </div>`
    : `<span class="inline-block px-2 py-1 text-sm font-bold text-slate-700">${esc(gr.name)}（${gr.rows.length} 人）</span>`);
  const colHead = (p) => `<th class="p-1 align-bottom font-semibold min-w-[4.5rem] w-[5rem]">
      <button type="button" onclick="App.permTap('${esc(p.key)}')" title="${esc(p.label)}（點一下看說明、改從哪一層開始有）" class="w-full min-h-[44px] rounded-lg px-1 text-sm leading-tight hover:bg-white hover:underline">${esc(p.short)}</button></th>`;
  const GROUP_HEAD = { 單據: 'bg-sky-50', 報表: 'bg-emerald-50', 庫存: 'bg-amber-50', 財產: 'bg-teal-50', 公告通知: 'bg-rose-50', 系統管理: 'bg-violet-50' };
  const nCols = 1 + cols.length;
  const table = `
    <div class="hidden md:block max-h-[75vh] overflow-auto rounded-2xl border-2 border-slate-200 bg-white" data-keep-scroll="perm-people">
      <table class="text-left border-separate border-spacing-0">
        <thead class="sticky top-0 z-20 bg-slate-100">
          <tr class="text-sm text-slate-700">
            <th class="sticky left-0 z-30 bg-slate-100 p-2 min-w-[12rem]" rowspan="2">人員</th>
            ${groups.map((g) => `<th colspan="${g.list.length}" class="p-1 pl-3 text-left whitespace-nowrap border-b border-l-2 border-slate-300 ${GROUP_HEAD[g.group] || 'bg-slate-50'}">${g.icon} ${esc(g.group)}（${g.list.length}）</th>`).join('')}
          </tr>
          <tr>${cols.map(colHead).join('')}</tr>
        </thead>
        <tbody>
          ${ugroups.map((gr) => { const ug = gr.id ? unitGrantsOf(gr.id, grants) : null; return `
            ${ug ? `<tr>
              <th class="sticky left-0 z-10 bg-slate-50 p-1 font-normal border-t-2 border-slate-200">${unitHead(gr)}</th>
              ${cols.map((p) => tdUnit(gr, p, ug.get(p.key))).join('')}
            </tr>` : `<tr><th colspan="${nCols}" class="bg-slate-50 border-t-2 border-slate-200 p-0 text-left"><span class="sticky left-0">${unitHead(gr)}</span></th></tr>`}
            ${gr.rows.map((r) => `
              <tr class="border-t border-slate-100 hover:bg-yellow-50">
                <th class="sticky left-0 z-10 bg-white p-1 font-normal border-t border-slate-100">
                  <button type="button" onclick="App.ppPerson('${esc(r.u.id)}')" title="修改 ${esc(r.u.name)} 的功能權限" class="w-full min-h-[44px] rounded-lg px-1 text-left hover:bg-blue-50">
                    <b>${esc(r.u.name || displayName(r.u))}</b> <span class="text-sm text-slate-600">${esc(titleLabel(r.u))}</span> <span class="text-sm text-blue-700" aria-hidden="true">✏️</span>
                  </button>
                </th>
                ${r.cells.map((c, i) => td(r, cols[i], c)).join('')}
              </tr>`).join('')}`; }).join('')}
        </tbody>
      </table>
    </div>`;
  const chip = (c, p) => `<span title="${esc(c.v === 'R' ? '層級給的' : c.v === 'P' ? '指定給他的' : c.v === 'U' ? '開給整個單位的' : '另外開給他的')}" class="inline-flex items-center gap-1 rounded-full px-2 py-1 text-sm ${CELL[c.v]}">${esc(styleOf(p).icon)} ${esc(p.short)}${c.v === 'U' ? ' 🏢' : c.v === 'P' ? ' 👤' : ''}${c.g?.until ? ' ⏱' : ''}</span>`;
  const cards = `
    <div class="md:hidden space-y-3">
      ${ugroups.map((gr) => { const ug = gr.id ? unitGrantsOf(gr.id, grants) : null; const u1 = ug ? cols.filter((p) => ug.has(p.key)).map((p) => chip({ v: 'G', g: ug.get(p.key) }, p)) : []; return `
        ${ug ? `<section class="rounded-2xl border-2 border-slate-300 bg-slate-50 p-3 space-y-1.5">
          <div class="flex items-start gap-2">
            <p class="flex-1"><b>🏢 ${esc(gr.name)}</b> <span class="text-sm text-slate-600">${gr.total} 人</span>${u1.length ? '<span class="block text-sm text-slate-600">整個單位都有：</span>' : ''}</p>
            <button type="button" onclick="App.ppUnit('${esc(gr.id)}')" aria-label="修改整個${esc(gr.name)}的功能權限" class="shrink-0 min-h-[44px] px-3 rounded-xl border-2 border-blue-500 bg-white font-bold text-blue-800">＋ 整個單位</button>
          </div>
          ${u1.length ? `<div class="flex flex-wrap gap-1.5">${u1.join('')}</div>` : ''}
        </section>` : `<h3 class="pt-1 font-bold text-slate-700">${esc(gr.name)}（${gr.rows.length} 人）</h3>`}
        ${gr.rows.map((r) => {
          const list = r.cells.map((c, i) => (c.v ? chip(c, cols[i]) : '')).filter(Boolean);
          return `<section class="rounded-2xl border-2 border-slate-200 bg-white p-3 space-y-1.5">
            <div class="flex items-start gap-2">
              <p class="flex-1"><b>${esc(r.u.name || displayName(r.u))}</b> <span class="text-sm text-slate-600">${esc(titleLabel(r.u))}</span></p>
              <button type="button" onclick="App.ppPerson('${esc(r.u.id)}')" class="shrink-0 min-h-[44px] px-3 rounded-xl border-2 border-blue-300 bg-white font-bold text-blue-800">✏️ 修改</button>
            </div>
            <div class="flex flex-wrap gap-1.5">${list.join('') || '<span class="text-slate-500">—</span>'}</div>
          </section>`;
        }).join('')}`; }).join('')}
    </div>`;
  const legend = `
    <p class="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-700">
      <span class="rounded-lg px-1.5 py-0.5 bg-blue-700 text-white font-bold">✓👤</span>指定人員
      <span class="rounded-lg px-1.5 py-0.5 bg-violet-600 text-white font-bold">✓</span>另外開的（⏱＝有期限、🏢＝開給整個單位）
      <span class="rounded-lg px-1.5 py-0.5 bg-violet-50 text-violet-900 border border-violet-200">✓ 淡色</span>層級給的（整層一起變：點上面的權限名稱改從哪一層開始有）
      <span class="w-full md:w-auto">✏️ <b>點格子或人名就可以改</b>這個人；<b>🏢 單位</b>那一列＝整個單位（現在和以後在這個單位的人都有）：按格子裡的 ＋ 直接開，按單位名稱旁的 ＋ 一次改全部。</span>
    </p>`;
  return `${noteHtml}${table}${cards}${legend}`;
}

export function permissionsPeopleView({ canEditOrg = false, ...p }) {
  return `
    <div id="perm-view">
      ${pageHead('people', canEditOrg)}
      <p class="text-slate-700 mb-3">每個人<b>有哪些功能權限</b>、是層級給的、指定給他的，還是另外開的。點上面的權限名稱可以設定誰可以用。看得到哪個倉庫、哪個業務的全部單據，在「🔐 資料權限」。</p>
      ${permFilterBar({ f: p.filter, users: p.users, ctx: { rankPermissions: p.rankPermissions, org: p.org, grants: p.grants }, mode: 'people' })}
      ${permPeopleFilters(p)}
      <div id="pp-people">${permPeopleBody(p)}</div>
    </div>`;
}

/* ---------- 視窗：這個人／整個單位有哪些功能（跟 🔐 資料權限的視窗同一種樣子） ---------- */
const modalHead = (title) => `
  <div class="flex items-center gap-3">
    <h2 class="flex-1 text-xl font-extrabold">${title}</h2>
    <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
  </div>`;
const modalFoot = (canSave) => `
  <p id="inv-err" class="hidden text-red-700 font-semibold whitespace-pre-line" role="alert"></p>
  <div class="flex gap-3">
    <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">${canSave ? '取消' : '關閉'}</button>
    ${canSave ? '<button type="submit" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">儲存</button>' : ''}
  </div>`;
const SEG = { off: 'peer-checked:bg-slate-700 peer-checked:text-white', on: 'peer-checked:bg-violet-600 peer-checked:text-white' };
/** 一列一個權限：不開／✓ 開；locked＝不能在這裡改（說明寫在 note） */
const permRow = ({ p, cur, focus, lockOff = false, lockOn = false, note = '', attr = 'data-pp-key' }) => {
  const name = `pp-${p.key}`;
  const seg = (value, label, locked) => `
    <label class="${locked ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'}">
      <input type="radio" name="${name}" value="${value}" ${cur === value ? 'checked' : ''} ${locked ? 'disabled' : ''} class="peer sr-only">
      <span class="inline-flex items-center min-h-[44px] px-3 font-semibold bg-white ${SEG[value]} peer-focus-visible:ring-4 peer-focus-visible:ring-blue-300">${label}</span>
    </label>`;
  return `
    <div ${attr}="${esc(p.key)}" data-orig="${cur}" class="rounded-xl border-2 p-2 flex flex-wrap items-center gap-2 ${focus === p.key ? 'border-blue-600 ring-4 ring-blue-200 bg-blue-50' : 'border-slate-200 bg-white'}">
      <p class="flex-1 min-w-[10rem] font-bold" title="${esc(p.label)}">${esc(p.short)}${note ? `<span class="block text-sm font-normal text-slate-600">${note}</span>` : ''}</p>
      <div class="inline-flex rounded-xl border-2 border-slate-300 overflow-hidden divide-x-2 divide-slate-300" role="radiogroup" aria-label="${esc(p.short)}">${seg('off', '不開', lockOff)}${seg('on', '✓ 開', lockOn)}</div>
    </div>`;
};
const rowsByGroup = (row) => byGroup(PERMISSION_DEFS).map((g) => `
  <section class="space-y-2"><h3 class="font-extrabold text-slate-700">${g.icon} ${esc(g.group)}</h3>${g.list.map(row).join('')}</section>`).join('');
const grantInfo = (g) => `${esc(grantUntilText(g))}・${esc(g.grantedByName)} 開的${g.reason ? `・原因：${esc(g.reason)}` : ''}`;
const canRevokeOf = ({ canGrant, me, myPerms }) => (g) => canGrant && (me.role === 'admin' || g.grantedBy === me.id || g.perms.every((k) => myPerms.includes(k)));
/** 新開的要開多久、原因（只有在可以開的時候） */
const durBlock = (def) => `
  <section class="rounded-xl border-2 border-blue-200 bg-blue-50/40 p-3 space-y-3">
    ${grantDurationFields(def, { legend: '這次新開的要開多久？' })}
    ${grantReasonField()}
  </section>`;

/**
 * 🔑 這個人有哪些功能：層級給的（不能只拿掉他一個）、整個單位的（在單位那一列改）、另外開給他的（可以收回）、沒有的（可以開）
 * @returns {string} <form id="inv-form">；每一列 data-pp-key＝權限、data-orig＝on／off
 */
export function permPersonModal({ user, rankPermissions = {}, org, grants = [], units = [], users = [], focus = '', canGrant = false, canEdit = false, me = {}, myPerms = [] }) {
  const pp = personPerms(user, { rankPermissions, org, grants });
  const unit = units.find((x) => x.id === user.unitId)?.name || '';
  const name = user.name || displayName(user);
  const rankId = org?.rankIdOf(user);
  const level = rankId ? `${org.rankName(rankId)}（第 ${org.levelOf(rankId)} 級）` : '沒有層級（職稱沒有對到層級）';
  const blocked = !canGrant ? '要開權限給別人，需要「臨時開權限」這個權限。'
    : user.id === me.id ? '不能開權限給自己，請其他有權限的人幫忙。' : user.active === false ? '這個帳號已停用。' : '';
  const canRevoke = canRevokeOf({ canGrant, me, myPerms });
  const names = { ...namesOf(users), ...orgNames(org) };
  /** 👤 指定人員的權限：開／關＝把他加進、拿出指定的人（永久；要有「管理人員帳號」）；因為單位、職稱才有的不能只拿掉他 */
  const peopleRow = (p) => {
    const has = pp.byPeople.includes(p.key);
    const direct = directlyListed(rankPermissions, p.key, user);
    const via = has && !direct ? permPeople(rankPermissions, p.key).filter((x) => x !== `user:${user.id}`).map((x) => slotLabel(x, names)).join('、') : '';
    const locked = !canEdit || user.active === false || (has && !direct);
    const note = has
      ? (direct ? '👤 指定給他的（永久，關掉＝從指定的人拿掉）' : `👤 因為指定了「${esc(via)}」才有（<button type="button" onclick="App.permTap('${esc(p.key)}')" class="font-semibold text-blue-800 underline">改指定的人</button>）`)
      : '👤 這個權限是「指定人員」：開＝把他加進指定的人（永久）';
    return permRow({ p, cur: has ? 'on' : 'off', focus, lockOff: locked, lockOn: locked, note: `${note}${!canEdit ? '（要有「管理人員帳號」才能改）' : ''}`, attr: 'data-pp-people' });
  };
  const row = (p) => {
    if (permModeOf(rankPermissions, p.key) === 'people') return peopleRow(p);
    if (pp.byRank.includes(p.key)) {
      return permRow({ p, cur: 'on', focus, lockOff: true, lockOn: true, note: `🪜 層級給的：${esc(rankPermissions[p.key] && org ? `${org.rankName(rankPermissions[p.key])}以上都有` : '')}（不能只拿掉他一個，<button type="button" onclick="App.permTap('${esc(p.key)}')" class="font-semibold text-blue-800 underline">改從哪一層開始有</button>）` });
    }
    const g = pp.temp.get(p.key);
    if (g?.unitId) return permRow({ p, cur: 'on', focus, lockOff: true, lockOn: true, note: `🏢 開給整個${esc(g.unitName || unit)}的：${grantInfo(g)}（在「🏢 ${esc(g.unitName || unit)}」那一列改）` });
    if (g) {
      const locked = !!blocked || !canRevoke(g);
      return permRow({ p, cur: 'on', focus, lockOff: locked, note: `⏱ 另外開給他的：${grantInfo(g)}${!blocked && locked ? '（你沒有這個權限，不能收回）' : ''}${g.perms.length > 1 ? `<span class="block">同一次開的還有：${esc(g.perms.filter((k) => k !== p.key).map((k) => PERMISSION_DEFS.find((d) => d.key === k)?.short || k).join('、'))}（只收回這一項，其他照舊）</span>` : ''}` });
    }
    const mine = myPerms.includes(p.key);
    return permRow({ p, cur: 'off', focus, lockOn: !!blocked || !mine, note: !blocked && !mine ? '你自己沒有這個權限，不能開給別人' : '' });
  };
  const has = PERMISSION_DEFS.filter((p) => pp.byRank.includes(p.key) || pp.byPeople.includes(p.key) || pp.temp.has(p.key)).length;
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(`🔑 ${esc(name)} 有哪些功能`)}
      <p class="text-slate-700 -mt-2">${esc([titleLabel(user), unit].filter(Boolean).join('・'))}・層級：<b>${esc(level)}</b>・有 <b>${has}</b> 項
        <button type="button" onclick="App.openPerson('${esc(user.id)}')" class="ml-1 min-h-[36px] font-semibold text-blue-800 underline">👤 他的完整資料 ↗</button></p>
      <p class="text-slate-700">只改<b>這個人</b>。${blocked ? `<span class="block mt-1 rounded-lg bg-amber-50 border-2 border-amber-300 px-2 py-1 text-amber-950">${esc(blocked)}${canEdit ? '（「👤 指定人員」的權限還是可以改）' : ''}</span>` : '層級給的、整個單位的不能在這裡拿掉（說明寫在那一列）；開「另外開的」權限要選開多久。'}</p>
      ${rowsByGroup(row)}
      ${blocked ? '' : durBlock('1d')}
      ${modalFoot(!blocked || canEdit)}
    </form>`;
}

/**
 * 🏢 整個單位有哪些功能（現在和以後在這個單位的人）
 * @returns {string} <form id="inv-form">；每一列 data-pp-key＝權限、data-orig＝on／off
 */
export function permUnitModal({ unit, users = [], grants = [], focus = '', canGrant = false, me = {}, myPerms = [] }) {
  const ug = unitGrantsOf(unit.id, grants);
  const n = users.filter((u) => u.active && !u.deleted && u.role !== 'admin' && u.unitId === unit.id).length;
  const blocked = !canGrant ? '要開權限給別人，需要「臨時開權限」這個權限。'
    : me.role !== 'admin' && me.unitId === unit.id ? `你也在${unit.name}，不能開給自己的單位，請其他有權限的人幫忙。` : '';
  const canRevoke = canRevokeOf({ canGrant, me, myPerms });
  const row = (p) => {
    const g = ug.get(p.key);
    if (g) {
      const locked = !!blocked || !canRevoke(g);
      return permRow({ p, cur: 'on', focus, lockOff: locked, note: `${grantInfo(g)}${!blocked && locked ? '（你沒有這個權限，不能收回）' : ''}${g.perms.length > 1 ? `<span class="block">同一次開的還有：${esc(g.perms.filter((k) => k !== p.key).map((k) => PERMISSION_DEFS.find((d) => d.key === k)?.short || k).join('、'))}（只收回這一項，其他照舊）</span>` : ''}` });
    }
    const mine = myPerms.includes(p.key);
    return permRow({ p, cur: 'off', focus, lockOn: !!blocked || !mine, note: !blocked && !mine ? '你自己沒有這個權限，不能開給別人' : '' });
  };
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(`🏢 整個${esc(unit.name)}有哪些功能`)}
      <p class="text-slate-700 -mt-2">開給<b>整個單位</b>＝現在和以後在${esc(unit.name)}的人都有（目前 ${n} 人），離開這個單位就沒有。每個人層級給的、另外開給他的不受影響。</p>
      ${blocked ? `<p class="rounded-lg bg-amber-50 border-2 border-amber-300 px-2 py-1 text-amber-950">${esc(blocked)}</p>` : ''}
      ${rowsByGroup(row)}
      ${blocked ? '' : durBlock('forever')}
      ${modalFoot(!blocked)}
    </form>`;
}

/* ======================================================================
 * 🗺️ 組織圖（功能權限）：跟「🗺️ 組織圖」同一個樣子 —— 列 = 層級（上面最高）、欄 = 單位，每個人一張小卡標出權限
 *   預設只看特殊的：👤 指定給他的、⏱ 另外開給他的、🏢 開給他整個單位的
 *   打開「顯示層級預設的權限」：每一層的左邊列出「從這一層開始有」的，人身上也列出層級給的（淡色）
 *   上面篩選：符合的人綠框、其他淡掉（或只顯示符合的）；點人＝改他的權限
 * ====================================================================== */
function permOrgView({ rankPermissions = {}, org, users = [], grants = [], units = [], canEditOrg = false, f = {}, showDefault = false, focusRank = '', ctx }) {
  const ranks = org?.ranks || [];
  const unitList = (org?.units?.length ? org.units : units).filter((x) => x.active !== false && !x.deleted);
  const active = users.filter((u) => u.active && !u.deleted);
  const admins = active.filter((u) => u.role === 'admin');
  const people = active.filter((u) => u.role !== 'admin');
  const fOn = permFilterOn(f);
  const rankOf = (u) => org?.rankIdOf(u) || '';
  const unitOf = (u) => (unitList.some((x) => x.id === u.unitId) ? u.unitId : '');
  const newAt = (rankId) => PERMISSION_DEFS.filter((d) => permModeOf(rankPermissions, d.key) === 'rank' && rankPermissions[d.key] === rankId);
  const below = (rankId) => PERMISSION_DEFS.filter((d) => permModeOf(rankPermissions, d.key) === 'rank' && org.levelOf(rankPermissions[d.key]) < org.levelOf(rankId) && org.levelOf(rankPermissions[d.key]) > 0).length;
  const order = new Map(PERMISSION_DEFS.map((d, i) => [d.key, i]));
  const chip = ({ k, v, g }) => {
    const p = defOf(k);
    if (!p) return '';
    const tip = v === 'R' ? '層級給的' : v === 'P' ? '指定給他的' : v === 'U' ? `開給整個${g?.unitName || '單位'}的` : `另外開給他的${g?.until ? `（到 ${fmtTime(g.until)}）` : ''}`;
    return `<span title="${esc(`${p.short}：${tip}`)}" class="inline-flex items-center rounded-md px-1.5 py-0.5 text-xs ${PERM_CELL[v]} ${v === 'R' ? 'border border-violet-200' : ''}">${esc(p.short)}${v === 'P' ? ' 👤' : v === 'U' ? ' 🏢' : ''}${g?.until ? ' ⏱' : ''}</span>`;
  };
  let shown = 0;
  const card = (u) => {
    const pp = personPerms(u, ctx);
    const hit = fOn && personHas(u, f, ctx);
    if (fOn && f.only && !hit) return '';
    shown += 1;
    const list = [
      ...pp.byPeople.map((k) => ({ k, v: 'P' })),
      ...[...pp.temp].map(([k, g]) => ({ k, v: g.unitId ? 'U' : 'G', g })),
      ...(showDefault ? pp.byRank.map((k) => ({ k, v: 'R' })) : []),
    ].sort((a, b) => order.get(a.k) - order.get(b.k));
    return `<button type="button" onclick="App.ppPerson('${esc(u.id)}')" title="改 ${esc(u.name)} 的功能權限"
      class="w-full text-left rounded-xl border-2 p-1.5 ${hit ? 'border-green-600 ring-4 ring-green-200 bg-green-50' : 'border-slate-300 bg-white'} ${fOn && !hit ? 'opacity-40' : ''} hover:border-blue-600 focus-visible:ring-4 focus-visible:ring-blue-300">
      <span class="block font-bold leading-snug">${hit ? '✅ ' : ''}${esc(u.name || displayName(u))} <span class="font-normal text-sm text-slate-600">${esc(titleLabel(u))}</span></span>
      ${list.length ? `<span class="mt-1 flex flex-wrap gap-1">${list.map(chip).join('')}</span>` : ''}
    </button>`;
  };
  const rows = [...ranks].reverse().map((r) => ({ id: r.id, name: r.name, level: org.levelOf(r.id) }));
  if (people.some((u) => !rankOf(u))) rows.push({ id: '', name: '（沒有層級）', level: 0 });
  const cols = [...unitList.filter((x) => people.some((u) => u.unitId === x.id)).map((x) => ({ id: x.id, name: x.name })),
    ...(people.some((u) => !unitOf(u)) ? [{ id: '', name: '（沒有單位）' }] : [])];
  const inCell = (rowId, colId) => people.filter((u) => rankOf(u) === rowId && unitOf(u) === colId);
  const rowHead = (r) => {
    const add = r.id ? newAt(r.id) : [];
    return `
      <span class="block text-sm font-semibold text-slate-500">${r.level ? `第 ${r.level} 級` : ''}</span>
      <span class="block font-extrabold">${esc(r.name)}</span>
      ${showDefault && r.id ? `<span class="mt-1 block text-xs font-semibold text-slate-600">這層開始有：</span>
        <span class="flex flex-wrap gap-1">${add.length ? add.map((d) => chip({ k: d.key, v: 'R' })).join('') : '<span class="text-xs text-slate-500">（沒有）</span>'}</span>
        ${below(r.id) ? `<span class="block text-xs text-slate-500 mt-0.5">＋ 下面各層的 ${below(r.id)} 項</span>` : ''}` : ''}`;
  };
  const table = `
    <div class="hidden md:block max-h-[75vh] overflow-auto rounded-2xl border-2 border-slate-200 bg-white" data-keep-scroll="perm-org">
      <table class="text-left border-separate border-spacing-0">
        <thead class="sticky top-0 z-20 bg-slate-100">
          <tr><th class="sticky left-0 z-30 bg-slate-100 p-2 min-w-[11rem] text-sm">層級 ＼ 單位</th>
            ${cols.map((c) => `<th class="p-2 min-w-[12rem] border-l-2 border-slate-200 text-sm font-extrabold">🏢 ${esc(c.name)}</th>`).join('')}</tr>
        </thead>
        <tbody>
          ${rows.map((r) => `
            <tr data-perm-rank="${esc(r.id)}" class="${focusRank && focusRank === r.id ? 'bg-amber-50' : ''}">
              <th class="sticky left-0 z-10 p-2 align-top font-normal border-t-2 border-slate-200 ${focusRank && focusRank === r.id ? 'bg-amber-100' : 'bg-slate-50'} shadow-[inset_-2px_0_0_rgb(var(--l-slate-300))]">${rowHead(r)}</th>
              ${cols.map((c) => `<td class="p-1.5 align-top border-t-2 border-l-2 border-slate-200"><div class="space-y-1">${inCell(r.id, c.id).map(card).join('')}</div></td>`).join('')}
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
  const tableHtml = table;
  const shownDesk = shown;
  const cards = `
    <div class="md:hidden space-y-3">
      ${rows.map((r) => {
        const groups = cols.map((c) => ({ c, list: inCell(r.id, c.id).map(card).filter(Boolean) })).filter((x) => x.list.length);
        return `<section data-perm-rank="${esc(r.id)}" class="rounded-2xl border-2 ${focusRank && focusRank === r.id ? 'border-amber-500' : 'border-slate-200'} bg-white p-2.5">
          <div class="rounded-xl bg-slate-50 p-2">${rowHead(r)}</div>
          ${groups.length ? groups.map((g) => `<p class="mt-2 text-sm font-bold text-slate-600">🏢 ${esc(g.c.name)}</p><div class="space-y-1">${g.list.join('')}</div>`).join('') : '<p class="mt-2 text-sm text-slate-500">（沒有人）</p>'}
        </section>`;
      }).join('')}
    </div>`;
  const nothing = fOn && f.only && !shownDesk ? '<p class="rounded-xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">沒有符合的人。</p>' : '';
  return `
    <div id="perm-view">
      ${pageHead('org', canEditOrg)}
      <p class="text-slate-700 mb-2">跟組織圖同一個樣子：<b>列＝層級、欄＝單位</b>，每個人標出他的權限。<b>點人</b>就可以改他的權限。</p>
      ${permFilterBar({ f, users, ctx, mode: 'org' })}
      <div class="mb-3 flex flex-wrap items-center gap-2">
        ${onOffSwitch(showDefault, `App.permShowDefault(${!showDefault})`, '顯示層級預設的權限')}
        <span class="text-sm text-slate-700">${showDefault ? '<b>全部列出</b>：層級給的（淡色）也列出來' : '<b>只看特殊的</b>：👤 指定給他的、另外開的；層級給的不列出來（打開開關就全部列出）'}</span>
      </div>
      ${admins.length ? `<p class="mb-2 rounded-xl bg-slate-800 text-white px-3 py-2 text-sm">👑 系統管理員（${admins.length} 人）全部都有：${esc(admins.map((u) => u.name || displayName(u)).join('、'))}</p>` : ''}
      ${nothing || `${tableHtml}${cards}`}
      <p class="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-700">
        <span class="rounded-md px-1.5 py-0.5 text-xs ${PERM_CELL.P}">權限 👤</span>指定給他的
        <span class="rounded-md px-1.5 py-0.5 text-xs ${PERM_CELL.G}">權限 ⏱</span>另外開的（🏢＝開給整個單位）
        <span class="rounded-md px-1.5 py-0.5 text-xs ${PERM_CELL.R} border border-violet-200">權限</span>層級給的（打開開關才列出）
      </p>
    </div>`;
}
