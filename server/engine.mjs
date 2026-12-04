/**
 * 後端引擎：在伺服器上跑 src/ 的商業規則（權限、驗證、流程引擎、庫存…），和原型用的是同一份程式碼
 *
 * 由 server/server.py 啟動：Mac 用內建的 JavaScriptCore（jsc），Windows 等其他電腦用 Node.js。一行一個 JSON 請求、一行一個 JSON 回應：
 *   → { op: 'load', data }                                    載入資料檔
 *   → { op: 'call', method, path, query, body, userId, entropy } 一個 API 請求
 *   ← { status, body, session: { changed, userId }, revoke: [userId], rotate, changes }
 *
 * 安全相關：
 *   - 密碼用 PBKDF2-SHA256 60 萬次雜湊（shared/password.js）；鹽、暫時密碼用 Python 給的作業系統亂數
 *   - 登入者由 Python 依 HttpOnly cookie 決定，這裡只信任 Python 傳來的 userId
 *   - 改密碼、發暫時密碼、刪除或停用帳號 → 回傳 revoke，讓 Python 把那個人的其他登入都登出
 */
import { bridge } from './shims.mjs';
import { createLocalDataSource } from '../src/data/local/local-data-source.js';
import { createPasswordHasher, isHashed } from '../src/shared/password.js';
import { AppError } from '../src/shared/errors.js';

const PREFIX = 'srv.';
const ITERATIONS = 600000; // OWASP 2023 對 PBKDF2-HMAC-SHA256 的建議

/* ---------- 亂數：每個請求由 Python 附上作業系統產生的亂數 ---------- */
let pool = new Uint8Array(0);
let used = 0;
const setEntropy = (hex) => {
  pool = new Uint8Array((String(hex || '').match(/../g) || []).map((h) => parseInt(h, 16)));
  used = 0;
};
const randomBytes = (n) => {
  if (used + n > pool.length) throw new Error('entropy exhausted');
  const out = pool.slice(used, used + n);
  used += n;
  return out;
};
/** 0 ≤ x < 1 的安全亂數（暫時密碼用） */
const random = () => {
  const b = randomBytes(4);
  return (((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0) / 2 ** 32; // >>> 0 放最外面：一定是 0 以上
};

const hasher = createPasswordHasher({ randomBytes, iterations: ITERATIONS });
let ds = null;

/** 資料裡還是明碼的密碼（假資料、舊的備份還原）→ 雜湊起來 */
function hashPlainPasswords() {
  const key = `${PREFIX}users`;
  const raw = bridge.raw(key);
  if (!raw) return 0;
  const users = JSON.parse(raw);
  let n = 0;
  users.forEach((u) => {
    if (u.password !== undefined && !isHashed(u.password)) { u.password = hasher.hash(String(u.password)); n++; }
  });
  if (n) globalThis.localStorage.setItem(key, JSON.stringify(users));
  return n;
}

/* ---------- 路由：和 src/data/api/api-data-source.js 一一對應 ---------- */
const json = (v) => { try { return JSON.parse(v); } catch { return v; } };
/** 查詢字串：物件以 JSON 傳；頁碼轉數字 */
const q = (query = {}) => Object.fromEntries(Object.entries(query).map(([k, v]) => {
  if (typeof v === 'string' && /^[[{]/.test(v)) return [k, json(v)];
  if (['page', 'pageSize', 'olderThanDays'].includes(k) && /^\d+$/.test(v)) return [k, Number(v)];
  return [k, v];
}));
const omit = (o = {}, ...keys) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !keys.includes(k)));

const ROUTES = [
  ['POST', '/auth/login', (p, qs, b) => ds.auth.login(b.account, b.password)],
  ['POST', '/auth/logout', () => ds.auth.logout()],
  ['GET', '/auth/me', async () => { const s = await ds.auth.me(); if (!s) throw new AppError('請先登入', 401, 'UNAUTHORIZED'); return s; }],
  ['PATCH', '/auth/me', (p, qs, b) => ds.auth.updateMe(b)],
  ['POST', '/auth/forgot-password', (p, qs, b) => ds.auth.forgotPassword(b)],
  ['GET', '/auth/me/access', () => ds.auth.myAccess()],

  ['GET', '/password-resets', () => ds.passwordResets.list()],
  ['POST', '/password-resets/:id/approve', (p, qs, b) => ds.passwordResets.approve(p.id, b)],
  ['POST', '/password-resets/:id/reject', (p) => ds.passwordResets.reject(p.id)],

  ['GET', '/workflows', () => ds.workflows.list()],
  ['GET', '/workflows/deleted', () => ds.workflows.deleted()],
  ['POST', '/workflows', (p, qs, b) => ds.workflows.save(omit(b, 'announce', 'asDraft'), { announce: b.announce || null, asDraft: !!b.asDraft })],
  ['PUT', '/workflows/:id/viewers', (p, qs, b) => ds.workflows.setViewers(p.id, b.viewers)],
  ['PUT', '/workflows/:id', (p, qs, b) => ds.workflows.save({ ...omit(b, 'announce', 'asDraft'), id: p.id }, { announce: b.announce || null, asDraft: !!b.asDraft })],
  ['DELETE', '/workflows/:id', (p) => ds.workflows.remove(p.id)],
  ['POST', '/workflows/:id/restore', (p) => ds.workflows.restore(p.id)],
  ['POST', '/workflows/:id/purge', (p) => ds.workflows.purge(p.id)],

  ['POST', '/support/requests', (p, qs, b) => ds.support.request(b)],
  ['GET', '/org', () => ds.org.get()],
  ['PUT', '/org', (p, qs, b) => ds.org.save(b)],

  ['GET', '/warehouses', () => ds.warehouses.list()],
  ['GET', '/warehouses/deleted', () => ds.warehouses.deleted()],
  ['POST', '/warehouses', (p, qs, b) => ds.warehouses.save(omit(b, 'createWorkflow', 'joinWorkflowId'), { createWorkflow: !!b.createWorkflow, joinWorkflowId: b.joinWorkflowId || '' })],
  ['PUT', '/warehouses/:id', (p, qs, b) => ds.warehouses.save({ ...omit(b, 'createWorkflow', 'joinWorkflowId'), id: p.id }, { createWorkflow: !!b.createWorkflow, joinWorkflowId: b.joinWorkflowId || '' })],
  ['DELETE', '/warehouses/:id', (p, qs) => ds.warehouses.remove(p.id, { withWorkflows: qs.withWorkflows === '1' })],
  ['POST', '/warehouses/:id/restore', (p) => ds.warehouses.restore(p.id)],
  ['POST', '/warehouses/:id/purge', (p) => ds.warehouses.purge(p.id)],
  ['GET', '/warehouses/:id/summary', (p) => ds.inventory.summary({ warehouseId: p.id })],
  ['GET', '/warehouses/:id/movements', (p, qs) => ds.inventory.movements({ ...q(qs), warehouseId: p.id })],
  ['GET', '/locations', () => ds.locations.list()],
  ['POST', '/locations', (p, qs, b) => ds.locations.save(omit(b, 'from'))],
  ['PUT', '/locations', (p, qs, b) => ds.locations.save(b)],
  ['POST', '/locations/remove', (p, qs, b) => ds.locations.remove(b)],
  ['POST', '/locations/move', (p, qs, b) => ds.locations.move(b)],
  ['GET', '/warehouses/:id/stocktake', (p, qs) => ds.inventory.stocktake({ warehouseId: p.id, month: qs.month })],
  ['POST', '/warehouses/:id/stocktake', (p, qs, b) => ds.inventory.importStocktake({ ...b, warehouseId: p.id })],

  ['GET', '/settings/terms', () => ds.settings.terms()],
  ['PUT', '/settings/terms', (p, qs, b) => ds.settings.saveTerms(b)],
  ['GET', '/settings/trash', () => ds.settings.trash()],
  ['PUT', '/settings/trash', (p, qs, b) => ds.settings.saveTrash(b)],
  ['GET', '/settings/stocktake', () => ds.settings.stocktake()],
  ['PUT', '/settings/stocktake', (p, qs, b) => ds.settings.saveStocktake(b)],

  ['GET', '/announcements', (p, qs) => ds.announcements.list({ all: qs.all === '1' })],
  ['GET', '/announcements/deleted', () => ds.announcements.deleted()],
  ['POST', '/announcements', (p, qs, b) => ds.announcements.save(omit(b, 'id'))],
  ['PUT', '/announcements/:id', (p, qs, b) => ds.announcements.save({ ...b, id: p.id })],
  ['DELETE', '/announcements/:id', (p) => ds.announcements.remove(p.id)],
  ['POST', '/announcements/:id/restore', (p) => ds.announcements.restore(p.id)],
  ['POST', '/announcements/:id/purge', (p) => ds.announcements.purge(p.id)],

  ['GET', '/workflow-templates', () => ds.workflowTemplates.list()],
  ['GET', '/workflow-templates/deleted', () => ds.workflowTemplates.deleted()],
  ['POST', '/workflow-templates', (p, qs, b) => ds.workflowTemplates.save(omit(b, 'id'))],
  ['PUT', '/workflow-templates/:id', (p, qs, b) => ds.workflowTemplates.save({ ...b, id: p.id })],
  ['DELETE', '/workflow-templates/:id', (p) => ds.workflowTemplates.remove(p.id)],
  ['POST', '/workflow-templates/:id/restore', (p) => ds.workflowTemplates.restore(p.id)],
  ['POST', '/workflow-templates/:id/purge', (p) => ds.workflowTemplates.purge(p.id)],

  ['GET', '/archive-targets', () => ds.archives.list()],
  ['GET', '/archive-targets/deleted', () => ds.archives.deleted()],
  ['POST', '/archive-targets', (p, qs, b) => ds.archives.save(omit(b, 'id'))],
  ['PUT', '/archive-targets/:id', (p, qs, b) => ds.archives.save({ ...b, id: p.id })],
  ['DELETE', '/archive-targets/:id', (p, qs) => ds.archives.remove(p.id, { unlock: qs.unlock === '1' })],
  ['POST', '/archive-targets/:id/restore', (p) => ds.archives.restore(p.id)],
  ['POST', '/archive-targets/:id/purge', (p) => ds.archives.purge(p.id)],
  ['GET', '/archive-board', () => ds.archives.board()],
  ['POST', '/archive-board/assign', (p, qs, b) => ds.archives.assign(b)],
  ['POST', '/archive-board/place', (p, qs, b) => ds.archives.place(b)],
  ['POST', '/archive-locations', (p, qs, b) => ds.archives.saveLocation(omit(b, 'from'))],
  ['PUT', '/archive-locations', (p, qs, b) => ds.archives.saveLocation(b)],
  ['POST', '/archive-locations/remove', (p, qs, b) => ds.archives.removeLocation(b)],

  ['GET', '/records/search', (p, qs) => ds.records.search(q(qs))],
  ['GET', '/records', (p, qs) => ds.records.list(q(qs))],
  ['GET', '/records/:id', (p) => ds.records.get(p.id)],
  ['POST', '/records', (p, qs, b) => ds.records.create(b.workflowId, b.data || {}, { quotaReason: b.quotaReason || '', warehouseId: b.warehouseId || '' })],
  ['POST', '/records/:id/actions', (p, qs, b) => ds.records.act(p.id, b)],
  ['POST', '/records/:id/withdraw', (p, qs, b) => ds.records.withdraw(p.id, b)],
  ['POST', '/records/:id/resubmit', (p, qs, b) => ds.records.resubmit(p.id, b.data || {}, { quotaReason: b.quotaReason || '', warehouseId: b.warehouseId || '' })],
  ['POST', '/records/:id/remind', (p, qs, b) => ds.records.remind(p.id, b)],
  ['POST', '/quota/check', (p, qs, b) => ds.quota.check(b.workflowId, b.data || {}, { warehouseId: b.warehouseId || '' })],
  ['GET', '/quota/items', (p, qs) => ds.quota.items(qs.workflowId || '')],
  ['GET', '/reports/available', () => ds.reports.available()],
  ['GET', '/reports', (p, qs) => ds.reports.get(qs)],
  ['GET', '/audit/context', (p, qs, b) => ds.audit.context(b?.ids || json(qs.ids) || [])], // 只有 server.py 會叫（📜 操作紀錄）

  ['GET', '/inventory/catalog', () => ds.inventory.catalog()],
  ['GET', '/inventory/items/deleted', (p, qs) => ds.inventory.deletedItems({ warehouseId: qs.warehouseId })],
  ['POST', '/inventory/items', (p, qs, b) => ds.inventory.saveItem(omit(b, 'id'))],
  ['PUT', '/inventory/items/:id', (p, qs, b) => ds.inventory.saveItem({ ...b, id: p.id })],
  ['DELETE', '/inventory/items/:id', (p) => ds.inventory.removeItem(p.id)],
  ['POST', '/inventory/items/:id/restore', (p) => ds.inventory.restoreItem(p.id)],
  ['POST', '/inventory/items/:id/purge', (p) => ds.inventory.purgeItem(p.id)],
  ['POST', '/inventory/receipts', (p, qs, b) => ds.inventory.receive(b)],
  ['POST', '/inventory/adjustments', (p, qs, b) => ds.inventory.adjust(b)],
  ['POST', '/inventory/transfers', (p, qs, b) => ds.inventory.transfer(b)],

  ['GET', '/units', () => ds.units.list()],
  ['GET', '/units/deleted', () => ds.units.deleted()],
  ['GET', '/units/usage', (p, qs) => ds.units.usage(q(qs))],
  ['GET', '/units/quota-items', () => ds.units.quotaItems()],
  ['POST', '/units', (p, qs, b) => ds.units.save(omit(b, 'id'))],
  ['PUT', '/units/:id', (p, qs, b) => ds.units.save({ ...b, id: p.id })],
  ['DELETE', '/units/:id', (p) => ds.units.remove(p.id)],
  ['POST', '/units/:id/restore', (p) => ds.units.restore(p.id)],
  ['POST', '/units/:id/purge', (p) => ds.units.purge(p.id)],

  ['GET', '/asset-categories', () => ds.assets.categories()],
  ['GET', '/asset-categories/deleted', () => ds.assets.deletedCategories()],
  ['POST', '/asset-categories', (p, qs, b) => ds.assets.saveCategory(omit(b, 'existingCode'))],
  ['PUT', '/asset-categories/:code', (p, qs, b) => ds.assets.saveCategory({ ...b, existingCode: p.code })],
  ['DELETE', '/asset-categories/:code', (p) => ds.assets.removeCategory(p.code)],
  ['POST', '/asset-categories/:code/restore', (p) => ds.assets.restoreCategory(p.code)],
  ['POST', '/asset-categories/:code/purge', (p) => ds.assets.purgeCategory(p.code)],
  ['GET', '/assets/summary', () => ds.assets.summary()],
  ['GET', '/assets/deleted', () => ds.assets.deleted()],
  ['GET', '/assets/history', (p, qs) => ds.assets.history(q(qs))],
  ['GET', '/assets/next-no', (p, qs) => ds.assets.nextNo(qs.category)],
  ['GET', '/assets/checks', () => ds.assets.checks()],
  ['GET', '/assets/check-items', (p, qs) => ds.assets.checkItems(q(qs))],
  ['POST', '/assets/checks', (p, qs, b) => ds.assets.startCheck(b)],
  ['POST', '/assets/checks/:id/close', (p) => ds.assets.closeCheck(p.id)],
  ['GET', '/assets', (p, qs) => ds.assets.list(q(qs))],
  ['POST', '/assets', (p, qs, b) => ds.assets.save(omit(b, 'id'))],
  ['GET', '/assets/:id', (p) => ds.assets.get(p.id)],
  ['PUT', '/assets/:id', (p, qs, b) => ds.assets.save({ ...b, id: p.id })],
  ['DELETE', '/assets/:id', (p) => ds.assets.remove(p.id)],
  ['POST', '/assets/:id/restore', (p) => ds.assets.restore(p.id)],
  ['POST', '/assets/:id/purge', (p) => ds.assets.purge(p.id)],
  ['POST', '/assets/:id/transfer', (p, qs, b) => ds.assets.transfer(p.id, b)],
  ['POST', '/assets/:id/respond', (p, qs, b) => ds.assets.respond(p.id, b)],
  ['POST', '/assets/:id/cancel-transfer', (p) => ds.assets.cancelTransfer(p.id)],
  ['POST', '/assets/:id/status', (p, qs, b) => ds.assets.setStatus(p.id, b)],
  ['POST', '/assets/:id/report', (p, qs, b) => ds.assets.report(p.id, b)],
  ['POST', '/assets/:id/resolve-report', (p, qs, b) => ds.assets.resolveReport(p.id, b)],
  ['POST', '/assets/:id/check', (p, qs, b) => ds.assets.confirm(p.id, b)],

  ['GET', '/notifications', () => ds.notifications.list()],
  ['POST', '/notifications/read', (p, qs, b) => ds.notifications.markRead(b.ids ?? null)],

  ['GET', '/users', () => ds.users.list()],
  ['GET', '/users/deleted', () => ds.users.deleted()],
  ['PUT', '/users/order', (p, qs, b) => ds.users.reorder(b.ids)],
  ['POST', '/users', (p, qs, b) => ds.users.create(b)],
  ['PATCH', '/users/:id', (p, qs, b) => ds.users.update(p.id, b)],
  ['DELETE', '/users/:id', (p) => ds.users.remove(p.id)],
  ['POST', '/users/:id/restore', (p, qs, b) => ds.users.restore(p.id, b)],
  ['POST', '/users/:id/purge', (p) => ds.users.purge(p.id)],

  ['GET', '/permissions', () => ds.permissions.get()],
  ['PUT', '/permissions', (p, qs, b) => ds.permissions.save(b)],
  ['GET', '/permission-grants', (p, qs) => ds.grants.list(q(qs))],
  ['GET', '/users/:id/permissions', (p) => ds.grants.forUser(p.id)],
  ['POST', '/permission-grants', (p, qs, b) => ds.grants.create(b)],
  ['POST', '/permission-grants/:id/revoke', (p) => ds.grants.revoke(p.id)],
  ['GET', '/delegations/mine', () => ds.delegations.mine()],
  ['GET', '/delegations', (p, qs) => ds.delegations.list(q(qs))],
  ['POST', '/delegations', (p, qs, b) => ds.delegations.create(b)],
  ['POST', '/delegations/:id/cancel', (p) => ds.delegations.cancel(p.id)],

  ['GET', '/admin/stats', () => ds.data.stats()],
  ['GET', '/admin/tables/:table', (p, qs) => ds.data.browse(p.table, q(qs))],
  ['POST', '/admin/records/:id/amend', (p, qs, b) => ds.data.amendRecord(p.id, b)],
  ['GET', '/admin/backup', () => ds.data.backup()],
  ['POST', '/admin/restore', (p, qs, b) => ds.data.restore(b)],
  ['POST', '/admin/notifications/purge', (p, qs, b) => ds.data.purgeNotifications(b)],

  ['POST', '/system/reset', () => ds.system.reset()],
].map(([method, pattern, fn]) => {
  const names = [];
  const re = new RegExp(`^${pattern.replace(/:([a-zA-Z]+)/g, (m, n) => { names.push(n); return '([^/]+)'; })}$`);
  return { method, pattern, re, names, fn };
});

function match(method, path) {
  let pathOk = false;
  for (const r of ROUTES) {
    const m = path.match(r.re);
    if (!m) continue;
    pathOk = true;
    if (r.method !== method) continue;
    const params = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
    return { route: r, params };
  }
  return { route: null, pathOk };
}

/** 這個請求之後，哪些人的其他登入要登出（改密碼、發暫時密碼、刪除或停用帳號） */
function revokeAfter(method, pattern, params, body, result, userId) {
  if (method === 'PATCH' && pattern === '/auth/me' && body.password) return { revoke: [userId], rotate: true };
  if (method === 'POST' && pattern === '/password-resets/:id/approve') return { revoke: [result?.userId].filter(Boolean) };
  if (method === 'PATCH' && pattern === '/users/:id' && ('password' in body || body.active === false || 'role' in body)) return { revoke: [params.id] };
  if (method === 'DELETE' && pattern === '/users/:id') return { revoke: [params.id] };
  // 還原備份、重置假資料：帳號可能整個換掉 → 所有人（包含自己）都要重新登入
  if (method === 'POST' && (pattern === '/admin/restore' || pattern === '/system/reset')) return { revoke: ['*'] };
  return {};
}

/** JavaScriptCore：把「一定是 Promise 的結果」同步取出來（jsc 沒有事件迴圈，用 drainMicrotasks 跑完） */
function settle(value) {
  let done = false; let out; let err;
  Promise.resolve(value).then((v) => { done = true; out = v; }, (e) => { done = true; err = e; });
  drainMicrotasks();
  if (!done) throw new Error('request did not settle');
  if (err) throw err;
  return out;
}

const errorBody = (e) => ({ error: { code: e.code || 'ERROR', message: e.message, details: e.details ?? null } });

async function handle(msg) {
  if (msg.op === 'load') {
    setEntropy(msg.entropy);
    bridge.load(msg.data || {});
    ds = createLocalDataSource({ prefix: PREFIX, passwords: hasher, random });
    const hashed = hashPlainPasswords();
    hasher.burn(''); // 先算好「帳號不存在」時比對用的雜湊，第一次登入失敗才不會比較慢
    const purged = ds._sweepTrash(); // 已刪除超過保留天數的：永久刪除
    return { ok: true, hashed, purged, changes: bridge.takeChanges() };
  }
  // 伺服器每小時叫一次：沒人用的時候，過了保留天數的已刪除資料也會永久刪除
  if (msg.op === 'tick') {
    setEntropy(msg.entropy);
    bridge.beginRequest(null);
    const purged = ds._sweepTrash();
    bridge.endRequest();
    return { ok: true, purged, changes: bridge.takeChanges() };
  }
  if (msg.op !== 'call') return { status: 400, body: errorBody({ code: 'BAD_REQUEST', message: 'unknown op' }) };
  setEntropy(msg.entropy);
  const method = String(msg.method || 'GET').toUpperCase();
  const path = String(msg.path || '');
  const body = msg.body && typeof msg.body === 'object' ? msg.body : {};
  const { route, params, pathOk } = match(method, path);
  if (!route) {
    return pathOk
      ? { status: 405, body: errorBody({ code: 'METHOD_NOT_ALLOWED', message: '不支援這個操作' }) }
      : { status: 404, body: errorBody({ code: 'NOT_FOUND', message: '找不到這個 API' }) };
  }
  bridge.beginRequest(msg.userId);
  let status = 200; let out = null; let extra = {};
  try {
    out = await route.fn(params, msg.query || {}, body);
    if (out === undefined) { status = 204; out = null; }
    else if (method === 'POST' && ['/asset-categories', '/assets', '/assets/checks', '/records', '/users', '/workflows', '/warehouses', '/units', '/announcements', '/archive-targets', '/workflow-templates', '/inventory/items', '/inventory/receipts', '/inventory/adjustments', '/inventory/transfers', '/permission-grants', '/delegations', '/locations'].includes(route.pattern)) status = 201;
    extra = revokeAfter(method, route.pattern, params, body, out, msg.userId);
    hashPlainPasswords(); // 還原舊備份、重置假資料後，裡面的明碼立刻雜湊
  } catch (e) {
    if (e instanceof AppError || (e && typeof e.status === 'number' && e.code)) { status = e.status || 400; out = errorBody(e); }
    else { status = 500; out = errorBody({ code: 'SERVER_ERROR', message: '伺服器發生錯誤，請稍後再試' }); extra.internal = String(e?.stack || e); }
  }
  const session = bridge.endRequest();
  return { status, body: out, session, ...extra, changes: bridge.takeChanges() };
}

// 一行一個請求
async function handleLine(line) {
  try { return await handle(JSON.parse(line)); }
  catch (e) { return { status: 500, body: errorBody({ code: 'SERVER_ERROR', message: '伺服器發生錯誤' }), internal: String(e?.stack || e) }; }
}

if (typeof readline === 'function' && typeof drainMicrotasks === 'function') {
  // macOS 內建 JavaScriptCore（jsc）
  // 伺服器關掉時輸入就結束了；jsc 的 readline 在結束後會一直回傳 ""（不是 null），
  // 伺服器也從不送空行 → 讀到 "" 就結束，否則會卡在這裡空轉、一直吃 CPU
  while (true) {
    const line = readline();
    if (line === null || line === undefined || line === '') break;
    if (!line.trim()) continue;
    let res;
    try { res = settle(handleLine(line)); }
    catch (e) { res = { status: 500, body: errorBody({ code: 'SERVER_ERROR', message: '伺服器發生錯誤' }), internal: String(e?.stack || e) }; }
    print(JSON.stringify(res));
  }
} else {
  // Node.js（Windows 等沒有 JavaScriptCore 的電腦）：一次處理一個；輸入結束（伺服器關掉）就自己離開
  (async () => {
    const { createInterface } = await import('node:readline');
    const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line.trim()) continue;
      const out = JSON.stringify(await handleLine(line)) + '\n';
      if (!process.stdout.write(out)) await new Promise((r) => process.stdout.once('drain', r));
    }
  })().catch((e) => { process.stderr.write(`${e?.stack || e}\n`); process.exitCode = 1; });
}
