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
