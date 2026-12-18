/**
 * 功能之間的連結（讓使用者在需要的地方就找得到相關功能）
 *
 *   addLink   「＋ 新增…」：在原地開小視窗新增，完成後自動選好（不離開目前畫面）
 *   jumpLink  「前往… ↗」：跳到別的頁面設定；從流程編輯器跳走時，未儲存的修改會保留，
 *              頁面上方會出現「↩ 回到…」可以回來（見 App.jumpTo / App.returnBack）
 */
import { esc } from '../../shared/html.js';

export const addLink = (label, onclick) => `
  <button type="button" onclick="${onclick}" class="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-xl border-2 border-dashed border-blue-600 bg-white text-blue-800 font-bold hover:bg-blue-50 whitespace-nowrap">＋ ${esc(label)}</button>`;

export const jumpLink = (label, onclick) => `
  <button type="button" onclick="${onclick}" class="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-xl border-2 border-blue-300 bg-white text-blue-800 font-semibold hover:bg-blue-50 whitespace-nowrap">${esc(label)} <span aria-hidden="true">↗</span></button>`;

/** 在原地開設定視窗（不跳頁） */
export const setLink = (label, onclick) => `
  <button type="button" onclick="${onclick}" class="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100 whitespace-nowrap">⚙️ ${esc(label)}</button>`;

/** 各頁面的名稱（「↩ 回到…」用） */
export const VIEW_LABELS = {
  home: '🏠 首頁', apply: '📝 申請', history: '📋 歷史紀錄', archive: '🗄️ 歸檔查詢',
  settings: '⚙️ 流程設定', announcements: '📢 公告管理', inventory: '📦 庫存', database: '🗄️ 資料庫',
  account: '👤 我的帳號', assets: '🏷️ 財產', access: '👥 人員清單', 'data-access': '🔐 資料權限', units: '🗺️ 組織圖（清單：主管、上限）', org: '🗺️ 組織圖', permissions: '🔑 功能權限', terms: '🔤 用詞設定', trash: '🗑 已刪除的資料', audit: '📜 操作紀錄', reports: '📊 報表',
  'archive-setup': '🗄️ 歸檔設定', storage: '💽 存放位置', public: '🌐 公開網址', server: '🖥️ 系統開關', relations: '🔗 資料關聯', registers: '📒 登記表',
};

/** 跳到別頁後，上方的「回到原本畫面」列 */
export function returnBanner(ret) {
  return `
    <div id="return-banner" class="sticky top-0 z-30 -mx-4 mb-4 px-4 py-2 bg-amber-100 border-y-2 border-amber-400 flex flex-wrap items-center gap-2" role="region" aria-label="回到原本的畫面">
      <span class="flex-1 min-w-[200px] font-semibold text-amber-950">${ret.unsaved ? '✏️ ' : ''}${esc(ret.label)}${ret.unsaved ? '：還沒儲存的修改都保留著' : ''}</span>
      <button type="button" onclick="App.returnBack()" class="min-h-[44px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold">↩ 回到${ret.unsaved ? '編輯' : ret.wizard ? '新增流程' : '原本的畫面'}</button>
      <button type="button" onclick="App.dismissReturn()" aria-label="不回去了" class="min-h-[44px] px-3 rounded-xl border-2 border-amber-500 text-amber-900 font-semibold hover:bg-amber-50">${ret.unsaved ? '放棄修改' : '✕'}</button>
    </div>`;
}

/** 每個權限要前往的頁面（🔑 功能權限、👤 我的職權雙擊時用） */
export const PERM_DEST = {
  'record.view_all': { view: 'history' },
  'record.proxy_act': { view: 'history' },
  'record.on_behalf': { view: 'apply' },
  'record.void': { view: 'history' },
  'report.view': { view: 'reports' },
  'report.export': { view: 'reports' },
  'inventory.view': { view: 'inventory' },
  'inventory.manage': { view: 'inventory' },
  'warehouse.manage': { view: 'inventory' },
  'location.manage': { view: 'inventory' },
  'asset.view': { view: 'assets' },
  'asset.manage': { view: 'assets' },
  'asset.category': { view: 'assets' },
  'register.manage': { view: 'registers' },
  'announcement.manage': { view: 'announcements' },
  'announcement.policy': { view: 'announcements' },
  'notify.quick': { view: 'home', action: 'quicknotify', label: '📣 快速通知' },
  'workflow.manage': { view: 'settings' },
  'archive.manage': { view: 'archive-setup' },
  'user.manage': { view: 'access' },
  'unit.manage': { view: 'org' },
  'permission.grant': { view: 'org' },
  'delegation.manage': { view: 'org' },
  'access.manage': { view: 'data-access' },
  'data.manage': { view: 'database' },
  'settings.manage': { view: 'terms' },
  'trash.manage': { view: 'trash' },
  'storage.manage': { view: 'storage' },
  'public.manage': { view: 'public' },
  'server.manage': { view: 'server' },
  'audit.view': { view: 'audit' },
  'system.reset': { view: 'account', action: 'reset', label: '↺ 重置假資料' },
};

/** 前往的地方叫什麼（確認視窗用） */
export function destLabel(dest) {
  if (!dest) return '';
  if (dest.label) return dest.label;
  if (dest.form) return `📝 申請「${dest.formName || ''}」`;
  if (dest.warehouseName) return `📦 ${dest.warehouseName}`;
  if (dest.wfName) return `📋 歷史紀錄：${dest.wfName}`;
  return VIEW_LABELS[dest.view] || dest.view;
}
