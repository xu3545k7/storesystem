/**
 * Local DataSource — 在瀏覽器裡模擬「後端伺服器」
 *
 * 做的事情與未來真正的後端相同：驗證身分 → 檢查權限 → 驗證資料 → 執行流程引擎 → 寫入資料。
 * 寫後端時可直接把這個檔案當作每支 API 的參考實作。
 */
import { ASSIGNABLE_ROLES, displayName } from '../../domain/constants.js';
import { monthKey, supervisorChain } from '../../domain/units.js';
import { referencedUserIds, activeTasks, findTask, fullSummaryOf } from '../../domain/workflows.js';
import { resolveSlots, parseSlot, slotMatches, WAREHOUSE_MANAGERS, UNIT_SUPERVISOR, APPLICANT_UNIT } from '../../domain/assignees.js';
import { warehouseIdOf, warehouseIdsOf, recordWarehouseId, requisitionWorkflow, nextWarehousePrefix } from '../../domain/warehouses.js';
import { recordWarehouseIds, linesOf, multiItem } from '../../domain/item-lines.js';
import { SUBFLOW_ENDED } from '../../domain/subflow.js';
import { batchKey, parseBatchKey, cutoffText, batchItemTotals, totalsShort, scheduleText, nextCutoff } from '../../domain/batch.js';
import { defaultArchiveTargetId, placesOf, withPlaces, wantsFile, wantsRecordFile } from '../../domain/archives.js';
import { isVisible, sortAnnouncements, serviceAnnouncement, ANNOUNCE_MAX_OPTIONS, ANNOUNCE_DEFAULT_MAX, defaultExpiry } from '../../domain/announcements.js';
import { validateAnnouncement } from '../../core/announcements.js';
import { normalizeTerms } from '../../domain/terms.js';
import { createAccess } from '../../core/access.js';
import { createEngine } from '../../core/engine.js';
import { validateFormData, validateNewUser, validatePassword, validateTitle, validateExt, validateAccount, makeTempPassword, TEMP_PASSWORD_HOURS, tempDaysOf } from '../../core/validation.js';
import { validateWorkflow, validateArchiveTarget, validateUnit, validateRanks, cleanSlots, validateTemplate } from '../../core/workflow-rules.js';
import { BUILTIN_TEMPLATES, isBuiltInTemplate } from '../../domain/workflow-templates.js';
import { checkQuota, usedThisMonth } from '../../core/quota.js';
import { consumptionReport, stockReport, recordsReport } from '../../core/reports.js';
import { validateItem, validateReceipt, validateAdjustment, validateTransfer, nextTransferNo, reservedOf, validateWarehouse, reservedByItem, stockKey, buildSummary, searchMovements, nextReceiptNo, withInventoryOptions, linkedWorkflowsOf, usesWarehouse, pickWarehouse } from '../../core/inventory.js';
import { matchRecord, searchRecords, browseRows, paginate } from '../../core/query.js';
import { amendRecord } from '../../core/amend.js';
import { FILE_ID_RE, FILE_LIMITS, fileIdsIn, safeName, sizeText } from '../../domain/attachments.js';
import { Errors } from '../../shared/errors.js';
import { nowISO, ymd, toDateInput, fmtTime } from '../../shared/time.js';
import { uid } from '../../shared/id.js';
import { shortestName, RELATION_NAME_MAX } from '../../domain/relations.js';
import { validateRegister, validateRow, recordToRow, rowMissing, rowSignature, rowsWithCalcs, withCalcs, IMPORT_MAX } from '../../domain/registers.js';
import { conflictOn, findConflicts, spanOf, spanText, overlapHead } from '../../domain/conflicts.js';
import { checkRules, ruleIssues, personOf, sameText, dayCounts } from '../../domain/time-rules.js';
import { flowConflict, setSourceNamer, quotaOverAction, leafRules, checkSig, DUP_FIELD, SUM_FIELD, SUM_SAME, SUM_PER, deadlineTargets } from '../../domain/conditions.js';
import { cleanTodo, todoRemindAt, todoReminderText, TODO_LIMITS } from '../../domain/todos.js';
import { createStorageService } from './storage-service.js';
import { crossesLow, stockStatus } from '../../domain/inventory.js';
import { itemCategory, withTypes, warehouseTypes, resolveType, splitWords, OTHER_GROUP, TYPE_NAME_MAX, TYPE_MAX } from '../../domain/item-groups.js';
import { ASSET_STATUS, CHECK_RESULTS, REPORT_KINDS, nextAssetNo, assetCategory } from '../../domain/assets.js';
import { validateAsset, validateAssetCategory, searchAssets, searchCheckRows } from '../../core/assets.js';
import { createOrg, orgNames, atLeast } from '../../domain/org.js';
import { permissionsFor, PERMISSION_DEFS, PERMISSION_KEYS, grantStatus, grantActive, grantAppliesTo, PEOPLE_KEY, permPeople } from '../../domain/permissions.js';
import { inventoryDeps } from './seed.js';
import { delegationStatus, activeDeputiesOf, activeDelegatorsOf, DELEGATION_MAX_DAYS } from '../../domain/delegations.js';
import { plainPasswords } from '../../shared/password.js';
import { trashDaysOf, purgeAtOf, purgeDue, TRASH_DAY_OPTIONS } from '../../domain/trash.js';
import { locationNames, validateLocation, LOCATION_LIST_MAX, archiveLocationNames, ARCHIVE_LOCATION_MAX } from '../../core/locations.js';
import { stocktakeSheet, planStocktake, planSheetEdit, planHasWork, sheetLabel, cleanTitle, cleanLabel, nameKey, rocMonthShort, STOCKTAKE_DEFAULT_TITLE } from '../../core/stocktake.js';

const sanitize = ({ password, ...u }) => u;
const LOCAL_ONLY = '瀏覽器試用版的資料存在這個瀏覽器裡，沒有資料夾可以選；要放到 NAS 請改用後端版（見 README「正式上線」）';

/** @returns {import('../contracts.js').DataSource} */
/**
 * @param {object} opts
 * @param {string} opts.prefix 儲存鍵名前綴
 * @param {{ hash(pw): string, verify(pw, stored): boolean }} [opts.passwords] 密碼怎麼存、怎麼比對
 *   原型（瀏覽器）用明碼；後端（server/）用 PBKDF2 雜湊（shared/password.js）
 * @param {() => number} [opts.random] 暫時密碼用的亂數（後端用作業系統的安全亂數）
 * @param {boolean} [opts.server] 在後端引擎裡跑（💽 存放位置的資料夾由伺服器處理）
 */
export function createLocalDataSource({ prefix, passwords = plainPasswords, random = Math.random, server: SERVER = false } = {}) {
  const db = createStorageService(prefix);
  db.init();

  /* ---------- 伺服器端共用：身分、權限 ---------- */
  /** 流程（有庫存連動的，品項選項自動等於倉庫的品項） */
  const workflowsNow = () => withInventoryOptions(db.getWorkflows(), db.getItems());
  /** 某倉庫實際用的品項類型（🗂️ 類型設定；沒設定過＝預設類型裡用得到的） */
  const typesOfWarehouse = (whId) => warehouseTypes(db.getAllWarehouses().find((w) => w.id === whId), db.getItems().filter((i) => i.active && warehouseIdOf(i) === whId));
  /** 品項標上 type（類型）、typeAt（順序） */
  const typed = (items) => {
    const memo = {};
    return withTypes(items, (i) => { const w = warehouseIdOf(i); return (memo[w] ??= typesOfWarehouse(w)); });
  };
  const findWorkflow = (id) => workflowsNow().find((w) => w.id === id) || null;
  /** 組織（層級、各單位職稱）：「某單位 組長以上」這類對象靠它比對 */
  const orgNow = () => createOrg({ ranks: db.getRanks(), units: db.getUnits() });
  /** 📝 申請帳號可以選的單位＋最低層級的職稱（新帳號層級一律最低） */
  const signupUnits = () => {
    const ranks = db.getRanks();
    const low = ranks[0]?.id || '';
    return db.getUnits().filter((u) => !u.deleted && u.active !== false)
      .map((u) => ({ id: u.id, name: u.name, titles: (u.titles || []).filter((t) => !t.rankId || t.rankId === low || !ranks.some((r) => r.id === t.rankId)).map((t) => t.title) }));
  };
  /** 驗證依單位／層級指定的對象：單位、層級要存在 */
  const orgIds = () => ({ unitIds: db.getUnits().filter((u) => !u.deleted).map((u) => u.id), rankIds: db.getRanks().map((r) => r.id) });
  /**
   * 權限綁層級：系統管理員全部；其他人看層級有沒有達到門檻（domain/permissions.js），
   * 再加上在組織圖「臨時開啟」給他、還沒到期也沒收回的權限
   */
  const nowMs = () => Date.parse(nowISO());
  /** ↩ 剛剛的核准可以收回（只記在記憶體：重開伺服器就沒了，本來就只給按錯的人馬上反悔用） */
  const undoLog = new Map();
  const UNDO_MS = 10 * 60 * 1000;
  /** 📒 登記表直接改（🗓️ 排班表拖曳）的 ↩ 復原：改之前跟哪幾列重疊（改回去不擋）；一樣只記在記憶體、10 分鐘 */
  const regUndo = new Map();
  /** ⏳ 公告最長顯示幾天（「公告期限規則」；0 = 不限制） */
  const announceMax = () => { const v = db.getSettings().announceMaxDays; return ANNOUNCE_MAX_OPTIONS.includes(v) ? v : ANNOUNCE_DEFAULT_MAX; };
  const permsOf = (u, rp = db.getRankPermissions(), org = orgNow()) => permissionsFor(u, rp, org, db.getPermissionGrants(), nowMs());
  /** 職務代理：現在 B 代理哪些人、A 由誰代理（啟用中的帳號） */
  const delegationLookup = (now = nowMs()) => {
    const list = db.getDelegations();
    const all = db.getUsers();
    const alive = (id) => { const x = all.find((y) => y.id === id && y.active && !y.deleted); return x ? sanitize(x) : null; };
    return {
      delegatorsOf: (u) => (u ? activeDelegatorsOf(u.id, list, now).map(alive).filter(Boolean) : []),
      deputiesOf: (id) => activeDeputiesOf(id, list, now).map(alive).filter(Boolean),
    };
  };
  const serverAccess = () => {
    const rp = db.getRankPermissions();
    const org = orgNow();
    const grants = db.getPermissionGrants();
    const now = nowMs();
    return createAccess((u) => permissionsFor(u, rp, org, grants, now), findWorkflow, org, { delegatorsOf: delegationLookup(now).delegatorsOf });
  };
  const currentUser = () => {
    const id = db.getSessionUserId();
    const u = id && db.getUsers().find((x) => x.id === id);
    return u && u.active ? sanitize(u) : null;
  };
  const requireUser = () => {
    const u = currentUser();
    if (!u) throw Errors.unauthorized();
    sweepTrash(); // 過了保留天數的已刪除資料：順便永久刪除（最多一分鐘一次）
    sweepTimeouts(); // ⏰ 放太久沒人處理的步驟：照流程設定處理（最多一分鐘一次）
    sweepTodos(); // 📌 待辦到期：提醒（最多一分鐘一次）
    passStuckSupervisorsOnce(); // ⏭ 改版前卡在「沒有人負責」的主管審核：跳過（只跑一次）
    if (u.mustChangePassword) throw Errors.passwordChangeRequired(); // 用暫時密碼登入：先改密碼
    return u;
  };
  /**
   * 刪除與恢復（完整的生命循環：新增 → 修改 → 停用／啟用 → 刪除 → 恢復）
   * 刪除是軟刪除：標記 deleted，從所有清單、選項消失，但資料還在，可以恢復原狀
   */
  const deletedStamp = (me) => ({ deleted: true, deletedAt: nowISO(), deletedBy: me.id, deletedByName: displayName(me) });
  const unstamp = ({ deleted, deletedAt, deletedBy, deletedByName, activeBefore, ...rest }) => rest;
  /** 已刪除的資料保留幾天（之後自動永久刪除；0 = 不自動） */
  const trashDays = () => trashDaysOf(db.getSettings());
  /** 📋 盤存表的設定：標題（全機關一個）、每個倉庫的類別名稱和品項順序（上次匯入的表） */
  const stocktakeCfg = () => {
    const c = db.getSettings().stocktake || {};
    return { title: c.title || '', sheets: c.sheets || {} };
  };
  /** 📍 地點清單（順序＋還沒有倉庫的地點）；倉庫上寫了、清單沒有的也算 */
  const allLocations = () => locationNames(db.getSettings().locations, db.getWarehouses());
  const saveLocations = (names) => db.saveSettings({ ...db.getSettings(), locations: names });
  /** 地點管理：獨立的權限（可以下放），能新增／修改倉庫的人也可以 */
  /** 🗄️ 歸檔設定：獨立的權限（可以下放）；資料庫管理本來就能管歸檔目標 */
  const ARCHIVE_PERMS = ['archive.manage', 'data.manage'];
  const requireArchive = () => requireAnyPermission(...ARCHIVE_PERMS);
  const allArchiveLocations = () => archiveLocationNames(db.getSettings().archiveLocations, db.getArchiveTargets());
  const saveArchiveLocations = (names) => db.saveSettings({ ...db.getSettings(), archiveLocations: names });
  /**
   * 把目前看得到的存放地點記進清單（再加上 extra）：
   * 地點原本只寫在目標上的話，最後一個目標搬走或改成電子後，那個地點的框框還要在（才拖得回去）
   */
  const keepArchiveLocations = (extra = '') => {
    const names = allArchiveLocations();
    const next = extra && !names.includes(extra) ? [...names, extra] : names;
    if (JSON.stringify(db.getSettings().archiveLocations || []) !== JSON.stringify(next)) saveArchiveLocations(next);
    return next;
  };
  const requireLocations = () => {
    const u = requireUser();
    const access = serverAccess();
    if (!access.can(u, 'location.manage') && !access.can(u, 'warehouse.manage')) throw Errors.forbidden('您沒有「管理地點」的權限');
    return u;
  };
  const saveStocktakeCfg = (patch) => db.saveSettings({ ...db.getSettings(), stocktake: { ...stocktakeCfg(), ...patch } });
  /** 給「已刪除」清單用的精簡欄位；purgeAt = 什麼時候自動永久刪除 */
  const deletedRow = (x, extra = {}) => ({
    id: x.id, name: x.name, icon: x.icon || '', deletedAt: x.deletedAt || '', deletedByName: x.deletedByName || '',
    purgeAt: purgeAtOf(x.deletedAt, trashDays()), ...extra,
  });

  /**
   * 永久刪除：每一種「已刪除」的資料怎麼真的拿掉（手動，或過了保留天數自動）
   * 單據、進出紀錄裡的名字都是存副本，拿掉之後照樣顯示。
   * 順序 = 自動清除的順序：財產先於類別、倉庫連同它的品項和進出紀錄
   *   rows：目前已刪除的；key：用什麼找（類別用代碼）；blocked：現在還不能永久刪除的原因
   */
  const PURGE = {
    asset: {
      rows: () => db.getAllAssets().filter((a) => a.deleted),
      label: (a) => `${a.no} ${a.name}`,
      remove: (a) => { db.removeWhere('assets', (x) => x.id === a.id); },
    },
    assetCategory: {
      rows: () => db.getAllAssetCategories().filter((c) => c.deleted),
      key: (c) => c.code,
      blocked: (c) => {
        const n = db.getAllAssets().filter((a) => a.category === c.code).length;
        return n ? `已刪除的財產裡還有 ${n} 件是「${c.name}」，等它們永久刪除後才能永久刪除這個類別` : '';
      },
      remove: (c) => { db.removeWhere('assetCategories', (x) => x.code === c.code); },
    },
    user: {
      rows: () => db.getUsers().filter((u) => u.deleted),
      label: (u) => displayName(u),
      // 他的通知、職務代理、臨時權限、忘記密碼申請一起拿掉；單據上的名字是副本，照樣顯示
      remove: (u) => {
        db.removeWhere('users', (x) => x.id === u.id);
        db.removeWhere('notifications', (n) => n.userId === u.id);
        db.removeWhere('delegations', (d) => d.userId === u.id || d.delegateId === u.id);
        db.removeWhere('permissionGrants', (g) => g.userId === u.id);
        db.removeWhere('passwordResets', (r) => (r.candidates || []).length === 1 && r.candidates[0] === u.id);
      },
    },
    unit: {
      rows: () => db.getUnits().filter((x) => x.deleted),
      remove: (x) => { db.removeWhere('units', (y) => y.id === x.id); },
    },
    item: {
      rows: () => db.getAllItems().filter((i) => i.deleted),
      // 以前的進出紀錄留在倉庫裡：記上是哪個倉庫的（原本靠品項找）
      remove: (i) => {
        const whId = warehouseIdOf(i);
        const movements = db.getMovements();
        if (movements.some((m) => m.itemId === i.id && !m.warehouseId)) {
          db.saveMovements(movements.map((m) => (m.itemId === i.id && !m.warehouseId ? { ...m, warehouseId: whId } : m)));
        }
        db.removeWhere('items', (x) => x.id === i.id);
      },
    },
    warehouse: {
      rows: () => db.getAllWarehouses().filter((w) => w.deleted),
      // 倉庫連同品項、進出紀錄、跟著它一起刪除的申請業務；申請單據不受影響
      remove: (w) => {
        const itemIds = new Set(db.getAllItems().filter((i) => warehouseIdOf(i) === w.id).map((i) => i.id));
        const wfs = db.getAllWorkflows().filter((x) => x.deleted && x.deletedWithWarehouse === w.id).map((x) => x.name);
        db.removeWhere('movements', (m) => m.warehouseId === w.id || itemIds.has(m.itemId));
        db.removeWhere('items', (i) => itemIds.has(i.id));
        db.removeWhere('workflows', (x) => x.deleted && x.deletedWithWarehouse === w.id);
        db.removeWhere('warehouses', (x) => x.id === w.id);
        return { workflows: wfs };
      },
    },
    workflow: {
      rows: () => db.getAllWorkflows().filter((w) => w.deleted),
      remove: (w) => { db.removeWhere('workflows', (x) => x.id === w.id); },
    },
    workflowTemplate: {
      rows: () => db.getAllWorkflowTemplates().filter((t) => t.deleted),
      remove: (t) => { db.removeWhere('workflowTemplates', (x) => x.id === t.id); },
    },
    announcement: {
      rows: () => db.getAllAnnouncements().filter((a) => a.deleted),
      label: (a) => a.title,
      remove: (a) => { db.removeWhere('announcements', (x) => x.id === a.id); },
    },
    archive: {
      rows: () => db.getAllArchiveTargets().filter((t) => t.deleted),
      remove: (t) => { db.removeWhere('archiveTargets', (x) => x.id === t.id); },
    },
    // 📒 登記表連同它的每一列
    register: {
      rows: () => db.getAllRegisters().filter((r) => r.deleted),
      remove: (r) => { db.removeWhere('registerRows', (x) => x.registerId === r.id); db.removeWhere('registers', (x) => x.id === r.id); },
    },
    registerRow: {
      rows: () => db.getRegisterRows().filter((r) => r.deleted),
      label: (r) => r.id,
      remove: (r) => { db.removeWhere('registerRows', (x) => x.id === r.id); },
    },
  };
  const purgeKey = (kind, row) => (PURGE[kind].key ? PURGE[kind].key(row) : row.id);
  const purgeLabel = (kind, row) => (PURGE[kind].label ? PURGE[kind].label(row) : row.name);
  /** 找到已刪除的那一筆（權限由呼叫的地方檢查） */
  const deletedOne = (kind, id) => {
    const row = PURGE[kind].rows().find((r) => purgeKey(kind, r) === id);
    if (!row) throw Errors.notFound('找不到這筆已刪除的資料（可能已經永久刪除，或已經恢復了）');
    return row;
  };
  /** 手動永久刪除 → { id, name, ...連帶拿掉的 } */
  const purgeOne = (kind, row) => {
    const why = PURGE[kind].blocked?.(row);
    if (why) throw Errors.conflict(why);
    const extra = PURGE[kind].remove(row) || {};
    return { id: purgeKey(kind, row), name: purgeLabel(kind, row), ...extra };
  };
  /**
   * 自動永久刪除：過了保留天數的全部拿掉（現在還不能刪的下次再試）
   * 平常每個請求順便檢查（最多一分鐘一次）；伺服器另外每小時叫一次（沒人用的時候也會清）
   * @returns {{ kind: string, name: string }[]} 這次永久刪除了哪些
   */
  let lastSweep = 0;
  const sweepTrash = ({ force = false } = {}) => {
    const now = nowMs();
    if (!force && Math.abs(now - lastSweep) < 60000) return [];
    lastSweep = now;
    const days = trashDays();
    if (!days) return [];
    const done = [];
    Object.keys(PURGE).forEach((kind) => {
      PURGE[kind].rows().forEach((row) => {
        if (!purgeDue(row.deletedAt, days, now) || PURGE[kind].blocked?.(row)) return;
        PURGE[kind].remove(row);
        done.push({ kind, name: purgeLabel(kind, row) });
      });
    });
    return done;
  };

  /**
   * ⏰ 逾時：進行中的單據，有步驟設了逾時而且到期 → 照流程設定處理（engine.checkTimeouts）
   *   平常每個請求順便檢查（最多一分鐘一次）；伺服器另外每小時叫一次
   * @returns {number} 處理了幾張
   */
  let lastTimeoutSweep = 0;
  const sweepTimeouts = ({ force = false } = {}) => {
    const now = nowMs();
    if (!force && Math.abs(now - lastTimeoutSweep) < 60000) return 0;
    lastTimeoutSweep = now;
    let n = 0;
    n += sweepBatches(now);
    const open = db.getRecords().filter((r) => ['PENDING', 'IN_PROGRESS'].includes(r.status));
    // ⏳ 等日期的確認（請假結束後才請申請人確認銷假）：日期到了就通知
    open.filter((r) => Object.values(r.tasks || {}).some((st) => st?.status === 'active' && st.waitUntil && !st.woken)).forEach((r) => {
      try {
        const res = engine().wakeHeld(r);
        if (res) { commit(res); n++; }
      } catch { /* 下次再試 */ }
    });
    const list = db.getRecords().filter((r) => ['PENDING', 'IN_PROGRESS'].includes(r.status) && (r.snapshot?.stages || []).some((st) => st.tasks.some((t) => t.timeout)));
    if (!list.length) return n;
    list.forEach((r) => {
      try {
        const res = engine().checkTimeouts(r); // 每張重新建：前一張可能改了輪流分派、流水號
        if (res) { commit(res); n++; }
      } catch { /* 這張先跳過（例如扣庫存失敗），下次再試 */ }
    });
    return n;
  };

  /**
   * 📅 下一次要收單的時間（ms；沒有＝null）：伺服器照這個準時醒來，不用等每小時一次的檢查
   *   等著的單的收單時間，加上有收單方塊的流程「下一次」的時間（之後才送的單不會比這個早）
   */
  const nextBatchAt = (t = nowMs()) => {
    let at = null;
    const take = (ms) => { if (Number.isFinite(ms) && (at === null || ms < at)) at = ms; };
    db.getRecords().forEach((r) => {
      if (!['PENDING', 'IN_PROGRESS'].includes(r.status)) return;
      Object.values(r.tasks || {}).forEach((st) => { if (st?.status === 'active' && st.cutoff) take(Date.parse(st.cutoff)); });
    });
    db.getWorkflows().forEach((w) => {
      if (w.deleted || w.active === false) return;
      (w.stages || []).forEach((s) => s.tasks.forEach((x) => { if (x.type === 'BATCH') take(nextCutoff(x.schedule, new Date(t)).getTime()); }));
    });
    return at;
  };
  /** 📅 誰可以提早收單：流程設定的人、這些單的倉庫管理人員、收單方塊指定要收到總表的人 */
  const batchReleaser = (u, wf, def, recs) => serverAccess().can(u, 'workflow.manage')
    || recs.some((r) => (r.warehouseManagers || []).includes(u.id))
    || (def?.notify || []).some((slot) => slotMatches(slot, u, recs[0], orgNow()));
  /**
   * 📅 定時收單：收單時間到了的單，同一個流程、同一步、同一個收單時間＝同一批，一起往下送
   * @returns {number} 送了幾張
   */
  const sweepBatches = (t = nowMs()) => {
    const due = new Map();
    db.getRecords().forEach((r) => {
      if (!['PENDING', 'IN_PROGRESS'].includes(r.status)) return;
      Object.entries(r.tasks || {}).forEach(([taskId, st]) => {
        if (st?.status !== 'active' || !st.cutoff || Date.parse(st.cutoff) > t) return;
        const k = `${r.workflowId}|${batchKey(taskId, st.cutoff)}`;
        if (!due.has(k)) due.set(k, []);
        due.get(k).push(r.id);
      });
    });
    let n = 0;
    due.forEach((ids, k) => { n += releaseGroup(k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1), ids); });
    return n;
  };
  /**
   * 📅 一批一起往下送：一張一張叫引擎；通知合起來——
   *   經手的人（例：倉庫）同一批收到好幾則 → 合成一則（幾張、哪一步、品項合計，點了看這批的總表）；申請人自己的單照舊一張一則
   *   收單方塊另外指定的人（notify）也收到這一則（已經收到的不重複）
   */
  const releaseGroup = (workflowId, key, ids, { early = '', at = new Date(nowMs()).toISOString() } = {}) => {
    const ref = parseBatchKey(key);
    if (!ref) return 0;
    const pool = [];
    const done = [];
    // at：同一批每張的收單時間都一樣（提早收時就是新的批次 key）
    ids.forEach((id) => {
      const r = db.getRecord(id);
      if (!r) return;
      try {
        const res = engine().releaseBatch(r, ref.taskId, { count: ids.length, early, at });
        if (!res) return;
        pool.push(...(res.notifications || []));
        commit({ ...res, notifications: [] });
        done.push(db.getRecord(id) || res.record);
      } catch { /* 這張下次再試（例如扣庫存失敗） */ }
    });
    if (!done.length) return 0;
    const first = done[0];
    const def = findTask(first, ref.taskId);
    const name = first.snapshot?.name || '';
    // 提早收：寫「誰提早收（原本幾點）」，不要寫成原本的時間收的
    const head = `【${name}】📅 ${early ? `${early} 提早收單（原本 ${cutoffText(ref.cutoff)}）` : `${cutoffText(ref.cutoff)} 收單`}，這一批 ${done.length} 張`;
    const totals = totalsShort(batchItemTotals(done, first.snapshot?.fields || []));
    const tail = `${totals ? `｜品項合計：${totals}` : ''}（點這裡看這一批的總表）`;
    const link = { view: 'batch', workflowId, key: early ? batchKey(ref.taskId, at) : key };
    const applicantOf = new Map(done.map((r) => [r.id, r.applicantId]));
    const notes = [];
    const merged = new Set();
    const byUser = new Map();
    pool.forEach((x) => {
      // 申請人自己的單：「來領」這類通知照舊一張一則；要他做的事（例如倉庫的人自己也申請了）照樣算進這一批
      if (applicantOf.get(x.recordId) === x.userId && x.cat !== 'todo') { notes.push(x); return; }
      if (!byUser.has(x.userId)) byUser.set(x.userId, []);
      byUser.get(x.userId).push(x);
    });
    byUser.forEach((list, userId) => {
      if (list.length < 2) { notes.push(...list); return; }
      const steps = new Map();
      list.forEach((x) => {
        const k = `${x.cat === 'todo' ? 'todo' : 'info'}|${x.step || '通知'}`;
        if (!steps.has(k)) steps.set(k, new Set());
        steps.get(k).add(x.recordId);
      });
      const parts = [...steps].map(([k, set]) => { const [kind, step] = k.split('|'); return `${kind === 'todo' ? '輪到你' : ''}「${step}」${set.size} 張`; });
      notes.push({ userId, recordId: '', link, ...(list.some((x) => x.cat === 'todo') ? { cat: 'todo' } : {}), text: `${head}：${parts.join('、')}${tail}` });
      merged.add(userId);
    });
    const org = orgNow();
    const extra = def?.notify?.length ? db.getUsers().filter((u) => u.active && !u.deleted && !merged.has(u.id) && def.notify.some((slot) => slotMatches(slot, u, first, org))) : [];
    extra.forEach((u) => notes.push({ userId: u.id, recordId: '', link, text: `${head}${tail}` }));
    db.addNotifications(notes.map(({ step, ...x }) => x));
    return done.length;
  };

  /**
   * 📌 待辦到期提醒：有日期、還沒做、還沒提醒過，時間到了 → 🔔 通知那個人一次
   *   做完超過 30 天的自動清掉；平常每個請求順便檢查（最多一分鐘一次），伺服器另外每小時叫一次
   * @returns {number} 提醒了幾件
   */
  /**
   * ⏭ 升級（一次）：改版前送出、卡在「沒有人負責」的主管審核（申請人沒有主管）→ 照新的規則跳過，單子繼續往下
   *   之後新送出的單在建立時就會跳過；平常不再檢查（主管改到一半不能被當成沒有主管）
   * ⏭ 升級（一次）：主管自己送的單，「申請人的單位主管」以前交給上級單位的主管 → 改成跳過（自己就是單位主管）
   *   只看申請人是自己單位主管的單；不跳的話，之後有人改主管、重算往上的主管時會卡在「沒有人負責」
   * 👤 升級（一次）：同一個人剛在前一關核准過、還在等他再按一次的審核 → 自動通過
   */
  let stuckChecked = false;
  const passStuckSupervisorsOnce = () => {
    if (stuckChecked) return;
    stuckChecked = true;
    const pass = (r) => {
      try {
        const res = engine().passMissingSupervisors(r);
        if (res) commit(res);
      } catch { /* 這張先不動 */ }
    };
    const open = () => db.getRecords().filter((r) => ['PENDING', 'IN_PROGRESS'].includes(r.status));
    db.upgradeOnce('no-supervisor-skip', () => open().forEach(pass));
    db.upgradeOnce('self-supervisor-skip', () => {
      const units = db.getUnits();
      open().filter((r) => (units.find((x) => x.id === r.unitId)?.supervisors || []).includes(r.applicantId)).forEach(pass);
    });
    // 👤 同一個人剛在前一關核准過（超量審核→領貨審核）：還在等的那一關自動通過
    db.upgradeOnce('repeat-approver-pass', () => open().forEach((r) => {
      try {
        const res = engine().passRepeatedApprovers(r);
        if (res) commit(res);
      } catch { /* 這張先不動 */ }
    }));
  };

  let lastTodoSweep = 0;
  const sweepTodos = ({ force = false } = {}) => {
    const now = nowMs();
    if (!force && Math.abs(now - lastTodoSweep) < 60000) return 0;
    lastTodoSweep = now;
    const list = db.getTodos();
    if (!list.length) return 0;
    const users = new Map(db.getUsers().map((x) => [x.id, x]));
    const keepFrom = now - TODO_LIMITS.keepDoneDays * 86400000;
    const next = list.filter((t) => !(t.done && Date.parse(t.doneAt || t.updatedAt || 0) < keepFrom));
    let changed = next.length !== list.length;
    const notes = [];
    next.forEach((t) => {
      if (t.done || t.remindedAt || !t.due) return;
      const at = todoRemindAt(t);
      if (at == null || at > now) return;
      t.remindedAt = nowISO();
      changed = true;
      const who = users.get(t.userId);
      if (who && who.active && !who.deleted) notes.push({ userId: t.userId, recordId: '', cat: 'todo', link: { view: 'todos' }, text: todoReminderText(t) });
    });
    if (changed) db.saveTodos(next);
    if (notes.length) db.addNotifications(notes);
    return notes.length;
  };

  /** 暫時密碼是否已過期 */
  const tempExpired = (u) => !!u.mustChangePassword && !!u.tempPasswordExpiresAt && Date.now() > Date.parse(u.tempPasswordExpiresAt);
  const requireAnyPermission = (...perms) => {
    const u = requireUser();
    const access = serverAccess();
    if (!perms.some((p) => access.can(u, p))) throw Errors.forbidden();
    return u;
  };
  const unitOf = (u) => db.getUnits().find((x) => x.id === u?.unitId && x.active) || null;
  /** 📊 報表：這個人看得到哪些倉庫、單位、業務 */
  const reportScope = () => {
    const u = requireUser();
    const access = serverAccess();
    const all = access.can(u, 'report.view');
    const warehouses = db.getAllWarehouses().filter((w) => !w.deleted && (all || access.canViewWarehouse(u, w)));
    const units = db.getUnits().filter((x) => x.active && (all || (x.supervisors || []).includes(u.id)));
    const workflows = db.getAllWorkflows().filter((w) => !w.deleted && (all || access.canViewAllOf(u, w.id)));
    return { u, all, warehouses, units, workflows };
  };
  const sessionOf = (u) => {
    const org = orgNow();
    const now = nowMs();
    // 我現在代理誰（畫面要靠這個算「輪到他的單」）：只給比對需要的欄位
    const delegators = delegationLookup(now).delegatorsOf(u).map((p) => {
      const d = db.getDelegations().find((x) => x.userId === p.id && x.delegateId === u.id && delegationStatus(x, now) === 'active');
      return { id: p.id, name: p.name, title: p.title || '', unitId: p.unitId || '', role: p.role, active: true, until: d?.until || '' };
    });
    return {
      user: { ...u, unitName: unitOf(u)?.name || '', rankName: u.role === 'admin' ? '' : org.rankName(org.rankIdOf(u)) },
      permissions: permsOf(u, db.getRankPermissions(), org),
      delegators,
    };
  };

  /** 依申請人單位檢查上限（後端用全部單據計算，前端只拿到加總） */
  const quotaFor = (wf, user, data) => {
    const unit = unitOf(user);
    if (wf.inventory?.enabled && wf.inventory.direction === 'in') return { q: { applies: false, why: 'disabled' }, unit }; // 🛒 補貨不算單位額度
    const q = checkQuota({ workflow: wf, unit, data, records: db.getRecords(), at: nowISO() });
    // 沒有單位的人：只有在有單位設了這個業務的上限時才提醒「不受上限限制」
    if (q.why === 'no_unit' && !db.getUnits().some((x) => !x.deleted && (x.quotas || []).some((r) => r.workflow_id === wf.id))) {
      return { q: { applies: false, why: 'no_rules' }, unit };
    }
    if (!q.applies) return { q, unit };
    const users = db.getUsers();
    const supervisors = unit.supervisors.filter((id) => users.some((x) => x.id === id && x.active));
    return {
      unit,
      q: { ...q, supervisors, supervisorNames: supervisors.filter((id) => id !== user.id).map((id) => displayName(users.find((x) => x.id === id))) },
    };
  };
  const validUnitId = (id) => {
    if (!id) return '';
    if (!db.getUnits().some((u) => u.id === id && u.active)) throw Errors.invalid('單位不存在或已刪除');
    return id;
  };

  const engine = () => {
    const users = db.getUsers().map(sanitize);
    const rotations = db.getRotations();
    const sequences = db.getSequences();
    const targets = db.getArchiveTargets();
    const items = db.getItems();
    const warehouses = db.getWarehouses();
    const rankPerms = db.getRankPermissions();
    const grants = db.getPermissionGrants();
    const now = nowMs();
    const unitList = db.getUnits();
    const org = createOrg({ ranks: db.getRanks(), units: unitList });
    return createEngine({
      delegates: { of: delegationLookup(now).deputiesOf },
      terms: db.getTerms(),
      units: { find: (id) => unitList.find((x) => x.id === id && x.active) || null },
      access: serverAccess(),
      directory: { allUsers: () => users },
      rotation: { last: (key) => rotations[key] ?? null },
      archives: { find: (id) => targets.find((t) => t.id === id) || null },
      sequences: { last: (key) => sequences[key] ?? 0 },
      inventory: inventoryDeps({
        items: () => items, warehouses: () => warehouses, records: () => db.getRecords(), users: () => users,
        globalManagers: () => users.filter((u) => u.active && permissionsFor(u, rankPerms, org, grants, now).includes('inventory.manage')),
        org,
      }),
      org,
    });
  };

  /** 相當於後端的一個資料庫交易：寫入單據 + 通知 + 輪流分派進度 + 歸檔流水號 */
  const commit = ({ record, notifications, rotations, sequences, stock, events }) => {
    db.addMovements(stock);
    (events || []).filter((e) => e.type === 'register').forEach((ev) => stepToRegister(record, ev));
    if ((events || []).some((e) => e.type === 'archive')) archiveToRegister(record, events);
    db.saveRecord(record);
    db.addNotifications((notifications || []).map(({ step, ...n }) => n)); // step：📅 收單合成通知用，不存
    db.saveRotations(rotations);
    db.saveSequences(sequences);
    // 🧩 子流程：開另一張單；這張是別的單開的、結束了 → 告訴那張
    const spawned = (events || []).filter((e) => e.type === 'spawn');
    spawned.forEach((ev) => spawnChild(record.id, ev));
    tellParent(record);
    return { record: spawned.length ? db.getRecord(record.id) || record : record, events };
  };
  /** 🧩 往上找開這張單的單（防止 A 開 B、B 又開 A 一直開下去） */
  const ancestors = (rec) => {
    const out = [];
    for (let p = rec?.parent; p && out.length < 10; p = db.getRecord(p.id)?.parent) out.push(db.getRecord(p.id));
    return out.filter(Boolean);
  };
  /** 🧩 幫申請人開另一個業務的單（申請人一樣；開不成也要告訴原本那張） */
  const spawnChild = (parentId, ev) => {
    const parent = db.getRecord(parentId);
    if (!parent) return;
    const wf = findWorkflow(ev.workflowId);
    const applicant = db.getUsers().find((x) => x.id === parent.applicantId && !x.deleted);
    const chain = [parent, ...ancestors(parent)];
    let child = null;
    let error = '';
    if (!wf || !wf.active) error = '要開的業務已經停用或刪除';
    else if (!applicant?.active) error = '申請人的帳號已停用';
    else if (chain.length >= 5 || chain.some((r) => r.workflowId === wf.id)) error = `「${wf.name}」已經在前面開過了（會一直開下去）`;
    else {
      const who = sanitize(applicant);
      try { child = submitRecord(who, wf, ev.data || {}, { parent: { id: parentId, taskId: ev.taskId, name: parent.snapshot?.name || '' } }, null, who).record; } catch (e) { error = e?.message || '開單失敗'; }
    }
    const res = engine().childSpawned(db.getRecord(parentId), ev.taskId, child && db.getRecord(child.id), error);
    if (res) commit(res);
  };
  const tellParent = (rec) => {
    if (!rec?.parent || !SUBFLOW_ENDED.includes(rec.status)) return;
    const parent = db.getRecord(rec.parent.id);
    const res = parent && engine().childDone(parent, rec);
    if (res) commit(res);
  };

  /** 📒 登記表：這個人能管理／看全部／登記／修改全部的列嗎 */
  const registerCan = (u, reg, which) => {
    const access = serverAccess();
    if (access.can(u, 'register.manage')) return true;
    const org = orgNow();
    const m = (slots) => (slots || []).some((s) => slotMatches(s, u, null, org));
    if (m(reg.managers)) return true;
    if (which === 'view') return m(reg.view_by);
    if (which === 'add') return m(reg.add_by);
    if (which === 'edit') return m(reg.edit_by);
    return false;
  };
  /**
   * canEditAll：可以改任何一列（管理的人、「誰可以修改全部的列」）；看得到全部才改得到
   * canEditOwn：登記的人可以改／刪自己登記的（登記表的開關，預設可以）
   */
  const registerRights = (u, reg) => {
    const manage = registerCan(u, reg, 'manage');
    const editAll = manage || registerCan(u, reg, 'edit');
    return { canManage: manage, canEditAll: editAll, canEditOwn: reg.own_edit !== false, canViewAll: editAll || registerCan(u, reg, 'view'), canAdd: reg.active !== false && (manage || registerCan(u, reg, 'add')) };
  };
  /** 這個人能不能改這一列 */
  const canEditRow = (u, reg, r, row) => r.canEditAll || (r.canEditOwn && row.createdBy === u.id);
  /**
   * 📎 附件掛上去之前的檢查：新加的檔案要是這個人自己上傳的（舊的＝本來就在這筆資料裡，可以留著）
   *   順便把檔名、大小換成上傳時記下的（不信任送來的）
   * @param {object} u @param {object} data 要存的資料（會直接改） @param {Set<string>} [keep] 原本就有的附件 id
   */
  const claimFiles = (u, data, keep = new Set()) => {
    Object.values(data || {}).forEach((v) => {
      if (!Array.isArray(v)) return;
      v.forEach((x, i) => {
        if (!x || !FILE_ID_RE.test(String(x.id))) return;
        const meta = db.findFile(x.id);
        if (!meta || (!keep.has(x.id) && meta.uploaderId !== u.id)) throw Errors.invalid(`附件「${x.name || x.id}」找不到了，請重新上傳`);
        v[i] = { id: meta.id, name: meta.name, size: meta.size, type: meta.type };
      });
    });
  };
  /** 這個人能不能看這個附件：自己上傳的、看得到的單據裡有、看得到的登記表列裡有 */
  const canSeeFile = (u, meta) => {
    if (meta.uploaderId === u.id) return true;
    const has = (data) => fileIdsIn(data).has(meta.id);
    const access = serverAccess();
    if (db.getRecords().some((r) => has(r.data) && access.canView(u, r))) return true;
    const regs = db.getRegisters();
    return db.getRegisterRows().some((row) => {
      if (row.deleted || !has(row.data)) return false;
      const reg = regs.find((x) => x.id === row.registerId);
      return !!reg && (row.createdBy === u.id || registerRights(u, reg).canViewAll);
    });
  };

  /**
   * 📒 歸檔時同時登記到登記表（流程設定 → 🗄️ 歸檔）：從單據帶入一列；必填沒帶到的照樣收下，標「待補」
   * 登記表被停用或刪除了：不登記，歷程上寫一行說明
   */
  /** 登記一列（從單據帶入）；回傳寫在歷程上的說明 */
  function recordToRegister(rec, registerId, map, extra = {}) {
    const reg = db.getRegisters().find((r) => r.id === registerId);
    if (!reg || reg.active === false) return { note: '登記表已停用或刪除，沒有登記', reg: null };
    const { value, missing } = validateRow(reg, recordToRow(reg, rec, map || {}), { partial: true });
    const row = {
      id: `rr_${uid()}`, registerId: reg.id, data: value, createdBy: rec.applicantId, createdByName: rec.applicantName || '', createdAt: nowISO(),
      source: { recordId: rec.id, workflowName: rec.snapshot?.name || '', ...extra },
    };
    db.saveRegisterRow(row);
    return { note: `已登記到「${reg.icon || '📒'} ${reg.name}」${missing.length ? `（待補：${missing.join('、')}）` : ''}`, reg, row };
  }
  function archiveToRegister(rec, events) {
    const cfg = rec.snapshot?.archive || {};
    if (!cfg.register_id) return;
    const last = [...rec.history].reverse().find((h) => h.action === 'archive');
    const { note, reg, row } = recordToRegister(rec, cfg.register_id, cfg.register_map);
    if (last) last.note = `${last.note}；${note}`;
    const ev = events.find((e) => e.type === 'archive');
    if (ev && reg) ev.register = { id: reg.id, name: reg.name, rowId: row.id };
  }
  /** 流程中途的「📒 紀錄歸檔」步驟 */
  function stepToRegister(rec, ev) {
    const h = [...rec.history].reverse().find((x) => x.action === 'register' && x.taskId === ev.taskId);
    const { note, reg, row } = recordToRegister(rec, ev.registerId, ev.map, { taskId: ev.taskId, step: ev.label });
    if (h) h.note = note;
    if (reg) ev.register = { id: reg.id, name: reg.name, rowId: row.id };
  }

  const activeTargetIds = () => db.getArchiveTargets().filter((t) => t.active).map((t) => t.id);

  /** 取得倉庫並檢查權限（manage = 進貨、盤點、品項；否則只要能查看） */
  const warehouseFor = (id, { manage = false } = {}) => {
    const u = requireUser();
    const access = serverAccess();
    const wh = db.getWarehouses().find((w) => w.id === id);
    if (!wh) throw Errors.notFound('找不到此倉庫');
    const ok = manage ? access.canManageWarehouse(u, wh) : access.canViewWarehouse(u, wh);
    if (!ok) throw Errors.forbidden(manage ? `您沒有管理「${wh.name}」的權限` : `您沒有查看「${wh.name}」的權限`);
    return { u, wh };
  };
  const itemsOf = (whId) => db.getItems().filter((i) => warehouseIdOf(i) === whId);

  /**
   * 庫存數字（剩餘可領、倉庫實際數量、結存）只給看得到那個倉庫的人：
   * 倉庫的管理人員／可查看的人、有全部倉庫權限的人、系統管理員。其他人只知道「夠不夠」
   * @returns {(whId: string) => boolean}
   */
  const stockViewer = (u) => {
    const access = serverAccess();
    const whs = db.getWarehouses();
    const memo = {};
    return (whId) => {
      if (!(whId in memo)) memo[whId] = !!u && access.canViewWarehouse(u, whs.find((w) => w.id === whId));
      return memo[whId];
    };
  };
  /** 單據上的結存數字：看不到該倉庫的人拿到遮掉的版本（出庫數量照常顯示） */
  const redactStock = (rec, canSee) => {
    if (!rec?.stockOut && !rec?.history?.some((h) => h.stock)) return rec;
    const whIds = recordWarehouseIds(rec); // 一張單從好幾個倉庫領：每個倉庫都看得到才給結存
    if (whIds.length ? whIds.every(canSee) : canSee(recordWarehouseId(rec))) return rec;
    const copy = JSON.parse(JSON.stringify(rec));
    if (copy.stockOut) {
      delete copy.stockOut.balanceAfter;
      (copy.stockOut.lines || []).forEach((l) => { delete l.balanceAfter; });
    }
    copy.history.forEach((h) => { if (h.stock) h.stock = h.stock.replace(/（結存 [^）]*）/g, '').replace(/，結存.*$/, ''); });
    return copy;
  };
  /** 送單／處理的結果：單據遮結存；低庫存事件不帶數字 */
  const redactResult = (res, u) => {
    const canSee = stockViewer(u);
    const whId = res.record?.warehouseId;
    return {
      ...res,
      record: redactStock(res.record, canSee),
      events: (res.events || []).map((ev) => (ev.type === 'lowstock' && !canSee(ev.warehouseId || whId) ? { ...ev, names: '' } : ev)),
    };
  };

  /**
   * 送出申請（新單，或退回補正後重新送出 previous）：檢查表單、單位上限、庫存，寫入
   * @param {object} u 申請人 @param {object} wf 流程 @param {object} input 表單內容
   * @param {{ quotaReason?: string }} opts @param {object} [previous] 被退回的那張單
   */
  /**
   * 🤝 幫別人填單：代誰申請（不給或是自己＝自己申請）
   *   要有「幫別人填單」權限；對方要是在職的人，而且這個業務他可以申請
   */
  const onBehalfTarget = (me, wf, onBehalfOf) => {
    const id = String(onBehalfOf || '').trim();
    if (!id || id === me.id) return me;
    if (!serverAccess().can(me, 'record.on_behalf')) throw Errors.forbidden('您沒有「幫別人填單」的權限');
    const who = db.getUsers().find((x) => x.id === id && x.active && !x.deleted);
    if (!who) throw Errors.invalid('找不到要代為申請的人（可能已停用）', { on_behalf: '請重新選擇' });
    if (!serverAccess().canStart(who, wf.id)) throw Errors.forbidden(`${displayName(who)}不能申請這個業務（「誰可以申請」沒有他）`);
    return who;
  };
  /** 📝 送出後，送單的人這個業務的草稿就不用了 */
  const dropDraft = (userId, workflowId) => {
    const list = db.getDrafts();
    const next = list.filter((d) => !(d.userId === userId && d.workflowId === workflowId));
    if (next.length !== list.length) db.saveDrafts(next);
  };
  /** u＝申請人（上限、主管、通知都照他）；by＝實際送出的人（幫別人填單時是自己；附件是 by 上傳的） */
  /**
   * ⏱️ 時間不能重疊（流程設定 conflict）：跟同一個業務還有效的單（進行中、已歸檔、退回補正中）比；重疊就擋下來
   *   駁回、撤回、作廢的不算；補正重送時不跟自己比
   */
  const RECORD_HOLDS_TIME = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'RETURNED'];
  /** 名字（不含職稱）：📏 規則的訊息、🔗 跟別的表比名字用 */
  const plainName = (id) => db.getUsers().find((x) => x.id === id)?.name || '';
  /** 流程還有效的單 → 規則要的樣子 */
  const recordRuleRows = (wf, exceptId = '') => db.getRecords().filter((r) => r.workflowId === wf.id && r.id !== exceptId && RECORD_HOLDS_TIME.includes(r.status))
    .map((r) => ({ id: r.id, data: r.data || {}, who: { '@applicant': r.applicantId }, names: { '@applicant': plainName(r.applicantId) || r.applicantName || '' } }));
  /** 登記表的列 → 規則要的樣子 */
  const registerRuleRows = (reg, except = '') => db.getRegisterRows().filter((x) => x.registerId === reg.id && !x.deleted && x.id !== except)
    .map((x) => ({ id: x.id, data: x.data || {}, who: { '@by': x.createdBy }, names: { '@by': plainName(x.createdBy) || x.createdByName || '' } }));
  /** 🔗 不能跟別的表撞：那個表（reg:登記表、wf:流程）的時段；那個表沒開時間規則或刪掉了＝不比 */
  const crossSource = (rule) => {
    const [kind, id] = String(rule.source || '').split(':');
    const src = kind === 'reg' ? db.getRegisters().find((x) => x.id === id && !x.deleted) : kind === 'wf' ? findWorkflow(id) : null;
    if (!src || !conflictOn(src.conflict)) return null;
    const c = src.conflict;
    const rows = (kind === 'reg' ? registerRuleRows(src) : recordRuleRows(src)).map((o) => {
      const sp = spanOf(c, o.data);
      return sp && !sp.bad ? { name: personOf(c, src.fields, o.data, o.names), who: sameText(c, src.fields, o.data, o.names), from: sp.from, to: sp.to, text: spanText(c, o.data), where: kind === 'wf' ? o.id : '' } : null;
    }).filter(Boolean);
    return { label: src.name, rows };
  };
  // 🔀 條件「撞到「值班表」」的名字（伺服器這邊的說明、駁回原因用）
  setSourceNamer((src) => {
    const [kind, id] = String(src || '').split(':');
    return (kind === 'reg' ? db.getRegisters().find((x) => x.id === id && !x.deleted) : kind === 'wf' ? findWorkflow(id) : null)?.name || '';
  });
  /** 同一次檢查裡同一個表只算一次 */
  const memoCross = () => { const m = new Map(); return (rule) => { if (!m.has(rule.source)) m.set(rule.source, crossSource(rule)); return m.get(rule.source); }; };
  /**
   * 📏 時間規則：擋下來的丟錯誤（整句寫在日期下面）；只提醒的回傳文字
   * @param {{ relax?: boolean, allow?: Set<string> }} [opt] relax：↩ 復原（只擋時間重疊，其他規則變成提醒）；allow：時間重疊不算的列
   */
  const enforceRules = (c, fields, data, others, who, names, { relax = false, allow = null, nameOf = () => '', cross = memoCross() } = {}) => {
    if (!conflictOn(c)) return [];
    const res = checkRules(c, data, others, who, { fields, names, cross, nameOf, allow });
    if (res.bad) throw Errors.invalid(`⏱️ ${res.bad}，請檢查`, { fields: { [c.end_date || c.end || c.date]: res.bad }, [c.end_date || c.end || c.date]: res.bad });
    const block = relax ? res.block.filter((b) => b.type === 'overlap') : res.block;
    const warn = relax ? [...res.block.filter((b) => b.type !== 'overlap'), ...res.warn] : res.warn;
    if (block.length) {
      const msg = block.map((b) => b.text).join('\n');
      throw Errors.invalid(msg, { fields: { [c.date]: block[0].type === 'overlap' ? overlapHead(c) : '⚠ 不符合時間規則' }, [c.date]: msg });
    }
    return warn.map((w) => w.text);
  };
  /**
   * 🚦 流程的 ⏱️ 時間規則（寫在流程圖的 🔀 條件上）：送出時算好哪幾條不符合 → { 規則代碼: 說明 }，交給引擎照箭頭判斷
   *   接到 🚫 駁回的＝擋下來（引擎丟錯誤）；其他（例如走主管審核）＝照走，單上記著給審核的人看
   *   日期填錯（結束比開始早）一律擋
   */
  const recordTimeHits = (wf, data, applicantId, exceptId = '') => {
    const c = flowConflict(wf);
    if (!conflictOn(c) || !c.rules.some((r) => r.type !== 'cover')) return {};
    const res = checkRules({ ...c, rules: c.rules.filter((r) => r.type !== 'cover').map((r) => ({ ...r, mode: 'block' })) }, data, recordRuleRows(wf, exceptId),
      { '@applicant': applicantId }, { fields: wf.fields, names: { '@applicant': plainName(applicantId) }, cross: memoCross(), nameOf: (o) => o.id });
    if (res.bad) throw Errors.invalid(`⏱️ ${res.bad}，請檢查`, { [c.end_date || c.end || c.date]: res.bad });
    return Object.fromEntries(res.block.map((b) => [b.id, b.text]));
  };

  /**
   * 🧾 跟別張單重複、➕ 累計超過（寫在流程圖的 🔀 條件上）：送出時查別的單算好 → { 規則代碼: 說明 }，跟時間規則一起交給引擎
   *   重複：這個業務自己的單（駁回、作廢的不算）、登記表的列、別的流程的單；別的表照「欄位名稱一樣」對欄位；沒填的不算重複
   *   累計：這一期（今天、這週一起、這個月、今年）送出的單加上這一張
   */
  const recordCheckHits = (wf, data, u, unitId, exceptId = '', now = new Date()) => {
    const rules = new Map();
    (wf.stages || []).forEach((st) => [st, ...(st.tasks || [])].forEach((x) => leafRules(x.when).forEach((r) => {
      if (r.field === DUP_FIELD || r.field === SUM_FIELD) rules.set(checkSig(r), r);
    })));
    if (!rules.size) return {};
    const out = {};
    const norm = (v) => String(v ?? '').trim().replace(/\s+/g, '').toUpperCase();
    const labelNorm = (s) => String(s || '').replace(/[\s（）()：:]/g, '');
    const fieldOf = (k) => wf.fields.find((f) => f.key === k);
    const live = (id) => db.getRecords().filter((r) => r.workflowId === id && r.id !== exceptId && RECORD_HOLDS_TIME.includes(r.status));
    for (const [sig, r] of rules) {
      if (r.field === DUP_FIELD) {
        const keys = (r.keys || []).filter((k) => fieldOf(k));
        if (!keys.length || keys.some((k) => norm(data[k]) === '')) continue; // 沒填：不算重複
        let rows = [];
        let where = '';
        const [kind, id] = String(r.source || '').split(':');
        if (!r.source) rows = live(wf.id).map((x) => ({ id: x.id, get: (k) => x.data?.[k] }));
        else {
          const src = kind === 'reg' ? db.getRegisters().find((x) => x.id === id && !x.deleted) : kind === 'wf' ? findWorkflow(id) : null;
          if (!src) continue;
          // 別的表：照欄位名稱對（「財產編號」對「財產編號」）；對不到就不比
          const map = Object.fromEntries(keys.map((k) => [k, (src.fields || []).find((f) => labelNorm(f.label) === labelNorm(fieldOf(k).label))?.key]));
          if (keys.some((k) => !map[k])) continue;
          where = src.name;
          rows = kind === 'reg'
            ? db.getRegisterRows().filter((x) => x.registerId === src.id && !x.deleted).map((x) => ({ id: '', get: (k) => x.data?.[map[k]] }))
            : live(src.id).map((x) => ({ id: x.id, get: (k) => x.data?.[map[k]] }));
        }
        const hit = rows.find((row) => keys.every((k) => norm(row.get(k)) !== '' && norm(row.get(k)) === norm(data[k])));
        if (!hit) continue;
        const what = keys.map((k) => `「${fieldOf(k).label}」${data[k]} `).join('＋');
        out[sig] = where ? `🧾 ${what}在「${where}」已經有了` : `🧾 ${what}跟 ${hit.id} 重複`;
      } else {
        const f = fieldOf(r.key);
        if (!f) continue;
        const start = new Date(now);
        start.setHours(0, 0, 0, 0);
        if (r.per === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
        if (r.per === 'month') start.setDate(1);
        if (r.per === 'year') start.setMonth(0, 1);
        const same = r.same ?? '@applicant';
        const others = live(wf.id).filter((x) => new Date(x.createdAt) >= start
          && (same === '@applicant' ? x.applicantId === u.id : same === '@unit' ? !!unitId && x.unitId === unitId : true));
        const mine = Number(data[r.key]) || 0;
        const total = others.reduce((n, x) => n + (Number(x.data?.[r.key]) || 0), 0) + mine;
        if (total > Number(r.n)) out[sig] = `➕ ${SUM_SAME[same] || ''}${SUM_PER[r.per] || '每月'}「${f.label}」加起來 ${total}（這次 ${mine}），超過 ${r.n}`;
      }
    }
    return out;
  };

  const submitRecord = (u, wf, input, { quotaReason = '', warehouseId = '', parent = null } = {}, previous = null, by = u) => {
    const { ok, data, errors } = validateFormData(wf, input);
    if (!ok) throw Errors.invalid('表單資料有誤，請檢查標示的欄位', errors);
    const timeHits = recordTimeHits(wf, data, u.id, previous?.id || '');
    claimFiles(by, data, fileIdsIn(previous?.data));
    const { q, unit } = quotaFor(wf, u, data);
    Object.assign(timeHits, recordCheckHits(wf, data, u, unit?.id || u.unitId || '', previous?.id || ''));
    let quota = q.applies ? q : null;
    if (q.over) {
      // 需求說明：流程有指定欄位（例如「用途」）就用那個欄位，平常選填、超量時必填；沒指定就用另外的「額外需求說明」
      //   流程圖上超過上限是 🚫 駁回或照常走（沒有超量審核）：不用寫（引擎會擋或照走）
      const rf = wf.quota?.reason_field;
      const rfLabel = wf.fields.find((f) => f.key === rf)?.label || '用途';
      const reason = String(rf ? data[rf] ?? '' : quotaReason ?? '').trim();
      const review = quotaOverAction(wf.stages || []) === 'review';
      if (!review) { /* 不用需求說明 */ } else if (!reason && rf) throw Errors.invalid(`超過單位領用上限，請在「${rfLabel}」說明需求（給主管審核）`, { [rf]: '超過單位上限：請說明為什麼需要這麼多' });
      else if (!reason) throw Errors.invalid('超過單位領用上限，請說明額外需求', { quota_reason: '請說明為什麼需要超過上限' });
      if (reason.length > 300) throw Errors.invalid('額外需求說明最多 300 字', rf ? { [rf]: '最多 300 字' } : { quota_reason: '最多 300 字' });
      const { supervisors, supervisorNames, ...rest } = q;
      quota = { ...rest, reason };
    } else if (quota) {
      const { supervisors, supervisorNames, ...rest } = q;
      quota = rest;
    }
    const id = previous ? previous.id : db.nextRecordId(wf.prefix, ymd(nowISO()));
    let result;
    try { result = previous
      ? engine().resubmit(previous, { workflow: wf, data, user: u, unit, quota, warehouseId: String(warehouseId || ''), timeHits })
      : engine().create({ id, workflow: wf, data, user: u, unit, quota, warehouseId: String(warehouseId || ''), filedBy: by.id !== u.id ? by : null, timeHits, parent }); }
    catch (err) {
      // 🚫 送出時就被駁回（時間規則）：原因寫在日期下面
      if (err.details?.autoReject && err.details.time && wf.conflict?.date) {
        const c = wf.conflict;
        err.details = { ...err.details, [c.end_date || c.date]: err.message };
      }
      // 庫存不夠：看不到該倉庫的人不給數字
      if (err.details?.stock && !stockViewer(by)(err.details.stock.warehouseId)) {
        const { available, ...rest } = err.details.stock;
        err.details = { ...err.details, stock: { ...rest, hidden: true } };
      }
      throw err;
    }
    // 🚦 不符合的時間規則（沒被駁回的，例如走了主管審核）：記在單上（審核的人看得到），送出的人也會跳提醒
    const ruleWarnings = Object.values(result.record.timeHits || {});
    if (ruleWarnings.length) result.record.ruleWarnings = ruleWarnings; else delete result.record.ruleWarnings;
    const out = redactResult(commit(result), by);
    if (!previous) dropDraft(by.id, wf.id);
    return out;
  };

  /** 單位主管異動：此單位進行中的單據改由新主管審核（「申請人的單位主管」關卡、超量審核） */
  /**
   * 某個人能做什麼（「🎖️ 我的職權」和人員視窗的「🧾 他能做什麼」共用）：
   * 權限（附原因：層級／指定／臨時）、看得到／管得到的倉庫與單據、可以／不能申請的業務、單位主管、流程裡負責的步驟
   */
  const accessSummary = (me, { forManager = false } = {}) => {
    const access = serverAccess();
    const org = orgNow();
    const units = db.getUnits().filter((x) => !x.deleted);
    const supervisorOf = units.filter((x) => (x.supervisors || []).includes(me.id)).map((x) => ({ id: x.id, name: x.name }));
    const warehouses = db.getWarehouses()
      .map((w) => ({ id: w.id, name: w.name, icon: w.icon, active: w.active !== false, manage: access.canManageWarehouse(me, w), view: access.canViewWarehouse(me, w) }))
      .filter((w) => w.view);
    const wfs = workflowsNow().filter((w) => w.active && !w.incomplete);
    const brief = (w) => ({ id: w.id, name: w.name, icon: w.icon });
    const allWh = db.getWarehouses();
    // 這個步驟會不會輪到我（依單據才知道的對象，用「可能會輪到」判斷）
    const mine = (slot, wf) => {
      const p = parseSlot(slot);
      if (p.kind === UNIT_SUPERVISOR) return supervisorOf.length > 0;
      if (p.kind === WAREHOUSE_MANAGERS) {
        const ids = wf.inventory?.enabled ? warehouseIdsOf(wf.inventory) : [];
        return allWh.some((x) => ids.includes(x.id) && access.canManageWarehouse(me, x));
      }
      if (p.kind === APPLICANT_UNIT) return !!me.unitId && (!p.rankId || atLeast(org, me, p.rankId));
      if (['applicant', 'everyone'].includes(p.kind)) return false;
      return slotMatches(slot, me, null, org);
    };
    const steps = wfs.flatMap((w) => (w.stages || []).flatMap((st) => st.tasks
      .filter((t) => t.type !== 'NOTIFY' && t.type !== 'REGISTER' && (t.assignees || []).some((s) => mine(s, w)))
      .map((t) => ({ workflowId: w.id, workflowName: w.name, icon: w.icon, taskId: t.id, label: t.label, type: t.type }))));
    // 臨時開給我的（層級本來就有的不算）：權限 → 到什麼時候、誰開的、原因
    const rpMe = db.getRankPermissions();
    const byRank = permissionsFor(me, rpMe, org);
    const assigned = byRank.filter((k) => permPeople(rpMe, k).length); // 👤 指定給我的（不是看層級）
    // 🪜 層級給的：權限 → 從哪一層開始有（顯示「主管以上都有」）
    const rankOf = Object.fromEntries(byRank.filter((k) => !assigned.includes(k) && rpMe[k]).map((k) => [k, org.rankName(rpMe[k])]));
    const temporary = {};
    const unitNameOf = (id) => db.getUnits().find((x) => x.id === id)?.name || '';
    db.getPermissionGrants().filter((g) => grantAppliesTo(g, me) && grantActive(g, nowMs())).forEach((g) => {
      (g.perms || []).filter((k) => !byRank.includes(k)).forEach((k) => {
        const cur = temporary[k];
        const later = !cur || (cur.until && (!g.until || Date.parse(g.until) > Date.parse(cur.until)));
        if (later) temporary[k] = { until: g.until || '', reason: g.reason || '', grantedByName: g.grantedByName || '', ...(g.unitId ? { unitName: unitNameOf(g.unitId) } : {}) };
      });
    });
    return {
      isAdmin: me.role === 'admin',
      permissions: permsOf(me),
      assigned,
      rankOf,
      temporary,
      canStart: wfs.filter((w) => access.canStart(me, w.id)).map(brief),
      // 不能申請的業務＋「誰可以申請」（只給人員視窗：回答「為什麼他不能申請？」；自己的職權不列，免得透露名單）
      ...(forManager ? { cannotStart: wfs.filter((w) => !access.canStart(me, w.id)).map((w) => ({ ...brief(w), startBy: w.start_by || [] })) } : {}),
      viewAll: wfs.filter((w) => access.canViewAllOf(me, w.id)).map(brief),
      warehouses,
      supervisorOf,
      steps,
    };
  };

  /**
   * 主管或上級單位異動：進行中的單改由新主管審核（「申請人的單位主管」、超量審核、「往上第 N 層主管」）
   *   上級單位串起來的，往上找的主管也一起重算（所以看全部進行中的單，不只這個單位的）
   */
  const syncUnitSupervisors = (unit) => {
    const users = db.getUsers();
    const units = db.getUnits().filter((x) => x.active && !x.deleted);
    const isActiveUser = (id) => users.some((u) => u.id === id && u.active);
    const active = unit.supervisors.filter(isActiveUser);
    db.getRecords().filter((r) => r.unitId && ['PENDING', 'IN_PROGRESS'].includes(r.status)).forEach((r) => {
      const chain = supervisorChain((id) => units.find((x) => x.id === id) || null, isActiveUser, r.unitId, r.applicantId);
      const sups = r.unitId === unit.id ? active : (r.unitSupervisors || []);
      if (JSON.stringify(chain) === JSON.stringify(r.supervisorChain || null) && JSON.stringify(sups) === JSON.stringify(r.unitSupervisors || [])) return;
      r.unitSupervisors = sups;
      r.supervisorChain = chain;
      const ids = [...new Set([...sups, ...chain.flat()])];
      r.people ||= {};
      ids.forEach((id) => { r.people[id] = displayName(users.find((u) => u.id === id)); });
      r.watchers = [...new Set([...(r.watchers || []), ...ids])].filter((id) => id !== r.applicantId);
      db.saveRecord(r);
    });
  };

  /** 倉庫管理人員或名稱異動：此倉庫進行中的單據改由新的管理人員扣帳 */
  const syncWarehouseRecords = (wh) => {
    const users = db.getUsers().map(sanitize);
    const whs = db.getWarehouses();
    const managersOf = (w) => (w ? resolveSlots(w.managers, users, null, orgNow()).map((u) => u.id) : []);
    db.getRecords().filter((r) => recordWarehouseIds(r).includes(wh.id) && ['PENDING', 'IN_PROGRESS'].includes(r.status)).forEach((r) => {
      // 一張單從好幾個倉庫領：管理人員＝這些倉庫的管理人員
      const mine = recordWarehouseIds(r).map((id) => (id === wh.id ? wh : whs.find((w) => w.id === id))).filter(Boolean);
      const ids = [...new Set(mine.flatMap(managersOf))];
      r.warehouseManagers = ids;
      r.warehouseName = mine.map((w) => w.name).join('、');
      r.people ||= {};
      ids.forEach((id) => { r.people[id] = displayName(users.find((u) => u.id === id)); });
      r.watchers = [...new Set([...(r.watchers || []), ...ids])].filter((id) => id !== r.applicantId);
      db.saveRecord(r);
    });
  };

  return {
    /** 伺服器每小時、啟動時叫一次：過了保留天數的已刪除資料永久刪除（不是 API，畫面不會用到） */
    _sweepTrash: () => sweepTrash({ force: true }),
    _sweepTimeouts: () => sweepTimeouts({ force: true }),
    _sweepTodos: () => sweepTodos({ force: true }),
    _nextBatchAt: () => nextBatchAt(),
    /**
     * 正式開始：清掉假資料，只建一個系統管理員（admin），給暫時密碼（不會過期），第一次登入要改
     * 只有伺服器在「全新的資料夾、沒加 --demo」第一次啟動時呼叫（server/engine.mjs）
     * @returns {{ account: string, tempPassword: string }}
     */
    _cleanStart() {
      const tempPassword = makeTempPassword(random);
      db.cleanData({
        id: 'u_admin', account: 'admin', name: '系統管理員', title: '', unitId: '', role: 'admin', avatar: '系', active: true,
        password: passwords.hash(tempPassword), mustChangePassword: true,
      });
      return { account: 'admin', tempPassword };
    },

    /* ---------- auth ---------- */
    auth: {
      async login(account, password) {
        const key = String(account || '').trim().toLowerCase();
        const u = db.getUsers().find((x) => !x.deleted && x.account.toLowerCase() === key);
        if (!u) { passwords.burn?.(password); throw Errors.unauthorized('帳號或密碼錯誤'); } // 帳號不存在也花一樣的時間
        if (!passwords.verify(String(password ?? ''), u.password)) throw Errors.unauthorized('帳號或密碼錯誤');
        if (!u.active) throw Errors.forbidden('此帳號已停用，請洽系統管理員');
        if (tempExpired(u)) throw Errors.unauthorized('暫時密碼已過期，請找系統管理員重設，或按「忘記密碼？」重新申請');
        db.setSessionUserId(u.id);
        return sessionOf(sanitize(u));
      },
      async logout() { db.clearSession(); },
      /** 目前登入的人；user.mustChangePassword = 用暫時密碼登入，要先設定新密碼 */
      async me() {
        const u = currentUser();
        return u ? sessionOf(u) : null;
      },

      /**
       * 修改自己的帳號、密碼
       *   平常：要輸入目前的密碼；可以只改帳號、只改密碼，或兩個都改
       *   用暫時密碼登入後：一定要設新密碼（不用再輸入目前的密碼），帳號想改再改
       * @param {{ currentPassword?: string, account?: string, password?: string }} input
       * @returns {Promise<object>} 新的 session
       */
      async updateMe(input = {}) {
        const me = currentUser();
        if (!me) throw Errors.unauthorized();
        const list = db.getUsers();
        const u = list.find((x) => x.id === me.id);
        const forced = !!u.mustChangePassword;
        // 只改自己的分機：不用輸入密碼（不是登入用的資料）
        if (input.ext !== undefined && input.account === undefined && input.password === undefined) {
          const ext = String(input.ext ?? '').trim();
          const msg = validateExt(ext);
          if (msg) throw Errors.invalid(msg, { ext: msg });
          u.ext = ext;
          db.saveUsers(list);
          return sessionOf(sanitize(u));
        }
        const account = input.account === undefined ? u.account : String(input.account ?? '').trim();
        const password = String(input.password ?? '');
        if (forced && !password) throw Errors.invalid('請設定新密碼', { password: '請設定新密碼' });
        if (u.mustChangeAccount && account.toLowerCase() === u.account.toLowerCase()) throw Errors.invalid('請把暫時帳號換成自己的帳號', { account: `「${u.account}」是暫時帳號，請換成自己的` });
        if (!forced && !passwords.verify(String(input.currentPassword ?? ''), u.password)) throw Errors.invalid('目前的密碼不對', { currentPassword: '目前的密碼不對' });
        const errors = {};
        if (account !== u.account) {
          const msg = validateAccount(account);
          if (msg) errors.account = msg;
          else if (list.some((x) => x.id !== u.id && x.account.toLowerCase() === account.toLowerCase())) errors.account = '這個帳號已經有人用了，請換一個';
        }
        if (password) {
          const msg = validatePassword(password);
          if (msg) errors.password = msg;
          else if (passwords.verify(password, u.password)) errors.password = forced ? '新密碼不能和暫時密碼一樣' : '新密碼和目前的密碼一樣';
        }
        if (Object.keys(errors).length) throw Errors.invalid(Object.values(errors)[0], errors);
        if (account === u.account && !password) throw Errors.invalid('沒有要修改的內容');
        u.account = account;
        if (account !== me.account) delete u.mustChangeAccount;
        if (password) {
          u.password = passwords.hash(password);
          delete u.mustChangePassword;
          delete u.tempPasswordExpiresAt;
        }
        db.saveUsers(list);
        return sessionOf(sanitize(u));
      },

      /**
       * 忘記密碼（不用登入）：通知有「管理人員帳號」權限的人（系統管理員）。
       * 不論帳號存不存在都回一樣的結果，避免被拿來試哪些帳號存在；同一個人已經有待處理的申請就不重複通知。
       * @param {{ who: string, note?: string }} input who = 帳號或姓名（帳號也忘了可以填姓名）
       */
      async forgotPassword(input = {}) {
        const who = String(input.who ?? '').trim();
        const note = String(input.note ?? '').trim();
        if (!who) throw Errors.invalid('請輸入帳號或姓名', { who: '請輸入帳號或姓名' });
        if (who.length > 30) throw Errors.invalid('帳號或姓名最多 30 字', { who: '最多 30 字' });
        if (note.length > 100) throw Errors.invalid('說明最多 100 字', { note: '最多 100 字' });
        const users = db.getUsers().filter((u) => !u.deleted && u.active);
        const key = who.toLowerCase();
        const matches = users.filter((u) => u.account.toLowerCase() === key || u.name === who);
        const list = db.getPasswordResets();
        const dup = list.some((r) => r.status === 'PENDING'
          && (r.who.toLowerCase() === key || r.candidates.some((id) => matches.some((m) => m.id === id))));
        if (dup) return { ok: true };
        db.savePasswordResets([{ id: `pr_${uid().slice(0, 10)}`, who, note, candidates: matches.map((u) => u.id), status: 'PENDING', createdAt: nowISO() }, ...list].slice(0, 200));
        const rp = db.getRankPermissions();
        const org = orgNow();
        const handlers = users.filter((u) => permsOf(sanitize(u), rp, org).includes('user.manage'));
        const whoText = matches.length === 1 ? `${displayName(matches[0])}（帳號 ${matches[0].account}）`
          : matches.length ? `「${who}」（有 ${matches.length} 位符合）` : `「${who}」（找不到這個帳號或姓名）`;
        db.addNotifications(handlers.map((u) => ({
          userId: u.id, recordId: '', link: { view: 'access' },
          text: `【忘記密碼】${whoText} 申請重設密碼${note ? `：${note}` : ''}。請先確認是本人，再到「👥 人員清單」同意或不同意`,
        })));
        return { ok: true };
      },

      /**
       * 📝 申請帳號（不用登入）：可以選的單位，以及每個單位最低層的職稱
       *   新帳號的層級一律最低（跟基層人員一樣），所以只列最低層級的職稱
       */
      async signupOptions() {
        return { units: signupUnits().map((u) => ({ id: u.id, name: u.name, titles: u.titles })) };
      },
      /**
       * 📝 申請帳號（不用登入）：存成待審核，通知有「管理人員帳號」權限的人（系統管理員）
       *   密碼本人自己設（只存雜湊），同意後就能直接登入；角色一般人員、層級最低
       * @param {{ name, unitId, title?, ext?, account, password, note? }} input
       */
      async requestAccount(input = {}) {
        const s = (v) => String(v ?? '').trim();
        const data = { name: s(input.name), unitId: s(input.unitId), title: s(input.title), ext: s(input.ext), account: s(input.account), note: s(input.note) };
        const password = String(input.password ?? '');
        const errors = {};
        if (!data.name) errors.name = '請輸入姓名';
        else if (data.name.length > 20) errors.name = '姓名最多 20 字';
        const unit = signupUnits().find((u) => u.id === data.unitId);
        if (!unit) errors.unitId = '請選擇單位';
        else if (data.title && !unit.titles.includes(data.title)) errors.title = '請從清單選職稱';
        const extErr = validateExt(data.ext);
        if (extErr) errors.ext = extErr;
        const accErr = validateAccount(data.account);
        if (accErr) errors.account = accErr;
        const pwErr = validatePassword(password);
        if (pwErr) errors.password = pwErr;
        if (data.note.length > 100) errors.note = '最多 100 字';
        const list = db.getSignups();
        const key = data.account.toLowerCase();
        if (!errors.account && (db.getUsers().some((u) => u.account.toLowerCase() === key) || list.some((r) => r.status === 'PENDING' && r.account.toLowerCase() === key))) errors.account = '這個帳號已經有人用了，請換一個';
        if (Object.keys(errors).length) throw Errors.invalid(Object.values(errors)[0], errors);
        if (list.filter((r) => r.status === 'PENDING').length >= 100) throw Errors.conflict('待審核的申請太多了，請直接聯絡系統管理員');
        const req = { id: `sg_${uid().slice(0, 10)}`, ...data, passwordHash: passwords.hash(password), status: 'PENDING', createdAt: nowISO() };
        db.saveSignups([req, ...list].slice(0, 300));
        const users = db.getUsers().filter((u) => !u.deleted && u.active);
        const rp = db.getRankPermissions();
        const org = orgNow();
        const handlers = users.filter((u) => permsOf(sanitize(u), rp, org).includes('user.manage'));
        db.addNotifications(handlers.map((u) => ({
          userId: u.id, recordId: '', link: { view: 'access' },
          text: `【申請帳號】${data.name}（${unit.name}${data.title ? `・${data.title}` : ''}）申請帳號「${data.account}」${data.note ? `：${data.note}` : ''}。請先確認是本人，再到「👥 人員清單」同意或不同意`,
        })));
        return { ok: true };
      },

      /**
       * 我的職權：權限、看得到／管得到的倉庫與單據、可以申請的業務、單位主管、流程裡負責的步驟
       * （只算自己的，不會透露別人的資料）
       */
      async myAccess() {
        return accessSummary(requireUser());
      },
    },

    /* ---------- signups：登入頁「申請帳號」（需 user.manage；任何一位同意就建立帳號） ---------- */
    signups: {
      async list() {
        requireAnyPermission('user.manage');
        const users = db.getUsers();
        const units = db.getUnits();
        return db.getSignups()
          .map(({ passwordHash, ...r }) => ({ ...r, unitName: units.find((x) => x.id === r.unitId && !x.deleted)?.name || '', handledByName: r.handledBy ? displayName(users.find((x) => x.id === r.handledBy)) : '' }))
          .sort((a, b) => (a.status === 'PENDING' ? 0 : 1) - (b.status === 'PENDING' ? 0 : 1) || String(b.createdAt).localeCompare(String(a.createdAt)));
      },
      /**
       * 同意：建立帳號（一般人員）。審核的人可以先改姓名、單位、職稱、分機、帳號（本人打錯也能補救）
       *   密碼一律是暫時的（跟新增人員一樣）：本人第一次登入要改成自己的，tempDays 天內沒登入就失效
       *   password 空白＝用本人申請時設的；填了＝改用這組（本人忘了或打錯時）
       * @param {string} id
       * @param {{ name?, unitId?, title?, ext?, account?, password?, tempDays? }} [edits] 沒給的照申請時填的
       */
      async approve(id, edits = {}) {
        const me = requireAnyPermission('user.manage');
        const list = db.getSignups();
        const req = list.find((r) => r.id === id);
        if (!req) throw Errors.notFound('找不到這個申請');
        if (req.status !== 'PENDING') throw Errors.conflict(`這個申請已經處理過了${req.handledBy ? `（${db.getUsers().find((x) => x.id === req.handledBy)?.name || ''}）` : ''}`);
        const s = (v, d) => (v === undefined || v === null ? d : String(v).trim());
        const data = { name: s(edits.name, req.name), unitId: s(edits.unitId, req.unitId), title: s(edits.title, req.title), ext: s(edits.ext, req.ext || ''), account: s(edits.account, req.account) };
        const password = String(edits.password ?? '');
        const errors = {};
        if (!data.name) errors.name = '請輸入姓名';
        else if (data.name.length > 20) errors.name = '姓名最多 20 字';
        const titleErr = validateTitle(data.title);
        if (titleErr) errors.title = titleErr;
        const extErr = validateExt(data.ext);
        if (extErr) errors.ext = extErr;
        const accErr = validateAccount(data.account);
        if (accErr) errors.account = accErr;
        if (password) { const pwErr = validatePassword(password); if (pwErr) errors.password = pwErr; }
        if (data.unitId && !db.getUnits().some((x) => x.id === data.unitId && !x.deleted)) errors.unitId = '找不到這個單位（可能已被刪除），請重新選';
        if (Object.keys(errors).length) throw Errors.invalid(Object.values(errors)[0], errors);
        const users = db.getUsers();
        if (users.some((u) => u.account.toLowerCase() === data.account.toLowerCase())) throw Errors.conflict(`帳號「${data.account}」已經有人用了，請換一個`, { account: '已經有人用了' });
        const u = {
          id: `u${Date.now().toString(36)}`, ...data, password: password ? passwords.hash(password) : req.passwordHash,
          role: 'staff', avatar: data.name.slice(0, 1), active: true,
          // 跟新增人員一樣是暫時密碼：第一次登入要改成自己的
          mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() + tempDaysOf(edits.tempDays) * 86400000).toISOString(),
        };
        users.push(u);
        db.saveUsers(users);
        Object.assign(req, { status: 'APPROVED', userId: u.id, handledBy: me.id, handledAt: nowISO() });
        delete req.passwordHash;
        db.saveSignups(list);
        db.addNotifications([{ userId: u.id, recordId: '', link: { view: 'account' }, text: `🎉 歡迎！${displayName(me)} 已經同意你的帳號申請，可以開始使用了` }]);
        return { ...sanitize(u), changed: Object.keys(data).filter((k) => data[k] !== (req[k] || '')), newPassword: !!password };
      },
      /** 不同意（例如不認識、資料不對） */
      async reject(id) {
        const me = requireAnyPermission('user.manage');
        const list = db.getSignups();
        const req = list.find((r) => r.id === id);
        if (!req) throw Errors.notFound('找不到這個申請');
        if (req.status !== 'PENDING') throw Errors.conflict('這個申請已經處理過了');
        Object.assign(req, { status: 'REJECTED', handledBy: me.id, handledAt: nowISO() });
        delete req.passwordHash;
        db.saveSignups(list);
        return { ok: true };
      },
    },

    /* ---------- passwordResets：忘記密碼的申請（需 user.manage） ---------- */
    passwordResets: {
      /** 待處理的在前面；附上符合的人（姓名、帳號、單位）讓管理員確認是誰 */
      async list() {
        requireAnyPermission('user.manage');
        const users = db.getUsers();
        const units = db.getUnits();
        const person = (id) => {
          const u = users.find((x) => x.id === id && !x.deleted);
          return u ? { id: u.id, name: displayName(u), account: u.account, unitName: units.find((x) => x.id === u.unitId)?.name || '' } : null;
        };
        return db.getPasswordResets()
          .map((r) => ({ ...r, people: r.candidates.map(person).filter(Boolean), handledByName: r.handledBy ? displayName(users.find((x) => x.id === r.handledBy)) : '' }))
          .sort((a, b) => (a.status === 'PENDING' ? 0 : 1) - (b.status === 'PENDING' ? 0 : 1) || String(b.createdAt).localeCompare(String(a.createdAt)));
      },
      /**
       * 同意：發一組暫時密碼（一天內有效），原本的密碼就不能用了；本人用它登入後要先設定新密碼
       * 暫時密碼只在這次回傳時看得到，請當面或打電話告訴本人
       * @param {string} id 申請
       * @param {{ userId: string }} opts 確認是哪一位（符合的人不只一位、或要改成別人時）
       * @returns {Promise<{ userId, name, account, tempPassword, expiresAt }>}
       */
      async approve(id, { userId } = {}) {
        const me = requireAnyPermission('user.manage');
        const list = db.getPasswordResets();
        const req = list.find((r) => r.id === id);
        if (!req) throw Errors.notFound('找不到這個申請');
        if (req.status !== 'PENDING') throw Errors.conflict('這個申請已經處理過了');
        const users = db.getUsers();
        const u = users.find((x) => x.id === (userId || (req.candidates.length === 1 ? req.candidates[0] : '')) && !x.deleted && x.active);
        if (!u) throw Errors.invalid('請選擇是哪一位的密碼要重設');
        if (u.id === me.id) throw Errors.forbidden('不能替自己發暫時密碼，請另一位系統管理員處理');
        const tempPassword = makeTempPassword(random);
        const expiresAt = new Date(Date.now() + TEMP_PASSWORD_HOURS * 3600 * 1000).toISOString();
        Object.assign(u, { password: passwords.hash(tempPassword), mustChangePassword: true, tempPasswordExpiresAt: expiresAt });
        db.saveUsers(users);
        Object.assign(req, { status: 'APPROVED', userId: u.id, handledBy: me.id, handledAt: nowISO() });
        db.savePasswordResets(list);
        return { userId: u.id, name: displayName(u), account: u.account, tempPassword, expiresAt };
      },
      /** 不同意（例如不是本人申請的） */
      async reject(id) {
        const me = requireAnyPermission('user.manage');
        const list = db.getPasswordResets();
        const req = list.find((r) => r.id === id);
        if (!req) throw Errors.notFound('找不到這個申請');
        if (req.status !== 'PENDING') throw Errors.conflict('這個申請已經處理過了');
        Object.assign(req, { status: 'REJECTED', handledBy: me.id, handledAt: nowISO() });
        db.savePasswordResets(list);
        return { ok: true };
      },
    },

    /* ---------- workflows ---------- */
    workflows: {
      /** 附上流程中指定人員的顯示名稱（申請頁顯示「由誰審核」用，不需要成員名單） */
      async list() {
        const me = requireUser();
        const users = db.getUsers();
        const warehouses = db.getWarehouses();
        const org = orgNow();
        const myUnit = unitOf(me);
        return workflowsNow().map((wf) => {
          const people = Object.fromEntries(referencedUserIds(wf).map((id) => [id, users.find((u) => u.id === id)]).filter(([, u]) => u).map(([id, u]) => [id, displayName(u)]));
          Object.assign(people, orgNames(org)); // 「「一堂」主管以上」這類對象的名稱
          // 「倉庫管理人員」顯示成實際的人（申請頁的流程說明用）；連好幾個倉庫時看選的品項在哪一個
          const whs = wf.inventory?.enabled ? warehouseIdsOf(wf.inventory).map((id) => warehouses.find((w) => w.id === id)).filter(Boolean) : [];
          if (whs.length) {
            const part = (wh) => { const who = resolveSlots(wh.managers, users, null, org).map(displayName); return `${wh.name}管理人員${who.length ? `：${who.join('、')}` : ''}`; };
            people[WAREHOUSE_MANAGERS] = whs.length === 1 ? part(whs[0]) : `倉庫管理人員（看品項在哪個倉庫）：${whs.map(part).join('；')}`;
          }
          // 自己的單位有沒有替這個業務設上限（申請頁才提醒「有單位領用上限」；數量管控預設開著，沒設就是不限）
          const quotaLimited = !!wf.quota?.enabled && !!myUnit?.quotas?.some((r) => r.workflow_id === wf.id);
          return { ...wf, people, quotaLimited };
        });
      },
      /**
       * @param {object} input 流程配方
       * @param {{ announce?: { enabled: boolean, message?: string } }} [opts] 是否同時發布「新業務 / 業務異動」公告
       */
      async save(input = {}, { announce = null, asDraft = false } = {}) {
        const me = requireAnyPermission('workflow.manage');
        const list = db.getWorkflows();
        const existing = input.id ? list.find((w) => w.id === input.id) : null;
        if (input.id && !existing) throw Errors.notFound('找不到此流程');
        const { ok, value, errors } = validateWorkflow(input, {
          others: list.filter((w) => w.id !== input.id),
          userIds: db.getUsers().map((u) => u.id),
          existing,
          // 已停用的歸檔目標：原本就在用的流程可以繼續存，新選擇只能選啟用中的
          archiveTargetIds: [...activeTargetIds(), ...(existing?.archive?.target_id ? [existing.archive.target_id] : [])],
          registerIds: db.getRegisters().filter((r) => r.active !== false || r.id === existing?.archive?.register_id || (existing?.stages || []).some((st) => st.tasks.some((t) => t.register_id === r.id))).map((r) => r.id),
          warehouseIds: db.getWarehouses().filter((w) => w.active || warehouseIdsOf(existing?.inventory).includes(w.id)).map((w) => w.id),
          ...orgIds(),
        });
        // 單號前綴：已刪除的流程用過的也不能再用（恢復時單號才不會重複）
        const prefixWanted = existing ? existing.prefix : String(input.prefix ?? '').trim().toUpperCase();
        const usedByDeleted = db.getAllWorkflows().find((w) => w.deleted && w.id !== input.id && w.prefix === prefixWanted);
        if (usedByDeleted) throw Errors.invalid(`單號前綴 ${prefixWanted} 被已刪除的「${usedByDeleted.name}」用過，請換一個（或到已刪除的清單恢復它）`);
        let base = value;
        if (!ok) {
          if (!asDraft) throw Errors.invalid(errors[0], { list: errors });
          // 草稿：名稱、單號前綴要能用（不能和別的流程重複），其他可以之後再設定
          const name = String(input.name ?? '').trim();
          const prefix = existing ? existing.prefix : String(input.prefix ?? '').trim().toUpperCase();
          if (!name) throw Errors.invalid('先存草稿也要有名稱');
          if (list.some((w) => w.id !== input.id && w.name === name)) throw Errors.invalid(`已有名為「${name}」的流程`);
          if (!/^[A-Z]{2,4}$/.test(prefix)) throw Errors.invalid('先存草稿也要有單號前綴（2–4 個英文字母）');
          if (list.some((w) => w.id !== input.id && w.prefix === prefix)) throw Errors.invalid(`單號前綴 ${prefix} 已被其他流程使用`);
          base = { ...JSON.parse(JSON.stringify(input)), ...value, name, prefix, fields: input.fields || [], stages: input.stages || [] };
        }
        base = { ...base, active: asDraft || !ok ? false : base.active, incomplete: ok ? [] : errors };
        // 「誰可以查看全部單據」只能在 🔐 資料權限 改
        if (!serverAccess().can(me, 'access.manage')) base.viewers = existing?.viewers || [];
        const saved = {
          ...base,
          id: existing?.id ?? `wf_${uid().slice(0, 8)}`,
          version: (existing?.version ?? 0) + 1,
          createdAt: existing?.createdAt ?? nowISO(),
          updatedAt: nowISO(),
        };
        db.saveWorkflow(saved);
        if (announce?.enabled && saved.active) {
          const t = nowISO();
          db.saveAnnouncement({
            id: `an_${uid().slice(0, 8)}`, pinned: false, expiresAt: announceMax() > 0 ? defaultExpiry(announceMax(), nowMs()) : '', active: true,
            ...serviceAnnouncement(saved, { isNewService: !existing, message: announce.message }),
            publishAt: t, createdAt: t, authorId: me.id, authorName: displayName(me),
          });
        }
        return saved;
      },
      /**
       * 刪除申請業務（可以恢復）：同仁就看不到、不能再申請；進行中的單據不受影響（照送出時的流程跑完）
       * @returns {Promise<{ id, name, open: number }>} open = 還在進行中的單據數
       */
      async remove(id) {
        const me = requireAnyPermission('workflow.manage');
        const wf = db.getWorkflows().find((w) => w.id === id);
        if (!wf) throw Errors.notFound('找不到此流程');
        const open = db.getRecords().filter((r) => r.workflowId === id && ['PENDING', 'IN_PROGRESS'].includes(r.status)).length;
        db.saveWorkflow({ ...wf, ...deletedStamp(me), activeBefore: wf.active, active: false, updatedAt: nowISO() });
        return { id, name: wf.name, open };
      },
      async deleted() {
        requireAnyPermission('workflow.manage');
        return db.getAllWorkflows().filter((w) => w.deleted).map((w) => deletedRow(w, { prefix: w.prefix, wasActive: w.activeBefore !== false }));
      },
      /**
       * 恢復原狀（原本啟用就啟用）；連到的倉庫或歸檔目標已經不在 → 先恢復成停用，並回傳 warning
       */
      async restore(id) {
        requireAnyPermission('workflow.manage');
        const wf = db.getAllWorkflows().find((w) => w.id === id && w.deleted);
        if (!wf) throw Errors.notFound('找不到這個已刪除的申請業務');
        if (db.getWorkflows().some((w) => w.name === wf.name)) throw Errors.conflict(`已經有另一個叫「${wf.name}」的申請業務，請先把那個改名`);
        // 連的倉庫有的已經刪除：拿掉那些；全部都不在了 → 先恢復成停用
        const liveWh = db.getWarehouses().map((w) => w.id);
        const whIds = wf.inventory?.enabled ? warehouseIdsOf(wf.inventory) : [];
        const keepWh = whIds.filter((id) => liveWh.includes(id));
        const missingWh = wf.inventory?.enabled && !keepWh.length;
        const missingAt = wf.archive?.target_id && !db.getArchiveTargets().some((t) => t.id === wf.archive.target_id);
        const warning = missingWh ? '它連到的倉庫已經刪除，先恢復成「停用」，請到流程設定改倉庫' : missingAt ? '它的歸檔目標已經刪除，先恢復成「停用」，請到流程設定改歸檔'
          : keepWh.length < whIds.length ? '它連到的倉庫有的已經刪除，已經從這個業務拿掉' : '';
        const { deletedWithWarehouse, ...base } = unstamp(wf);
        if (keepWh.length && keepWh.length < whIds.length) base.inventory = { ...base.inventory, warehouse_ids: keepWh, warehouse_id: keepWh[0] };
        const restored = { ...base, active: missingWh || missingAt ? false : wf.activeBefore !== false, updatedAt: nowISO() };
        db.saveWorkflow(restored);
        return { workflow: restored, warning };
      },
      /** 永久刪除（不能恢復）；以前的單據照樣查得到（單據存了流程副本） */
      async purge(id) {
        requireAnyPermission('workflow.manage');
        return purgeOne('workflow', deletedOne('workflow', id));
      },
      /** 🔐 資料權限：誰可以查看這個業務的全部單據 */
      async setViewers(id, viewers = []) {
        requireAnyPermission('access.manage');
        const wf = db.getWorkflows().find((w) => w.id === id);
        if (!wf) throw Errors.notFound('找不到此流程');
        const clean = cleanSlots(viewers, { userIds: db.getUsers().map((u) => u.id), ...orgIds(), allowEveryone: true });
        return db.saveWorkflow({ ...wf, viewers: clean, updatedAt: nowISO() });
      },
      /** 🔐 資料權限：誰可以申請這個業務（['everyone'] = 所有人；空的 = 只有系統管理員）；流程設定裡的「誰可以申請」是同一個 */
      async setStartBy(id, startBy = []) {
        requireAnyPermission('access.manage', 'workflow.manage');
        const wf = db.getWorkflows().find((w) => w.id === id);
        if (!wf) throw Errors.notFound('找不到此流程');
        const clean = cleanSlots(startBy, { userIds: db.getUsers().map((u) => u.id), ...orgIds(), allowEveryone: true });
        return db.saveWorkflow({ ...wf, start_by: clean.includes('everyone') ? ['everyone'] : clean, updatedAt: nowISO() });
      },
    },

    /* ---------- workflowTemplates：📐 流程模板（設定流程的人用） ---------- */
    workflowTemplates: {
      /** 內建模板在前，接著自己存的（最近改的在前） */
      async list() {
        requireAnyPermission('workflow.manage');
        const mine = db.getWorkflowTemplates().slice().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
        return [...JSON.parse(JSON.stringify(BUILTIN_TEMPLATES)), ...mine];
      },
      /**
       * 新增或修改；修改時沒給的欄位沿用原本的：沒給 flow = 只改名稱、圖示、說明；只給 flow = 只換內容
       * @param {{ id?, name, icon?, desc?, flow? }} input
       */
      async save(input = {}) {
        const me = requireAnyPermission('workflow.manage');
        if (isBuiltInTemplate(input.id)) throw Errors.invalid('內建模板不能修改；可以用它當基底編輯後，再存成自己的模板');
        const list = db.getWorkflowTemplates();
        const existing = input.id ? list.find((t) => t.id === input.id) : null;
        if (input.id && !existing) throw Errors.notFound('找不到這個模板');
        // 修改時沒給的欄位沿用原本的（只換內容 = { id, flow }；只改名稱 = 沒有 flow）
        const merged = existing ? { name: existing.name, icon: existing.icon, desc: existing.desc, ...input, flow: input.flow ?? existing.flow } : input;
        const { ok, value, errors } = validateTemplate(merged, { others: list.filter((t) => t.id !== input.id) });
        if (!ok) throw Errors.invalid(errors[0], { list: errors });
        const t = nowISO();
        const saved = {
          ...value,
          id: existing?.id ?? `tpl_${uid().slice(0, 8)}`,
          createdAt: existing?.createdAt ?? t, createdBy: existing?.createdBy ?? me.id, createdByName: existing?.createdByName ?? displayName(me),
          updatedAt: t, updatedByName: displayName(me),
        };
        db.saveWorkflowTemplate(saved);
        return saved;
      },
      /** 刪除（可以恢復）；已經用模板建好的流程不受影響 */
      async remove(id) {
        const me = requireAnyPermission('workflow.manage');
        if (isBuiltInTemplate(id)) throw Errors.invalid('內建模板不能刪除');
        const tpl = db.getWorkflowTemplates().find((t) => t.id === id);
        if (!tpl) throw Errors.notFound('找不到這個模板');
        db.saveWorkflowTemplate({ ...tpl, ...deletedStamp(me) });
        return { id, name: tpl.name };
      },
      async deleted() {
        requireAnyPermission('workflow.manage');
        return db.getAllWorkflowTemplates().filter((t) => t.deleted).map((t) => deletedRow(t, { desc: t.desc || '' }));
      },
      async restore(id) {
        requireAnyPermission('workflow.manage');
        const tpl = db.getAllWorkflowTemplates().find((t) => t.id === id && t.deleted);
        if (!tpl) throw Errors.notFound('找不到這個已刪除的模板');
        if ([...BUILTIN_TEMPLATES, ...db.getWorkflowTemplates()].some((t) => t.name === tpl.name)) throw Errors.conflict(`已經有另一個叫「${tpl.name}」的模板，請先把那個改名`);
        const restored = { ...unstamp(tpl), updatedAt: nowISO() };
        db.saveWorkflowTemplate(restored);
        return restored;
      },
      async purge(id) {
        requireAnyPermission('workflow.manage');
        return purgeOne('workflowTemplate', deletedOne('workflowTemplate', id));
      },
    },

    /* ---------- warehouses：倉庫（每個倉庫各自的品項、誰能查看／管理） ---------- */
    /* ---------- 📍 locations：倉庫依地點分類（見 core/locations.js） ---------- */
    locations: {
      /**
       * 地點清單（所有人：庫存頁依地點分組）
       * 能管理地點的人另外拿到全部倉庫（含看不到庫存的），地點管理畫面用來拖曳
       */
      async list() {
        const u = requireUser();
        const access = serverAccess();
        const canManage = access.can(u, 'location.manage') || access.can(u, 'warehouse.manage');
        const items = db.getItems();
        return {
          locations: allLocations(),
          canManage,
          warehouses: canManage ? db.getWarehouses().map((w) => ({
            id: w.id, name: w.name, icon: w.icon || '📦', location: w.location || '', active: w.active,
            itemCount: items.filter((i) => i.active && warehouseIdOf(i) === w.id).length,
          })) : [],
        };
      },
      /** 新增地點，或改名（from = 原本的名稱：裡面的倉庫一起改） */
      async save({ name, from = '' } = {}) {
        requireLocations();
        const names = allLocations();
        const old = String(from || '').trim();
        if (old && !names.includes(old)) throw Errors.notFound(`找不到「${old}」這個地點`);
        const { ok, value, error } = validateLocation(name, names.filter((n) => n !== old));
        if (!ok) throw Errors.invalid(error);
        if (!old) {
          if (names.length >= LOCATION_LIST_MAX) throw Errors.invalid(`地點最多 ${LOCATION_LIST_MAX} 個`);
          saveLocations([...names, value]);
          return { name: value, moved: 0 };
        }
        let moved = 0;
        db.getWarehouses().filter((w) => String(w.location || '').trim() === old).forEach((w) => { db.saveWarehouse({ ...w, location: value }); moved += 1; });
        saveLocations(names.map((n) => (n === old ? value : n)));
        return { name: value, from: old, moved };
      },
      /** 刪除地點：裡面的倉庫變成「未指定地點」（倉庫本身不動） */
      async remove({ name } = {}) {
        requireLocations();
        const n = String(name || '').trim();
        const names = allLocations();
        if (!names.includes(n)) throw Errors.notFound(`找不到「${n}」這個地點`);
        let moved = 0;
        db.getWarehouses().filter((w) => String(w.location || '').trim() === n).forEach((w) => { db.saveWarehouse({ ...w, location: '' }); moved += 1; });
        saveLocations(names.filter((x) => x !== n));
        return { name: n, moved };
      },
      /**
       * 把倉庫（可以好幾個）整個搬到某個地點；location = '' → 未指定地點
       * 地點還沒有 → 直接新增
       */
      async move({ warehouseIds = [], location = '' } = {}) {
        requireLocations();
        const ids = [...new Set((Array.isArray(warehouseIds) ? warehouseIds : []).map(String))];
        if (!ids.length) throw Errors.invalid('請選擇要搬的倉庫');
        const whs = db.getWarehouses();
        const missing = ids.filter((id) => !whs.some((w) => w.id === id));
        if (missing.length) throw Errors.notFound('找不到要搬的倉庫（可能已被刪除），請重新整理');
        const names = allLocations();
        let to = '';
        if (String(location || '').trim()) {
          const { ok, value, error } = validateLocation(location, []);
          if (!ok) throw Errors.invalid(error);
          to = value;
          if (!names.includes(to)) saveLocations([...names, to]);
        }
        const moved = whs.filter((w) => ids.includes(w.id) && String(w.location || '').trim() !== to);
        moved.forEach((w) => db.saveWarehouse({ ...w, location: to }));
        return { location: to, moved: moved.map((w) => ({ id: w.id, name: w.name, from: w.location || '' })) };
      },
    },

    warehouses: {
      /**
       * 看得到的倉庫：可查看或可管理的；有 warehouse.manage / access.manage 的人看得到全部（含停用、含權限設定）
       * 每個倉庫附上 canView、canManage、managerNames（倉庫管理人員姓名，方便同仁知道找誰）
       * restockCount：需要補貨的品項數（剩餘可領低於最低庫存、已無可領、申請量超過庫存）；看不到庫存數字的人一律 0
       */
      async list() {
        const u = requireUser();
        const access = serverAccess();
        const admin = access.can(u, 'warehouse.manage') || access.can(u, 'access.manage');
        const designer = access.can(u, 'workflow.manage'); // 設定流程時要選「從哪個倉庫領」
        const users = db.getUsers().map(sanitize);
        const items = db.getItems();
        const org = orgNow();
        const reserved = reservedByItem(db.getRecords());
        const restockOf = (whId) => items.filter((i) => i.active && warehouseIdOf(i) === whId
          && stockStatus({ available: i.stock - reservedOf(reserved, i), safety_stock: i.safety_stock }).key !== 'ok').length;
        return db.getWarehouses()
          .filter((w) => admin || (w.active && (designer || access.canViewWarehouse(u, w))))
          .map((w) => {
            const canView = access.canViewWarehouse(u, w);
            const base = {
              id: w.id, name: w.name, icon: w.icon, location: w.location, note: w.note, active: w.active,
              canView: access.canViewWarehouse(u, w), canManage: access.canManageWarehouse(u, w),
              managerNames: resolveSlots(w.managers, users, null, org).map(displayName),
              itemCount: items.filter((i) => i.active && warehouseIdOf(i) === w.id).length,
              restockCount: canView && w.active ? restockOf(w.id) : 0,
              sheetLabel: canView ? stocktakeCfg().sheets[w.id]?.label || '' : '', // 📋 盤存表上的類別（上次匯入的）
            };
            return admin ? { ...base, managers: w.managers, viewers: w.viewers } : base;
          });
      },
      /**
       * 新增或修改倉庫
       *   基本資料（名稱、圖示、位置、備註、停用）需 warehouse.manage；誰能查看／管理需 access.manage
       *   createWorkflow：同時建立「○○領用」申請業務（需 workflow.manage）
       *   joinWorkflowId：加到現有的申請業務（流程一樣，同仁在同一個業務選品項；需 workflow.manage）
       * @returns {Promise<{ warehouse: object, workflow: object|null }>}
       */
      async save(input = {}, { createWorkflow = false, joinWorkflowId = '' } = {}) {
        const me = requireUser();
        const access = serverAccess();
        const canBasic = access.can(me, 'warehouse.manage');
        const canAccess = access.can(me, 'access.manage');
        if (!canBasic && !canAccess) throw Errors.forbidden();
        const list = db.getWarehouses();
        const existing = input.id ? list.find((w) => w.id === input.id) : null;
        if (input.id && !existing) throw Errors.notFound('找不到此倉庫');
        if (!existing && !canBasic) throw Errors.forbidden('新增倉庫需要「新增倉庫」權限');
        const merged = { ...(existing || { managers: [], viewers: [] }), ...input };
        if (!canAccess) { merged.managers = existing?.managers || []; merged.viewers = existing?.viewers || []; }
        if (!canBasic) ['name', 'icon', 'location', 'note', 'active'].forEach((k) => { merged[k] = existing[k]; });
        const { ok, value, errors } = validateWarehouse(merged, {
          others: list.filter((w) => w.id !== existing?.id), userIds: db.getUsers().map((u) => u.id), existing, ...orgIds(),
        });
        if (!ok) throw Errors.invalid(errors[0], { list: errors });
        if (existing?.active && value.active === false) {
          const using = linkedWorkflowsOf(db.getWorkflows(), existing.id);
          if (using.length) throw Errors.conflict(`還有申請業務從這個倉庫領：${using.map((w) => w.name).join('、')}，請先停用這些業務或改到其他倉庫`);
        }
        const id = existing?.id ?? `wh_${uid().slice(0, 8)}`;

        // 同時建立申請業務：先檢查，全部通過才寫入
        let workflow = null;
        if (createWorkflow) {
          if (!access.can(me, 'workflow.manage')) throw Errors.forbidden('建立申請業務需要「流程設定」權限');
          const workflows = db.getWorkflows();
          // 歸檔：預設只做電子歸檔，需要紙本再到流程設定改
          const draft = requisitionWorkflow({ ...value, id }, { prefix: nextWarehousePrefix(db.getAllWorkflows()), archiveTargetId: defaultArchiveTargetId(db.getArchiveTargets()) });
          const base = draft.name;
          for (let n = 2; workflows.some((w) => w.name === draft.name); n++) draft.name = `${base}（${n}）`;
          const check = validateWorkflow(draft, {
            others: workflows, userIds: db.getUsers().map((u) => u.id), archiveTargetIds: activeTargetIds(), warehouseIds: [...list.map((w) => w.id), id], ...orgIds(),
          });
          if (!check.ok) throw Errors.invalid(`申請業務：${check.errors[0]}`, { list: check.errors });
          workflow = { ...check.value, id: `wf_${uid().slice(0, 8)}`, version: 1, createdAt: nowISO(), updatedAt: nowISO() };
        }

        // 加到現有的申請業務：先檢查，全部通過才寫入
        let joined = null;
        if (joinWorkflowId) {
          if (!access.can(me, 'workflow.manage')) throw Errors.forbidden('加到申請業務需要「流程設定」權限');
          const wf = db.getWorkflows().find((w) => w.id === joinWorkflowId);
          if (!wf?.inventory?.enabled) throw Errors.invalid('找不到這個有庫存連動的申請業務');
          if (!usesWarehouse(wf, id)) {
            const ids = [...warehouseIdsOf(wf.inventory), id];
            joined = { ...wf, inventory: { ...wf.inventory, warehouse_ids: ids, warehouse_id: ids[0] }, updatedAt: nowISO() };
          }
        }

        const saved = db.saveWarehouse({ ...value, ...(existing?.itemTypes ? { itemTypes: existing.itemTypes } : {}), id }); // 🗂️ 類型另外存，這裡不動
        if (workflow) db.saveWorkflow(workflow);
        if (joined) { db.saveWorkflow(joined); workflow = joined; }
        if (existing && (JSON.stringify(existing.managers) !== JSON.stringify(saved.managers) || existing.name !== saved.name)) syncWarehouseRecords(saved);
        return { warehouse: saved, workflow };
      },
      /**
       * 刪除倉庫（可以恢復）：還有東西（數量不是 0）、還有進行中的單要從這裡領，就不能刪
       * 還有申請業務只從這裡領：
       *   - withWorkflows = true（也要有 workflow.manage）→ 那些業務一起刪除，恢復倉庫時一起回來
       *   - 否則 409，details.workflows 列出是哪些（畫面據此問要不要一起刪）
       * 同時也從別的倉庫領的業務：只把這個倉庫從業務拿掉（要有 workflow.manage），恢復倉庫時加回去
       * 數量 0 的品項跟著倉庫一起藏起來，恢復倉庫時一起回來
       * @returns {Promise<{ id, name, workflows: string[], detachedFrom: string[] }>}
       *   workflows = 一起刪除的業務名稱；detachedFrom = 只拿掉這個倉庫的業務名稱
       */
      async remove(id, { withWorkflows = false } = {}) {
        const me = requireAnyPermission('warehouse.manage');
        const wh = db.getWarehouses().find((w) => w.id === id);
        if (!wh) throw Errors.notFound('找不到此倉庫');
        const left = itemsOf(id).filter((i) => i.stock > 0);
        if (left.length) throw Errors.conflict(`「${wh.name}」裡還有東西：${left.slice(0, 5).map((i) => `${i.name} ${i.stock} ${i.unit}`).join('、')}${left.length > 5 ? '…' : ''}。請先移轉到其他倉庫，或盤點調整成 0`, { items: left.map((i) => i.id) });
        const open = db.getRecords().filter((r) => r.warehouseId === id && !r.stockOut && ['PENDING', 'IN_PROGRESS', 'RETURNED'].includes(r.status));
        if (open.length) throw Errors.conflict(`還有 ${open.length} 張申請要從「${wh.name}」領、還沒處理完（${open.slice(0, 3).map((r) => r.id).join('、')}${open.length > 3 ? '…' : ''}），請先處理完或請申請人撤回`);
        const linked = db.getWorkflows().filter((w) => usesWarehouse(w, id));
        const using = linked.filter((w) => warehouseIdsOf(w.inventory).length === 1); // 只從這裡領 → 一起刪除
        const shared = linked.filter((w) => warehouseIdsOf(w.inventory).length > 1); // 還有別的倉庫 → 只拿掉這個倉庫
        const canWf = serverAccess().can(me, 'workflow.manage');
        if (using.length && !withWorkflows) {
          throw Errors.conflict(`還有申請業務從這個倉庫領：${using.map((w) => w.name).join('、')}，${canWf ? '要一起刪除，或先改到其他倉庫' : '要請有「設定流程」權限的人一起刪除，或把它改到其他倉庫'}`, { workflows: using.map((w) => ({ id: w.id, name: w.name })) });
        }
        if (using.length && !canWf) {
          throw Errors.forbidden(`申請業務「${using.map((w) => w.name).join('、')}」從這個倉庫領；刪除申請業務需要「設定流程」權限，請系統管理員協助`);
        }
        if (shared.length && !canWf) {
          throw Errors.forbidden(`申請業務「${shared.map((w) => w.name).join('、')}」也從這個倉庫領；要把這個倉庫從業務拿掉需要「設定流程」權限，請系統管理員協助`);
        }
        const stamp = deletedStamp(me);
        using.forEach((w) => db.saveWorkflow({ ...w, ...stamp, activeBefore: w.active, active: false, deletedWithWarehouse: id, updatedAt: nowISO() }));
        shared.forEach((w) => {
          const rest = warehouseIdsOf(w.inventory).filter((x) => x !== id);
          db.saveWorkflow({ ...w, inventory: { ...w.inventory, warehouse_ids: rest, warehouse_id: rest[0] }, updatedAt: nowISO() });
        });
        db.saveWarehouse({ ...wh, ...stamp, detachedFrom: shared.map((w) => w.id) });
        return { id, name: wh.name, workflows: using.map((w) => w.name), detachedFrom: shared.map((w) => w.name) };
      },
      async deleted() {
        requireAnyPermission('warehouse.manage');
        const items = db.getItems();
        return db.getAllWarehouses().filter((w) => w.deleted)
          .map((w) => deletedRow(w, { itemCount: items.filter((i) => warehouseIdOf(i) === w.id).length }));
      },
      async restore(id) {
        requireAnyPermission('warehouse.manage');
        const wh = db.getAllWarehouses().find((w) => w.id === id && w.deleted);
        if (!wh) throw Errors.notFound('找不到這個已刪除的倉庫');
        if (db.getWarehouses().some((w) => w.name === wh.name)) throw Errors.conflict(`已經有另一個叫「${wh.name}」的倉庫，請先把那個改名`);
        const { detachedFrom = [], ...base } = unstamp(wh);
        const saved = db.saveWarehouse(base);
        // 刪除時只拿掉這個倉庫的業務（同時從好幾個倉庫領的）：加回去
        const reattached = [];
        db.getWorkflows().filter((w) => detachedFrom.includes(w.id) && w.inventory?.enabled && !usesWarehouse(w, id)).forEach((w) => {
          const ids = [...warehouseIdsOf(w.inventory), id];
          db.saveWorkflow({ ...w, inventory: { ...w.inventory, warehouse_ids: ids, warehouse_id: ids[0] }, updatedAt: nowISO() });
          reattached.push({ id: w.id, name: w.name });
        });
        // 跟著倉庫一起刪除的申請業務一起回來（同名的已經有新的了 → 留在已刪除，告訴使用者）
        const restored = [];
        const skipped = [];
        db.getAllWorkflows().filter((w) => w.deleted && w.deletedWithWarehouse === id).forEach((w) => {
          if (db.getWorkflows().some((x) => x.name === w.name)) { skipped.push(w.name); return; }
          const { deletedWithWarehouse, ...rest } = unstamp(w);
          db.saveWorkflow({ ...rest, active: w.activeBefore !== false, updatedAt: nowISO() });
          restored.push({ id: w.id, name: w.name });
        });
        return { ...saved, restoredWorkflows: restored, reattachedWorkflows: reattached, warning: skipped.length ? `申請業務「${skipped.join('、')}」已經有同名的新業務，沒有一起恢復（可以在流程設定最下面恢復）` : '' };
      },
      /** 永久刪除：倉庫連同品項、進出紀錄、跟著一起刪除的申請業務（申請單據不受影響） */
      async purge(id) {
        requireAnyPermission('warehouse.manage');
        return purgeOne('warehouse', deletedOne('warehouse', id));
      },
    },

    /* ---------- org：層級與各單位職稱 ---------- */
    org: {
      /** 所有人：層級表與各單位的職稱（只有名稱，沒有成員名單）；設定「某單位 組長以上」與顯示用 */
      async get() {
        requireUser();
        return {
          ranks: db.getRanks(),
          units: db.getUnits().filter((u) => !u.deleted).map(({ id, name, active, location = '', titles = []}) => ({ id, name, active, location, titles })),
        };
      },
      /**
       * 一次儲存層級表（由低到高）與各單位的職稱（拖曳方塊畫面用；需 unit.manage）
       * @param {{ ranks: {id?, name}[], units: {id, titles: {title, rankId}[]}[], unitOrder?: string[] }} input
       *   還在流程、倉庫設定中使用的層級不能刪；職稱的層級要在新的層級表裡。全部檢查通過才寫入。
       *   titles 的順序＝方塊在格子裡由上到下的順序；unitOrder＝單位由左到右的順序（選填，各處的單位清單也照這個順序）
       */
      async save(input = {}) {
        requireAnyPermission('unit.manage');
        const used = new Set();
        const slotsIn = (wf) => [...(wf.start_by || []), ...(wf.viewers || []), ...(wf.archive?.notify || []),
          ...(wf.stages || []).flatMap((st) => st.tasks.flatMap((t) => [...(t.assignees || []), ...(t.targets || [])]))];
        [...db.getWorkflows().flatMap(slotsIn), ...db.getWarehouses().flatMap((w) => [...w.managers, ...w.viewers])]
          .forEach((slot) => { const { rankId } = parseSlot(slot); if (rankId) used.add(rankId); });
        const rpNow = db.getRankPermissions();
        Object.values(rpNow).forEach((id) => { if (id && typeof id === 'string') used.add(id); }); // 權限門檻用到的層級
        Object.values(rpNow[PEOPLE_KEY] || {}).flat().forEach((slot) => { const { rankId } = parseSlot(slot); if (rankId) used.add(rankId); }); // 👤 指定人員裡的「某單位某層級以上」
        const r = validateRanks(input.ranks, { usedRankIds: [...used], newId: () => `rk_${uid().slice(0, 6)}` });
        if (!r.ok) throw Errors.invalid(r.errors[0], { list: r.errors });
        const rankIds = r.value.map((x) => x.id);
        const units = db.getUnits();
        let unitOrder = null;
        if (input.unitOrder !== undefined) {
          if (!Array.isArray(input.unitOrder)) throw Errors.invalid('單位順序格式不對');
          unitOrder = [...new Set(input.unitOrder.map(String))];
          if (unitOrder.some((id) => !units.some((x) => x.id === id && !x.deleted))) throw Errors.notFound('找不到單位（可能剛被刪除），請重新整理');
        }
        const changes = [];
        for (const u of input.units || []) {
          const existing = units.find((x) => x.id === u.id);
          if (!existing) throw Errors.notFound('找不到單位');
          const check = validateUnit({ ...existing, titles: u.titles }, {
            others: units.filter((x) => x.id !== existing.id), userIds: existing.supervisors, workflows: workflowsNow(), existing, rankIds,
          });
          // 只看職稱的錯誤（其他欄位沿用原本的）
          const titleErrors = check.errors.filter((e) => e.includes('職稱'));
          if (titleErrors.length) throw Errors.invalid(`「${existing.name}」：${titleErrors[0]}`, { list: titleErrors });
          changes.push({ ...existing, titles: check.value.titles });
        }
        // 沒被任何職稱用到、也沒被設定用到的層級才能刪：再確認一次新職稱都指向存在的層級
        const allTitles = units.map((x) => changes.find((c) => c.id === x.id) || x).flatMap((x) => x.titles || []);
        if (allTitles.some((t) => !rankIds.includes(t.rankId))) throw Errors.invalid('有職稱的層級已被刪除，請先把那些職稱移到其他階層');
        db.saveRanks(r.value);
        changes.forEach((u) => db.saveUnit(u));
        if (unitOrder) db.reorderUnits(unitOrder);
        return { ranks: r.value, units: db.getUnits().filter((u) => !u.deleted).map(({ id, name, active, location = '', titles = []}) => ({ id, name, active, location, titles })) };
      },
    },

    /* ---------- support：請系統管理員（或倉庫管理人員）協助 ---------- */
    support: {
      /**
       * 沒有權限改的東西，至少可以請人幫忙：送通知給系統管理員；補貨請求也會送給該倉庫的管理人員
       * @param {{ topic?: 'help'|'restock', message?: string, page?: string, warehouseId?: string, item?: string, qty?: number }} input
       * @returns {Promise<{ sentTo: string[] }>} 收到通知的人（顯示名稱）
       */
      async request(input = {}) {
        const me = requireUser();
        const message = String(input.message ?? '').trim();
        if (message.length > 300) throw Errors.invalid('說明最多 300 字');
        const users = db.getUsers().map(sanitize).filter((u) => u.active);
        const admins = users.filter((u) => u.role === 'admin');
        const who = displayName(me);
        let recipients = admins;
        let text;
        let link = null;
        if (input.topic === 'restock') {
          const wh = db.getWarehouses().find((w) => w.id === input.warehouseId);
          if (!wh) throw Errors.notFound('找不到此倉庫');
          const managers = resolveSlots(wh.managers, users, null, orgNow());
          recipients = [...new Map([...managers, ...admins].map((u) => [u.id, u])).values()];
          const item = String(input.item ?? '').trim();
          const qty = Number(input.qty) || 0;
          link = { view: 'inventory', warehouseId: wh.id }; // 點通知直接打開那個倉庫
          text = `【補貨請求・${wh.name}】${who}${item ? ` 想申請「${item}」${qty ? ` × ${qty}` : ''}，但庫存不夠` : ' 表示這個倉庫目前沒有可申請的品項'}${message ? `：${message}` : ''}`;
        } else {
          if (!message) throw Errors.invalid('請說明需要協助的事情');
          text = `【協助請求】${who}${input.page ? `（在「${String(input.page).slice(0, 20)}」）` : ''}：${message}`;
        }
        recipients = recipients.filter((u) => u.id !== me.id);
        db.addNotifications(recipients.map((u) => ({ userId: u.id, recordId: '', text, ...(link ? { link } : {}) })));
        return { sentTo: recipients.map(displayName) };
      },
    },

    /* ---------- settings：系統用詞 ---------- */
    settings: {
      /** 所有人（畫面顯示用）；只回傳改過的，沒改的用預設 */
      async terms() {
        requireUser();
        return db.getTerms();
      },
      async saveTerms(map = {}) {
        requireAnyPermission('settings.manage');
        const clean = normalizeTerms(map);
        db.saveTerms(clean);
        return clean;
      },
      /** 🗑 已刪除的資料保留幾天（所有人：刪除時的提醒要顯示） */
      async trash() {
        requireUser();
        return { days: trashDays(), options: TRASH_DAY_OPTIONS };
      },
      /** 📋 盤存表的標題（印在表的最上面） */
      async stocktake() {
        requireUser();
        return { title: stocktakeCfg().title || STOCKTAKE_DEFAULT_TITLE, defaultTitle: STOCKTAKE_DEFAULT_TITLE };
      },
      /** 改盤存表的標題：能管理任何一個倉庫的人 */
      async saveStocktake({ title } = {}) {
        const me = requireUser();
        const access = serverAccess();
        if (!db.getWarehouses().some((w) => access.canManageWarehouse(me, w))) throw Errors.forbidden('要能管理倉庫，才能改盤存表的標題');
        const clean = cleanTitle(title);
        saveStocktakeCfg({ title: clean === STOCKTAKE_DEFAULT_TITLE ? '' : clean });
        return { title: clean || STOCKTAKE_DEFAULT_TITLE, defaultTitle: STOCKTAKE_DEFAULT_TITLE };
      },
      /**
       * 🚀 剛架好的系統（空資料夾第一次啟動）：管理員一登入先帶他做——匯入人員、匯入領物（盤存表）
       *   pending：還沒按「完成」；people：除了自己以外有幾個人；items：品項數；warehouses：倉庫數
       */
      async setup() {
        const me = requireUser();
        const pending = !!db.getSettings().setupPending && serverAccess().can(me, 'user.manage');
        if (!pending) return { pending: false };
        return {
          pending,
          people: db.getUsers().filter((u) => !u.deleted && u.id !== me.id).length,
          warehouses: db.getWarehouses().length,
          items: db.getItems().filter((i) => i.active).length,
        };
      },
      async finishSetup() {
        requireAnyPermission('user.manage');
        const { setupPending, ...rest } = db.getSettings();
        db.saveSettings(rest);
        return { pending: false };
      },
      /** ⏳ 公告期限規則：公告最長顯示幾天（大家都讀得到：發布的人要知道能選到哪一天） */
      async announce() {
        requireUser();
        return { maxDays: announceMax(), options: ANNOUNCE_MAX_OPTIONS };
      },
      async saveAnnounce({ maxDays } = {}) {
        requireAnyPermission('announcement.policy');
        const d = Number(maxDays);
        if (!ANNOUNCE_MAX_OPTIONS.includes(d)) throw Errors.invalid(`最長天數只能選：${ANNOUNCE_MAX_OPTIONS.map((x) => x || '不限制').join('、')}`);
        db.saveSettings({ ...db.getSettings(), announceMaxDays: d });
        return { maxDays: d, options: ANNOUNCE_MAX_OPTIONS };
      },
      async saveTrash({ days } = {}) {
        requireAnyPermission('trash.manage');
        const d = Number(days);
        if (!TRASH_DAY_OPTIONS.includes(d)) throw Errors.invalid(`保留天數只能選：${TRASH_DAY_OPTIONS.map((x) => x || '不自動刪除').join('、')}`);
        db.saveSettings({ ...db.getSettings(), trashDays: d });
        const purged = sweepTrash({ force: true }); // 改短了：已經超過的馬上永久刪除
        return { days: d, options: TRASH_DAY_OPTIONS, purged: purged.length };
      },
    },

    /* ---------- announcements：首頁公告 ---------- */
    announcements: {
      /** all = true 時（需 announcement.manage）含已下架、排程中、已過期的公告 */
      async list({ all = false } = {}) {
        const u = requireUser();
        const list = db.getAnnouncements();
        const manage = serverAccess().can(u, 'announcement.manage');
        return sortAnnouncements(all && manage ? list : list.filter((a) => isVisible(a)));
      },
      async save(input = {}) {
        const me = requireAnyPermission('announcement.manage');
        const list = db.getAnnouncements();
        const existing = input.id ? list.find((a) => a.id === input.id) : null;
        if (input.id && !existing) throw Errors.notFound('找不到此公告');
        const { ok, value, errors } = validateAnnouncement(input, { workflowIds: db.getWorkflows().map((w) => w.id), maxDays: announceMax(), now: nowMs() });
        if (!ok) throw Errors.invalid(errors[0], { list: errors });
        const t = nowISO();
        return db.saveAnnouncement({
          ...(existing || { id: `an_${uid().slice(0, 8)}`, publishAt: t, createdAt: t, authorId: me.id, authorName: displayName(me) }),
          ...value, updatedAt: t,
        });
      },
      /** 刪除（可以恢復） */
      async remove(id) {
        const me = requireAnyPermission('announcement.manage');
        const a = db.getAnnouncements().find((x) => x.id === id);
        if (!a) throw Errors.notFound('找不到此公告');
        db.saveAnnouncement({ ...a, ...deletedStamp(me) });
        return { id, name: a.title };
      },
      async deleted() {
        requireAnyPermission('announcement.manage');
        return db.getAllAnnouncements().filter((a) => a.deleted).map((a) => deletedRow(a, { name: a.title }));
      },
      async restore(id) {
        requireAnyPermission('announcement.manage');
        const a = db.getAllAnnouncements().find((x) => x.id === id && x.deleted);
        if (!a) throw Errors.notFound('找不到這個已刪除的公告');
        return db.saveAnnouncement(unstamp(a));
      },
      async purge(id) {
        requireAnyPermission('announcement.manage');
        return purgeOne('announcement', deletedOne('announcement', id));
      },
    },

    /* ---------- archives：歸檔目標 ---------- */
    archives: {
      async list() {
        requireUser();
        return db.getArchiveTargets();
      },
      async save(input = {}) {
        requireArchive();
        const list = db.getArchiveTargets();
        const existing = input.id ? list.find((t) => t.id === input.id) : null;
        if (input.id && !existing) throw Errors.notFound('找不到此歸檔目標');
        const { ok, value, errors } = validateArchiveTarget(input, { others: list.filter((t) => t.id !== input.id), existing });
        if (!ok) throw Errors.invalid(errors[0], { list: errors });
        // 代碼會出現在歸檔編號裡：已刪除的也不能重複（恢復時才不會撞號）
        const sameCode = !existing && db.getAllArchiveTargets().find((t) => t.deleted && t.code === value.code);
        if (sameCode) throw Errors.invalid(`代碼 ${value.code} 被已刪除的「${sameCode.name}」用過，請換一個（或到已刪除的清單恢復它）`);
        if (existing?.active && value.active === false) {
          const using = db.getWorkflows().filter((w) => w.active && w.archive?.target_id === existing.id);
          if (using.length) throw Errors.conflict(`還有流程使用此歸檔目標：${using.map((w) => w.name).join('、')}，請先改流程設定`);
        }
        (value.locations?.length ? value.locations : ['']).forEach((n) => keepArchiveLocations(n));
        return db.saveArchiveTarget({ ...value, id: existing?.id ?? `at_${uid().slice(0, 8)}` });
      },
      /**
       * 刪除：流程還在用、或已經有單據歸檔在這裡就不能刪（改成停用）
       * 預設的電子歸檔要先問使用者（unlock）；確認過就解開
       */
      async remove(id, { unlock = false } = {}) {
        const me = requireArchive();
        const t = db.getArchiveTargets().find((x) => x.id === id);
        if (!t) throw Errors.notFound('找不到此歸檔目標');
        if (t.builtin && !unlock) throw Errors.conflict(`「${t.name}」是預設的電子歸檔（新業務預設歸到這裡），刪除前要先確認`, { code: 'BUILTIN' });
        const using = db.getWorkflows().filter((w) => w.archive?.target_id === id);
        if (using.length) throw Errors.conflict(`還有申請業務歸檔到這裡：${using.map((w) => w.name).join('、')}，請先改流程設定`);
        const filed = db.getRecords().filter((r) => r.archive?.targetId === id).length;
        if (filed) throw Errors.conflict(`「${t.name}」已經歸檔了 ${filed} 張單據，刪除後就查不到；不再使用的話請改成「停用」`);
        const { builtin, ...rest } = t; // 確認過就解開：恢復之後也跟一般的一樣
        db.saveArchiveTarget({ ...rest, ...deletedStamp(me) });
        return { id, name: t.name };
      },
      async deleted() {
        requireArchive();
        return db.getAllArchiveTargets().filter((t) => t.deleted).map((t) => deletedRow(t, { code: t.code }));
      },
      async restore(id) {
        requireArchive();
        const t = db.getAllArchiveTargets().find((x) => x.id === id && x.deleted);
        if (!t) throw Errors.notFound('找不到這個已刪除的歸檔目標');
        if (db.getArchiveTargets().some((x) => x.name === t.name)) throw Errors.conflict(`已經有另一個叫「${t.name}」的歸檔目標，請先把那個改名`);
        return db.saveArchiveTarget(unstamp(t));
      },
      async purge(id) {
        requireArchive();
        return purgeOne('archive', deletedOne('archive', id));
      },
      /**
       * 🗄️ 歸檔設定的拖曳畫面：歸檔目標（含停用的）、每個目標歸了幾張、哪些申請業務歸到哪、紙本的存放地點
       * 能管歸檔的人可以搬目標、管地點；能設定流程的人可以把業務拖到別的目標
       */
      async board() {
        const u = requireAnyPermission(...ARCHIVE_PERMS, 'workflow.manage');
        const access = serverAccess();
        const now = nowMs();
        const records = db.getRecords();
        const workflows = db.getWorkflows();
        const targets = db.getArchiveTargets().map((t) => {
          const filed = records.filter((r) => r.archive?.targetId === t.id);
          return {
            ...t, filed: filed.length,
            expired: filed.filter((r) => r.archive?.retainUntil && Date.parse(r.archive.retainUntil) <= now).length,
          };
        });
        return {
          targets,
          locations: allArchiveLocations(),
          workflows: workflows.map((w) => ({
            id: w.id, name: w.name, icon: w.icon || '📄', active: !!w.active, category: w.category || '',
            targetId: w.archive?.target_id || '', includeRejected: !!w.archive?.include_rejected, notify: (w.archive?.notify || []).length,
          })),
          canTargets: ARCHIVE_PERMS.some((k) => access.can(u, k)),
          canWorkflows: ['archive.manage', 'workflow.manage'].some((k) => access.can(u, k)) || access.can(u, 'data.manage'),
        };
      },
      /**
       * 把申請業務（可以好幾個）改成歸檔到某個目標；之後歸檔的單就照新的（已送出的單照送出時的設定）
       * includeRejected：只給一個業務時可以一起改「被駁回的也歸檔」
       */
      async assign({ workflowIds = [], targetId = '', includeRejected } = {}) {
        requireAnyPermission(...ARCHIVE_PERMS, 'workflow.manage');
        const ids = [...new Set((Array.isArray(workflowIds) ? workflowIds : []).map(String))];
        if (!ids.length) throw Errors.invalid('請選擇申請業務');
        const target = db.getArchiveTargets().find((t) => t.id === targetId);
        if (!target) throw Errors.notFound('找不到這個歸檔目標，請重新整理');
        if (!target.active) throw Errors.invalid(`「${target.name}」已停用，不能再歸到這裡`);
        const list = db.getWorkflows();
        if (ids.some((id) => !list.some((w) => w.id === id))) throw Errors.notFound('找不到要改的申請業務（可能已被刪除），請重新整理');
        const names = new Map(db.getArchiveTargets().map((t) => [t.id, t.name]));
        const moved = [];
        list.filter((w) => ids.includes(w.id)).forEach((w) => {
          const before = w.archive || { target_id: '', notify: [], include_rejected: false };
          const archive = { ...before, notify: before.notify || [], target_id: target.id };
          if (typeof includeRejected === 'boolean' && ids.length === 1) archive.include_rejected = includeRejected;
          if (archive.target_id === before.target_id && !!archive.include_rejected === !!before.include_rejected) return;
          db.saveWorkflow({
            ...w, archive, version: (w.version ?? 0) + 1, updatedAt: nowISO(),
            // 草稿缺的「請選擇歸檔目標」補上了
            ...(Array.isArray(w.incomplete) ? { incomplete: w.incomplete.filter((e) => !/歸檔目標/.test(e)) } : {}),
          });
          moved.push({ id: w.id, name: w.name, from: names.get(before.target_id) || '' });
        });
        return { target: { id: target.id, name: target.name }, moved };
      },
      /**
       * 把歸檔目標（可以好幾個）搬到「只做電子歸檔」或某個紙本存放地點
       * @param {{ targetIds: string[], kind: 'electronic'|'paper', location?: string, from?: string, copy?: boolean, places?: string[], unlock?: boolean }} p
       *   location：搬到哪個地點（還沒有 → 直接新增）
       *   from：從哪一格拖出來的（'' = 只做電子）：紙本放好幾個地點的，只搬那一份；拖到「只做電子」＝拿掉那一份（其他地點還有就還是紙本）
       *   copy：複製＝原本的地點留著，再多放一份到 location（同時存兩個地方）
       *   places：直接指定全部紙本地點（↩ 復原用；[] = 只做電子）
       */
      async place({ targetIds = [], kind = 'paper', location = '', from = '', copy = false, places = null, unlock = false } = {}) {
        requireArchive();
        const ids = [...new Set((Array.isArray(targetIds) ? targetIds : []).map(String))];
        if (!ids.length) throw Errors.invalid('請選擇歸檔目標');
        const all = db.getArchiveTargets();
        const list = all.filter((t) => ids.includes(t.id));
        if (list.length !== ids.length) throw Errors.notFound('找不到要搬的歸檔目標（可能已被刪除），請重新整理');
        const check = (name) => {
          const { ok, value, error } = validateLocation(name, [], ARCHIVE_LOCATION_MAX);
          if (!ok) throw Errors.invalid(error === '請輸入地點名稱' ? '請選擇紙本要放在哪裡' : error);
          return value;
        };
        const exact = Array.isArray(places) ? [...new Set(places.map(check))] : null;
        const paper = exact ? exact.length > 0 : kind !== 'electronic';
        const to = paper && !exact ? check(location) : '';
        const src = String(from || '').trim();
        // 預設的電子歸檔（新業務預設歸到這裡）改成紙本：要先問使用者（unlock）；確認過就解開
        const builtin = paper && list.find((t) => t.builtin && !placesOf(t).length);
        if (builtin && !unlock) throw Errors.conflict(`「${builtin.name}」是預設的電子歸檔（新業務預設歸到這裡），改成紙本前要先確認`, { code: 'BUILTIN' });
        (exact || [to]).forEach((n) => keepArchiveLocations(n)); // 搬空的地點框框也留著（才拖得回去）
        const next = (cur) => {
          if (exact) return exact;
          if (!paper) return src && cur.includes(src) && cur.length > 1 ? cur.filter((x) => x !== src) : [];
          if (copy) return [...cur, to];
          if (src && cur.includes(src)) return cur.map((x) => (x === src ? to : x));
          return cur.length > 1 ? [to, ...cur.slice(1)] : [to];
        };
        const moved = [];
        list.forEach((t) => {
          const before = placesOf(t);
          const after = [...new Set(next(before))];
          if (JSON.stringify(before) === JSON.stringify(after)) return;
          const { builtin: _b, ...rest } = t;
          db.saveArchiveTarget(withPlaces(after.length ? rest : t, after));
          moved.push({ id: t.id, name: t.name, from: src && before.includes(src) ? src : before[0] || '', before, after });
        });
        return { kind: paper ? 'paper' : 'electronic', location: to, moved };
      },
      /** 紙本存放地點：新增，或改名（from = 原本的名稱：放在那裡的歸檔目標一起改；已經歸檔的單照原本寫的） */
      async saveLocation({ name, from = '' } = {}) {
        requireArchive();
        const names = allArchiveLocations();
        const old = String(from || '').trim();
        if (old && !names.includes(old)) throw Errors.notFound(`找不到「${old}」這個存放地點`);
        const { ok, value, error } = validateLocation(name, names.filter((n) => n !== old), ARCHIVE_LOCATION_MAX);
        if (!ok) throw Errors.invalid(error);
        if (!old) {
          if (names.length >= LOCATION_LIST_MAX) throw Errors.invalid(`存放地點最多 ${LOCATION_LIST_MAX} 個`);
          saveArchiveLocations([...names, value]);
          return { name: value, moved: 0 };
        }
        let moved = 0;
        db.getArchiveTargets().filter((t) => placesOf(t).includes(old)).forEach((t) => { db.saveArchiveTarget(withPlaces(t, placesOf(t).map((x) => (x === old ? value : x)))); moved += 1; });
        saveArchiveLocations(names.map((n) => (n === old ? value : n)));
        return { name: value, from: old, moved };
      },
      /** 刪除存放地點：裡面還有歸檔目標就不能刪（紙本一定要有地方放） */
      async removeLocation({ name } = {}) {
        requireArchive();
        const n = String(name || '').trim();
        const names = allArchiveLocations();
        if (!names.includes(n)) throw Errors.notFound(`找不到「${n}」這個存放地點`);
        const inside = db.getArchiveTargets().filter((t) => placesOf(t).includes(n));
        if (inside.length) throw Errors.conflict(`「${n}」還放著：${inside.map((t) => t.name).join('、')}，請先把它們拖到別的地方`);
        saveArchiveLocations(names.filter((x) => x !== n));
        return { name: n };
      },
    },

    /* ---------- records ---------- */
    records: {
      /** 搜尋（歷史紀錄）：篩選 → 排序 → 分頁，只含有權限檢視的單據 */
      async search(query = {}) {
        const u = requireUser();
        const access = serverAccess();
        const canSee = stockViewer(u);
        const mine = query.mine === true || query.mine === '1' || query.mine === 'true'; // 🙋 只看我申請的（含我幫別人填的）
        const page = searchRecords(db.getRecords().filter((r) => access.canView(u, r) && (!mine || r.applicantId === u.id || r.filedBy?.id === u.id)), query);
        return { ...page, items: page.items.map((r) => redactStock(r, canSee)) };
      },
      async list(query = {}) {
        const u = requireUser();
        const access = serverAccess();
        const canSee = stockViewer(u);
        return db.getRecords().filter((r) => access.canView(u, r) && matchRecord(r, query)).map((r) => redactStock(r, canSee));
      },
      /**
       * 🗓️ 流程的排班表：這個業務還有效的單（審核中、已完成、退回補正中）
       *   看不到的單：「同一個」是下拉選單（會議室…）或沒選時，只給時間＋那個選項（busy: true，看得出哪天被借走）；同一個是人的，不給
       *   📏 不符合規則（issues）用全部的單算（看不到的也算進去，只是不列出來）；附件欄位不給
       */
      async schedule(workflowId) {
        const u = requireUser();
        const access = serverAccess();
        const wf = findWorkflow(workflowId);
        if (!wf) throw Errors.notFound('找不到這個申請業務');
        if (!conflictOn(wf.conflict)) throw Errors.invalid('這個業務沒有開「🗓️ 時間・排班表」，沒有排班表');
        const fc = flowConflict(wf); // 規則寫在流程圖的 🔀 條件上
        const issues = ruleIssues(fc, recordRuleRows(wf), { fields: wf.fields, cross: memoCross() });
        const keep = new Set(wf.fields.filter((f) => f.type !== 'file').map((f) => f.key));
        const c = wf.conflict;
        // 🔒 看不到的單：「同一個」都是下拉選單（會議室、公務車）或沒選的，只給時間和那個選項（排班表上看得出哪天被借走了，看不到是誰、做什麼）
        const busyOk = (c.same || []).every((k) => wf.fields.find((f) => f.key === k)?.type === 'select');
        const busyKeys = [c.date, c.end_date, c.start, c.end, ...(c.same || [])].filter(Boolean);
        let busy = 0;
        const rows = db.getRecords().filter((r) => r.workflowId === wf.id && RECORD_HOLDS_TIME.includes(r.status)).map((r) => {
          if (!access.canView(u, r)) return busyOk ? { id: `busy-${++busy}`, busy: true, status: r.status, data: Object.fromEntries(busyKeys.map((k) => [k, r.data?.[k]])) } : null;
          const list = issues.get(r.id) || [];
          return {
            id: r.id, status: r.status, applicantId: r.applicantId, applicantName: plainName(r.applicantId) || r.applicantName || '',
            data: Object.fromEntries(Object.entries(r.data || {}).filter(([k]) => keep.has(k))),
            ...(list.length ? { issues: list, ...(list.some((i) => i.type === 'overlap') ? { conflict: true } : {}) } : {}),
          };
        }).filter(Boolean);
        const counts = dayCounts(fc, recordRuleRows(wf)); // 👥 每天至少幾筆：用全部的單算
        return { workflow: { id: wf.id, name: wf.name, icon: wf.icon, fields: wf.fields, conflict: fc, canApply: access.canStart(u, wf.id) }, rows, ...(counts ? { dayCounts: counts } : {}) };
      },
      /**
       * 📅 定時收單的一批：這一批的單（看得到的）、品項合計、可以一次做完的步驟
       *   key＝`<步驟 id>@<收單時間>`；還沒到時間的「下一批」也可以看（目前累積了哪些）
       */
      async batch(workflowId, key) {
        const u = requireUser();
        const access = serverAccess();
        const ref = parseBatchKey(key);
        const wf = findWorkflow(workflowId);
        if (!ref || !wf) throw Errors.notFound('找不到這一批');
        const all = db.getRecords().filter((r) => r.workflowId === wf.id && r.tasks?.[ref.taskId]?.cutoff === ref.cutoff);
        const def0 = findTask(all[0] || { snapshot: wf }, ref.taskId);
        // 可以收單的人（倉庫管理人員、收單方塊指定的人）收單前就要看得到這一批（備貨）；單據詳情還是照原本的權限
        const rows = all.filter((r) => access.canView(u, r) || batchReleaser(u, wf, def0, [r])).sort((a, b) => String(a.id).localeCompare(String(b.id))); // 單號小的在前
        const def = findTask(rows[0] || all[0] || { snapshot: wf }, ref.taskId);
        const fields = rows[0]?.snapshot?.fields || wf.fields;
        // 還有在等的就算還沒收（舊資料：提早收之後才到的單跟收過的同一個時間）
        const waiting = all.filter((r) => ['PENDING', 'IN_PROGRESS'].includes(r.status) && r.tasks[ref.taskId].status === 'active');
        const released = all.length > 0 && !waiting.length;
        // 一次做完：同一步、輪到這個人、不用另外填東西（備註、途中填的欄位、定期限）
        const bulk = new Map();
        const list = rows.map((r) => {
          access.ownTasks(u, r).forEach(({ def: d }) => {
            if (!['APPROVE', 'EXECUTE', 'CONFIRM'].includes(d.type) || d.require_note || (r.snapshot.fields || []).some((f) => f.fill_at === d.id) || deadlineTargets(r.snapshot, d.id).length) return;
            if (!bulk.has(d.id)) bulk.set(d.id, { taskId: d.id, type: d.type, label: d.label, action: d.type === 'APPROVE' ? (d.approve_text || '核准') : (d.action_text || (d.type === 'CONFIRM' ? '確認沒問題' : '完成')), ids: [] });
            bulk.get(d.id).ids.push(r.id);
          });
          return {
            id: r.id, status: r.status, applicantName: plainName(r.applicantId) || r.applicantName || '', unitName: r.unitName || '',
            summary: fullSummaryOf(r), createdAt: r.createdAt, ...(access.canView(u, r) ? {} : { open: false }),
            now: activeTasks(r).map(({ def: d }) => d.label).join('、'),
          };
        });
        const st0 = (rows[0] || all[0])?.tasks?.[ref.taskId];
        const canRelease = waiting.length > 0 && batchReleaser(u, wf, def, waiting);
        return {
          workflow: { id: wf.id, name: wf.name, icon: wf.icon }, key, label: def?.label || '定時收單', cutoff: ref.cutoff,
          schedule: def?.schedule ? scheduleText(def.schedule) : '', released, releasedAt: st0?.released || '', planned: st0?.planned || '',
          rows: list, hidden: all.length - rows.length, totals: batchItemTotals(rows, fields),
          bulk: [...bulk.values()], canRelease,
        };
      },
      /** 📅 有定時收單的流程：最近的幾批（下一批在最前面）；看得到其中的單才列 */
      async batches() {
        const u = requireUser();
        const access = serverAccess();
        const map = new Map();
        db.getRecords().forEach((r) => Object.entries(r.tasks || {}).forEach(([taskId, st]) => {
          if (!st?.cutoff) return;
          if (!access.canView(u, r) && !(st.status === 'active' && batchReleaser(u, findWorkflow(r.workflowId) || r.snapshot, findTask(r, taskId), [r]))) return;
          const k = `${r.workflowId}|${batchKey(taskId, st.cutoff)}`;
          if (!map.has(k)) {
            const def = findTask(r, taskId);
            map.set(k, { workflowId: r.workflowId, name: r.snapshot?.name || '', icon: r.snapshot?.icon || '📋', key: batchKey(taskId, st.cutoff), label: def?.label || '定時收單', cutoff: st.cutoff, ...(st.planned ? { planned: st.planned } : {}), count: 0, waiting: 0 });
          }
          const b = map.get(k);
          b.count++;
          if (st.status === 'active') b.waiting++;
        }));
        return [...map.values()].sort((a, b) => (b.waiting > 0) - (a.waiting > 0) || b.cutoff.localeCompare(a.cutoff)).slice(0, 60);
      },
      /** 📅 提早收單（例：遇到放假）：現在就把這一批往下送 */
      async releaseBatch(workflowId, key) {
        const u = requireUser();
        const ref = parseBatchKey(key);
        const wf = findWorkflow(workflowId);
        if (!ref || !wf) throw Errors.notFound('找不到這一批');
        const all = db.getRecords().filter((r) => r.workflowId === wf.id && ['PENDING', 'IN_PROGRESS'].includes(r.status) && r.tasks?.[ref.taskId]?.status === 'active' && r.tasks[ref.taskId].cutoff === ref.cutoff);
        if (!all.length) throw Errors.invalid('這一批已經收過了（或沒有等著的單）');
        if (!batchReleaser(u, wf, findTask(all[0], ref.taskId), all)) throw Errors.forbidden('只有流程設定的人、倉庫管理人員或收單方塊指定的人可以提早收單');
        const at = new Date(nowMs()).toISOString();
        const n = releaseGroup(wf.id, key, all.map((r) => r.id), { early: displayName(u), at });
        return { count: n, key: batchKey(ref.taskId, at) }; // 提早收的這一批換成新的 key（之後才到的單留在原本的 key，算下一批）
      },
      async get(id) {
        const u = requireUser();
        const r = db.getRecord(id);
        if (!r) throw Errors.notFound('找不到此單據');
        if (!serverAccess().canView(u, r)) throw Errors.forbidden('您沒有檢視此單據的權限');
        return redactStock(r, stockViewer(u));
      },
      /** @param {{ quotaReason?: string, warehouseId?: string, onBehalfOf?: string }} [opts] onBehalfOf：🤝 代誰申請 */
      async create(workflowId, input, opts = {}) {
        const u = requireUser();
        const wf = findWorkflow(workflowId);
        if (!wf) throw Errors.notFound('找不到此流程');
        const who = onBehalfTarget(u, wf, opts.onBehalfOf);
        if (who === u && !serverAccess().canStart(u, wf.id)) throw Errors.forbidden('您沒有申請這個業務的權限，或業務已停用（請洽系統管理員）');
        if (!wf.active) throw Errors.forbidden('這個業務已停用');
        return submitRecord(who, wf, input, opts, null, u);
      },
      /** 🤝 幫別人填單：這個業務可以代誰申請（要有「幫別人填單」權限；不含自己） */
      async onBehalfOptions(workflowId) {
        const u = requireUser();
        if (!serverAccess().can(u, 'record.on_behalf')) throw Errors.forbidden('您沒有「幫別人填單」的權限');
        const wf = findWorkflow(workflowId);
        if (!wf) throw Errors.notFound('找不到此流程');
        const access = serverAccess();
        const units = db.getUnits();
        return db.getUsers()
          .filter((x) => x.active && !x.deleted && x.id !== u.id && access.canStart(x, wf.id))
          .map((x) => ({ id: x.id, name: x.name, title: x.title || '', unitId: x.unitId || '', unitName: units.find((un) => un.id === x.unitId)?.name || '' }));
      },
      /**
       * 退回補正後重新送出：申請人改好內容，同一個單號從第一關重新跑（上限、庫存重新檢查）
       * @param {string} id @param {object} input 表單內容（同 create） @param {{ quotaReason?: string }} [opts]
       */
      async resubmit(id, input, opts = {}) {
        const u = requireUser();
        const r = db.getRecord(id);
        if (!r) throw Errors.notFound('找不到此單據');
        if (r.applicantId !== u.id) throw Errors.forbidden('只有申請人可以補正後重新送出');
        if (r.status !== 'RETURNED') throw Errors.conflict('這張單現在不是「退回補正」，不能重新送出');
        const wf = findWorkflow(r.workflowId);
        if (!wf || !wf.active) throw Errors.conflict('這個申請業務已經停用，不能重新送出；可以撤回這張單');
        return submitRecord(u, wf, input, opts, r);
      },
      async act(id, action = {}) {
        const u = requireUser();
        const r = db.getRecord(id);
        if (!r) throw Errors.notFound('找不到此單據');
        const keep = fileIdsIn(r.data);
        const before = JSON.parse(JSON.stringify(r));
        const rotBefore = db.getRotations();
        const res = engine().act(r, u, action);
        claimFiles(u, res.record.data, keep); // 途中填的附件
        const out = redactResult(commit(res), u);
        // ↩ 核准按錯了可以收回：沒有扣庫存、沒有登記／歸檔、還沒結束的才可以（見 undo）
        undoLog.delete(id);
        const rec = res.record;
        if (action.decision === 'approve' && !(res.stock || []).length && !Object.keys(res.sequences || {}).length
          && !(res.events || []).some((e) => e.type === 'archive' || e.type === 'register') && ['PENDING', 'IN_PROGRESS'].includes(rec.status)) {
          undoLog.set(id, {
            by: u.id, at: nowMs(), updatedAt: rec.updatedAt, histLen: rec.history.length, before,
            rotBefore: Object.fromEntries(Object.keys(res.rotations || {}).map((k) => [k, rotBefore[k] ?? null])),
            notified: [...new Set((res.notifications || []).map((n) => n.userId))].filter((x) => x !== u.id),
            taskId: action.taskId, label: findTask(rec, action.taskId)?.label || '',
          });
          out.undo = true;
        }
        return out;
      },
      /**
       * ↩ 收回剛剛的核准（按錯了）：自己核准的、10 分鐘內、之後沒有任何人動過這張單
       *   單據回到核准前的樣子，時間軸留一筆「收回核准」；剛剛被通知要處理的人會收到「先不用處理」
       *   有扣庫存、登記、歸檔、或流程已經結束的核准不能收回（act 時就不會記）
       */
      async undo(id) {
        const u = requireUser();
        const r = db.getRecord(id);
        if (!r) throw Errors.notFound('找不到此單據');
        const x = undoLog.get(id);
        if (!x) throw Errors.conflict('沒有可以收回的核准（只能收回自己 10 分鐘內的核准）');
        if (x.by !== u.id) throw Errors.conflict('後面已經有人處理過了，不能收回；要更正請用「↩ 退回」');
        if (nowMs() - x.at > UNDO_MS) { undoLog.delete(id); throw Errors.conflict('已經超過 10 分鐘，不能收回了；要更正請用「↩ 退回」'); }
        if (r.updatedAt !== x.updatedAt || r.history.length !== x.histLen) { undoLog.delete(id); throw Errors.conflict('後面已經有人處理過了，不能收回；要更正請用「↩ 退回」'); }
        undoLog.delete(id);
        const time = nowISO();
        const rec = x.before;
        rec.updatedAt = time;
        rec.history.push({
          stageIndex: rec.stageIndex, taskId: x.taskId, type: 'UNDO', label: x.label, action: 'undo',
          actorId: u.id, actorName: displayName(u), note: '按錯了，收回核准', time,
        });
        db.saveRecord(rec);
        if (Object.keys(x.rotBefore).length) db.saveRotations(x.rotBefore);
        db.addNotifications(x.notified.map((uid) => ({ userId: uid, recordId: rec.id, text: `【${rec.snapshot.name}】${rec.id}：${displayName(u)} 收回了「${x.label}」的核准，先不用處理` })));
        return redactResult({ record: rec, events: [] }, u);
      },
      /**
       * ➕ 臨時加簽／會簽：可以請誰（啟用中的人，不含申請人）；只有現在能審核這一步的人看得到
       * @returns {Promise<{ id, name, unitName }[]>}
       */
      async signerOptions(id, taskId) {
        const u = requireUser();
        const r = db.getRecord(id);
        if (!r) throw Errors.notFound('找不到此單據');
        if (!serverAccess().canActTask(u, r, taskId)) throw Errors.forbidden('現在輪到你審核這一步，才能加人');
        const units = db.getUnits();
        return db.getUsers().filter((x) => !x.deleted && x.active && x.id !== r.applicantId && x.id !== u.id)
          .map((x) => ({ id: x.id, name: displayName(x), unitName: units.find((un) => un.id === x.unitId && !un.deleted)?.name || '' }));
      },
      async addSigner(id, action = {}) {
        const u = requireUser();
        const r = db.getRecord(id);
        if (!r) throw Errors.notFound('找不到此單據');
        return redactResult(commit(engine().addSigner(r, u, action)), u);
      },
      async removeSigner(id, action = {}) {
        const u = requireUser();
        const r = db.getRecord(id);
        if (!r) throw Errors.notFound('找不到此單據');
        return redactResult(commit(engine().removeSigner(r, u, action)), u);
      },
      /** 提醒還沒確認的人（「確認」步驟；同一步 10 分鐘最多一次） */
      async remind(id, action = {}) {
        const u = requireUser();
        const r = db.getRecord(id);
        if (!r) throw Errors.notFound('找不到此單據');
        return redactResult(commit(engine().remind(r, u, action)), u);
      },
      /**
       * 申請人撤回自己的申請（還在進行中、還沒出庫才可以）：
       *   進行中的步驟都取消；已申請未領的數量釋出；本月用量不再計算；不歸檔
       *   通知現在輪到的人「不用處理了」；之後可以在畫面上「再申請一次」（帶入原本填的內容）
       * @param {{ note?: string }} [opts] 撤回原因（選填）
       */
      async withdraw(id, { note = '' } = {}) {
        const u = requireUser();
        const r = db.getRecord(id);
        if (!r) throw Errors.notFound('找不到此單據');
        if (r.applicantId !== u.id) throw Errors.forbidden('只有申請人可以撤回自己的申請');
        if (!['PENDING', 'IN_PROGRESS', 'RETURNED'].includes(r.status)) throw Errors.conflict('這張單已經結束了（完成、駁回或已撤回），不能撤回');
        if (r.stockOut) throw Errors.conflict(r.stockOut.in ? '已經入庫了，不能撤回；要更正請洽倉庫管理人員盤點調整' : '東西已經出庫了，不能撤回；要退回請洽倉庫管理人員');
        const text = String(note ?? '').trim();
        if (text.length > 200) throw Errors.invalid('撤回原因最多 200 字');
        const access = serverAccess();
        const users = db.getUsers().map(sanitize).filter((x) => x.active && x.id !== u.id);
        const deputies = delegationLookup().deputiesOf;
        const waiting = activeTasks(r).flatMap(({ def }) => users.filter((x) => access.isAssignee(x, r, def.id)))
          .flatMap((x) => [x, ...deputies(x.id).filter((d) => d.id !== u.id)]); // 請假的人的代理人也要知道
        const time = nowISO();
        Object.values(r.tasks || {}).forEach((st) => { if (st.status === 'active') st.status = 'cancelled'; });
        r.status = 'WITHDRAWN';
        r.updatedAt = time;
        r.history.push({
          stageIndex: r.stageIndex, taskId: 'withdraw', type: 'WITHDRAW', label: '申請人撤回', action: 'withdraw',
          actorId: u.id, actorName: displayName(u), note: text, time,
        });
        db.saveRecord(r);
        tellParent(r); // 🧩 別的單開的：告訴那張
        const notify = [...new Map(waiting.map((x) => [x.id, x])).values()];
        db.addNotifications(notify.map((x) => ({ userId: x.id, recordId: r.id, text: `【${r.snapshot.name}】${r.id} 已由申請人撤回，不用處理了${text ? `：${text}` : ''}` })));
        return redactResult({ record: r, events: [] }, u);
      },
      /**
       * 🚫 作廢（record.void）：還沒結束的單（待處理、進行中、退回補正）
       *   流程停止、進行中的步驟取消；不歸檔；已申請未領的數量釋出；東西已經出庫的照算用量（庫存不會自動加回）
       *   通知申請人（和代填的人）、現在輪到的人（和他們的職務代理人）
       * @param {{ note: string }} opts 作廢原因（必填，申請人會看到）
       */
      async void(id, { note = '' } = {}) {
        const u = requireUser();
        const access = serverAccess();
        if (!access.can(u, 'record.void')) throw Errors.forbidden('您沒有「作廢單據」的權限');
        const r = db.getRecord(id);
        if (!r) throw Errors.notFound('找不到此單據');
        if (!access.canView(u, r)) throw Errors.forbidden('您看不到這張單據');
        if (!['PENDING', 'IN_PROGRESS', 'RETURNED'].includes(r.status)) throw Errors.conflict('這張單已經結束了（完成、駁回、撤回或已作廢），不能作廢');
        const text = String(note ?? '').trim();
        if (!text) throw Errors.invalid('請寫作廢原因（申請人會看到）');
        if (text.length > 200) throw Errors.invalid('作廢原因最多 200 字');
        const users = db.getUsers().map(sanitize).filter((x) => x.active && x.id !== u.id);
        const deputies = delegationLookup().deputiesOf;
        const waiting = activeTasks(r).flatMap(({ def }) => users.filter((x) => access.isAssignee(x, r, def.id)))
          .flatMap((x) => [x, ...deputies(x.id).filter((d) => d.id !== u.id)]);
        const time = nowISO();
        const name = displayName(u);
        Object.values(r.tasks || {}).forEach((st) => { if (st.status === 'active') st.status = 'cancelled'; });
        r.status = 'VOIDED';
        r.voided = { byId: u.id, byName: name, time, note: text };
        r.updatedAt = time;
        r.people = { ...(r.people || {}), [u.id]: name };
        r.history.push({
          stageIndex: r.stageIndex, taskId: 'void', type: 'VOID', label: '作廢', action: 'void',
          actorId: u.id, actorName: name, note: text, time,
          ...(r.stockOut ? { stock: r.stockOut.in ? '已經入庫的不會自動扣回，要更正請到 📦 庫存調整' : '已經出庫的東西不會自動加回庫存，要的話請到 📦 庫存登記' } : {}),
        });
        db.saveRecord(r);
        tellParent(r); // 🧩 別的單開的：告訴那張
        const tell = [...new Map([
          ...users.filter((x) => x.id === r.applicantId || x.id === r.filedBy?.id).map((x) => [x.id, `【${r.snapshot.name}】${r.id}｜🚫 這張申請已由 ${name} 作廢：${text}`]),
          ...waiting.filter((x) => x.id !== r.applicantId).map((x) => [x.id, `【${r.snapshot.name}】${r.id}｜🚫 已由 ${name} 作廢，不用處理了：${text}`]),
        ]).entries()];
        db.addNotifications(tell.map(([userId, t]) => ({ userId, recordId: r.id, text: t })));
        return redactResult({ record: r, events: [{ type: 'void', recordId: r.id, label: '作廢' }] }, u);
      },
    },

    /* ---------- quota：送單前即時檢查單位上限 ---------- */
    /**
     * 📜 操作紀錄（audit.view）：紀錄本身在伺服器的 audit.log（server/server.py 讀），這裡只負責
     *   - context(ids)：權限檢查＋把紀錄裡出現的代號換成名稱（人、單據、業務、倉庫、品項…），只回傳問到的那些
     *   - list()：原型（資料在瀏覽器）沒有伺服器，所以沒有操作紀錄
     */
    audit: {
      async context(ids = []) {
        requireAnyPermission('audit.view');
        const want = new Set((Array.isArray(ids) ? ids : []).map(String).slice(0, 5000));
        const out = {};
        const put = (id, label) => { if (id && want.has(String(id)) && label) out[id] = label; };
        const users = db.getUsers();
        const nameOf = (id) => users.find((x) => x.id === id)?.name || '';
        users.forEach((u) => put(u.id, `${displayName(u)}${u.deleted ? '（已刪除）' : ''}`));
        const wfs = db.getAllWorkflows();
        wfs.forEach((w) => put(w.id, w.name));
        db.getRecords().forEach((r) => put(r.id, `${r.id}（${wfs.find((w) => w.id === r.workflowId)?.name || '申請'}・${r.applicantName || nameOf(r.applicantId)}）`));
        db.getAllWarehouses().forEach((w) => put(w.id, w.name));
        db.getAllItems().forEach((i) => put(i.id, i.name));
        db.getUnits().forEach((u) => put(u.id, u.name));
        db.getAllAssets().forEach((a) => put(a.id, `${a.name}（${a.no || a.id}）`));
        db.getAllAssetCategories().forEach((c) => put(c.code, c.name));
        db.getAllAnnouncements().forEach((a) => put(a.id, a.title));
        db.getAllWorkflowTemplates().forEach((t) => put(t.id, t.name));
        db.getAllArchiveTargets().forEach((t) => put(t.id, t.name));
        const regs = db.getAllRegisters();
        regs.forEach((r) => put(r.id, r.name));
        db.getRegisterRows().forEach((x) => put(x.id, `${regs.find((r) => r.id === x.registerId)?.name || '登記表'} 的一列（${x.createdByName || ''}）`));
        db.getDelegations().forEach((d) => put(d.id, `${nameOf(d.userId)} 由 ${nameOf(d.delegateId)} 代理`));
        db.getPermissionGrants().forEach((g) => put(g.id, `${g.unitId ? `整個${db.getUnits().find((x) => x.id === g.unitId)?.name || '（已刪除的單位）'}` : nameOf(g.userId)}：${[].concat(g.perms || []).map((k) => PERMISSION_DEFS.find((p) => p.key === k)?.short || k).join('、')}`));
        db.getPasswordResets().forEach((r) => put(r.id, `${(r.candidates || []).map(nameOf).filter(Boolean).join('、') || r.who || ''} 的忘記密碼申請`));
        db.getSignups().forEach((r) => put(r.id, `${r.name || ''}（${r.account || ''}）的帳號申請`));
        return out;
      },
      async list() {
        requireAnyPermission('audit.view');
        return { local: true, items: [], names: {} };
      },
    },

    /**
     * 📊 報表：看得到什麼
     *   - report.view：全部倉庫、全部單位、全部業務
     *   - 沒有的話：看得到的倉庫（領用統計、庫存概況）＋自己是主管的單位領了什麼＋看得到全部單據的業務（申請統計）
     */
    reports: {
      /** 這個人看不看得到報表（選單要不要顯示） */
      async available() {
        const { all, warehouses, units, workflows } = reportScope();
        return { all, any: all || !!(warehouses.length || units.length || workflows.length) };
      },
      /** @param {{ from?: string, to?: string, warehouseId?: string, unitId?: string }} q 日期 YYYY-MM-DD（含當天）；unitId '-' = 沒有單位 */
      async get(q = {}) {
        const { all, warehouses, units, workflows } = reportScope();
        if (!all && !warehouses.length && !units.length && !workflows.length) throw Errors.forbidden();
        const whIds = new Set(warehouses.map((w) => w.id));
        const unitIds = new Set(units.map((x) => x.id));
        const wfIds = new Set(workflows.map((w) => w.id));
        const from = String(q.from || '').slice(0, 10);
        const to = String(q.to || '').slice(0, 10);
        const warehouseId = whIds.has(q.warehouseId) ? q.warehouseId : '';
        const unitId = q.unitId === '-' || unitIds.has(q.unitId) ? q.unitId : '';
        const items = db.getAllItems().filter((i) => !i.deleted);
        const records = db.getRecords();
        const movements = db.getMovements();
        const itemOk = (i) => all || whIds.has(warehouseIdOf(i));
        const recordOk = (r) => all || unitIds.has(r.unitId);
        return {
          scope: {
            all,
            warehouses: warehouses.map((w) => ({ id: w.id, name: w.name, icon: w.icon || '📦' })),
            units: (all ? db.getUnits().filter((x) => x.active) : units).map((x) => ({ id: x.id, name: x.name })),
            workflows: workflows.length,
          },
          consumption: consumptionReport({ movements, items, records, warehouses: db.getAllWarehouses(), from, to, unitId, warehouseId, itemOk, recordOk }),
          stock: whIds.size ? stockReport({ items: typed(items), movements, records, warehouses: db.getAllWarehouses(), at: nowMs(), warehouseId, itemOk: (i) => whIds.has(warehouseIdOf(i)) }) : null,
          records: wfIds.size ? recordsReport({ records, workflows: db.getAllWorkflows(), from, to, unitId, recordOk: (r) => wfIds.has(r.workflowId) }) : null,
        };
      },
    },

    quota: {
      /** @param {{ warehouseId?: string }} [opts] 業務連好幾個倉庫時：填單時選的品項是哪個倉庫的 */
      async check(workflowId, input = {}, { warehouseId = '', onBehalfOf = '' } = {}) {
        const u = requireUser();
        const wf = findWorkflow(workflowId);
        if (!wf) throw Errors.notFound('找不到此流程');
        const { q } = quotaFor(wf, onBehalfTarget(u, wf, onBehalfOf), input); // 🤝 代別人申請：上限看他的單位
        if (q.applies) q.overAction = quotaOverAction(wf.stages || []); // 超過上限時流程圖上怎麼走：駁回／超量審核／照走
        const { supervisors, ...publicInfo } = q; // 不回傳主管 id
        // 庫存提示：只回傳這個（這些）品項的數量，不回傳其他人的單據
        const inv = wf.inventory;
        if (!inv?.enabled) return publicInfo;
        const findItem = (wh, n) => db.getItems().find((i) => i.name === n && i.active && warehouseIdOf(i) === wh) || null;
        const reservedMap = reservedByItem(db.getRecords());
        const canSee = stockViewer(u);
        const whs = db.getWarehouses();
        /** 一樣東西的庫存提示；blocked：剩餘可領不夠（或沒有這個品項）→ 不能送出 */
        const stockOf = (name, qty, whId) => {
          const item = findItem(whId, name);
          const whName = whs.find((w) => w.id === whId)?.name || '';
          if (!item) return { found: false, name, qty, blocked: true, warehouseId: whId, warehouseName: whName };
          const reserved = reservedMap[stockKey(whId, name)] || 0;
          const s0 = { found: true, name, qty, unit: item.unit, onHand: item.stock, reserved, available: item.stock - reserved, safety: item.safety_stock,
            blocked: inv.direction !== 'in' && qty > item.stock - reserved, warehouseId: whId, warehouseName: whName, restock: inv.direction === 'in' };
          if (canSee(whId)) return s0;
          // 看不到這個倉庫的人：只告訴他夠不夠，不給數字
          const { onHand, reserved: r0, available, safety, ...rest } = s0;
          return { ...rest, hidden: true };
        };
        // 指定的倉庫（填單時選的、或單據原本的倉庫）優先；沒指定就看品項在哪個倉庫
        const whFor = (name, wanted) => (wanted && whs.some((w) => w.id === wanted) ? wanted : (pickWarehouse(inv, name, '', findItem).id || warehouseIdOf(inv)));
        if (multiItem(inv, wf.fields)) {
          // 一張單好幾樣：每一樣各自的庫存、上限
          publicInfo.lines = linesOf(inv, wf.fields, input, String(warehouseId || '')).map((l) => ({
            item: l.item, qty: l.qty, warehouseId: whFor(l.item, l.warehouseId),
            quota: (q.lines || []).find((x) => x.item === l.item) || null,
          })).map((l) => ({ ...l, stock: stockOf(l.item, l.qty, l.warehouseId) }));
          // 只有一樣：庫存數字照一張一樣的格式攤平
          publicInfo.stock = { ...(publicInfo.lines.length === 1 ? publicInfo.lines[0].stock : {}), multi: true, blocked: publicInfo.lines.some((l) => l.stock.blocked) };
          return publicInfo;
        }
        const name = input[inv.item_field];
        if (name) publicInfo.stock = stockOf(name, Number(input[inv.qty_field]) || 0, whFor(name, String(warehouseId || '')));
        return publicInfo;
      },
      /**
       * 填單「☰ 詳細資料」每一行要顯示的：剩餘可領、申請人單位的上限與本月已領
       *   stock：這個業務連的倉庫的品項；看得到那個倉庫才給數字（available、low），不然只說有沒有（out）
       *   quota：申請人單位替這個業務設的上限（沒設＝null）；只有自己單位的，不含其他人的單據
       */
      async items(workflowId) {
        const u = requireUser();
        const wf = findWorkflow(workflowId);
        if (!wf) throw Errors.notFound('找不到此流程');
        if (!serverAccess().canStart(u, wf.id)) throw Errors.forbidden('您沒有申請這個業務的權限');
        const out = { stock: [], quota: null };
        if (wf.inventory?.enabled) {
          const ids = warehouseIdsOf(wf.inventory);
          const reserved = reservedByItem(db.getRecords());
          const canSee = stockViewer(u);
          out.stock = db.getItems().filter((i) => i.active && ids.includes(warehouseIdOf(i))).map((i) => {
            const wh = warehouseIdOf(i);
            const available = i.stock - reservedOf(reserved, i);
            return canSee(wh)
              ? { warehouseId: wh, name: i.name, unit: i.unit, available, low: available > 0 && available <= (i.safety_stock || 0) }
              : { warehouseId: wh, name: i.name, unit: i.unit, out: available <= 0 };
          });
        }
        const unit = unitOf(u);
        const rules = wf.quota?.enabled && unit ? (unit.quotas || []).filter((r) => r.workflow_id === wf.id) : [];
        if (rules.length) {
          const records = db.getRecords();
          const at = nowISO();
          out.quota = {
            unitName: unit.name,
            items: rules.map((r) => ({
              item: r.item, perRequest: r.per_request ?? null, monthly: r.monthly ?? null,
              used: usedThisMonth(records, { unitId: unit.id, workflowId: wf.id, itemField: wf.quota.item_field, qtyField: wf.quota.qty_field, item: r.item, at }),
            })),
          };
        }
        return out;
      },
    },

    /* ---------- inventory：庫存 ---------- */
    inventory: {
      /**
       * 品項目錄（所有人）：名稱、單位、圖片、所屬倉庫（名稱、圖示），填單時看圖選品項用（不含數量）
       * 業務連好幾個倉庫時，申請表依倉庫分組顯示
       */
      async catalog() {
        requireUser();
        const whs = new Map(db.getWarehouses().filter((w) => w.active).map((w) => [w.id, w]));
        return typed(db.getItems().filter((i) => i.active && whs.has(warehouseIdOf(i))))
          .map(({ id, name, unit, image, type, typeAt, ...rest }) => {
            const wh = whs.get(warehouseIdOf(rest));
            return { id, name, unit, image: image || '', type, typeAt, warehouseId: wh.id, warehouseName: wh.name, warehouseIcon: wh.icon || '📦' };
          });
      },
      /** 某倉庫的庫存總覽：目前數量、已申請未領、剩餘可領、本月進出，以及從這個倉庫申請的業務 */
      async summary({ warehouseId } = {}) {
        warehouseFor(warehouseId);
        const s = buildSummary({
          warehouseId, items: db.getItems(), movements: db.getMovements(), records: db.getRecords(), workflows: db.getWorkflows(), at: nowISO(),
        });
        const types = typesOfWarehouse(warehouseId);
        return { ...s, items: withTypes(s.items, () => types), types, typesSet: Array.isArray(db.getAllWarehouses().find((w) => w.id === warehouseId)?.itemTypes) };
      },
      /**
       * 🗂️ 類型設定：一次存好這個倉庫的類型清單＋品項指定到哪一類
       * @param {{ warehouseId: string, types: { name: string, words: string[]|string, from?: string }[], items?: { id: string, category: string }[] }} input
       *   from：原本的名稱（改名時，指定到舊名稱的品項跟著換）；拿掉的類型 → 指定到那類的品項改回「依關鍵字」
       *   items.category：'' ＝依關鍵字自動
       */
      async saveTypes({ warehouseId, types = [], items = [] } = {}) {
        const { wh } = warehouseFor(warehouseId, { manage: true });
        if (!Array.isArray(types)) throw Errors.invalid('類型格式不對');
        if (types.length > TYPE_MAX) throw Errors.invalid(`類型最多 ${TYPE_MAX} 個`);
        const list = [];
        for (const t of types) {
          const name = String(t?.name ?? '').trim();
          if (!name) throw Errors.invalid('類型名稱不能空白');
          if (name.length > TYPE_NAME_MAX) throw Errors.invalid(`類型名稱最多 ${TYPE_NAME_MAX} 字：「${name}」`);
          if (name === OTHER_GROUP) throw Errors.invalid(`「${OTHER_GROUP}」是保留的（沒有類型的品項會放那裡），請換個名稱`);
          if (list.some((x) => x.name === name)) throw Errors.invalid(`類型「${name}」重複了`);
          list.push({ name, words: splitWords(Array.isArray(t.words) ? t.words.join(' ') : t.words), from: String(t?.from ?? '').trim() });
        }
        const names = new Set(list.map((t) => t.name));
        const renamed = new Map(list.filter((t) => t.from && t.from !== t.name).map((t) => [t.from, t.name]));
        const want = new Map((Array.isArray(items) ? items : []).map((x) => [String(x?.id ?? ''), String(x?.category ?? '').trim()]));
        let changed = 0;
        for (const item of db.getItems().filter((i) => warehouseIdOf(i) === warehouseId)) {
          let cat = String(item.category || '').trim();
          if (renamed.has(cat)) cat = renamed.get(cat);
          if (want.has(item.id)) cat = want.get(item.id);
          if (cat && cat !== OTHER_GROUP && !names.has(cat)) cat = ''; // 類型拿掉了 → 改回依關鍵字
          if (cat !== String(item.category || '').trim()) { db.saveItem({ ...item, category: cat }); changed += 1; }
        }
        const saved = db.saveWarehouse({ ...wh, itemTypes: list.map(({ name, words }) => ({ name, words })) });
        return { warehouse: saved, types: saved.itemTypes, changed };
      },
      async movements({ warehouseId, ...query } = {}) {
        warehouseFor(warehouseId);
        const ids = new Set(db.getAllItems().filter((i) => warehouseIdOf(i) === warehouseId).map((i) => i.id)); // 含已刪除品項以前的紀錄
        // 永久刪除的品項：它的紀錄上記了 warehouseId
        return searchMovements(db.getMovements().filter((m) => ids.has(m.itemId) || m.warehouseId === warehouseId), query);
      },
      /** 新增品項要帶 warehouseId；修改時品項留在原本的倉庫 */
      async saveItem(input = {}) {
        requireUser();
        const list = db.getItems();
        const existing = input.id ? list.find((i) => i.id === input.id) : null;
        if (input.id && !existing) throw Errors.notFound('找不到此品項');
        const whId = existing ? warehouseIdOf(existing) : String(input.warehouseId || '');
        if (!whId) throw Errors.invalid('請選擇倉庫');
        warehouseFor(whId, { manage: true });
        const others = list.filter((i) => i.id !== input.id && warehouseIdOf(i) === whId);
        const { ok, value, errors } = validateItem(input, { others, existing, terms: db.getTerms() });
        if (!ok) throw Errors.invalid(errors[0], { list: errors });
        return db.saveItem({ ...value, warehouseId: whId, id: existing?.id ?? `item_${uid().slice(0, 8)}`, stock: existing?.stock ?? 0 });
      },
      /**
       * 進貨單：多個品項一次入庫；新品項（最低庫存 0、無圖片）直接建立
       * 全部檢查通過才寫入（相當於後端同一個交易）
       */
      async receive(input = {}) {
        requireUser();
        // 沒帶 warehouseId（舊格式）時，依第一個現有品項判斷倉庫
        const ref = db.getItems().find((i) => i.id === (input.itemId ?? input.lines?.find((l) => l?.itemId)?.itemId));
        const whId = String(input.warehouseId || (ref ? warehouseIdOf(ref) : ''));
        if (!whId) throw Errors.invalid('請選擇要進貨到哪個倉庫');
        const { u: me } = warehouseFor(whId, { manage: true });
        const { ok, value, errors } = validateReceipt(input, { items: itemsOf(whId) });
        if (!ok) throw Errors.invalid(errors[0], { list: errors });
        const time = nowISO();
        const createdItems = value.newItems.map(({ name, unit }) => db.saveItem({
          id: `item_${uid().slice(0, 8)}`, warehouseId: whId, name, unit, stock: 0, safety_stock: 0, note: '', image: '', active: true,
        }));
        const items = db.getItems();
        // 新品項：找這張單剛建立的（別的倉庫可能有同名品項，不能用名稱在全部品項裡找）
        const idOf = (line) => line.itemId || createdItems.find((i) => i.name === line.name).id;
        const balance = {};
        const receiptNo = nextReceiptNo(db.getMovements(), ymd(time));
        const movements = db.addMovements(value.lines.map((line) => {
          const item = items.find((i) => i.id === idOf(line));
          balance[item.id] = (balance[item.id] ?? item.stock) + line.qty;
          return {
            itemId: item.id, itemName: item.name, type: 'IN', qty: line.qty, balanceAfter: balance[item.id],
            receiptNo, date: value.date || toDateInput(new Date()), supplier: value.supplier, note: value.note,
            actorId: me.id, actorName: displayName(me), time,
          };
        }));
        return { receiptNo, warehouseId: whId, date: movements[0].date, supplier: value.supplier, note: value.note, movements, createdItems };
      },
      /**
       * 倉庫之間移轉：需要兩邊倉庫的管理權限（系統管理員一律可以）
       * 最多只能移「剩餘可領」；目的倉庫有同名品項就加上去，沒有就新增（名稱、單位、圖片沿用，最低庫存 0）
       * 兩邊各留一筆紀錄（移轉出／移轉入），同一個移轉單號；移入的倉庫管理人員會收到通知
       * @param {{ fromWarehouseId, toWarehouseId, note?, lines: [{ itemId, qty }] }} input
       */
      async transfer(input = {}) {
        requireUser();
        const fromId = String(input.fromWarehouseId || '');
        const toId = String(input.toWarehouseId || '');
        if (!fromId || !toId) throw Errors.invalid('請選擇從哪個倉庫移到哪個倉庫');
        if (fromId === toId) throw Errors.invalid('移出和移入不能是同一個倉庫');
        const { u: me, wh: from } = warehouseFor(fromId, { manage: true });
        const to = db.getWarehouses().find((w) => w.id === toId);
        if (!to) throw Errors.notFound('找不到要移入的倉庫');
        if (!serverAccess().canManageWarehouse(me, to)) throw Errors.forbidden(`要移到「${to.name}」，也需要「${to.name}」的管理權限；可以請系統管理員協助`);
        if (!to.active) throw Errors.invalid(`「${to.name}」已停用，不能移入`);
        const reserved = reservedByItem(db.getRecords());
        const { ok, value, errors } = validateTransfer(input, { fromItems: itemsOf(fromId), toItems: itemsOf(toId), availableOf: (i) => i.stock - reservedOf(reserved, i) });
        if (!ok) throw Errors.invalid(errors[0], { list: errors });
        const time = nowISO();
        const createdItems = value.lines.filter((l) => l.isNew).map((l) => {
          const src = db.getItems().find((i) => i.id === l.itemId);
          return db.saveItem({ id: `item_${uid().slice(0, 8)}`, warehouseId: toId, name: src.name, unit: src.unit, stock: 0, safety_stock: 0, note: '', image: src.image || '', category: src.category || '', active: true });
        });
        const items = db.getItems();
        const transferNo = nextTransferNo(db.getMovements(), ymd(time));
        const base = { transferNo, note: value.note, actorId: me.id, actorName: displayName(me), time };
        const rows = value.lines.flatMap((l) => {
          const src = items.find((i) => i.id === l.itemId);
          const dst = items.find((i) => warehouseIdOf(i) === toId && i.name === l.name);
          return [
            { ...base, itemId: src.id, itemName: src.name, type: 'TRANSFER_OUT', qty: -l.qty, balanceAfter: src.stock - l.qty, counterpartId: toId, counterpartName: to.name },
            { ...base, itemId: dst.id, itemName: dst.name, type: 'TRANSFER_IN', qty: l.qty, balanceAfter: dst.stock + l.qty, counterpartId: fromId, counterpartName: from.name },
          ];
        });
        const movements = db.addMovements(rows);
        // 通知：移入倉庫的管理人員；移出後剩餘可領低於最低庫存 → 移出倉庫的管理人員
        const users = db.getUsers().map(sanitize).filter((u) => u.active);
        const org = orgNow();
        const managersOf = (wh) => resolveSlots(wh.managers, users, null, org).filter((u) => u.id !== me.id);
        const list = value.lines.map((l) => `${l.name} × ${l.qty} ${l.unit}`).join('、');
        const notes = managersOf(to).map((u) => ({ userId: u.id, recordId: '', link: { view: 'inventory', warehouseId: toId },
          text: `【${to.name}】${displayName(me)} 從「${from.name}」移入：${list}（${transferNo}）${value.note ? `：${value.note}` : ''}` }));
        const after = db.getItems();
        value.lines.forEach((l) => {
          const src = after.find((i) => i.id === l.itemId);
          const res = reservedOf(reserved, src);
          const before = src.stock + l.qty - res;
          const left = src.stock - res;
          if (crossesLow(before, left, src.safety_stock)) {
            managersOf(from).forEach((u) => notes.push({ userId: u.id, recordId: '', link: { view: 'inventory', warehouseId: fromId },
              text: `【${from.name}】${src.name} 移轉到「${to.name}」後，剩餘可領 ${left} ${src.unit}${src.safety_stock ? `，低於最低庫存 ${src.safety_stock}` : ''}，請安排進貨` }));
          }
        });
        if (notes.length) db.addNotifications(notes);
        return { transferNo, from: { id: from.id, name: from.name }, to: { id: to.id, name: to.name }, lines: value.lines, movements, createdItems };
      },
      /**
       * 刪除品項（可以恢復）：這個倉庫就沒有這個品項了（申請選項、庫存清單都不會出現）
       * 還有數量、或有人申請了還沒領 → 不能刪（先移轉、盤點成 0，或等單據處理完）；以前的進出紀錄都保留
       */
      async removeItem(id) {
        requireUser();
        const item = db.getItems().find((i) => i.id === id);
        if (!item) throw Errors.notFound('找不到此品項（可能已被刪除）');
        const { u: me } = warehouseFor(warehouseIdOf(item), { manage: true });
        const reserved = reservedOf(reservedByItem(db.getRecords()), item);
        if (reserved > 0) throw Errors.conflict(`「${item.name}」有 ${reserved} ${item.unit} 已經有人申請、還沒領，等這些單處理完再刪除`);
        if (item.stock > 0) throw Errors.conflict(`「${item.name}」還有 ${item.stock} ${item.unit}，請先移轉到其他倉庫或盤點調整成 0，再刪除`, { stock: item.stock });
        db.saveItem({ ...item, ...deletedStamp(me), activeBefore: item.active, active: false });
        return { id, name: item.name };
      },
      /** 這個倉庫已刪除的品項（需要管理權限） */
      async deletedItems({ warehouseId } = {}) {
        warehouseFor(warehouseId, { manage: true });
        return db.getAllItems().filter((i) => i.deleted && warehouseIdOf(i) === warehouseId).map((i) => deletedRow(i, { unit: i.unit }));
      },
      /** 恢復品項（原本啟用就啟用）；同一個倉庫之後又新增了同名的 → 不能同時存在 */
      async restoreItem(id) {
        requireUser();
        const item = db.getAllItems().find((i) => i.id === id && i.deleted);
        if (!item) throw Errors.notFound('找不到這個已刪除的品項');
        const whId = warehouseIdOf(item);
        const wh = db.getAllWarehouses().find((w) => w.id === whId);
        if (!wh || wh.deleted) throw Errors.conflict(`「${wh?.name || '這個倉庫'}」已經刪除，請先恢復倉庫`);
        warehouseFor(whId, { manage: true });
        if (itemsOf(whId).some((i) => i.name === item.name)) throw Errors.conflict(`「${wh.name}」之後又新增了一個「${item.name}」，兩個不能同時存在；要恢復這個，請先刪除那一個`);
        return db.saveItem({ ...unstamp(item), active: item.activeBefore !== false });
      },
      /** 永久刪除品項：以前的進出紀錄留在倉庫裡 */
      async purgeItem(id) {
        requireUser();
        const item = deletedOne('item', id);
        warehouseFor(warehouseIdOf(item), { manage: true });
        return purgeOne('item', item);
      },
      /**
       * 📋 盤存表：某個月的數字（能查看這個倉庫就可以）
       * 本月餘存 ＝ 本月盤存 ＋ 本月進庫 − 本月領用（見 core/stocktake.js）
       */
      async stocktake({ warehouseId, month } = {}) {
        const { wh } = warehouseFor(String(warehouseId || ''));
        const at = nowISO();
        const now = monthKey(at);
        const m = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || '')) ? month : now;
        if (m > now) throw Errors.invalid('還沒到這個月');
        const cfg = stocktakeCfg();
        const own = cfg.sheets[wh.id] || {};
        const sheet = stocktakeSheet({ items: db.getItems(), movements: db.getMovements(), warehouseId: wh.id, month: m, at, order: own.order || [] });
        // ✏️ 能不能直接改：只有本月，而且要能匯入盤存表（能管理這個倉庫）
        const canEdit = m === now && serverAccess().canManageWarehouse(requireUser(), wh);
        return { warehouseId: wh.id, warehouseName: wh.name, warehouseIcon: wh.icon || '📦', label: own.label || sheetLabel(wh.name), title: cfg.title || STOCKTAKE_DEFAULT_TITLE, canEdit, ...sheet };
      },
      /**
       * ✏️ 直接改盤存表（跟匯入盤存表同一個權限：能管理這個倉庫）：只能改本月
       * 本月餘存 → 跟系統不一樣的記成盤點調整（記下誰改的）；單位、備考 → 改品項
       * 不動表的順序、標題（那些跟著匯入的檔案）
       * @param {{ warehouseId, changes: {itemId, count?, was?, unit?, note?}[] }} input
       */
      async editStocktake({ warehouseId, changes } = {}) {
        const { u: me, wh } = warehouseFor(String(warehouseId || ''), { manage: true });
        const reserved = reservedByItem(db.getRecords());
        const { ok, errors, warnings, value } = planSheetEdit(itemsOf(wh.id), changes, { reservedOf: (i) => reservedOf(reserved, i) });
        if (!ok) throw Errors.invalid(errors[0], { list: errors });
        const at = nowISO();
        let updated = 0;
        value.forEach((c) => {
          if (c.unitFrom === undefined && c.noteFrom === undefined) return;
          const item = db.getItems().find((i) => i.id === c.itemId);
          db.saveItem({ ...item, ...(c.unitFrom !== undefined ? { unit: c.unit } : {}), ...(c.noteFrom !== undefined ? { note: c.note } : {}) });
          updated += 1;
        });
        const moves = value.filter((c) => c.diff).map((c) => ({
          itemId: c.itemId, itemName: c.name, type: 'ADJUST', qty: c.diff, balanceAfter: c.count,
          note: `盤存表直接修改：系統 ${c.stock} → ${c.count}`, actorId: me.id, actorName: displayName(me), time: at,
        }));
        db.addMovements(moves);
        return { warehouseId: wh.id, warehouseName: wh.name, changes: value, adjusted: moves.length, updated, warnings };
      },
      /**
       * 📥 匯入盤存表（能管理這個倉庫）：apply = false 只比對（預覽），true 才寫入
       * 本月餘存 → 跟系統不一樣的記成盤點調整；新品名 → 新增品項；單位、備考跟著表
       * 同時記下表的標題、類別名稱、品項順序，下次匯出跟原本的表一樣
       * @param {{ warehouseId, rows: {line, name, unit, count, note}[], fileName?, title?, label?, month?, apply? }} input
       */
      async importStocktake({ warehouseId, rows, fileName = '', title = '', label = '', month = '', apply = false, newWarehouse = null } = {}) {
        // 還沒有這個倉庫（剛架好的系統）：先比對（全部是新品項）；確定匯入時畫面先建倉庫，再用新的 warehouseId 送一次
        const newName = !warehouseId && newWarehouse ? String(newWarehouse.name ?? '').trim() : '';
        if (!warehouseId && newWarehouse) {
          requireAnyPermission('warehouse.manage');
          if (!newName) throw Errors.invalid('請輸入新倉庫的名稱');
          if (db.getWarehouses().some((w) => w.name === newName)) throw Errors.invalid(`已有名為「${newName}」的倉庫，請在「匯入到」選它`);
          if (apply) throw Errors.invalid('請先建立倉庫再匯入');
        }
        const { u: me, wh } = newName ? { u: requireUser(), wh: { id: '', name: newName } } : warehouseFor(String(warehouseId || ''), { manage: true });
        if (!Array.isArray(rows) || !rows.length) throw Errors.invalid('表上沒有品項');
        const reserved = reservedByItem(db.getRecords());
        const { order, ...plan } = planStocktake(newName ? [] : itemsOf(wh.id), rows, { reservedOf: (i) => reservedOf(reserved, i) });
        const at = nowISO();
        const fileMonth = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : '';
        const monthNotice = fileMonth && fileMonth !== monthKey(at)
          ? `表上寫的是 ${rocMonthShort(fileMonth)}，「本月餘存」會當成現在（${rocMonthShort(monthKey(at))}）的實際數量${fileMonth < monthKey(at) ? '；之後的進貨、領用如果不在表上，數字會不對' : ''}`
          : '';
        const result = { warehouseId: wh.id, warehouseName: wh.name, ...(newName ? { newWarehouse: true } : {}), ...plan, monthNotice, applied: null };
        if (!apply) return result;
        if (plan.errors.some((e) => !e.line)) throw Errors.invalid(plan.errors[0].message);
        const src = `匯入盤存表（${[String(fileName).slice(0, 40), cleanLabel(label) && `《${cleanLabel(label)}》`].filter(Boolean).join('')}）`;
        const actor = { actorId: me.id, actorName: displayName(me), time: at };
        const created = plan.create.map((c) => db.saveItem({
          id: `item_${uid().slice(0, 8)}`, warehouseId: wh.id, name: c.name, unit: c.unit, stock: 0, safety_stock: 0, note: c.note, image: '', active: true,
        }));
        let updated = 0;
        plan.change.forEach((c) => {
          if (c.unitFrom === undefined && c.note === undefined) return;
          const item = db.getItems().find((i) => i.id === c.itemId);
          db.saveItem({ ...item, unit: c.unit, ...(c.note !== undefined ? { note: c.note } : {}) });
          updated += 1;
        });
        const moves = [
          ...created.map((item, k) => ({ item, count: plan.create[k].count, note: `${src}：新品項，表上 ${plan.create[k].count}` })).filter((x) => x.count > 0)
            .map(({ item, count, note }) => ({ itemId: item.id, itemName: item.name, type: 'ADJUST', qty: count, balanceAfter: count, note, ...actor })),
          ...plan.change.filter((c) => c.diff)
            .map((c) => ({ itemId: c.itemId, itemName: c.name, type: 'ADJUST', qty: c.diff, balanceAfter: c.count, note: `${src}：系統 ${c.stock} → 表上 ${c.count}`, ...actor })),
        ];
        db.addMovements(moves);
        // 記下這張表的樣子：標題、類別、品項順序
        const byName = new Map(itemsOf(wh.id).map((i) => [nameKey(i.name), i.id]));
        const cfg = stocktakeCfg();
        const own = cfg.sheets[wh.id] || {};
        saveStocktakeCfg({
          title: cleanTitle(title).includes('盤存表') ? cleanTitle(title) : cfg.title,
          sheets: { ...cfg.sheets, [wh.id]: { label: cleanLabel(label) || own.label || '', order: order.map((n) => byName.get(nameKey(n))).filter(Boolean) } },
        });
        result.applied = { created: created.length, adjusted: plan.change.filter((c) => c.diff).length, updated, changed: planHasWork(plan) };
        return result;
      },
      /** 盤點調整：輸入實際數量，記錄差額 */
      async adjust(input = {}) {
        requireUser();
        const { ok, value, errors } = validateAdjustment(input);
        if (!ok) throw Errors.invalid(errors[0], { list: errors });
        const item = db.getItems().find((i) => i.id === value.itemId);
        if (!item) throw Errors.invalid('品項不存在');
        const { u: me } = warehouseFor(warehouseIdOf(item), { manage: true });
        const diff = value.counted - item.stock;
        if (diff === 0) throw Errors.invalid('實際數量和系統數量相同，不需要調整');
        const [row] = db.addMovements([{
          itemId: item.id, itemName: item.name, type: 'ADJUST', qty: diff, balanceAfter: value.counted,
          note: `盤點：系統 ${item.stock} → 實際 ${value.counted}｜原因：${value.reason}`,
          actorId: me.id, actorName: displayName(me), time: nowISO(),
        }]);
        return row;
      },
    },

    /* ---------- assets：🏷️ 財產保管（見 domain/assets.js） ---------- */
    assets: (() => {
      const access = () => serverAccess();
      const canAll = (u) => access().can(u, 'asset.view') || access().can(u, 'asset.manage');
      const canManage = (u) => access().can(u, 'asset.manage');
      /** 管理類別是獨立的權限（可以下放給別的層級，不用連「管理財產」一起給） */
      const canCategories = (u) => access().can(u, 'asset.category');
      const supervised = (u) => db.getUnits().filter((x) => !x.deleted && x.supervisors.includes(u.id)).map((x) => x.id);
      /** 看得到：全部權限，或自己保管的、等自己接收的、自己當主管的單位的 */
      const canSee = (u, a) => canAll(u) || a.custodianId === u.id || a.pending?.toUserId === u.id || supervised(u).includes(a.unitId);
      const openCheck = () => db.getAssetChecks().find((c) => c.status === 'open') || null;
      const managers = () => {
        const rp = db.getRankPermissions();
        const org = orgNow();
        return db.getUsers().map(sanitize).filter((u) => u.active && !u.deleted && permsOf(u, rp, org).includes('asset.manage'));
      };
      const userName = (id) => { const x = db.getUsers().find((y) => y.id === id); return x ? displayName(x) : ''; };
      const view = (a, u, withHistory = false) => {
        const chk = openCheck();
        const { history, ...rest } = a;
        const cat = assetCategory(a.category, db.getAllAssetCategories());
        return {
          ...rest,
          ...(withHistory ? { history: [...(history || [])].reverse() } : {}),
          categoryName: cat.name, categoryIcon: cat.icon,
          custodianName: userName(a.custodianId),
          unitName: db.getUnits().find((x) => x.id === a.unitId)?.name || '',
          pending: a.pending ? { ...a.pending, toName: userName(a.pending.toUserId) } : null,
          isMine: a.custodianId === u.id,
          forMe: a.pending?.toUserId === u.id,
          checkPending: !!chk && chk.assetIds.includes(a.id) && !chk.results[a.id],
          canManage: canManage(u),
          canReport: a.custodianId === u.id || supervised(u).includes(a.unitId),
        };
      };
      const find = (id) => {
        const a = db.getAssets().find((x) => x.id === id);
        if (!a) throw Errors.notFound('找不到此財產（可能已被刪除）');
        return a;
      };
      const log = (a, me, action, note = '', extra = {}) => {
        a.history = [...(a.history || []), { at: nowISO(), by: me.id, byName: displayName(me), action, note, ...extra }];
      };
      const notify = (ids, text) => {
        const list = [...new Set(ids.filter(Boolean))];
        if (list.length) db.addNotifications(list.map((userId) => ({ userId, recordId: '', text, link: { view: 'assets' } })));
      };
      const label = (a) => `「${a.name}」（${a.no}）`;
      const activeUser = (id) => db.getUsers().find((x) => x.id === id && x.active && !x.deleted);

      return {
        /** 選單、首頁用：我保管幾件、有幾件等我接收、盤點還有幾件沒確認 */
        async summary() {
          const u = requireUser();
          const all = db.getAssets();
          const chk = openCheck();
          const mine = all.filter((a) => a.custodianId === u.id && a.status !== 'SCRAPPED');
          return {
            canViewAll: canAll(u), canManage: canManage(u), canCategories: canCategories(u), supervisor: supervised(u).length > 0,
            mine: mine.length,
            receive: all.filter((a) => a.pending?.toUserId === u.id).length,
            check: chk ? mine.filter((a) => chk.assetIds.includes(a.id) && !chk.results[a.id]).length : 0,
            reports: canManage(u) ? all.filter((a) => a.openReport).length : 0,
          };
        },
        /** 財產清冊：{ scope: 'mine' } 只看自己保管的；其他篩選見 core/assets.js searchAssets */
        async list(query = {}) {
          const u = requireUser();
          const mineOnly = query.scope === 'mine';
          const rows = db.getAssets().filter((a) => (mineOnly ? a.custodianId === u.id || a.pending?.toUserId === u.id : canSee(u, a))).map((a) => view(a, u));
          return searchAssets(rows, query);
        },
        /** 一件財產（含異動紀錄） */
        async get(id) {
          const u = requireUser();
          const a = find(id);
          if (!canSee(u, a)) throw Errors.forbidden('您看不到這件財產');
          return view(a, u, true);
        },
        /** 新財產的建議編號 */
        async nextNo(category) {
          requireAnyPermission('asset.manage');
          return nextAssetNo(db.getAllAssets(), String(category || 'OTH'));
        },
        /** 登錄或修改（保管人要用「移交」改、狀態用 setStatus 改） */
        async save(input = {}) {
          const me = requireAnyPermission('asset.manage');
          const existing = input.id ? find(input.id) : null;
          const users = db.getUsers().filter((x) => x.active && !x.deleted);
          const { ok, value, errors } = validateAsset(input, { others: db.getAllAssets().filter((a) => a.id !== input.id), userIds: users.map((x) => x.id), existing, categories: db.getAssetCategories() });
          if (!ok) throw Errors.invalid(errors[0], { list: errors });
          if (existing) {
            const changed = ['name', 'category', 'no', 'spec', 'location', 'note', 'acquiredAt', 'cost', 'lifeYears'].filter((k) => String(existing[k] ?? '') !== String(value[k] ?? ''));
            if (!changed.length) return view(existing, me);
            const saved = { ...existing, ...value, custodianId: existing.custodianId };
            log(saved, me, 'edit', `修改：${changed.map((k) => ({ name: '名稱', category: '類別', no: '編號', spec: '規格', location: '存放地點', note: '備註', acquiredAt: '取得日期', cost: '金額', lifeYears: '使用年限' }[k])).join('、')}`);
            db.saveAsset(saved);
            return view(saved, me);
          }
          const custodian = users.find((x) => x.id === value.custodianId);
          const a = { ...value, id: `as_${uid().slice(0, 8)}`, unitId: custodian.unitId || '', status: 'IN_USE', pending: null, lastCheck: null, openReport: null, history: [] };
          log(a, me, 'create', `登錄財產，保管人：${displayName(custodian)}`);
          db.saveAsset(a);
          if (custodian.id !== me.id) notify([custodian.id], `【財產】您成為${label(a)}的保管人${a.location ? `（${a.location}）` : ''}`);
          return view(a, me);
        },
        /**
         * 移交：指定新的保管人（任何單位的任何人）→ 新保管人「確認接收」才算數
         * @param {{ toUserId: string, location?: string, note?: string }} input
         */
        async transfer(id, { toUserId, location = '', note = '' } = {}) {
          const me = requireAnyPermission('asset.manage');
          const a = find(id);
          if (a.status === 'SCRAPPED') throw Errors.conflict('已報廢的財產不能移交');
          const to = activeUser(String(toUserId || ''));
          if (!to) throw Errors.invalid('請選擇新的保管人');
          if (to.id === a.custodianId) throw Errors.invalid('新的保管人和現在的一樣');
          if (String(location).length > 30 || String(note).length > 200) throw Errors.invalid('存放地點最多 30 字、說明最多 200 字');
          a.pending = { type: 'transfer', toUserId: to.id, location: String(location).trim(), note: String(note).trim(), by: me.id, byName: displayName(me), at: nowISO() };
          log(a, me, 'transfer_start', `移交給 ${displayName(to)}，等對方確認接收${note ? `：${note}` : ''}`);
          db.saveAsset(a);
          notify([to.id], `【財產】${displayName(me)} 要把${label(a)}移交給您保管，請到「🏷️ 財產」確認接收`);
          return view(a, me);
        },
        /** 新保管人確認接收（accept）或不接收 */
        async respond(id, { accept = true, note = '' } = {}) {
          const u = requireUser();
          const a = find(id);
          if (!a.pending || a.pending.toUserId !== u.id) throw Errors.forbidden('這件財產沒有要移交給您');
          const p = a.pending;
          const fromId = a.custodianId;
          if (accept) {
            a.custodianId = u.id;
            a.unitId = u.unitId || '';
            if (p.location) a.location = p.location;
            if (a.openReport?.kind === 'transfer') a.openReport = null;
            log(a, u, 'transfer', `保管人：${userName(fromId)} → ${displayName(u)}${p.location ? `；地點：${p.location}` : ''}${note ? `；${note}` : ''}`, { from: fromId, to: u.id });
            notify([p.by, fromId].filter((x) => x !== u.id), `【財產】${displayName(u)} 已確認接收${label(a)}`);
          } else {
            log(a, u, 'transfer_declined', `${displayName(u)} 不接收${note ? `：${note}` : ''}`);
            notify([p.by], `【財產】${displayName(u)} 不接收${label(a)}${note ? `：${note}` : ''}`);
          }
          a.pending = null;
          db.saveAsset(a);
          return view(a, u);
        },
        /** 取消還沒確認的移交 */
        async cancelTransfer(id) {
          const me = requireAnyPermission('asset.manage');
          const a = find(id);
          if (!a.pending) throw Errors.conflict('這件財產沒有進行中的移交');
          notify([a.pending.toUserId], `【財產】${label(a)}的移交已取消，不用接收了`);
          log(a, me, 'transfer_cancel', '取消移交');
          a.pending = null;
          db.saveAsset(a);
          return view(a, me);
        },
        /** 狀態：使用中／送修中／閒置／已報廢（報廢要寫原因；已報廢可以撤銷改回其他狀態） */
        async setStatus(id, { status, note = '' } = {}) {
          const me = requireAnyPermission('asset.manage');
          const a = find(id);
          if (!ASSET_STATUS[status]) throw Errors.invalid('狀態不正確');
          if (status === a.status) throw Errors.invalid('狀態沒有改變');
          const text = String(note || '').trim();
          if ((status === 'SCRAPPED' || a.status === 'SCRAPPED') && !text) throw Errors.invalid(status === 'SCRAPPED' ? '報廢要寫原因' : '撤銷報廢要寫原因');
          const from = a.status;
          a.status = status;
          if (status === 'SCRAPPED') a.pending = null;
          if (a.openReport && ((status === 'REPAIR' && a.openReport.kind === 'repair') || (status === 'SCRAPPED' && a.openReport.kind === 'scrap'))) a.openReport = null;
          log(a, me, 'status', `${ASSET_STATUS[from].label} → ${ASSET_STATUS[status].label}${text ? `：${text}` : ''}`, { from, to: status });
          db.saveAsset(a);
          if (a.custodianId !== me.id) notify([a.custodianId], `【財產】${label(a)}改為「${ASSET_STATUS[status].label}」${text ? `：${text}` : ''}`);
          return view(a, me);
        },
        /** 保管人（或單位主管）回報：要送修、遺失、想移交、想報廢… → 通知財產管理人員 */
        async report(id, { kind, note = '' } = {}) {
          const u = requireUser();
          const a = find(id);
          if (!(a.custodianId === u.id || supervised(u).includes(a.unitId) || canManage(u))) throw Errors.forbidden('只有保管人或單位主管可以回報');
          if (!REPORT_KINDS[kind]) throw Errors.invalid('請選擇要回報什麼');
          const text = String(note || '').trim();
          if (text.length > 200) throw Errors.invalid('說明最多 200 字');
          if (['transfer', 'other'].includes(kind) && !text) throw Errors.invalid(kind === 'transfer' ? '請寫要移交給誰（例如：二堂的陳小姐）' : '請寫要回報的事情');
          a.openReport = { kind, note: text, by: u.id, byName: displayName(u), at: nowISO() };
          log(a, u, 'report', `回報：${REPORT_KINDS[kind]}${text ? `：${text}` : ''}`);
          db.saveAsset(a);
          notify(managers().map((m) => m.id).filter((x) => x !== u.id), `【財產】${displayName(u)} 回報${label(a)}：${REPORT_KINDS[kind]}${text ? `：${text}` : ''}`);
          return view(a, u);
        },
        /** 回報處理完了 */
        async resolveReport(id, { note = '' } = {}) {
          const me = requireAnyPermission('asset.manage');
          const a = find(id);
          if (!a.openReport) throw Errors.conflict('這件財產沒有待處理的回報');
          const r = a.openReport;
          a.openReport = null;
          log(a, me, 'report_done', `回報已處理（${REPORT_KINDS[r.kind]}）${note ? `：${note}` : ''}`);
          db.saveAsset(a);
          if (r.by !== me.id) notify([r.by], `【財產】您回報的${label(a)}已處理${note ? `：${note}` : ''}`);
          return view(a, me);
        },
        /** 異動紀錄（像庫存的進出紀錄）：看得到的財產的所有紀錄，新到舊 */
        async history(query = {}) {
          const u = requireUser();
          const k = String(query.keyword || '').trim().toLowerCase();
          const rows = db.getAllAssets().filter((a) => !a.deleted || canManage(u)).filter((a) => canSee(u, a))
            .flatMap((a) => (a.history || []).map((h) => ({ ...h, assetId: a.id, no: a.no, name: a.name, deleted: !!a.deleted })))
            .filter((h) => (!query.action || h.action === query.action) && (!k || [h.no, h.name, h.note, h.byName].join(' ').toLowerCase().includes(k)))
            .sort((x, y) => String(y.at).localeCompare(String(x.at)));
          return paginate(rows, query.page, query.pageSize || 30);
        },

        /* ----- 盤點 ----- */
        /** 目前的盤點（進度、異常）與以前的盤點；只有看得到全部的人拿得到全體進度 */
        async checks() {
          const u = requireUser();
          const list = db.getAssetChecks();
          const all = db.getAllAssets();
          const brief = (c) => {
            const done = Object.keys(c.results).length;
            const problems = Object.entries(c.results).filter(([, r]) => r.result !== 'ok')
              .map(([assetId, r]) => { const a = all.find((x) => x.id === assetId) || {}; return { assetId, no: a.no, name: a.name, custodianName: userName(a.custodianId), ...r }; });
            const waiting = {};
            c.assetIds.filter((id) => !c.results[id]).forEach((id) => {
              const a = all.find((x) => x.id === id);
              if (a) waiting[a.custodianId] = (waiting[a.custodianId] || 0) + 1;
            });
            return {
              id: c.id, title: c.title, status: c.status, startedAt: c.startedAt, closedAt: c.closedAt || '', byName: c.byName,
              total: c.assetIds.length, done, problems,
              waiting: Object.entries(waiting).map(([id, n]) => ({ name: userName(id), count: n })).sort((x, y) => y.count - x.count),
            };
          };
          if (!canAll(u)) {
            const c = list.find((x) => x.status === 'open');
            return { current: c ? { id: c.id, title: c.title, status: c.status, startedAt: c.startedAt } : null, past: [] };
          }
          const current = list.find((x) => x.status === 'open');
          return { current: current ? brief(current) : null, past: list.filter((x) => x.status !== 'open').map(brief).reverse().slice(0, 10) };
        },
        /**
         * 盤點明細：某次盤點（沒給 checkId＝進行中的那次）的每一件＋結果，可以篩選、分頁；pageSize 0＝全部（匯出 CSV）
         * 保管人、單位、地點是現在的資料；結果、說明、確認的人和時間是盤點當時的
         * 只有看得到全部財產的人可以看
         */
        async checkItems(query = {}) {
          const u = requireUser();
          if (!canAll(u)) throw Errors.forbidden('只有看得到全部財產的人可以看盤點明細');
          const list = db.getAssetChecks();
          const c = query.checkId ? list.find((x) => x.id === query.checkId) : list.find((x) => x.status === 'open');
          if (!c) throw Errors.notFound('找不到這次盤點');
          const all = db.getAllAssets();
          const cats = db.getAllAssetCategories();
          const units = db.getUnits();
          const rows = c.assetIds.map((id) => {
            const a = all.find((x) => x.id === id) || { id, no: '', name: '（找不到這件財產）' };
            const r = c.results[id] || null;
            const cat = assetCategory(a.category, cats);
            return {
              assetId: id, no: a.no || '', name: a.name || '', deleted: !!a.deleted,
              category: a.category || '', categoryName: cat.name, categoryIcon: cat.icon,
              unitId: a.unitId || '', unitName: units.find((x) => x.id === a.unitId)?.name || '',
              custodianId: a.custodianId || '', custodianName: userName(a.custodianId), location: a.location || '',
              result: r ? r.result : 'waiting', note: r?.note || '', at: r?.at || '', byName: r?.byName || '',
            };
          });
          return {
            check: { id: c.id, title: c.title, status: c.status, startedAt: c.startedAt, closedAt: c.closedAt || '' },
            ...searchCheckRows(rows, query),
          };
        },
        /** 開始盤點：所有沒報廢的財產，每位保管人收到通知 */
        async startCheck({ title = '' } = {}) {
          const me = requireAnyPermission('asset.manage');
          const list = db.getAssetChecks();
          if (list.some((c) => c.status === 'open')) throw Errors.conflict('已經有一次盤點還沒結束');
          const assets = db.getAssets().filter((a) => a.status !== 'SCRAPPED');
          if (!assets.length) throw Errors.invalid('沒有要盤點的財產');
          const t = String(title || '').trim() || `${new Date().getFullYear()} 年財產盤點`;
          if (t.length > 30) throw Errors.invalid('盤點名稱最多 30 字');
          const c = { id: `ck_${uid().slice(0, 8)}`, title: t, status: 'open', startedAt: nowISO(), by: me.id, byName: displayName(me), assetIds: assets.map((a) => a.id), results: {} };
          db.saveAssetChecks([...list, c]);
          const per = {};
          assets.forEach((a) => { per[a.custodianId] = (per[a.custodianId] || 0) + 1; });
          Object.entries(per).forEach(([userId, n]) => notify([userId], `【財產盤點】${t}：您保管的 ${n} 件財產請到「🏷️ 財產」逐一確認`));
          return { id: c.id, title: c.title, total: c.assetIds.length };
        },
        /** 確認一件（保管人，或財產管理人員代為確認）：還在／損壞／找不到；不是「還在」要寫說明，並通知財產管理人員 */
        async confirm(id, { result, note = '' } = {}) {
          const u = requireUser();
          const a = find(id);
          const list = db.getAssetChecks();
          const c = list.find((x) => x.status === 'open');
          if (!c || !c.assetIds.includes(a.id)) throw Errors.conflict('目前沒有要盤點這件財產');
          if (!(a.custodianId === u.id || canManage(u))) throw Errors.forbidden('只有保管人可以確認');
          if (!CHECK_RESULTS[result]) throw Errors.invalid('請選擇盤點結果');
          const text = String(note || '').trim();
          if (result !== 'ok' && !text) throw Errors.invalid('損壞或找不到，請寫一下狀況');
          if (text.length > 200) throw Errors.invalid('說明最多 200 字');
          const r = { result, note: text, at: nowISO(), by: u.id, byName: displayName(u) };
          c.results[a.id] = r;
          a.lastCheck = { ...r, checkId: c.id };
          log(a, u, 'check', `盤點（${c.title}）：${CHECK_RESULTS[result].label}${text ? `：${text}` : ''}`);
          db.saveAssetChecks(list);
          db.saveAsset(a);
          if (result !== 'ok') notify(managers().map((m) => m.id).filter((x) => x !== u.id), `【財產盤點】${displayName(u)}：${label(a)}${CHECK_RESULTS[result].label}${text ? `：${text}` : ''}`);
          return view(a, u);
        },
        /** 結束盤點（還沒確認的會列在結果裡） */
        async closeCheck(checkId) {
          requireAnyPermission('asset.manage');
          const list = db.getAssetChecks();
          const c = list.find((x) => x.id === checkId && x.status === 'open');
          if (!c) throw Errors.notFound('找不到進行中的盤點');
          c.status = 'closed';
          c.closedAt = nowISO();
          db.saveAssetChecks(list);
          return { id: c.id, total: c.assetIds.length, done: Object.keys(c.results).length };
        },

        /* ----- 類別（「管理財產類別」權限，可以下放） ----- */
        /** 類別清單（所有人：畫面顯示、篩選用）；count = 用到這個類別的財產數 */
        async categories() {
          const u = requireUser();
          const assets = db.getAssets();
          return db.getAssetCategories().filter((c) => c.active !== false || canCategories(u) || canManage(u))
            .map((c) => ({ ...c, count: assets.filter((a) => a.category === c.code).length }));
        },
        /** 新增或修改類別（代碼建立後不能改） */
        async saveCategory(input = {}) {
          const me = requireAnyPermission('asset.category');
          const all = db.getAllAssetCategories();
          const existing = input.existingCode ? db.getAssetCategories().find((c) => c.code === input.existingCode) : null;
          if (input.existingCode && !existing) throw Errors.notFound('找不到這個類別');
          const { ok, value, errors } = validateAssetCategory(input, { others: all.filter((c) => c.code !== existing?.code), existing });
          if (!ok) throw Errors.invalid(errors[0], { list: errors });
          const saved = db.saveAssetCategory({ ...(existing || {}), ...value, updatedBy: displayName(me), updatedAt: nowISO() });
          return { ...saved, count: db.getAssets().filter((a) => a.category === saved.code).length };
        },
        /** 刪除類別：還有財產用到（含已報廢）就不能刪 → 請改成停用 */
        async removeCategory(code) {
          const me = requireAnyPermission('asset.category');
          const c = db.getAssetCategories().find((x) => x.code === code);
          if (!c) throw Errors.notFound('找不到這個類別');
          const used = db.getAssets().filter((a) => a.category === code).length;
          if (used) throw Errors.conflict(`「${c.name}」還有 ${used} 件財產，不能刪除；不想再用的話請改成「停用」`);
          db.saveAssetCategory({ ...c, ...deletedStamp(me) });
          return { id: code, name: c.name };
        },
        async deletedCategories() {
          requireAnyPermission('asset.category');
          return db.getAllAssetCategories().filter((c) => c.deleted).map((c) => deletedRow({ ...c, id: c.code }, { code: c.code }));
        },
        async restoreCategory(code) {
          requireAnyPermission('asset.category');
          const c = db.getAllAssetCategories().find((x) => x.code === code && x.deleted);
          if (!c) throw Errors.notFound('找不到這個已刪除的類別');
          if (db.getAssetCategories().some((x) => x.name === c.name)) throw Errors.conflict(`已經有另一個叫「${c.name}」的類別，請先把那個改名`);
          return db.saveAssetCategory(unstamp(c));
        },
        async purgeCategory(code) {
          requireAnyPermission('asset.category');
          return purgeOne('assetCategory', deletedOne('assetCategory', code));
        },

        /* ----- 刪除與恢復（登錄錯誤時用；不再使用請用「報廢」） ----- */
        async remove(id) {
          const me = requireAnyPermission('asset.manage');
          const a = find(id);
          if (a.pending) throw Errors.conflict('這件財產正在移交中，請先取消移交');
          db.saveAsset({ ...a, ...deletedStamp(me) });
          return { id, name: `${a.no} ${a.name}` };
        },
        async deleted() {
          requireAnyPermission('asset.manage');
          return db.getAllAssets().filter((a) => a.deleted).map((a) => deletedRow(a, { name: `${a.no} ${a.name}`, custodianName: userName(a.custodianId) }));
        },
        async restore(id) {
          const me = requireAnyPermission('asset.manage');
          const a = db.getAllAssets().find((x) => x.id === id && x.deleted);
          if (!a) throw Errors.notFound('找不到這件已刪除的財產');
          const back = unstamp(a);
          log(back, me, 'restore', '恢復（原本被刪除）');
          db.saveAsset(back);
          return view(back, me);
        },
        async purge(id) {
          requireAnyPermission('asset.manage');
          return purgeOne('asset', deletedOne('asset', id));
        },
      };
    })(),

    /* ---------- units：單位與領用上限 ---------- */
    units: {
      /** 附上主管的顯示名稱（填單時顯示「由誰審核」用） */
      async list() {
        requireUser();
        const users = db.getUsers();
        return db.getUnits().filter((x) => !x.deleted).map((x) => ({
          ...x,
          supervisorPeople: Object.fromEntries(x.supervisors.map((id) => users.find((u) => u.id === id && u.active)).filter(Boolean).map((u) => [u.id, displayName(u)])),
        }));
      },
      async save(input = {}) {
        requireAnyPermission('unit.manage');
        const list = db.getUnits().filter((x) => !x.deleted); // 刪除的單位名稱可以再用
        const existing = input.id ? list.find((x) => x.id === input.id) : null;
        if (input.id && !existing) throw Errors.notFound('找不到此單位（可能已被刪除）');
        const { ok, value, errors } = validateUnit(input, {
          others: list.filter((x) => x.id !== input.id),
          userIds: db.getUsers().filter((x) => x.active).map((x) => x.id),
          workflows: workflowsNow(),
          existing,
          rankIds: db.getRanks().map((r) => r.id),
        });
        if (!ok) throw Errors.invalid(errors[0], { list: errors });
        if (existing?.active && value.active === false && db.getUsers().some((x) => x.unitId === existing.id && x.active)) {
          throw Errors.conflict('此單位還有人員，請先把人員移到其他單位');
        }
        const saved = db.saveUnit({ ...value, id: existing?.id ?? `unit_${uid().slice(0, 8)}` });
        // 主管異動：此單位進行中的單據改由新主管審核（「申請人的單位主管」關卡、超量審核）
        if (existing && (JSON.stringify(existing.supervisors) !== JSON.stringify(saved.supervisors) || (existing.parent_id || '') !== (saved.parent_id || ''))) syncUnitSupervisors(saved);
        return saved;
      },
      /**
       * 刪除單位：單位裡還有人、或流程／倉庫設定還用到這個單位時不能刪（訊息會列出是誰、哪裡）。
       * 刪除後從清單、組織圖消失；以前的單據上仍保留當時的單位名稱。
       */
      async remove(id) {
        requireAnyPermission('unit.manage');
        const list = db.getUnits();
        const unit = list.find((x) => x.id === id && !x.deleted);
        if (!unit) throw Errors.notFound('找不到此單位');
        const members = db.getUsers().filter((u) => !u.deleted && u.active && u.unitId === id);
        if (members.length) {
          throw Errors.conflict(`「${unit.name}」還有 ${members.length} 位人員（${members.map(displayName).join('、')}），請先把他們移到其他單位（可以在組織圖拖曳），或刪除這些人員`);
        }
        const uses = (slot) => { const p = parseSlot(slot); return (p.kind === 'unit' || p.kind === 'pos') && p.unitId === id; };
        const slotsOf = (wf) => [...(wf.start_by || []), ...(wf.viewers || []), ...(wf.archive?.notify || []),
          ...(wf.stages || []).flatMap((st) => st.tasks.flatMap((t) => [...(t.assignees || []), ...(t.targets || [])]))];
        const where = [
          ...db.getWorkflows().filter((w) => slotsOf(w).some(uses)).map((w) => `流程「${w.name}」`),
          ...db.getWarehouses().filter((w) => [...w.managers, ...w.viewers].some(uses)).map((w) => `倉庫「${w.name}」`),
        ];
        if (where.length) throw Errors.conflict(`還有設定用到「${unit.name}」：${where.join('、')}，請先改掉再刪除`);
        const children = list.filter((x) => !x.deleted && x.parent_id === id);
        if (children.length) throw Errors.conflict(`「${unit.name}」是 ${children.map((x) => `「${x.name}」`).join('、')}的上級單位，請先改掉它們的上級單位再刪除`);
        const assetsHere = db.getAssets().filter((a) => a.unitId === id && a.status !== 'SCRAPPED').length;
        if (assetsHere) throw Errors.conflict(`「${unit.name}」還有 ${assetsHere} 件財產，請先移交給其他單位的人`);
        db.saveUnit({ ...unit, ...deletedStamp(requireUser()), active: false });
        return { ok: true, id, name: unit.name };
      },
      async deleted() {
        requireAnyPermission('unit.manage');
        return db.getUnits().filter((x) => x.deleted).map((x) => deletedRow(x));
      },
      /** 恢復單位（職稱、主管、領用上限都照原本的） */
      async restore(id) {
        requireAnyPermission('unit.manage');
        const unit = db.getUnits().find((x) => x.id === id && x.deleted);
        if (!unit) throw Errors.notFound('找不到這個已刪除的單位');
        if (db.getUnits().some((x) => !x.deleted && x.name === unit.name)) throw Errors.conflict(`已經有另一個叫「${unit.name}」的單位，請先把那個改名`);
        const users = db.getUsers();
        const saved = db.saveUnit({ ...unstamp(unit), active: true, supervisors: unit.supervisors.filter((s) => users.some((u) => u.id === s && !u.deleted)) });
        return saved;
      },
      async purge(id) {
        requireAnyPermission('unit.manage');
        return purgeOne('unit', deletedOne('unit', id));
      },

      /** 各單位本月（或指定月份）各品項已領數量與上限 */
      /**
       * 單位上限可以設的品項：每個有數量管控的業務 → 依倉庫分組（照業務勾的倉庫順序），
       * 附現在剩多少（剩餘可領、倉庫實際數量）；數字只給看得到那個倉庫的人
       */
      async quotaItems() {
        const me = requireAnyPermission('unit.manage');
        const access = serverAccess();
        const items = typed(db.getItems());
        const warehouses = db.getWarehouses();
        const reserved = reservedByItem(db.getRecords());
        return workflowsNow().filter((wf) => wf.quota?.enabled).map((wf) => {
          const seen = new Set();
          const groups = [];
          if (wf.inventory?.enabled && wf.inventory.item_field === wf.quota.item_field) {
            for (const id of warehouseIdsOf(wf.inventory)) {
              const wh = warehouses.find((w) => w.id === id);
              if (!wh) continue;
              const canView = access.canViewWarehouse(me, wh);
              const rows = items.filter((i) => i.active && warehouseIdOf(i) === id && !seen.has(i.name)).map((i) => {
                seen.add(i.name);
                const row = { name: i.name, unit: i.unit || '', type: i.type, typeAt: i.typeAt };
                return canView ? { ...row, available: i.stock - reservedOf(reserved, i), onHand: i.stock, safety_stock: i.safety_stock || 0 } : row;
              });
              if (rows.length) groups.push({ warehouseId: id, name: wh.name, icon: wh.icon || '📦', canView, items: rows });
            }
          }
          // 品項欄位自己的選項（沒有連庫存的業務）
          const field = wf.fields.find((f) => f.key === wf.quota.item_field);
          const rest = (field?.options || []).filter((n) => !seen.has(n));
          if (rest.length) groups.push({ warehouseId: '', name: groups.length ? '其他品項' : '品項', icon: '📋', canView: false, items: rest.map((name) => ({ name })) });
          return { id: wf.id, name: wf.name, icon: wf.icon, groups };
        });
      },
      async usage({ month = monthKey(nowISO()) } = {}) {
        requireAnyPermission('unit.manage');
        const records = db.getRecords();
        const workflows = db.getWorkflows();
        const at = new Date(`${month}-15T12:00:00`).toISOString();
        const rows = [];
        db.getUnits().forEach((unit) => unit.quotas.forEach((rule) => {
          const wf = workflows.find((w) => w.id === rule.workflow_id);
          if (!wf?.quota?.enabled) return;
          const used = usedThisMonth(records, {
            unitId: unit.id, workflowId: wf.id, itemField: wf.quota.item_field, qtyField: wf.quota.qty_field, item: rule.item, at,
          });
          rows.push({ unitId: unit.id, workflowId: wf.id, item: rule.item, used, perRequest: rule.per_request, monthly: rule.monthly });
        }));
        return { month, rows };
      },
    },

    /* ---------- notifications ---------- */
    notifications: {
      async list() { return db.getNotifications(requireUser().id); },
      async markRead(ids = null) { db.markNotificationsRead(requireUser().id, ids); },
      /**
       * 📣 快速通知（需 notify.quick）：直接發通知給選的對象（人、整個單位、單位的職稱、所有人…）
       * @param {{ targets: string[], message: string, important?: boolean }} input
       * @returns {Promise<{ count: number, names: string[] }>} names：前 30 位
       */
      async quick(input = {}) {
        const me = requireAnyPermission('notify.quick');
        const message = String(input.message ?? '').trim();
        if (!message) throw Errors.invalid('請輸入要通知的內容', { message: '請輸入要通知的內容' });
        if (message.length > 300) throw Errors.invalid('內容最多 300 字', { message: '內容最多 300 字' });
        const users = db.getUsers().filter((u) => u.active && !u.deleted).map(sanitize);
        const org = orgNow();
        const slots = cleanSlots(Array.isArray(input.targets) ? input.targets : [], {
          userIds: users.map((u) => u.id), unitIds: db.getUnits().filter((x) => !x.deleted).map((x) => x.id), rankIds: db.getRanks().map((r) => r.id), allowEveryone: true,
        });
        if (!slots.length) throw Errors.invalid('請選擇要通知誰', { targets: '請選擇要通知誰' });
        const to = users.filter((u) => u.id !== me.id && slots.some((s) => slotMatches(s, u, null, org)));
        if (!to.length) throw Errors.invalid('選的對象裡沒有其他人可以通知', { targets: '選的對象裡沒有其他人可以通知' });
        const text = `📣 ${input.important ? '【重要】' : ''}${displayName(me)}：${message}`;
        db.addNotifications(to.map((u) => ({ userId: u.id, recordId: '', text, quick: true, fromId: me.id })));
        return { count: to.length, names: to.slice(0, 30).map(displayName) };
      },
    },

    /* ---------- realtime：其他分頁 / 其他人改了資料時通知 UI ---------- */
    realtime: {
      subscribe(onChange) { return db.onExternalChange(onChange); },
    },

    /* ---------- users ---------- */
    users: {
      async list() {
        // 設定流程時要挑選「通知人」，所以 workflow.manage 也可讀取
        requireAnyPermission('user.manage', 'workflow.manage', 'unit.manage', 'access.manage', 'warehouse.manage', 'asset.manage', 'permission.grant', 'delegation.manage', 'register.manage', 'notify.quick');
        return db.getUsers().filter((u) => !u.deleted).map(sanitize);
      },
      /**
       * 🧾 這個人能做什麼（人員視窗用；跟「🎖️ 我的職權」同一份內容）
       *   看得到成員名單、管人員或權限的人才能看（管理人員帳號、單位、資料權限、臨時開權限、職務代理）
       */
      async access(userId) {
        requireAnyPermission('user.manage', 'unit.manage', 'access.manage', 'permission.grant', 'delegation.manage');
        const u = db.getUsers().find((x) => x.id === userId && !x.deleted);
        if (!u) throw Errors.notFound('找不到這個人（可能已被刪除）');
        return accessSummary(sanitize(u), { forManager: true });
      },
      /**
       * 改人員的顯示順序（組織圖上拖曳；同一個職稱方塊裡由上到下＝這個順序，人員清單也照這個順序）
       * @param {string[]} ids 人員 id 照新順序；沒列到的照原本順序排在後面
       */
      async reorder(ids) {
        requireAnyPermission('user.manage');
        if (!Array.isArray(ids)) throw Errors.invalid('人員順序格式不對');
        const list = db.getUsers();
        const order = [...new Set(ids.map(String))];
        if (order.some((id) => !list.some((u) => u.id === id && !u.deleted))) throw Errors.notFound('找不到人員（可能剛被刪除），請重新整理');
        db.reorderUsers(order);
        return { count: order.length };
      },
      /**
       * 刪除人員：不能刪自己、要留至少一位系統管理員。
       * 刪除後從所有清單消失、不能登入；以前的單據上仍保留他當時的姓名。
       * 會一併從各單位的主管、進行中單據的主管／倉庫管理人員中移除；帳號名稱釋出可以重新使用。
       * @returns {Promise<{ pending: number }>} 他原本輪到要處理的進行中單據數（之後由系統管理員代理或重新指派）
       */
      async remove(id) {
        const me = requireAnyPermission('user.manage');
        const list = db.getUsers();
        const u = list.find((x) => x.id === id && !x.deleted);
        if (!u) throw Errors.notFound('找不到此帳號');
        if (u.id === me.id) throw Errors.forbidden('不能刪除自己');
        const held = db.getAssets().filter((a) => a.status !== 'SCRAPPED' && (a.custodianId === id || a.pending?.toUserId === id));
        if (held.length) throw Errors.conflict(`${displayName(u)} 還保管 ${held.length} 件財產（${held.slice(0, 3).map((a) => a.name).join('、')}${held.length > 3 ? '…' : ''}），請先到「🏷️ 財產」移交給別人`);
        if (u.role === 'admin' && !list.some((x) => x.id !== id && x.role === 'admin' && x.active && !x.deleted)) {
          throw Errors.conflict('至少要保留一位系統管理員');
        }
        const access = serverAccess();
        const target = sanitize(u);
        const open = db.getRecords().filter((r) => ['PENDING', 'IN_PROGRESS'].includes(r.status));
        const pending = open.filter((r) => activeTasks(r).some(({ def }) => access.isAssignee(target, r, def.id))).length;
        const supervisorOf = db.getUnits().filter((x) => !x.deleted && x.supervisors.includes(id)).map((x) => x.id);
        Object.assign(u, {
          ...deletedStamp(me), active: false,
          restoreInfo: { account: u.account, supervisorOf }, // 恢復時用：原本的帳號、原本當哪些單位的主管
          account: `${u.account}#deleted-${Date.now().toString(36)}`,
        });
        db.saveUsers(list);
        db.getUnits().forEach((x) => { if (x.supervisors.includes(id)) db.saveUnit({ ...x, supervisors: x.supervisors.filter((s) => s !== id) }); });
        open.forEach((r) => {
          const sup = (r.unitSupervisors || []).filter((s) => s !== id);
          const wm = (r.warehouseManagers || []).filter((s) => s !== id);
          if (sup.length !== (r.unitSupervisors || []).length || wm.length !== (r.warehouseManagers || []).length) {
            db.saveRecord({ ...r, unitSupervisors: sup, warehouseManagers: wm });
          }
        });
        return { pending };
      },
      /** 已刪除的人員（需 user.manage）：originalAccount = 原本的帳號 */
      async deleted() {
        requireAnyPermission('user.manage');
        return db.getUsers().filter((u) => u.deleted)
          .map((u) => deletedRow(u, { name: displayName(u), originalAccount: u.restoreInfo?.account || u.account.replace(/#deleted-.*$/, '') }));
      },
      /**
       * 恢復人員：帳號、單位主管都回到原本的樣子
       * 原本的帳號已經被別人用了 → 409 details.code = 'ACCOUNT_TAKEN'，帶 { account } 換一個再恢復
       * @param {{ account?: string }} [opts]
       */
      async restore(id, { account } = {}) {
        requireAnyPermission('user.manage');
        const list = db.getUsers();
        const u = list.find((x) => x.id === id && x.deleted);
        if (!u) throw Errors.notFound('找不到這個已刪除的人員');
        const want = String(account ?? u.restoreInfo?.account ?? u.account.replace(/#deleted-.*$/, '')).trim();
        const msg = validateAccount(want);
        if (msg) throw Errors.invalid(msg, { account: msg });
        if (list.some((x) => x.id !== id && x.account.toLowerCase() === want.toLowerCase())) {
          throw Errors.conflict(`帳號「${want}」已經有人用了，請換一個帳號再恢復`, { code: 'ACCOUNT_TAKEN', account: want });
        }
        const units = db.getUnits();
        const back = (u.restoreInfo?.supervisorOf || []).filter((uid2) => units.some((x) => x.id === uid2 && !x.deleted));
        const { restoreInfo, ...rest } = unstamp(u);
        Object.assign(u, { ...rest, account: want, active: true });
        ['deleted', 'deletedAt', 'deletedBy', 'deletedByName', 'restoreInfo'].forEach((k) => delete u[k]);
        if (u.unitId && !units.some((x) => x.id === u.unitId && !x.deleted)) u.unitId = ''; // 單位已經刪了
        db.saveUsers(list);
        back.forEach((unitId) => {
          const unit = db.getUnits().find((x) => x.id === unitId);
          if (!unit.supervisors.includes(id)) {
            const saved = db.saveUnit({ ...unit, supervisors: [...unit.supervisors, id] });
            syncUnitSupervisors(saved);
          }
        });
        return sanitize(u);
      },
      /** 永久刪除：帳號、密碼都拿掉，連同他的通知、職務代理、臨時權限；單據上的名字照樣顯示 */
      async purge(id) {
        requireAnyPermission('user.manage');
        return purgeOne('user', deletedOne('user', id));
      },
      async create(input) {
        requireAnyPermission('user.manage');
        const { ok, data, errors } = validateNewUser(input);
        if (!ok) throw Errors.invalid(Object.values(errors)[0], errors);
        const list = db.getUsers();
        if (list.some((x) => x.account.toLowerCase() === data.account.toLowerCase())) throw Errors.conflict('此帳號已被使用');
        const u = { id: `u${Date.now().toString(36)}`, ...data, password: passwords.hash(data.password), unitId: validUnitId(data.unitId), avatar: data.name.slice(0, 1), active: true };
        // temporary：管理員給的是暫時密碼，本人第一次登入要改成自己的（幾天內沒改就失效）
        if (input.temporary) Object.assign(u, { mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() + tempDaysOf(input.tempDays) * 86400000).toISOString() });
        list.push(u);
        db.saveUsers(list);
        return sanitize(u);
      },
      /**
       * 📥 從 Excel 匯入人員：一列一個人
       * @param {{ rows: { name, account?, unit?, title?, rank?, admin? }[], dryRun?: boolean, tempDays?: number }} input
       *   account 空的＝自動編（u001、u002…，本人第一次登入改密碼時可以順便改帳號）
       *   unit：單位名稱；沒有這個單位就新增（要有「設定單位」）。title：職稱；這個單位沒有就加上（層級：rank 欄 → 別的單位同名職稱 → 最低層）
       *   admin：是／Y／V／1 ＝系統管理員
       * dryRun：只檢查、不建立（👀 預覽用）；否則建立沒問題的列，每個人一組暫時密碼（只在這次回應出現）
       *   每列 status：new 會新增／skip 已經有了（同帳號同姓名）／error 有問題（error 寫原因）
       *   畫面一次送幾列（每個密碼要雜湊，太多會超過時間）；單位、職稱每次都照現在的資料判斷，分批送也不會重複建立
       */
      async importMany(input = {}) {
        const me = requireAnyPermission('user.manage');
        const canUnits = serverAccess().can(me, 'unit.manage');
        const rows = (Array.isArray(input.rows) ? input.rows : []).slice(0, 2000);
        const users = db.getUsers();
        const units = db.getUnits().filter((x) => !x.deleted);
        const ranks = db.getRanks();
        const s = (v) => String(v ?? '').trim();
        // 新職稱先跟別的單位同名的職稱同一層，都沒有就最低層（層級由管理員之後在 🗺️ 組織圖設定）
        const rankOf = (title) => {
          const same = units.flatMap((u) => u.titles || []).find((t) => t.title === title);
          return ranks.find((x) => x.id === same?.rankId) || ranks[0] || null;
        };
        const taken = new Set(users.map((u) => u.account.toLowerCase()));
        const seenAcc = new Set();
        const seenPeople = new Map(); // '姓名|單位' → 列
        const newUnits = new Map(); // 名稱 → { titles }
        const newTitles = new Map(); // 'unitName|title' → rank
        let seq = Math.max(0, ...users.map((u) => Number(/^u(\d{3,})$/i.exec(u.account)?.[1] || 0)));
        const nextAccount = () => { let a; do { seq += 1; a = `u${String(seq).padStart(3, '0')}`; } while (taken.has(a) || seenAcc.has(a)); return a; };
        const out = rows.map((r, i) => {
          // 只讀姓名、單位、職稱：帳號一律系統給（暫時的），層級、系統管理員由管理員之後設定
          const row = { line: Number(r.line) || i + 2, name: s(r.name), account: '', unitName: s(r.unit), title: s(r.title), ext: s(r.ext), status: 'new', error: '' };
          const fail = (msg) => Object.assign(row, { status: 'error', error: msg });
          if (!row.name) return fail('沒有姓名');
          if (row.name.length > 20) return fail('姓名最多 20 字');
          const titleErr = validateTitle(row.title);
          if (titleErr) return fail(titleErr);
          const extErr = validateExt(row.ext);
          if (extErr) return fail(extErr);
          { // 同單位同姓名＝同一個人
            const unitId = units.find((u) => u.name === row.unitName)?.id || '';
            const old = users.find((u) => !u.deleted && u.name === row.name && (u.unitId || '') === unitId);
            // 已經有了：檔案有填分機、和現在的不一樣 → 只更新分機（之前匯入時還沒有分機欄）
            if (old && row.ext && row.ext !== (old.ext || '')) return Object.assign(row, { status: 'ext', account: old.account, userId: old.id, error: `已經有這個人了，分機${old.ext ? ` ${old.ext} →` : '填上'} ${row.ext}` });
            if (old) return Object.assign(row, { status: 'skip', account: old.account, error: `已經有這個人了（帳號 ${old.account}），略過` });
            const key = `${row.name}|${row.unitName}`;
            const dup = seenPeople.get(key);
            if (dup) return fail(`和第 ${dup} 列同單位、同姓名；真的是兩個人，請在姓名加註分開（例如 王小明2）`);
            seenPeople.set(key, row.line);
          }
          if (row.unitName) {
            const unit = units.find((u) => u.name === row.unitName);
            if (!unit) {
              if (!canUnits) return fail(`沒有「${row.unitName}」這個單位（新增單位要有「設定單位」權限）`);
              if (row.unitName.length > 20) return fail('單位名稱最多 20 字');
              row.unitNew = true;
              if (!newUnits.has(row.unitName)) newUnits.set(row.unitName, new Map());
            }
            if (row.title && !(unit?.titles || []).some((t) => t.title === row.title)) {
              if (!canUnits) return fail(`「${row.unitName}」沒有「${row.title}」這個職稱（新增職稱要有「設定單位」權限）`);
              const key = `${row.unitName}|${row.title}`;
              if (!newTitles.has(key)) newTitles.set(key, rankOf(row.title));
              row.titleNew = true;
            }
          }
          row.account = nextAccount();
          seenAcc.add(row.account);
          return row;
        });
        const counts = { new: out.filter((x) => x.status === 'new').length, ext: out.filter((x) => x.status === 'ext').length, skip: out.filter((x) => x.status === 'skip').length, error: out.filter((x) => x.status === 'error').length };
        const summary = { rows: out, counts, newUnits: [...newUnits.keys()], newTitles: [...newTitles.keys()].map((k) => { const [unit, title] = k.split('|'); return { unit, title }; }) };
        if (input.dryRun) return summary;

        // 建立：單位、職稱 → 人員（每人一組暫時密碼，第一次登入要改；幾天內沒登入就失效）
        const unitByName = new Map(units.map((u) => [u.name, u]));
        for (const [name] of newUnits) {
          unitByName.set(name, db.saveUnit({ id: `unit_${uid().slice(0, 8)}`, name, phone: '', location: '', supervisors: [], active: true, note: '', titles: [], quotas: [] }));
        }
        const touched = new Set();
        for (const [key, rk] of newTitles) {
          const [name, title] = key.split('|');
          const unit = unitByName.get(name);
          if (!unit || !rk || (unit.titles || []).some((t) => t.title === title)) continue;
          unit.titles = [...(unit.titles || []), { title, rankId: rk.id }];
          touched.add(unit);
        }
        touched.forEach((u) => db.saveUnit(u));
        const expiresAt = new Date(Date.now() + tempDaysOf(input.tempDays) * 86400000).toISOString();
        const list = db.getUsers();
        const created = [];
        out.filter((x) => x.status === 'new').forEach((row, k) => {
          const tempPassword = makeTempPassword(random);
          const u = {
            id: `u${Date.now().toString(36)}${k.toString(36)}${uid().slice(0, 3)}`, account: row.account, name: row.name, title: row.title, ext: row.ext,
            unitId: row.unitName ? unitByName.get(row.unitName)?.id || '' : '', role: 'staff', avatar: row.name.slice(0, 1), active: true,
            password: passwords.hash(tempPassword), mustChangePassword: true, mustChangeAccount: true, tempPasswordExpiresAt: expiresAt, // 帳號、密碼都是暫時的：第一次登入兩個都要換
          };
          list.push(u);
          Object.assign(row, { status: 'created', tempPassword, userId: u.id });
          created.push(u);
        });
        let updated = 0;
        out.filter((x) => x.status === 'ext').forEach((row) => {
          const u = list.find((x) => x.id === row.userId && !x.deleted);
          if (!u) return;
          u.ext = row.ext;
          row.status = 'updated';
          updated += 1;
        });
        db.saveUsers(list);
        return { ...summary, expiresAt, counts: { ...counts, created: created.length, updated } };
      },
      /**
       * 🔑 匯出暫時帳密：還沒登入設定的人（mustChangePassword）重新產生一組暫時密碼
       *   密碼只存雜湊、讀不回原本那組，所以一定是新的一組：之前發的紙條（同一個人）就不能用了
       *   暫時帳號照舊（還沒換成自己的就是 u001 那種）；一次最多 20 人（每個密碼要雜湊）
       * @param {{ ids: string[], tempDays?: number }} input
       * @returns {Promise<{ expiresAt: string, rows: object[], skipped: { id, name, reason }[] }>}
       */
      async reissueTemp(input = {}) {
        requireAnyPermission('user.manage');
        const ids = [...new Set((Array.isArray(input.ids) ? input.ids : []).map(String))];
        if (!ids.length) throw Errors.invalid('請選要匯出的人');
        if (ids.length > 20) throw Errors.invalid('一次最多 20 人，請分批');
        const list = db.getUsers();
        const units = db.getUnits();
        const expiresAt = new Date(Date.now() + tempDaysOf(input.tempDays) * 86400000).toISOString();
        const rows = [];
        const skipped = [];
        ids.forEach((id) => {
          const u = list.find((x) => x.id === id && !x.deleted);
          if (!u) return skipped.push({ id, name: '', reason: '找不到（可能剛被刪除）' });
          if (!u.active) return skipped.push({ id, name: u.name, reason: '已停用' });
          if (!u.mustChangePassword) return skipped.push({ id, name: u.name, reason: '已經登入設定好自己的密碼了' });
          const tempPassword = makeTempPassword(random);
          Object.assign(u, { password: passwords.hash(tempPassword), tempPasswordExpiresAt: expiresAt });
          rows.push({
            id: u.id, name: u.name, account: u.account, unitName: units.find((x) => x.id === u.unitId)?.name || '', title: u.title || '', ext: u.ext || '',
            mustChangeAccount: !!u.mustChangeAccount, tempPassword,
          });
        });
        db.saveUsers(list);
        return { expiresAt, rows, skipped };
      },
      async update(id, patch = {}) {
        const me = requireAnyPermission('user.manage');
        const list = db.getUsers();
        const u = list.find((x) => x.id === id && !x.deleted);
        if (!u) throw Errors.notFound('找不到此帳號（可能已被刪除）');

        if ('role' in patch && !ASSIGNABLE_ROLES.includes(patch.role)) throw Errors.invalid('角色無效');
        if ('password' in patch) { const msg = validatePassword(patch.password); if (msg) throw Errors.invalid(msg); }
        if ('name' in patch) {
          const name = String(patch.name ?? '').trim();
          if (!name || name.length > 20) throw Errors.invalid('姓名需為 1–20 字');
        }
        if ('title' in patch) { const msg = validateTitle(patch.title); if (msg) throw Errors.invalid(msg); }
        if ('ext' in patch) { const msg = validateExt(patch.ext); if (msg) throw Errors.invalid(msg); }

        const changesRole = 'role' in patch && patch.role !== u.role;
        const disables = patch.active === false && u.active;
        if (id === me.id && (changesRole || disables)) throw Errors.forbidden('不能變更自己的角色或停用自己');
        const losesAdmin = u.role === 'admin' && u.active && ((changesRole && patch.role !== 'admin') || disables);
        if (losesAdmin && !list.some((x) => x.role === 'admin' && x.active && x.id !== id)) {
          throw Errors.conflict('至少需保留一位啟用中的系統管理員');
        }

        if ('name' in patch) { u.name = String(patch.name).trim(); u.avatar = u.name.slice(0, 1); }
        if ('title' in patch) u.title = String(patch.title ?? '').trim();
        if ('ext' in patch) u.ext = String(patch.ext ?? '').trim();
        if ('unitId' in patch) u.unitId = validUnitId(String(patch.unitId ?? '').trim());
        if ('role' in patch) u.role = patch.role;
        if ('active' in patch) u.active = !!patch.active;
        if ('password' in patch) {
          u.password = passwords.hash(String(patch.password));
          if (patch.temporary) {
            // 暫時密碼：本人登入後要先改成自己的（幾天內沒改就失效）
            Object.assign(u, { mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() + tempDaysOf(patch.tempDays) * 86400000).toISOString() });
          } else {
            delete u.mustChangePassword; // 直接設成正式密碼：原本的暫時密碼作廢
            delete u.tempPasswordExpiresAt;
          }
        }
        db.saveUsers(list);
        return sanitize(u);
      },
    },

    /* ---------- permissions：權限綁層級（每個權限從哪一層以上開始有） ---------- */
    permissions: {
      async get() {
        requireAnyPermission('user.manage', 'access.manage', 'unit.manage');
        return db.getRankPermissions();
      },
      /**
       * map：{ 權限: 層級 id }（'' = 還沒設定，只有系統管理員）＋ map['@people']：{ 權限: 對象清單 }（👤 指定人員）；需 user.manage
       *   兩種只能選一種：有指定人員的權限，層級一律清成 ''
       *   新指定到的人（直接選人的）收到通知
       */
      async save(map = {}) {
        const me = requireAnyPermission('user.manage');
        const rankIds = db.getRanks().map((r) => r.id);
        const bad = Object.entries(map).filter(([k, v]) => k !== PEOPLE_KEY && v && !rankIds.includes(v));
        if (bad.length) throw Errors.invalid('有權限指定的層級不存在，請重新選擇');
        const raw = map[PEOPLE_KEY] && typeof map[PEOPLE_KEY] === 'object' ? map[PEOPLE_KEY] : {};
        const users = db.getUsers().filter((u) => !u.deleted);
        const opts = { userIds: users.map((u) => u.id), unitIds: db.getUnits().filter((x) => !x.deleted).map((x) => x.id), rankIds, allowEveryone: true };
        const people = {};
        for (const [k, list] of Object.entries(raw)) {
          if (!PERMISSION_KEYS.includes(k) || !Array.isArray(list) || !list.length) continue;
          const clean = cleanSlots(list, opts);
          const label = PERMISSION_DEFS.find((p) => p.key === k)?.short || k;
          if (!clean.length) throw Errors.invalid(`「${label}」指定的人都不在了，請重新選`);
          people[k] = clean;
        }
        const before = db.getRankPermissions();
        db.saveRankPermissions({ ...map, [PEOPLE_KEY]: people });
        const after = db.getRankPermissions();
        // 新指定的人（直接選人的）：通知他可以用了
        const notes = [];
        Object.entries(after[PEOPLE_KEY] || {}).forEach(([k, list]) => {
          const old = new Set(permPeople(before, k));
          const label = PERMISSION_DEFS.find((p) => p.key === k)?.short || k;
          list.filter((s) => !old.has(s) && String(s).startsWith('user:')).map((s) => s.slice(5)).filter((id) => id !== me.id)
            .forEach((userId) => notes.push({ userId, recordId: '', link: { view: 'account' }, text: `【權限】${displayName(me)} 指定你可以使用「${label}」` }));
        });
        if (notes.length) db.addNotifications(notes);
        return after;
      },
    },

    /* ---------- grants：另外開給某個人、或整個單位的權限（層級原本沒有的；可以設定開多久、隨時收回） ---------- */
    grants: (() => {
      const userName = (id) => { const x = db.getUsers().find((y) => y.id === id); return x ? displayName(x) : ''; };
      const unitName = (id) => db.getUnits().find((x) => x.id === id)?.name || '（已刪除的單位）';
      /** userName：開給誰（整個單位＝「整個○○」） */
      const view = (g) => ({ ...g, ...(g.unitId ? { unitName: unitName(g.unitId), userName: `整個${unitName(g.unitId)}` } : { userName: userName(g.userId) }), status: grantStatus(g, nowMs()) });
      /** 要通知的人：本人，或整個單位現在的人（系統管理員本來就全部都有，不用通知） */
      const notifyIds = (g, skip = '') => (g.unitId
        ? db.getUsers().filter((u) => u.unitId === g.unitId && u.active && !u.deleted && u.role !== 'admin').map((u) => u.id)
        : [g.userId]).filter((id) => id && id !== skip);
      const order = { active: 0, expired: 1, revoked: 1 };
      const self = {
        /**
         * 清單（有效中的在前，再來是最近的）；看得到成員名單的人才能看
         * @param {{ userId?: string, unitId?: string, status?: 'active' }} [query]
         *   userId：給這個人的（含開給他整個單位的）；unitId：開給這個單位的
         */
        async list(query = {}) {
          requireAnyPermission('permission.grant', 'user.manage', 'unit.manage', 'access.manage');
          const who = query.userId ? db.getUsers().find((u) => u.id === query.userId) || query.userId : null;
          return db.getPermissionGrants()
            .filter((g) => !who || grantAppliesTo(g, who))
            .filter((g) => !query.unitId || g.unitId === query.unitId)
            .map(view)
            .filter((g) => !query.status || g.status === query.status)
            .sort((a, b) => (order[a.status] - order[b.status]) || String(b.grantedAt).localeCompare(String(a.grantedAt)));
        },
        /**
         * 某個人的權限：層級給的＋臨時開啟的紀錄（人員設定視窗用）
         * @returns {Promise<{ user: {id, name, role, active}, byRank: string[], grants: object[] }>}
         */
        async forUser(userId) {
          requireAnyPermission('permission.grant', 'user.manage', 'unit.manage', 'access.manage');
          const u = db.getUsers().find((x) => x.id === userId && !x.deleted);
          if (!u) throw Errors.notFound('找不到這個人（可能已被刪除）');
          const rp = db.getRankPermissions();
          const all = permissionsFor(sanitize(u), rp, orgNow());
          const byPeople = all.filter((k) => permPeople(rp, k).length); // 👤 指定給他的
          return {
            user: { id: u.id, name: u.name, role: u.role, active: u.active },
            byRank: all.filter((k) => !byPeople.includes(k)),
            byPeople,
            grants: await self.list({ userId }),
          };
        },
        /**
         * 開權限給某個人，或整個單位（現在和以後在這個單位的人）
         * @param {{ userId?: string, unitId?: string, perms: string[], until?: string, reason?: string }} input userId、unitId 二選一；until：'' 或不給＝永久
         * 規則：要有「臨時開權限」；只能開自己有的權限；不能開給自己（也不能開給自己所在的單位）；系統管理員本來就全部都有
         */
        async create(input = {}) {
          const me = requireAnyPermission('permission.grant');
          let target = null;
          let unit = null;
          if (input.unitId) {
            if (input.userId) throw Errors.invalid('開給一個人或整個單位，只能選一種');
            unit = db.getUnits().find((x) => x.id === input.unitId && !x.deleted);
            if (!unit) throw Errors.notFound('找不到這個單位（可能已被刪除）');
            if (me.role !== 'admin' && me.unitId === unit.id) throw Errors.forbidden(`你也在${unit.name}，不能開給自己的單位，請其他有權限的人幫忙`);
          } else {
            target = db.getUsers().find((u) => u.id === input.userId && !u.deleted);
            if (!target) throw Errors.notFound('找不到這個人（可能已被刪除）');
            if (target.id === me.id) throw Errors.forbidden('不能開權限給自己，請其他有權限的人幫忙');
            if (target.role === 'admin') throw Errors.invalid('系統管理員本來就有全部權限');
            if (!target.active) throw Errors.invalid('這個帳號已停用，開了也不能用');
          }
          const perms = [...new Set(Array.isArray(input.perms) ? input.perms.map(String) : [])];
          if (!perms.length) throw Errors.invalid('請選擇要開啟的權限', { perms: '請選擇要開啟的權限' });
          const unknown = perms.filter((k) => !PERMISSION_KEYS.includes(k));
          if (unknown.length) throw Errors.invalid('有不認得的權限，請重新整理後再選');
          const mine = permsOf(me);
          const notMine = perms.filter((k) => !mine.includes(k));
          if (notMine.length) {
            const names = notMine.map((k) => PERMISSION_DEFS.find((p) => p.key === k)?.short || k).join('、');
            throw Errors.forbidden(`只能開自己有的權限：你沒有「${names}」`);
          }
          let until = String(input.until ?? '').trim();
          if (until) {
            const t = Date.parse(until);
            if (!Number.isFinite(t)) throw Errors.invalid('結束時間格式不正確', { until: '結束時間格式不正確' });
            if (t <= nowMs()) throw Errors.invalid('結束時間要在現在之後', { until: '結束時間要在現在之後' });
            until = new Date(t).toISOString();
          }
          const reason = String(input.reason ?? '').trim();
          if (reason.length > 100) throw Errors.invalid('原因最多 100 字', { reason: '最多 100 字' });
          const at = nowISO();
          const g = {
            id: `pg_${uid().slice(0, 10)}`, ...(unit ? { unitId: unit.id } : { userId: target.id }), perms, from: at, until, reason,
            grantedBy: me.id, grantedByName: displayName(me), grantedAt: at,
          };
          db.savePermissionGrants([g, ...db.getPermissionGrants()].slice(0, 1000));
          const names = perms.map((k) => PERMISSION_DEFS.find((p) => p.key === k)?.short || k).join('、');
          const when = until ? `，到 ${fmtTime(until)}` : '（永久，直到收回）';
          const whom = unit ? `整個${unit.name}（你也在裡面）` : '你';
          db.addNotifications(notifyIds(g, me.id).map((id) => ({
            userId: id, recordId: '', link: { view: 'account' },
            text: `【權限】${displayName(me)} 幫${whom}開啟了「${names}」${when}${reason ? `。原因：${reason}` : ''}`,
          })));
          return view(g);
        },
        /** 收回（馬上失效）：開的人、系統管理員，或有這些權限、也有「臨時開權限」的人 */
        async revoke(id) {
          const me = requireAnyPermission('permission.grant');
          const list = db.getPermissionGrants();
          const g = list.find((x) => x.id === id);
          if (!g) throw Errors.notFound('找不到這筆紀錄');
          if (grantStatus(g, nowMs()) !== 'active') throw Errors.conflict('這筆已經結束了（到期或已收回）');
          const mine = permsOf(me);
          if (me.role !== 'admin' && g.grantedBy !== me.id && !g.perms.every((k) => mine.includes(k))) {
            throw Errors.forbidden('這筆開的權限你自己沒有，不能收回；請開的人或系統管理員處理');
          }
          Object.assign(g, { revokedAt: nowISO(), revokedBy: me.id, revokedByName: displayName(me) });
          db.savePermissionGrants(list);
          const names = g.perms.map((k) => PERMISSION_DEFS.find((p) => p.key === k)?.short || k).join('、');
          const whom = g.unitId ? `整個${unitName(g.unitId)}` : '你';
          db.addNotifications(notifyIds(g, me.id).map((id2) => ({ userId: id2, recordId: '', link: { view: 'account' }, text: `【權限】${displayName(me)} 收回了開給${whom}的「${names}」` })));
          return view(g);
        },
      };
      return self;
    })(),

    /* ---------- delegations：職務代理人（請假時，輪到他審核、處理的單由誰代理） ---------- */
    /* ---------- 📝 申請單草稿：填到一半自動存（一個人每個業務一張；送出後自動刪） ---------- */
    drafts: (() => {
      const MAX_PER_USER = 50;
      const MAX_BYTES = 200000;
      const mine = (me) => db.getDrafts().filter((d) => d.userId === me.id);
      const view = (d) => {
        const wf = findWorkflow(d.workflowId);
        const who = d.onBehalfOf ? db.getUsers().find((x) => x.id === d.onBehalfOf) : null;
        return { ...d, workflowName: wf?.name || '（業務已刪除）', icon: wf?.icon || '📝', canStart: !!wf && wf.active !== false, onBehalfName: who ? displayName(who) : '' };
      };
      return {
        /** 我的草稿（新的在前面） */
        async list() {
          const me = requireUser();
          return mine(me).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).map(view);
        },
        /**
         * 存草稿（同一個業務蓋掉舊的）
         * @param {string} workflowId @param {{ data: object, onBehalfOf?: string }} input data 只留這個業務有的欄位
         */
        async save(workflowId, input = {}) {
          const me = requireUser();
          const wf = findWorkflow(workflowId);
          if (!wf) throw Errors.notFound('找不到此流程');
          const raw = input.data && typeof input.data === 'object' ? input.data : {};
          const keys = new Set((wf.fields || []).map((f) => f.key));
          const data = Object.fromEntries(Object.entries(raw).filter(([k]) => keys.has(k)));
          if (JSON.stringify(data).length > MAX_BYTES) throw Errors.invalid('草稿太大了，存不下');
          const onBehalfOf = String(input.onBehalfOf || '').trim();
          if (onBehalfOf && onBehalfOf !== me.id && !serverAccess().can(me, 'record.on_behalf')) throw Errors.forbidden('您沒有「幫別人填單」的權限');
          const t = nowISO();
          const list = db.getDrafts();
          const i = list.findIndex((d) => d.userId === me.id && d.workflowId === wf.id);
          const d = { id: i >= 0 ? list[i].id : `dr_${me.id}_${wf.id}`, userId: me.id, workflowId: wf.id, data, onBehalfOf: onBehalfOf && onBehalfOf !== me.id ? onBehalfOf : '', createdAt: i >= 0 ? list[i].createdAt : t, updatedAt: t };
          if (i >= 0) list[i] = d;
          else {
            if (mine(me).length >= MAX_PER_USER) throw Errors.conflict(`草稿最多 ${MAX_PER_USER} 張，先刪掉一些不要的`);
            list.push(d);
          }
          db.saveDrafts(list);
          return view(d);
        },
        /** 刪掉草稿（不填了） */
        async remove(workflowId) {
          const me = requireUser();
          dropDraft(me.id, String(workflowId || ''));
        },
      };
    })(),

    /* ---------- 📌 我的待辦：每個人自己記的事情（只有自己看得到；有日期的到時候 🔔 提醒） ---------- */
    todos: (() => {
      const mine = (me) => db.getTodos().filter((t) => t.userId === me.id);
      /** 提醒時間已經過了（例如補記昨天的事）：不用再提醒 */
      const remindedIfPast = (v) => { const at = todoRemindAt(v); return at != null && at <= nowMs() ? nowISO() : ''; };
      const check = ({ value, errors }) => {
        if (errors.length) throw Errors.invalid(errors.join('；'), { list: errors });
        return value;
      };
      const find = (me, id) => {
        const list = db.getTodos();
        const i = list.findIndex((t) => t.id === id && t.userId === me.id);
        if (i < 0) throw Errors.notFound('找不到這件待辦（可能已經刪掉了）');
        return { list, i };
      };
      return {
        /** 我的待辦（排序交給畫面：domain/todos.js sortTodos） */
        async list() {
          const me = requireUser();
          return mine(me);
        },
        /** 加一件 { text, due?, time?, done? }（↩ 復原刪除也用這個） */
        async add(input = {}) {
          const me = requireUser();
          const value = check(cleanTodo(input));
          if (mine(me).length >= TODO_LIMITS.perUser) throw Errors.conflict(`待辦最多 ${TODO_LIMITS.perUser} 件，先刪掉一些做完的`);
          const t = nowISO();
          const todo = { id: `td_${uid().slice(0, 12)}`, userId: me.id, ...value, doneAt: value.done ? t : '', remindedAt: remindedIfPast(value), createdAt: t, updatedAt: t };
          const list = db.getTodos();
          list.push(todo);
          db.saveTodos(list);
          return todo;
        },
        /** 改一件：只改送來的（text、due、time、done）；改了日期時間＝重新提醒 */
        async update(id, patch = {}) {
          const me = requireUser();
          const { list, i } = find(me, String(id || ''));
          const prev = list[i];
          const value = check(cleanTodo(patch, prev));
          const t = nowISO();
          const moved = value.due !== (prev.due || '') || value.time !== (prev.time || '');
          list[i] = { ...prev, ...value, doneAt: value.done ? (prev.done ? prev.doneAt : t) : '', remindedAt: moved ? remindedIfPast(value) : prev.remindedAt || '', updatedAt: t };
          db.saveTodos(list);
          return list[i];
        },
        /** 刪掉一件（回傳刪掉的那件，畫面 ↩ 復原時再加回去） */
        async remove(id) {
          const me = requireUser();
          const { list, i } = find(me, String(id || ''));
          const [gone] = list.splice(i, 1);
          db.saveTodos(list);
          return gone;
        },
      };
    })(),

    delegations: (() => {
      const DAY = 86400000;
      const userById = (id) => db.getUsers().find((y) => y.id === id) || null;
      const nameOf = (id) => { const x = userById(id); return x ? displayName(x) : ''; };
      const view = (d) => ({ ...d, principalName: nameOf(d.userId), delegateName: nameOf(d.delegateId), status: delegationStatus(d, nowMs()) });
      const order = { active: 0, upcoming: 1, ended: 2, cancelled: 2 };
      const sorted = (list) => list.sort((a, b) => (order[a.status] - order[b.status]) || String(b.from).localeCompare(String(a.from)));
      const person = (x) => ({ id: x.id, name: x.name, title: x.title || '', unitName: db.getUnits().find((un) => un.id === x.unitId)?.name || '' });
      const alive = (x) => x && x.active && !x.deleted;
      /** 自己設定時可以選的人：同單位的同事、自己單位的主管、自己管的單位的人（不會看到整個機構的名單） */
      const candidatesFor = (me) => {
        const units = db.getUnits().filter((un) => un.active);
        const mine = units.find((un) => un.id === me.unitId);
        const led = units.filter((un) => (un.supervisors || []).includes(me.id)).map((un) => un.id);
        const ids = new Set(mine?.supervisors || []);
        return db.getUsers()
          .filter((x) => alive(x) && x.id !== me.id && x.role !== 'admin' && (ids.has(x.id) || (me.unitId && x.unitId === me.unitId) || led.includes(x.unitId)))
          .map(sanitize);
      };
      const canManage = (me) => serverAccess().can(me, 'delegation.manage');
      const when = (d) => `${fmtTime(d.from)} 到 ${fmtTime(d.until)}`;
      const self = {
        /**
         * 我的職務代理：我請誰代理（含過去的）、我現在代理誰、我可以選誰
         * @returns {Promise<{ mine: object[], covering: object[], candidates: object[] }>}
         */
        async mine() {
          const me = requireUser();
          const list = db.getDelegations().map(view);
          const mine = sorted(list.filter((d) => d.userId === me.id));
          return {
            mine: [...mine.filter((d) => ['active', 'upcoming'].includes(d.status)), ...mine.filter((d) => !['active', 'upcoming'].includes(d.status)).slice(0, 10)],
            covering: sorted(list.filter((d) => d.delegateId === me.id && ['active', 'upcoming'].includes(d.status))),
            candidates: (canManage(me) ? db.getUsers().filter((x) => alive(x) && x.id !== me.id).map(sanitize) : candidatesFor(me)).map(person),
          };
        },
        /**
         * 清單（組織圖、人員設定用）：看得到成員名單的人才能看
         * @param {{ userId?: string, status?: 'active'|'current' }} [query] current＝代理中＋預定
         */
        async list(query = {}) {
          requireAnyPermission('delegation.manage', 'user.manage', 'unit.manage', 'access.manage', 'permission.grant');
          return sorted(db.getDelegations()
            .filter((d) => !query.userId || d.userId === query.userId || d.delegateId === query.userId)
            .map(view)
            .filter((d) => !query.status || d.status === query.status || (query.status === 'current' && ['active', 'upcoming'].includes(d.status))));
        },
        /**
         * 設定職務代理人
         * @param {{ userId?: string, delegateId: string, from?: string, until: string, reason?: string }} input
         *   userId：被代理的人（不給＝自己）；幫別人設定要有「設定職務代理人」
         *   from 不給＝現在；until 必填；最長 366 天
         */
        async create(input = {}) {
          const me = requireUser();
          const manage = canManage(me);
          const principal = userById(String(input.userId || me.id));
          if (!alive(principal)) throw Errors.notFound('找不到被代理的人（可能已停用或刪除）');
          if (principal.id !== me.id && !manage) throw Errors.forbidden('幫別人設定職務代理人，需要「設定職務代理人」權限');
          const deputy = userById(String(input.delegateId || ''));
          if (!input.delegateId) throw Errors.invalid('請選擇代理人', { delegateId: '請選擇代理人' });
          if (!alive(deputy)) throw Errors.invalid('代理人的帳號不存在或已停用', { delegateId: '請重新選擇' });
          if (deputy.id === principal.id) throw Errors.invalid('代理人不能是自己', { delegateId: '請選別人' });
          if (principal.id === me.id && !manage && !candidatesFor(me).some((x) => x.id === deputy.id)) {
            throw Errors.forbidden('自己設定時，只能選同單位的同事或單位主管；要選其他人請洽有「設定職務代理人」權限的人');
          }
          const now = nowMs();
          const fromRaw = String(input.from ?? '').trim();
          const from = fromRaw ? Date.parse(fromRaw) : now;
          const until = Date.parse(String(input.until ?? ''));
          if (!Number.isFinite(from)) throw Errors.invalid('開始時間格式不正確', { from: '開始時間格式不正確' });
          if (!Number.isFinite(until)) throw Errors.invalid('請填寫代理到什麼時候', { until: '請填寫結束時間' });
          if (until <= now) throw Errors.invalid('結束時間要在現在之後', { until: '結束時間要在現在之後' });
          if (until <= from) throw Errors.invalid('結束時間要在開始時間之後', { until: '結束時間要在開始時間之後' });
          if (until - from > DELEGATION_MAX_DAYS * DAY) throw Errors.invalid(`一次最長 ${DELEGATION_MAX_DAYS} 天`, { until: `最長 ${DELEGATION_MAX_DAYS} 天` });
          if (from - now > DELEGATION_MAX_DAYS * DAY) throw Errors.invalid(`開始時間最多只能設定到一年內`, { from: '太久以後了' });
          const reason = String(input.reason ?? '').trim();
          if (reason.length > 100) throw Errors.invalid('原因最多 100 字', { reason: '最多 100 字' });
          const fromISO = new Date(Math.max(from, now - 60000)).toISOString(); // 開始時間是過去 → 從現在開始
          const untilISO = new Date(until).toISOString();
          const list = db.getDelegations();
          const overlap = (d) => ['active', 'upcoming'].includes(delegationStatus(d, now)) && Date.parse(d.from) < until && Date.parse(d.until) > Date.parse(fromISO);
          if (list.some((d) => d.userId === principal.id && d.delegateId === deputy.id && overlap(d))) {
            throw Errors.conflict(`這段時間已經設定過由 ${displayName(deputy)} 代理了`);
          }
          const away = list.find((d) => d.userId === deputy.id && overlap(d));
          if (away) throw Errors.conflict(`${displayName(deputy)} 這段時間自己也不在（${fmtTime(away.from)}～${fmtTime(away.until)} 由 ${nameOf(away.delegateId)} 代理），請選別人`, { delegateId: '這段時間他也不在' });
          const at = nowISO();
          const d = {
            id: `dl_${uid().slice(0, 10)}`, userId: principal.id, delegateId: deputy.id, from: fromISO, until: untilISO, reason,
            createdBy: me.id, createdByName: displayName(me), createdAt: at,
          };
          db.saveDelegations([d, ...list].slice(0, 2000));
          const why = reason ? `。原因：${reason}` : '';
          const notes = [{
            userId: deputy.id, recordId: '', link: { view: 'account' },
            text: `【職務代理】${displayName(principal)} ${when(d)} 由你代理：這段期間輪到他審核、處理的單，會出現在你的「📥 我承辦的」${why}`,
          }];
          if (principal.id !== me.id) {
            notes.push({ userId: principal.id, recordId: '', link: { view: 'account' }, text: `【職務代理】${displayName(me)} 幫你設定了職務代理人：${when(d)} 由 ${displayName(deputy)} 代理${why}` });
          }
          db.addNotifications(notes);
          return view(d);
        },
        /** 取消（還沒開始的直接取消；代理中的馬上結束）：被代理人、代理人、設定的人，或有「設定職務代理人」的人 */
        async cancel(id) {
          const me = requireUser();
          const list = db.getDelegations();
          const d = list.find((x) => x.id === id);
          if (!d) throw Errors.notFound('找不到這筆職務代理');
          const st = delegationStatus(d, nowMs());
          if (!['active', 'upcoming'].includes(st)) throw Errors.conflict('這筆職務代理已經結束了');
          if (![d.userId, d.delegateId, d.createdBy].includes(me.id) && !canManage(me)) throw Errors.forbidden('只有本人、代理人或設定的人可以取消');
          Object.assign(d, { cancelledAt: nowISO(), cancelledBy: me.id, cancelledByName: displayName(me) });
          db.saveDelegations(list);
          const text = `【職務代理】${displayName(me)} 取消了「${nameOf(d.userId)} 由 ${nameOf(d.delegateId)} 代理」（${when(d)}）`;
          db.addNotifications([d.userId, d.delegateId].filter((x) => x !== me.id).map((userId) => ({ userId, recordId: '', link: { view: 'account' }, text })));
          return view(d);
        },
      };
      return self;
    })(),

    /* ---------- data：資料庫管理（需 data.manage） ---------- */
    data: {
      async stats() {
        requireAnyPermission('data.manage');
        return db.stats();
      },
      async browse(table, query = {}) {
        requireAnyPermission('data.manage');
        const rows = db.tableRows(table);
        if (!rows) throw Errors.notFound('沒有這個資料表');
        return browseRows(rows, query);
      },
      async amendRecord(id, { data, archiveTargetId, reason } = {}) {
        const me = requireAnyPermission('data.manage');
        const rec = db.getRecord(id);
        if (!rec) throw Errors.notFound('找不到此單據');
        let archiveTarget = null;
        if (archiveTargetId && archiveTargetId !== rec.archive?.targetId) {
          archiveTarget = db.getArchiveTargets().find((t) => t.id === archiveTargetId && t.active);
          if (!archiveTarget) throw Errors.invalid('歸檔目標不存在或已停用');
        }
        const seqs = db.getSequences();
        const keep = fileIdsIn(rec.data);
        const { record, sequences } = amendRecord(rec, {
          data, archiveTarget, reason, user: me, lastSeq: (key) => seqs[key] ?? 0,
        });
        claimFiles(me, record.data, keep);
        db.saveRecord(record);
        db.saveSequences(sequences);
        return record;
      },
      async backup() {
        requireAnyPermission('data.manage');
        return db.exportAll();
      },
      /** 伺服器上的自動備份（backups/）：列出、直接還原前確認權限 */
      async backupsAllowed() {
        requireAnyPermission('data.manage');
        if (!SERVER) throw Errors.invalid('瀏覽器試用版沒有自動備份');
        return { ok: true };
      },
      /** 自動備份只有伺服器版有（伺服器自己處理 /admin/backups；這裡是瀏覽器試用版） */
      async autoBackups() {
        requireAnyPermission('data.manage');
        return { folder: '', items: [] };
      },
      async restoreAutoBackup() {
        requireAnyPermission('data.manage');
        throw Errors.invalid('瀏覽器試用版沒有自動備份；請用「⬆ 從備份檔還原」');
      },
      async restore(dump) {
        requireAnyPermission('data.manage');
        try { db.importAll(dump); }
        catch (e) { throw Errors.invalid(e.message); }
      },
      async purgeNotifications({ olderThanDays = 90 } = {}) {
        requireAnyPermission('data.manage');
        const days = Number(olderThanDays);
        if (!Number.isInteger(days) || days < 1) throw Errors.invalid('天數需為 1 以上的整數');
        return { removed: db.purgeNotifications(days) };
      },
    },

    /* ---------- system ---------- */
    /* ---------- registers：📒 登記表（見 domain/registers.js） ---------- */
    /* ---------- 📎 附件 ---------- */
    files: {
      /**
       * （後端）伺服器收到檔案、存好之後登記：誰上傳、檔名、大小（檔案本身在 server/data/files/<id>）
       * @param {{ id: string, name: string, size: number, type: string }} meta
       */
      async register(meta = {}) {
        const u = requireUser();
        if (!SERVER) throw Errors.invalid('只有伺服器可以登記檔案');
        const id = String(meta.id || '');
        if (!FILE_ID_RE.test(id) || db.findFile(id)) throw Errors.invalid('檔案代碼無效');
        const size = Number(meta.size) || 0;
        if (size <= 0 || size > FILE_LIMITS.bytes) throw Errors.invalid(`檔案太大了（每個最多 ${sizeText(FILE_LIMITS.bytes)}）`);
        const out = { id, name: safeName(meta.name), size, type: String(meta.type || 'application/octet-stream').slice(0, 100), uploaderId: u.id, uploaderName: displayName(u), createdAt: nowISO() };
        db.saveFile(out);
        return { id: out.id, name: out.name, size: out.size, type: out.type };
      },
      /** （瀏覽器試用版）檔案內容直接存在瀏覽器裡：只收小檔案 */
      async upload(file = {}) {
        const u = requireUser();
        let { name = '', type = '', size = 0, dataUrl = '' } = file;
        if (typeof Blob !== 'undefined' && file instanceof Blob) { // 畫面上選的檔案：讀成 data: 網址
          if (file.size > FILE_LIMITS.browserBytes) throw Errors.invalid(`瀏覽器試用版每個檔案最多 ${sizeText(FILE_LIMITS.browserBytes)}（正式版（後端）最多 ${sizeText(FILE_LIMITS.bytes)}）`);
          dataUrl = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => bad(Errors.invalid('檔案讀不出來，請再試一次')); r.readAsDataURL(file); });
          ({ name, type, size } = file);
        }
        if (SERVER) throw Errors.invalid('請用 /api/files 上傳');
        const n = Number(size) || 0;
        if (!String(dataUrl).startsWith('data:') || n <= 0) throw Errors.invalid('檔案讀不出來，請再試一次');
        if (n > FILE_LIMITS.browserBytes) throw Errors.invalid(`瀏覽器試用版每個檔案最多 ${sizeText(FILE_LIMITS.browserBytes)}（正式版（後端）最多 ${sizeText(FILE_LIMITS.bytes)}）`);
        const id = `fl_${uid()}${uid()}`.slice(0, 27).toLowerCase().replace(/[^a-z0-9_]/g, '0');
        const out = { id, name: safeName(name), size: n, type: String(type || 'application/octet-stream').slice(0, 100), uploaderId: u.id, uploaderName: displayName(u), createdAt: nowISO(), data: String(dataUrl) };
        db.saveFile(out);
        return { id, name: out.name, size: out.size, type: out.type };
      },
      /** 下載／顯示用的網址（試用版：檔案在瀏覽器裡） */
      src: (id) => db.findFile(String(id))?.data || '',
      thumbs: true,
      /** 能不能下載：上傳的人、看得到那張單據或那一列登記的人 */
      async access(id) {
        const u = requireUser();
        const meta = FILE_ID_RE.test(String(id)) ? db.findFile(String(id)) : null;
        if (!meta) throw Errors.notFound('找不到這個附件');
        if (!canSeeFile(u, meta)) throw Errors.forbidden('您沒有查看這個附件的權限');
        return { id: meta.id, name: meta.name, size: meta.size, type: meta.type, ...(SERVER ? {} : { data: meta.data || '' }) };
      },
    },

    registers: (() => {
      /** 這個流程會登記到這個登記表嗎（歸檔時，或流程中途的 📒 紀錄歸檔步驟） */
      const usesRegister = (w, id) => w.archive?.register_id === id || (w.stages || []).some((st) => st.tasks.some((t) => t.type === 'REGISTER' && t.register_id === id));
      const rights = registerRights;
      const find = (id) => {
        const reg = db.getRegisters().find((r) => r.id === id);
        if (!reg) throw Errors.notFound('找不到這個登記表（可能被刪掉了）');
        return reg;
      };
      const slotsOk = () => {
        const userIds = db.getUsers().filter((x) => !x.deleted).map((x) => x.id);
        return (slots) => cleanSlots(slots, { userIds, ...orgIds(), allowEveryone: true });
      };
      const rowsOf = (reg, u, r) => db.getRegisterRows().filter((x) => x.registerId === reg.id && !x.deleted && (r.canViewAll || x.createdBy === u.id));
      const brief = (reg, u, r) => {
        const rows = rowsOf(reg, u, r);
        return {
          id: reg.id, name: reg.name, icon: reg.icon || '📒', desc: reg.desc || '', active: reg.active !== false, fields: reg.fields, places: reg.places || [], sort: reg.sort || null, conflict: reg.conflict || null,
          ...r, count: rows.length, missing: rows.filter((x) => rowMissing(reg, x).length).length,
          lastAt: rows.reduce((m, x) => (x.createdAt > m ? x.createdAt : m), ''),
        };
      };
      /**
       * 修改（edit）：管理的人、「誰可以修改全部的列」裡的人、登記的人（開關打開時）
       * 刪除（remove）：管理的人、登記的人（開關打開時）
       */
      const rowFor = (id, u, what = 'edit') => {
        const row = db.getRegisterRows().find((x) => x.id === id);
        if (!row) throw Errors.notFound('找不到這一列（可能被刪掉了）');
        const reg = find(row.registerId);
        const r = rights(u, reg);
        const own = r.canEditOwn && row.createdBy === u.id;
        const ok = what === 'edit' ? r.canEditAll || own : r.canManage || own;
        if (!ok) {
          const lock = row.createdBy === u.id && !r.canEditOwn ? '這個登記表設定成「登記後不能自己改」，' : '';
          throw Errors.forbidden(`${lock}${what === 'edit' ? '您沒有修改這一列的權限' : '只有這個登記表的管理者可以刪除這一列'}（請找管理這個登記表的人）`);
        }
        return { row, reg, r };
      };
      /**
       * 給畫面的一列：conflict＝⏱️ 時間跟別的列重疊；issues＝📏 不符合哪些規則（排班表、清單標出來；含設定之前就有的、流程帶進來的）
       * @param {Map} [issues] ruleIssues 算好的（一次算好整份，不要每一列重算）
       */
      const rowOut = (reg, u, r, x, issues = null) => {
        const list = (issues || issuesOf(reg)).get(x.id) || [];
        return { ...x, mine: x.createdBy === u.id, canEdit: canEditRow(u, reg, r, x), canRemove: r.canManage || (r.canEditOwn && x.createdBy === u.id), missing: rowMissing(reg, x),
          ...(list.some((i) => i.type === 'overlap') ? { conflict: true } : {}), ...(list.length ? { issues: list } : {}) };
      };
      /** 📏 已經有的列裡不符合規則的 */
      const issuesOf = (reg) => (conflictOn(reg.conflict) ? ruleIssues(reg.conflict, registerRuleRows(reg), { fields: reg.fields, cross: memoCross() }) : new Map());
      /**
       * 新增、修改前檢查：擋下來的丟錯誤；回傳只提醒的
       * @param {{ allow?: Set<string>, relax?: boolean, cross? }} [opt] ↩ 復原：本來就跟這幾列重疊（allow）、其他規則只提醒（relax）
       */
      const checkRowRules = (reg, data, by, except = '', opt = {}) => enforceRules(reg.conflict, reg.fields, data, registerRuleRows(reg, except), { '@by': by }, { '@by': plainName(by) }, opt);
      return {
        /** 看得到的登記表（能登記、看全部、管理其中一個就看得到）；也給流程設定選用 */
        async list({ all = false } = {}) {
          const u = requireUser();
          const manageAll = serverAccess().can(u, 'register.manage');
          const registers = db.getRegisters()
            .map((reg) => ({ reg, r: rights(u, reg) }))
            .filter(({ reg, r }) => r.canManage || ((reg.active !== false || all) && (r.canAdd || r.canViewAll || rowsOf(reg, u, r).length)))
            .map(({ reg, r }) => brief(reg, u, r));
          return { canCreate: manageAll, registers };
        },
        /** 流程設定 → 🗄️ 歸檔 → 📒 同時登記到登記表：全部的登記表（名稱和欄位） */
        async options() {
          requireAnyPermission('workflow.manage');
          return db.getRegisters().map((r) => ({ id: r.id, name: r.name, icon: r.icon || '📒', active: r.active !== false, fields: r.fields, conflict: r.conflict || null }));
        },
        /** 一個登記表＋看得到的列（新的在上面）；管理的人另外拿到 add_by／view_by／managers */
        async get(id) {
          const u = requireUser();
          const reg = find(id);
          const r = rights(u, reg);
          if (!r.canManage && !r.canAdd && !r.canViewAll && !rowsOf(reg, u, r).length) throw Errors.forbidden('您沒有使用這個登記表的權限');
          const rows = rowsOf(reg, u, r).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
          const issues = issuesOf(reg);
          return {
            register: { ...brief(reg, u, r), ...(r.canManage ? { add_by: reg.add_by || [], view_by: reg.view_by || [], managers: reg.managers || [], edit_by: reg.edit_by || [], own_edit: reg.own_edit !== false } : {}) },
            rows: rowsWithCalcs(reg, rows).map((x) => rowOut(reg, u, r, x, issues)), // 🧮 照現在的公式算；canEdit／canRemove：這個人能不能改、刪這一列；conflict／issues：⏱️ 時間重疊、📏 不符合規則
            usedBy: r.canManage ? db.getWorkflows().filter((w) => usesRegister(w, reg.id)).map((w) => ({ id: w.id, name: w.name, icon: w.icon })) : [],
            ...(() => { const n = dayCounts(reg.conflict, registerRuleRows(reg)); return n ? { dayCounts: n } : {}; })(), // 👥 每天至少幾筆：用全部的列算（只看得到自己的也算得準）
          };
        },
        /** 新增或修改登記表（欄位、誰可以登記／看全部／管理）；新增需要 register.manage */
        async save(input = {}) {
          const u = requireUser();
          const existing = input.id ? find(input.id) : null;
          if (existing ? !rights(u, existing).canManage : !serverAccess().can(u, 'register.manage')) throw Errors.forbidden('您沒有設定登記表的權限');
          const { ok, value, errors } = validateRegister(input, { others: db.getRegisters().filter((r) => r.id !== input.id), cleanSlots: slotsOk() });
          if (!ok) throw Errors.invalid(errors[0], { list: errors });
          // 管理的人（不是靠 register.manage）不能把自己拿掉，不然就改不回來了
          if (existing && !serverAccess().can(u, 'register.manage') && !value.managers.some((s) => slotMatches(s, u, null, orgNow()))) {
            throw Errors.invalid('不能把自己從「誰可以管理」拿掉（拿掉之後就改不回來了）');
          }
          const t = nowISO();
          const reg = existing
            ? { ...existing, ...value, updatedAt: t, updatedBy: u.id }
            : { id: `reg_${uid().slice(0, 8)}`, ...value, createdAt: t, createdBy: u.id };
          db.saveRegister(reg);
          return brief(reg, u, rights(u, reg));
        },
        async remove(id) {
          const u = requireUser();
          const reg = find(id);
          if (!rights(u, reg).canManage) throw Errors.forbidden('您沒有設定這個登記表的權限');
          db.saveRegister({ ...reg, deleted: true, deletedAt: nowISO(), deletedBy: u.id, deletedByName: displayName(u) });
          const usedBy = db.getWorkflows().filter((w) => usesRegister(w, id)).map((w) => w.name);
          return { id, name: reg.name, usedBy };
        },
        async deleted() {
          requireAnyPermission('register.manage');
          return db.getAllRegisters().filter((r) => r.deleted).map((r) => deletedRow(r, { count: db.getRegisterRows().filter((x) => x.registerId === r.id && !x.deleted).length }));
        },
        async restore(id) {
          const u = requireAnyPermission('register.manage');
          const reg = db.getAllRegisters().find((r) => r.id === id && r.deleted);
          if (!reg) throw Errors.notFound('找不到這個已刪除的登記表');
          let name = reg.name;
          for (let n = 2; db.getRegisters().some((r) => r.name === name); n++) name = `${reg.name}（${n}）`;
          const { deleted, deletedAt, deletedBy, deletedByName, ...rest } = reg;
          db.saveRegister({ ...rest, name, updatedAt: nowISO(), updatedBy: u.id });
          return { id, name };
        },
        async purge(id) {
          requireAnyPermission('register.manage');
          return purgeOne('register', deletedOne('register', id));
        },

        /** 登記一筆 */
        async addRow(id, data = {}) {
          const u = requireUser();
          const reg = find(id);
          if (!rights(u, reg).canAdd) throw Errors.forbidden(reg.active === false ? '這個登記表已停用' : '您沒有在這個登記表登記的權限');
          const { ok, value, errors } = validateRow(reg, data);
          if (!ok) throw Errors.invalid(`請檢查：${reg.fields.filter((f) => errors[f.key]).map((f) => `${f.label}（${errors[f.key]}）`).join('、')}`, { fields: errors });
          const warnings = checkRowRules(reg, value, u.id);
          claimFiles(u, value);
          const row = { id: `rr_${uid()}`, registerId: reg.id, data: value, createdBy: u.id, createdByName: displayName(u), createdAt: nowISO() };
          db.saveRegisterRow(row);
          return { ...row, mine: true, canEdit: canEditRow(u, reg, rights(u, reg), row), missing: [], ...(warnings.length ? { warnings } : {}) };
        },
        /**
         * ⬆ 匯入好幾列（畫面上先用 importPlan 比對過；這裡再檢查一次）
         * 有問題的、跟已經有的一模一樣的都略過；回傳新增的 id（↩ 復原用）
         */
        async importRows(id, { rows = [], fileName = '' } = {}) {
          const u = requireUser();
          const reg = find(id);
          if (!rights(u, reg).canAdd) throw Errors.forbidden(reg.active === false ? '這個登記表已停用' : '您沒有在這個登記表登記的權限');
          if (!Array.isArray(rows) || !rows.length) throw Errors.invalid('沒有要匯入的資料');
          if (rows.length > IMPORT_MAX) throw Errors.invalid(`一次最多匯入 ${IMPORT_MAX} 筆`);
          const seen = new Set(db.getRegisterRows().filter((x) => x.registerId === reg.id && !x.deleted).map((x) => rowSignature(reg, x.data)));
          const t = nowISO();
          const file = String(fileName || '').slice(0, 100);
          const added = [];
          let dup = 0;
          let bad = 0;
          let clash = 0; // ⏱️ 時間跟已經有的（或前面匯入的）重疊、不符合擋下來的規則：略過
          const held = conflictOn(reg.conflict) ? registerRuleRows(reg) : null;
          const cross = memoCross();
          rows.forEach((data) => {
            const { ok, value } = validateRow(reg, data && typeof data === 'object' ? data : {});
            if (!ok) { bad++; return; }
            reg.fields.filter((f) => f.type === 'file').forEach((f) => { delete value[f.key]; }); // 匯入不能帶附件
            const sig = rowSignature(reg, value);
            if (seen.has(sig)) { dup++; return; }
            if (held) {
              const res = checkRules(reg.conflict, value, held, { '@by': u.id }, { fields: reg.fields, names: { '@by': plainName(u.id) }, cross });
              if (res.bad || res.block.length) { clash++; return; }
            }
            seen.add(sig);
            const row = { id: `rr_${uid()}`, registerId: reg.id, data: value, createdBy: u.id, createdByName: displayName(u), createdAt: t, ...(file ? { importedFrom: file } : {}) };
            db.saveRegisterRow(row);
            added.push(row.id);
            held?.push({ id: row.id, data: value, who: { '@by': u.id }, names: { '@by': plainName(u.id) } });
          });
          return { added, dup, bad, conflict: clash };
        },
        /**
         * 一次刪掉好幾列（匯入後 ↩ 復原用）：管理者可以刪任何一列；自己登記的（開關打開時），
         * 開關關掉時自己剛匯入的（10 分鐘內）還是可以 ↩ 復原
         */
        async removeRows(id, { ids = [] } = {}) {
          const u = requireUser();
          const reg = find(id);
          const r = rights(u, reg);
          const want = new Set(Array.isArray(ids) ? ids.map(String) : []);
          const t = nowISO();
          const fresh = (x) => Date.parse(t) - Date.parse(x.createdAt) < 10 * 60_000;
          let n = 0;
          db.getRegisterRows().filter((x) => want.has(x.id) && x.registerId === reg.id && !x.deleted && (r.canManage || (x.createdBy === u.id && (r.canEditOwn || fresh(x))))).forEach((x) => {
            db.saveRegisterRow({ ...x, deleted: true, deletedAt: t, deletedBy: u.id, deletedByName: displayName(u) });
            n++;
          });
          return { removed: n };
        },
        /** 修改一列（✏️ 修改視窗；誰可以改見 rowFor） */
        async updateRow(rowId, data = {}) {
          const u = requireUser();
          const { row, reg, r } = rowFor(rowId, u, 'edit');
          if (row.deleted) throw Errors.notFound('這一列已經刪除了');
          const { ok, value, errors } = validateRow(reg, data);
          if (!ok) throw Errors.invalid(`請檢查：${reg.fields.filter((f) => errors[f.key]).map((f) => `${f.label}（${errors[f.key]}）`).join('、')}`, { fields: errors });
          const warnings = checkRowRules(reg, value, row.createdBy, row.id);
          claimFiles(u, value, fileIdsIn(row.data));
          const next = { ...row, data: value, updatedAt: nowISO(), updatedBy: u.id, updatedByName: displayName(u) };
          db.saveRegisterRow(next);
          return { ...rowOut(reg, u, r, next), ...(warnings.length ? { warnings } : {}) };
        },
        /**
         * ✏️ 直接改一格（表格上點一下就改）：只檢查這一格，其他格照舊（待補的列也能先改一格）
         * 附件、自動計算的欄位不能這樣改；allowEmpty：↩ 復原時可以改回空白（本來就沒填的必填）
         * 🗓️ 排班表拖到別的格子：set 一次改好幾格（日期＋結束日期＋值班人員），一起檢查重疊
         * @param {string} rowId @param {{ key?: string, value?: any, set?: object, allowEmpty?: boolean }} input
         * @returns 改好的那一列＋before（改之前的值，↩ 復原用；用 set 改的是 { 欄位: 值 }）、key（用 set 的是 keys）
         */
        async updateCell(rowId, { key, value, set = null, allowEmpty = false } = {}) {
          const u = requireUser();
          const { row, reg, r } = rowFor(rowId, u, 'edit');
          if (row.deleted) throw Errors.notFound('這一列已經刪除了');
          const many = !!set && typeof set === 'object' && !Array.isArray(set);
          const vals = many ? set : { [key]: value };
          const keys = Object.keys(vals);
          if (!keys.length || keys.length > 20) throw Errors.invalid('沒有要改的欄位');
          const fs = keys.map((k) => {
            const f = reg.fields.find((x) => x.key === k);
            if (!f) throw Errors.invalid('找不到這個欄位（登記表的欄位可能剛改過），請重新整理');
            if (f.type === 'file' || f.type === 'calc') throw Errors.invalid(`「${f.label}」不能直接改${f.type === 'file' ? '，請按 ✏️ 修改' : '（自動計算）'}`);
            return f;
          });
          // 這幾格：照一般的規則檢查（必填、數字、日期…）
          const one = validateRow({ fields: fs.map((f) => (allowEmpty ? { ...f, required: false } : f)) }, vals);
          if (!one.ok) throw Errors.invalid(fs.filter((f) => one.errors[f.key]).map((f) => `${f.label}：${one.errors[f.key]}`).join('、'), { fields: one.errors });
          // 其他格照舊（待補、流程帶進來不在選項裡的值都留著）
          const { value: data } = validateRow(reg, { ...row.data, ...vals }, { partial: true });
          keys.forEach((k) => { if (one.value[k] === undefined) delete data[k]; else data[k] = one.value[k]; });
          const was = (k) => (row.data?.[k] === undefined ? '' : row.data[k]);
          const c = reg.conflict;
          const timeKeys = [c?.date, c?.end_date, c?.start, c?.end, ...(c?.same || [])];
          const timed = conflictOn(c) && keys.some((k) => timeKeys.includes(k));
          // ↩ 復原（同一個人、10 分鐘內，改回剛剛的值）：本來就跟哪幾列重疊，改回去不擋（例如把重疊的拖開又復原）
          const un = regUndo.get(row.id);
          const same = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
          const restoring = timed && allowEmpty && un?.by === u.id && nowMs() - un.at < UNDO_MS && keys.every((k) => same(vals[k], un.before[k]));
          const warnings = timed ? checkRowRules(reg, data, row.createdBy, row.id, restoring ? { allow: new Set(un.clashWith), relax: true } : {}) : [];
          withCalcs(reg, data);
          if (timed) {
            regUndo.delete(row.id);
            if (!restoring) {
              const clashWith = findConflicts(c, row.data || {}, registerRuleRows(reg, row.id), { '@by': row.createdBy }, { limit: 500 }).hits.map((h) => h.id);
              if (regUndo.size > 200) regUndo.forEach((v, k) => { if (nowMs() - v.at >= UNDO_MS) regUndo.delete(k); });
              if (clashWith.length) regUndo.set(row.id, { by: u.id, at: nowMs(), before: Object.fromEntries(keys.map((k) => [k, was(k)])), clashWith });
            }
          }
          const next = { ...row, data, updatedAt: nowISO(), updatedBy: u.id, updatedByName: displayName(u) };
          db.saveRegisterRow(next);
          const out = rowOut(reg, u, r, rowsWithCalcs(reg, [next])[0]);
          const w = warnings.length ? { warnings } : {};
          return many ? { ...out, ...w, before: Object.fromEntries(keys.map((k) => [k, was(k)])), keys } : { ...out, ...w, before: was(key), key };
        },
        /** 刪除一列（可以 ↩ 復原；過了保留天數自動永久刪除） */
        async removeRow(rowId) {
          const u = requireUser();
          const { row } = rowFor(rowId, u, 'remove');
          db.saveRegisterRow({ ...row, deleted: true, deletedAt: nowISO(), deletedBy: u.id, deletedByName: displayName(u) });
          return { id: row.id };
        },
        async restoreRow(rowId) {
          const u = requireUser();
          const { row } = rowFor(rowId, u, 'remove');
          const { deleted, deletedAt, deletedBy, deletedByName, ...rest } = row;
          db.saveRegisterRow(rest);
          return { id: row.id };
        },
      };
    })(),

    /* ---------- relations：🔗 資料關聯（見 domain/relations.js） ---------- */
    relations: (() => {
      const canLink = (u) => serverAccess().can(u, 'link.manage');
      /** 看得到的財產（同 🏷️ 財產清冊的規則） */
      const visibleAssets = (u) => {
        const a = serverAccess();
        const all = a.can(u, 'asset.view') || a.can(u, 'asset.manage');
        const sup = db.getUnits().filter((x) => !x.deleted && (x.supervisors || []).includes(u.id)).map((x) => x.id);
        return db.getAssets().filter((x) => all || x.custodianId === u.id || x.pending?.toUserId === u.id || sup.includes(x.unitId));
      };
      const clean = (rel) => {
        // 少於兩個成員的組不算關聯
        rel.groups = rel.groups.filter((g) => g.members.length >= 2);
        return rel;
      };
      return {
        /** 關聯圖、總表要的全部資料：看得到的倉庫品項（含數量）、看得到的財產、關聯組 */
        async overview() {
          const u = requireUser();
          const canSee = stockViewer(u);
          const whs = db.getWarehouses().filter((w) => w.active && !w.deleted && canSee(w.id));
          const at = nowISO();
          const all = { items: db.getItems(), movements: db.getMovements(), records: db.getRecords(), workflows: db.getWorkflows() };
          const items = whs.flatMap((w) => buildSummary({ warehouseId: w.id, ...all, at }).items.filter((i) => i.active)
            .map((i) => ({ id: i.id, name: i.name, unit: i.unit || '', warehouseId: w.id, warehouseName: w.name, stock: i.stock, reserved: i.reserved, available: i.available, safety: i.safety_stock ?? '', monthIn: i.monthIn, monthOut: i.monthOut })));
          const units = db.getUnits().filter((x) => !x.deleted);
          const users = db.getUsers();
          const assets = visibleAssets(u).map((a) => ({
            id: a.id, no: a.no, name: String(a.name || '').trim(), unitId: a.unitId || '', unitName: units.find((x) => x.id === a.unitId)?.name || '（沒有單位）',
            custodianName: (() => { const x = users.find((y) => y.id === a.custodianId); return x ? displayName(x) : ''; })(), status: a.status,
          }));
          if (!items.length && !assets.length) throw Errors.forbidden('您沒有看得到的倉庫或財產');
          const rel = db.getRelations();
          return {
            canManage: canLink(u), groups: rel.groups, dismissed: rel.dismissed,
            warehouses: whs.map((w) => ({ id: w.id, name: w.name, icon: w.icon || '📦' })), items,
            units: units.map((x) => ({ id: x.id, name: x.name })), assets,
          };
        },
        /** 新增或修改一組：{ id?, kind, name, members }；成員從別的組搬過來 */
        async save(input = {}) {
          const u = requireAnyPermission('link.manage');
          const kind = input.kind === 'asset' ? 'asset' : 'item';
          const members = [...new Set((Array.isArray(input.members) ? input.members : []).map((m) => String(m ?? '').trim()).filter(Boolean))];
          const known = kind === 'item' ? new Set(db.getItems().map((i) => i.id)) : new Set(db.getAssets().map((a) => String(a.name || '').trim()));
          const bad = members.filter((m) => !known.has(m));
          if (bad.length) throw Errors.invalid(kind === 'item' ? '有品項已經不在了，請重新整理' : `找不到財產「${bad[0]}」`);
          const rel = db.getRelations();
          const old = input.id ? rel.groups.find((g) => g.id === input.id) : null;
          // ↩ 復原：被拆掉的組用原本的代號放回去
          const restoreId = input.restore && input.id && !old && /^rel_[a-z0-9]+$/i.test(String(input.id)) ? String(input.id) : '';
          if (input.id && !old && !restoreId) throw Errors.notFound('找不到這組關聯（可能被別人刪掉了）');
          const names = kind === 'item' ? db.getItems().filter((i) => members.includes(i.id)).map((i) => i.name) : members;
          const name = String(input.name ?? '').trim().slice(0, RELATION_NAME_MAX) || old?.name || shortestName(names);
          const g = old ? { ...old, name, members, updatedAt: nowISO() } : { id: restoreId || `rel_${uid()}`, kind, name, members, createdAt: nowISO(), createdBy: u.id };
          rel.groups = rel.groups.map((x) => (x.id === g.id || x.kind !== kind ? x : { ...x, members: x.members.filter((m) => !members.includes(m)) }));
          if (old) rel.groups = rel.groups.map((x) => (x.id === g.id ? g : x));
          else rel.groups.push(g);
          db.saveRelations(clean(rel));
          return { group: members.length >= 2 ? g : null, groups: db.getRelations().groups };
        },
        async remove(id) {
          requireAnyPermission('link.manage');
          const rel = db.getRelations();
          const g = rel.groups.find((x) => x.id === id);
          if (!g) throw Errors.notFound('找不到這組關聯');
          rel.groups = rel.groups.filter((x) => x.id !== id);
          db.saveRelations(rel);
          return g;
        },
        /** 系統建議「不是同一個」：記下這幾對；undo＝拿掉（↩ 復原） */
        async dismiss({ pairs = [], undo = false } = {}) {
          requireAnyPermission('link.manage');
          const list = (Array.isArray(pairs) ? pairs : []).map(String).filter((p) => p.includes('|')).slice(0, 500);
          const rel = db.getRelations();
          rel.dismissed = undo ? rel.dismissed.filter((p) => !list.includes(p)) : [...new Set([...rel.dismissed, ...list])].slice(-5000);
          db.saveRelations(rel);
          return { dismissed: rel.dismissed.length };
        },
      };
    })(),

    system: {
      async reset() {
        requireAnyPermission('system.reset');
        db.resetData();
      },
      /**
       * 💽 存放位置：資料、備份、電子歸檔檔案放在哪
       * 瀏覽器試用版沒有伺服器：只回傳 { mode: 'local' } 和電子歸檔件數；後端版由伺服器補上資料夾、空間、匯出狀態
       */
      async storage() {
        requireAnyPermission('storage.manage');
        const files = db.getSettings().archiveFiles || {};
        return {
          mode: SERVER ? 'server' : 'local',
          archiveFiles: { on: !!files.on, folder: String(files.folder || '') },
          electronicCount: db.getRecords().filter(wantsFile).length,
          recordCount: db.getRecords().filter(wantsRecordFile).length,
        };
      },
      /** 電子歸檔存成檔案：{ on, folder }（資料夾由伺服器先確認存在、寫得進去） */
      async setArchiveFiles({ on, folder } = {}) {
        requireAnyPermission('storage.manage');
        if (!SERVER) throw Errors.invalid('瀏覽器試用版沒有伺服器，沒辦法把檔案存到資料夾；要用這個功能請改用後端版（見 README「正式上線」）');
        const f = String(folder ?? '').trim();
        if (on && !f) throw Errors.invalid('請先選資料夾');
        const all = db.getSettings();
        db.saveSettings({ ...all, archiveFiles: { on: !!on, folder: f, changedAt: nowISO() } });
        return { on: !!on, folder: f };
      },
      /** 只確認權限（伺服器做的事：瀏覽資料夾、搬資料、改備份位置） */
      /** 🌐 公開網址：開關在伺服器（server.py）做，這裡只確認權限 */
      publicLink: async () => { requireAnyPermission('public.manage'); return { on: false, status: 'off', url: '', local: true }; },
      setPublicLink: async () => { requireAnyPermission('public.manage'); throw Errors.invalid('瀏覽器試用版沒有伺服器，沒有公開網址可以開；請用 start.command／start.bat 啟動'); },
      async publicAllowed() {
        requireAnyPermission('public.manage');
        if (!SERVER) throw Errors.invalid('瀏覽器試用版沒有伺服器，沒有公開網址可以開');
        return { ok: true };
      },
      /** 🖥️ 系統開關：開機自動開啟、關閉、重新啟動在伺服器（server.py）做，這裡只確認權限 */
      serverInfo: async () => { requireAnyPermission('server.manage'); return { local: true }; },
      /** 🔒 另外開的 https（server.py 自己回答，不經過引擎）；瀏覽器試用版沒有 */
      httpsInfo: async () => ({ port: null, ca: false, secure: false }),
      setAutostart: async () => { requireAnyPermission('server.manage'); throw Errors.invalid('瀏覽器試用版沒有伺服器，沒有開機自動開啟可以設定；請用 start.command／start.bat 啟動'); },
      serverPower: async () => { requireAnyPermission('server.manage'); throw Errors.invalid('瀏覽器試用版沒有伺服器可以關閉或重新啟動'); },
      async serverAllowed() {
        const u = requireAnyPermission('server.manage');
        if (!SERVER) throw Errors.invalid('瀏覽器試用版沒有伺服器');
        return { ok: true, name: u.name || u.account || '' }; // 記「誰關掉開機自動開啟」用
      },
      async storageAllowed() {
        requireAnyPermission('storage.manage');
        if (!SERVER) throw Errors.invalid('瀏覽器試用版的資料存在這個瀏覽器裡，沒有資料夾可以選');
        return { ok: true };
      },
      browseFolders: async () => { requireAnyPermission('storage.manage'); throw Errors.invalid(LOCAL_ONLY); },
      createFolder: async () => { requireAnyPermission('storage.manage'); throw Errors.invalid(LOCAL_ONLY); },
      moveData: async () => { requireAnyPermission('storage.manage'); throw Errors.invalid(LOCAL_ONLY); },
      setBackupFolder: async () => { requireAnyPermission('storage.manage'); throw Errors.invalid(LOCAL_ONLY); },
    },
  };
}
