/**
 * 權限判斷規則（純邏輯，前端與後端共用同一套）
 *
 * 前端：只用來決定「顯示哪些按鈕」。
 * 後端：每個 API 都必須用同一套規則再檢查一次（local 模式由 local-data-source 模擬）。
 */
import { isActive } from '../domain/constants.js';
import { slotMatches } from '../domain/assignees.js';
import { findTask, activeTasks, heldUntil } from '../domain/workflows.js';

/**
 * @param {(user: object) => string[]} permissionsOf   取得某使用者擁有的權限清單
 * @param {(workflowId: string) => object|null} findWorkflow 取得目前的流程配方（判斷能否發起）
 */
/**
 * @param {object|null} [org] 組織（domain/org.js 的 createOrg）：依單位／層級指定的對象要靠它比對
 * @param {{ delegatorsOf?: (user: object) => object[] }} [opts]
 *   delegatorsOf：這個人現在是誰的職務代理人（被代理人的 { id, name, title, unitId, active }；見 domain/delegations.js）
 */
export function createAccess(permissionsOf, findWorkflow = () => null, org = null, { delegatorsOf = () => [] } = {}) {
  /**
   * 系統管理員一律擁有所有權限（包含之後才新增的權限），任何倉庫、業務、設定都能管理，
   * 所以不會有「設定錯了卻沒人能改回來」的情況；其他人遇到沒權限時，可以請系統管理員協助
   */
  const can = (user, perm) => !!user && (user.role === 'admin' || (permissionsOf(user) || []).includes(perm));

  /** 是否可發起：流程啟用中，且符合 start_by（系統管理員一律可以） */
  function canStart(user, workflowId) {
    const wf = findWorkflow(workflowId);
    if (!user || !wf || !wf.active) return false;
    return user.role === 'admin' || (wf.start_by || []).some((slot) => slotMatches(slot, user, null, org));
  }

  /**
   * 是否為某個進行中步驟「現在」的負責人（非代理）
   *  - 依序審核：只有目前順位的人
   *  - 任一人 / 輪流分派：清單中任何一人（輪流分派在啟動時已選定一人）
   *  - 同一步驟已經核准過的人不能再核准一次
   */
  function isAssignee(user, rec, taskId) {
    const st = rec?.tasks?.[taskId];
    const def = findTask(rec, taskId);
    if (!user || !st || !def || st.status !== 'active' || def.type === 'NOTIFY' || def.type === 'REGISTER' || def.type === 'SUBFLOW' || def.type === 'BATCH') return false; // 🧩 開另一張單、📅 定時收單：系統做的，沒有人要按
    // 已經核准過（自己按的，或代理人代他按的）不能再核准一次
    if ((st.approvals || []).some((a) => a.userId === user.id || a.onBehalfOf === user.id)) return false;
    if (def.exclude_applicant && user.id === rec.applicantId) return false; // 不能審核自己的超量申請
    // ➕ 臨時加簽／會簽的人：會簽馬上可以審；加簽要等原本的人都核准（baseDone）
    if ((st.extra || []).some((x) => x.userId === user.id && !x.done && (x.kind === 'cosign' || st.baseDone))) return true;
    if (st.baseDone) return false;
    if (st.override?.length) return st.override.includes(user.id); // ⏰ 逾時轉給別人了
    if (def.mode === 'sequential') return slotMatches(st.slots[st.pointer], user, rec, org);
    return st.slots.some((slot) => slotMatches(slot, user, rec, org));
  }

  /**
   * 職務代理：這一步的負責人請假、由 user 代理 → 回傳被代理的人（沒有就 null）
   *   被代理人自己提出的申請不代理；代理人也不能代人審核自己的申請
   */
  function delegateFor(user, rec, taskId) {
    if (!user || !rec || user.id === rec.applicantId) return null;
    const st = rec.tasks?.[taskId];
    if (!st || (st.approvals || []).some((a) => a.userId === user.id)) return null;
    return (delegatorsOf(user) || []).find((p) => p && p.id !== user.id && p.id !== rec.applicantId && isAssignee(p, rec, taskId)) || null;
  }
  /** 自己負責，或代理請假的人負責 */
  const isMine = (user, rec, taskId) => isAssignee(user, rec, taskId) || !!delegateFor(user, rec, taskId);

  /** 是否能處理某個步驟（負責人，或具代理權限者） */
  function canActTask(user, rec, taskId) {
    if (!user || !rec || !isActive(rec)) return false;
    const st = rec.tasks?.[taskId];
    const def = findTask(rec, taskId);
    if (!st || !def || st.status !== 'active' || def.type === 'NOTIFY' || def.type === 'REGISTER' || def.type === 'SUBFLOW' || def.type === 'BATCH') return false; // 🧩 開另一張單、📅 定時收單：系統做的，沒有人要按
    return isMine(user, rec, taskId) || can(user, 'record.proxy_act');
  }

  /** 此人現在可以處理的步驟（平行階段可能同時有好幾個） */
  const actableTasks = (user, rec) => (rec && isActive(rec)
    ? activeTasks(rec).filter(({ def }) => canActTask(user, rec, def.id))
    : []);

  const canAct = (user, rec) => actableTasks(user, rec).length > 0;

  /**
   * 「承辦」：自己就是這一步的負責人（流程指定的人、職稱、單位主管、倉庫管理人員…），要優先處理；
   *          請假的人指定你當職務代理人時，輪到他的也算你的（畫面標「代 某某」）
   * 「代理」：不是自己負責，但有「代理處理」權限（record.proxy_act）可以幫忙，例如承辦人請假、或沒有人負責
   */
  const ownTasks = (user, rec) => actableTasks(user, rec).filter(({ def, state }) => !heldUntil(state) && isMine(user, rec, def.id));
  const proxyTasks = (user, rec) => actableTasks(user, rec).filter(({ def, state }) => !heldUntil(state) && !isMine(user, rec, def.id));
  /** ⏳ 還在等日期的確認（請假結束後才請申請人確認銷假）：不算待辦，單據詳情裡要提早按也可以 */
  const laterTasks = (user, rec) => actableTasks(user, rec).filter(({ def, state }) => heldUntil(state) && isMine(user, rec, def.id));

  const isProxy = (user, rec, taskId) => canActTask(user, rec, taskId) && !isMine(user, rec, taskId);

  /** 是否可查看某業務的「全部」單據（角色權限 record.view_all，或在「🔐 資料權限」被加入此業務的 viewers） */
  function canViewAllOf(user, workflowId) {
    if (!user) return false;
    if (can(user, 'record.view_all')) return true;
    return (findWorkflow(workflowId)?.viewers || []).some((slot) => slotMatches(slot, user, null, org));
  }

  /** 是否可檢視單據 */
  function canView(user, rec) {
    if (!user || !rec) return false;
    if (canViewAllOf(user, rec.workflowId)) return true;
    if (rec.applicantId === user.id) return true;                            // 自己提出的申請
    if ((rec.watchers || []).includes(user.id)) return true;                  // 被通知或被指派過
    if ((rec.history || []).some((h) => h.actorId === user.id)) return true;  // 曾經手處理過
    return activeTasks(rec).some(({ def }) => isMine(user, rec, def.id)); // 現在輪到他（例如後來才有此職稱），或他代理的人
  }

  /* ---------- 倉庫：角色權限代表「全部倉庫」，否則看倉庫自己的 managers / viewers ---------- */
  const canManageWarehouse = (user, wh) => !!user && !!wh
    && (can(user, 'inventory.manage') || (wh.managers || []).some((slot) => slotMatches(slot, user, null, org)));
  const canViewWarehouse = (user, wh) => !!user && !!wh
    && (can(user, 'inventory.view') || canManageWarehouse(user, wh) || (wh.viewers || []).some((slot) => slotMatches(slot, user, null, org)));

  return { org, can, canStart, canView, canViewAllOf, isAssignee, delegateFor, canActTask, actableTasks, canAct, ownTasks, proxyTasks, laterTasks, isProxy, canManageWarehouse, canViewWarehouse };
}
