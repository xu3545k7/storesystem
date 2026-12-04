/**
 * local 模式的預設假資料
 *
 * 範例單據不是手寫的，而是用真正的流程引擎「跑」出來的，所以一定符合目前的流程規則。
 */
import { DEFAULT_RANK_PERMISSIONS, normalizeRankPermissions, permissionsFor } from '../../domain/permissions.js';
import { DEFAULT_WORKFLOWS, restockWorkflow } from '../../domain/workflows.js';
import { DEFAULT_ARCHIVE_TARGETS } from '../../domain/archives.js';
import { DEFAULT_UNITS } from '../../domain/units.js';
import { DEFAULT_ITEMS, UTILITY_OPENING_STOCK } from '../../domain/inventory.js';
import { DEFAULT_ASSETS, DEFAULT_ASSET_CATEGORIES } from '../../domain/assets.js';
import { DEFAULT_WAREHOUSES, warehouseIdOf } from '../../domain/warehouses.js';
import { DEFAULT_RANKS, createOrg } from '../../domain/org.js';
import { resolveSlots } from '../../domain/assignees.js';
import { serviceAnnouncement } from '../../domain/announcements.js';
import { checkQuota } from '../../core/quota.js';
import { reservedByItem, stockKey, nextReceiptNo } from '../../core/inventory.js';
import { createAccess } from '../../core/access.js';
import { createEngine } from '../../core/engine.js';
import { ymd, toDateInput } from '../../shared/time.js';
import { uid } from '../../shared/id.js';

// 明碼密碼僅供原型示範；正式環境由後端以雜湊（bcrypt / argon2）儲存
export const SEED_USERS = [
  { id: 'u1', account: 'wang',  password: '1234', name: '王小明', title: '照服員',   unitId: 'unit_3a', role: 'staff',   avatar: '王', active: true },
  { id: 'u2', account: 'chen',  password: '1234', name: '陳美玲', title: '堂長',     unitId: 'unit_3a', role: 'staff',   avatar: '陳', active: true },
  { id: 'u3', account: 'lin',   password: '1234', name: '林志成', title: '水電師傅', unitId: 'unit_ga', role: 'staff',   avatar: '林', active: true },
  { id: 'u4', account: 'admin', password: '1234', name: '系統管理員', title: '',     unitId: '',        role: 'admin',   avatar: '管', active: true },
  { id: 'u5', account: 'zhang', password: '1234', name: '張淑芬', title: '主任',     unitId: 'unit_2n', role: 'staff',   avatar: '張', active: true },
  { id: 'u6', account: 'li',    password: '1234', name: '李大同', title: '水電師傅', unitId: 'unit_ga', role: 'staff',   avatar: '李', active: true },
  { id: 'u7', account: 'zhou',  password: '1234', name: '周秀英', title: '組長',     unitId: 'unit_ga', role: 'staff',   avatar: '周', active: true },
];

const clone = (o) => JSON.parse(JSON.stringify(o));

/** 水電庫存的期初進貨（一張進貨單）；seed 與舊資料升級共用 */
export function addUtilityOpeningStock({ items, movements, actor, time }) {
  const receiptNo = nextReceiptNo(movements, ymd(time));
  Object.entries(UTILITY_OPENING_STOCK).forEach(([itemId, qty]) => {
    const item = items.find((i) => i.id === itemId);
    if (!item) return;
    item.stock += qty;
    movements.push({
      id: uid(), itemId, itemName: item.name, type: 'IN', qty, balanceAfter: item.stock, receiptNo,
      date: toDateInput(time), supplier: '大明水電材料行', note: '期初庫存', recordId: '',
      actorId: actor.id, actorName: actor.name, createdAt: time,
    });
  });
}

/** 引擎用的庫存查詢（seed 與 local-data-source 共用） */
export function inventoryDeps({ items, warehouses, records, users, globalManagers, org = null }) {
  return {
    find: (whId, name) => items().find((i) => i.name === name && i.active && warehouseIdOf(i) === whId) || null,
    reservedOf: (whId, name) => reservedByItem(records())[stockKey(whId, name)] || 0,
    warehouse: (whId) => {
      const wh = warehouses().find((w) => w.id === whId);
      return wh ? { id: wh.id, name: wh.name, managerIds: resolveSlots(wh.managers, users(), null, org).map((u) => u.id) } : null;
    },
    lowStockRecipients: (whId) => {
      const wh = warehouses().find((w) => w.id === whId);
      const map = new Map();
      [...resolveSlots(wh?.managers || [], users(), null, org), ...globalManagers()].forEach((u) => map.set(u.id, u));
      return [...map.values()];
    },
  };
}

export function buildSeedData(nowMs = Date.now()) {
  const workflows = clone(DEFAULT_WORKFLOWS);
  const archiveTargets = clone(DEFAULT_ARCHIVE_TARGETS);
  const units = clone(DEFAULT_UNITS);
  const items = DEFAULT_ITEMS.map((i) => ({ ...i, stock: 0 }));
  const warehouses = clone(DEFAULT_WAREHOUSES);
  workflows.push(restockWorkflow({ warehouses, archiveTargetId: 'at_wh' })); // 🛒 補貨申請：核准後到貨入庫
  const ranks = clone(DEFAULT_RANKS);
  const org = createOrg({ ranks, units });
  const movements = [];
  const sequences = {};
  const users = SEED_USERS.map((u) => ({ ...u }));
  const publicUsers = users.map(({ password, ...u }) => u);
  const rankPermissions = normalizeRankPermissions(DEFAULT_RANK_PERMISSIONS);
  const rotations = {};
  const records = [];
  const notifications = [];

  let clock = nowMs;
  let markRead = false;
  const at = (minutesAgo) => { clock = nowMs - minutesAgo * 60000; };
  const iso = () => new Date(clock).toISOString();

  const engine = createEngine({
    access: createAccess((u) => permissionsFor(u, rankPermissions, org), (id) => workflows.find((w) => w.id === id), org),
    org,
    directory: { allUsers: () => publicUsers },
    rotation: { last: (key) => rotations[key] ?? null },
    archives: { find: (id) => archiveTargets.find((t) => t.id === id) || null },
    sequences: { last: (key) => sequences[key] ?? 0 },
    units: { find: (id) => units.find((x) => x.id === id) || null },
    inventory: inventoryDeps({
      items: () => items, warehouses: () => warehouses, records: () => records, users: () => publicUsers,
      globalManagers: () => publicUsers.filter((u) => u.active && permissionsFor(u, rankPermissions, org).includes('inventory.manage')),
      org,
    }),
    now: iso,
  });

  const seq = {};
  const nextId = (wf) => {
    const day = ymd(iso());
    const k = `${wf.prefix}-${day}`;
    seq[k] = (seq[k] || 0) + 1;
    return `${k}-${String(seq[k]).padStart(3, '0')}`;
  };
  /** 庫存異動：更新品項數量並寫入進出紀錄 */
  const move = (m) => {
    const item = items.find((i) => i.id === m.itemId);
    item.stock = m.balanceAfter;
    const row = { id: uid(), createdAt: m.time || iso(), date: m.date || '', supplier: '', note: '', recordId: '', ...m };
    delete row.time;
    movements.push(row);
  };
  const receive = (itemId, qty, supplier, actorId) => {
    const item = items.find((i) => i.id === itemId);
    const u = who(actorId);
    move({ itemId, itemName: item.name, type: 'IN', qty, balanceAfter: item.stock + qty, supplier, note: '', actorId, actorName: `${u.name} ${u.title}`.trim(), time: iso(), date: iso().slice(0, 10) });
  };
  const commit = ({ record, notifications: list, rotations: rot, sequences: seqs, stock = [] }) => {
    stock.forEach(move);
    const i = records.findIndex((r) => r.id === record.id);
    if (i >= 0) records[i] = record; else records.push(record);
    list.forEach((n) => notifications.push({ id: uid(), time: iso(), read: markRead, ...n }));
    Object.assign(rotations, rot);
    Object.assign(sequences, seqs);
    return record;
  };
  const who = (id) => publicUsers.find((u) => u.id === id);
  const create = (workflowId, data, userId, quotaReason = '') => {
    const wf = workflows.find((w) => w.id === workflowId);
    const user = who(userId);
    const unit = units.find((x) => x.id === user.unitId) || null;
    const q = checkQuota({ workflow: wf, unit, data, records, at: iso() });
    const quota = q.applies ? { ...q, ...(q.over ? { reason: quotaReason } : {}) } : null;
    return commit(engine.create({ id: nextId(wf), workflow: wf, data, user, unit, quota }));
  };
  const act = (rec, userId, taskId, decision, note = '') => commit(engine.act(rec, who(userId), { taskId, decision, note }));

  // ⓪ 十天前：期初進貨（建立庫存）
  markRead = true;
  at(10 * 1440); receive('item_diaper', 20, '安心醫材有限公司', 'u2');
  at(10 * 1440 - 5); receive('item_glove', 60, '安心醫材有限公司', 'u2');
  at(10 * 1440 - 10); receive('item_tissue', 40, '大成紙業', 'u2');
  at(10 * 1440 - 15); receive('item_alcohol', 3, '永康化工', 'u2');
  at(10 * 1440 - 30); addUtilityOpeningStock({ items, movements, actor: { id: 'u3', name: '林志成 水電師傅' }, time: iso() });

  // ① 兩天前：倉儲領貨，兩位依序審核 → 發放並扣帳（同時通知申請人）→ 申請人確認已領到 → 歸檔
  markRead = true;
  at(2 * 1440 + 90); let r = create('warehouse_req', { item: '醫療手套(盒)', qty: 5, purpose: '保健組 換藥使用' }, 'u1');
  at(2 * 1440 + 60); r = act(r, 'u2', 'wr_approve', 'approve', '庫存充足，同意');
  at(2 * 1440 + 40); r = act(r, 'u5', 'wr_approve', 'approve', '同意');
  at(2 * 1440 + 10); r = act(r, 'u2', 'wr_stock', 'execute', '已扣帳 5 盒');
  at(2 * 1440 - 30); act(r, 'u1', 'wr_pickup', 'confirm', '已於 B1 倉庫領取');

  // ⑤ 兩天前：超量申請（紙尿褲 12 箱，超過單次 5、每月 10）→ 組長核准超量 → 正常流程 → 歸檔（超量紀錄保留）
  markRead = true;
  at(2 * 1440 + 30); r = create('warehouse_req', { item: '成人紙尿褲(箱)', qty: 12, purpose: '一堂新入住 4 位住民' }, 'u1', '本週新入住 4 位住民，需求量暫時增加');
  at(2 * 1440 + 20); r = act(r, 'u2', 'quota_gate', 'approve', '確認新住民名單，同意本次超量');
  at(2 * 1440 + 15); r = act(r, 'u2', 'wr_approve', 'approve', '');
  at(2 * 1440 + 10); r = act(r, 'u5', 'wr_approve', 'approve', '');
  at(2 * 1440 + 5);  r = act(r, 'u2', 'wr_stock', 'execute', '');
  at(2 * 1440);      act(r, 'u1', 'wr_pickup', 'confirm', '');

  // ② 三小時前：水電報修，輪流分派給第一位水電師傅
  markRead = false;
  at(180); create('utility_repair', { location: '一堂', issue: '洗手台水龍頭持續滴水，關緊後仍會漏水' }, 'u1');

  // ③ 一小時半前：倉儲領貨，等待第 1 位審核人（陳美玲 堂長）
  at(90); create('warehouse_req', { item: '成人紙尿褲(箱)', qty: 3, purpose: '一堂每週補貨' }, 'u1');

  // ④ 一小時前：倉儲領貨，兩位都審核通過 → 已發放並扣帳 → 等申請人確認已領到
  at(60); r = create('warehouse_req', { item: '抽取式衛生紙(串)', qty: 10, purpose: '1樓大廳 公共區域' }, 'u1');
  at(50); r = act(r, 'u2', 'wr_approve', 'approve', '');
  at(40); r = act(r, 'u5', 'wr_approve', 'approve', '數量合理');
  at(20); act(r, 'u2', 'wr_stock', 'execute', '');


  // ⑦ 三小時前：本月進貨（紙尿褲補貨）
  markRead = true;
  at(180); receive('item_diaper', 20, '安心醫材有限公司', 'u2');

  // ⑥ 半小時前：超量申請（酒精 3 桶，超過單次 1、每月 2）→ 等待單位主管陳美玲審核
  markRead = false;
  at(30); create('warehouse_req', { item: '75%酒精(桶)', qty: 3, purpose: '流感季加強環境消毒' }, 'u1', '流感季，衛生單位建議加強公共區域消毒，需比平常多 2 桶');

  // 申請業務上線時間（決定「NEW」標記）與首頁公告
  workflows[0].createdAt = new Date(nowMs - 30 * 86400000).toISOString();
  workflows[1].createdAt = new Date(nowMs - 2 * 86400000).toISOString();
  workflows[2].createdAt = new Date(nowMs - 1 * 86400000).toISOString();
  const post = (daysAgo, author, a) => ({
    id: uid(), pinned: false, expiresAt: '', active: true, workflowId: '', body: '',
    publishAt: new Date(nowMs - daysAgo * 86400000).toISOString(), createdAt: new Date(nowMs - daysAgo * 86400000).toISOString(),
    authorId: author.id, authorName: `${author.name}${author.title ? ` ${author.title}` : ''}`, ...a,
  });
  const admin = who('u4');
  const announcements = [
    post(3, admin, {
      type: 'important', pinned: true, title: '行政管理系統正式啟用',
      body: '領貨、報修等申請請一律在系統上送出，審核、通知、歸檔都會自動處理。\n操作有問題請洽行政辦公室（分機 201）。',
    }),
    post(2, admin, serviceAnnouncement(workflows[1], { isNewService: true, message: '水電師傅會輪流接單，修好後系統會通知您。' })),
    post(1, who('u2'), {
      type: 'general', title: '12 月底庫存盤點',
      body: '12/30（一）下午 2 點起進行庫存盤點，當天下午暫停領貨，請提早申請。',
    }),
  ];

  // 財產：保管單位跟著保管人；每件都有一筆「登錄」紀錄
  const assets = DEFAULT_ASSETS.map((a) => ({
    ...a, unitId: users.find((u) => u.id === a.custodianId)?.unitId || '', pending: null, lastCheck: null, openReport: null,
    history: [{ at: `${a.acquiredAt}T09:00:00.000Z`, action: 'create', byName: '系統管理員', note: `登錄財產，保管人：${(users.find((u) => u.id === a.custodianId) || {}).name || ''}` }],
  }));
  return { users, rankPermissions, workflows, archiveTargets, units, ranks, warehouses, items, movements, records, notifications, rotations, sequences, announcements, assets, assetChecks: [], assetCategories: DEFAULT_ASSET_CATEGORIES.map((c) => ({ ...c, active: true })) };
}
