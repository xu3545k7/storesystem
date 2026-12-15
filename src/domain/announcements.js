/**
 * 首頁公告
 *
 * 公告類型：一般、重要、新業務（新增流程時可自動發布）、業務異動（修改流程時可順便發布）。
 * 顯示條件：上架中、已到發布時間、還沒過「顯示到」的日期。置頂的排最前面。
 */

export const ANNOUNCEMENT_TYPES = {
  general:     { label: '一般',     icon: '📢', cls: 'bg-sky-100 text-sky-900 border-sky-500' },
  important:   { label: '重要',     icon: '⚠️', cls: 'bg-red-100 text-red-900 border-red-500' },
  new_service: { label: '新業務',   icon: '🆕', cls: 'bg-green-100 text-green-900 border-green-600' },
  update:      { label: '業務異動', icon: '🔄', cls: 'bg-amber-100 text-amber-900 border-amber-500' },
};

/** 幾天內算「NEW」（公告與申請業務共用） */
export const NEW_DAYS = 14;
export const isNew = (iso, now = Date.now()) => !!iso && now - new Date(iso).getTime() < NEW_DAYS * 86400000;

/** 一般人看得到嗎 */
export function isVisible(a, now = Date.now()) {
  if (!a.active) return false;
  if (a.publishAt && new Date(a.publishAt).getTime() > now) return false;
  if (a.expiresAt && new Date(`${a.expiresAt}T23:59:59.999`).getTime() < now) return false;
  return true;
}

/* ---------- ⏳ 公告期限：發布的人定過期日（顯示到哪一天），不能超過「公告期限規則」的最長天數（從今天算） ---------- */
/** 最長天數可以選的（0 = 不限制） */
export const ANNOUNCE_MAX_OPTIONS = [7, 14, 30, 60, 90, 180, 365, 0];
export const ANNOUNCE_DEFAULT_MAX = 90;
/** 發布時預設顯示幾天（不超過最長天數） */
export const ANNOUNCE_DEFAULT_DAYS = 30;
const pad2 = (n) => String(n).padStart(2, '0');
/** 今天＋n 天（本地日期 2026-12-31） */
export function addDaysDate(n, now = Date.now()) {
  const d = new Date(now);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
/** 最晚可以顯示到哪一天（不限制 → ''） */
export const latestExpiry = (maxDays, now = Date.now()) => (maxDays > 0 ? addDaysDate(maxDays, now) : '');
/** 新公告預設的過期日（不限制時也預設 30 天，發布的人可以清掉） */
export const defaultExpiry = (maxDays, now = Date.now()) => addDaysDate(maxDays > 0 ? Math.min(ANNOUNCE_DEFAULT_DAYS, maxDays) : ANNOUNCE_DEFAULT_DAYS, now);
/** 快速選的天數（不超過最長天數） */
export const expiryChoices = (maxDays) => [7, 14, 30, 60, 90, 180, 365].filter((d) => !maxDays || d <= maxDays);
/** 「最長 90 天」「不限制」 */
export const maxDaysText = (maxDays) => (maxDays > 0 ? `最長 ${maxDays} 天` : '不限制');
/** 還有幾天過期（已過期 → 負數；沒設 → null） */
export function daysLeft(a, now = Date.now()) {
  if (!a?.expiresAt) return null;
  const end = new Date(`${a.expiresAt}T23:59:59.999`).getTime();
  return Math.ceil((end - now) / 86400000) - 1;
}

/** 置頂優先，再依發布時間新到舊 */
export const sortAnnouncements = (list) => [...list].sort(
  (a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || (new Date(b.publishAt) - new Date(a.publishAt)),
);

/** 新增 / 修改流程時自動產生的公告內容 */
export function serviceAnnouncement(wf, { isNewService, message = '' }) {
  const extra = String(message || '').trim();
  return isNewService
    ? {
      type: 'new_service',
      title: `新增申請業務：${wf.name}`,
      body: `${wf.desc ? `${wf.desc}。` : ''}即日起可在「📝 申請」頁面線上申請。${extra ? `\n${extra}` : ''}`,
      workflowId: wf.id,
    }
    : {
      type: 'update',
      title: `申請業務異動：${wf.name}`,
      body: extra || '申請流程已更新，送出前請留意新的填寫欄位與審核步驟。',
      workflowId: wf.id,
    };
}
