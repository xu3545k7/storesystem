/**
 * StorageService — localStorage 持久層（模擬資料表）
 *
 * 只負責「存取」，不做權限與流程判斷（那是 local-data-source.js 的工作）。
 * 每個 key 對應 db/schema.sql 中的一張資料表。
 *
 * 登入狀態存在 sessionStorage（每個分頁各自登入），方便同一台電腦開兩個視窗、
 * 用不同帳號測試即時通知。資料本身存在 localStorage，所有分頁共用。
 */
import { displayName } from '../../domain/constants.js';
import { normalizeRankPermissions, rankPermissionsFromRoles } from '../../domain/permissions.js';
import { addDaysDate, ANNOUNCE_DEFAULT_MAX } from '../../domain/announcements.js';
import { isExpired } from '../../domain/archives.js';
import { reservedByItem, reservedOf } from '../../core/inventory.js';
import { DEFAULT_ITEMS } from '../../domain/inventory.js';
import { DEFAULT_WAREHOUSES, DEFAULT_WAREHOUSE_ID } from '../../domain/warehouses.js';
import { ELECTRONIC_ARCHIVE } from '../../domain/archives.js';
import { DEFAULT_RANKS, DEFAULT_UNIT_TITLES, guessRankId, createOrg, orgNames } from '../../domain/org.js';
import { DEFAULT_WORKFLOWS, restockWorkflow, addQuotaGate, waitFieldFor } from '../../domain/workflows.js';
import { TIME_PREFIX } from '../../domain/conditions.js';
import { toMultiItem } from '../../domain/item-lines.js';
import { slotLabel } from '../../domain/assignees.js';
import { normalizeTerms } from '../../domain/terms.js';
import { nowISO } from '../../shared/time.js';
import { uid } from '../../shared/id.js';
import { buildSeedData, addUtilityOpeningStock } from './seed.js';

export const BACKUP_SCHEMA = 12;

/**
 * 資料檔（db.json／自動備份）→ { dump: 完整備份的格式, upgrades }；不是資料檔回 null
 * 資料檔長這樣：{ "srv.users": "[…]", "srv.records": "[…]", … }（值是 JSON 字串）
 */
export function storeDump(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.tables) return null;
  const usersKey = Object.keys(raw).find((k) => /^[\w-]*\.users$/.test(k));
  if (!usersKey) return null;
  const prefix = usersKey.slice(0, -'users'.length);
  const tables = {};
  let upgrades = null;
  for (const [k, v] of Object.entries(raw)) {
    if (!k.startsWith(prefix)) continue;
    let val;
    try { val = typeof v === 'string' ? JSON.parse(v) : v; } catch { throw new Error(`資料檔裡的「${k}」壞掉了，沒辦法還原`); }
    const name = k.slice(prefix.length);
    if (name === 'session') continue;
    if (name === 'upgrades') upgrades = val;
    else tables[name] = val;
  }
  return { dump: { app: 'wfproto', schema: BACKUP_SCHEMA, exportedAt: '', tables }, upgrades };
}

/** 還沒有倉庫時代的「管理人員」預設權限（舊資料沒存角色權限時用） */
const LEGACY_ROLE_PERMISSIONS = { staff: [], manager: ['record.view_all', 'report.export', 'inventory.view', 'inventory.manage', 'announcement.manage'] };
/** 這些「全部」權限改成在「🔐 資料權限」個別設定 */
const SCOPED_PERMISSIONS = ['record.view_all', 'inventory.view', 'inventory.manage'];
const clone = (o) => JSON.parse(JSON.stringify(o));
const uniq = (list) => [...new Set(list)];
/** 刪除是「軟刪除」（deleted = true，可以恢復）：一般讀取只回傳沒刪除的；getAll… 才包含已刪除的 */
const live = (list) => list.filter((x) => !x.deleted);
/** 照 ids 的順序排；沒列到的維持原本順序、放在後面 */
const reorder = (list, ids = []) => {
  const pos = new Map(ids.map((id, i) => [id, i]));
  const rank = (x, i) => (pos.has(x.id) ? pos.get(x.id) : ids.length + i);
  return list.map((x, i) => ({ x, k: rank(x, i) })).sort((a, b) => a.k - b.k).map((r) => r.x);
};

export function createStorageService(prefix = 'wfproto.v9.') {
  const KEYS = {
    records: `${prefix}records`,                 // records + record_history + record_watchers
    notifications: `${prefix}notifications`,     // notifications
    users: `${prefix}users`,                     // users
    rolePermissions: `${prefix}rolePermissions`, // （舊）role_permissions：只在升級時讀取
    rankPermissions: `${prefix}rankPermissions`, // rank_permissions：每個權限從哪一層以上開始有
    workflows: `${prefix}workflows`,             // workflows
    workflowTemplates: `${prefix}workflowTemplates`, // workflow_templates（📐 自己存的流程模板；內建的寫在程式裡）
    rotations: `${prefix}rotations`,             // assignment_rotations（輪流分派進度）
    archiveTargets: `${prefix}archiveTargets`,   // archive_targets（歸檔目標）
    sequences: `${prefix}sequences`,             // archive_sequences（歸檔流水號）
    units: `${prefix}units`,                     // units + unit_supervisors + unit_quotas + unit_titles
    ranks: `${prefix}ranks`,                     // ranks（層級表，由低到高）
    warehouses: `${prefix}warehouses`,           // warehouses（倉庫與誰能查看／管理）
    items: `${prefix}items`,                     // inventory_items（含目前庫存）
    movements: `${prefix}movements`,             // stock_movements（進出紀錄）
    announcements: `${prefix}announcements`,     // announcements（首頁公告）
    terms: `${prefix}terms`,                     // settings（系統用詞）
    settings: `${prefix}settings`,               // settings（其他系統設定：已刪除的資料保留幾天）
    passwordResets: `${prefix}passwordResets`,   // password_resets（忘記密碼的申請）
    signups: `${prefix}signups`,                 // signups（登入頁「申請帳號」，等系統管理員同意）
    permissionGrants: `${prefix}permissionGrants`, // permission_grants（臨時開給某個人的權限）
    delegations: `${prefix}delegations`,         // delegations（職務代理人：請假時誰代理）
    assets: `${prefix}assets`,                   // assets + asset_history（財產與保管人）
    assetChecks: `${prefix}assetChecks`,         // asset_checks（盤點）
    assetCategories: `${prefix}assetCategories`, // asset_categories（財產類別，可以自己新增）
    relations: `${prefix}relations`,             // relation_groups（🔗 資料關聯：哪些品項／財產是同一個東西）
    registers: `${prefix}registers`,             // registers（📒 登記表：自己設計欄位的紀錄表）
    registerRows: `${prefix}registerRows`,       // register_rows（登記表的每一列）
    files: `${prefix}files`,                     // files（📎 附件的資料：檔名、大小、誰上傳；檔案本身在 server/data/files/）
    drafts: `${prefix}drafts`,                   // drafts（📝 填到一半的申請單：一個人每個業務一張）
    todos: `${prefix}todos`,                     // todos（📌 每個人自己記的待辦）
    session: `${prefix}session`,                 // sessions（sessionStorage）
    upgrades: `${prefix}upgrades`,               // 已經做過的一次性升級（不在資料庫裡，部署時改用 migration）
  };

  const read = (key, fallback) => {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  };
  const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  const sessionStore = () => (typeof sessionStorage !== 'undefined' ? sessionStorage : localStorage);

  const svc = {
    init() {
      const required = [KEYS.records, KEYS.users, KEYS.workflows, KEYS.archiveTargets, KEYS.units, KEYS.items, KEYS.announcements];
      if (required.some((k) => !localStorage.getItem(k))) svc.resetData();
      // 升級：預設品項沒有圖片、或還是舊的示意圖（SVG）→ 換成目前的示意插圖；使用者上傳的照片（JPEG）不動
      const items = read(KEYS.items, []);
      let changed = false;
      items.forEach((i) => {
        const art = DEFAULT_ITEMS.find((d) => d.id === i.id)?.image;
        const isPlaceholder = i.image === undefined || String(i.image).startsWith('data:image/svg+xml');
        if (isPlaceholder && (art || i.image === undefined) && i.image !== (art || '')) {
          i.image = art || '';
          changed = true;
        }
      });
      if (changed) write(KEYS.items, items);
      svc.upgradeToWarehouses();
      svc.ensureElectronicArchive();
      svc.upgradePurposeField();
      svc.upgradeRanks();
      svc.upgradeRankPermissions();
      svc.upgradeTitleSlots();
      svc.upgradeOnce('inventory-view-head', svc.upgradeInventoryViewHead);
      svc.upgradeOnce('assets-seed', svc.upgradeAssetsSeed);
      svc.upgradeOnce('asset-categories', () => { if (!localStorage.getItem(KEYS.assetCategories)) write(KEYS.assetCategories, buildSeedData().assetCategories); });
      svc.upgradeOnce('confirm-step', svc.upgradeConfirmStep);
      svc.upgradeOnce('multi-item', svc.upgradeMultiItem);
      svc.upgradeOnce('quota-default-on', svc.upgradeQuotaDefaultOn);
      svc.upgradeOnce('report-view-head', svc.upgradeReportViewHead);
      svc.upgradeOnce('restock-workflow', svc.upgradeRestockWorkflow);
      svc.upgradeOnce('announce-expiry', svc.upgradeAnnounceExpiry);
      svc.upgradeOnce('quota-gate-in-flow', svc.upgradeQuotaGateInFlow);
      svc.upgradeOnce('time-rules-in-flow', svc.upgradeTimeRulesInFlow);
      svc.upgradeOnce('confirm-wait-date', svc.upgradeConfirmWait);
    },

    /**
     * 升級：📊 超量審核畫到流程圖上。以前超過單位上限時，送出時系統自己在最前面插一關「超量審核」（單位主管）；
     * 現在是流程圖上的「🔀 超過單位上限 → ✅ 超量審核」，走法一樣，看得到也改得到（例如改成直接駁回）
     */
    upgradeQuotaGateInFlow() {
      const list = read(KEYS.workflows, []);
      let changed = false;
      list.forEach((wf) => {
        if (wf.deleted || !addQuotaGate(wf)) return;
        wf.version = (Number(wf.version) || 1) + 1;
        changed = true;
      });
      if (changed) write(KEYS.workflows, list);
    },

    /**
     * 升級：⏱️ 時間規則改成流程圖上的條件。原本「擋下來」的規則 → 申請後面「🔀 那條規則 → 🚫 駁回」（送出時就擋，跟原本一樣）；
     * 「只提醒」的拿掉（流程要提醒就接 📣 通知或多一關審核）；時間設定（哪一天、同一個什麼）和 👥 每天至少幾筆留著
     */
    /**
     * 升級：⏳ 事情結束後才確認的（已銷假、已回來、已還車…）→ 等「結束日期」過了才請申請人按（以前一核准就請他按）
     *   只改流程設定（之後送出的單）；已經送出的照原本的走
     */
    upgradeConfirmWait() {
      const list = read(KEYS.workflows, []);
      let changed = false;
      list.forEach((wf) => {
        if (wf.deleted) return;
        let hit = false;
        (wf.stages || []).forEach((st) => (st.tasks || []).forEach((t) => {
          if (t.type !== 'CONFIRM' || t.wait_field) return;
          const f = waitFieldFor(t.action_text, wf.fields || []);
          if (f) { t.wait_field = f.key; hit = true; }
        }));
        if (hit) { wf.version = (Number(wf.version) || 1) + 1; changed = true; }
      });
      if (changed) write(KEYS.workflows, list);
    },

    upgradeTimeRulesInFlow() {
      const list = read(KEYS.workflows, []);
      const regs = read(KEYS.registers, []);
      const srcName = (src) => { const [k, id] = String(src).split(':'); return (k === 'reg' ? regs : list).find((x) => x.id === id)?.name || ''; };
      let changed = false;
      list.forEach((wf) => {
        const c = wf.conflict;
        if (!c || wf.deleted) return;
        const rules = Array.isArray(c.rules) ? c.rules : [{ id: 'r1', type: 'overlap', n: 1, mode: 'block' }]; // 舊的沒有 rules＝時間不能重疊
        const keep = rules.filter((r) => r.type === 'cover');
        const block = c.enabled ? rules.filter((r) => r.type !== 'cover' && r.mode !== 'warn' && (r.type !== 'cross' || r.source)) : [];
        const ids = new Set((wf.stages || []).flatMap((st) => (st.tasks || []).map((t) => t.id)));
        const stages = block.map((r, i) => {
          let id = `rj${i + 1}`;
          while (ids.has(id)) id = `${id}x`;
          ids.add(id);
          const cond = { field: TIME_PREFIX + r.type, op: 'hit' };
          if (r.n !== undefined) cond.n = r.n;
          if (r.per) cond.per = r.per;
          if (r.source) { cond.source = r.source; const name = srcName(r.source); if (name) cond.name = name; }
          return { when: [cond], tasks: [{ id, type: 'REJECT', label: '駁回' }] };
        });
        if (!stages.length && keep.length === rules.length && Array.isArray(c.rules)) return;
        wf.conflict = { ...c, rules: keep };
        changed = true;
        if (!stages.length) return;
        wf.stages = [...stages, ...(wf.stages || [])];
        wf.version = (Number(wf.version) || 1) + 1;
      });
      if (changed) write(KEYS.workflows, list);
    },

    /**
     * 升級：公告會過期。舊的公告沒有過期日 → 從今天起顯示預設的最長天數（90 天），不會一升級就不見
     */
    upgradeAnnounceExpiry() {
      const list = read(KEYS.announcements, []);
      let changed = false;
      list.forEach((a) => { if (!a.expiresAt && !a.deleted) { a.expiresAt = addDaysDate(ANNOUNCE_DEFAULT_MAX); changed = true; } });
      if (changed) write(KEYS.announcements, list);
    },

    /**
     * 升級：加上「🛒 補貨申請」業務（還沒有任何補貨業務、而且有倉庫時）。
     * 之後管理員停用或刪除也不會再加回來（upgradeOnce）
     */
    upgradeRestockWorkflow() {
      const list = read(KEYS.workflows, []);
      const warehouses = read(KEYS.warehouses, []).filter((w) => w.active !== false && !w.deleted);
      if (!warehouses.length || list.some((w) => w.inventory?.direction === 'in' || w.id === 'restock_req')) return;
      const used = new Set(list.map((w) => w.prefix));
      const prefix = ['RS', 'PR', 'RQ', 'BH', 'RSQ'].find((p) => !used.has(p)) || 'RSX';
      const targets = read(KEYS.archiveTargets, []).filter((t) => t.active !== false && !t.deleted);
      const target = targets.find((t) => t.id === 'at_wh') || targets[0];
      list.push(restockWorkflow({ warehouses, prefix, archiveTargetId: target?.id || 'at_ea' }));
      write(KEYS.workflows, list);
    },

    /**
     * 升級：領用一律「一張單可以領好幾樣」。品項欄位還是下拉選單（一張一樣）的流程改成品項清單，原本的數量欄位併進去。
     * 已送出、進行中的單照舊（依送出當時的流程快照）；本月已領也照各張單自己的快照算。
     */
    /**
     * 升級：領用（庫存連動）的業務一律開「數量管控」。沒替單位設上限就是不限，所以開了不會擋任何人；
     * 之後管理員自己關掉也不會再被打開（upgradeOnce）
     */
    upgradeQuotaDefaultOn() {
      const list = read(KEYS.workflows, []);
      let changed = false;
      list.forEach((wf) => {
        const inv = wf.inventory;
        if (!inv?.enabled || inv.direction === 'in' || !inv.item_field || wf.quota?.enabled) return; // 🛒 補貨不算額度
        const itemF = (wf.fields || []).find((f) => f.key === (wf.quota?.item_field || inv.item_field));
        if (!itemF) return;
        wf.quota = { ...(wf.quota || {}), enabled: true, item_field: itemF.key, qty_field: itemF.type === 'itemlist' ? '' : (wf.quota?.qty_field || inv.qty_field || '') };
        wf.version = (Number(wf.version) || 1) + 1;
        changed = true;
      });
      if (changed) write(KEYS.workflows, list);
    },

    upgradeMultiItem() {
      const list = read(KEYS.workflows, []);
      let changed = false;
      list.forEach((wf) => {
        if (!toMultiItem(wf)) return;
        wf.version = (Number(wf.version) || 1) + 1;
        changed = true;
      });
      if (changed) write(KEYS.workflows, list);
    },

    /**
     * 升級：新的步驟類型「👍 確認」。
     * 舊流程裡「申請人自己按完成、和扣庫存同時進行」的處理步驟（例如「確認已領取」），其實就是確認有沒有領到：
     *   改成「確認」步驟，並移到扣庫存那一步的下一個階段（東西發出去之後才確認）。
     * 進行中的單照舊（依送出當時的流程快照），新送出的單才用新的。
     */
    upgradeConfirmStep() {
      const list = read(KEYS.workflows, []);
      let changed = false;
      list.forEach((wf) => {
        const deductId = wf.inventory?.enabled ? wf.inventory.deduct_task_id : '';
        const si = (wf.stages || []).findIndex((s) => s.tasks.some((t) => t.id === deductId));
        if (si < 0) return;
        const pickups = wf.stages[si].tasks.filter((t) => t.type === 'EXECUTE' && t.id !== deductId
          && (t.assignees || []).length === 1 && t.assignees[0] === 'applicant');
        if (!pickups.length) return;
        wf.stages[si].tasks = wf.stages[si].tasks.filter((t) => !pickups.includes(t));
        const confirms = pickups.map(({ require_note, ...t }) => ({
          ...t, type: 'CONFIRM',
          label: t.label === '確認已領取' ? '確認已領到' : t.label,
          action_text: !t.action_text || t.action_text === '確認已領取' ? '已領到' : t.action_text,
          mode: t.mode === 'round_robin' ? 'round_robin' : 'any', problem_notify: [], notify_assignee: true,
        }));
        wf.stages.splice(si + 1, 0, { tasks: confirms });
        wf.version = (Number(wf.version) || 1) + 1;
        changed = true;
      });
      if (changed) write(KEYS.workflows, list);
    },

    /**
     * 升級：角色權限 → 層級權限。每個權限取原本有這個權限的人裡最低的層級當門檻，
     * 所以原本有的人照樣有；之後「管理人員」角色不再用（只分系統管理員與一般帳號）
     */
    upgradeRankPermissions() {
      if (localStorage.getItem(KEYS.rankPermissions)) return false;
      const users = read(KEYS.users, []);
      const org = createOrg({ ranks: read(KEYS.ranks, []), units: read(KEYS.units, []) });
      const rolePerms = read(KEYS.rolePermissions, null) || clone(LEGACY_ROLE_PERMISSIONS);
      write(KEYS.rankPermissions, rankPermissionsFromRoles(rolePerms, users, org));
      users.forEach((u) => { if (u.role === 'manager') u.role = 'staff'; });
      write(KEYS.users, users);
      return true;
    },

    /** 一次性的升級：做過就記下來，之後管理員自己改回去也不會再被改 */
    upgradeOnce(name, fn) {
      const done = read(KEYS.upgrades, []);
      if (done.includes(name)) return false;
      fn();
      write(KEYS.upgrades, [...done, name]);
      return true;
    },

    /** 升級：加入財產保管（舊資料還沒有財產 → 放入範例財產；保管人不在了就不放） */
    upgradeAssetsSeed() {
      if (localStorage.getItem(KEYS.assets)) return;
      const users = read(KEYS.users, []);
      const alive = (id) => users.find((u) => u.id === id && !u.deleted);
      write(KEYS.assets, buildSeedData().assets.filter((a) => alive(a.custodianId)).map((a) => ({ ...a, unitId: alive(a.custodianId).unitId || '' })));
      write(KEYS.assetChecks, []);
    },

    /** 升級：「查看庫存」預設給主管以上（原本只有系統管理員）；已經有人設定過就不動 */
    /** 升級：新的「📊 看全部報表」權限，預設主管以上（跟「查看庫存」一樣）；之後管理員改掉不會再被改回來 */
    upgradeReportViewHead() {
      const map = read(KEYS.rankPermissions, null);
      if (!map || map['report.view'] || !read(KEYS.ranks, []).some((r) => r.id === 'rk_head')) return;
      write(KEYS.rankPermissions, { ...map, 'report.view': 'rk_head' });
    },

    upgradeInventoryViewHead() {
      const map = read(KEYS.rankPermissions, null);
      if (!map || map['inventory.view'] || !read(KEYS.ranks, []).some((r) => r.id === 'rk_head')) return;
      write(KEYS.rankPermissions, { ...map, 'inventory.view': 'rk_head' });
    },

    /**
     * 升級：設定裡的「職稱「X」」（所有單位）→「某單位X」——只有一個單位有這個職稱時才換，
     * 好幾個單位都有同名職稱的就保留原樣（畫面會標「所有單位」，可以自己改）
     */
    upgradeTitleSlots() {
      const units = read(KEYS.units, []);
      const toPos = (slot) => {
        if (!String(slot).startsWith('title:')) return slot;
        const title = String(slot).slice(6);
        const owners = units.filter((u) => (u.titles || []).some((t) => t.title === title));
        return owners.length === 1 ? `pos:${owners[0].id}:${title}` : slot;
      };
      const fix = (list) => (Array.isArray(list) ? list.map(toPos) : list);
      let changed = false;
      const mark = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) changed = true; return b; };
      const workflows = read(KEYS.workflows, []).map((w) => ({
        ...w,
        start_by: mark(w.start_by, fix(w.start_by)), viewers: mark(w.viewers, fix(w.viewers)),
        archive: w.archive ? { ...w.archive, notify: mark(w.archive.notify, fix(w.archive.notify)) } : w.archive,
        stages: (w.stages || []).map((st) => ({ ...st, tasks: st.tasks.map((t) => ({
          ...t,
          ...(t.assignees ? { assignees: mark(t.assignees, fix(t.assignees)) } : {}),
          ...(t.targets ? { targets: mark(t.targets, fix(t.targets)) } : {}),
        })) })),
      }));
      const warehouses = read(KEYS.warehouses, []).map((w) => ({ ...w, managers: mark(w.managers, fix(w.managers)), viewers: mark(w.viewers, fix(w.viewers)) }));
      if (!changed) return false;
      write(KEYS.workflows, workflows);
      write(KEYS.warehouses, warehouses);
      return true;
    },

    /* ---------- rank_permissions：權限綁層級 ---------- */
    getRankPermissions() { return normalizeRankPermissions(read(KEYS.rankPermissions, {}), read(KEYS.ranks, []).map((r) => r.id)); },
    saveRankPermissions(map) { write(KEYS.rankPermissions, normalizeRankPermissions(map, read(KEYS.ranks, []).map((r) => r.id))); },

    /**
     * 升級：還沒有層級的舊資料 → 建立預設層級；每個單位補上職稱清單
     * （預設單位用預設職稱，其他依單位成員現有的職稱猜層級：主任／…長 → 主管、組長 → 組長、其他 → 基層）
     */
    upgradeRanks() {
      if (localStorage.getItem(KEYS.ranks)) return false;
      const users = read(KEYS.users, []);
      const units = read(KEYS.units, []);
      units.forEach((u) => {
        if (Array.isArray(u.titles)) return;
        const titles = (DEFAULT_UNIT_TITLES[u.id] || []).map((t) => ({ ...t }));
        users.filter((x) => x.unitId === u.id && x.title && !titles.some((t) => t.title === x.title))
          .forEach((x) => titles.push({ title: x.title, rankId: guessRankId(x.title) }));
        u.titles = titles;
      });
      write(KEYS.units, units);
      write(KEYS.ranks, DEFAULT_RANKS.map((r) => ({ ...r })));
      return true;
    },

    /* ---------- ranks：層級表 ---------- */
    getRanks() { return read(KEYS.ranks, []); },
    saveRanks(list) { write(KEYS.ranks, list); },

    /**
     * 升級：倉儲領貨的「用途 / 單位」→「用途」（單位改成依帳號自動帶入）、改選填，
     * 超過單位上限時當需求說明（必填）。只處理還沒設定 reason_field 的舊配方，跑過一次就不會再改
     */
    upgradePurposeField() {
      const list = read(KEYS.workflows, []);
      const wf = list.find((w) => w.id === 'warehouse_req');
      if (!wf || !wf.quota || 'reason_field' in wf.quota) return false;
      const f = wf.fields.find((x) => x.key === 'purpose' && x.type === 'textarea');
      if (f) {
        if (f.label === '用途 / 單位') f.label = '用途';
        f.required = false;
        if (f.placeholder === '例：3樓 A 區照護站每週補貨') f.placeholder = '例：每週補貨、新住民入住';
      }
      wf.quota.reason_field = f ? 'purpose' : '';
      wf.version = (wf.version ?? 1) + 1;
      wf.updatedAt = nowISO();
      write(KEYS.workflows, list);
      return true;
    },

    /** 升級：加入內建的「💾 電子歸檔」（只做電子歸檔，新流程預設用它）；代碼 EA 已被用掉就不加 */
    ensureElectronicArchive() {
      const list = read(KEYS.archiveTargets, []);
      if (list.some((t) => t.id === ELECTRONIC_ARCHIVE.id || t.code === ELECTRONIC_ARCHIVE.code)) return false;
      write(KEYS.archiveTargets, [{ ...ELECTRONIC_ARCHIVE }, ...list]);
      return true;
    },

    /**
     * 升級：還沒有倉庫的舊資料
     *   - 建立預設倉庫（醫療庫存、水電庫存）；原本的品項與流程都歸到「醫療庫存」
     *   - 加入水電庫存的預設品項（期初進貨）與「水電材料領用」業務
     *   - 角色的「全部單據／全部庫存」權限改成個別設定：原本有權限的人照樣看得到原本的資料
     * @returns {boolean} 是否有升級
     */
    upgradeToWarehouses() {
      if (localStorage.getItem(KEYS.warehouses)) return false;
      const warehouses = clone(DEFAULT_WAREHOUSES);
      const med = warehouses.find((w) => w.id === DEFAULT_WAREHOUSE_ID);
      const users = read(KEYS.users, []);
      const perms = read(KEYS.rolePermissions, null) || clone(LEGACY_ROLE_PERMISSIONS);
      const workflows = read(KEYS.workflows, []);
      const items = read(KEYS.items, []);
      const movements = read(KEYS.movements, []);
      const records = read(KEYS.records, []);

      items.forEach((i) => { i.warehouseId ||= DEFAULT_WAREHOUSE_ID; });
      workflows.forEach((w) => {
        w.viewers ||= [];
        if (w.inventory?.enabled && !w.inventory.warehouse_id) w.inventory.warehouse_id = DEFAULT_WAREHOUSE_ID;
      });
      records.forEach((r) => {
        const inv = r.snapshot?.inventory;
        if (!inv?.enabled) return;
        inv.warehouse_id ||= DEFAULT_WAREHOUSE_ID;
        r.warehouseId ||= inv.warehouse_id;
        r.warehouseName ||= med.name;
        r.warehouseManagers ||= [];
      });
      // 角色的「全部」權限 → 原本的倉庫、原本的業務個別開放給這些人
      Object.keys(perms).filter((role) => role !== 'admin').forEach((role) => {
        const list = perms[role] || [];
        const members = users.filter((u) => u.role === role && u.active).map((u) => `user:${u.id}`);
        if (list.includes('inventory.manage')) med.managers = uniq([...med.managers, ...members]);
        else if (list.includes('inventory.view')) med.viewers = uniq([...med.viewers, ...members]);
        if (list.includes('record.view_all')) workflows.forEach((w) => { w.viewers = uniq([...w.viewers, ...members]); });
        perms[role] = list.filter((k) => !SCOPED_PERMISSIONS.includes(k));
      });
      // 水電庫存與水電材料領用（品項 id、單號前綴都沒被用過才加）
      DEFAULT_ITEMS.filter((d) => d.warehouseId !== DEFAULT_WAREHOUSE_ID && !items.some((i) => i.id === d.id))
        .forEach((d) => items.push({ ...d, stock: 0 }));
      addUtilityOpeningStock({ items, movements, actor: { id: '', name: '系統（期初庫存）' }, time: nowISO() });
      const um = DEFAULT_WORKFLOWS.find((w) => w.id === 'utility_material');
      if (um && !workflows.some((w) => w.id === um.id || w.prefix === um.prefix)) {
        workflows.push(Object.assign(clone(um), { viewers: [], createdAt: nowISO(), updatedAt: nowISO() }));
      }

      write(KEYS.items, items);
      write(KEYS.movements, movements);
      write(KEYS.workflows, workflows);
      write(KEYS.records, records);
      write(KEYS.rolePermissions, perms);
      write(KEYS.warehouses, warehouses);
      return true;
    },

    /* ---------- warehouses：倉庫 ---------- */
    getWarehouses() { return live(read(KEYS.warehouses, [])); },
    getAllWarehouses() { return read(KEYS.warehouses, []); },
    saveWarehouse(wh) {
      const list = read(KEYS.warehouses, []);
      const idx = list.findIndex((w) => w.id === wh.id);
      if (idx >= 0) list[idx] = wh; else list.push(wh);
      write(KEYS.warehouses, list);
      return wh;
    },

    resetData() {
      const seed = buildSeedData();
      write(KEYS.workflows, seed.workflows);
      write(KEYS.records, seed.records);
      write(KEYS.notifications, seed.notifications);
      write(KEYS.users, seed.users);
      write(KEYS.rankPermissions, seed.rankPermissions);
      write(KEYS.rotations, seed.rotations);
      write(KEYS.archiveTargets, seed.archiveTargets);
      write(KEYS.workflowTemplates, []);
      write(KEYS.sequences, seed.sequences);
      write(KEYS.units, seed.units);
      write(KEYS.ranks, seed.ranks);
      write(KEYS.warehouses, seed.warehouses);
      write(KEYS.items, seed.items);
      write(KEYS.movements, seed.movements);
      write(KEYS.announcements, seed.announcements);
      write(KEYS.passwordResets, []);
      write(KEYS.signups, []);
      write(KEYS.permissionGrants, []);
      write(KEYS.delegations, []);
      write(KEYS.assets, seed.assets);
      write(KEYS.assetChecks, seed.assetChecks);
      write(KEYS.assetCategories, seed.assetCategories);
      write(KEYS.settings, {});
      write(KEYS.relations, { groups: [], dismissed: [] });
      write(KEYS.registers, []);
      write(KEYS.registerRows, []);
      write(KEYS.files, []);
      write(KEYS.todos, []);
    },

    /**
     * 正式開始（全新的正式後端第一次啟動）：沒有假資料
     *   留下：層級、權限門檻、單位與職稱（不含主管、領用上限）、財產類別、預設的「電子歸檔」
     *   清空：人員（只剩 admin）、流程（用內建模板建）、單據、倉庫、品項、財產、公告…
     * @param {object} admin 唯一的系統管理員（密碼已雜湊）
     */
    cleanData(admin) {
      const seed = buildSeedData();
      write(KEYS.users, [admin]);
      write(KEYS.units, seed.units.map((u) => ({ ...u, supervisors: [], quotas: [] })));
      write(KEYS.ranks, seed.ranks);
      write(KEYS.rankPermissions, seed.rankPermissions);
      write(KEYS.assetCategories, seed.assetCategories);
      [KEYS.workflows, KEYS.records, KEYS.notifications, KEYS.archiveTargets, KEYS.workflowTemplates, KEYS.warehouses, KEYS.items, KEYS.movements,
        KEYS.announcements, KEYS.passwordResets, KEYS.signups, KEYS.permissionGrants, KEYS.delegations, KEYS.assets, KEYS.assetChecks, KEYS.drafts, KEYS.todos].forEach((k) => write(k, []));
      write(KEYS.rotations, {});
      write(KEYS.sequences, {});
      write(KEYS.settings, { setupPending: true }); // 管理員第一次登入：帶他匯入人員、領物
      write(KEYS.relations, { groups: [], dismissed: [] });
      write(KEYS.registers, []);
      write(KEYS.registerRows, []);
      write(KEYS.files, []);
      svc.ensureElectronicArchive();
    },

    /**
     * 永久刪除：把符合條件的資料列真的拿掉（只給「已刪除」的資料用；單據、進出紀錄裡的名字是存副本，不受影響）
     * @param {string} table KEYS 的名稱（陣列型的資料表）
     * @returns {number} 拿掉幾筆
     */
    removeWhere(table, pred) {
      const key = KEYS[table];
      if (!key) throw new Error(`unknown table ${table}`);
      const list = read(key, []);
      const keep = list.filter((x) => !pred(x));
      if (keep.length !== list.length) write(key, keep);
      return list.length - keep.length;
    },

    /* ---------- 其他系統設定 ---------- */
    getSettings() { return read(KEYS.settings, {}); },
    /** 🔗 資料關聯：{ groups: [{ id, kind, name, members }], dismissed: ['a|b'] } */
    getRelations() { const v = read(KEYS.relations, {}); return { groups: Array.isArray(v.groups) ? v.groups : [], dismissed: Array.isArray(v.dismissed) ? v.dismissed : [] }; },
    saveRelations(v) { write(KEYS.relations, v); },
    /* ---------- 📒 登記表 ---------- */
    getRegisters() { return live(read(KEYS.registers, [])); },
    getAllRegisters() { return read(KEYS.registers, []); },
    saveRegister(r) {
      const list = read(KEYS.registers, []);
      const idx = list.findIndex((x) => x.id === r.id);
      if (idx >= 0) list[idx] = r; else list.push(r);
      write(KEYS.registers, list);
      return r;
    },
    getRegisterRows() { return read(KEYS.registerRows, []); },
    saveRegisterRow(row) {
      const list = read(KEYS.registerRows, []);
      const idx = list.findIndex((x) => x.id === row.id);
      if (idx >= 0) list[idx] = row; else list.push(row);
      write(KEYS.registerRows, list);
      return row;
    },
    /* ---------- 📎 附件（只有檔名等資料；原型才把小檔案的內容一起放這裡） ---------- */
    getFiles() { return read(KEYS.files, []); },
    findFile(id) { return read(KEYS.files, []).find((x) => x.id === id) || null; },
    saveFile(meta) {
      const list = read(KEYS.files, []);
      const idx = list.findIndex((x) => x.id === meta.id);
      if (idx >= 0) list[idx] = meta; else list.push(meta);
      write(KEYS.files, list);
      return meta;
    },
    saveSettings(map) { write(KEYS.settings, map); },

    /* ---------- settings：系統用詞（只存改過的） ---------- */
    getTerms() { return read(KEYS.terms, {}); },
    saveTerms(map) { write(KEYS.terms, map); },

    /* ---------- announcements：首頁公告 ---------- */
    getAnnouncements() { return live(read(KEYS.announcements, [])); },
    getAllAnnouncements() { return read(KEYS.announcements, []); },
    saveAnnouncement(a) {
      const list = read(KEYS.announcements, []);
      const idx = list.findIndex((x) => x.id === a.id);
      if (idx >= 0) list[idx] = a; else list.push(a);
      write(KEYS.announcements, list);
      return a;
    },

    /* ---------- inventory_items / stock_movements：庫存 ---------- */
    getItems() { return live(read(KEYS.items, [])); },
    getAllItems() { return read(KEYS.items, []); },
    saveItem(item) {
      const list = read(KEYS.items, []);
      const idx = list.findIndex((i) => i.id === item.id);
      if (idx >= 0) list[idx] = item; else list.push(item);
      write(KEYS.items, list);
      return item;
    },
    getMovements() { return read(KEYS.movements, []); },
    saveMovements(list) { write(KEYS.movements, list); },
    /** 寫入進出紀錄並更新品項數量（相當於後端同一個交易） */
    addMovements(list) {
      if (!list?.length) return [];
      const items = read(KEYS.items, []);
      const movements = read(KEYS.movements, []);
      const saved = list.map((m) => {
        const item = items.find((i) => i.id === m.itemId);
        item.stock = m.balanceAfter;
        const row = { id: uid(), createdAt: m.time || nowISO(), date: '', supplier: '', note: '', recordId: '', ...m };
        delete row.time;
        movements.push(row);
        return row;
      });
      write(KEYS.items, items);
      write(KEYS.movements, movements);
      return saved;
    },

    /* ---------- units：單位與領用上限 ---------- */
    getUnits() { return read(KEYS.units, []); },
    saveUnit(unit) {
      const list = read(KEYS.units, []);
      const idx = list.findIndex((u) => u.id === unit.id);
      if (idx >= 0) list[idx] = unit; else list.push(unit);
      write(KEYS.units, list);
      return unit;
    },
    /** 改單位的顯示順序（ids 照新順序；沒列到的照原本順序排在後面） */
    reorderUnits(ids) { write(KEYS.units, reorder(read(KEYS.units, []), ids)); },

    /* ---------- archive_targets：歸檔目標 ---------- */
    getArchiveTargets() { return live(read(KEYS.archiveTargets, [])); },
    getAllArchiveTargets() { return read(KEYS.archiveTargets, []); },
    saveArchiveTarget(target) {
      const list = read(KEYS.archiveTargets, []);
      const idx = list.findIndex((t) => t.id === target.id);
      if (idx >= 0) list[idx] = target; else list.push(target);
      write(KEYS.archiveTargets, list);
      return target;
    },

    /* ---------- workflow_templates：📐 流程模板（自己存的） ---------- */
    getWorkflowTemplates() { return live(read(KEYS.workflowTemplates, [])); },
    getAllWorkflowTemplates() { return read(KEYS.workflowTemplates, []); },
    saveWorkflowTemplate(tpl) {
      const list = read(KEYS.workflowTemplates, []);
      const idx = list.findIndex((t) => t.id === tpl.id);
      if (idx >= 0) list[idx] = tpl; else list.push(tpl);
      write(KEYS.workflowTemplates, list);
      return tpl;
    },

    /* ---------- archive_sequences：歸檔流水號 ---------- */
    getSequences() { return read(KEYS.sequences, {}); },
    saveSequences(changes) {
      if (!changes || !Object.keys(changes).length) return;
      write(KEYS.sequences, { ...read(KEYS.sequences, {}), ...changes });
    },

    /* ---------- assignment_rotations：輪流分派「上一次給誰」 ---------- */
    getRotations() { return read(KEYS.rotations, {}); },
    saveRotations(changes) {
      if (!Object.keys(changes).length) return;
      write(KEYS.rotations, { ...read(KEYS.rotations, {}), ...changes });
    },

    /** 其他分頁改了資料時通知（storage 事件只會在「其他」分頁觸發） */
    onExternalChange(callback) {
      const handler = (e) => {
        if (e.storageArea === localStorage && (!e.key || e.key.startsWith(prefix))) callback();
      };
      window.addEventListener('storage', handler);
      return () => window.removeEventListener('storage', handler);
    },

    /* ---------- workflows ---------- */
    getWorkflows() { return live(read(KEYS.workflows, [])); },
    getAllWorkflows() { return read(KEYS.workflows, []); },
    saveWorkflow(wf) {
      const list = read(KEYS.workflows, []);
      const idx = list.findIndex((w) => w.id === wf.id);
      if (idx >= 0) list[idx] = wf; else list.push(wf);
      write(KEYS.workflows, list);
      return wf;
    },

    /* ---------- records ---------- */
    getRecords() {
      return read(KEYS.records, []).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    },
    getRecord(id) {
      return read(KEYS.records, []).find((r) => r.id === id) || null;
    },
    saveRecord(record) {
      const list = read(KEYS.records, []);
      const idx = list.findIndex((r) => r.id === record.id);
      if (idx >= 0) list[idx] = record; else list.push(record);
      write(KEYS.records, list);
      return record;
    },
    /** 產生單號（正式環境改用 record_sequences 資料表，避免併發重號） */
    nextRecordId(prefixCode, day) {
      const head = `${prefixCode}-${day}-`;
      const max = read(KEYS.records, [])
        .filter((r) => r.id.startsWith(head))
        .reduce((m, r) => Math.max(m, parseInt(r.id.slice(head.length), 10) || 0), 0);
      return `${head}${String(max + 1).padStart(3, '0')}`;
    },

    /* ---------- notifications ---------- */
    getNotifications(userId) {
      return read(KEYS.notifications, [])
        .filter((n) => n.userId === userId)
        .sort((a, b) => new Date(b.time) - new Date(a.time));
    },
    addNotifications(items) {
      if (!items.length) return;
      const list = read(KEYS.notifications, []);
      items.forEach((n) => list.push({ id: uid(), time: nowISO(), read: false, ...n }));
      write(KEYS.notifications, list);
    },
    markNotificationsRead(userId, ids = null) {
      const list = read(KEYS.notifications, []);
      list.forEach((n) => { if (n.userId === userId && (!ids || ids.includes(n.id))) n.read = true; });
      write(KEYS.notifications, list);
    },

    /* ---------- users（含密碼，僅本層與 local-data-source 可見） ---------- */
    getUsers() { return read(KEYS.users, []); },
    saveUsers(list) { write(KEYS.users, list); },
    /** 改人員的顯示順序（組織圖拖曳；ids 照新順序，沒列到的照原本順序排在後面） */
    reorderUsers(ids) { write(KEYS.users, reorder(read(KEYS.users, []), ids)); },
    getPasswordResets() { return read(KEYS.passwordResets, []); },
    getSignups() { return read(KEYS.signups, []); },
    /* ---------- assets：財產（軟刪除：getAssets 不含已刪除） ---------- */
    getAssets() { return live(read(KEYS.assets, [])); },
    getAllAssets() { return read(KEYS.assets, []); },
    saveAsset(a) {
      const list = read(KEYS.assets, []);
      const idx = list.findIndex((x) => x.id === a.id);
      if (idx >= 0) list[idx] = a; else list.push(a);
      write(KEYS.assets, list);
      return a;
    },
    getAssetCategories() { return live(read(KEYS.assetCategories, [])); },
    getAllAssetCategories() { return read(KEYS.assetCategories, []); },
    saveAssetCategory(c) {
      const list = read(KEYS.assetCategories, []);
      const idx = list.findIndex((x) => x.code === c.code);
      if (idx >= 0) list[idx] = c; else list.push(c);
      write(KEYS.assetCategories, list);
      return c;
    },
    getAssetChecks() { return read(KEYS.assetChecks, []); },
    saveAssetChecks(list) { write(KEYS.assetChecks, list); },
    savePasswordResets(list) { write(KEYS.passwordResets, list); },
    saveSignups(list) { write(KEYS.signups, list); },
    /* ---------- permission_grants：臨時開給某個人的權限（到期、收回的也留著當紀錄） ---------- */
    getPermissionGrants() { return read(KEYS.permissionGrants, []); },
    savePermissionGrants(list) { write(KEYS.permissionGrants, list); },
    /* ---------- delegations：職務代理人（結束、取消的也留著當紀錄） ---------- */
    getDelegations() { return read(KEYS.delegations, []); },
    /* ---------- drafts：📝 申請單草稿（送出後刪掉） ---------- */
    getDrafts() { return read(KEYS.drafts, []); },
    saveDrafts(list) { write(KEYS.drafts, list); },
    /* ---------- todos：📌 每個人自己記的待辦 ---------- */
    getTodos() { return read(KEYS.todos, []); },
    saveTodos(list) { write(KEYS.todos, list); },
    saveDelegations(list) { write(KEYS.delegations, list); },


    /* ---------- notifications 維護 ---------- */
    /** 刪除 N 天前的已讀通知，回傳刪除筆數 */
    purgeNotifications(olderThanDays) {
      const cutoff = Date.now() - olderThanDays * 86400000;
      const list = read(KEYS.notifications, []);
      const keep = list.filter((n) => !n.read || new Date(n.time).getTime() >= cutoff);
      write(KEYS.notifications, keep);
      return list.length - keep.length;
    },

    /* ---------- 資料庫管理：統計、資料表、備份還原 ---------- */
    stats() {
      const records = read(KEYS.records, []);
      const notifications = read(KEYS.notifications, []);
      const bytes = Object.values(KEYS).reduce((sum, k) => sum + ((localStorage.getItem(k) || '').length * 2), 0);
      const count = (status) => records.filter((r) => r.status === status).length;
      return {
        records: records.length,
        active: count('PENDING') + count('IN_PROGRESS'),
        completed: count('COMPLETED'),
        rejected: count('REJECTED'),
        withdrawn: count('WITHDRAWN'),
        voided: count('VOIDED'),
        archived: records.filter((r) => r.archive).length,
        overQuota: records.filter((r) => r.quota?.over).length,
        overQuotaPending: records.filter((r) => r.quota?.decision === 'pending').length,
        units: read(KEYS.units, []).length,
        items: read(KEYS.items, []).length,
        warehouses: read(KEYS.warehouses, []).length,
        lowStock: (() => {
          const reserved = reservedByItem(records);
          return read(KEYS.items, []).filter((i) => {
            const available = i.stock - reservedOf(reserved, i);
            return i.active && (available <= 0 || (i.safety_stock && available < i.safety_stock));
          }).length;
        })(),
        movements: read(KEYS.movements, []).length,
        announcements: read(KEYS.announcements, []).length,
        expired: records.filter((r) => isExpired(r.archive)).length,
        history: records.reduce((n, r) => n + r.history.length, 0),
        notifications: notifications.length,
        unreadNotifications: notifications.filter((n) => !n.read).length,
        users: read(KEYS.users, []).length,
        workflows: read(KEYS.workflows, []).length,
        archiveTargets: read(KEYS.archiveTargets, []).length,
        storageBytes: bytes,
        storageLimitBytes: 5 * 1024 * 1024, // 多數瀏覽器 localStorage 上限約 5 MB
      };
    },

    /** 資料表內容（帳號不含密碼） */
    tableRows(table) {
      const users = read(KEYS.users, []);
      const nameOf = (id) => users.find((u) => u.id === id)?.name || id;
      switch (table) {
        case 'records': return read(KEYS.records, []).map((r) => ({ ...r, workflowName: r.snapshot?.name || '', archiveNo: r.archive?.archiveNo || '' }));
        case 'history': return read(KEYS.records, []).flatMap((r) => r.history.map((h, i) => ({ recordId: r.id, seq: i + 1, ...h })));
        case 'users': return users.map(({ password, ...u }) => u);
        case 'workflows': return read(KEYS.workflows, []);
        case 'workflow_templates': return read(KEYS.workflowTemplates, []).map((t) => ({
          ...t, stageCount: (t.flow?.stages || []).length, fieldCount: (t.flow?.fields || []).length,
        }));
        case 'notifications': return read(KEYS.notifications, []).map((n) => ({ ...n, userName: nameOf(n.userId) }));
        case 'archive_targets': return read(KEYS.archiveTargets, []);
        case 'rotations': return Object.entries(read(KEYS.rotations, {})).map(([key, userId]) => ({ key, userId, userName: nameOf(userId) }));
        case 'sequences': return Object.entries(read(KEYS.sequences, {})).map(([key, last]) => ({ key, last }));
        case 'ranks': return read(KEYS.ranks, []).map((r, i) => ({ ...r, level: i + 1 }));
        case 'units': return read(KEYS.units, []).map((u) => ({
          ...u, supervisorNames: u.supervisors.map(nameOf).join('、'),
          titleList: (u.titles || []).map((t) => `${t.title}（${read(KEYS.ranks, []).find((r) => r.id === t.rankId)?.name || '?'}）`).join('、'),
          members: users.filter((x) => x.unitId === u.id).length, quotaCount: u.quotas.length,
        }));
        case 'announcements': return read(KEYS.announcements, []);
        case 'warehouses': {
          const names = {
            ...Object.fromEntries(users.map((u) => [u.id, displayName(u)])),
            ...orgNames(createOrg({ ranks: read(KEYS.ranks, []), units: read(KEYS.units, []) })),
          };
          return read(KEYS.warehouses, []).map((w) => ({
            ...w, managerNames: w.managers.map((s) => slotLabel(s, names)).join('、'), viewerNames: w.viewers.map((s) => slotLabel(s, names)).join('、'),
            itemCount: read(KEYS.items, []).filter((i) => (i.warehouseId || DEFAULT_WAREHOUSE_ID) === w.id).length,
          }));
        }
        case 'inventory_items': {
          const whs = read(KEYS.warehouses, []);
          return read(KEYS.items, []).map((i) => ({ ...i, warehouseName: whs.find((w) => w.id === (i.warehouseId || DEFAULT_WAREHOUSE_ID))?.name || '' }));
        }
        case 'stock_movements': return read(KEYS.movements, []);
        case 'quota_exceptions': return read(KEYS.records, []).filter((r) => r.quota?.over).map((r) => ({
          recordId: r.id, createdAt: r.createdAt, applicantName: r.applicantName, unitName: r.unitName,
          item: r.quota.item, qty: r.quota.qty, perRequest: r.quota.perRequest, monthly: r.quota.monthly,
          usedBefore: r.quota.usedBefore, overBy: r.quota.overBy, reasons: r.quota.reasons.join('；'),
          reason: r.quota.reason, decision: r.quota.decision, decidedBy: r.quota.decidedBy || '',
          decidedAt: r.quota.decidedAt || '', decisionNote: r.quota.decisionNote || '', status: r.status,
        }));
        default: return null;
      }
    },

    /** 完整備份（含帳號密碼，請妥善保管） */
    exportAll() {
      return {
        app: 'wfproto', schema: BACKUP_SCHEMA, exportedAt: nowISO(),
        tables: {
          workflows: read(KEYS.workflows, []), workflowTemplates: read(KEYS.workflowTemplates, []), records: read(KEYS.records, []),
          notifications: read(KEYS.notifications, []), users: read(KEYS.users, []),
          rankPermissions: read(KEYS.rankPermissions, {}), rotations: read(KEYS.rotations, {}),
          archiveTargets: read(KEYS.archiveTargets, []), sequences: read(KEYS.sequences, {}),
          units: read(KEYS.units, []), ranks: read(KEYS.ranks, []), warehouses: read(KEYS.warehouses, []),
          items: read(KEYS.items, []), movements: read(KEYS.movements, []),
          announcements: read(KEYS.announcements, []),
          terms: read(KEYS.terms, {}),
          settings: read(KEYS.settings, {}),
          passwordResets: read(KEYS.passwordResets, []),
          signups: read(KEYS.signups, []),
          permissionGrants: read(KEYS.permissionGrants, []),
          delegations: read(KEYS.delegations, []),
          assets: read(KEYS.assets, []), assetChecks: read(KEYS.assetChecks, []), assetCategories: read(KEYS.assetCategories, []),
          relations: read(KEYS.relations, { groups: [], dismissed: [] }),
          registers: read(KEYS.registers, []), registerRows: read(KEYS.registerRows, []),
          files: read(KEYS.files, []), // 📎 只有檔名等資料；檔案本身在 server/data/files/（要一起複製）
          todos: read(KEYS.todos, []),
        },
      };
    },

    /** 從備份還原（整份覆蓋）；格式不符時丟出錯誤，不會寫入任何資料
     *  可以是「⬇ 下載完整備份」的檔案，也可以是資料檔本身（db.json、自動備份 db-….json） */
    importAll(dump) {
      // 資料檔本身（伺服器的 db.json、backups/ 裡自動備份的 db-….json）：每個表一個「前綴.表名」→ JSON 字串
      //   換成跟「⬇ 下載完整備份」一樣的格式再還原；連同它做過哪些一次性升級（舊資料下次啟動會自動升級）
      let upgrades = null;
      const fromStore = storeDump(dump);
      if (fromStore) ({ dump, upgrades } = fromStore);
      const t = dump?.tables;
      const arrays = ['workflows', 'records', 'notifications', 'users', 'archiveTargets', 'units', 'items', 'movements', 'announcements'];
      const objects = ['rotations', 'sequences'];
      if (dump?.app !== 'wfproto' || !t) throw new Error('這不是本系統的備份檔');
      // 第 8 版少了用詞設定、第 8–9 版少了倉庫、第 8–10 版少了層級：還原後自動升級
      if (![8, 9, 10, 11, BACKUP_SCHEMA].includes(dump.schema)) throw new Error(`備份檔版本不符（檔案：${dump.schema}，系統：${BACKUP_SCHEMA}）`);
      if (!t.rankPermissions && !t.rolePermissions) throw new Error('備份檔內容不完整');
      if (t.warehouses !== undefined && !Array.isArray(t.warehouses)) throw new Error('備份檔內容不完整');
      if (arrays.some((k) => !Array.isArray(t[k])) || objects.some((k) => typeof t[k] !== 'object' || t[k] === null)) {
        throw new Error('備份檔內容不完整');
      }
      if (!t.users.some((u) => u.role === 'admin' && u.active)) throw new Error('備份檔中沒有啟用中的系統管理員，無法還原');
      if (upgrades) write(KEYS.upgrades, upgrades);
      write(KEYS.workflows, t.workflows);
      write(KEYS.workflowTemplates, Array.isArray(t.workflowTemplates) ? t.workflowTemplates : []); // 舊備份沒有模板
      write(KEYS.records, t.records);
      write(KEYS.notifications, t.notifications);
      write(KEYS.users, t.users);
      // 舊版備份是角色權限：先放著，下面升級成層級權限
      localStorage.removeItem(KEYS.rankPermissions);
      if (t.rolePermissions) write(KEYS.rolePermissions, t.rolePermissions);
      write(KEYS.rotations, t.rotations);
      write(KEYS.archiveTargets, t.archiveTargets);
      write(KEYS.sequences, t.sequences);
      write(KEYS.units, t.units);
      write(KEYS.items, t.items);
      write(KEYS.movements, t.movements);
      write(KEYS.announcements, t.announcements);
      write(KEYS.terms, normalizeTerms(t.terms && typeof t.terms === 'object' ? t.terms : {}));
      write(KEYS.settings, t.settings && typeof t.settings === 'object' && !Array.isArray(t.settings) ? t.settings : {}); // 舊備份沒有：用預設
      write(KEYS.passwordResets, Array.isArray(t.passwordResets) ? t.passwordResets : []);
      write(KEYS.signups, Array.isArray(t.signups) ? t.signups : []);
      write(KEYS.permissionGrants, Array.isArray(t.permissionGrants) ? t.permissionGrants : []); // 舊備份沒有：當作沒有臨時權限
      write(KEYS.delegations, Array.isArray(t.delegations) ? t.delegations : []);
      write(KEYS.assets, Array.isArray(t.assets) ? t.assets : []);
      write(KEYS.assetChecks, Array.isArray(t.assetChecks) ? t.assetChecks : []);
      write(KEYS.relations, t.relations && typeof t.relations === 'object' && !Array.isArray(t.relations) ? t.relations : { groups: [], dismissed: [] }); // 舊備份沒有
      write(KEYS.registers, Array.isArray(t.registers) ? t.registers : []); // 舊備份沒有
      write(KEYS.registerRows, Array.isArray(t.registerRows) ? t.registerRows : []);
      write(KEYS.files, Array.isArray(t.files) ? t.files : []); // 舊備份沒有
      write(KEYS.todos, Array.isArray(t.todos) ? t.todos : []); // 舊備份沒有
      if (Array.isArray(t.assetCategories)) write(KEYS.assetCategories, t.assetCategories);
      else { localStorage.removeItem(KEYS.assetCategories); write(KEYS.assetCategories, buildSeedData().assetCategories); }
      if (Array.isArray(t.warehouses)) write(KEYS.warehouses, t.warehouses);
      else { localStorage.removeItem(KEYS.warehouses); svc.upgradeToWarehouses(); }
      if (Array.isArray(t.ranks)) write(KEYS.ranks, t.ranks);
      else { localStorage.removeItem(KEYS.ranks); svc.upgradeRanks(); }
      if (t.rankPermissions) write(KEYS.rankPermissions, t.rankPermissions);
      else svc.upgradeRankPermissions();
      svc.upgradeTitleSlots();
    },

    /* ---------- session（每個分頁各自登入） ---------- */
    getSessionUserId() { return sessionStore().getItem(KEYS.session); },
    setSessionUserId(id) { sessionStore().setItem(KEYS.session, id); },
    clearSession() { sessionStore().removeItem(KEYS.session); },
  };
  return svc;
}
