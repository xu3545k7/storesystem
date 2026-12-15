/**
 * 公告驗證（前端即時提示 + 後端強制檢查）
 */
import { ANNOUNCEMENT_TYPES, latestExpiry, defaultExpiry, maxDaysText } from '../domain/announcements.js';

const str = (v) => String(v ?? '').trim();

/**
 * @param {object} input { type, title, body, workflowId, pinned, expiresAt, active }
 * @param {{ workflowIds: string[], maxDays?: number, now?: number }} ctx
 *   maxDays：公告最長顯示幾天（從今天算；0 = 不限制）。過期日沒填 → 有限制時自動填預設（30 天，不超過最長）
 */
export function validateAnnouncement(input = {}, { workflowIds = [], maxDays = 0, now = Date.now() } = {}) {
  const errors = [];
  const type = ANNOUNCEMENT_TYPES[input.type] ? input.type : null;
  if (!type) errors.push('請選擇公告類型');
  const title = str(input.title);
  if (!title) errors.push('請輸入標題');
  else if (title.length > 40) errors.push('標題最多 40 字');
  const body = str(input.body);
  if (body.length > 1000) errors.push('內容最多 1000 字');
  const workflowId = str(input.workflowId);
  if (workflowId && !workflowIds.includes(workflowId)) errors.push('連結的申請業務不存在');
  let expiresAt = str(input.expiresAt);
  if (expiresAt && !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) errors.push('過期日的格式不正確');
  const latest = latestExpiry(maxDays, now);
  if (!expiresAt && maxDays > 0) expiresAt = defaultExpiry(maxDays, now);
  if (latest && expiresAt > latest) errors.push(`公告${maxDaysText(maxDays)}：最晚只能顯示到 ${latest}`);
  return {
    ok: errors.length === 0,
    value: { type, title, body, workflowId, pinned: !!input.pinned, expiresAt, active: input.active !== false },
    errors,
  };
}

/** 申請業務分類（流程的 category；空白歸到「其他」） */
export const categoryOf = (wf) => String(wf.category || '').trim() || '其他';
