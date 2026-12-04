/**
 * 職務代理人（請假時）：某段期間，輪到 A 審核／處理的單，由 B 代理
 *
 * 一筆紀錄：{ id, userId（被代理人 A）, delegateId（代理人 B）, from, until, reason,
 *            createdBy, createdByName, createdAt, cancelledAt?, cancelledBy?, cancelledByName? }
 *
 * - 只代理「審核／處理」：A 自己提出的申請（例如確認領取）不代理；B 也不能代 A 審 B 自己的申請
 * - 不會一路代下去：B 也請假、有代理人 C 時，A 的單不會跑到 C
 * - 代理期間 A 自己也還是可以處理（提早回來）
 */

/** 一次最長設定多久（長假請分段，或請管理員調整流程的負責人） */
export const DELEGATION_MAX_DAYS = 366;

export const DELEGATION_STATUS = {
  active: { label: '代理中', cls: 'border-green-600 bg-green-50 text-green-900' },
  upcoming: { label: '預定', cls: 'border-blue-500 bg-blue-50 text-blue-900' },
  ended: { label: '已結束', cls: 'border-slate-300 bg-slate-50 text-slate-600' },
  cancelled: { label: '已取消', cls: 'border-slate-300 bg-slate-50 text-slate-600' },
};

/** 狀態：upcoming 還沒開始／active 代理中／ended 時間到了／cancelled 取消或提早結束 */
export function delegationStatus(d, now = Date.now()) {
  if (!d) return 'ended';
  if (d.cancelledAt) return 'cancelled';
  if (Date.parse(d.until) <= now) return 'ended';
  if (Date.parse(d.from) > now) return 'upcoming';
  return 'active';
}

/** 現在由誰代理 A（代理人 id） */
export const activeDeputiesOf = (userId, list = [], now = Date.now()) => [...new Set((list || [])
  .filter((d) => d.userId === userId && delegationStatus(d, now) === 'active').map((d) => d.delegateId))];

/** B 現在代理哪些人（被代理人 id） */
export const activeDelegatorsOf = (userId, list = [], now = Date.now()) => [...new Set((list || [])
  .filter((d) => d.delegateId === userId && delegationStatus(d, now) === 'active').map((d) => d.userId))];
