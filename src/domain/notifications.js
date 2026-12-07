/**
 * 🔔 通知分類：依通知的內容判斷（舊的通知也分得出來，不用改資料）
 *   todo     📥 要我處理：請審核、請確認、請處理、被退回要補正
 *   record   📋 單據進度：駁回、撤回、通知領取…（有單號、不用我動手）
 *   stock    📦 庫存：低於最低庫存、補貨請求、倉庫移轉
 *   asset    🏷️ 財產：移交、回報、盤點
 *   account  🔑 帳號與權限：臨時權限、忘記密碼、職務代理
 *   other    💬 其他：協助請求等
 */
export const NOTIFY_CATS = [
  { key: 'todo', icon: '📥', label: '要我處理' },
  { key: 'record', icon: '📋', label: '單據進度' },
  { key: 'stock', icon: '📦', label: '庫存' },
  { key: 'asset', icon: '🏷️', label: '財產' },
  { key: 'account', icon: '🔑', label: '帳號與權限' },
  { key: 'other', icon: '💬', label: '其他' },
];

const TODO = /請審核|請確認|請處理|請修改後重新送出/;
const STOCK = /請安排進貨|【補貨請求|移入：|低於最低庫存/;
const ACCOUNT = /^【(權限|忘記密碼|職務代理)】/;

/** @returns {'todo'|'record'|'stock'|'asset'|'account'|'other'} */
export function notifyCategory(n) {
  if (n?.cat && NOTIFY_CATS.some((c) => c.key === n.cat)) return n.cat;
  const text = String(n?.text || '');
  const view = n?.link?.view || '';
  if (view === 'inventory' || STOCK.test(text)) return 'stock';
  if (view === 'assets') return 'asset';
  if (view === 'account' || view === 'access' || ACCOUNT.test(text)) return 'account';
  if (n?.recordId) return TODO.test(text) ? 'todo' : 'record';
  return 'other';
}

/** 各分類幾則、幾則未讀（只列出有通知的分類） */
export function notifyCounts(list) {
  const out = Object.fromEntries(NOTIFY_CATS.map((c) => [c.key, { total: 0, unread: 0 }]));
  list.forEach((n) => { const c = out[notifyCategory(n)]; c.total += 1; if (!n.read) c.unread += 1; });
  return out;
}
