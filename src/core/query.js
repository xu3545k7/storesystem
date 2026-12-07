/**
 * 查詢規則（歷史紀錄搜尋、資料庫管理、後端 GET /api/records/search 共用）
 */
import { isExpired } from '../domain/archives.js';
import { fieldText, isItemList, normalizeLines } from '../domain/item-lines.js';

/**
 * @typedef {Object} RecordQuery
 * @property {string} [workflowId]
 * @property {string} [status]
 * @property {string} [keyword]   單號、流程、申請人、表單內容、備註、歸檔編號…
 * @property {string} [person]    申請人或任何處理過的人
 * @property {string} [from]      申請日期起（YYYY-MM-DD，本地時間）
 * @property {string} [to]        申請日期迄（YYYY-MM-DD，含當天）
 * @property {string} [archive]   歸檔目標 id；'__any' = 已歸檔；'__none' = 尚未歸檔；'__expired' = 已逾保存期限
 * @property {number|string} [archiveYear] 歸檔年度（依歸檔時間）
 * @property {boolean} [expired]  只要已逾保存期限的
 * @property {Record<string,string>} [fields] 表單欄位條件（文字：包含；其他：相等）
 * @property {string} [quota]     'over' = 超量申請；'pending' / 'approved' / 'rejected' = 超量且主管決定為…
 * @property {string} [unitId]    申請人單位
 * @property {'newest'|'oldest'|'updated'} [sort]
 * @property {number} [page]      從 1 開始
 * @property {number} [pageSize]  0 = 全部
 */

const dayStart = (d) => new Date(`${d}T00:00:00`).getTime();
const dayEnd = (d) => new Date(`${d}T23:59:59.999`).getTime();
const lower = (v) => String(v ?? '').toLowerCase();

export function matchRecord(rec, q = {}, now = Date.now()) {
  if (q.workflowId && rec.workflowId !== q.workflowId) return false;
  if (q.status && rec.status !== q.status) return false;

  const created = new Date(rec.createdAt).getTime();
  if (q.from && created < dayStart(q.from)) return false;
  if (q.to && created > dayEnd(q.to)) return false;

  const person = lower(q.person).trim();
  if (person && ![rec.applicantName, ...(rec.history || []).map((h) => h.actorName)].some((n) => lower(n).includes(person))) return false;

  if (q.archive) {
    if (q.archive === '__none') { if (rec.archive) return false; }
    else if (q.archive === '__any') { if (!rec.archive) return false; }
    else if (q.archive === '__expired') { if (!isExpired(rec.archive, now)) return false; }
    else if (rec.archive?.targetId !== q.archive) return false;
  }

  if (q.archiveYear && (!rec.archive || new Date(rec.archive.archivedAt).getFullYear() !== Number(q.archiveYear))) return false;
  if (q.expired && q.expired !== 'false' && !isExpired(rec.archive, now)) return false; // 後端收到的是字串
  if (q.unitId && rec.unitId !== q.unitId) return false;
  if (q.quota) {
    if (!rec.quota?.over) return false;
    if (q.quota !== 'over' && rec.quota.decision !== q.quota) return false;
  }

  for (const [key, want] of Object.entries(q.fields || {})) {
    if (want === '' || want === null || want === undefined) continue;
    const f = rec.snapshot?.fields.find((x) => x.key === key);
    if (!f) return false;
    const val = rec.data?.[key];
    if (isItemList(f) || Array.isArray(val)) { if (!normalizeLines(val).some((l) => l.item === String(want))) return false; } // 清單裡有這一樣
    else if (f.type === 'textarea') { if (!lower(val).includes(lower(want))) return false; }
    else if (String(val) !== String(want)) return false;
  }

  const k = lower(q.keyword).trim();
  if (!k) return true;
  const haystack = [
    rec.id, rec.snapshot?.name, rec.applicantName,
    rec.archive?.archiveNo, rec.archive?.targetName, rec.archive?.location, rec.unitName, rec.quota?.reason,
    ...Object.values(rec.data || {}).map((v) => fieldText(null, v)), // 品項清單轉成文字才搜得到
    ...(rec.history || []).flatMap((h) => [h.label, h.actorName, h.note]),
  ].map(lower).join(' ');
  return haystack.includes(k);
}

export const RECORD_SORTS = {
  newest: '申請時間：新 → 舊',
  oldest: '申請時間：舊 → 新',
  updated: '最近有更新',
};

export function sortRecords(list, sort = 'newest') {
  const t = (r, k) => new Date(r[k]).getTime();
  const sorted = [...list];
  if (sort === 'archive') sorted.sort((a, b) => String(a.archive?.archiveNo || '').localeCompare(String(b.archive?.archiveNo || '')));
  else if (sort === 'archived') sorted.sort((a, b) => new Date(b.archive?.archivedAt || 0) - new Date(a.archive?.archivedAt || 0));
  else if (sort === 'oldest') sorted.sort((a, b) => t(a, 'createdAt') - t(b, 'createdAt'));
  else if (sort === 'updated') sorted.sort((a, b) => t(b, 'updatedAt') - t(a, 'updatedAt'));
  else sorted.sort((a, b) => t(b, 'createdAt') - t(a, 'createdAt'));
  return sorted;
}

/** 分頁；pageSize 0 = 全部 */
export function paginate(list, page = 1, pageSize = 20) {
  const size = pageSize === 0 ? Math.max(list.length, 1) : Math.max(1, pageSize || 20);
  const pages = Math.max(1, Math.ceil(list.length / size));
  const current = Math.min(Math.max(1, Number(page) || 1), pages);
  return { items: list.slice((current - 1) * size, current * size), total: list.length, page: current, pageSize: size, pages };
}

/** 單據搜尋：篩選 → 排序 → 分頁 */
export function searchRecords(records, q = {}, now = Date.now()) {
  return paginate(sortRecords(records.filter((r) => matchRecord(r, q, now)), q.sort), q.page, q.pageSize);
}

/**
 * 歸檔索引（檔案櫃）：每個歸檔目標的件數，再依年度分抽屜
 * @param {object[]} records 有權限檢視的單據
 * @param {object[]} targets 歸檔目標
 */
export function buildArchiveIndex(records, targets, now = Date.now()) {
  const archived = records.filter((r) => r.archive);
  const shelves = targets.map((t) => {
    const mine = archived.filter((r) => r.archive.targetId === t.id);
    const years = [...new Set(mine.map((r) => new Date(r.archive.archivedAt).getFullYear()))].sort((a, b) => b - a)
      .map((year) => {
        const inYear = mine.filter((r) => new Date(r.archive.archivedAt).getFullYear() === year);
        return { year, total: inYear.length, expired: inYear.filter((r) => isExpired(r.archive, now)).length };
      });
    return { ...t, total: mine.length, expired: mine.filter((r) => isExpired(r.archive, now)).length, years };
  });
  return {
    total: archived.length,
    expired: archived.filter((r) => isExpired(r.archive, now)).length,
    shelves: shelves.filter((s) => s.active || s.total), // 停用但還有檔案的目標仍要看得到
  };
}

/**
 * 資料表瀏覽（資料庫管理）：關鍵字比對整列內容、依欄位排序、分頁
 * @param {object[]} rows
 * @param {{ keyword?: string, sort?: string, dir?: 'asc'|'desc', page?: number, pageSize?: number }} q
 */
export function browseRows(rows, { keyword = '', sort = '', dir = 'desc', page = 1, pageSize = 20 } = {}) {
  const k = lower(keyword).trim();
  let list = k ? rows.filter((r) => lower(JSON.stringify(r)).includes(k)) : [...rows];
  if (sort) {
    const factor = dir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const x = a[sort];
      const y = b[sort];
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * factor;
      return String(x ?? '').localeCompare(String(y ?? ''), 'zh-Hant') * factor;
    });
  }
  return paginate(list, page, pageSize);
}
