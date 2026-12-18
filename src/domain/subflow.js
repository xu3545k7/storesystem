/**
 * 🧩 子流程：流程走到這一步時，幫申請人開另一個業務的單（例：採購核准後開「請款」、報修修不好開「採購」）
 *
 *   步驟：{ id, type: 'SUBFLOW', label, workflow_id, field_map: { 那邊的欄位 key: 這邊的欄位 key｜'@id'｜'@applicant' }, wait }
 *     wait（預設 true）：等那張辦完才往下；那張被駁回、撤回、作廢 → 這一步算「被駁回」（後面有「那張被駁回」的路就走，沒有就結束）
 *     wait = false：開了就往下（不管那張）
 *   開出來的單：申請人一樣、record.parent = { id, taskId, name }；這邊的步驟狀態記 st.child = { id, workflowId, name }
 *   引擎發出 { type: 'spawn' } 事件，資料層（local-data-source 的 commit）真的開單；開不成（必填沒帶、重複…）也算「被駁回」
 */

/** 帶過去的特別資料 */
export const SUBFLOW_SPECIAL = { '@id': '這張單的單號', '@applicant': '申請人的名字' };
/** 那邊可以帶資料過去的欄位（計算的系統自己算、途中才填的到時候再填） */
export const subflowTargets = (childFields = []) => (childFields || []).filter((f) => f.type !== 'calc' && !f.fill_at);
const norm = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
/** 欄位名稱一樣（種類也差不多）就先對好；那邊叫「原單號」「申請單號」的帶單號 */
export function autoMapSubflow(parentFields = [], childFields = []) {
  const map = {};
  const textish = ['text', 'textarea', 'person', 'unit', 'phone', 'select'];
  subflowTargets(childFields).forEach((cf) => {
    const same = (parentFields || []).find((pf) => norm(pf.label) === norm(cf.label) && !pf.fill_at && (pf.type === cf.type || (textish.includes(pf.type) && textish.includes(cf.type))));
    if (same) map[cf.key] = same.key;
    else if (/單號/.test(cf.label) && ['text', 'textarea'].includes(cf.type)) map[cf.key] = '@id';
  });
  return map;
}
/** 開單要帶過去的資料 */
export function subflowData(rec, task) {
  const out = {};
  Object.entries(task?.field_map || {}).forEach(([to, from]) => {
    if (!from) return;
    const v = from === '@id' ? rec.id : from === '@applicant' ? rec.applicantName : rec.data?.[from];
    if (v !== undefined && v !== null && v !== '') out[to] = JSON.parse(JSON.stringify(v));
  });
  return out;
}
/** 那邊必填、申請時填、卻沒有帶過去的欄位 */
export const subflowMissing = (task, childFields = []) => subflowTargets(childFields).filter((f) => f.required && !task?.field_map?.[f.key]);
/** 一句話：「開一張「請款」，等它辦完」 */
export const subflowText = (task, name = '') => `開一張「${name || '（還沒選業務）'}」${task?.wait === false ? '（開了就往下）' : '，等它辦完才往下'}`;
/** 已經結束的單（子流程辦完了沒） */
export const SUBFLOW_ENDED = ['COMPLETED', 'REJECTED', 'WITHDRAWN', 'VOIDED'];
