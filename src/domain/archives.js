/**
 * 歸檔目標：單據結案後要歸到哪裡（例如「倉儲領用紀錄・B1 檔案室 A 櫃・保存 3 年」）
 *
 * 每個流程設定一個歸檔目標；歸檔時自動產生歸檔編號：<代碼>-<年度>-<流水號>，例如 WH-2026-0003，
 * 並依保存年限算出「保存至」日期（0 = 永久保存）。
 *
 * 存放方式（kind）：
 *   electronic  只做電子歸檔：只存在系統裡，不需要印出紙本（預設的「💾 電子歸檔」）
 *   paper       紙本＋電子：系統裡有一份，另外要把紙本放到實體位置
 *
 * 紙本可以放好幾個地點（同時存兩個地方，各放一份）：locations = 全部地點，location = 第一個（舊資料只有 location）
 */
import { addYears } from '../shared/time.js';

export const ARCHIVE_KINDS = {
  electronic: { icon: '💾', label: '只做電子歸檔', hint: '只存在系統裡，不需要印出紙本' },
  paper:      { icon: '🗄️', label: '紙本＋電子', hint: '系統裡有一份，紙本要放到實體位置' },
};
export const kindOf = (t) => (t?.kind === 'electronic' ? 'electronic' : 'paper');

/** 檔名／資料夾名：去掉 Windows、NAS 不允許的字元，最多 80 字 */
export const safeFileName = (v) => String(v ?? '')
  .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '')
  .slice(0, 80) || '_';

/** 哪些單據要存成檔案（💽 存放位置 → 存成檔案）：
 *   電子歸檔：「💾 只做電子歸檔」且已歸檔的
 *   申請紀錄：每一張申請單（不分狀態；刪掉的不算） */
export const wantsFile = (rec) => !!rec?.archive?.archiveNo && kindOf(rec.archive) === 'electronic' && !rec.deleted;
export const wantsRecordFile = (rec) => !!rec?.id && !!rec.createdAt && !rec.deleted;

/** 本地日期 2026-12-07（以天分資料夾用） */
const pad2 = (n) => String(n).padStart(2, '0');
export const dayOf = (iso) => {
  const d = new Date(iso || Date.now());
  return Number.isNaN(d.getTime()) ? '0000-00-00' : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

export const ARCHIVE_FILE_ROOT = '電子歸檔';
export const RECORD_FILE_ROOT = '申請紀錄';
/** 每天的資料夾裡一份當天的清冊 */
export const dayRegisterName = (day) => `清冊_${safeFileName(day)}.xlsx`;

/** 電子歸檔檔案放哪：電子歸檔/<歸檔處代碼_名稱>/<年>/<歸檔日>/<歸檔編號_申請單號>.html（相對於設定的資料夾） */
export function archiveFilePath(rec) {
  const a = rec?.archive;
  if (!a?.archiveNo) return null;
  const [code] = String(a.archiveNo).split('-');
  const day = dayOf(a.archivedAt);
  const dir = [ARCHIVE_FILE_ROOT, safeFileName(`${code}_${a.targetName || ''}`), day.slice(0, 4), day];
  const name = `${safeFileName(`${a.archiveNo}_${rec.id}`)}.html`;
  return { dir, day, name, rel: [...dir, name].join('/') };
}

/** 申請紀錄檔案放哪：申請紀錄/<年>/<申請日>/<申請單號_業務>.html */
export function recordFilePath(rec) {
  if (!rec?.id) return null;
  const day = dayOf(rec.createdAt);
  const dir = [RECORD_FILE_ROOT, day.slice(0, 4), day];
  const flow = rec.snapshot?.name || '';
  const name = `${safeFileName(flow ? `${rec.id}_${flow}` : rec.id)}.html`;
  return { dir, day, name, rel: [...dir, name].join('/') };
}

/** 內建的預設歸檔目標：只做電子歸檔（新流程預設選它）；改成紙本、停用、刪除前會先問，確認了就解開（拿掉 builtin） */
export const DEFAULT_ARCHIVE_TARGET_ID = 'at_ea';
export const ELECTRONIC_ARCHIVE = {
  id: 'at_ea', code: 'EA', name: '電子歸檔', kind: 'electronic', location: '', retention_years: 5,
  note: '預設：只存在系統裡，不需要紙本', active: true, builtin: true,
};

/** 新流程預設的歸檔目標：內建電子歸檔；萬一不在了就用第一個啟用中的 */
export const defaultArchiveTargetId = (targets = []) =>
  (targets.find((t) => t.id === DEFAULT_ARCHIVE_TARGET_ID && t.active) || targets.find((t) => t.active))?.id || '';

const placeName = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');

/** 紙本放在哪些地點（電子的是空陣列）；舊資料只有 location */
export const placesOf = (t) => (kindOf(t) === 'electronic' ? []
  : [...new Set([t?.location, ...(Array.isArray(t?.locations) ? t.locations : [])].map(placeName).filter(Boolean))]);

/** 換成這些紙本地點（沒有地點＝只做電子） */
export const withPlaces = (t, places = []) => {
  const list = [...new Set(places.map(placeName).filter(Boolean))];
  return { ...t, kind: list.length ? 'paper' : 'electronic', location: list[0] || '', locations: list };
};

/** 存放說明：「💾 只做電子歸檔」或「📍 B1 檔案室 A 櫃、秘書室 檔案櫃」 */
export const archivePlace = (t) => (kindOf(t) === 'electronic'
  ? `${ARCHIVE_KINDS.electronic.icon} ${ARCHIVE_KINDS.electronic.label}`
  : `📍 ${placesOf(t).join('、') || '未填存放位置'}`);

export const DEFAULT_ARCHIVE_TARGETS = [
  ELECTRONIC_ARCHIVE,
  { id: 'at_wh', code: 'WH', name: '倉儲領用紀錄', kind: 'paper', location: 'B1 檔案室 A 櫃', retention_years: 3, note: '耗材領用單據', active: true },
  { id: 'at_fm', code: 'FM', name: '設施維修紀錄', kind: 'paper', location: '秘書室 檔案櫃', retention_years: 5, note: '水電、設備維修', active: true },
  { id: 'at_ga', code: 'GA', name: '一般行政文件', kind: 'paper', location: '行政辦公室 檔案櫃', retention_years: 1, note: '', active: true },
];

/** 歸檔流水號的計數鍵：每個目標每年從 1 開始 */
export const archiveSeqKey = (targetId, iso) => `${targetId}:${new Date(iso).getFullYear()}`;

/** 建立單據上的歸檔資訊 */
export function buildArchive(target, iso, seq) {
  const year = new Date(iso).getFullYear();
  return {
    targetId: target.id,
    targetName: target.name,
    kind: kindOf(target),
    location: placesOf(target).join('、'), // 好幾個地點：「B1 檔案室、秘書室 檔案櫃」
    archiveNo: `${target.code}-${year}-${String(seq).padStart(4, '0')}`,
    archivedAt: iso,
    retainUntil: target.retention_years ? addYears(iso, target.retention_years) : null,
  };
}

export const retentionLabel = (years) => (years ? `保存 ${years} 年` : '永久保存');

/** 是否已超過保存期限（可考慮銷毀） */
export const isExpired = (archive, now = Date.now()) =>
  !!archive?.retainUntil && new Date(archive.retainUntil).getTime() <= now;
