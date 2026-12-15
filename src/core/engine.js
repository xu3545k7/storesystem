/**
 * 積木式流程引擎（Step Runner）
 *
 * 純邏輯：不讀寫儲存、不碰畫面。
 * 輸入「單據 + 使用者」，輸出「新的單據 + 要寄出的通知 + 輪流分派的進度 + 事件」。
 * 呼叫端（local 假後端，或未來的後端伺服器）負責把結果在同一個交易中寫入資料庫。
 *
 * 流程 = 依序的「階段」；同一階段的步驟同時啟動，全部完成才進下一階段；最後歸檔到指定的歸檔目標。
 *   NOTIFY  → 自動：通知對象後完成
 *   APPROVE → 人工：依序審核 / 任一人審核 / 輪流分派；任何人駁回 → 整張單結束（REJECTED）
 *   EXECUTE → 人工：任一人處理 / 輪流分派；可要求備註
 *   退回補正（APPROVE／EXECUTE 都可以，要寫原因）→ 單據暫停（RETURNED），申請人修改後重新送出，從第一關重新跑
 *   ↩ 退回到前面某一步（to = 步驟代碼）：那一步重新處理，後面的步驟照流程再走一次（之前的紀錄都留著）
 *   CONFIRM → 人工：確認一件事（例如東西有沒有領到）。「確認沒問題」才往下走；
 *             「有問題」不會結束這張單：通知前一步的經手人（＋流程另外指定的人）處理，處理好再確認一次
 *             經手人可以「提醒確認」（remind），同一步 10 分鐘最多一次
 *
 * 扣庫存不是一個步驟，是「掛在某一步下面」：inventory.deduct_task_id 那一步完成時系統自動扣
 *   - 處理：按完成時扣，不夠扣就擋下（按的人就是倉庫管理人員，先進貨再按）
 *   - 審核（最後一位核准時）／確認（確認沒問題時）：不夠扣不擋按的人，
 *     改在下一關加一步「⚠ 補扣帳」給倉庫管理人員（STOCK_FIX_ID），補扣完才往下
 *
 * 單據依循建立當下的流程快照（record.snapshot），配方之後被修改也不受影響。
 *
 * 單據上的步驟狀態 record.tasks[taskId]：
 *   { status: 'active'|'done'|'rejected'|'cancelled', slots: string[], pointer: number,
 *     approvals: [{ userId, name, time, note }], unassigned?: boolean, skipped?: boolean }
 *
 * 🔀 條件分支：箭頭上的條件（stage.when、task.when，見 domain/conditions.js），走到才判斷；不符合就略過（skipped，算完成、歷程記一筆 skip）
 *   審核駁回：後面有「駁回時」的箭頭就往那裡走（st.result = 'rejected'、rec.rejected），走完算駁回；沒有就直接結束
 * ⏰ 逾時：checkTimeouts(rec) 依步驟的 timeout（可以好幾段）再提醒、通知、轉給別人、自動通過或自動駁回（st.timedOut、st.timeoutLevel）
 */
import { applyCalcs } from '../domain/calc.js';
import { displayName, isActive } from '../domain/constants.js';
import { userSlot, resolveSlots, UNIT_SUPERVISOR, WAREHOUSE_MANAGERS, ASSIGNEE_SUPERVISOR, isSupervisorSlot } from '../domain/assignees.js';
import { snapshotOf, fullSummaryOf, findTask, deductTaskOf, stockOutText, activeTasks, returnTargets } from '../domain/workflows.js';
import { fillNotifyText, hasSummaryVar, hasApplicantVar, trimTail } from '../domain/notify-vars.js';
import { archiveSeqKey, buildArchive } from '../domain/archives.js';
import { QUOTA_TASK_ID, supervisorChain } from '../domain/units.js';
import { crossesLow } from '../domain/inventory.js';
import { warehouseIdsOf } from '../domain/warehouses.js';
import { linesOf, recordLines, multiItem, fieldText } from '../domain/item-lines.js';
import { termOf } from '../domain/terms.js';
import { quotaSummary } from './quota.js';
import { pickWarehouse } from './inventory.js';
import { Errors } from '../shared/errors.js';
import { nowISO } from '../shared/time.js';
import { MAX_NOTE_LENGTH, validateFormData } from './validation.js';
import { whenMet, describeWhen, routesReject, elseRoutesReject, branchStart, allStageTasks, describeTimeout, deadlineTargets, cleanDeadline, timeoutPlan, timeoutDone, TIMEOUT_UNITS } from '../domain/conditions.js';

const REMIND_GAP_MS = 10 * 60 * 1000; // 同一步驟「提醒確認」的最短間隔
/** ➕ 臨時加簽／會簽 */
export const SIGN_KINDS = {
  cosign: { label: '會簽', verb: '會簽', desc: '現在就一起審' },
  after: { label: '加簽', verb: '加簽', desc: '我核准之後再給他審' },
};
export const MAX_EXTRA_SIGNERS = 10;
export const STOCK_FIX_ID = 'stock_fix'; // 自動扣不下去時，加給倉庫管理人員的「補扣帳」步驟

/**
 * @param {object} deps
 * @param {ReturnType<import('./access.js').createAccess>} deps.access 依「完整角色權限表」建立的權限判斷器
 * @param {{ allUsers(): object[] }} deps.directory 帳號查詢（不含密碼）
 * @param {{ last(key: string): string|null }} [deps.rotation] 輪流分派：上一次分派給誰
 * @param {{ find(id: string): object|null }} [deps.archives] 歸檔目標查詢
 * @param {{ last(key: string): number }} [deps.sequences] 歸檔流水號：目前用到第幾號
 * @param {object} [deps.inventory] 庫存（都以「倉庫 id ＋ 品項名稱」查詢）
 *   find(warehouseId, name)          啟用中的品項（含倉庫實際數量 stock）或 null
 *   reservedOf(warehouseId, name)    已申請未領數量
 *   warehouse(warehouseId)           { id, name, managerIds } 或 null（managerIds = 倉庫管理人員，「倉庫管理人員」關卡用）
 *   lowStockRecipients(warehouseId)  低於最低庫存時要通知的人
 * @param {{ find(id: string): object|null }} [deps.units] 單位查詢（「申請人的單位主管」依此決定）
 * @param {object|null} [deps.org] 組織（層級、各單位職稱）：「某單位 組長以上」這類對象依此展開
 * @param {Record<string,string>} [deps.terms] 系統用詞（通知訊息用；見 domain/terms.js）
 * @param {{ of(userId: string): object[] }} [deps.delegates] 職務代理：某人現在由誰代理（輪到他時一起通知代理人）
 * @param {() => string} [deps.now]
 */
export function createEngine({
  access, directory, rotation = { last: () => null }, delegates = { of: () => [] },
  archives = { find: () => null }, sequences = { last: () => 0 },
  inventory = { find: () => null, reservedOf: () => 0, warehouse: () => null, lowStockRecipients: () => [] },
  units = { find: () => null }, terms = {}, org = null, now = nowISO,
}) {
  /** 單位目前的主管（啟用中的帳號） */
  const supervisorsOf = (unitId) => {
    const unit = unitId ? units.find(unitId) : null;
    return (unit?.supervisors || []).filter((id) => users().some((u) => u.id === id && u.active));
  };
  const usesUnitSupervisor = (task) => [...(task.assignees || []), ...(task.targets || [])].some(isSupervisorSlot);
  const users = () => directory.allUsers();
  /** ⬆ 申請人往上的主管（「申請人的單位主管」「往上第 2 層主管」…，沿著上級單位找） */
  const chainOf = (unitId, applicantId) => supervisorChain((id) => units.find(id), (id) => users().some((u) => u.id === id && u.active), unitId, applicantId);
  const syncChain = (rec) => {
    rec.unitSupervisors = supervisorsOf(rec.unitId);
    rec.supervisorChain = chainOf(rec.unitId, rec.applicantId);
  };

  /** 記下單據上出現的人名（讓檢視者不需要成員名單） */
  const remember = (rec, list) => {
    rec.people ||= {};
    list.forEach((u) => { rec.people[u.id] = displayName(u); });
  };
  /** 被通知 / 被指派的人可以檢視此單據 */
  const watch = (rec, list) => {
    rec.watchers = [...new Set([...(rec.watchers || []), ...list.map((u) => u.id)])]
      .filter((id) => id !== rec.applicantId);
  };
  const systemEntry = (task) => ({
    stageIndex: task.stageIndex, taskId: task.id, type: task.type, label: task.label,
    actorId: 'system', actorName: '系統', time: now(),
  });

  /** @param {{ cat?: string }} [extra] cat：🔔 通知分類（輪到他＝'todo'，自訂的通知文字也分到「📥 要我處理」） */
  function send(rec, recipients, text, out, extra = {}) {
    recipients.forEach((u) => out.notifications.push({ userId: u.id, recordId: rec.id, text, ...extra }));
    remember(rec, recipients);
    watch(rec, recipients);
  }
  /** 自訂的通知文字：{下週三}、{申請人}、{可提供時間}… 換成真的值（以送出這一刻算） */
  const fillText = (rec, text) => fillNotifyText(text, rec, { now: now(), summary: fullSummaryOf });
  /** 後面還要接（申請人・單位）／摘要的：結尾自己打的「：」拿掉 */
  const fillHead = (rec, text) => trimTail(fillText(rec, text));
  /** 給經手的人（不是申請人）的通知：加「（申請人・單位）」；自訂文字已經放了 {申請人} 就不重複 */
  const whoOf = (rec, raw = '') => (hasApplicantVar(raw) ? '' : `（${rec.applicantName || ''}${rec.unitName ? `・${rec.unitName}` : ''}）`);
  /** 通知最後接的申請摘要：品項全部列出（倉庫才知道要備什麼）；自訂文字已經放了摘要裡的欄位／{申請內容} 就不重複 */
  const summaryTail = (rec, raw = '') => {
    if (hasSummaryVar(raw, rec.snapshot)) return '';
    const sum = fullSummaryOf(rec);
    return sum ? `：${sum}` : '';
  };
  /** 一群人分成申請人自己／其他人（其他人的通知多「（申請人・單位）」） */
  const splitApplicant = (rec, list) => [list.filter((u) => u.id === rec.applicantId), list.filter((u) => u.id !== rec.applicantId)];

  /**
   * 原本流程排的人現在輪到誰：依序審核只有目前順位，其他方式是清單中所有人
   *   ⏰ 逾時轉給別人（st.override）→ 改成那些人；原本的人都核准了（st.baseDone，等加簽的人）→ 沒有
   */
  function baseAssignees(rec, task, st) {
    if (st.baseDone) return [];
    if (st.override?.length) return users().filter((u) => u.active && st.override.includes(u.id));
    const slots = task.mode === 'sequential' ? [st.slots[st.pointer]] : st.slots;
    const people = resolveSlots(slots.filter(Boolean), users(), rec, org);
    return task.exclude_applicant ? people.filter((u) => u.id !== rec.applicantId) : people;
  }
  /** ➕ 臨時加簽／會簽、現在要簽的：會簽＝馬上；加簽＝原本的人都核准之後 */
  const pendingExtras = (st) => (st.extra || []).filter((x) => !x.done && (x.kind === 'cosign' || st.baseDone));
  /** 現在輪到誰：原本排的＋臨時加的 */
  function currentAssignees(rec, task, st) {
    const extra = pendingExtras(st).map((x) => users().find((u) => u.id === x.userId && u.active)).filter(Boolean);
    const base = baseAssignees(rec, task, st);
    return [...base, ...extra.filter((u) => !base.some((b) => b.id === u.id))];
  }

  /**
   * 輪到某人時：記錄可檢視、（若設定）通知他
   * @param {{ lead?: string, tail?: string }} [opts] 退回重新處理：一定通知，開頭換成 lead（例「↩ 某某退回給你重新審核」）、最後加 tail（退回的原因）
   */
  function announceTurn(rec, task, st, out, { lead = '', tail = '' } = {}) {
    const people = baseAssignees(rec, task, st);
    remember(rec, people);
    watch(rec, people);
    st.unassigned = people.length === 0;
    if ((!task.notify_assignee && !lead) || !people.length) return;
    const verb = { APPROVE: '請審核', CONFIRM: '請確認' }[task.type] || '請處理';
    // 扣庫存的步驟：提醒操作者「按下完成時系統會自動扣庫存」
    const stockNote = task.id === deductTaskOf(rec.snapshot) && !rec.stockOut ? `｜📦 完成時系統會自動${stockOutText(rec)}` : '';
    const again = rec.returns?.length ? '（補正後重新送出）' : '';
    const raw = lead ? '' : task.notify_text || '';
    // 通知內容可以自訂（可以放 {下週三}、{申請人}、欄位…）；給別人的加「（申請人・單位）」，最後接完整的申請摘要
    const textFor = (forApplicant) => (task.gate === 'quota' && rec.quota
      ? `【${rec.snapshot.name}】${rec.id}｜超量申請請審核${again}（${rec.applicantName}・${rec.unitName}）：${quotaSummary(rec.quota)}｜需求說明：${rec.quota.reason}`
      : `【${rec.snapshot.name}】${rec.id}｜${lead || `${raw ? fillHead(rec, raw) : `${verb}「${task.label}」`}${again}`}${forApplicant ? '' : whoOf(rec, raw)}${summaryTail(rec, raw)}${stockNote}${tail}`);
    const [self, others] = splitApplicant(rec, people);
    const text = textFor(false);
    if (others.length) send(rec, others, text, out, { cat: 'todo' });
    if (self.length) send(rec, self, textFor(true), out, { cat: 'todo' });
    // 職務代理：負責的人請假 → 代理人也收到（標「代 某某」）；不一路代下去，也不代申請人自己的單
    const forDeputy = new Map();
    people.forEach((p) => (delegates.of(p.id) || []).forEach((d) => {
      if (d.id === rec.applicantId || people.some((x) => x.id === d.id)) return;
      if (!forDeputy.has(d.id)) forDeputy.set(d.id, { d, names: [] });
      forDeputy.get(d.id).names.push(p.name);
    }));
    forDeputy.forEach(({ d, names }) => send(rec, [d], `【代 ${names.join('、')}】${text}`, out, { cat: 'todo' }));
    out.events.push({ type: 'notify', recordId: rec.id, label: `${verb}「${task.label}」`, names: people.map(displayName).join('、') });
  }

  /**
   * 依序審核：下一關的人如果都已經在前面核准過（例如單位主管剛好就是下一關指定的人），自動通過
   */
  function skipRepeatedApprovers(rec, task, st) {
    while (task.mode === 'sequential' && st.pointer < st.slots.length) {
      const people = baseAssignees(rec, task, st);
      if (!people.length || people.some((u) => !st.approvals.some((a) => a.userId === u.id))) return;
      const prev = st.approvals.find((a) => people.some((u) => u.id === a.userId));
      st.approvals.push({ userId: prev.userId, name: prev.name, time: now(), note: '與前一關同一人，自動通過', auto: true });
      rec.history.push({
        ...systemEntry({ ...task, stageIndex: rec.stageIndex }), action: 'approve',
        note: `第 ${st.pointer + 1} 關與前面是同一人（${prev.name}），自動通過`, progress: `${st.pointer + 1}/${st.slots.length}`,
      });
      st.pointer++;
    }
  }

  function activateTask(rec, task, out) {
    const st = { status: 'active', slots: [], pointer: 0, approvals: [], since: now() }; // since：開始等的時間（待辦排序用）
    rec.tasks[task.id] = st;
    // 🔀 箭頭上的條件（進到階段的＋分岔到這一步的）：不符合 → 自動略過（算完成，階段照常往下）
    //   前面有審核「駁回」而且有寫駁回時要走的路：只走寫了「某某 駁回了」的箭頭，其他（核准後的路）略過
    const when = [...(task.stageWhen || []), ...(task.when || [])];
    const stages = rec.snapshot.stages || [];
    const ranTask = (t) => rec.tasks[t.id] && !rec.tasks[t.id].skipped;
    // 🔀「否則」：同一組前面的條件有符合（走了上面那條）→ 不走這裡
    const elseTaken = task.stageOtherwise
      ? stages.slice(branchStart(stages, task.stageIndex), task.stageIndex).some((s) => s.tasks.some(ranTask))
      : task.otherwise ? stages[task.stageIndex].tasks.some((t) => !t.otherwise && t.when?.length && ranTask(t)) : false;
    const routes = (id) => routesReject(when, id) || ((task.stageOtherwise || task.otherwise) && elseRoutesReject(stages, task.stageIndex, id, task));
    const offPath = !!rec.rejected && !routes(rec.rejected.taskId);
    if (offPath || elseTaken || (when.length && !whenMet(when, rec, rec.snapshot.fields))) {
      st.status = 'done';
      st.skipped = true;
      const unitName = (id) => units.find(id)?.name || id;
      const note = offPath ? `「${rec.rejected.label}」駁回了，不走這條，略過這一步`
        : elseTaken ? '上面的條件符合，不走「否則」這條，略過這一步'
          : `條件不符合（${describeWhen(when, rec.snapshot.fields, unitName, allStageTasks(rec.snapshot.stages))}），略過這一步`;
      rec.history.push({ ...systemEntry(task), action: 'skip', note });
      out.events.push({ type: 'skip', recordId: rec.id, taskId: task.id, label: task.label });
      return;
    }
    // 「申請人的單位主管」「往上第 N 層主管」以啟動當下的單位設定為準
    if (usesUnitSupervisor(task)) syncChain(rec);

    if (task.type === 'REGISTER') {
      // 📒 紀錄歸檔：自動登記到登記表（寫入在資料層的同一個交易，見 local-data-source 的 commit）
      rec.history.push({ ...systemEntry(task), action: 'register', note: '登記到登記表' });
      out.events.push({ type: 'register', recordId: rec.id, taskId: task.id, label: task.label, registerId: task.register_id, map: task.register_map || {} });
      st.status = 'done';
      return;
    }

    if (task.type === 'NOTIFY') {
      const recipients = resolveSlots(task.targets, users(), rec, org);
      // 通知內容可以放 {下週三}、{可提供時間}（前面的人填的）…；給別人（例如倉庫）的加「（申請人・單位）」＋完整品項
      const raw = task.notify_text || '';
      const head = `【${rec.snapshot.name}】${rec.id}｜${raw ? fillHead(rec, raw) : task.label}`;
      const [self, others] = splitApplicant(rec, recipients);
      if (others.length) send(rec, others, `${head}${whoOf(rec, raw)}${summaryTail(rec, raw)}`, out);
      if (self.length) send(rec, self, `${head}${summaryTail(rec, raw)}`, out);
      const names = recipients.map(displayName).join('、') || '（無對象）';
      rec.history.push({ ...systemEntry(task), action: 'notify', note: `已通知：${names}` });
      out.events.push({ type: 'notify', recordId: rec.id, label: task.label, names });
      st.status = 'done';
      return;
    }

    if (task.mode === 'round_robin') {
      // 輪流分派：候選人依 id 排序，接續上一次分派的下一位
      const candidates = resolveSlots(task.assignees, users(), rec, org).sort((a, b) => a.id.localeCompare(b.id));
      if (candidates.length) {
        const key = `${rec.workflowId}:${task.id}${task.assignees.some(isSupervisorSlot) ? `:${rec.unitId || ''}` : ''}`;
        const last = out.rotations[key] ?? rotation.last(key);
        const pick = candidates[(candidates.findIndex((u) => u.id === last) + 1) % candidates.length];
        out.rotations[key] = pick.id;
        st.slots = [userSlot(pick.id)];
        rec.history.push({ ...systemEntry(task), action: 'assign', note: `輪流分派給：${displayName(pick)}` });
      }
    } else {
      st.slots = [...task.assignees];
    }
    announceTurn(rec, task, st, out);
  }

  /** 歸檔到流程指定的歸檔目標：產生歸檔編號、保存期限，並通知設定的對象 */
  function archiveRecord(rec, out) {
    const cfg = rec.snapshot.archive || {};
    const target = cfg.target_id ? archives.find(cfg.target_id) : null;
    const t = now();
    let note = '未指定歸檔目標';
    if (target) {
      const key = archiveSeqKey(target.id, t);
      const seq = (out.sequences[key] ?? sequences.last(key) ?? 0) + 1;
      out.sequences[key] = seq;
      rec.archive = buildArchive(target, t, seq);
      note = `歸檔至「${target.name}」・編號 ${rec.archive.archiveNo}${rec.archive.location ? `・存放：${rec.archive.location}` : ''}`;
    }
    rec.history.push({
      stageIndex: rec.snapshot.stages.length, taskId: 'archive', type: 'ARCHIVE', label: '歷史歸檔',
      actorId: 'system', actorName: '系統', time: t, action: 'archive', note,
    });
    const recipients = resolveSlots(cfg.notify || [], users(), rec, org);
    if (recipients.length) {
      send(rec, recipients, `【${rec.snapshot.name}】${rec.id}｜已歸檔${rec.archive ? `至「${rec.archive.targetName}」（${rec.archive.archiveNo}）` : ''}`, out);
    }
    out.events.push({ type: 'archive', recordId: rec.id, label: '歷史歸檔', archiveNo: rec.archive?.archiveNo || '', targetName: rec.archive?.targetName || '' });
  }

  /**
   * 扣庫存：流程設定的「扣庫存步驟」完成時呼叫；一張單好幾樣就全部一起扣
   * 任何一樣庫存不足或沒有這個品項就擋下（整個動作不會生效，一樣都不扣）
   * @returns {string} 寫在歷程上的說明，例如「已出庫 3 箱，結存 9 箱」
   */
  function deductStock(rec, out, actor) {
    if (rec.snapshot.inventory?.direction === 'in') return receiveStock(rec, out, actor);
    const lines = recordLines(rec);
    if (!lines.length) throw Errors.conflict('這張單沒有要領的品項');
    const rows = lines.map((l) => {
      const item = inventory.find(l.warehouseId, l.item);
      const whName = inventory.warehouse(l.warehouseId)?.name || rec.warehouseName || '庫存';
      if (!item) throw Errors.conflict(`${whName}沒有「${l.item}」這個品項（或已停用），請先到「📦 庫存」建立`);
      if (l.qty > item.stock) throw Errors.conflict(`庫存不足：「${l.item}」只剩 ${item.stock} ${item.unit}，這張單需要 ${l.qty} ${item.unit}，請先登記進貨`);
      return { l, item };
    });
    const t = now();
    const done = rows.map(({ l, item }) => {
      const balanceAfter = item.stock - l.qty;
      out.stock.push({
        itemId: item.id, itemName: item.name, type: 'OUT', qty: l.qty, balanceAfter, recordId: rec.id,
        note: `${rec.snapshot.name}・${rec.applicantName}`, actorId: actor.id, actorName: actor.name, time: t,
      });
      return { itemId: item.id, itemName: item.name, unit: item.unit, qty: l.qty, balanceAfter, warehouseId: l.warehouseId };
    });
    // 只有一樣：沿用原本的格式（itemName、qty…）；好幾樣：lines
    rec.stockOut = done.length === 1 ? { ...done[0], lines: done, time: t } : { lines: done, time: t };
    if (done.length === 1) return `已出庫 ${done[0].qty} ${done[0].unit}，結存 ${done[0].balanceAfter} ${done[0].unit}`;
    return `已出庫 ${done.length} 樣：${done.map((d) => `${d.itemName} ${d.qty} ${d.unit}（結存 ${d.balanceAfter}）`).join('、')}`;
  }

  /**
   * 🛒 補貨單：掛的那一步完成時「到貨入庫」（數量照單上的；沒有這個品項或已停用就擋下）
   * 記在 rec.stockOut（in: true），沿用出庫的檢查：入庫後不能撤回、退回、改品項數量
   */
  function receiveStock(rec, out, actor) {
    const lines = recordLines(rec);
    if (!lines.length) throw Errors.conflict('這張單沒有要補的品項');
    const rows = lines.map((l) => {
      const item = inventory.find(l.warehouseId, l.item);
      const whName = inventory.warehouse(l.warehouseId)?.name || rec.warehouseName || '庫存';
      if (!item) throw Errors.conflict(`${whName}沒有「${l.item}」這個品項（或已停用），請先到「📦 庫存」建立`);
      return { l, item };
    });
    const t = now();
    const done = rows.map(({ l, item }) => {
      const balanceAfter = item.stock + l.qty;
      out.stock.push({
        itemId: item.id, itemName: item.name, type: 'IN', qty: l.qty, balanceAfter, recordId: rec.id,
        note: `${rec.snapshot.name} ${rec.id}・${rec.applicantName}`, actorId: actor.id, actorName: actor.name, time: t,
      });
      return { itemId: item.id, itemName: item.name, unit: item.unit, qty: l.qty, balanceAfter, warehouseId: l.warehouseId };
    });
    rec.stockOut = done.length === 1 ? { ...done[0], lines: done, time: t, in: true } : { lines: done, time: t, in: true };
    if (done.length === 1) return `已入庫 ${done[0].qty} ${done[0].unit}，結存 ${done[0].balanceAfter} ${done[0].unit}`;
    return `已入庫 ${done.length} 樣：${done.map((d) => `${d.itemName} ${d.qty} ${d.unit}（結存 ${d.balanceAfter}）`).join('、')}`;
  }

  /**
   * 審核／確認完成時自動扣：扣不下去（例如盤點後帳上變少）不擋按的人，
   * 在下一關插入「⚠ 補扣帳」給倉庫管理人員，之後改由那一步扣（快照的 deduct_task_id 指過去）
   * @returns {{ stock?: string, stockFail?: string }} 寫在歷程上
   */
  function autoDeduct(rec, def, out, actor) {
    const what = recordLines(rec).map((l) => `${l.item} × ${l.qty}`).join('、');
    try {
      const stock = deductStock(rec, out, actor);
      out.events.push({ type: rec.stockOut?.in ? 'stockin' : 'stockout', recordId: rec.id, label: what });
      return { stock };
    } catch (err) {
      if (err?.code !== 'CONFLICT') throw err;
      const restock = rec.snapshot.inventory?.direction === 'in';
      const fix = {
        id: STOCK_FIX_ID, type: 'EXECUTE', label: restock ? '⚠ 補入庫' : '⚠ 補扣帳', assignees: [WAREHOUSE_MANAGERS], mode: 'any',
        action_text: restock ? '已補入庫' : '已補扣帳', require_note: false, notify_assignee: true,
      };
      if (!findTask(rec, STOCK_FIX_ID)) rec.snapshot.stages.splice(def.stageIndex + 1, 0, { tasks: [fix] });
      rec.snapshot.inventory = { ...rec.snapshot.inventory, deduct_task_id: STOCK_FIX_ID };
      out.events.push({ type: 'stockfix', recordId: rec.id, label: what, restock });
      // 不寫數字（按的人可能看不到庫存）；倉庫管理人員補扣時畫面會列出帳上數字
      return { stockFail: restock ? '倉庫裡沒有這個品項（或已停用），已交給倉庫管理人員補入庫' : '帳上庫存不夠扣（或品項已停用），已交給倉庫管理人員補扣帳' };
    }
  }

  /** 啟動目前階段；階段完成就往下，全部完成則歸檔 */
  function advance(rec, out) {
    const stages = rec.snapshot.stages;
    while (rec.stageIndex < stages.length) {
      const tasks = stages[rec.stageIndex].tasks.map((t) => ({ ...t, stageIndex: rec.stageIndex, stageWhen: stages[rec.stageIndex].when, stageOtherwise: !!stages[rec.stageIndex].otherwise }));
      // 「否則」的步驟最後判斷（要先知道同一階段有條件的分岔有沒有走）
      [...tasks.filter((t) => !t.otherwise), ...tasks.filter((t) => t.otherwise)].forEach((t) => { if (!rec.tasks[t.id]) activateTask(rec, t, out); });
      if (tasks.every((t) => rec.tasks[t.id].status === 'done')) {
        rec.stageIndex++;
        continue;
      }
      // 只看這一輪（退回補正、重新送出之後從頭算）
      const round = rec.history.slice(Math.max(0, rec.history.map((h) => h.action).lastIndexOf('resubmit')));
      const hadManual = round.some((h) => ['approve', 'execute', 'confirm', 'problem'].includes(h.action));
      rec.status = hadManual ? 'IN_PROGRESS' : 'PENDING';
      return;
    }
    if (rec.rejected) { // 駁回後走了「駁回時」的路：走完算駁回
      rec.status = 'REJECTED';
      if (rec.snapshot.archive?.include_rejected) archiveRecord(rec, out);
      return;
    }
    rec.status = 'COMPLETED';
    archiveRecord(rec, out);
  }

  /** 後面的箭頭有沒有寫「這一步駁回了」：有的話駁回不直接結束，改走那條路 */
  const laterRoutesReject = (rec, def) => (rec.snapshot.stages || []).some((stg, si) => si > def.stageIndex
    && (routesReject(stg.when, def.id) || stg.tasks.some((t) => routesReject(t.when, def.id))
      || elseRoutesReject(rec.snapshot.stages, si, def.id) || stg.tasks.some((t) => t.otherwise && elseRoutesReject(rec.snapshot.stages, si, def.id, t))));

  /**
   * 駁回（有人按駁回，或逾時自動駁回）
   *   後面有「駁回時」的路 → 這一步算走完（結果＝駁回），流程往駁回的路走；沒有 → 整張單結束
   */
  function rejectTask(rec, def, st, out, note = '') {
    out.notifications.push({
      userId: rec.applicantId, recordId: rec.id,
      text: `【${rec.snapshot.name}】${rec.id}｜${def.reject_notify ? fillHead(rec, def.reject_notify) : '申請已被駁回'}${note ? `：${note}` : ''}`, // 駁回時通知申請人的話可以自訂
    });
    out.events.push({ type: 'reject', recordId: rec.id, label: def.label });
    if (laterRoutesReject(rec, def)) {
      st.status = 'done';
      st.result = 'rejected';
      rec.rejected = { taskId: def.id, label: def.label };
      advance(rec, out);
      return;
    }
    st.status = 'rejected';
    Object.values(rec.tasks).forEach((s) => { if (s.status === 'active') s.status = 'cancelled'; }); // 同階段其他步驟一併取消
    rec.status = 'REJECTED';
    if (rec.snapshot.archive?.include_rejected) archiveRecord(rec, out); // 駁回的單據也歸檔
  }

  const newOut = () => ({ notifications: [], events: [], rotations: {}, sequences: {}, stock: [] });

  /**
   * 「確認」回報有問題時要通知誰：
   *   前一個有人經手的階段裡，實際按下核准／完成／確認的人（例如發東西、扣帳的倉庫管理人員）
   *   ＋ 流程設定「有問題時另外通知」的對象；都沒有時，有庫存連動就通知倉庫管理人員
   */
  function problemRecipients(rec, def) {
    const manual = rec.history.filter((h) => ['approve', 'execute', 'confirm'].includes(h.action)
      && h.stageIndex < def.stageIndex && h.actorId && h.actorId !== 'system');
    const lastStage = Math.max(-1, ...manual.map((h) => h.stageIndex));
    const ids = new Set(manual.filter((h) => h.stageIndex === lastStage).map((h) => h.actorId));
    let list = [...users().filter((u) => u.active && ids.has(u.id)), ...resolveSlots(def.problem_notify || [], users(), rec, org)];
    if (!list.length && rec.warehouseManagers?.length) list = resolveSlots([WAREHOUSE_MANAGERS], users(), rec, org);
    return list.filter((u, i) => list.findIndex((x) => x.id === u.id) === i);
  }

  /**
   * 建立單據並推進
   * @param {{ id: string, workflow: object, data: object, user: object, unit?: object|null, quota?: object|null }} p
   *   data 須已通過 validateFormData；quota 為 checkQuota 的結果（超量時另含 reason、supervisors）
   */
  function create({ id, workflow, data, user, unit = null, quota = null, previous = null, warehouseId = '', filedBy = null }) {
    if (!workflow) throw Errors.notFound('找不到流程');
    if (!access.canStart(user, workflow.id)) throw Errors.forbidden('您沒有發起此流程的權限，或流程已停用');
    const t = now();
    const name = displayName(user);
    const record = {
      id, workflowId: workflow.id, snapshot: snapshotOf(workflow, users(), org),
      applicantId: user.id, applicantName: name,
      unitId: unit?.id || null, unitName: unit?.name || '', unitSupervisors: supervisorsOf(unit?.id), supervisorChain: chainOf(unit?.id, user.id),
      data, status: 'PENDING', stageIndex: 0, tasks: {}, watchers: [], people: { [user.id]: name },
      createdAt: t, updatedAt: t,
      history: [{ stageIndex: -1, taskId: 'form', type: 'FORM', label: '建立單據', actorId: user.id, actorName: name, time: t, action: 'submit', note: '' }],
    };
    // 🤝 幫別人填單：申請人是 Y（審核、通知、上限都照 Y），送出的是 X
    const by = filedBy && filedBy.id !== user.id ? filedBy : null;
    if (by) {
      const byName = displayName(by);
      record.filedBy = { id: by.id, name: byName };
      record.people[by.id] = byName;
      Object.assign(record.history[0], { actorId: by.id, actorName: byName, onBehalfOf: name, note: `由 ${byName} 代 ${name} 申請` });
    }
    if (quota?.applies) {
      const { supervisors, supervisorNames, ...info } = quota;
      record.quota = info;
      if (quota.over) {
        // 超量：保留申請資訊，並在流程最前面加一關「超量審核」給單位主管
        record.quota.decision = 'pending';
        record.history[0].note = `超量申請：${quotaSummary(quota)}｜需求說明：${quota.reason}`;
        record.snapshot.stages.unshift({ tasks: [{
          id: QUOTA_TASK_ID, type: 'APPROVE', label: '超量審核', gate: 'quota',
          assignees: [UNIT_SUPERVISOR], mode: 'any', notify_assignee: true, exclude_applicant: true,
        }] });
      }
    }
    if (previous) {
      // 補正後重新送出：同一個單號；原本的紀錄都留著，接著寫「補正後重新送出（改了哪些）」，再從第一關重新跑
      const changes = changedFields(workflow, previous.data, data);
      const first = record.history[0];
      record.history = [...previous.history, {
        ...first, label: '補正後重新送出', action: 'resubmit',
        note: [changes.length ? `修改：${changes.join('；')}` : '沒有修改內容', first.note].filter(Boolean).join('｜'),
      }];
      record.createdAt = previous.createdAt;
      record.people = { ...(previous.people || {}), ...record.people };
      record.watchers = [...new Set(previous.watchers || [])];
      record.returns = [...(previous.returns || []), previous.returned].filter(Boolean);
      if (previous.filedBy && !record.filedBy) record.filedBy = previous.filedBy; // 原本是別人幫他填的，補正後還是記著
    }
    remember(record, users().filter((u) => record.unitSupervisors.includes(u.id) || record.supervisorChain.some((ids) => ids.includes(u.id)))); // 單據上顯示主管姓名用
    if (record.snapshot.inventory?.enabled) {
      // 從哪個倉庫領、誰是倉庫管理人員（「倉庫管理人員」關卡依此決定；倉庫設定異動時會同步進行中的單）
      // 業務連了好幾個倉庫：看選的品項在哪個倉庫（同名品項兩邊都有時要指定）；補正時沿用原本的倉庫
      // 一張單好幾樣（品項清單）：每一樣各自看在哪個倉庫；「倉庫管理人員」＝這些倉庫的管理人員
      const cfg = record.snapshot.inventory;
      const fields = record.snapshot.fields;
      const multi = multiItem(cfg, fields);
      const ids = warehouseIdsOf(cfg);
      const before = previous ? recordLines(previous) : [];
      const lines = linesOf(cfg, fields, data, '').map((l) => {
        const was = before.find((p) => p.item === l.item)?.warehouseId || '';
        const keep = was && ids.includes(was) && inventory.find(was, l.item) ? was : '';
        const picked = pickWarehouse(cfg, l.item, l.warehouseId || warehouseId || keep, inventory.find);
        if (picked.error) throw Errors.invalid(picked.error, { [cfg.item_field]: picked.error });
        return { ...l, warehouseId: picked.id };
      });
      if (multi) record.data = { ...data, [cfg.item_field]: lines };
      const whIds = lines.length ? [...new Set(lines.map((l) => l.warehouseId).filter(Boolean))]
        : [pickWarehouse(cfg, '', warehouseId, inventory.find).id].filter(Boolean);
      const whs = whIds.map((id) => inventory.warehouse(id)).filter(Boolean);
      record.warehouseId = whIds[0] || '';
      record.warehouseIds = whIds;
      record.warehouseName = whs.map((w) => w.name).join('、');
      record.warehouseManagers = [...new Set(whs.flatMap((w) => w.managerIds || []))].filter((uid) => users().some((u) => u.id === uid && u.active));
      remember(record, users().filter((u) => record.warehouseManagers.includes(u.id)));
      assertEnoughStock(record);
    }
    const lowStock = lowStockAlerts(record);
    const out = newOut();
    // 這張申請讓「剩餘可領」跌破最低庫存 → 提早通知那個倉庫的管理人員補貨（同一個倉庫的併成一則）
    [...new Set(lowStock.map((a) => a.warehouseId))].forEach((whId) => {
      const text = lowStock.filter((a) => a.warehouseId === whId).map((a) => a.text).join('；');
      inventory.lowStockRecipients(whId).forEach((u) => out.notifications.push({ userId: u.id, recordId: record.id, text }));
    });
    lowStock.forEach((a) => out.events.push({ type: 'lowstock', recordId: record.id, label: a.name, names: a.left, warehouseId: a.warehouseId }));
    // 🤝 別人幫他填的：讓申請人知道有這張單（之後的進度照樣通知他）
    if (record.filedBy) send(record, users().filter((u) => u.id === record.applicantId), `【${record.snapshot.name}】${record.id}｜🤝 ${record.filedBy.name}幫你送出了申請：${fullSummaryOf(record)}`, out);
    advance(record, out);
    return { record, ...out };
  }

  /**
   * 送單時：剩餘可領不夠就擋下，不能申請（剩餘可領 = 倉庫實際數量 − 已申請未領）；好幾樣時每一樣都要夠
   * 錯誤的 details.stock 帶有數字（第一個不夠的那一樣），前端可以顯示「通知倉庫管理人員補貨」
   */
  function assertEnoughStock(rec) {
    const cfg = rec.snapshot.inventory;
    const lines = recordLines(rec);
    if (!lines.length) throw Errors.invalid('請選擇要申請的品項', { [cfg.item_field]: '請選擇要申請的品項' });
    for (const l of lines) {
      const whName = inventory.warehouse(l.warehouseId)?.name || rec.warehouseName || '倉庫';
      const item = inventory.find(l.warehouseId, l.item);
      if (!item) throw Errors.invalid(`「${l.item}」目前不能申請（${whName}沒有這個品項，或已停用）`);
      if (cfg.direction === 'in') continue; // 🛒 補貨：要補多少都可以
      const available = item.stock - inventory.reservedOf(l.warehouseId, l.item);
      if (l.qty > available) {
        // 訊息不帶數字（庫存數量不是每個人都能看）；數字放在 details，由資料層依權限決定要不要給
        throw Errors.conflict(
          `庫存不夠，不能申請「${l.item}」× ${l.qty}：請減少數量，或通知倉庫管理人員補貨`,
          { stock: { warehouseId: l.warehouseId, warehouseName: whName, item: l.item, unit: item.unit, qty: l.qty, available: Math.max(available, 0) } },
        );
      }
    }
  }

  /** 送單時：這張申請會讓哪些東西的「剩餘可領」跌破最低庫存（每一樣各自看） */
  function lowStockAlerts(rec) {
    if (!rec.snapshot.inventory?.enabled || rec.snapshot.inventory.direction === 'in') return [];
    return recordLines(rec).map((l) => {
      const item = inventory.find(l.warehouseId, l.item);
      if (!item) return null;
      const before = item.stock - inventory.reservedOf(l.warehouseId, l.item);
      const after = before - l.qty;
      if (!crossesLow(before, after, item.safety_stock)) return null;
      const whName = inventory.warehouse(l.warehouseId)?.name || rec.warehouseName || '庫存';
      return {
        warehouseId: l.warehouseId, name: item.name, left: `${Math.max(after, 0)} ${item.unit}`,
        text: `【${whName}】${item.name} ${termOf(terms, 'stock.available')} ${after} ${item.unit}${item.safety_stock ? `，低於${termOf(terms, 'stock.minimum')} ${item.safety_stock}` : ''}（${termOf(terms, 'stock.onHand')} ${item.stock}），請安排進貨`,
      };
    }).filter(Boolean);
  }

  /**
   * 處理某個步驟
   * @param {object} original 資料庫中目前的單據（不會被修改）
   * @param {{ taskId: string, decision: 'approve'|'reject'|'execute', note?: string }} action
   */
  function act(original, user, { taskId, decision, note = '', data = null, deadlines = null, to = '' } = {}) {
    if (!original?.snapshot) throw Errors.notFound('找不到此單據的流程');
    const def = findTask(original, taskId);
    if (!def) throw Errors.notFound('找不到此步驟');
    if (!access.canActTask(user, original, taskId)) throw Errors.forbidden('您沒有處理此步驟的權限，或單據狀態已變更');
    note = String(note ?? '').trim();
    if (note.length > MAX_NOTE_LENGTH) throw Errors.invalid(`備註最多 ${MAX_NOTE_LENGTH} 字`);

    const rec = JSON.parse(JSON.stringify(original));
    const st = rec.tasks[taskId];
    const out = newOut();
    // 職務代理：代請假的人處理 →「陳美玲 堂長（代 王小明）」
    const on = access.isAssignee(user, original, taskId) ? null : access.delegateFor?.(user, original, taskId) || null;
    const actorName = displayName(user) + (access.isProxy(user, original, taskId) ? '（代理）' : on ? `（代 ${on.name}）` : '');
    const entry = {
      stageIndex: def.stageIndex, taskId, type: def.type, label: def.label,
      actorId: user.id, actorName, time: now(), note, ...(on ? { onBehalfOf: on.id, onBehalfOfName: displayName(on) } : {}),
    };
    remember(rec, [user]);
    // 途中才填的欄位（掛在這一步）：按核准／完成／確認時一起填；退回、駁回、回報問題不用填
    const fillFields = (rec.snapshot.fields || []).filter((f) => f.fill_at === taskId);
    if (fillFields.length && ['approve', 'execute', 'confirm'].includes(decision)) {
      const { ok, data: filled, errors } = validateFormData(rec.snapshot, data || {}, { step: taskId });
      if (!ok) throw Errors.invalid('請先填好這一步要填的欄位', errors);
      Object.assign(rec.data, filled);
      applyCalcs(rec.snapshot.fields || [], rec.data); // 🧮 途中填的數字也會影響計算欄位
      entry.filled = fillFields.map((f) => ({ key: f.key, label: f.label, text: fieldText(f, filled[f.key]) })).filter((x) => x.text);
    }
    // ⏰ 這一步的人定後面某些步驟的期限（流程設定 set_by）：按核准／完成／確認時一起送；沒送＝用流程的預設值
    const dlTargets = ['approve', 'execute', 'confirm'].includes(decision) ? deadlineTargets(rec.snapshot, taskId) : [];
    if (dlTargets.length && deadlines && typeof deadlines === 'object') {
      const set = [];
      dlTargets.forEach((t) => {
        if (deadlines[t.id] === undefined) return;
        const { value, error } = cleanDeadline(deadlines[t.id]);
        if (error) throw Errors.invalid(`「${t.label}」的${error}`, { [`deadline:${t.id}`]: error });
        if (!value) return;
        rec.deadlines = { ...(rec.deadlines || {}), [t.id]: { ...value, byId: user.id, byName: displayName(user), time: entry.time } };
        set.push({ taskId: t.id, label: t.label, text: value.off ? '不設期限' : `${value.after} ${TIMEOUT_UNITS[value.unit]}` });
      });
      if (set.length) entry.deadlines = set;
    }
    if (def.gate === 'quota' && rec.quota && (decision === 'approve' || decision === 'reject')) {
      // 超量審核的結果永久保留在單據上（核准也留紀錄）
      Object.assign(rec.quota, {
        decision: decision === 'approve' ? 'approved' : 'rejected',
        decidedById: user.id, decidedBy: actorName, decidedAt: entry.time, decisionNote: note,
      });
    }

    if (decision === 'return' && ['APPROVE', 'EXECUTE'].includes(def.type) && to) {
      returnToStep(original, rec, def, String(to), entry, actorName, user, out);
    } else if (decision === 'return' && ['APPROVE', 'EXECUTE'].includes(def.type)) {
      // 退回補正：不結束這張單，請申請人修改後重新送出
      if (!note) throw Errors.invalid('請說明要補正什麼（申請人會看到）');
      if (rec.stockOut) throw Errors.conflict(rec.stockOut.in ? '已經入庫了，不能退回補正' : '東西已經出庫了，不能退回補正');
      const waiting = activeTasks(original).filter((x) => x.def.id !== taskId)
        .flatMap(({ def: d }) => currentAssignees(rec, d, rec.tasks[d.id])).filter((u) => u.id !== user.id);
      rec.history.push({ ...entry, action: 'return' });
      Object.values(rec.tasks).forEach((s) => { if (s.status === 'active') s.status = 'cancelled'; });
      rec.status = 'RETURNED';
      rec.returned = { taskId, label: def.label, byId: user.id, byName: actorName, time: entry.time, note };
      out.notifications.push({
        userId: rec.applicantId, recordId: rec.id,
        text: `【${rec.snapshot.name}】${rec.id}｜↩ ${def.return_notify ? fillText(rec, def.return_notify) : '被退回補正'}（${def.label}・${actorName}）：${note}${def.return_notify ? '' : '。請修改後重新送出'}`, // 退回時通知申請人的話可以自訂
        cat: 'todo', // 要申請人改好重送：自訂的文字也分到「📥 要我處理」
      });
      // 同時在等的其他步驟（同一階段）：先不用處理
      const others = waiting.filter((u, i) => waiting.findIndex((x) => x.id === u.id) === i);
      if (others.length) send(rec, others, `【${rec.snapshot.name}】${rec.id}｜已退回申請人補正，先不用處理；補正後會重新送出`, out);
      out.events.push({ type: 'return', recordId: rec.id, label: def.label });
    } else if (def.type === 'APPROVE' && decision === 'reject') {
      rec.history.push({ ...entry, action: 'reject' });
      rejectTask(rec, def, st, out, note);
    } else if (def.type === 'APPROVE' && decision === 'approve') {
      // ➕ 臨時加簽／會簽的人核准：只算他那一份；原本的人都核准了才輪到「加簽」的人
      const pend = pendingExtras(st);
      const ex = pend.find((x) => x.userId === user.id || (on && x.userId === on.id)) || (st.baseDone ? pend[0] : null);
      st.approvals.push({ userId: user.id, name: actorName, time: entry.time, note, ...(on ? { onBehalfOf: on.id } : {}), ...(ex ? { extra: ex.kind } : {}) });
      const sequential = def.mode === 'sequential';
      if (ex) {
        Object.assign(ex, { done: true, doneAt: entry.time, doneBy: actorName });
        rec.history.push({ ...entry, action: 'approve', sign: ex.kind });
      } else {
        rec.history.push({ ...entry, action: 'approve', ...(sequential ? { progress: `${st.pointer + 1}/${st.slots.length}` } : {}) });
        delete st.override; // 逾時轉給別人的那一位處理完了
        if (sequential) {
          st.pointer++;                 // 換下一位審核
          skipRepeatedApprovers(rec, def, st);
        }
        if (sequential && st.pointer < st.slots.length) announceTurn(rec, def, st, out);
        else { st.baseDone = true; announceExtras(rec, def, st, out); }
      }
      finishApprove(rec, def, st, out, { id: user.id, name: actorName });
    } else if (def.type === 'EXECUTE' && decision === 'execute') {
      if (def.require_note && !note) throw Errors.invalid('此步驟必須填寫處理備註');
      const inv = rec.snapshot.inventory;
      const stockNote = inv?.enabled && inv.deduct_task_id === def.id && !rec.stockOut
        ? deductStock(rec, out, { id: user.id, name: actorName }) : '';
      rec.history.push({ ...entry, action: 'execute', ...(stockNote ? { stock: stockNote } : {}) });
      st.status = 'done';
      advance(rec, out);
    } else if (def.type === 'CONFIRM' && decision === 'confirm') {
      const hadProblem = st.problem;
      // 扣庫存掛在這一步：確認沒問題時扣（例如申請人按「已領到」）
      const stock = deductTaskOf(rec.snapshot) === def.id && !rec.stockOut ? autoDeduct(rec, def, out, { id: user.id, name: actorName }) : {};
      rec.history.push({ ...entry, action: 'confirm', ...(hadProblem ? { resolved: true } : {}), ...stock });
      st.problem = null;
      st.status = 'done';
      if (hadProblem) {
        // 之前回報過問題 → 告訴處理的人「已經確認沒問題了」
        const to = problemRecipients(rec, def).filter((u) => u.id !== user.id);
        send(rec, to, `【${rec.snapshot.name}】${rec.id}｜👍 ${actorName}已確認「${def.label}」沒問題了`, out);
      }
      advance(rec, out);
    } else if (def.type === 'CONFIRM' && decision === 'problem') {
      if (!note) throw Errors.invalid('請說明是什麼問題（例：數量少了 2 串）');
      st.problem = { userId: user.id, name: actorName, time: entry.time, note };
      st.hadProblem = true; // 箭頭條件「回報過問題」用
      const to = problemRecipients(rec, def).filter((u) => u.id !== user.id);
      rec.history.push({ ...entry, action: 'problem', names: to.map(displayName).join('、') });
      send(rec, to, `【${rec.snapshot.name}】${rec.id}｜⚠️ ${actorName}回報「${def.label}」有問題：${note}`, out);
      out.events.push({ type: 'problem', recordId: rec.id, label: def.label, names: to.map(displayName).join('、') });
      rec.status = 'IN_PROGRESS';
    } else {
      throw Errors.invalid('此步驟不支援這個動作');
    }
    rec.updatedAt = now();
    return { record: rec, ...out };
  }

  /**
   * ↩ 退回到前面某一步：那一步重新處理（通知當時負責的人），它後面的步驟（含現在這一步）都清掉，之後照流程再走一次
   *   之前的紀錄都留在歷程；歷程這一筆記 to（退回給哪一步）、reset（哪些步驟重來）
   */
  function returnToStep(original, rec, def, to, entry, actorName, user, out) {
    if (!entry.note) throw Errors.invalid('請說明要重新處理什麼（對方會看到）');
    const target = returnTargets(original, def.id).steps.find((x) => x.id === to);
    if (!target) throw Errors.conflict('不能退回到這一步（還沒做過、被略過，或東西已經出庫）');
    const tdef = findTask(rec, to);
    // 同時在等的其他步驟（同一階段）：先不用處理
    const waiting = activeTasks(original).filter((x) => x.def.id !== def.id)
      .flatMap(({ def: d }) => currentAssignees(rec, d, rec.tasks[d.id])).filter((u) => u.id !== user.id);
    const prev = original.tasks[to];
    const reset = [];
    rec.snapshot.stages.forEach((stg, si) => stg.tasks.forEach((t) => {
      if ((si > tdef.stageIndex || t.id === to) && rec.tasks[t.id]) { reset.push(t.id); delete rec.tasks[t.id]; }
    }));
    if (rec.rejected && (findTask(rec, rec.rejected.taskId)?.stageIndex ?? -1) >= tdef.stageIndex) delete rec.rejected; // 駁回的那一步要重來
    rec.history.push({ ...entry, action: 'return', to: { taskId: to, label: tdef.label }, reset });
    rec.stageIndex = tdef.stageIndex;
    const st = {
      status: 'active', pointer: 0, approvals: [], since: now(), redo: true,
      slots: tdef.mode === 'round_robin' && prev?.slots?.length ? [...prev.slots] : [...(tdef.assignees || [])], // 輪流分派：還是給原本那一位
    };
    if (usesUnitSupervisor(tdef)) syncChain(rec);
    rec.tasks[to] = st;
    const verb = { APPROVE: '審核', CONFIRM: '確認' }[tdef.type] || '處理';
    announceTurn(rec, tdef, st, out, { lead: `↩ ${actorName}從「${def.label}」退回，請重新${verb}「${tdef.label}」`, tail: `｜💬 ${entry.note}` });
    const others = waiting.filter((u, i) => waiting.findIndex((x) => x.id === u.id) === i);
    if (others.length) send(rec, others, `【${rec.snapshot.name}】${rec.id}｜已退回到「${tdef.label}」重新處理，先不用處理；輪到時會再通知`, out);
    out.events.push({ type: 'return', recordId: rec.id, label: def.label, to: tdef.label });
    rec.status = 'IN_PROGRESS';
  }

  /** 原本的人都核准、臨時加的也都簽了 → 這一步完成（扣庫存掛在這一步就這時候扣）；還沒 → 繼續等 */
  function finishApprove(rec, def, st, out, actor) {
    if (!st.baseDone || pendingExtras(st).length) { rec.status = 'IN_PROGRESS'; return; }
    if (deductTaskOf(rec.snapshot) === def.id && !rec.stockOut) Object.assign(rec.history[rec.history.length - 1], autoDeduct(rec, def, out, actor));
    st.status = 'done';
    advance(rec, out);
  }
  /** 輪到臨時加簽／會簽的人：通知一次 */
  function announceExtras(rec, def, st, out) {
    pendingExtras(st).filter((x) => !x.notified).forEach((x) => {
      const u = users().find((p) => p.id === x.userId && p.active);
      x.notified = true;
      if (!u) return;
      send(rec, [u], `【${rec.snapshot.name}】${rec.id}｜${x.addedByName}請你${SIGN_KINDS[x.kind].verb}「${def.label}」：${fullSummaryOf(rec)}${x.note ? `｜${x.note}` : ''}`, out);
    });
  }

  /**
   * ➕ 審核到一半，臨時請某人加簽或會簽（事先沒排在流程裡的）
   *   會簽（cosign）：現在就一起審；加簽（after）：原本的人都核准後再給他審。加的人都核准，這一步才算通過；任何一位駁回照駁回處理
   *   誰可以加：現在能處理這一步的人（負責人、加進來的人、代理）
   * @param {{ taskId: string, userId: string, kind: 'cosign'|'after', note?: string }} action
   */
  function addSigner(original, user, { taskId, userId, kind, note = '' } = {}) {
    if (!original?.snapshot) throw Errors.notFound('找不到此單據的流程');
    const def = findTask(original, taskId);
    if (!def || def.type !== 'APPROVE') throw Errors.invalid('只有「審核」可以臨時加簽或會簽');
    if (!access.canActTask(user, original, taskId)) throw Errors.forbidden('現在輪到你審核這一步，才能加人');
    if (!SIGN_KINDS[kind]) throw Errors.invalid('請選加簽或會簽');
    note = String(note ?? '').trim();
    if (note.length > MAX_NOTE_LENGTH) throw Errors.invalid(`要說的話最多 ${MAX_NOTE_LENGTH} 字`);
    const target = users().find((u) => u.id === userId && u.active);
    if (!target) throw Errors.invalid('請選要請誰簽（帳號要是啟用中的）');
    if (target.id === original.applicantId) throw Errors.invalid('不能請申請人自己審核');
    if (target.id === user.id) throw Errors.invalid('不能加自己');
    const st0 = original.tasks[taskId];
    if ((st0.approvals || []).some((a) => a.userId === target.id || a.onBehalfOf === target.id)) throw Errors.conflict(`${displayName(target)}已經核准過這一步了`);
    if ((st0.extra || []).some((x) => x.userId === target.id && !x.done)) throw Errors.conflict(`已經請${displayName(target)}簽了`);
    if ((st0.extra || []).length >= MAX_EXTRA_SIGNERS) throw Errors.conflict(`一個步驟最多臨時加 ${MAX_EXTRA_SIGNERS} 位`);
    const rec = JSON.parse(JSON.stringify(original));
    const st = rec.tasks[taskId];
    const out = newOut();
    const t = now();
    const actorName = displayName(user);
    st.extra = [...(st.extra || []), { userId: target.id, name: displayName(target), kind, addedById: user.id, addedByName: actorName, time: t, note, done: false }];
    remember(rec, [user, target]);
    watch(rec, [target]);
    rec.history.push({ stageIndex: def.stageIndex, taskId, type: def.type, label: def.label, actorId: user.id, actorName, time: t, action: 'addsign', sign: kind, names: displayName(target), note });
    announceExtras(rec, def, st, out);
    out.events.push({ type: 'addsign', recordId: rec.id, label: def.label, names: displayName(target) });
    rec.status = 'IN_PROGRESS';
    rec.updatedAt = t;
    return { record: rec, ...out };
  }

  /** 取消臨時加的人（還沒簽的；加的人自己，或能處理這一步的人）；剩下的都簽好了就算這一步完成 */
  function removeSigner(original, user, { taskId, userId } = {}) {
    if (!original?.snapshot) throw Errors.notFound('找不到此單據的流程');
    const def = findTask(original, taskId);
    const st0 = original.tasks?.[taskId];
    const x0 = (st0?.extra || []).find((x) => x.userId === userId && !x.done);
    if (!def || !x0 || st0.status !== 'active' || !isActive(original)) throw Errors.conflict('這一位已經簽了，或這一步已經結束');
    if (x0.addedById !== user.id && !access.canActTask(user, original, taskId)) throw Errors.forbidden('只有加他的人、或現在能審核這一步的人可以取消');
    const rec = JSON.parse(JSON.stringify(original));
    const st = rec.tasks[taskId];
    const out = newOut();
    const t = now();
    st.extra = st.extra.filter((x) => !(x.userId === userId && !x.done));
    rec.history.push({ stageIndex: def.stageIndex, taskId, type: def.type, label: def.label, actorId: user.id, actorName: displayName(user), time: t, action: 'unsign', names: x0.name });
    remember(rec, [user]);
    if (x0.notified) send(rec, users().filter((u) => u.id === userId), `【${rec.snapshot.name}】${rec.id}｜「${def.label}」不用請你${SIGN_KINDS[x0.kind].verb}了（${displayName(user)}取消）`, out);
    finishApprove(rec, def, st, out, { id: user.id, name: displayName(user) });
    rec.updatedAt = t;
    return { record: rec, ...out };
  }

  /**
   * 提醒確認：還沒確認的人收到通知（例如倉庫管理人員發完東西，請領的人確認有沒有領到）
   *   誰可以提醒：看得到這張單、但自己不是這一步負責人的人；同一步 10 分鐘最多提醒一次
   * @param {{ taskId: string, note?: string }} action note：要跟對方說的話（選填）
   */
  function remind(original, user, { taskId, note = '' } = {}) {
    if (!original?.snapshot) throw Errors.notFound('找不到此單據的流程');
    const def = findTask(original, taskId);
    const st0 = original.tasks?.[taskId];
    if (!def || def.type !== 'CONFIRM') throw Errors.invalid('只有「確認」步驟可以提醒');
    if (!isActive(original) || st0?.status !== 'active') throw Errors.conflict('這一步已經不需要確認了');
    if (!access.canView(user, original) || access.isAssignee(user, original, taskId)) throw Errors.forbidden('您不能提醒這一步');
    note = String(note ?? '').trim();
    if (note.length > MAX_NOTE_LENGTH) throw Errors.invalid(`要說的話最多 ${MAX_NOTE_LENGTH} 字`);
    const t = now();
    if (st0.remindedAt && Date.parse(t) - Date.parse(st0.remindedAt) < REMIND_GAP_MS) {
      throw Errors.conflict('剛剛已經提醒過了，請過 10 分鐘再提醒');
    }
    const rec = JSON.parse(JSON.stringify(original));
    const st = rec.tasks[taskId];
    const out = newOut();
    const people = currentAssignees(rec, def, st).filter((u) => u.id !== user.id);
    if (!people.length) throw Errors.conflict('現在沒有人負責這一步，請系統管理員代理確認');
    const actorName = displayName(user);
    const names = people.map(displayName).join('、');
    st.remindedAt = t;
    remember(rec, [user]);
    rec.history.push({
      stageIndex: def.stageIndex, taskId, type: def.type, label: def.label,
      actorId: user.id, actorName, time: t, action: 'remind', note, names,
    });
    send(rec, people, `【${rec.snapshot.name}】${rec.id}｜🔔 ${actorName}請你確認「${def.label}」：${fullSummaryOf(rec)}${note ? `｜${note}` : ''}`, out);
    out.events.push({ type: 'remind', recordId: rec.id, label: def.label, names });
    rec.updatedAt = t;
    return { record: rec, ...out };
  }

  /**
   * 退回補正後，申請人修改、重新送出：同一個單號，從第一關重新跑（上限、庫存都重新檢查）
   * @param {object} original 目前的單據（RETURNED）
   * @param {{ workflow: object, data: object, user: object, unit?: object|null, quota?: object|null }} p 跟 create 一樣
   */
  function resubmit(original, { workflow, data, user, unit = null, quota = null, warehouseId = '' }) {
    if (!original?.snapshot) throw Errors.notFound('找不到此單據');
    if (original.status !== 'RETURNED') throw Errors.conflict('這張單現在不是「退回補正」，不能重新送出');
    if (original.applicantId !== user.id) throw Errors.forbidden('只有申請人可以補正後重新送出');
    return create({ id: original.id, workflow, data, user, unit, quota, previous: original, warehouseId });
  }

  /**
   * ⏰ 逾時的通知／轉給對象展開成人：「負責這一步的人的主管」依現在負責的人找（他自己是主管就往上一個單位），不含負責的人自己
   */
  function timeoutPeople(rec, def, st, slots = []) {
    const plain = resolveSlots(slots.filter((x) => x !== ASSIGNEE_SUPERVISOR), users(), rec, org);
    if (!slots.includes(ASSIGNEE_SUPERVISOR)) return plain;
    const doing = currentAssignees(rec, def, st);
    const ids = new Set(doing.flatMap((u) => chainOf(u.unitId, u.id)[0] || []));
    doing.forEach((u) => ids.delete(u.id));
    const bosses = users().filter((u) => u.active && ids.has(u.id));
    return [...new Map([...plain, ...bosses].map((u) => [u.id, u])).values()];
  }

  /**
   * ⏰ 逾時：放太久沒人處理的步驟照流程設定處理（再提醒、通知、轉給別人、自動通過、自動駁回）
   *   可以好幾段（3 天提醒 → 7 天轉人 → 14 天通知主管）：每一段只觸發一次；伺服器停了一陣子、好幾段同時到期就依序處理
   * @returns {object|null} 跟 act 一樣的結果；沒有到期的就是 null
   */
  function checkTimeouts(original) {
    if (!original?.snapshot || !['PENDING', 'IN_PROGRESS'].includes(original.status)) return null;
    const t = Date.parse(now());
    // 期限由前面的人定的：用他定的（timeoutPlan 會把後面幾段一起挪）
    const due = activeTasks(original).map((x) => {
      const since = Date.parse(x.state.since || '');
      const levels = Number.isFinite(since) ? timeoutPlan(original, x.def).slice(timeoutDone(x.state)).filter((lv) => t - since >= lv.ms) : [];
      return { ...x, levels };
    }).filter((x) => x.levels.length);
    if (!due.length) return null;
    const rec = JSON.parse(JSON.stringify(original));
    const out = newOut();
    const sys = { id: 'system', name: '系統（逾時）' };
    due.forEach(({ def, levels }) => levels.forEach((to) => {
      const st = rec.tasks[def.id];
      if (st?.status !== 'active') return; // 前面處理的時候（或前一段自動通過）已經結束了
      st.timedOut = true;
      st.timeoutLevel = to.level + 1;
      // 轉給別人：先找負責的人的職務代理人（設定了、正在代理期間），沒有就轉給指定的人
      const before = to.action === 'reassign' ? baseAssignees(rec, def, st) : [];
      const deputies = to.action === 'reassign' && to.deputy !== false
        ? [...new Map(before.flatMap((p) => delegates.of(p.id) || []).filter((d) => d.active !== false && d.id !== rec.applicantId).map((d) => [d.id, d])).values()] : [];
      const targets = to.action === 'notify' || (to.action === 'reassign' && !deputies.length)
        ? timeoutPeople(rec, def, st, to.targets || []).filter((u) => to.action === 'notify' || u.id !== rec.applicantId) : deputies;
      const note = `⏰ ${describeTimeout(to, def.type, targets.map(displayName).join('、'), { later: to.level > 0 })}`;
      const entry = { ...systemEntry(def), action: 'timeout', note, ...(to.level > 0 ? { level: to.level + 1 } : {}) };
      const verb = { APPROVE: '審核', CONFIRM: '確認' }[def.type] || '處理';
      const late = `已經 ${to.after} ${to.unit === 'hour' ? '小時' : '天'}沒有${verb}`;
      if (to.action === 'reassign' && targets.length) {
        st.override = targets.map((u) => u.id);
        remember(rec, targets);
        watch(rec, targets);
        rec.history.push({ ...entry, note: `${note}（${deputies.length ? '職務代理人' : '指定的人'}）`, names: targets.map(displayName).join('、') });
        send(rec, targets, `【${rec.snapshot.name}】${rec.id}｜⏰「${def.label}」${late}（原本：${before.map(displayName).join('、') || '未指定'}），轉給你${verb}：${fullSummaryOf(rec)}`, out);
        send(rec, before.filter((u) => !targets.some((x) => x.id === u.id)), `【${rec.snapshot.name}】${rec.id}｜⏰「${def.label}」${late}，已轉給 ${targets.map(displayName).join('、')} ${verb}`, out);
      } else if (to.action === 'notify' && !targets.length) {
        // 要通知的人一個都找不到（例如負責的人沒有主管）：至少再提醒負責的人一次
        send(rec, currentAssignees(rec, def, st), `【${rec.snapshot.name}】${rec.id}｜⏰「${def.label}」${late}，請盡快處理：${fullSummaryOf(rec)}`, out);
        rec.history.push({ ...entry, note: `${note}（找不到要通知的人，改成再提醒一次）` });
      } else if (to.action === 'reassign') {
        // 沒有代理人、也沒有指定的人可以轉：至少再提醒一次
        send(rec, currentAssignees(rec, def, st), `【${rec.snapshot.name}】${rec.id}｜⏰「${def.label}」${late}，請盡快處理（找不到可以轉的人）：${fullSummaryOf(rec)}`, out);
        rec.history.push({ ...entry, note: `${note}（找不到可以轉的人，改成再提醒一次）` });
      } else if (to.action === 'remind' || to.action === 'notify') {
        const people = to.action === 'remind' ? currentAssignees(rec, def, st) : targets;
        const verb = { APPROVE: '審核', CONFIRM: '確認' }[def.type] || '處理';
        send(rec, people, `【${rec.snapshot.name}】${rec.id}｜⏰「${def.label}」已經 ${to.after} ${to.unit === 'hour' ? '小時' : '天'}沒有${verb}${to.action === 'remind' ? '，請盡快處理' : `（負責：${currentAssignees(rec, def, st).map(displayName).join('、') || '未指定'}）`}：${fullSummaryOf(rec)}`, out);
        rec.history.push(entry);
      } else if (to.action === 'reject' && def.type === 'APPROVE') {
        rec.history.push({ ...entry, action: 'reject', note: `${note}（逾時沒有審核）` });
        rejectTask(rec, def, st, out, '逾時沒有審核，自動駁回');
      } else if (to.action === 'pass') {
        const stock = deductTaskOf(rec.snapshot) === def.id && !rec.stockOut ? autoDeduct(rec, def, out, sys) : {};
        rec.history.push({ ...entry, action: { APPROVE: 'approve', CONFIRM: 'confirm' }[def.type] || 'execute', note, ...stock });
        if (def.type === 'APPROVE') st.approvals.push({ userId: 'system', name: '系統', time: entry.time, note, auto: true });
        st.problem = null;
        st.status = 'done';
        advance(rec, out);
      }
      out.events.push({ type: 'timeout', recordId: rec.id, label: def.label });
    }));
    rec.updatedAt = now();
    return { record: rec, ...out };
  }

  return { create, act, remind, resubmit, checkTimeouts, addSigner, removeSigner };
}

/** 改了哪些欄位：「數量：5 → 3」 */
function changedFields(workflow, before = {}, after = {}) {
  const show = (f, v) => fieldText(f, v) || '（空白）';
  return (workflow.fields || [])
    .filter((f) => show(f, before?.[f.key]) !== show(f, after?.[f.key]))
    .map((f) => `${f.label}：${show(f, before?.[f.key])} → ${show(f, after?.[f.key])}`);
}
