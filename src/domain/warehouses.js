/**
 * 倉庫（庫存可以有好幾個，例如醫療庫存、水電庫存）
 *
 * 每個倉庫是一塊「積木」：
 *   - 自己的品項、數量、進出紀錄
 *   - 誰可以查看（viewers）、誰可以管理（managers）：用「對象」（slot）設定，見 domain/assignees.js
 *       managers：進貨、盤點、品項與圖片；低於最低庫存時收到通知；流程中的「倉庫管理人員」就是他們
 *       viewers ：只能查看數量與進出紀錄
 *     權限 inventory.view（查看庫存，預設主管以上）/ inventory.manage（管理庫存，預設只有系統管理員）代表「全部倉庫」
 *   - 申請業務（流程）開啟「📦 庫存連動」並選倉庫，品項選項就自動等於那些倉庫的品項
 *     一個業務可以同時從好幾個倉庫領（例如「物品領用」＝文具＋清潔用品＋垃圾袋，流程都一樣）：
 *     inventory.warehouse_ids；每張單在送出時決定從哪個倉庫領（record.warehouseId），扣帳、已申請未領都算那個倉庫
 *
 * 新增倉庫時可以一併建立一個「○○領用」申請業務（requisitionWorkflow），馬上就能讓同仁申請。
 */
import { EVERYONE, UNIT_SUPERVISOR, APPLICANT, WAREHOUSE_MANAGERS } from './assignees.js';

/** 舊資料（還沒有倉庫的時代）的品項與流程，都歸到這個倉庫 */
export const DEFAULT_WAREHOUSE_ID = 'wh_med';

export const DEFAULT_WAREHOUSES = [
  {
    id: 'wh_med', name: '醫療庫存', icon: '🩺', location: 'B1 倉庫', note: '照護與醫療耗材', active: true,
    managers: ['user:u2'], viewers: ['pos:unit_2n:主任'],
  },
  {
    id: 'wh_util', name: '水電庫存', icon: '🔧', location: 'B1 機房旁材料櫃', note: '水電維修材料', active: true,
    managers: ['pos:unit_ga:水電師傅'], viewers: [],
  },
];

/** 流程庫存設定 / 品項 → 倉庫 id（舊資料沒有就用預設倉庫）；流程連了好幾個倉庫時是第一個 */
export const warehouseIdOf = (x) => x?.warehouse_id || x?.warehouseId || DEFAULT_WAREHOUSE_ID;

/** 流程庫存設定 → 可以從哪些倉庫領（依設定的順序；舊資料只有 warehouse_id） */
export function warehouseIdsOf(cfg) {
  const ids = Array.isArray(cfg?.warehouse_ids) ? cfg.warehouse_ids.map((x) => String(x || '').trim()).filter(Boolean) : [];
  if (ids.length) return [...new Set(ids)];
  return cfg?.warehouse_id ? [String(cfg.warehouse_id)] : [];
}

/** 單據從哪個倉庫領（送出時決定；舊單據沒有就看流程快照） */
export const recordWarehouseId = (r) => r?.warehouseId || (r?.snapshot?.inventory?.enabled ? warehouseIdOf(r.snapshot.inventory) : '');

/** 倉庫名稱最長字數 */
export const WAREHOUSE_NAME_MAX = 12;

/**
 * 「○○領用」申請業務範本：單位主管審核 → 通知申請人＋倉庫管理人員扣帳
 * @param {object} wh 倉庫
 * @param {{ id?: string, prefix: string, archiveTargetId: string }} opts
 */
export function requisitionWorkflow(wh, { prefix, archiveTargetId }) {
  const key = prefix.toLowerCase();
  return {
    name: `${wh.name.replace(/庫存$|倉庫$|庫$/, '')}領用`.slice(0, 20),
    icon: wh.icon || '📦',
    prefix,
    desc: `領取「${wh.name}」的物品`.slice(0, 60),
    category: '物品領用',
    active: true,
    start_by: [EVERYONE],
    viewers: [],
    summary_fields: ['item'],
    // 一張單可以領好幾樣（品項清單：每一樣各填數量）
    fields: [
      { key: 'item', label: '領取品項', type: 'itemlist', required: true, options: [], max: 99 },
      { key: 'purpose', label: '用途', type: 'textarea', required: false, maxLength: 200, placeholder: '例：哪裡要用、用在什麼地方' },
    ],
    archive: { target_id: archiveTargetId, notify: [], include_rejected: true },
    quota: { enabled: true, item_field: 'item', qty_field: '', reason_field: 'purpose' }, // 預設開：沒設單位上限就是不限
    // 扣庫存掛在「確認已領到」下面：申請人按「已領到」就自動扣，不用另外有人按扣帳
    inventory: { enabled: true, warehouse_id: wh.id, warehouse_ids: [wh.id], item_field: 'item', qty_field: '', deduct_task_id: `${key}_pickup` },
    stages: [
      // 📊 超過單位上限 → 先給單位主管審（流程圖上看得到，也可以改成駁回）
      { when: [{ field: '@quota', op: 'over' }], else: 'skip', tasks: [
        { id: `${key}_quota`, type: 'APPROVE', label: '超量審核', assignees: [UNIT_SUPERVISOR], mode: 'any', notify_assignee: true },
      ] },
      { tasks: [
        { id: `${key}_approve`, type: 'APPROVE', label: '領用審核', assignees: [UNIT_SUPERVISOR], mode: 'any', notify_assignee: true },
      ] },
      { tasks: [
        { id: `${key}_notify`, type: 'NOTIFY', label: '通知申請人領取', targets: [APPLICANT] },
        { id: `${key}_prep`, type: 'NOTIFY', label: '通知倉庫備貨', targets: [WAREHOUSE_MANAGERS] },
      ] },
      { tasks: [
        // 領到了請領的人按「已領到」＝自動扣庫存；有問題會通知倉庫管理人員
        { id: `${key}_pickup`, type: 'CONFIRM', label: '確認已領到', assignees: [APPLICANT], mode: 'any', action_text: '已領到', problem_notify: [WAREHOUSE_MANAGERS], notify_assignee: true },
      ] },
    ],
  };
}

/** 新流程的單號前綴（只能用英文字母）：WAA、WAB… */
export function nextWarehousePrefix(workflows) {
  const used = new Set(workflows.map((w) => w.prefix));
  for (const a of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    for (const b of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      const p = `W${a}${b}`;
      if (!used.has(p)) return p;
    }
  }
  return 'WZZZ';
}
