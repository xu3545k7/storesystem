/** 資料庫管理（需 data.manage）：總覽、資料表瀏覽、歸檔目標、資料修正、備份還原 */
import { esc } from '../../shared/html.js';
import { jumpLink } from './links.js';
import { fmtTime } from '../../shared/time.js';
import { ROLES, STATUS, isActive } from '../../domain/constants.js';
import { retentionLabel, archivePlace, kindOf, ARCHIVE_KINDS, DEFAULT_ARCHIVE_TARGET_ID, placesOf } from '../../domain/archives.js';
import { QUOTA_DECISIONS } from '../../domain/units.js';
import { MOVEMENT_TYPES } from '../../domain/inventory.js';
import { ANNOUNCEMENT_TYPES } from '../../domain/announcements.js';
import { t } from '../terms.js';
import { UI } from '../components.js';
import { fieldHtml } from './form.js';
import { pager } from './history.js';
import { deletedSection } from './trash.js';

const BOX = 'bg-white rounded-2xl border-2 border-slate-200 p-4';
const BTN = 'min-h-[48px] px-4 rounded-xl border-2 font-semibold';
const INPUT = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white';

const ACTIONS = { submit: '送出', notify: '通知', assign: '分派', approve: '核准', reject: '駁回', execute: '完成', confirm: '確認', problem: '回報問題', remind: '提醒確認', archive: '歸檔', register: '紀錄歸檔', amend: '修正', withdraw: '撤回' };

/**
 * 資料表定義：欄位 [key, 標題, 顯示方式]
 * 顯示方式：mono 等寬、time 時間、status 狀態、role 角色、active 啟用、bool 是否、retention 保存年限、action 動作、long 長文字
 */
export const DB_TABLES = {
  records: {
    label: '單據', key: 'id',
    columns: [['id', '單號', 'mono'], ['workflowName', '流程'], ['applicantName', '申請人'], ['status', '狀態', 'status'], ['createdAt', '申請時間', 'time'], ['archiveNo', '歸檔編號', 'mono']],
  },
  history: {
    label: '處理歷程（稽核紀錄）', key: 'recordId',
    columns: [['time', '時間', 'time'], ['recordId', '單號', 'mono'], ['label', '步驟'], ['action', '動作', 'action'], ['actorName', '處理人'], ['note', '備註', 'long']],
  },
  users: {
    label: '人員', key: 'id',
    columns: [['id', 'ID', 'mono'], ['account', '帳號', 'mono'], ['name', '姓名'], ['title', '職稱'], ['role', '權限角色', 'role'], ['active', '狀態', 'active']],
  },
  workflows: {
    label: '流程配方', key: 'id',
    columns: [['id', 'ID', 'mono'], ['name', '名稱'], ['prefix', '前綴', 'mono'], ['version', '版本'], ['active', '狀態', 'active']],
  },
  workflow_templates: {
    label: '流程模板（自己存的）', key: 'id',
    columns: [['name', '名稱'], ['desc', '說明', 'long'], ['stageCount', '階段'], ['fieldCount', '欄位'], ['createdByName', '建立者'], ['updatedAt', '更新時間', 'time'], ['deleted', '已刪除', 'bool']],
  },
  notifications: {
    label: '通知', key: 'id',
    columns: [['time', '時間', 'time'], ['userName', '收件人'], ['recordId', '單號', 'mono'], ['text', '內容', 'long'], ['read', '已讀', 'bool']],
  },
  archive_targets: {
    label: '歸檔目標', key: 'id',
    columns: [['code', '代碼', 'mono'], ['name', '名稱'], ['kind', '存放方式', 'archiveKind'], ['location', '存放位置'], ['retention_years', '保存年限', 'retention'], ['active', '狀態', 'active']],
  },
  quota_exceptions: {
    label: '超量紀錄（含主管決定）', key: 'recordId',
    columns: [['createdAt', '申請時間', 'time'], ['recordId', '單號', 'mono'], ['unitName', '單位'], ['applicantName', '申請人'],
      ['item', '品項'], ['qty', '數量'], ['overBy', '超出'], ['reason', '需求說明', 'long'], ['decision', '主管決定', 'decision'],
      ['decidedBy', '審核人'], ['decisionNote', '主管意見', 'long']],
  },
  announcements: {
    label: '公告', key: 'id',
    columns: [['publishAt', '發布時間', 'time'], ['type', '類型', 'announcement'], ['title', '標題'], ['authorName', '發布人'], ['pinned', '置頂', 'bool'], ['active', '狀態', 'active']],
  },
  warehouses: {
    label: '倉庫', key: 'id',
    columns: [['name', '倉庫'], ['location', '位置'], ['managerNames', '可以管理'], ['viewerNames', '可以查看'], ['itemCount', '品項數'], ['active', '狀態', 'active']],
  },
  inventory_items: {
    label: '庫存品項', key: 'id',
    columns: [['warehouseName', '倉庫'], ['name', '品項'], ['unit', '單位'], ['stock', '@stock.onHand'], ['safety_stock', '@stock.minimum'], ['active', '狀態', 'active']],
  },
  stock_movements: {
    label: '庫存進出紀錄', key: 'id',
    columns: [['createdAt', '時間', 'time'], ['type', '類型', 'movement'], ['itemName', '品項'], ['qty', '數量'], ['balanceAfter', '結存'],
      ['recordId', '單號', 'mono'], ['supplier', '供應商'], ['note', '說明', 'long'], ['actorName', '經手人']],
  },
  units: {
    label: '單位', key: 'id',
    columns: [['name', '單位'], ['supervisorNames', '單位主管'], ['members', '成員數'], ['quotaCount', '上限設定數'], ['active', '狀態', 'active']],
  },
  rotations: { label: '輪流分派進度', key: 'key', columns: [['key', '流程:步驟', 'mono'], ['userName', '上次分派給']] },
  sequences: { label: '歸檔流水號', key: 'key', columns: [['key', '歸檔目標:年度', 'mono'], ['last', '目前用到第幾號']] },
};

/** 欄位名稱：'@stock.onHand' 這種表示用詞設定裡的名稱 */
export const colLabel = (label) => (label.startsWith('@') ? t(label.slice(1)) : label);

/** 表格儲存格顯示 */
export function cellText(value, kind) {
  if (value === undefined || value === null || value === '') return '—';
  switch (kind) {
    case 'time': return fmtTime(value);
    case 'status': return STATUS[value]?.label || value;
    case 'role': return ROLES[value]?.label || value;
    case 'active': return value ? '啟用' : '停用';
    case 'bool': return value ? '✓' : '—';
    case 'retention': return retentionLabel(value);
    case 'archiveKind': return ARCHIVE_KINDS[value]?.label || ARCHIVE_KINDS.paper.label;
    case 'action': return ACTIONS[value] || value;
    case 'decision': return QUOTA_DECISIONS[value] || value;
    case 'movement': return MOVEMENT_TYPES[value]?.label || value;
    case 'announcement': return ANNOUNCEMENT_TYPES[value]?.label || value;
    default: return String(value);
  }
}

function cellHtml(value, kind) {
  if (kind === 'status' && value) return UI.statusBadge(value);
  const text = esc(cellText(value, kind));
  if (kind === 'mono') return `<span class="font-mono text-sm">${text}</span>`;
  if (kind === 'long') return `<span class="block max-w-[320px] truncate" title="${text}">${text}</span>`;
  if (kind === 'active') return value ? text : `<span class="text-slate-500">${text}</span>`;
  return text;
}

/* ======================================================================
 * 主畫面
 * ====================================================================== */
const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const when = (t) => (t ? t.replace('T', ' ').slice(0, 16) : '');

/** 選備份檔（下載的完整備份、db.json、自動備份 db-….json 都可以） */
export const restoreFilePicker = (label = '⬆ 從備份檔還原', cls = '') => `
  <label class="${cls || 'min-h-[48px] px-4 rounded-xl font-bold border-2 border-slate-400 bg-white hover:bg-slate-100'} inline-flex items-center cursor-pointer focus-within:ring-4 focus-within:ring-blue-300">
    ${label}<input type="file" accept="application/json,.json" class="sr-only" onchange="App.restoreBackup(this)">
  </label>`;

export const RESTORE_FILES_HINT = '可以選：這裡下載的「行政管理備份_日期.json」，或舊電腦的 <code>server/data/backups/db-….json</code>（自動備份，最新的在最後）、舊版的 <code>server/data/db.json</code>。';

/**
 * 💾 備份與還原：下載、從檔案還原、♻️ 伺服器上的自動備份直接還原
 * @param {{ folder: string, items: { name, time, reason, size }[] } | null} auto 伺服器版才有
 */
export function backupSection(auto = null) {
  const items = auto?.items || [];
  const row = (b) => `
    <li class="py-2 flex flex-wrap items-center gap-2">
      <span class="flex-1 min-w-[12rem]"><b class="tabular-nums">${esc(when(b.time) || b.name)}</b> <span class="text-slate-600">${esc(b.reason)}・${esc(kb(b.size))}</span></span>
      <button type="button" onclick="App.restoreAutoBackup('${esc(b.name)}')" class="min-h-[44px] px-3 rounded-xl border-2 border-amber-600 bg-white text-amber-900 font-bold hover:bg-amber-50">♻️ 還原這份</button>
    </li>`;
  return `
      <h3 class="font-extrabold text-lg mb-2">💾 備份與還原</h3>
      <p class="text-slate-700 mb-3">備份檔包含所有單據、流程、人員帳號與密碼，請妥善保管。還原會<b>整份覆蓋</b>目前的資料（伺服器會先自動備份目前的資料），還原後大家要重新登入。</p>
      <div class="flex flex-wrap gap-3">
        <button onclick="App.downloadBackup()" class="min-h-[48px] px-4 rounded-xl font-bold border-2 border-blue-700 bg-blue-700 text-white hover:bg-blue-800">⬇ 下載完整備份</button>
        ${restoreFilePicker()}
      </div>
      <p class="mt-2 text-sm text-slate-600">${RESTORE_FILES_HINT}</p>
      ${auto ? `
      <div class="mt-4">
        <h4 class="font-extrabold">♻️ 自動備份（${items.length} 份）</h4>
        <p class="text-sm text-slate-600 break-all">啟動時、從網頁關閉前、重置／還原前自動存的，在 ${esc(auto.folder)}。按「還原這份」直接回到那時候，不用先下載。</p>
        ${items.length ? `<ul class="divide-y divide-slate-200">${items.slice(0, 8).map(row).join('')}</ul>
          ${items.length > 8 ? `<details><summary class="cursor-pointer min-h-[44px] flex items-center font-semibold text-blue-800">更早的 ${items.length - 8} 份</summary><ul class="divide-y divide-slate-200">${items.slice(8).map(row).join('')}</ul></details>` : ''}`
          : '<p class="text-slate-600">還沒有自動備份（下次啟動就會有）。</p>'}
      </div>` : ''}`;
}

export function databaseView({ tab, stats, archives, deletedArchives = [], autoBackups = null }) {
  const tabBtn = (id, label) => `<button role="tab" aria-selected="${tab === id}" onclick="App.dbTab('${id}')"
    class="min-h-[48px] px-4 rounded-xl font-bold border-2 ${tab === id ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300 hover:bg-slate-100'}">${label}</button>`;
  let body = '';
  if (tab === 'browse') body = '<div id="db-browse"></div>';
  else if (tab === 'archives') body = archivesTab(archives, deletedArchives);
  else body = overviewTab(stats, autoBackups);
  return `
    <h2 class="text-xl font-extrabold mb-1">🗄️ 資料庫管理</h2>
    <p class="text-slate-700 mb-4">只有具「資料庫管理」權限的人看得到。修正單據會在歷程留下紀錄，不會無聲修改。</p>
    <div role="tablist" class="flex flex-wrap gap-2 mb-4">
      ${tabBtn('overview', '📊 總覽與備份')}
      ${tabBtn('browse', '📋 資料表')}
      ${tabBtn('archives', '🗄️ 歸檔目標')}
    </div>
    ${body}`;
}

const size = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** 後端：資料（含電子歸檔）放在哪裡、最近的備份、剩多少空間（可以放 NAS，見 server/storage.py） */
function serverStorage(v) {
  const low = typeof v.freeBytes === 'number' && v.freeBytes < 1024 ** 3;
  const row = (label, value, cls = '') => `<dt class="font-semibold text-slate-700">${label}</dt><dd class="min-w-0 break-all ${cls}">${value}</dd>`;
  return `
    <section class="${BOX} mt-4">
      <h3 class="font-extrabold text-lg mb-2">💽 資料放在哪裡</h3>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        ${row('資料（含電子歸檔）', `<span class="font-mono">${esc(v.dataDir)}</span>`)}
        ${row('自動備份', `<span class="font-mono">${esc(v.backupDir)}</span>`)}
        ${row('最近一次備份', v.lastBackupAt ? esc(fmtTime(v.lastBackupAt)) : '還沒有')}
        ${row('資料大小', size(v.dbBytes || 0))}
        ${typeof v.freeBytes === 'number' ? row('剩餘空間', `${size(v.freeBytes)}${low ? '（快滿了，請清出空間）' : ''}`, low ? 'text-red-700 font-bold' : '') : ''}
      </dl>
      <p class="mt-2 text-sm text-slate-600">資料、備份、電子歸檔檔案可以放在 NAS 或別的磁碟：到 💽 存放位置選資料夾就好（不用關伺服器）。
        找不到資料夾（NAS 沒連上）伺服器不會啟動，也不會另外建一份空的；存不進去時那一次的動作不算，不會蓋掉資料。</p>
      <div class="mt-2">${jumpLink('💽 存放位置', "App.jumpTo('storage')")}</div>
    </section>`;
}

function overviewTab(s, auto = null) {
  if (!s) return '<p class="text-slate-600">載入中…</p>';
  const card = (label, value, sub = '', onclick = '') => `
    <${onclick ? `button onclick="${onclick}"` : 'div'} class="text-left ${BOX} ${onclick ? 'hover:border-blue-600' : ''}">
      <span class="block text-slate-600 font-semibold">${label}</span>
      <span class="block text-3xl font-extrabold mt-1">${value}</span>
      ${sub ? `<span class="block text-sm text-slate-600 mt-1">${sub}</span>` : ''}
    </${onclick ? 'button' : 'div'}>`;
  const pct = Math.min(100, Math.round((s.storageBytes / s.storageLimitBytes) * 100));
  return `
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      ${card('單據', s.records, `進行中 ${s.active}・已結案 ${s.completed}・已駁回 ${s.rejected}`, "App.dbBrowse('records')")}
      ${card('已歸檔', s.archived, '點此到歷史紀錄搜尋', "App.goHistory({ archive: '__any' })")}
      ${card('已逾保存期限', s.expired, s.expired ? '可評估是否銷毀紙本' : '目前沒有', "App.goHistory({ archive: '__expired' })")}
      ${card('超量申請', s.overQuota, s.overQuotaPending ? `待主管審核 ${s.overQuotaPending} 件` : '核准與駁回都永久保留', "App.dbBrowse('quota_exceptions')")}
      ${card('單位', s.units, '單位主管與領用上限', "App.go('units')")}
      ${card('庫存品項', s.items, s.lowStock ? `${s.lowStock} 個品項庫存偏低` : '庫存正常', "App.go('inventory')")}
      ${card('庫存進出紀錄', s.movements, '進貨、出庫、盤點', "App.dbBrowse('stock_movements')")}
      ${card('處理歷程', s.history, '每一筆核准、處理、修正', "App.dbBrowse('history')")}
      ${card('通知', s.notifications, `未讀 ${s.unreadNotifications}`, "App.dbBrowse('notifications')")}
      ${card('人員', s.users, '', "App.dbBrowse('users')")}
      ${card('流程', s.workflows, '', "App.dbBrowse('workflows')")}
      ${card('歸檔目標', s.archiveTargets, '', "App.dbTab('archives')")}
    </div>

    ${s.server ? serverStorage(s.server) : `
    <section class="${BOX} mt-4">
      <h3 class="font-extrabold text-lg mb-2">💽 儲存空間</h3>
      <div class="h-4 rounded-full bg-slate-200 overflow-hidden" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="儲存空間使用量">
        <div class="h-full ${pct > 80 ? 'bg-red-600' : 'bg-blue-700'}" style="width:${pct}%"></div>
      </div>
      <p class="mt-1 text-slate-700">已使用 ${(s.storageBytes / 1024).toFixed(1)} KB／約 ${(s.storageLimitBytes / 1024 / 1024).toFixed(0)} MB（${pct}%）。原型資料存在這台電腦的瀏覽器裡；接上後端後改存資料庫。</p>
    </section>`}

    <section class="${BOX} mt-4">${backupSection(auto)}</section>

    <section class="${BOX} mt-4">
      <h3 class="font-extrabold text-lg mb-2">🧹 資料整理</h3>
      <button onclick="App.purgeNotifications()" class="${BTN} border-slate-400 bg-white hover:bg-slate-100">清除舊的已讀通知</button>
    </section>`;
}

/** 資料表瀏覽（工具列 + 結果） */
export function browseView({ table, query, result }) {
  const def = DB_TABLES[table];
  const sortMark = (key) => (query.sort === key ? (query.dir === 'asc' ? ' ▲' : ' ▼') : '');
  const actions = (row, i) => {
    const out = [];
    if (table === 'records') {
      out.push(`<button onclick="App.openDetail('${esc(row.id)}')" class="min-h-[44px] px-3 rounded-lg border-2 border-slate-400 font-semibold hover:bg-slate-100">查看</button>`);
      out.push(`<button onclick="App.openAmend('${esc(row.id)}')" class="min-h-[44px] px-3 rounded-lg border-2 border-purple-600 text-purple-800 font-semibold hover:bg-purple-50">修正</button>`);
    }
    if (table === 'quota_exceptions') out.push(`<button onclick="App.openDetail('${esc(row.recordId)}')" class="min-h-[44px] px-3 rounded-lg border-2 border-slate-400 font-semibold hover:bg-slate-100">單據</button>`);
    if (table === 'units') out.push(`<button onclick="App.openUnitForm('${esc(row.id)}')" class="min-h-[44px] px-3 rounded-lg border-2 border-slate-400 font-semibold hover:bg-slate-100">編輯</button>`);
    if (table === 'history') out.push(`<button onclick="App.openDetail('${esc(row.recordId)}')" class="min-h-[44px] px-3 rounded-lg border-2 border-slate-400 font-semibold hover:bg-slate-100">單據</button>`);
    if (table === 'archive_targets') out.push(`<button onclick="App.openArchiveTargetForm('${esc(row.id)}')" class="min-h-[44px] px-3 rounded-lg border-2 border-slate-400 font-semibold hover:bg-slate-100">編輯</button>`);
    out.push(`<button onclick="App.showJson(${i})" class="min-h-[44px] px-3 rounded-lg border-2 border-slate-400 font-mono text-sm hover:bg-slate-100" aria-label="查看原始資料">{ }</button>`);
    return `<div class="flex gap-1 justify-end">${out.join('')}</div>`;
  };
  return `
    <section class="${BOX}">
      <div class="grid gap-3 sm:grid-cols-3">
        <div>
          <label for="db-table" class="block font-bold mb-1">資料表</label>
          <select id="db-table" class="${INPUT}" onchange="App.dbBrowse(this.value)">
            ${Object.entries(DB_TABLES).map(([k, t]) => `<option value="${k}" ${k === table ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
          </select>
        </div>
        <div class="sm:col-span-2">
          <label for="db-kw" class="block font-bold mb-1">搜尋（比對整列內容）</label>
          <input id="db-kw" type="search" value="${esc(query.keyword)}" placeholder="輸入任何文字…" class="${INPUT}" oninput="App.dbSearch(this.value)">
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 mt-3">
        <p class="text-lg font-semibold">共 ${result.total} 筆${result.pages > 1 ? `・第 ${result.page} / ${result.pages} 頁` : ''}</p>
        <div class="flex gap-2">
          <button onclick="App.exportTable('csv')" class="${BTN} border-green-700 text-green-800 hover:bg-green-50">⬇ CSV</button>
          <button onclick="App.exportTable('json')" class="${BTN} border-slate-400 hover:bg-slate-100">⬇ JSON</button>
        </div>
      </div>
    </section>
    <div data-keep-scroll="db-table" class="mt-3 bg-white rounded-2xl border-2 border-slate-200 overflow-x-auto">
      ${result.items.length ? `
      <table class="w-full text-left min-w-[640px]">
        <thead class="bg-slate-100 text-slate-700">
          <tr>
            ${def.columns.map(([key, label]) => `<th class="p-2"><button onclick="App.dbSort('${key}')" class="min-h-[44px] font-bold hover:underline" aria-label="依「${esc(colLabel(label))}」排序">${esc(colLabel(label))}${sortMark(key)}</button></th>`).join('')}
            <th class="p-2"><span class="sr-only">操作</span></th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
          ${result.items.map((row, i) => `<tr class="hover:bg-blue-50">
            ${def.columns.map(([key, , kind]) => `<td class="p-2 align-top">${cellHtml(row[key], kind)}</td>`).join('')}
            <td class="p-2 align-top">${actions(row, i)}</td>
          </tr>`).join('')}
        </tbody>
      </table>` : '<p class="p-8 text-center text-slate-600 text-lg">沒有資料</p>'}
    </div>
    ${pager(result.page, result.pages, 'App.dbPage')}`;
}

/* ======================================================================
 * 歸檔目標
 * ====================================================================== */
function archivesTab(archives = [], deleted = []) {
  return `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
      <p class="flex-1 min-w-[16rem] text-slate-700">流程最後一步會「歸檔到」這裡選的目標，並自動產生歸檔編號（代碼-年度-流水號）。「💾 電子歸檔」是預設，只存在系統裡、不需要紙本。
        <b>要不要印紙本、紙本放哪、哪個業務歸到哪，到「🗄️ 歸檔設定」用拖曳的比較快。</b></p>
      <div class="flex flex-wrap gap-2">
        <button onclick="App.jumpTo('archive-setup')" class="${BTN} border-blue-300 text-blue-800 hover:bg-blue-50">🗄️ 歸檔設定 <span aria-hidden="true">↗</span></button>
        <button onclick="App.openArchiveTargetForm()" class="${BTN} border-blue-700 bg-blue-700 text-white hover:bg-blue-800">＋ 新增歸檔目標</button>
      </div>
    </div>
    <div class="grid gap-3 md:grid-cols-2">
      ${archives.map((t) => `
        <section class="${BOX} ${t.active ? '' : 'bg-slate-50'}">
          <div class="flex flex-wrap items-start gap-2">
            <div class="flex-1 min-w-[160px]">
              <h3 class="text-lg font-extrabold">${ARCHIVE_KINDS[kindOf(t)].icon} ${esc(t.name)} <span class="font-mono text-slate-600">${esc(t.code)}</span>
                ${t.id === DEFAULT_ARCHIVE_TARGET_ID ? '<span class="ml-1 rounded-md bg-green-100 px-2 py-0.5 text-sm text-green-900">預設</span>' : ''}
                ${t.active ? '' : '<span class="ml-1 rounded-md bg-slate-200 px-2 py-0.5 text-sm text-slate-800">已停用</span>'}</h3>
              <p class="text-slate-700">${esc(archivePlace(t))}・${esc(retentionLabel(t.retention_years))}</p>
              ${t.note ? `<p class="text-sm text-slate-600">${esc(t.note)}</p>` : ''}
            </div>
            <div class="flex gap-2">
              <button onclick="App.openArchiveTargetForm('${esc(t.id)}')" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">編輯</button>
              <button onclick="App.toggleArchiveTarget('${esc(t.id)}')" class="min-h-[44px] px-3 rounded-xl border-2 font-semibold ${t.active ? 'border-amber-600 text-amber-800 hover:bg-amber-50' : 'border-green-700 text-green-800 hover:bg-green-50'}">${t.active ? '停用' : '啟用'}</button>
              <button onclick="App.deleteThing('archive', '${esc(t.id)}')" class="min-h-[44px] px-3 rounded-xl border-2 border-red-600 text-red-700 font-semibold hover:bg-red-50">🗑 刪除</button>
            </div>
          </div>
          <button onclick="App.goHistory({ archive: '${esc(t.id)}' })" class="mt-2 min-h-[44px] underline font-semibold text-blue-800">查看歸檔在這裡的單據 →</button>
        </section>`).join('')}
    </div>
    <p class="mt-2 text-sm text-slate-600">「停用」＝新流程不能選，已歸檔的照樣查得到；已經有單據歸檔的目標不能刪除（刪了就查不到），請用停用。</p>
    ${deletedSection({ kind: 'archive', title: '歸檔目標', rows: deleted, note: (r) => `<span class="font-mono text-sm">${esc(r.code)}</span>` })}`;
}

/** 紙本存放位置的一列（第一列不能刪；其他的可以按 ✕ 拿掉） */
export function archiveLocRow(name = '', i = 0) {
  return `
    <div class="flex gap-2">
      <input name="at-loc" ${i === 0 ? 'id="at-loc"' : `aria-label="第 ${i + 1} 個存放位置"`} value="${esc(name)}" maxlength="40" placeholder="例：B1 檔案室 C 櫃" list="at-loc-list" class="${INPUT} flex-1 min-w-0">
      ${i === 0 ? '' : '<button type="button" onclick="this.parentElement.remove()" title="不放這裡" aria-label="不放這裡" class="w-12 h-12 shrink-0 rounded-xl border-2 border-slate-300 text-red-800 hover:bg-red-50">✕</button>'}
    </div>`;
}

/**
 * @param {object|null} t 要修改的目標；null = 新增
 * @param {{ preset?: { kind?: string, location?: string }|null, locations?: string[], canToggle?: boolean }} [opts]
 *   preset：🗄️ 歸檔設定在某個區域按「＋ 新增」→ 先選好存放方式與地點；locations：已經有的存放地點（可以直接選）
 */
export function archiveTargetModal(t = null, { preset = null, locations = [], canToggle = false } = {}) {
  const isNew = !t;
  const base = t || { kind: preset?.kind === 'electronic' ? 'electronic' : 'paper', location: preset?.location || '' };
  return `
    <form id="at-form" class="p-5 space-y-4" novalidate>
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">${isNew ? '＋ 新增歸檔目標' : `編輯：${esc(t.name)}`}</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <div class="grid grid-cols-3 gap-3">
        <div class="col-span-2"><label for="at-name" class="block font-bold mb-1">名稱</label><input id="at-name" value="${esc(t?.name || '')}" maxlength="20" placeholder="例：交通車使用紀錄" class="${INPUT}"></div>
        <div><label for="at-code" class="block font-bold mb-1">代碼</label>
          ${isNew ? `<input id="at-code" maxlength="4" placeholder="例：CAR" autocapitalize="characters" class="${INPUT} font-mono uppercase">`
            : `<p class="min-h-[48px] flex items-center font-mono font-bold">${esc(t.code)}</p>`}
        </div>
      </div>
      <fieldset>
        <legend class="font-bold mb-1">存放方式</legend>
        ${t?.builtin ? '<p class="text-sm text-slate-600 mb-1">這是預設的電子歸檔（新增的申請業務會先歸到這裡）；改成紙本會先問你。</p>' : ''}${['electronic', 'paper'].map((k) => `
          <label class="flex items-start gap-3 min-h-[48px] py-1 cursor-pointer">
            <input type="radio" name="at-kind" value="${k}" class="w-6 h-6 mt-0.5 accent-blue-700" ${kindOf(base) === k ? 'checked' : ''}
              onchange="document.getElementById('at-loc-wrap').classList.toggle('hidden', this.value === 'electronic')">
            <span><b>${ARCHIVE_KINDS[k].icon} ${ARCHIVE_KINDS[k].label}</b><span class="block text-sm text-slate-600">${ARCHIVE_KINDS[k].hint}</span></span>
          </label>`).join('')}
      </fieldset>
      <div id="at-loc-wrap" class="${kindOf(base) === 'electronic' ? 'hidden' : ''}"><label for="at-loc" class="block font-bold mb-1">紙本存放位置</label>
        <div id="at-locs" class="space-y-2">${(placesOf(base).length ? placesOf(base) : ['']).map((n, i) => archiveLocRow(n, i)).join('')}</div>
        <button type="button" onclick="App.atAddLoc()" class="mt-2 min-h-[44px] px-3 rounded-xl border-2 border-dashed border-amber-500 bg-white text-amber-900 font-semibold hover:bg-amber-50">＋ 再放一個地點（紙本同時存兩個地方）</button>
        ${locations.length ? `<datalist id="at-loc-list">${locations.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
          <p class="text-sm text-slate-600 mt-1">可以直接選已經有的存放地點，或打一個新的。</p>` : ''}</div>
      <div><label for="at-years" class="block font-bold mb-1">保存年限（年，0 = 永久保存）</label><input id="at-years" type="number" inputmode="numeric" min="0" max="100" value="${esc(t?.retention_years ?? 3)}" class="${INPUT}"></div>
      <div><label for="at-note" class="block font-bold mb-1">備註（選填）</label><input id="at-note" value="${esc(t?.note || '')}" maxlength="60" class="${INPUT}"></div>
      <p class="text-slate-600">代碼會用在歸檔編號（例如 CAR-${new Date().getFullYear()}-0001），建立後不可修改。</p>
      <p id="at-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      ${canToggle ? `
        <div class="flex flex-wrap gap-2 border-t-2 border-slate-200 pt-3">
          <button type="button" onclick="UI.closeModal(); App.toggleArchiveTarget('${esc(t.id)}')" class="min-h-[44px] px-3 rounded-xl border-2 font-semibold ${t.active ? 'border-amber-600 text-amber-800 hover:bg-amber-50' : 'border-green-700 text-green-800 hover:bg-green-50'}">${t.active ? '停用' : '恢復啟用'}</button>
          <button type="button" onclick="UI.closeModal(); App.deleteThing('archive', '${esc(t.id)}')" class="min-h-[44px] px-3 rounded-xl border-2 border-red-600 text-red-700 font-semibold hover:bg-red-50">🗑 刪除</button>
        </div>` : ''}
      <div class="flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 ${BTN} border-slate-400 hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-1 ${BTN} border-blue-700 bg-blue-700 text-white hover:bg-blue-800">儲存</button>
      </div>
    </form>`;
}

/* ======================================================================
 * 資料修正
 * ====================================================================== */
export function amendModal(rec, archives = []) {
  const finished = !isActive(rec);
  const options = archives.filter((t) => t.active || t.id === rec.archive?.targetId);
  return `
    <form id="amend-form" class="flex flex-col" novalidate>
      <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3 z-10">
        <h2 class="flex-1 text-xl font-extrabold">✏️ 修正資料：<span class="font-mono">${esc(rec.id)}</span></h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <div class="px-5 py-4 space-y-5">
        <p class="rounded-xl border-2 border-purple-300 bg-purple-50 p-3">修改內容會連同原因記錄在單據歷程，申請人與處理人都看得到。</p>
        ${rec.snapshot.fields.map((f) => fieldHtml(f, rec.data[f.key], 'am')).join('')}
        ${finished ? `
          <div>
            <label for="am-archive" class="block font-bold mb-1">歸檔目標</label>
            <select id="am-archive" class="${INPUT}">
              <option value="">${rec.archive ? '（不變更）' : '（不歸檔）'}</option>
              ${options.map((t) => `<option value="${esc(t.id)}" ${rec.archive?.targetId === t.id ? 'selected' : ''}>${esc(t.name)}（${esc(t.code)}）${t.active ? '' : '〔已停用〕'}</option>`).join('')}
            </select>
            <p class="text-sm text-slate-600 mt-1">${rec.archive ? `目前：${esc(rec.archive.targetName)}・${esc(rec.archive.archiveNo)}。` : '這張單目前沒有歸檔。'}改到其他目標會產生新的歸檔編號。</p>
          </div>` : '<p class="text-slate-600">單據尚未結案，結案後才能變更歸檔目標。</p>'}
        <div>
          <label for="am-reason" class="block font-bold mb-1">修正原因 <span class="text-red-700">*（必填）</span></label>
          <textarea id="am-reason" rows="2" maxlength="200" class="${INPUT} py-2" placeholder="例：申請人填錯數量，經電話確認為 5 箱"></textarea>
        </div>
        <p id="am-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      </div>
      <div class="sticky bottom-0 bg-white border-t-2 border-slate-200 px-5 py-3 flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 ${BTN} border-slate-400 hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-[2] ${BTN} border-purple-700 bg-purple-700 text-white hover:bg-purple-800">儲存修正</button>
      </div>
    </form>`;
}

export function jsonModal(title, obj) {
  return `
    <div class="p-5">
      <div class="flex items-center gap-3 mb-3">
        <h2 class="flex-1 text-xl font-extrabold">${esc(title)}</h2>
        <button onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <pre class="max-h-[70vh] overflow-auto rounded-xl bg-slate-900 text-slate-100 p-3 text-sm leading-relaxed whitespace-pre-wrap break-all">${esc(JSON.stringify(obj, null, 2))}</pre>
    </div>`;
}
