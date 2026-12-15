/**
 * 📎 附件：申請表單、途中填寫、登記表都可以有「附件」欄位
 *   欄位的值＝[{ id, name, size, type }]（檔案本身另外存：伺服器在 server/data/files/，原型存在瀏覽器）
 *   上傳時先拿到 id，送出表單／登記時才掛上去；後端會檢查 id 是上傳的人自己的（或本來就在這筆資料裡）
 *   誰可以下載：上傳的人、看得到那張單據的人、看得到那一列登記的人
 */
export const FILE_LIMITS = { perField: 5, bytes: 10 * 1024 * 1024, browserBytes: 1.5 * 1024 * 1024, name: 120 };
export const FILE_ID_RE = /^fl_[a-z0-9]{8,32}$/;
/** 選檔案時的建議類型（不限制，只是讓選檔視窗先列這些） */
export const FILE_ACCEPT = 'image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.txt,.csv,.zip';

export const isFileField = (f) => f?.type === 'file';
export const isImage = (meta) => /^image\/(png|jpe?g|gif|webp|bmp)$/i.test(meta?.type || '');

/** 大小給人看：「1.2 MB」 */
export function sizeText(n) {
  const b = Number(n) || 0;
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

/** 欄位的值 → 整理過的清單（格式不對的拿掉） */
export function cleanFiles(v) {
  const list = Array.isArray(v) ? v : [];
  const seen = new Set();
  return list.filter((x) => x && FILE_ID_RE.test(String(x.id)) && !seen.has(x.id) && seen.add(x.id))
    .map((x) => ({ id: String(x.id), name: String(x.name ?? '').slice(0, FILE_LIMITS.name) || '附件', size: Math.max(0, Number(x.size) || 0), type: String(x.type ?? '').slice(0, 100) }));
}

/** 顯示、匯出 Excel 用的文字：「報價單.pdf、照片.jpg」 */
export const filesText = (v) => cleanFiles(v).map((x) => x.name).join('、');

/** 一份資料（單據或登記表一列的 data）裡用到的所有附件 id */
export function fileIdsIn(data, fields = null) {
  const out = new Set();
  Object.entries(data || {}).forEach(([k, v]) => {
    if (fields && !fields.some((f) => f.key === k && isFileField(f))) return;
    if (Array.isArray(v)) v.forEach((x) => { if (x && FILE_ID_RE.test(String(x.id))) out.add(x.id); });
  });
  return out;
}

/** 安全的檔名（存檔、下載用；去掉路徑和控制字元） */
export const safeName = (s) => String(s ?? '').replace(/[\\/\u0000-\u001f\u007f]/g, '_').replace(/^\.+/, '').trim().slice(0, FILE_LIMITS.name) || '附件';
