/**
 * 🗑 已刪除的資料：保留幾天、什麼時候自動永久刪除
 *
 * 刪除 → 進「已刪除」清單（可以恢復）→ 過了保留天數自動永久刪除（不能恢復）
 * 也可以在「已刪除」清單上直接「永久刪除」。
 * 單據、進出紀錄裡的名字是存副本，永久刪除後照樣顯示。
 */

export const TRASH_DEFAULT_DAYS = 3;
/** 可以選的保留天數；0 = 不自動刪除（只能手動永久刪除） */
export const TRASH_DAY_OPTIONS = [1, 3, 7, 14, 30, 0];
const DAY = 86400000;

/** 設定值 → 保留天數（不合法的用預設） */
export function trashDaysOf(settings = {}) {
  const d = Number(settings?.trashDays);
  return TRASH_DAY_OPTIONS.includes(d) ? d : TRASH_DEFAULT_DAYS;
}

/** 什麼時候自動永久刪除（ISO）；不自動刪除 → '' */
export function purgeAtOf(deletedAt, days) {
  const t = Date.parse(deletedAt || '');
  if (!days || Number.isNaN(t)) return '';
  return new Date(t + days * DAY).toISOString();
}

/** 已經過了保留期限？ */
export function purgeDue(deletedAt, days, now = Date.now()) {
  const at = purgeAtOf(deletedAt, days);
  return !!at && Date.parse(at) <= now;
}

/** 還有多久：「2 天 5 小時」「40 分鐘」；已經到了 → '' */
export function purgeLeftText(purgeAt, now = Date.now()) {
  const left = Date.parse(purgeAt || '') - now;
  if (Number.isNaN(left) || left <= 0) return '';
  const days = Math.floor(left / DAY);
  const hours = Math.floor((left % DAY) / 3600000);
  if (days) return `${days} 天${hours ? ` ${hours} 小時` : ''}`;
  if (hours) return `${hours} 小時`;
  return `${Math.max(1, Math.ceil(left / 60000))} 分鐘`;
}

/** 選單、說明文字用 */
export const trashDaysLabel = (days) => (days ? `${days} 天` : '不自動刪除');
