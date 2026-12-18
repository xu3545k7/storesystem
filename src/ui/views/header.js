/** 畫面 1：頂部導覽（登入者、通知、主選單） */
import { titleLabel } from '../../domain/constants.js';
import { esc } from '../../shared/html.js';

const brand = (subtitle) => `
  <div class="font-extrabold text-lg sm:text-xl leading-tight truncate">🏥 <span class="sm:hidden">行政管理</span><span class="hidden sm:inline">行政管理系統</span></div>
  ${subtitle ? `<div class="hidden sm:block text-blue-100 text-sm">${esc(subtitle)}</div>` : ''}`;

/**
 * 🌙／☀️ 深色、淺色模式切換（登入前後都有）
 *   圖示由 CSS 依 html.dark 切換（styles.css 的 .theme-ic-*），切換時不用重畫頁首；模式記在這台裝置（ui/theme.js）
 */
export const themeToggle = () => {
  const dark = !!globalThis.Theme?.isDark();
  return `<button type="button" onclick="App.toggleTheme()" data-theme-toggle role="switch" aria-checked="${dark}" aria-label="深色模式"
    title="${dark ? '現在是深色模式，按一下換成淺色' : '現在是淺色模式，按一下換成深色'}"
    class="topbar-btn w-12 h-12 shrink-0 rounded-full text-2xl flex items-center justify-center">
    <span class="theme-ic-dark" aria-hidden="true">🌙</span><span class="theme-ic-light" aria-hidden="true">☀️</span>
  </button>`;
};

/** 手機下方的選單列：首頁、申請、紀錄、☰ 更多 */
const MOBILE_MAIN = ['home', 'apply', 'history'];
/** 紅色數字（待辦、需要補貨） */
const countBadge = (n, label = '') => (n ? ` <span class="ml-0.5 inline-flex min-w-[24px] h-6 items-center justify-center rounded-full bg-red-600 px-1.5 text-sm text-white"${label ? ` aria-label="${esc(label)}" title="${esc(label)}"` : ''}>${n}</span>` : '');

/**
 * 需要補貨的品項數：只算自己管理的倉庫（補貨是管理人員的事；只能查看的人在庫存頁看得到）
 * @param {{ canManage?: boolean, restockCount?: number }[]} warehouses
 */
export const restockTotal = (warehouses = []) => warehouses.reduce((n, w) => n + (w.canManage ? w.restockCount || 0 : 0), 0);

function bottomNav(current, todoCount, moreBadge = 0) {
  const item = (view, icon, label, badge = 0, onclick = `App.navTo('${view}')`, on = current === view) => `
    <button onclick="${onclick}" aria-current="${on ? 'page' : 'false'}"
      class="relative flex flex-col items-center justify-center h-16 font-bold ${on ? 'text-blue-800' : 'text-slate-600'}">
      <span class="text-2xl leading-none" aria-hidden="true">${icon}</span><span class="text-sm">${label}</span>
      ${badge ? `<span class="absolute top-1 right-[calc(50%-1.75rem)] min-w-[22px] h-[22px] rounded-full bg-red-600 px-1 text-xs text-white flex items-center justify-center">${badge}</span>` : ''}
      ${on ? '<span class="absolute top-0 inset-x-6 h-1 rounded-b bg-blue-700" aria-hidden="true"></span>' : ''}
    </button>`;
  return `
    <nav class="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t-2 border-slate-200 shadow-[0_-2px_10px_rgba(0,0,0,.08)]" style="padding-bottom: env(safe-area-inset-bottom)" aria-label="主選單">
      <div class="grid grid-cols-4">
        ${item('home', '🏠', '首頁', todoCount)}
        ${item('apply', '📝', '申請')}
        ${item('history', '📋', '紀錄', 0, "App.navTo('history')", current === 'history' || current === 'archive' || current === 'registers')}
        ${item('more', '☰', '更多', moreBadge, 'App.openMobileMenu()', !MOBILE_MAIN.includes(current) && current !== 'archive' && current !== 'registers')}
      </div>
    </nav>`;
}

/**
 * 手機「☰ 更多」：全部功能的大按鈕清單（紀錄、後台各大項）
 * @param {object} args 與 headerView 相同
 */
export function mobileMenuSheet({ user, access, view = 'home', warehouses = [], canAddWarehouse = false, warehouseId = '', assetNav = null, canReports = false, canRelations = false }) {
  const current = view === 'workflow-edit' ? 'settings' : view;
  const go = (i) => (i.warehouseId ? `App.navTo('${i.view}', '${esc(i.warehouseId)}')` : `App.navTo('${i.view}')`);
  const on = (i) => i.view === current && (!i.warehouseId || i.warehouseId === warehouseId);
  const btn = (i) => `<button onclick="${go(i)}" ${on(i) ? 'aria-current="page"' : ''}
    class="w-full text-left min-h-[56px] px-4 rounded-2xl border-2 text-lg font-bold ${on(i) ? 'border-blue-700 bg-blue-50 text-blue-900' : 'border-slate-200 bg-white hover:bg-slate-50'}">${esc(i.label)}${countBadge(i.badge, i.badgeLabel)}</button>`;
  const groups = [
    { label: '📋 紀錄', sections: recordsMenu(canReports) },
    ...visibleMenu(user, access, { warehouses, canAddWarehouse, assetNav, canRelations }),
  ];
  return `
    <div class="p-4 space-y-4">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">☰ 全部功能</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <button type="button" onclick="UI.closeModal(); App.openFinder()" class="w-full min-h-[56px] px-4 rounded-2xl border-2 border-blue-600 bg-white text-left text-lg text-slate-600">🔍 找功能、業務${['user.manage', 'unit.manage', 'access.manage', 'permission.grant', 'delegation.manage'].some((p) => access?.can(user, p)) ? '、人' : ''}…</button>
      ${groups.map((g) => `
        <section>
          <h3 class="mb-2 font-extrabold text-slate-700">${esc(g.label)}${countBadge(g.sections.flatMap((s) => s.items).reduce((n, i) => n + (i.badge || 0), 0))}</h3>
          <div class="space-y-2">${g.sections.flatMap((sec) => sec.items).map(btn).join('')}</div>
        </section>`).join('')}
      <section>
        <h3 class="mb-2 font-extrabold text-slate-700">👤 我</h3>
        <div class="grid grid-cols-2 gap-2">
          <button onclick="UI.closeModal(); App.openNotifications()" class="min-h-[56px] rounded-2xl border-2 border-slate-200 bg-white text-lg font-bold">🔔 通知・📌 待辦</button>
          <button onclick="UI.closeModal(); App.openAccountMenu()" class="min-h-[56px] rounded-2xl border-2 border-slate-200 bg-white text-lg font-bold">⚙️ 我的帳號</button>
        </div>
        ${access?.can(user, 'notify.quick') ? '<button onclick="UI.closeModal(); App.openQuickNotify()" class="mt-2 w-full min-h-[56px] rounded-2xl border-2 border-rose-500 bg-white text-lg font-bold text-rose-800">📣 快速通知</button>' : ''}
        ${user.role === 'admin' ? '' : '<button onclick="UI.closeModal(); App.requestHelp()" class="mt-2 w-full min-h-[56px] rounded-2xl border-2 border-blue-600 bg-white text-lg font-bold text-blue-800">🙋 請系統管理員協助</button>'}
      </section>
    </div>`;
}

/**
 * 後台選單：每個大項各自一個下拉（大項 → 區塊 → 頁面）
 *   perm 為陣列時任一權限即可；只有一個頁面的大項直接顯示成按鈕
 *   「📦 庫存」的倉庫項目是動態的：看得到哪些倉庫就列哪些（見 visibleMenu）
 */
export const BACKOFFICE_MENU = [
  { id: 'biz', label: '⚙️ 業務設定', sections: [
    { title: '', items: [
      { view: 'settings', label: '⚙️ 流程設定', perm: 'workflow.manage' },
      { view: 'archive-setup', label: '🗄️ 歸檔設定', perm: ['archive.manage', 'data.manage', 'workflow.manage'] },
      { view: 'announcements', label: '📢 公告管理', perm: 'announcement.manage' },
    ] },
  ] },
  { id: 'stock', label: '📦 庫存', sections: [
    { title: '倉庫', items: [] }, // 由 visibleMenu 依看得到的倉庫填入
    { title: '資料', items: [
      { view: 'database', label: '🗄️ 資料庫', perm: 'data.manage' },
      { view: 'relations', label: '🔗 資料關聯・總表', perm: '@relations' }, // 看得到倉庫或財產就有
      { view: 'storage', label: '💽 存放位置（NAS）', perm: 'storage.manage' },
    ] },
  ] },
  { id: 'asset', label: '🏷️ 財產', sections: [
    { title: '', items: [] }, // 由 visibleMenu 依「財產清冊／我保管的財產」填入
  ] },
  // 🏢 組織＝誰在哪裡；🛡️ 權限＝誰能做什麼、看得到什麼、做過什麼（兩組頁面上方的分頁見 org-tabs.js）
  { id: 'org', label: '🏢 組織', sections: [
    { title: '', items: [
      { view: 'org', label: '🗺️ 組織圖（單位・層級・主管・上限）', perm: ['unit.manage', 'permission.grant', 'delegation.manage'] },
      { view: 'access', label: '👥 人員清單', perm: 'user.manage' },
    ] },
  ] },
  { id: 'perm', label: '🛡️ 權限', sections: [
    { title: '', items: [
      { view: 'permissions', label: '🔑 功能權限（能做什麼）', perm: ['user.manage', 'unit.manage', 'access.manage'] },
      { view: 'data-access', label: '🔐 資料權限（看得到哪些）', perm: 'access.manage' },
      { view: 'audit', label: '📜 操作紀錄（做過什麼）', perm: 'audit.view' },
    ] },
  ] },
];
// 🔤 用詞設定不放在上方選單：收在右上角「我的帳號」的「🛠️ 系統管理」（見 panels.js 的 SYSTEM_MENU），
// 「🎖️ 我的職權」雙擊也可以前往

/** 「📋 紀錄」下拉 */
export const RECORDS_MENU = [
  { title: '', items: [
    { view: 'history', label: '📋 歷史紀錄搜尋' },
    { view: 'archive', label: '🗄️ 歸檔查詢' },
    { view: 'registers', label: '📒 登記表' },
  ] },
];
/** 📊 報表：看得到才有（看全部報表的權限、看得到的倉庫、自己管的單位、看得到全部單據的業務） */
const recordsMenu = (canReports) => (canReports
  ? [{ ...RECORDS_MENU[0], items: [...RECORDS_MENU[0].items, { view: 'reports', label: '📊 報表' }] }]
  : RECORDS_MENU);

/** 流程編輯器屬於「流程設定」 */
const menuViewOf = (view) => (view === 'workflow-edit' ? 'settings' : view);

/**
 * 這個人看得到的後台大項（沒有權限的頁面、空的區塊與大項都不顯示）
 * @param {{ warehouses?: {id, name, icon}[], canAddWarehouse?: boolean }} ctx
 *   warehouses：看得到的倉庫（每個倉庫一個項目）；沒有倉庫但能新增倉庫時，顯示一個「📦 庫存」
 */
export function visibleMenu(user, access, { warehouses = [], canAddWarehouse = false, assetNav = null, canRelations = false } = {}) {
  const allowed = (i) => (i.perm === '@relations' ? canRelations : [].concat(i.perm).some((p) => access.can(user, p)));
  const warehouseItems = warehouses.length
    ? warehouses.map((w) => {
      const badge = w.canManage ? w.restockCount || 0 : 0;
      return { view: 'inventory', warehouseId: w.id, label: `${w.icon} ${w.name}`, badge, badgeLabel: badge ? `${badge} 個品項需要補貨` : '' };
    })
    : (canAddWarehouse ? [{ view: 'inventory', label: '📦 庫存' }] : []);
  // 🏷️ 財產：看得到全部的人是「財產清冊」；保管人、單位主管是「我保管的財產」；數字＝要處理的事
  const assetItems = assetNav?.show ? [{ view: 'assets', label: assetNav.label, badge: assetNav.badge || 0, badgeLabel: assetNav.badge ? `${assetNav.badge} 件財產要處理` : '' }] : [];
  return BACKOFFICE_MENU.map((top) => ({
    ...top,
    sections: top.sections
      .map((sec) => ({ ...sec, items: top.id === 'stock' && sec.title === '倉庫' ? warehouseItems : top.id === 'asset' ? assetItems : sec.items.filter(allowed) }))
      .filter((sec) => sec.items.length),
  })).filter((top) => top.sections.length);
}

export function headerView({
  user = null, access = null, view = 'home', todoCount = 0, unread = 0, subtitle = '', navOpen = null,
  warehouses = [], canAddWarehouse = false, warehouseId = '', assetNav = null, canReports = false, canRelations = false,
} = {}) {
  if (!user) {
    return `
      <div class="app-topbar text-white">
        <div class="max-w-5xl mx-auto px-4 py-2.5 flex items-center gap-3">
          <div class="flex-1 min-w-0">${brand(subtitle)}</div>
          ${themeToggle()}
        </div>
      </div>`;
  }

  const current = menuViewOf(view);
  /** 目前所在的頁面（倉庫項目還要比對是哪個倉庫） */
  const isCurrent = (i) => i.view === current && (!i.warehouseId || i.warehouseId === warehouseId);
  const BAR_BTN = 'relative shrink-0 min-h-[52px] px-2.5 sm:px-4 font-bold text-base border-b-4';
  const onCls = 'border-blue-700 text-blue-800';
  const offCls = 'border-transparent text-slate-600 hover:text-slate-900';
  const go = (i) => (i.warehouseId ? `App.navTo('${i.view}', '${esc(i.warehouseId)}')` : `App.navTo('${i.view}')`);

  const tab = (id, label, badge = 0) => `
    <button onclick="App.navTo('${id}')" aria-current="${current === id ? 'page' : 'false'}" class="${BAR_BTN} ${current === id ? onCls : offCls}">
      ${label}${badge ? ` <span class="ml-0.5 inline-flex min-w-[24px] h-6 items-center justify-center rounded-full bg-red-600 px-1.5 text-sm text-white">${badge}</span>` : ''}
    </button>`;

  /**
   * 大項下拉
   * 小螢幕：選單展開成導覽列下方的整排（不會超出畫面左右）；大螢幕：在按鈕下方，靠左或靠右對齊
   */
  const dropdown = (id, label, sections, { align = 'right', extraCls = '' } = {}) => {
    const items = sections.flatMap((g) => g.items);
    if (!items.length) return '';
    // 大項旁邊的數字＝裡面各項的加總（例如「📦 庫存 3」＝管理的倉庫裡有 3 個品項需要補貨）
    const total = items.reduce((n, i) => n + (i.badge || 0), 0);
    const totalBadge = countBadge(total, total ? `${total} 個品項需要補貨` : '');
    if (items.length === 1) {
      // 只有一個頁面：直接按鈕
      const i = items[0];
      return `<button onclick="${go(i)}" aria-current="${isCurrent(i) ? 'page' : 'false'}" class="${BAR_BTN} ${isCurrent(i) ? onCls : offCls} ${extraCls}">${esc(i.label)}${totalBadge}</button>`;
    }
    const here = items.some(isCurrent);
    const open = navOpen === id;
    return `
    <div id="nav-${id}" data-nav-menu class="lg:relative shrink-0 ${extraCls}">
      <button onclick="App.toggleNav('${id}')" aria-haspopup="menu" aria-expanded="${open}" aria-controls="nav-${id}-menu"
        class="${BAR_BTN} ${here ? onCls : offCls}">
        ${label}${totalBadge} <span aria-hidden="true" class="inline-block transition ${open ? 'rotate-180' : ''}">▾</span>
      </button>
      ${open ? `
        <div id="nav-${id}-menu" role="menu" aria-label="${esc(label.replace(/^\S+\s/, ''))}"
          class="absolute top-full left-1 right-1 lg:left-auto lg:right-auto ${align === 'left' ? 'lg:left-0' : 'lg:right-0'} lg:w-64 mt-1 max-h-[75vh] overflow-y-auto bg-white rounded-2xl shadow-2xl border-2 border-slate-200 p-2 z-50 anim-pop">
          ${sections.map((g, gi) => `
            ${gi ? '<div class="my-1 border-t border-slate-200" role="separator"></div>' : ''}
            ${g.title ? `<p class="px-3 pt-2 pb-1 text-sm font-bold text-slate-500">${esc(g.title)}</p>` : ''}
            ${g.items.map((i) => `
              <button role="menuitem" onclick="${go(i)}" ${isCurrent(i) ? 'aria-current="page"' : ''}
                class="w-full text-left min-h-[48px] px-3 rounded-xl text-base font-semibold ${isCurrent(i) ? 'bg-blue-50 text-blue-800' : 'text-slate-800 hover:bg-slate-100'}">
                ${esc(i.label)}${countBadge(i.badge, i.badgeLabel)}
              </button>`).join('')}`).join('')}
        </div>` : ''}
    </div>`;
  };

  const recordsDrop = dropdown('records', '📋 紀錄', recordsMenu(canReports), { align: 'left' });
  // 後台：每個大項各自一個下拉，整組靠右
  const backOffice = visibleMenu(user, access, { warehouses, canAddWarehouse, assetNav, canRelations })
    .map((top) => dropdown(top.id, top.label, top.sections))
    .join('');

  return `
    <div class="app-topbar text-white">
      <div class="max-w-5xl mx-auto px-4 py-2.5 flex items-center gap-2 sm:gap-3">
        <div class="flex-1 min-w-0">${brand(subtitle)}</div>
        <button onclick="App.openFinder()" aria-label="找功能（按 / 也可以）" title="🔍 找功能（按 / 也可以）"
          class="topbar-btn hidden sm:flex w-12 h-12 shrink-0 rounded-full text-2xl items-center justify-center">🔍</button>
        ${themeToggle()}
        ${access?.can(user, 'notify.quick') ? `<button onclick="App.openQuickNotify()" aria-label="快速通知：直接發通知給選的人" title="📣 快速通知"
          class="topbar-btn w-12 h-12 shrink-0 rounded-full text-2xl flex items-center justify-center">📣</button>` : ''}
        <button onclick="App.openNotifications()" aria-label="通知中心（📌 待辦＋通知），${unread} 則未讀" title="🔔 通知・📌 待辦"
          class="topbar-btn relative w-12 h-12 shrink-0 rounded-full text-2xl flex items-center justify-center">
          🔔${unread ? `<span class="topbar-badge absolute -top-0.5 -right-0.5 min-w-[24px] h-6 rounded-full bg-red-600 border-2 text-sm font-bold flex items-center justify-center px-1">${unread}</span>` : ''}
        </button>
        <button onclick="App.openAccountMenu()" aria-label="我的帳號：${esc(user.name)}"
          class="flex items-center gap-2 shrink-0 min-h-[48px] rounded-full pl-1 pr-3 topbar-hover">
          <span class="topbar-avatar w-11 h-11 rounded-full font-extrabold text-lg flex items-center justify-center" aria-hidden="true">${esc(user.avatar)}</span>
          <span class="hidden sm:block text-left leading-tight">
            <span class="block font-bold">${esc(user.name)}</span>
            <span class="block text-blue-100 text-sm">${esc(titleLabel(user))}</span>
          </span>
          <span aria-hidden="true">▾</span>
        </button>
      </div>
    </div>
    ${bottomNav(current, todoCount, restockTotal(warehouses) + (assetNav?.badge || 0))}
    <nav class="hidden sm:block bg-white border-b-2 border-slate-200 shadow-sm" aria-label="主選單">
      <div class="relative max-w-5xl mx-auto px-1 sm:px-2 flex flex-wrap items-stretch">
        ${tab('home', '🏠 首頁', todoCount)}
        ${tab('apply', '📝 申請')}
        ${recordsDrop}
        ${backOffice ? `<span class="hidden lg:block lg:ml-auto"></span><span class="self-center mx-1 h-8 border-l-2 border-slate-200" aria-hidden="true"></span>${backOffice}` : ''}
      </div>
    </nav>`;
}
