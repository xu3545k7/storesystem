/** 時間格式工具（前後端共用） */

const pad2 = (n) => String(n).padStart(2, '0');

export const nowISO = () => new Date().toISOString();

/** 20261201 */
export const ymd = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
};

/** 2026/12/01 14:05 */
export const fmtTime = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** 2026/12/01 */
export const fmtDate = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`;
};

/** 日期輸入框用的格式：2026-12-01（本地時間） */
export const toDateInput = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

/** 加 n 年 */
export const addYears = (iso, years) => {
  const d = new Date(iso);
  d.setFullYear(d.getFullYear() + years);
  return d.toISOString();
};

/** 剛剛 / 5 分鐘前 / 3 小時前 / 2 天前 / 完整時間 */
export const relTime = (iso) => {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return '剛剛';
  if (m < 60) return `${m} 分鐘前`;
  if (m < 1440) return `${Math.floor(m / 60)} 小時前`;
  if (m < 4320) return `${Math.floor(m / 1440)} 天前`;
  return fmtTime(iso);
};
