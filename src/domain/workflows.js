/**
 * 流程配方
 *
 * DEFAULT_WORKFLOWS 只在第一次初始化時寫入資料庫；之後由管理員在「⚙️ 流程設定」畫面編輯。
 *
 * 結構：流程 = 依序執行的「階段」（stages）；同一階段裡的「步驟」（tasks）同時進行，
 *       全部完成才進入下一階段；所有階段完成後自動歸檔。
 *
 * 步驟：
 *   NOTIFY  { id, label, targets: slot[] }                                     自動通知後完成
 *   APPROVE { id, label, assignees: slot[], mode, notify_assignee }            mode：sequential / any / round_robin
 *   EXECUTE { id, label, assignees: slot[], mode, action_text, require_note, notify_assignee }   mode：any / round_robin
 *   CONFIRM { id, label, assignees: slot[], mode, action_text, problem_notify: slot[], notify_assignee }   mode：any / round_robin
 *           確認一件事（例如東西有沒有領到）：「確認沒問題」才往下走；「有問題」不結束這張單，
 *           通知前一步實際經手的人（＋ problem_notify）處理，處理好再確認；經手的人可以「提醒確認」
 *   （slot 格式見 domain/assignees.js）
 *
 * 誰可以發起：start_by: slot[]（['everyone'] = 所有人；系統管理員一律可以）
 *
 * 歸檔：archive: { target_id, notify: slot[], include_rejected }
 *   target_id        歸檔目標（domain/archives.js）
 *   notify           歸檔時通知誰（例如檔案保管人），可留空
 *   include_rejected 被駁回的單據是否也歸檔
 *
 * 數量管控：quota: { enabled, item_field, qty_field, reason_field }（品項欄位一律是品項清單，qty_field 留空）
 *   超過單位上限時怎麼走畫在流程圖上：「🔀 📊 超過單位上限 → ✅ 超量審核（單位主管）」（addQuotaGate；也可以改成 🚫 駁回）
 *   啟用後依申請人所屬單位的上限檢查（domain/units.js），超量需主管審核
 *   reason_field：超量時用哪個文字欄位當「需求說明」（平常選填，超量時變必填）；空白 = 另外顯示「額外需求說明」欄
 *   申請單位不用填：依申請人帳號的單位自動帶入（record.unitId / unitName）
 *
 * 庫存連動：inventory: { enabled, warehouse_ids, warehouse_id, item_field, qty_field, deduct_task_id }
 *   warehouse_ids   從哪些倉庫領（domain/warehouses.js；可以好幾個，流程都一樣）；品項欄位的選項自動等於這些倉庫的啟用中品項
 *                   送單時決定這張從哪個倉庫領（record.warehouseId）；同名品項在兩個倉庫都有時要指定
 *   warehouse_id    = warehouse_ids 的第一個（舊資料只有這個）
 *   deduct_task_id  扣庫存「掛在」哪一步下面：那一步完成時系統自動扣（審核＝最後一位核准時、處理＝按完成時、確認＝確認沒問題時）
 *                   處理：不夠扣會擋下；審核／確認：不擋，改加一步「⚠ 補扣帳」給倉庫管理人員（core/engine.js）
 *   direction       'out'（預設）領用：完成時扣庫存
 *                   'in' 🛒 補貨：完成時「入庫」（到貨入庫）；不佔剩餘可領、不算單位額度、數量不受庫存限制
 *
 * 誰可以查看全部單據：viewers: slot[]（在「🔐 資料權限」設定；申請人、經手人本來就看得到自己相關的單）
 *
 * 單據建立時會存一份「流程快照」（record.snapshot），之後修改配方不影響進行中的單據。
 */
import { calcText } from './calc.js';
import { displayName } from './constants.js';
import { parseSlot, WAREHOUSE_MANAGERS, UNIT_SUPERVISOR } from './assignees.js';
import { QUOTA_FIELD, flowUsesQuota } from './conditions.js';
import { orgNames } from './org.js';
import { recordLines, isItemList, linesShort, linesText } from './item-lines.js';
import { fmtNotifyDate } from './notify-vars.js';

export const DEFAULT_WORKFLOWS = [
  {
    id: 'warehouse_req',
    name: '倉儲領貨',
    icon: '📦',
    prefix: 'WR',
    desc: '領取紙尿褲、手套、衛生紙等耗材',
    category: '物品領用',
    active: true,
    version: 1,
    start_by: ['everyone'],
    viewers: ['user:u2', 'user:u5'],
    summary_fields: ['item'],
    fields: [
      // 一張單可以領好幾樣，每一樣各填數量（qty_key：舊的寫法「品項＋數量」送來時數量在哪一欄）
      { key: 'item', label: '領取品項', type: 'itemlist', required: true, max: 99, qty_key: 'qty',
        options: ['成人紙尿褲(箱)', '醫療手套(盒)', '抽取式衛生紙(串)', '75%酒精(桶)'] },
      { key: 'purpose', label: '用途', type: 'textarea', required: false, maxLength: 200,
        placeholder: '例：每週補貨、新住民入住' },
    ],
    archive: { target_id: 'at_wh', notify: [], include_rejected: true },
    quota: { enabled: true, item_field: 'item', qty_field: '', reason_field: 'purpose' },
    inventory: { enabled: true, warehouse_id: 'wh_med', item_field: 'item', qty_field: '', deduct_task_id: 'wr_stock' },
    stages: [
      { when: [{ field: QUOTA_FIELD, op: 'over' }], else: 'skip', tasks: [
        { id: 'wr_quota', type: 'APPROVE', label: '超量審核', assignees: [UNIT_SUPERVISOR], mode: 'any', notify_assignee: true },
      ] },
      { tasks: [
        { id: 'wr_approve', type: 'APPROVE', label: '領貨審核', assignees: ['unit_supervisor', 'user:u5'], mode: 'sequential', notify_assignee: true },
      ] },
      { tasks: [
        { id: 'wr_notify', type: 'NOTIFY', label: '通知申請人領取', targets: ['applicant'] },
        { id: 'wr_stock', type: 'EXECUTE', label: '發放並扣帳', assignees: [WAREHOUSE_MANAGERS], mode: 'any', action_text: '已發放', require_note: false, notify_assignee: true },
      ] },
      { tasks: [
        // 發出去之後，請領的人確認有沒有領到；有問題會通知發放的人
        { id: 'wr_pickup', type: 'CONFIRM', label: '確認已領到', assignees: ['applicant'], mode: 'any', action_text: '已領到', problem_notify: [], notify_assignee: true },
      ] },
    ],
  },
  {
    id: 'utility_repair',
    name: '水電報修',
    icon: '🔧',
    prefix: 'UR',
    desc: '漏水、跳電、燈具故障等設施報修',
    category: '設施維修',
    active: true,
    version: 1,
    start_by: ['everyone'],
    viewers: ['user:u2'],
    summary_fields: ['location', 'issue'],
    fields: [
      { key: 'location', label: '報修地點', type: 'select', required: true,
        options: ['行政大樓一樓', '行政大樓二樓', '一堂', '二堂', '三堂', '養護堂', '其他區域'] },
      { key: 'issue', label: '故障狀況描述', type: 'textarea', required: true, maxLength: 500,
        placeholder: '例：洗手台水龍頭持續滴水' },
    ],
    archive: { target_id: 'at_fm', notify: ['user:u2'], include_rejected: false },
    quota: { enabled: false, item_field: '', qty_field: '' },
    inventory: { enabled: false, item_field: '', qty_field: '', deduct_task_id: '' },
    stages: [
      { tasks: [
        { id: 'ur_fix', type: 'EXECUTE', label: '水電修繕處理', assignees: ['pos:unit_ga:水電師傅'], mode: 'round_robin', action_text: '回報已修好', require_note: true, notify_assignee: true },
      ] },
      { tasks: [
        { id: 'ur_done', type: 'NOTIFY', label: '通知報修人已完工', targets: ['applicant'] },
      ] },
    ],
  },
  {
    id: 'utility_material',
    name: '水電材料領用',
    icon: '🧰',
    prefix: 'UM',
    desc: '水電師傅領取燈管、水龍頭等維修材料',
    category: '物品領用',
    active: true,
    version: 1,
    start_by: ['pos:unit_ga:水電師傅'],
    viewers: ['user:u2'],
    summary_fields: ['item'],
    fields: [
      // 選項自動等於「水電庫存」的品項；一張單可以領好幾樣
      { key: 'item', label: '材料', type: 'itemlist', required: true, options: [], max: 50, qty_key: 'qty' },
      { key: 'purpose', label: '用在哪裡', type: 'textarea', required: true, maxLength: 200, placeholder: '例：一堂洗手台（報修單 UR-…）' },
    ],
    archive: { target_id: 'at_fm', notify: [], include_rejected: true },
    quota: { enabled: true, item_field: 'item', qty_field: '', reason_field: 'purpose' },
    inventory: { enabled: true, warehouse_id: 'wh_util', item_field: 'item', qty_field: '', deduct_task_id: 'um_stock' },
    stages: [
      { when: [{ field: QUOTA_FIELD, op: 'over' }], else: 'skip', tasks: [
        { id: 'um_quota', type: 'APPROVE', label: '超量審核', assignees: [UNIT_SUPERVISOR], mode: 'any', notify_assignee: true },
      ] },
      { tasks: [
        { id: 'um_approve', type: 'APPROVE', label: '材料領用審核', assignees: ['unit_supervisor'], mode: 'any', notify_assignee: true },
      ] },
      { tasks: [
        { id: 'um_stock', type: 'EXECUTE', label: '發料並扣帳', assignees: [WAREHOUSE_MANAGERS], mode: 'any', action_text: '已發料', require_note: false, notify_assignee: true },
      ] },
      { tasks: [
        { id: 'um_pickup', type: 'CONFIRM', label: '確認已領到', assignees: ['applicant'], mode: 'any', action_text: '已領到', problem_notify: [], notify_assignee: true },
      ] },
    ],
  },
];

const clone = (o) => JSON.parse(JSON.stringify(o));

/**
 * 📊 數量管控開著、流程圖上還沒有「超過單位上限」的路 → 最前面加一關「超量審核」（單位主管；不符合就直接往下走）
 *   以前是送出時系統自己插一關，現在畫在流程圖上，看得到也改得到
 * @returns {boolean} 有沒有加
 */
export function addQuotaGate(wf) {
  if (!wf?.quota?.enabled || flowUsesQuota(wf.stages || [])) return false;
  const ids = new Set((wf.stages || []).flatMap((st) => (st.tasks || []).map((t) => t.id)));
  let id = `${String(wf.prefix || 'q').toLowerCase()}_quota`;
  for (let n = 2; ids.has(id) || !/^[A-Za-z][\w-]{0,31}$/.test(id); n++) id = `quota_${n}`;
  wf.stages = [{ when: [{ field: QUOTA_FIELD, op: 'over' }], else: 'skip', tasks: [{ id, type: 'APPROVE', label: '超量審核', assignees: [UNIT_SUPERVISOR], mode: 'any', notify_assignee: true }] }, ...(wf.stages || [])];
  return true;
}

/** 流程中所有步驟（攤平，附上所屬階段） */
export const allTasks = (flow) =>
  (flow?.stages || []).flatMap((stage, stageIndex) => stage.tasks.map((t) => ({ ...t, stageIndex })));

/** 流程中指定到的人員 id */
export const referencedUserIds = (flow) => [...new Set(allTasks(flow)
  .flatMap((t) => [...(t.targets || []), ...(t.assignees || [])])
  .concat(flow?.archive?.notify || [])
  .map(parseSlot).filter((s) => s.kind === 'user').map((s) => s.value))];

/**
 * 建立單據時存下的流程快照；people 記下流程中指定人員的顯示名稱，
 * 讓申請人看得到「誰會審核」，但不需要整份成員名單。
 */
export function snapshotOf(wf, users = [], org = null) {
  const people = {};
  referencedUserIds(wf).forEach((id) => {
    const u = users.find((x) => x.id === id);
    if (u) people[id] = displayName(u);
  });
  // 依單位／層級指定的對象：記下單位、層級名稱（顯示「「一堂」主管以上」用）
  Object.assign(people, orgNames(org));
  return clone({
    name: wf.name, icon: wf.icon, prefix: wf.prefix, version: wf.version ?? 1,
    fields: wf.fields, stages: wf.stages, summary_fields: wf.summary_fields || [], people,
    archive: wf.archive || { target_id: '', notify: [], include_rejected: false },
    quota: wf.quota || { enabled: false, item_field: '', qty_field: '' },
    inventory: wf.inventory || { enabled: false, item_field: '', qty_field: '', deduct_task_id: '' },
    ...(wf.conflict?.enabled ? { conflict: wf.conflict } : {}), // 🗓️ 時間設定：單據上說「同一個人時間重疊」用
  });
}

/** 扣庫存可以掛在哪些步驟下面（通知是自動的，不能掛） */
export const DEDUCT_TYPES = ['APPROVE', 'EXECUTE', 'CONFIRM'];

/** 哪個步驟完成時會自動扣庫存（沒有庫存連動就是 null） */
export const deductTaskOf = (flow) => (flow?.inventory?.enabled ? flow.inventory.deduct_task_id || null : null);

/** 這張單要扣的東西，例如「從「醫療庫存」扣 成人紙尿褲(箱) × 3」（提醒操作者用） */
export function stockOutText(rec) {
  const cfg = rec?.snapshot?.inventory;
  if (!cfg?.enabled) return '';
  const lines = recordLines(rec);
  const what = lines.map((l) => `${l.item} × ${l.qty}`).join('、');
  if (cfg.direction === 'in') return `把 ${what} 入庫到「${rec.warehouseName || '倉庫'}」`;
  return `從「${rec.warehouseName || '倉庫'}」扣 ${what}`;
}

/** 🛒 補貨業務（庫存連動的反方向：完成時入庫） */
export const isRestockFlow = (flow) => !!flow?.inventory?.enabled && flow.inventory.direction === 'in';

/**
 * 預設的「🛒 補貨申請」：倉庫管理人員從「補貨清單」一鍵帶入 → 申請人的單位主管核准 → 倉庫管理人員到貨入庫（自動加庫存）
 *   誰可以發起＝各倉庫的管理人員（倉庫設定的 managers）；關卡之後可以在 ⚙️ 流程設定 改
 * @param {{ warehouses: {id, managers?: string[], active?: boolean, deleted?: boolean}[], prefix?: string, archiveTargetId?: string }} p
 */
export function restockWorkflow({ warehouses = [], prefix = 'RS', archiveTargetId = 'at_ea' } = {}) {
  const whs = warehouses.filter((w) => w.active !== false && !w.deleted);
  const ids = whs.map((w) => w.id);
  return {
    id: 'restock_req',
    name: '補貨申請',
    icon: '🛒',
    prefix,
    desc: '庫存不夠時請購、補貨；核准後到貨入庫，系統自動加庫存',
    category: '庫存補貨',
    active: true,
    version: 1,
    start_by: [...new Set(whs.flatMap((w) => w.managers || []))],
    viewers: [],
    summary_fields: ['item'],
    fields: [
      { key: 'item', label: '補貨品項', type: 'itemlist', required: true, options: [], max: 99, qty_key: 'qty' },
      { key: 'purpose', label: '說明', type: 'textarea', required: false, maxLength: 300, placeholder: '例：低於最低庫存；廠商、預計到貨日' },
    ],
    archive: { target_id: archiveTargetId, notify: [], include_rejected: true },
    quota: { enabled: false, item_field: '', qty_field: '', reason_field: '' },
    inventory: { enabled: true, direction: 'in', warehouse_ids: ids, warehouse_id: ids[0] || '', item_field: 'item', qty_field: '', deduct_task_id: 'rs_in' },
    stages: [
      { tasks: [
        { id: 'rs_approve', type: 'APPROVE', label: '補貨審核', assignees: ['unit_supervisor'], mode: 'any', notify_assignee: true },
      ] },
      { tasks: [
        { id: 'rs_in', type: 'EXECUTE', label: '到貨入庫', assignees: [WAREHOUSE_MANAGERS], mode: 'any', action_text: '已到貨入庫', require_note: false, notify_assignee: true },
      ] },
    ],
  };
}

/** 單據所依循的流程（快照） */
export const flowOf = (rec) => rec.snapshot;

/** 單據上出現過的人員名稱 */
export const namesOnRecord = (rec) => ({ ...(rec.snapshot?.people || {}), ...(rec.people || {}) });

export const findTask = (rec, taskId) => allTasks(rec?.snapshot).find((t) => t.id === taskId) || null;

/**
 * ↩ 退回：這一步可以退回給誰（前後端共用：畫面列選項、引擎檢查）
 *   applicant：退回申請人補正（改好重新送出，從第一關重跑）；東西已經出庫／入庫就不行
 *   steps：前面階段「實際做過」的審核／處理／確認（不含被略過的、系統補扣帳）；那一步重新處理，後面照流程再走一次
 *          已經出庫的話，只能退回到扣庫存那一步之後的步驟
 * @returns {{ applicant: boolean, steps: { id: string, label: string, type: string, stageIndex: number, by: string }[] }}
 */
export function returnTargets(rec, taskId) {
  const def = findTask(rec, taskId);
  if (!def || !['APPROVE', 'EXECUTE'].includes(def.type)) return { applicant: false, steps: [] };
  const deductAt = rec.stockOut ? (findTask(rec, deductTaskOf(rec.snapshot))?.stageIndex ?? Infinity) : -1;
  const steps = allTasks(rec.snapshot)
    .filter((t) => t.stageIndex < def.stageIndex && t.stageIndex > deductAt && ['APPROVE', 'EXECUTE', 'CONFIRM'].includes(t.type) && t.id !== 'stock_fix')
    .filter((t) => rec.tasks?.[t.id]?.status === 'done' && !rec.tasks[t.id].skipped && !rec.tasks[t.id].noSupervisor) // 沒有主管跳過的關：退回去也沒人審
    .map((t) => {
      const by = [...new Set((rec.history || []).filter((h) => h.taskId === t.id && ['approve', 'execute', 'confirm', 'reject'].includes(h.action) && h.actorId !== 'system').map((h) => h.actorName))];
      return { id: t.id, label: t.label, type: t.type, stageIndex: t.stageIndex, by: by.slice(-3).join('、') };
    });
  return { applicant: !rec.stockOut, steps };
}

/* ---------- ⏳ 等到某個日期過了才請他確認（請假「結束日期」過了才請申請人按「已銷假」） ---------- */
/** 日期（YYYY-MM-DD）過了的那一刻：隔天 0 點（本地時間）；不是日期 → '' */
export const dayAfterISO = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1).toISOString() : '';
};
/** 這一步還在等日期：等到的時間（ISO）；沒有在等、或已經到了 → '' */
export const heldUntil = (st, nowMs = Date.now()) => (st?.waitUntil && !st.woken && Date.parse(st.waitUntil) > nowMs ? st.waitUntil : '');
/** 「1/7（四）起」 */
export const heldText = (iso) => `${fmtNotifyDate(new Date(iso))}起`;

/**
 * ⏳ 事情結束後才確認的（已銷假、已回來、已還車、已上完課…）：等哪個日期過了才請申請人按
 *   有「結束、回程、歸還」的日期就用它，沒有就用最後一個日期；「已交接」「已拿到鑰匙」這種事前的不用等
 * @returns {object|null} 日期欄位
 */
export function waitFieldFor(confirm, fields = []) {
  if (!/銷假|回來|還車|歸還|用完|上完|加完|交報告|交心得/.test(String(confirm || ''))) return null;
  const dates = fields.filter((f) => f.type === 'date' && !f.fill_at);
  return dates.find((f) => /結束|回程|歸還|截止|到期/.test(f.label)) || dates[dates.length - 1] || null;
}

/** 正在進行中的步驟 [{ def, state }] */
export const activeTasks = (rec) => allTasks(rec?.snapshot)
  .filter((t) => rec.tasks?.[t.id]?.status === 'active')
  .map((def) => ({ def, state: rec.tasks[def.id] }));

/**
 * 這張單「輪到現在這一步」從什麼時候開始等（待辦排序「等最久的先」、卡片上的「已等…」用）
 *   每一步：開始的時間，或依序審核時上一位核准的時間；好幾步同時進行時取等最久的那一步
 *   舊資料沒有記錄時，用最後一筆歷程的時間
 * @param {object} rec
 * @param {{ state }[]} [tasks] 只看這些步驟（例如只看自己承辦的）
 */
export function waitingSince(rec, tasks = activeTasks(rec)) {
  const perTask = tasks
    .map(({ state }) => [state.since, ...(state.approvals || []).map((a) => a.time)].filter(Boolean).sort().at(-1))
    .filter(Boolean)
    .sort();
  return perTask[0] || rec.history?.at(-1)?.time || rec.createdAt;
}

/** 2026-12-21 → 12/21（一）（不是日期就照原樣） */
const dayLabel = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? '').trim());
  return m ? fmtNotifyDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : String(v ?? '');
};
/**
 * 開始日期配的結束日期（摘要寫「12/21（一）～12/23（三）」）：🗓️ 時間設定選的「到哪一天」，
 *   不然照名字：「開始日期」配「結束日期」、「起日」配「迄日」
 */
export function pairedEndDate(flow, key) {
  const fields = flow?.fields || [];
  const f = fields.find((x) => x.key === key);
  if (f?.type !== 'date') return null;
  if (flow.conflict?.date === key && flow.conflict.end_date) return fields.find((x) => x.key === flow.conflict.end_date) || null;
  const label = String(f.label || '');
  if (!/開始|起/.test(label)) return null;
  const want = [label.replace('開始', '結束'), label.replace('起', '迄'), label.replace('起', '止')];
  return fields.find((x) => x.type === 'date' && x.key !== key && want.includes(x.label)) || null;
}
/** 2026-12-21～2026-12-23 → 3（含頭尾；結束比開始早或日期不對＝null） */
export function spanDays(from, to) {
  const ms = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? '').trim()); return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null; };
  const a = ms(from), b = ms(to);
  if (a === null || b === null || b < a) return null;
  return Math.round((b - a) / 86_400_000) + 1;
}
/**
 * 📅「天數」跟著日期算：申請時填的「天數」數字欄位＋一組開始～結束日期 → { days, from, to }（欄位 key）；沒有＝null
 *   填單時改了日期就自動算（含頭尾），申請人可以改小（扣掉假日）；不能比日期還多（validateFormData 擋）
 */
export function daysLink(flow) {
  const fields = (flow?.fields || []).filter((f) => !f.fill_at);
  const days = fields.find((f) => ['stepper', 'number'].includes(f.type) && /天數/.test(f.label || ''));
  if (!days) return null;
  const c = flow.conflict?.date;
  const from = (c && pairedEndDate(flow, c) && fields.find((f) => f.key === c)) || fields.find((f) => f.type === 'date' && pairedEndDate(flow, f.key));
  const to = from && pairedEndDate(flow, from.key);
  return from && to && !to.fill_at ? { days: days.key, from: from.key, to: to.key } : null;
}
/** 數字欄位在摘要上：「3 天」「× 2」（數量）「人數 5」 */
function numSummary(f, v) {
  const label = String(f.label || '');
  const unit = /^(天|人|次|晚|夜|節|堂|時|小時)數$/.exec(label)?.[1];
  if (unit) return `${v} ${unit === '時' ? '小時' : unit}`;
  if (!label || /數量|件數|個數|份數|張數|盒數|箱數|包數|瓶數/.test(label)) return `× ${v}`;
  return `${label} ${v}`;
}

/**
 * 依 summary_fields 產生一行摘要：文字以「：」串接；日期寫「12/21（一）」，開始～結束日期連在一起；數字「3 天」「× 2」
 * @param {{ full?: boolean }} [opts] full：品項全部列出（通知用：倉庫要知道全部要備什麼）；平常只列前 2 樣「等 5 樣」
 */
export function summarize(flow, data = {}, { full = false } = {}) {
  if (!flow) return '';
  const keys = flow.summary_fields?.length ? [...flow.summary_fields] : [flow.fields[0]?.key];
  const empty = (v) => v === '' || v === undefined || v === null || (Array.isArray(v) && !v.length);
  let s = '';
  const used = new Set();
  for (const key of keys) {
    if (used.has(key)) continue;
    used.add(key);
    const f = flow.fields.find((x) => x.key === key);
    const v = data[key];
    if (!f || empty(v)) continue;
    if (isItemList(f)) s += `${s ? '：' : ''}${full ? linesText(v) : linesShort(v)}`; // 一張單好幾樣：「原子筆 × 2、膠帶 × 1 等 5 樣」
    else if (f.type === 'calc') s += `${s ? '・' : ''}${f.label} ${calcText(f, v)}`; // 🧮「總額 15,000 元」
    else if (f.type === 'stepper' || f.type === 'number') { const t = numSummary(f, v); s += t.startsWith('×') ? ` ${t}` : `${s ? '・' : ''}${t}`; }
    else if (f.type === 'date') {
      const end = pairedEndDate(flow, key);
      if (end) used.add(end.key);
      const to = end && !empty(data[end.key]) && data[end.key] !== v ? `～${dayLabel(data[end.key])}` : '';
      s += `${s ? '：' : ''}${dayLabel(v)}${to}`;
    } else s += `${s ? '：' : ''}${v}`;
  }
  return s.trim();
}

export const summaryOf = (rec) => summarize(rec.snapshot, rec.data);
/** 通知用的摘要：品項全部列出 */
export const fullSummaryOf = (rec) => summarize(rec.snapshot, rec.data, { full: true });
