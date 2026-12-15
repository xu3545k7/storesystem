/**
 * 權限定義：每個權限用兩種方式之一設定（只能選一種）
 *   🪜 依層級：「從哪一層以上開始有」—— 例如：匯出報表 → 組長以上；'' = 還沒設定（只有系統管理員）
 *   👤 指定人員：map['@people'][權限] = 對象清單（人、整個單位、單位的職稱…，同「誰可以申請」的寫法）
 *      有指定人員時，那個權限的層級一律是 ''（兩種只能選一種）
 * 系統管理員（user.role === 'admin'）一律擁有全部權限。
 * 對應資料表 rank_permissions（見 db/schema.sql）；舊的 role_permissions 只在升級時讀取
 *
 * 「誰可以發起」「誰審核 / 處理」「通知誰」不在這裡，而是每個流程自己設定（流程設定畫面）。
 * 被指派到的人，自動可以檢視與處理該單據。
 */
import { ASSIGNABLE_ROLES } from './constants.js';
import { slotMatches } from './assignees.js';

export const PERMISSION_DEFS = [
  { key: 'record.view_all',  group: '單據',     short: '看全部單據', label: '檢視「全部業務」的所有單據（個別業務可在「🔐 資料權限」開放）' },
  { key: 'record.on_behalf', group: '單據',     short: '幫別人填單', label: '申請時可以選「代誰申請」：幫同事填單送出（例如他不會用電腦、在外面），單據記「由 X 代 Y 申請」，進度照樣通知申請人（可看到能申請這個業務的人）' },
  { key: 'record.proxy_act', group: '單據',     short: '代理處理', label: '代理處理任何步驟：不是自己承辦的也能處理（例如承辦人請假、或沒有人負責時），紀錄會標「（代理）」' },
  { key: 'record.void',      group: '單據',     short: '作廢單據', label: '把還沒結束的單據作廢（例如重複送出、送錯業務、已經不需要）：要寫原因，流程停止，通知申請人和正在處理的人；單據留著、標「已作廢」' },
  { key: 'report.view',      group: '報表',     short: '看全部報表', label: '📊 報表：看全部倉庫的領用統計、庫存概況、各業務的申請統計（沒有的話只看得到自己看得到的倉庫、自己管的單位）' },
  { key: 'report.export',    group: '報表',     short: '匯出報表', label: '匯出報表（📊 報表、📋 歷史紀錄的 Excel／CSV）' },
  { key: 'inventory.view',   group: '庫存',     short: '查看庫存', label: '查看庫存：所有倉庫的剩餘數量與進出紀錄，填單時也看得到剩多少（只開放某個倉庫，到「🔐 資料權限」設定）' },
  { key: 'inventory.manage', group: '庫存',     short: '管理庫存', label: '管理庫存：所有倉庫的進貨、盤點（匯入／直接修改盤存表）、品項與圖片（低於最低庫存時會收到通知；只開放某個倉庫，到「🔐 資料權限」設定）' },
  { key: 'asset.view',       group: '財產',     short: '查看財產', label: '查看全部財產：清冊、保管人、異動紀錄、盤點結果（保管人本來就看得到自己保管的）' },
  { key: 'asset.manage',     group: '財產',     short: '管理財產', label: '管理財產：登錄、移交保管人、送修／報廢、開始盤點（回報問題時會收到通知）' },
  { key: 'asset.category',   group: '財產',     short: '管理財產類別', label: '新增、修改、停用、刪除財產的類別（例如：醫療設備、病床）；類別代碼會用在財產編號' },
  { key: 'link.manage',      group: '庫存',     short: '資料關聯', label: '🔗 資料關聯：把不同倉庫裡同一個東西的品項（或同一種財產）連起來、確認系統的建議；關聯圖和總表看得到的人都能看、能匯出' },
  { key: 'warehouse.manage', group: '庫存',     short: '新增／修改倉庫', label: '新增倉庫、修改倉庫名稱與位置、停用倉庫' },
  { key: 'location.manage',  group: '庫存',     short: '管理地點', label: '📍 地點管理：新增、改名、刪除地點，把倉庫拖到別的地點（倉庫依地點分類，例如「行政大樓5樓」）' },
  { key: 'register.manage',  group: '單據',     short: '設定登記表', label: '📒 登記表：新增登記表、自訂欄位（名稱、類型、必填、選項）、設定誰可以登記／看全部／修改全部的列、登記的人能不能改自己的；看得到、改得到每個登記表的全部內容' },
  { key: 'announcement.manage', group: '公告通知', short: '管理公告', label: '📢 發布、修改、下架、刪除首頁公告（過期時間由發布的人定，不能超過「公告期限規則」的最長天數）' },
  { key: 'announcement.policy', group: '公告通知', short: '公告期限規則', label: '⏳ 設定公告最長可以顯示幾天（發布的人只能在這個範圍內選過期時間）' },
  { key: 'notify.quick',     group: '公告通知', short: '快速通知', label: '📣 快速通知：直接發通知給選的人、整個單位或某個職稱（會出現在對方的 🔔 通知；可看到成員名單）' },
  { key: 'workflow.manage',  group: '系統管理', short: '設定流程', label: '設定流程與通知人（可看到成員名單）' },
  { key: 'archive.manage',   group: '系統管理', short: '歸檔設定', label: '🗄️ 歸檔設定：新增、修改歸檔目標，設定要不要印紙本、紙本放在哪個存放地點，把申請業務拖到要歸檔的地方' },
  { key: 'user.manage',      group: '系統管理', short: '管理人員帳號', label: '管理人員帳號與權限（可看到成員名單）' },
  { key: 'delegation.manage', group: '系統管理', short: '設定職務代理人', label: '幫別人設定職務代理人（請假時，輪到他的單由誰代理）；自己的代理人每個人都能設定（可看到成員名單）' },
  { key: 'permission.grant', group: '系統管理', short: '臨時開權限', label: '在組織圖上幫某個人短暫（或永久）開啟他層級原本沒有的權限，可以隨時收回；只能開自己有的權限、不能開給自己（可看到成員名單）' },
  { key: 'unit.manage',      group: '系統管理', short: '設定單位', label: '設定單位、單位主管與領用上限（可看到成員名單）' },
  { key: 'access.manage',    group: '系統管理', short: '設定資料權限', label: '🔐 資料權限：設定誰能查看／管理哪個倉庫、誰能查看哪個業務的全部單據（可看到成員名單）' },
  { key: 'audit.view',       group: '系統管理', short: '查看操作紀錄', label: '📜 操作紀錄：誰在什麼時候做了什麼（登入、改人員與組織、送單審核、進貨盤點…）（可看到成員名單）' },
  { key: 'storage.manage',   group: '系統管理', short: '存放位置', label: '💽 存放位置：看資料、備份、電子歸檔檔案放在哪裡（例如 NAS）、有沒有連上、剩多少空間；搬到別的位置、開關「歸檔與申請紀錄存成檔案」' },
  { key: 'server.manage',    group: '系統管理', short: '系統開關', label: '🖥️ 系統開關：開機自動開啟、從網頁關閉或重新啟動整個系統（關掉後大家都不能用，要到架系統的電腦再開）' },
  { key: 'public.manage',    group: '系統管理', short: '公開網址', label: '🌐 公開網址：開關「從辦公室外面也連得到」（Cloudflare 臨時通道，https 加密）' },
  { key: 'data.manage',      group: '系統管理', short: '資料庫管理', label: '資料庫管理：瀏覽全部資料、修正單據、歸檔目標、備份還原（可看到成員名單）' },
  { key: 'settings.manage',  group: '系統管理', short: '修改用詞', label: '修改系統用詞（例如「剩餘可領」「最低庫存」等名稱）' },
  { key: 'trash.manage',     group: '系統管理', short: '設定保留天數', label: '設定已刪除的資料保留幾天（之後自動永久刪除，不能再恢復）；手動永久刪除照各種資料原本的刪除權限' },
  { key: 'system.reset',     group: '系統管理', short: '重置假資料', label: '重置假資料' },
];

export const PERMISSION_KEYS = PERMISSION_DEFS.map((p) => p.key);

/** 預設：哪一層以上有這個權限（沒列出的 = 只有系統管理員） */
export const DEFAULT_RANK_PERMISSIONS = { 'report.export': 'rk_lead', 'report.view': 'rk_head', 'announcement.manage': 'rk_lead', 'inventory.view': 'rk_head' };

/** 👤 指定人員的設定放在 map 的這一格：{ 權限: 對象清單 } */
export const PEOPLE_KEY = '@people';
export const PEOPLE_MAX = 200;
/** 某個權限指定的人（對象清單）；不是「指定人員」就是 [] */
export const permPeople = (map, key) => (Array.isArray(map?.[PEOPLE_KEY]?.[key]) ? map[PEOPLE_KEY][key] : []);
/** 某個權限怎麼設定的：'people' 指定人員／'rank' 依層級／'' 還沒設定（只有系統管理員） */
export const permModeOf = (map, key) => (permPeople(map, key).length ? 'people' : map?.[key] ? 'rank' : '');

/** 正規化：只留已知權限；層級不存在就當「還沒設定」；指定人員和層級只能選一種（有指定人員 → 層級清掉） */
export function normalizeRankPermissions(map = {}, rankIds = null) {
  const out = {};
  const people = {};
  for (const k of PERMISSION_KEYS) {
    const v = String(map?.[k] ?? '');
    out[k] = v && (!rankIds || rankIds.includes(v)) ? v : '';
    const list = Array.isArray(map?.[PEOPLE_KEY]?.[k]) ? [...new Set(map[PEOPLE_KEY][k].map(String).filter(Boolean))].slice(0, PEOPLE_MAX) : [];
    if (list.length) { people[k] = list; out[k] = ''; }
  }
  out[PEOPLE_KEY] = people;
  return out;
}

/**
 * 某人擁有的權限：系統管理員全部；其他人看他的層級有沒有達到門檻，
 * 再加上「臨時開啟」給他、還沒到期也沒被收回的權限
 * @param {object} user @param {Record<string,string>} rankPerms @param {object|null} org createOrg 的結果
 * @param {object[]} [grants] 臨時開啟的紀錄（permission_grants）；不給就只看層級
 * @param {number} [now] 現在時間（毫秒）
 */
export function permissionsFor(user, rankPerms, org, grants = [], now = Date.now()) {
  if (!user) return [];
  if (user.role === 'admin') return [...PERMISSION_KEYS];
  const level = org ? org.userLevel(user) : 0;
  const extra = grantedPermsOf(user, grants, now);
  const people = rankPerms?.[PEOPLE_KEY] || {};
  return PERMISSION_KEYS.filter((k) => {
    if (extra.includes(k)) return true;
    if (people[k]?.length) return people[k].some((slot) => slotMatches(slot, user, null, org)); // 👤 指定人員
    const need = rankPerms?.[k] && org ? org.levelOf(rankPerms[k]) : 0;
    return need > 0 && level >= need;
  });
}

/* ---------- 另外開的權限（permission_grants）：層級原本沒有，短暫（或永久）開給某個人、或整個單位 ---------- */

/**
 * 一筆紀錄：{ id, userId 或 unitId（二選一）, perms: string[], from, until（'' = 永久）, reason, grantedBy, grantedByName, grantedAt,
 *            revokedAt?, revokedBy?, revokedByName? }
 *   unitId：開給整個單位 —— 現在和以後在這個單位的人都有（離開這個單位就沒有）
 * 狀態：active 有效中／expired 時間到了／revoked 被收回
 */
export function grantStatus(g, now = Date.now()) {
  if (!g) return 'expired';
  if (g.revokedAt) return 'revoked';
  if (g.until && Date.parse(g.until) <= now) return 'expired';
  return 'active';
}
export const grantActive = (g, now = Date.now()) => grantStatus(g, now) === 'active';

/**
 * 這筆是不是給這個人的：開給他本人，或開給他所在的整個單位
 * @param {object|string} user 人（或只給 id：只看開給本人的）
 */
export function grantAppliesTo(g, user) {
  if (!g || !user) return false;
  const id = typeof user === 'string' ? user : user.id;
  const unitId = typeof user === 'string' ? '' : user.unitId || '';
  return (!!g.userId && g.userId === id) || (!!g.unitId && g.unitId === unitId);
}

/** 某人現在另外開著的權限（開給他的＋開給他整個單位的） */
export function grantedPermsOf(user, grants = [], now = Date.now()) {
  const out = new Set();
  (grants || []).forEach((g) => {
    if (grantAppliesTo(g, user) && grantActive(g, now)) (g.perms || []).forEach((k) => { if (PERMISSION_KEYS.includes(k)) out.add(k); });
  });
  return [...out];
}

/** 開多久（畫面上的選項）：'' = 永久 */
export const GRANT_DURATIONS = [
  { id: '1h', label: '1 小時' },
  { id: 'today', label: '到今天結束' },
  { id: '1d', label: '1 天' },
  { id: '3d', label: '3 天' },
  { id: '1w', label: '1 週' },
  { id: '1m', label: '1 個月' },
  { id: 'custom', label: '自訂到…' },
  { id: 'forever', label: '永久（直到收回）' },
];

/**
 * 選的「開多久」→ 到什麼時候（ISO；永久回傳 ''；自訂沒填或格式不對回傳 null）
 * @param {string} choice GRANT_DURATIONS 的 id @param {number} now @param {string} [custom] 自訂：2026-12-10T18:00（本地時間）
 */
export function grantUntil(choice, now = Date.now(), custom = '') {
  const d = new Date(now);
  const H = 3600000;
  switch (choice) {
    case '1h': return new Date(now + H).toISOString();
    case 'today': d.setHours(23, 59, 59, 0); return d.toISOString();
    case '1d': return new Date(now + 24 * H).toISOString();
    case '3d': return new Date(now + 72 * H).toISOString();
    case '1w': return new Date(now + 168 * H).toISOString();
    case '1m': d.setMonth(d.getMonth() + 1); return d.toISOString();
    case 'forever': return '';
    case 'custom': {
      const t = custom ? Date.parse(custom) : NaN;
      return Number.isFinite(t) ? new Date(t).toISOString() : null;
    }
    default: return null;
  }
}

/** 還剩多久（畫面用）：「還有 45 分鐘」「還有 3 小時」「還有 2 天」「永久」 */
export function grantRemaining(g, now = Date.now()) {
  if (!g?.until) return '永久';
  const m = Math.ceil((Date.parse(g.until) - now) / 60000);
  if (m <= 0) return '已到期';
  if (m < 60) return `還有 ${m} 分鐘`;
  if (m < 1440) return `還有 ${Math.floor(m / 60)} 小時`;
  return `還有 ${Math.floor(m / 1440)} 天`;
}

/**
 * 從舊的「角色權限」換算成層級門檻（升級用）：
 * 每個權限取「原本有這個權限的人」裡最低的層級；這些人都沒有層級 → 只有系統管理員
 */
export function rankPermissionsFromRoles(rolePerms = {}, users = [], org = null) {
  const out = {};
  for (const k of PERMISSION_KEYS) {
    const holders = users.filter((u) => u.active && u.role !== 'admin' && (rolePerms[u.role] || []).includes(k));
    const levels = holders.map((u) => ({ id: org?.rankIdOf(u), lv: org?.userLevel(u) || 0 })).filter((x) => x.lv > 0);
    out[k] = levels.length ? levels.sort((a, b) => a.lv - b.lv)[0].id : '';
  }
  return out;
}

/** （舊版）角色 → 權限清單；只在升級舊資料時使用 */
export const DEFAULT_ROLE_PERMISSIONS = {
  staff:   [],
  // 「看得到哪些資料」改在「🔐 資料權限」依倉庫、依業務個別設定
  manager: ['report.export', 'announcement.manage'],
  admin:   [...PERMISSION_KEYS], // 管理員固定擁有全部權限
};

/** 正規化角色權限表：補齊缺少的角色、移除未知權限、管理員固定全權（避免無人能管理） */
export function normalizeRolePermissions(map = {}) {
  const out = {};
  for (const role of ASSIGNABLE_ROLES) {
    const list = Array.isArray(map[role]) ? map[role] : (DEFAULT_ROLE_PERMISSIONS[role] || []);
    out[role] = [...new Set(list.filter((k) => PERMISSION_KEYS.includes(k)))];
  }
  out.admin = [...PERMISSION_KEYS];
  return out;
}
