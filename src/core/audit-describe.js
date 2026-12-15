/**
 * 📜 操作紀錄：把 audit.log 的一筆（方法＋路徑＋結果）翻成看得懂的一句話
 *   例如 PATCH /users/u4 { unitId: 'unit_3a', title: '照服員' } → 「修改人員「系統管理員」：單位→一堂、職稱→照服員」
 * names：代號 → 名稱（伺服器依紀錄裡出現的代號查好，見 local-data-source.js 的 audit.context）
 */

export const AUDIT_CATS = [
  { key: 'login', label: '🔑 登入與安全' },
  { key: 'people', label: '👥 人員與組織' },
  { key: 'records', label: '📝 申請單' },
  { key: 'stock', label: '📦 庫存' },
  { key: 'assets', label: '🏷️ 財產' },
  { key: 'settings', label: '⚙️ 設定' },
  { key: 'system', label: '🛠️ 系統' },
];

const DECISIONS = { approve: '核准', reject: '退回', execute: '完成處理', confirm: '確認', problem: '回報問題' };

/** 規則：[方法, 路徑樣式, 類別, (參數, 紀錄, 名稱) => 句子]；路徑樣式的 :id 會對到一段 */
const RULES = [
  ['POST', '/auth/login', 'login', (p, e) => (e.status === 200 ? '登入' : e.status === 429 ? '登入失敗太多次，暫時鎖住' : '登入失敗（帳號或密碼不對）')],
  ['POST', '/auth/logout', 'login', () => '登出'],
  ['PATCH', '/auth/me', 'login', () => '改自己的帳號或密碼'],
  ['POST', '/auth/forgot-password', 'login', () => '申請忘記密碼'],
  ['POST', '/password-resets/:id/approve', 'people', (p, e, N) => `核准忘記密碼、發暫時密碼：${N(p.id)}`],
  ['POST', '/password-resets/:id/reject', 'people', (p, e, N) => `不核准忘記密碼：${N(p.id)}`],

  ['POST', '/users', 'people', (p, e, N) => `新增人員${e.ref ? `「${N(e.ref)}」` : ''}`],
  ['POST', '/users/import', 'people', (p, e) => (e.detail?.dryRun ? '📥 檢查要匯入的人員（預覽）' : '📥 從 Excel 匯入人員')],
  ['PATCH', '/users/:id', 'people', (p, e, N) => `修改人員「${N(p.id)}」${userDetail(e.detail, N)}`],
  ['DELETE', '/users/:id', 'people', (p, e, N) => `刪除人員「${N(p.id)}」`],
  ['POST', '/users/:id/restore', 'people', (p, e, N) => `恢復人員「${N(p.id)}」`],
  ['POST', '/users/:id/purge', 'people', (p, e, N) => `永久刪除人員「${N(p.id)}」`],
  ['PUT', '/users/order', 'people', () => '調整人員的排列順序'],
  ['PUT', '/org', 'people', () => '儲存組織圖（層級、職稱、單位順序）'],
  ['POST', '/units', 'people', (p, e, N) => `新增單位${e.ref ? `「${N(e.ref)}」` : ''}`],
  ['PUT', '/units/:id', 'people', (p, e, N) => `修改單位「${N(p.id)}」（名稱、主管、領用上限…）`],
  ['DELETE', '/units/:id', 'people', (p, e, N) => `刪除單位「${N(p.id)}」`],
  ['POST', '/units/:id/restore', 'people', (p, e, N) => `恢復單位「${N(p.id)}」`],
  ['POST', '/units/:id/purge', 'people', (p, e, N) => `永久刪除單位「${N(p.id)}」`],
  ['POST', '/permission-grants', 'people', (p, e, N) => `臨時開權限${e.ref ? `：${N(e.ref)}` : ''}`],
  ['POST', '/permission-grants/:id/revoke', 'people', (p, e, N) => `收回臨時權限：${N(p.id)}`],
  ['POST', '/delegations', 'people', (p, e, N) => `設定職務代理人${e.ref ? `：${N(e.ref)}` : ''}`],
  ['POST', '/delegations/:id/cancel', 'people', (p, e, N) => `取消職務代理：${N(p.id)}`],

  ['POST', '/records', 'records', (p, e, N) => `送出申請${e.ref ? ` ${N(e.ref)}` : ''}`],
  ['POST', '/records/:id/actions', 'records', (p, e, N) => `${DECISIONS[e.detail?.decision] || '處理'} ${N(p.id)}`],
  ['POST', '/records/:id/resubmit', 'records', (p, e, N) => `補正後重新送出 ${N(p.id)}`],
  ['POST', '/records/:id/withdraw', 'records', (p, e, N) => `撤回 ${N(p.id)}`],
  ['POST', '/records/:id/remind', 'records', (p, e, N) => `催辦 ${N(p.id)}`],
  ['POST', '/admin/records/:id/amend', 'records', (p, e, N) => `修正單據 ${N(p.id)}（資料庫管理）`],

  ['POST', '/inventory/items', 'stock', (p, e, N) => `新增品項${e.ref ? `「${N(e.ref)}」` : ''}`],
  ['PUT', '/inventory/items/:id', 'stock', (p, e, N) => `修改品項「${N(p.id)}」`],
  ['DELETE', '/inventory/items/:id', 'stock', (p, e, N) => `刪除品項「${N(p.id)}」`],
  ['PUT', '/inventory/types', 'stock', () => '修改品項類型（🗂️ 類型設定）'],
  ['POST', '/registers', 'records', () => '新增登記表（📒 登記表）'],
  ['PUT', '/registers/:id', 'records', (p, e, N) => `修改登記表「${N(p.id)}」的欄位或權限`],
  ['DELETE', '/registers/:id', 'records', (p, e, N) => `刪除登記表「${N(p.id)}」`],
  ['POST', '/registers/:id/restore', 'records', (p, e, N) => `恢復登記表「${N(p.id)}」`],
  ['POST', '/registers/:id/purge', 'records', (p, e, N) => `永久刪除登記表「${N(p.id)}」`],
  ['POST', '/registers/:id/rows', 'records', (p, e, N) => `在「${N(p.id)}」登記一筆`],
  ['POST', '/registers/:id/import', 'records', (p, e, N) => `匯入資料到「${N(p.id)}」`],
  ['POST', '/registers/:id/rows/remove', 'records', (p, e, N) => `刪除「${N(p.id)}」的好幾列（匯入復原）`],
  ['PUT', '/register-rows/:id', 'records', (p, e, N) => `修改登記：${N(p.id)}`],
  ['PATCH', '/register-rows/:id', 'records', (p, e, N) => `直接修改登記的一格：${N(p.id)}`],
  ['DELETE', '/register-rows/:id', 'records', (p, e, N) => `刪除登記：${N(p.id)}`],
  ['POST', '/register-rows/:id/restore', 'records', (p, e, N) => `復原登記：${N(p.id)}`],
  ['POST', '/inventory/items/:id/restore', 'stock', (p, e, N) => `恢復品項「${N(p.id)}」`],
  ['POST', '/inventory/items/:id/purge', 'stock', (p, e, N) => `永久刪除品項「${N(p.id)}」`],
  ['POST', '/inventory/receipts', 'stock', (p, e, N) => `進貨入庫${e.detail?.warehouseId ? `（${N(e.detail.warehouseId)}）` : ''}`],
  ['POST', '/inventory/adjustments', 'stock', (p, e, N) => `調整庫存數量${e.detail?.warehouseId ? `（${N(e.detail.warehouseId)}）` : ''}`],
  ['POST', '/inventory/transfers', 'stock', () => '倉庫之間調撥'],
  ['POST', '/warehouses/:id/stocktake', 'stock', (p, e, N) => `盤點「${N(p.id)}」`],
  ['PUT', '/warehouses/:id/stocktake', 'stock', (p, e, N) => `直接修改「${N(p.id)}」的盤存表`],
  ['POST', '/warehouses', 'stock', (p, e, N) => `新增倉庫${e.ref ? `「${N(e.ref)}」` : ''}`],
  ['PUT', '/warehouses/:id', 'stock', (p, e, N) => `修改倉庫「${N(p.id)}」（名稱、地點、誰可以管理…）`],
  ['DELETE', '/warehouses/:id', 'stock', (p, e, N) => `刪除倉庫「${N(p.id)}」`],
  ['POST', '/warehouses/:id/restore', 'stock', (p, e, N) => `恢復倉庫「${N(p.id)}」`],
  ['POST', '/warehouses/:id/purge', 'stock', (p, e, N) => `永久刪除倉庫「${N(p.id)}」`],
  ['POST', '/locations', 'stock', () => '新增地點'],
  ['PUT', '/locations', 'stock', () => '修改地點名稱'],
  ['POST', '/locations/move', 'stock', () => '倉庫換地點'],
  ['POST', '/locations/remove', 'stock', () => '刪除地點'],
  ['PUT', '/settings/stocktake', 'stock', () => '修改盤點設定'],
  ['POST', '/settings/setup/finish', 'people', () => '完成系統初始設定'],

  ['POST', '/assets', 'assets', (p, e, N) => `登錄財產${e.ref ? `「${N(e.ref)}」` : ''}`],
  ['PUT', '/assets/:id', 'assets', (p, e, N) => `修改財產「${N(p.id)}」`],
  ['DELETE', '/assets/:id', 'assets', (p, e, N) => `刪除財產「${N(p.id)}」`],
  ['POST', '/assets/:id/restore', 'assets', (p, e, N) => `恢復財產「${N(p.id)}」`],
  ['POST', '/assets/:id/purge', 'assets', (p, e, N) => `永久刪除財產「${N(p.id)}」`],
  ['POST', '/assets/:id/transfer', 'assets', (p, e, N) => `移交財產「${N(p.id)}」給新的保管人`],
  ['POST', '/assets/:id/cancel-transfer', 'assets', (p, e, N) => `取消移交「${N(p.id)}」`],
  ['POST', '/assets/:id/respond', 'assets', (p, e, N) => `回覆移交「${N(p.id)}」（接收或拒絕）`],
  ['POST', '/assets/:id/status', 'assets', (p, e, N) => `改財產狀態「${N(p.id)}」（送修、報廢…）`],
  ['POST', '/assets/:id/report', 'assets', (p, e, N) => `回報財產問題「${N(p.id)}」`],
  ['POST', '/assets/:id/resolve-report', 'assets', (p, e, N) => `處理財產問題回報「${N(p.id)}」`],
  ['POST', '/assets/:id/check', 'assets', (p, e, N) => `盤點財產「${N(p.id)}」`],
  ['POST', '/assets/checks', 'assets', () => '開始財產盤點'],
  ['POST', '/assets/checks/:id/close', 'assets', () => '結束財產盤點'],
  ['POST', '/asset-categories', 'assets', () => '新增財產類別'],
  ['PUT', '/asset-categories/:id', 'assets', (p, e, N) => `修改財產類別「${N(p.id)}」`],
  ['DELETE', '/asset-categories/:id', 'assets', (p, e, N) => `刪除財產類別「${N(p.id)}」`],
  ['POST', '/asset-categories/:id/restore', 'assets', (p, e, N) => `恢復財產類別「${N(p.id)}」`],
  ['POST', '/asset-categories/:id/purge', 'assets', (p, e, N) => `永久刪除財產類別「${N(p.id)}」`],

  ['POST', '/workflows', 'settings', (p, e, N) => `新增申請業務${e.ref ? `「${N(e.ref)}」` : ''}`],
  ['PUT', '/workflows/:id', 'settings', (p, e, N) => `修改申請業務「${N(p.id)}」（流程、表單…）`],
  ['DELETE', '/workflows/:id', 'settings', (p, e, N) => `刪除申請業務「${N(p.id)}」`],
  ['POST', '/workflows/:id/restore', 'settings', (p, e, N) => `恢復申請業務「${N(p.id)}」`],
  ['POST', '/workflows/:id/purge', 'settings', (p, e, N) => `永久刪除申請業務「${N(p.id)}」`],
  ['PUT', '/workflows/:id/viewers', 'settings', (p, e, N) => `設定誰能看「${N(p.id)}」的全部單據`],
  ['PUT', '/workflows/:id/start-by', 'settings', (p, e, N) => `設定誰可以申請「${N(p.id)}」`],
  ['POST', '/workflow-templates', 'settings', () => '新增流程範本'],
  ['PUT', '/workflow-templates/:id', 'settings', (p, e, N) => `修改流程範本「${N(p.id)}」`],
  ['DELETE', '/workflow-templates/:id', 'settings', (p, e, N) => `刪除流程範本「${N(p.id)}」`],
  ['POST', '/workflow-templates/:id/restore', 'settings', (p, e, N) => `恢復流程範本「${N(p.id)}」`],
  ['POST', '/workflow-templates/:id/purge', 'settings', (p, e, N) => `永久刪除流程範本「${N(p.id)}」`],
  ['POST', '/announcements', 'settings', (p, e, N) => `發布公告${e.ref ? `「${N(e.ref)}」` : ''}`],
  ['PUT', '/announcements/:id', 'settings', (p, e, N) => `修改公告「${N(p.id)}」`],
  ['DELETE', '/announcements/:id', 'settings', (p, e, N) => `刪除公告「${N(p.id)}」`],
  ['POST', '/announcements/:id/restore', 'settings', (p, e, N) => `恢復公告「${N(p.id)}」`],
  ['POST', '/announcements/:id/purge', 'settings', (p, e, N) => `永久刪除公告「${N(p.id)}」`],
  ['POST', '/archive-targets', 'settings', () => '新增歸檔目標'],
  ['PUT', '/archive-targets/:id', 'settings', (p, e, N) => `修改歸檔目標「${N(p.id)}」`],
  ['DELETE', '/archive-targets/:id', 'settings', (p, e, N) => `刪除歸檔目標「${N(p.id)}」`],
  ['POST', '/archive-targets/:id/restore', 'settings', (p, e, N) => `恢復歸檔目標「${N(p.id)}」`],
  ['POST', '/archive-targets/:id/purge', 'settings', (p, e, N) => `永久刪除歸檔目標「${N(p.id)}」`],
  ['POST', '/archive-board/assign', 'settings', () => '改申請業務歸檔到哪裡（🗄️ 歸檔設定）'],
  ['POST', '/archive-board/place', 'settings', () => '改歸檔目標要不要紙本、紙本放哪（🗄️ 歸檔設定）'],
  ['POST', '/archive-locations', 'settings', () => '新增紙本存放地點'],
  ['PUT', '/archive-locations', 'settings', () => '修改紙本存放地點名稱'],
  ['POST', '/archive-locations/remove', 'settings', () => '刪除紙本存放地點'],
  ['PUT', '/permissions', 'settings', () => '修改權限（依層級）'],
  ['PUT', '/settings/terms', 'settings', () => '修改用詞'],
  ['PUT', '/settings/trash', 'settings', () => '設定已刪除資料保留幾天'],

  ['POST', '/admin/restore', 'system', () => '還原備份（整份資料換掉）'],
  ['POST', '/system/reset', 'system', () => '重置假資料（整份資料換掉）'],
  ['PUT', '/system/public', 'system', (p, e) => (e.detail?.on ? '🌐 開啟公開網址' : '🌐 關閉公開網址')],
  ['PUT', '/system/server', 'system', (p, e) => (e.detail?.autostart ? '🖥️ 打開開機自動開啟' : '🖥️ 關掉開機自動開啟')],
  ['POST', '/system/server/shutdown', 'system', () => '⏻ 從網頁關閉系統'],
  ['POST', '/system/server/restart', 'system', () => '🔄 從網頁重新啟動系統'],
  ['GET', '/admin/backup', 'system', () => '下載完整備份'],
  ['POST', '/admin/notifications/purge', 'system', () => '清除舊通知'],
  ['POST', '/support/requests', 'system', () => '請系統管理員協助'],
];

/** 瑣碎的：預設不顯示（看過通知、填單時即時檢查、還沒登入時問「我是誰」） */
const TRIVIAL = [['POST', '/notifications/read'], ['POST', '/quota/check'], ['GET', '/auth/me']];

const compiled = RULES.map(([method, pattern, cat, fn]) => {
  const names = [];
  const re = new RegExp(`^${pattern.replace(/:([a-zA-Z]+)/g, (m, n) => { names.push(n); return '([^/]+)'; })}$`);
  return { method, re, names, cat, fn };
});

const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

function userDetail(d, N) {
  if (!d) return '';
  const parts = [];
  if ('unitId' in d) parts.push(`單位→${d.unitId ? N(d.unitId) : '不屬於任何單位'}`);
  if ('title' in d) parts.push(`職稱→${d.title || '（無）'}`);
  if ('role' in d) parts.push(`角色→${d.role === 'admin' ? '系統管理員' : '一般人員'}`);
  if ('active' in d) parts.push(d.active ? '啟用帳號' : '停用帳號');
  return parts.length ? `：${parts.join('、')}` : '';
}

/**
 * @param {{ time: string, user?: string|null, method?: string, path?: string, status?: number, detail?: object, ref?: string, event?: string, ip?: string, account?: string, count?: number }} e
 * @param {Record<string, string>} names
 * @returns {{ cat: string, text: string, who: string, failed: boolean, trivial: boolean, denied: boolean }}
 */
export function describeAudit(e, names = {}) {
  const N = (id) => names[id] || id || '';
  const who = e.user ? N(e.user) : '';
  if (e.event === 'login_locked') return { cat: 'login', text: `帳號「${e.account || ''}」登入失敗太多次，暫時鎖住`, who, failed: true, trivial: false, denied: false };
  if (e.event === 'auto_purge') return { cat: 'system', text: `自動永久刪除過了保留天數的已刪除資料（${e.count || 0} 筆）`, who: '系統', failed: false, trivial: false, denied: false };
  const method = String(e.method || '');
  const path = String(e.path || '');
  const status = Number(e.status || 0);
  const failed = status >= 400;
  const trivial = TRIVIAL.some(([m, p]) => m === method && p === path) || (status === 401 && method === 'GET');
  for (const r of compiled) {
    if (r.method !== method) continue;
    const m = path.match(r.re);
    if (!m) continue;
    const p = Object.fromEntries(r.names.map((n, i) => [n, decode(m[i + 1])]));
    return { cat: r.cat, text: r.fn(p, e, N), who, failed, trivial, denied: status === 403 };
  }
  // 沒有規則的：查看沒有權限的資料（403）也要看得到
  if (method === 'GET' && status === 403) return { cat: 'login', text: `想查看沒有權限的資料（${path}）`, who, failed: true, trivial: false, denied: true };
  return { cat: 'system', text: `${method} ${path}`, who, failed, trivial, denied: status === 403 };
}

/** 失敗原因的白話 */
export function auditFailText(status) {
  if (status === 401) return '沒有登入';
  if (status === 403) return '沒有權限';
  if (status === 404) return '找不到';
  if (status === 409) return '衝突（資料已經被改過或不夠）';
  if (status === 422 || status === 400) return '資料不正確';
  if (status === 429) return '太多次';
  return '失敗';
}
