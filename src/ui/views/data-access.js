/**
 * 🔐 資料權限（需 access.manage）：哪些資料、哪些人看得到
 *   - 每個倉庫：誰可以管理、誰可以查看
 *   - 每個申請業務：誰可以申請（預設所有人；跟流程設定的「誰可以申請」是同一個）、誰可以查看「全部」單據（申請人、審核人、經手人本來就看得到自己相關的單）
 *   - 👤 依人員：每個人實際看得到什麼 —— 一張表：一列一個人、一欄一個倉庫／業務（東西再多也看得懂）
 *     上方切換「📦 依資料」／「👤 依人員」，會記住；依人員也可以直接改：點格子或人名 → 這個人看得到什麼；🏢 單位那一列 → 整個單位（格子直接改，單位名稱旁的 ＋ 一次改）
 */
import { pageHelp } from './page-help.js';
import { esc } from '../../shared/html.js';
import { displayName, titleLabel } from '../../domain/constants.js';
import { EVERYONE, namesOf, parseSlot, slotLabel, slotMatches } from '../../domain/assignees.js';
import { PERMISSION_DEFS, permissionsFor, permPeople } from '../../domain/permissions.js';
import { createAccess } from '../../core/access.js';
import { slotChips, accessPicker, START_BY_HINT } from './access-picker.js';
import { orgNames } from '../../domain/org.js';
import { addLink, jumpLink } from './links.js';

const BOX = 'bg-white rounded-2xl border-2 border-slate-200 p-4';
const BTN = 'min-h-[44px] px-3 rounded-xl border-2 font-semibold border-slate-400 hover:bg-slate-100 whitespace-nowrap';
const GLOBAL_PERMS = ['record.view_all', 'inventory.view', 'inventory.manage'];
/** 誰可以申請：'P'＝個別指定（人、單位、職稱…）、'P*'＝因為「所有人」、''＝不能申請 */
const applyLevel = (w, user, org) => {
  const s = w.start_by || [];
  if (s.some((x) => x !== EVERYONE && slotMatches(x, user, null, org))) return 'P';
  return s.includes(EVERYONE) ? 'P*' : '';
};

/** 上方切換：📦 依資料（每個倉庫、業務誰看得到）／👤 依人員（每個人看得到什麼） */
const modeSwitch = (mode) => {
  const seg = (m, label) => `<button type="button" onclick="App.daMode('${m}')" aria-pressed="${mode === m}"
    class="min-h-[44px] px-3 font-bold ${mode === m ? 'bg-slate-800 text-white' : 'bg-white hover:bg-slate-100'}">${label}</button>`;
  return `<div class="inline-flex rounded-xl border-2 border-slate-800 overflow-hidden" role="group" aria-label="顯示方式">${seg('data', '📦 依資料')}${seg('people', '👤 依人員')}</div>`;
};

export function dataAccessView({ warehouses = [], workflows = [], users = [], rankPermissions = {}, caps = {}, org = null, grants = [], units = [], mode = 'data', f = {} }) {
  const head = (text, more = '') => `
    <div class="flex flex-wrap items-center gap-2 mb-1">
      <h2 class="flex-1 text-xl font-extrabold">🔐 資料權限</h2>
      ${modeSwitch(mode)}
    </div>
    <div class="mb-1">${pageHelp(`data-access-${mode}`, text, more)}</div>`;
  if (mode === 'people') {
    return `${head('每個人<b>可以申請哪些業務、看得到哪些倉庫和業務的全部單據</b>。', '<p>點倉庫、業務的名稱可以直接設定。</p><p>自己申請、審核、處理過的單本來就看得到，這裡不列。</p>')}
      ${dataAccessPeopleFilters({ users, units, f })}
      <div id="da-people">${dataAccessPeopleBody({ warehouses, workflows, users, rankPermissions, org, grants, units, f })}</div>`;
  }
  const names = { ...namesOf(users), ...orgNames(org) };
  // 誰看得到：層級給的＋臨時開啟還沒到期的
  // 層級權限裡「全部」那幾項：從哪一層以上開始有
  // 👤 指定人員的權限：列出指定了誰
  const globalRoles = GLOBAL_PERMS.filter((p) => rankPermissions[p] || permPeople(rankPermissions, p).length)
    .map((p) => ({ label: permPeople(rankPermissions, p).length ? `👤 ${permPeople(rankPermissions, p).map((x) => slotLabel(x, names)).join('、')}` : `${org?.rankName(rankPermissions[p]) || '?'}以上`, perms: [p] }));
  const viewExtra = permPeople(rankPermissions, 'inventory.view').length ? permPeople(rankPermissions, 'inventory.view').map((x) => slotLabel(x, names)).join('、')
    : rankPermissions['inventory.view'] ? `${org?.rankName(rankPermissions['inventory.view']) || ''}以上` : '';
  const permLabel = (k) => ({ 'record.view_all': '全部業務的單據', 'inventory.view': '查看庫存（所有倉庫）', 'inventory.manage': '管理庫存（所有倉庫）' }[k]
    || PERMISSION_DEFS.find((p) => p.key === k)?.label || k);

  return `
    ${head('設定<b>誰可以申請、哪些資料哪些人看得到</b>。', '<p>申請人、審核人、處理人、被通知的人，本來就看得到自己相關的單，不用在這裡設定。</p><p>要看「某個人看得到什麼」，切到右上角「👤 依人員」。</p>')}

    <section class="${BOX} mb-4" aria-labelledby="h-da-wh">
      <h3 id="h-da-wh" class="font-extrabold text-lg mb-2">📦 倉庫</h3>
      ${warehouses.length ? `<ul class="divide-y divide-slate-200">
        ${warehouses.map((w) => `
          <li class="py-3 flex flex-wrap items-start gap-3">
            <span class="text-3xl" aria-hidden="true">${esc(w.icon)}</span>
            <div class="flex-1 min-w-[220px]">
              <p class="font-extrabold">${esc(w.name)}${w.active ? '' : ' <span class="rounded-md bg-slate-200 px-2 py-0.5 text-sm">已停用</span>'}</p>
              <p class="mt-1"><span class="font-semibold">可以管理：</span>${slotChips(w.managers, names, '（只有系統管理員）')}</p>
              <p class="mt-1"><span class="font-semibold">可以查看：</span>${slotChips(w.viewers, names, viewExtra ? '（另外指定的：沒有）' : '（只有管理的人）')}${viewExtra ? ` <span class="text-sm text-slate-600">＋ ${esc(viewExtra)}（🔑 查看庫存）</span>` : ''}</p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button onclick="App.openWarehouseAccess('${esc(w.id)}')" class="${BTN}">設定</button>
              ${w.canView ? jumpLink('前往倉庫', `App.jumpTo('inventory', { warehouseId: '${esc(w.id)}' })`) : ''}
            </div>
          </li>`).join('')}
      </ul>` : `<p class="text-slate-600">還沒有倉庫。</p>`}
      ${caps.addWarehouse ? `<div class="mt-2">${addLink('新增倉庫', 'App.openWarehouseForm()')}</div>` : ''}
    </section>

    <section class="${BOX} mb-4" aria-labelledby="h-da-wf">
      <h3 id="h-da-wf" class="font-extrabold text-lg mb-2">📋 申請業務：誰可以申請、誰看得到全部單據</h3>
      <ul class="divide-y divide-slate-200">
        ${workflows.map((w) => `
          <li class="py-3 flex flex-wrap items-start gap-3">
            <span class="text-3xl" aria-hidden="true">${esc(w.icon)}</span>
            <div class="flex-1 min-w-[220px]">
              <p class="font-extrabold">${esc(w.name)}${w.active ? '' : ' <span class="rounded-md bg-slate-200 px-2 py-0.5 text-sm">已停用</span>'}</p>
              <p class="mt-1"><span class="font-semibold">可以申請：</span>${slotChips(w.start_by || [], names, '（只有系統管理員）')}</p>
              <p class="mt-1"><span class="font-semibold">可以查看全部單據：</span>${slotChips(w.viewers || [], names, '（只有相關的人）')}</p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button onclick="App.openWorkflowViewers('${esc(w.id)}')" class="${BTN}">設定</button>
              ${caps.editWorkflows ? jumpLink('編輯流程', `App.openWorkflowEditor('${esc(w.id)}')`) : ''}
            </div>
          </li>`).join('')}
      </ul>
    </section>

    <section class="${BOX} mb-4" aria-labelledby="h-da-role">
      <h3 id="h-da-role" class="font-extrabold text-lg mb-1">🌐 看得到「全部」的權限</h3>
      <div class="mb-2 flex flex-wrap items-center gap-2"><p class="flex-1 min-w-[200px] text-slate-700">系統管理員，以及下面這些層級以上的人，不管上面怎麼設定都看得到全部。要調整請到「🔑 功能權限」。</p>${caps.editUsers ? jumpLink('前往權限', "App.go('permissions')") : ''}</div>
      <ul class="space-y-1">
        <li><b>系統管理員</b>：全部</li>
        ${globalRoles.map((r) => `<li><b>${esc(r.label)}</b>：${r.perms.map((p) => esc(permLabel(p))).join('、')}</li>`).join('')}
      </ul>
    </section>`;
}

/* ======================================================================
 * 👤 依人員：一列一個人、一欄一個倉庫／業務
 * ====================================================================== */
const INPUT = 'min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';

/** 篩選列（搜尋時只重畫下面的表，打字不會中斷） */
export function dataAccessPeopleFilters({ users = [], units = [], f = {} }) {
  const unitOpts = units.filter((x) => x.active !== false && users.some((u) => u.active && u.unitId === x.id));
  const seg = (v, label) => `<button type="button" onclick="App.daSet('show', '${v}')" aria-pressed="${(f.show || 'all') === v}"
    class="min-h-[44px] px-3 font-semibold ${(f.show || 'all') === v ? 'bg-slate-800 text-white' : 'bg-white hover:bg-slate-100'}">${label}</button>`;
  return `
    <div id="da-filters" class="flex flex-wrap items-center gap-2 mb-3">
      <label for="da-q" class="sr-only">找人</label>
      <input id="da-q" type="search" value="${esc(f.q || '')}" oninput="App.daSet('q', this.value)" placeholder="🔍 姓名、職稱、單位" class="${INPUT} flex-1 min-w-[12rem]">
      ${unitOpts.length > 1 ? `
        <label for="da-unit" class="sr-only">單位</label>
        <select id="da-unit" onchange="App.daSet('unitId', this.value)" class="${INPUT} max-w-full">
          <option value="">全部單位</option>
          ${unitOpts.map((x) => `<option value="${esc(x.id)}" ${f.unitId === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
        </select>` : ''}
      <div class="inline-flex rounded-xl border-2 border-slate-400 overflow-hidden" role="group" aria-label="顯示哪些欄">${seg('all', '全部')}${seg('ap', '📝 申請')}${seg('wh', '📦 倉庫')}${seg('wf', '📋 業務')}</div>
      <label class="inline-flex items-center gap-2 min-h-[44px] cursor-pointer">
        <input type="checkbox" class="w-6 h-6 accent-blue-700" ${f.all ? 'checked' : ''} onchange="App.daSet('all', this.checked)"> 也列出什麼都不能申請、看不到的人
      </label>
    </div>`;
}

/**
 * 每個人看得到什麼：倉庫（管理／查看）、業務（看得到全部單據）
 * 「全部」來自 🔑 功能權限（查看庫存、管理庫存、看全部單據）的格子用淡色，直接指定的比較顯眼
 */
export function dataAccessPeopleBody({ warehouses = [], workflows = [], users = [], rankPermissions = {}, org = null, grants = [], units = [], f = {} }) {
  const access = createAccess((u) => permissionsFor(u, rankPermissions, org, grants), (id) => workflows.find((w) => w.id === id) || null, org);
  const show = f.show || 'all';
  const aps = (show === 'all' || show === 'ap' ? workflows.filter((w) => w.active !== false) : []);
  const whs = (show === 'all' || show === 'wh' ? warehouses.filter((w) => w.active !== false) : []);
  const wfs = (show === 'all' || show === 'wf' ? workflows.filter((w) => w.active !== false) : []);
  const unitName = new Map(units.map((x) => [x.id, x.name]));
  const meta = (u) => [titleLabel(u), unitName.get(u.unitId)].filter(Boolean).join('・');
  const q = String(f.q || '').trim().toLowerCase();
  const rows = users.filter((u) => u.active && u.role !== 'admin')
    .filter((u) => !f.unitId || u.unitId === f.unitId)
    .filter((u) => !q || `${u.name || ''} ${u.account || ''} ${meta(u)}`.toLowerCase().includes(q))
    .map((u) => {
      const perms = permissionsFor(u, rankPermissions, org, grants);
      const g = { view: perms.includes('inventory.view'), manage: perms.includes('inventory.manage'), rec: perms.includes('record.view_all') };
      const wh = whs.map((w) => (access.canManageWarehouse(u, w) ? (g.manage ? 'M*' : 'M') : access.canViewWarehouse(u, w) ? (g.view ? 'V*' : 'V') : ''));
      const wf = wfs.map((w) => (access.canViewAllOf(u, w.id) ? (g.rec ? 'A*' : 'A') : ''));
      const ap = aps.map((w) => applyLevel(w, u, org));
      return { u, g, ap, wh, wf, any: [...ap, ...wh, ...wf].some(Boolean) };
    });
  const shown = rows.filter((r) => f.all || r.any);
  const hidden = rows.length - shown.length;
  const note = hidden ? `<p class="text-sm text-slate-600 mb-2">另外 ${hidden} 人什麼都不能申請、也看不到（只看得到自己相關的單），已隱藏；勾「也列出什麼都不能申請、看不到的人」可以顯示。</p>` : '';
  if (!rows.length) return `${note}<p class="rounded-xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">沒有符合的人。</p>`;

  // 依單位分組（照單位順序；沒有單位的放最後）。有單位的一律有「🏢 整個單位」那一列（裡面的人都被隱藏也在，才能開給整個單位）
  const order = new Map(units.map((x, i) => [x.id, i]));
  const groups = [];
  rows.forEach((r) => {
    const k = r.u.unitId && unitName.has(r.u.unitId) ? r.u.unitId : '';
    let gr = groups.find((x) => x.id === k);
    if (!gr) groups.push(gr = { id: k, name: unitName.get(k) || '（沒有單位）', rows: [], total: 0 });
    gr.total += 1;
    if (f.all || r.any) gr.rows.push(r);
  });
  groups.sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
  // 整個單位（unit:<id>）直接被設定的格子
  const unitCells = (id) => {
    const slot = `unit:${id}`;
    return {
      ap: aps.map((w) => ((w.start_by || []).includes(slot) ? 'P' : (w.start_by || []).includes(EVERYONE) ? 'P*' : '')),
      wh: whs.map((w) => ((w.managers || []).includes(slot) ? 'M' : (w.viewers || []).includes(slot) ? 'V' : '')),
      wf: wfs.map((w) => ((w.viewers || []).includes(slot) ? 'A' : '')),
    };
  };

  const CELL = {
    P: ['申請', 'bg-teal-700 text-white font-bold'], 'P*': ['申請', 'bg-teal-50 text-teal-900'],
    M: ['管理', 'bg-green-700 text-white font-bold'], 'M*': ['管理', 'bg-green-100 text-green-900'],
    V: ['查看', 'bg-sky-600 text-white font-bold'], 'V*': ['查看', 'bg-sky-50 text-sky-900'],
    A: ['✓', 'bg-violet-600 text-white font-bold'], 'A*': ['✓', 'bg-violet-50 text-violet-900'],
  };
  const why = { P: '被指定可以申請這個業務', 'P*': '這個業務開放所有人申請', 'M*': '因為 🔑「管理庫存」：所有倉庫', 'V*': '因為 🔑「查看庫存」：所有倉庫', 'A*': '因為 🔑「看全部單據」：所有業務', M: '在這個倉庫被設為「可以管理」', V: '在這個倉庫被設為「可以查看」', A: '在這個業務被設為「可以查看全部單據」' };
  // 點格子＝改這個人對這個倉庫／業務的權限（打開「這個人看得到什麼」，那一列標出來）
  const td = (r, key, v, label) => `<td class="p-0.5 text-center">
      <button type="button" onclick="App.daPerson('${esc(r.u.id)}', '${esc(key)}')" aria-label="${esc(`${r.u.name}・${label}：${v ? CELL[v][0] : '沒有'}，點一下修改`)}"
        title="${esc(`${label}：${v ? why[v] : '看不到'}（點一下修改）`)}"
        class="group w-full min-h-[40px] rounded-lg hover:ring-2 hover:ring-blue-500 focus-visible:ring-4 focus-visible:ring-blue-300">
        ${v ? `<span class="inline-block min-w-[3.2rem] rounded-lg px-1.5 py-1 text-sm ${CELL[v][1]}">${CELL[v][0]}</span>`
          : '<span class="text-slate-400 group-hover:hidden" aria-hidden="true">·</span><span class="hidden group-hover:inline text-blue-700 font-bold" aria-hidden="true">＋</span>'}
      </button></td>`;
  const tdUnit = (gr, key, v, label) => `<td class="p-0.5 text-center bg-slate-50 border-t-2 border-slate-200">
      <button type="button" onclick="App.daUnitCell('${esc(gr.id)}', '${esc(key)}', this)" aria-label="${esc(`整個${gr.name}・${label}：${v ? CELL[v][0] : '沒有'}，點一下${v ? '修改' : '開給整個單位'}`)}"
        title="${esc(`整個${gr.name}・${label}：${v === 'P*' ? '所有人都可以申請（點一下修改）' : v ? `${CELL[v][0]}（點一下修改）` : '按 ＋ 開給整個單位'}`)}"
        class="group w-full min-h-[40px] rounded-lg hover:ring-2 hover:ring-blue-500 focus-visible:ring-4 focus-visible:ring-blue-300">
        ${v ? `<span class="inline-block min-w-[3.2rem] rounded-lg px-1.5 py-1 text-sm ${CELL[v][1]}">${CELL[v][0]}</span>`
          : '<span class="text-blue-300 font-bold group-hover:text-blue-700" aria-hidden="true">＋</span>'}
      </button></td>`;
  const unitHead = (gr) => (gr.id
    ? `<div class="flex items-center gap-1">
        <span class="flex-1 min-w-0 px-1 text-sm font-bold text-slate-700">🏢 ${esc(gr.name)}<span class="font-normal text-slate-600">（${gr.total} 人${gr.total > gr.rows.length ? `，${gr.total - gr.rows.length} 人還看不到` : ''}）</span></span>
        <button type="button" onclick="App.daUnit('${esc(gr.id)}')" title="修改整個${esc(gr.name)}的權限（現在和以後在這個單位的人）" aria-label="修改整個${esc(gr.name)}的權限"
          class="shrink-0 w-10 h-10 rounded-full border-2 border-blue-500 bg-white text-blue-700 text-xl font-bold hover:bg-blue-50">＋</button>
      </div>`
    : `<span class="inline-block px-2 py-1 text-sm font-bold text-slate-700">${esc(gr.name)}（${gr.rows.length} 人）</span>`);
  const badges = (g) => [g.manage && '🌐 管理所有倉庫', !g.manage && g.view && '🌐 查看所有倉庫', g.rec && '🌐 看全部業務的單']
    .filter(Boolean).map((t) => `<span class="inline-block rounded bg-amber-100 px-1 text-xs font-semibold text-amber-900">${t}</span>`).join(' ');
  const colHead = (x, onclick) => `<th class="p-1 align-bottom font-semibold min-w-[5rem] w-[5.5rem]">
      <button type="button" onclick="${onclick}" title="設定「${esc(x.name)}」誰看得到" class="w-full min-h-[44px] rounded-lg px-1 text-sm leading-tight hover:bg-white hover:underline">
        <span class="block text-lg" aria-hidden="true">${esc(x.icon || '📦')}</span>${esc(x.name)}</button></th>`;
  const nCols = 1 + aps.length + whs.length + wfs.length;
  const table = `
    <div class="hidden md:block max-h-[75vh] overflow-auto rounded-2xl border-2 border-slate-200 bg-white" data-keep-scroll="data-access">
      <table class="text-left border-separate border-spacing-0">
        <thead class="sticky top-0 z-20 bg-slate-100">
          <tr class="text-sm text-slate-700">
            <th class="sticky left-0 z-30 bg-slate-100 p-2 min-w-[12rem]" rowspan="2">人員</th>
            ${aps.length ? `<th colspan="${aps.length}" class="p-1 pl-3 text-left border-b border-l-2 border-slate-300 bg-teal-50">📝 可以申請的業務（${aps.length}）</th>` : ''}
            ${whs.length ? `<th colspan="${whs.length}" class="p-1 pl-3 text-left border-b border-l-2 border-slate-300 bg-sky-50">📦 倉庫（${whs.length}）</th>` : ''}
            ${wfs.length ? `<th colspan="${wfs.length}" class="p-1 pl-3 text-left border-b border-l-2 border-slate-300 bg-violet-50">📋 看得到全部單據的業務（${wfs.length}）</th>` : ''}
          </tr>
          <tr>
            ${aps.map((w) => colHead(w, `App.openWorkflowViewers('${esc(w.id)}')`)).join('')}
            ${whs.map((w) => colHead(w, `App.openWarehouseAccess('${esc(w.id)}')`)).join('')}
            ${wfs.map((w) => colHead(w, `App.openWorkflowViewers('${esc(w.id)}')`)).join('')}
          </tr>
        </thead>
        <tbody>
          ${groups.map((gr) => { const uc = gr.id ? unitCells(gr.id) : null; return `
            ${uc ? `<tr>
              <th class="sticky left-0 z-10 bg-slate-50 p-1 font-normal border-t-2 border-slate-200">${unitHead(gr)}</th>
              ${uc.ap.map((v, i) => tdUnit(gr, `ap:${aps[i].id}`, v, `申請${aps[i].name}`)).join('')}
              ${uc.wh.map((v, i) => tdUnit(gr, `wh:${whs[i].id}`, v, whs[i].name)).join('')}
              ${uc.wf.map((v, i) => tdUnit(gr, `wf:${wfs[i].id}`, v, wfs[i].name)).join('')}
            </tr>` : `<tr><th colspan="${nCols}" class="bg-slate-50 border-t-2 border-slate-200 p-0 text-left"><span class="sticky left-0">${unitHead(gr)}</span></th></tr>`}
            ${gr.rows.map((r) => `
              <tr class="border-t border-slate-100 hover:bg-yellow-50">
                <th class="sticky left-0 z-10 bg-white p-1 font-normal border-t border-slate-100">
                  <button type="button" onclick="App.daPerson('${esc(r.u.id)}')" title="修改 ${esc(r.u.name)} 看得到什麼" class="w-full min-h-[44px] rounded-lg px-1 text-left hover:bg-blue-50">
                    <b>${esc(r.u.name || displayName(r.u))}</b> <span class="text-sm text-slate-600">${esc(titleLabel(r.u))}</span> <span class="text-sm text-blue-700" aria-hidden="true">✏️</span>
                    ${badges(r.g) ? `<span class="block">${badges(r.g)}</span>` : ''}
                  </button>
                </th>
                ${r.ap.map((v, i) => td(r, `ap:${aps[i].id}`, v, `申請${aps[i].name}`)).join('')}
                ${r.wh.map((v, i) => td(r, `wh:${whs[i].id}`, v, whs[i].name)).join('')}
                ${r.wf.map((v, i) => td(r, `wf:${wfs[i].id}`, v, wfs[i].name)).join('')}
              </tr>`).join('')}`; }).join('')}
        </tbody>
      </table>
    </div>`;
  const chip = (v, x) => `<span title="${esc(why[v])}" class="inline-flex items-center gap-1 rounded-full px-2 py-1 text-sm ${CELL[v][1]}">${esc(x.icon || '📦')} ${esc(x.name)}${'AP'.includes(v[0]) ? '' : `・${CELL[v][0]}`}</span>`;
  const cards = `
    <div class="md:hidden space-y-3">
      ${groups.map((gr) => { const uc = gr.id ? unitCells(gr.id) : null; const u1 = uc ? [...uc.ap.map((v, i) => (v === 'P' ? chip(v, aps[i]) : '')), ...uc.wh.map((v, i) => (v ? chip(v, whs[i]) : '')), ...uc.wf.map((v, i) => (v ? chip(v, wfs[i]) : ''))].filter(Boolean) : []; return `
        ${uc ? `<section class="rounded-2xl border-2 border-slate-300 bg-slate-50 p-3 space-y-1.5">
          <div class="flex items-start gap-2">
            <p class="flex-1"><b>🏢 ${esc(gr.name)}</b> <span class="text-sm text-slate-600">${gr.total} 人</span>${u1.length ? '<span class="block text-sm text-slate-600">整個單位看得到：</span>' : ''}</p>
            <button type="button" onclick="App.daUnit('${esc(gr.id)}')" aria-label="修改整個${esc(gr.name)}的權限" class="shrink-0 min-h-[44px] px-3 rounded-xl border-2 border-blue-500 bg-white font-bold text-blue-800">＋ 整個單位</button>
          </div>
          ${u1.length ? `<div class="flex flex-wrap gap-1.5">${u1.join('')}</div>` : ''}
        </section>` : `<h3 class="pt-1 font-bold text-slate-700">${esc(gr.name)}（${gr.rows.length} 人）</h3>`}
        ${gr.rows.map((r) => {
          const w0 = r.ap.map((v, i) => (v ? chip(v, aps[i]) : '')).filter(Boolean);
          const w1 = r.wh.map((v, i) => (v ? chip(v, whs[i]) : '')).filter(Boolean);
          const w2 = r.wf.map((v, i) => (v ? chip(v, wfs[i]) : '')).filter(Boolean);
          return `<section class="rounded-2xl border-2 border-slate-200 bg-white p-3 space-y-1.5">
            <div class="flex items-start gap-2">
              <p class="flex-1"><b>${esc(r.u.name || displayName(r.u))}</b> <span class="text-sm text-slate-600">${esc(titleLabel(r.u))}</span> ${badges(r.g)}</p>
              <button type="button" onclick="App.daPerson('${esc(r.u.id)}')" class="shrink-0 min-h-[44px] px-3 rounded-xl border-2 border-blue-300 bg-white font-bold text-blue-800">✏️ 修改</button>
            </div>
            ${aps.length ? `<p class="text-sm font-semibold text-slate-600">📝 可以申請</p><div class="flex flex-wrap gap-1.5">${w0.join('') || '<span class="text-slate-500">—</span>'}</div>` : ''}
            ${whs.length ? `<p class="text-sm font-semibold text-slate-600">📦 倉庫</p><div class="flex flex-wrap gap-1.5">${w1.join('') || '<span class="text-slate-500">—</span>'}</div>` : ''}
            ${wfs.length ? `<p class="text-sm font-semibold text-slate-600">📋 看得到全部單據的業務</p><div class="flex flex-wrap gap-1.5">${w2.join('') || '<span class="text-slate-500">—</span>'}</div>` : ''}
          </section>`;
        }).join('')}`; }).join('')}
    </div>`;
  const legend = `
    <p class="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-700">
      <span class="rounded-lg px-1.5 py-0.5 bg-teal-700 text-white font-bold">申請</span>被指定可以申請
      <span class="rounded-lg px-1.5 py-0.5 bg-teal-50 text-teal-900 border border-teal-200">申請</span>開放所有人申請（預設）
      <span class="rounded-lg px-1.5 py-0.5 bg-green-700 text-white font-bold">管理</span>進貨、盤點、品項
      <span class="rounded-lg px-1.5 py-0.5 bg-sky-600 text-white font-bold">查看</span>看數量、進出紀錄
      <span class="rounded-lg px-1.5 py-0.5 bg-violet-600 text-white font-bold">✓</span>看得到這個業務的全部單據
      <span class="rounded-lg px-1.5 py-0.5 bg-sky-50 text-sky-900 border border-sky-200">淡色</span>不是個別設定的：倉庫、單據是 🔑 功能權限給的「全部」，申請是「所有人」
      <span class="w-full md:w-auto">✏️ <b>點格子或人名就可以改</b>這個人看得到什麼；<b>🏢 單位</b>那一列＝整個單位（現在和以後在這個單位的人都看得到）：按格子裡的 ＋ 直接開，按單位名稱旁的 ＋ 一次改全部。</span>
    </p>`;
  return `${note}${table}${cards}${legend}`;
}

const modalHead = (title) => `
  <div class="flex items-center gap-3">
    <h2 class="flex-1 text-xl font-extrabold">${title}</h2>
    <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
  </div>`;
const modalFoot = `
  <p id="inv-err" class="hidden text-red-700 font-semibold whitespace-pre-line" role="alert"></p>
  <div class="flex gap-3">
    <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
    <button type="submit" class="flex-[2] min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">儲存</button>
  </div>`;

/** 倉庫：誰可以管理、誰可以查看 */
export function warehouseAccessModal(wh, users, org = null) {
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(`${esc(wh.icon)} ${esc(wh.name)}：誰能管理／查看`)}
      ${accessPicker('wh-managers', wh.managers || [], { users, org, legend: '誰可以管理', hint: '進貨、盤點、品項與圖片；流程中的「倉庫管理人員」就是他們，低於最低庫存時也會收到通知。' })}
      ${accessPicker('wh-viewers', wh.viewers || [], { users, org, legend: '誰可以查看', hint: '只能看數量與進出紀錄。可以管理的人本來就看得到。', allowEveryone: true })}
      ${modalFoot}
    </form>`;
}

/** 業務：誰可以申請、誰可以查看全部單據 */
export function workflowViewersModal(wf, users, org = null) {
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(`${esc(wf.icon)} ${esc(wf.name)}：誰可以申請、查看`)}
      ${accessPicker('wf-start', wf.start_by || [], { users, org, legend: '📝 誰可以申請', hint: START_BY_HINT, allowEveryone: true })}
      <p class="text-slate-700">申請人、審核人、處理人、被通知的人本來就看得到自己相關的單；下面設定的是「看得到這個業務所有單據」的人（例如督導、稽核）。</p>
      ${accessPicker('wf-viewers', wf.viewers || [], { users, org, legend: '👀 可以查看全部單據', allowEveryone: true })}
      ${modalFoot}
    </form>`;
}

/* ======================================================================
 * 👤 依人員 → 改「這個人」看得到什麼（點格子或人名打開；focus＝點的那一格，標出來）
 * ====================================================================== */
const LEVEL_STYLE = {
  none: 'peer-checked:bg-slate-700 peer-checked:text-white',
  view: 'peer-checked:bg-sky-600 peer-checked:text-white',
  manage: 'peer-checked:bg-green-700 peer-checked:text-white',
  all: 'peer-checked:bg-violet-600 peer-checked:text-white',
  apply: 'peer-checked:bg-teal-700 peer-checked:text-white',
};

/**
 * @param {object} p
 * @param {object} p.user 這個人
 * @param {string} [p.focus] 'wh:<id>' 或 'wf:<id>'
 * @returns {string} 表單（<form id="inv-form">），每一列 data-da-key＝哪個倉庫／業務、data-orig＝原本的
 */
export function dataAccessPersonModal({ user, warehouses = [], workflows = [], users = [], rankPermissions = {}, org = null, grants = [], units = [], focus = '' }) {
  const perms = permissionsFor(user, rankPermissions, org, grants);
  const g = { view: perms.includes('inventory.view'), manage: perms.includes('inventory.manage'), rec: perms.includes('record.view_all') };
  const names = { ...namesOf(users), ...orgNames(org) };
  const has = (slots) => (slots || []).some((s) => slotMatches(s, user, null, org));
  const via = (slots) => (slots || []).filter((s) => parseSlot(s).kind !== 'user' && slotMatches(s, user, null, org)).map((s) => slotLabel(s, names));
  const unit = units.find((x) => x.id === user.unitId)?.name;
  const whs = warehouses.filter((w) => w.active !== false);
  const wfs = workflows.filter((w) => w.active !== false);

  const seg = (name, value, label, cur, locked) => `
    <label class="${locked ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'}">
      <input type="radio" name="${name}" value="${value}" ${cur === value ? 'checked' : ''} ${locked ? 'disabled' : ''} class="peer sr-only">
      <span class="inline-flex items-center min-h-[44px] px-3 font-semibold bg-white ${LEVEL_STYLE[value]} peer-focus-visible:ring-4 peer-focus-visible:ring-blue-300">${label}</span>
    </label>`;
  const row = (key, icon, name, cur, segs, note) => `
    <div data-da-key="${esc(key)}" data-orig="${cur}" class="rounded-xl border-2 p-2 flex flex-wrap items-center gap-2 ${focus === key ? 'border-blue-600 ring-4 ring-blue-200 bg-blue-50' : 'border-slate-200 bg-white'}">
      <p class="flex-1 min-w-[9rem] font-bold">${esc(icon || '📦')} ${esc(name)}${note ? `<span class="block text-sm font-normal text-slate-600">${note}</span>` : ''}</p>
      <div class="inline-flex flex-wrap rounded-xl border-2 border-slate-300 overflow-hidden divide-x-2 divide-slate-300" role="radiogroup" aria-label="${esc(name)}">${segs}</div>
    </div>`;

  const whRows = whs.map((w) => {
    const m = g.manage || has(w.managers);
    const v = g.view || has(w.viewers);
    const cur = m ? 'manage' : v ? 'view' : 'none';
    const note = g.manage ? '🌐 因為 🔑「管理庫存」：所有倉庫都能管理'
      : [g.view && '🌐 因為 🔑「查看庫存」：所有倉庫都看得到',
        via(w.managers).length && `跟著 ${esc(via(w.managers).join('、'))} 可以管理`,
        via(w.viewers).length && `跟著 ${esc(via(w.viewers).join('、'))} 可以查看`].filter(Boolean).join('；');
    const name = `da-wh-${w.id}`;
    return row(`wh:${w.id}`, w.icon, w.name, cur,
      seg(name, 'none', '不能看', cur, g.manage || g.view) + seg(name, 'view', '👀 查看', cur, g.manage) + seg(name, 'manage', '🛠 管理', cur, false), note);
  }).join('');
  const wfRows = wfs.map((w) => {
    const cur = g.rec || has(w.viewers) ? 'all' : 'none';
    const note = g.rec ? '🌐 因為 🔑「看全部單據」：所有業務都看得到' : via(w.viewers).length ? `跟著 ${esc(via(w.viewers).join('、'))}` : '';
    const name = `da-wf-${w.id}`;
    return row(`wf:${w.id}`, w.icon, w.name, cur, seg(name, 'none', '只看自己相關的', cur, g.rec) + seg(name, 'all', '✓ 看全部單據', cur, false), note);
  }).join('');
  const apRows = wfs.map((w) => {
    const lv = applyLevel(w, user, org);
    const cur = lv ? 'apply' : 'none';
    const note = lv === 'P*' ? '開放所有人申請' : via(w.start_by).length ? `跟著 ${esc(via(w.start_by).join('、'))}` : '';
    const name = `da-ap-${w.id}`;
    return row(`ap:${w.id}`, w.icon, w.name, cur, seg(name, 'none', '不能申請', cur, false) + seg(name, 'apply', '📝 可以申請', cur, false), note);
  }).join('');
  const global = [g.manage && '管理庫存', g.view && !g.manage && '查看庫存', g.rec && '看全部單據'].filter(Boolean);

  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(`🔐 ${esc(user.name || displayName(user))} 可以申請、看得到什麼`)}
      <p class="text-slate-700 -mt-2">${esc([titleLabel(user), unit].filter(Boolean).join('・'))}
        <button type="button" onclick="App.openPerson('${esc(user.id)}')" class="ml-1 min-h-[36px] font-semibold text-blue-800 underline">👤 他的完整資料 ↗</button></p>
      <p class="text-slate-700">只改<b>這個人</b>。自己申請、審核、處理過的單本來就看得到，不用設定。
        ${global.length ? `<span class="block mt-1 rounded-lg bg-amber-50 border-2 border-amber-300 px-2 py-1 text-amber-950">🌐 他有 🔑「${esc(global.join('、'))}」，那幾格不能在這裡調低（要到 🔑 功能權限）。
          <button type="button" onclick="UI.closeModal(); App.daToPerm('${esc(user.id)}')" class="font-bold text-blue-800 underline">🔑 看他的功能權限 ↗</button></span>` : ''}</p>
      ${wfs.length ? `<section class="space-y-2"><h3 class="font-extrabold text-slate-700">📝 可以申請</h3>${apRows}</section>` : ''}
      ${whs.length ? `<section class="space-y-2"><h3 class="font-extrabold text-slate-700">📦 倉庫</h3>${whRows}</section>` : ''}
      ${wfs.length ? `<section class="space-y-2"><h3 class="font-extrabold text-slate-700">📋 業務的單據</h3>${wfRows}</section>` : ''}
      <p class="text-sm text-slate-600">標「跟著…」「開放所有人」的是跟著整個單位、職稱或所有人一起有的；只拿掉他時，那一組會拆開逐一列出其他人（儲存前會再問一次）。</p>
      ${modalFoot}
    </form>`;
}

/**
 * 🏢 整個單位看得到什麼（unit:<id>：現在和以後在這個單位的人）
 * @param {{ unit: object, warehouses: object[], workflows: object[], users: object[], focus?: string }} p
 * @returns {string} 表單（<form id="inv-form">），每一列 data-da-key＝哪個倉庫／業務、data-orig＝原本的
 */
export function dataAccessUnitModal({ unit, warehouses = [], workflows = [], users = [], focus = '' }) {
  const slot = `unit:${unit.id}`;
  const n = users.filter((u) => u.active && !u.deleted && u.role !== 'admin' && u.unitId === unit.id).length; // 系統管理員本來就全部看得到，不算（跟表格一樣）
  const whs = warehouses.filter((w) => w.active !== false);
  const wfs = workflows.filter((w) => w.active !== false);
  const seg = (name, value, label, cur) => `
    <label class="cursor-pointer">
      <input type="radio" name="${name}" value="${value}" ${cur === value ? 'checked' : ''} class="peer sr-only">
      <span class="inline-flex items-center min-h-[44px] px-3 font-semibold bg-white ${LEVEL_STYLE[value]} peer-focus-visible:ring-4 peer-focus-visible:ring-blue-300">${label}</span>
    </label>`;
  const row = (key, icon, name, cur, segs) => `
    <div data-da-key="${esc(key)}" data-orig="${cur}" class="rounded-xl border-2 p-2 flex flex-wrap items-center gap-2 ${focus === key ? 'border-blue-600 ring-4 ring-blue-200 bg-blue-50' : 'border-slate-200 bg-white'}">
      <p class="flex-1 min-w-[9rem] font-bold">${esc(icon || '📦')} ${esc(name)}</p>
      <div class="inline-flex flex-wrap rounded-xl border-2 border-slate-300 overflow-hidden divide-x-2 divide-slate-300" role="radiogroup" aria-label="${esc(name)}">${segs}</div>
    </div>`;
  const whRows = whs.map((w) => {
    const cur = (w.managers || []).includes(slot) ? 'manage' : (w.viewers || []).includes(slot) ? 'view' : 'none';
    const name = `da-wh-${w.id}`;
    return row(`wh:${w.id}`, w.icon, w.name, cur, seg(name, 'none', '不開', cur) + seg(name, 'view', '👀 查看', cur) + seg(name, 'manage', '🛠 管理', cur));
  }).join('');
  const apRows = wfs.map((w) => {
    const everyone = (w.start_by || []).includes(EVERYONE);
    const cur = everyone || (w.start_by || []).includes(slot) ? 'apply' : 'none';
    const name = `da-ap-${w.id}`;
    return row(`ap:${w.id}`, w.icon, everyone ? `${w.name}（現在開放所有人）` : w.name, cur, seg(name, 'none', '不開', cur) + seg(name, 'apply', '📝 可以申請', cur));
  }).join('');
  const wfRows = wfs.map((w) => {
    const cur = (w.viewers || []).includes(slot) ? 'all' : 'none';
    const name = `da-wf-${w.id}`;
    return row(`wf:${w.id}`, w.icon, w.name, cur, seg(name, 'none', '不開', cur) + seg(name, 'all', '✓ 看全部單據', cur));
  }).join('');
  return `
    <form id="inv-form" class="p-5 space-y-4" novalidate>
      ${modalHead(`🏢 整個${esc(unit.name)}可以申請、看得到什麼`)}
      <p class="text-slate-700 -mt-2">開給<b>整個單位</b>＝現在和以後在${esc(unit.name)}的人都看得到（目前 ${n} 人）。個別的人另外設定的不受影響。</p>
      ${wfs.length ? `<section class="space-y-2"><h3 class="font-extrabold text-slate-700">📝 可以申請</h3>${apRows}</section>` : ''}
      ${whs.length ? `<section class="space-y-2"><h3 class="font-extrabold text-slate-700">📦 倉庫</h3>${whRows}</section>` : ''}
      ${wfs.length ? `<section class="space-y-2"><h3 class="font-extrabold text-slate-700">📋 業務的單據</h3>${wfRows}</section>` : ''}
      ${modalFoot}
    </form>`;
}
