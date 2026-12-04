/**
 * 財產的驗證與查詢（前端即時提示、後端強制檢查共用）
 */
import { ASSET_STATUS, overLife } from '../domain/assets.js';
import { paginate } from './query.js';

const str = (v) => String(v ?? '').trim();

/**
 * 新增／修改財產
 * @param {{ others?: object[], userIds?: string[], existing?: object|null }} ctx others = 其他財產（含已刪除，編號不能重複）
 */
export function validateAsset(input = {}, { others = [], userIds = [], existing = null, categories = [] } = {}) {
  const errors = [];
  const name = str(input.name);
  if (!name) errors.push('請輸入財產名稱');
  else if (name.length > 30) errors.push('財產名稱最多 30 字');
  const category = str(input.category);
  // 類別：啟用中的才能選；已經是這個類別的（後來被停用）可以維持
  if (!categories.some((c) => c.code === category && (c.active !== false || existing?.category === category))) errors.push('請選擇類別');
  const no = str(input.no).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(no)) errors.push('財產編號需為 2–20 個英文、數字或 -');
  else if (others.some((a) => a.no === no)) errors.push(`財產編號 ${no} 已經用過了`);
  const spec = str(input.spec);
  if (spec.length > 60) errors.push('規格最多 60 字');
  const location = str(input.location);
  if (location.length > 30) errors.push('存放地點最多 30 字');
  const note = str(input.note);
  if (note.length > 200) errors.push('備註最多 200 字');
  const acquiredAt = str(input.acquiredAt);
  if (acquiredAt && !/^\d{4}-\d{2}-\d{2}$/.test(acquiredAt)) errors.push('取得日期格式不正確');
  const cost = str(input.cost) === '' ? 0 : Number(input.cost);
  if (!Number.isFinite(cost) || cost < 0 || cost > 1e9) errors.push('取得金額需為 0 以上的數字');
  const lifeYears = str(input.lifeYears) === '' ? 0 : Number(input.lifeYears);
  if (!Number.isInteger(lifeYears) || lifeYears < 0 || lifeYears > 100) errors.push('使用年限需為 0–100 的整數（0 = 不設定）');
  // 保管人：新增時一定要有；修改時保管人要用「移交」改
  const custodianId = existing ? existing.custodianId : str(input.custodianId);
  if (!existing && !userIds.includes(custodianId)) errors.push('請選擇保管人');
  return {
    ok: errors.length === 0,
    value: { name, category, no, spec, location, note, acquiredAt, cost, lifeYears, custodianId },
    errors,
  };
}

/**
 * 財產類別
 * @param {{ others?: object[], existing?: object|null }} ctx others = 其他類別（含已刪除：代碼用過就不能再用）
 */
export function validateAssetCategory(input = {}, { others = [], existing = null } = {}) {
  const errors = [];
  const code = existing ? existing.code : str(input.code).toUpperCase();
  if (!existing) {
    if (!/^[A-Z][A-Z0-9]{1,5}$/.test(code)) errors.push('代碼需為 2–6 個英文或數字（英文開頭），例如 BED');
    else if (others.some((c) => c.code === code)) errors.push(`代碼 ${code} 已經用過了（包含已刪除的類別），請換一個`);
  }
  const name = str(input.name);
  if (!name) errors.push('請輸入類別名稱');
  else if (name.length > 10) errors.push('類別名稱最多 10 字');
  else if (others.some((c) => !c.deleted && c.name === name)) errors.push(`已經有「${name}」這個類別`);
  const icon = str(input.icon) || '📦';
  if ([...icon].length > 4) errors.push('圖示請用 1 個表情符號');
  return { ok: errors.length === 0, value: { code, name, icon, active: input.active !== false }, errors };
}

export const isAssetStatus = (s) => Object.prototype.hasOwnProperty.call(ASSET_STATUS, s);

/**
 * 財產清冊篩選：{ keyword, category, status, unitId, custodianId, flag: 'over'|'pending'|'problem', page, pageSize }
 * @param {object[]} assets 已附上 custodianName、unitName 的財產
 */
export function searchAssets(assets, q = {}, at = new Date().toISOString()) {
  const k = str(q.keyword).toLowerCase();
  const list = assets.filter((a) => {
    if (q.category && a.category !== q.category) return false;
    if (q.status && a.status !== q.status) return false;
    if (q.unitId && a.unitId !== q.unitId) return false;
    if (q.custodianId && a.custodianId !== q.custodianId) return false;
    if (q.flag === 'over' && !overLife(a, at)) return false;
    if (q.flag === 'pending' && !a.pending) return false;
    if (q.flag === 'problem' && !(a.lastCheck && a.lastCheck.result !== 'ok') && !a.openReport) return false;
    if (!k) return true;
    return [a.no, a.name, a.spec, a.location, a.custodianName, a.unitName, a.categoryName, a.note].join(' ').toLowerCase().includes(k);
  }).sort((a, b) => String(a.no).localeCompare(String(b.no)));
  return paginate(list, q.page, pageSizeOf(q));
}

/** 每頁幾筆：沒給＝50；0＝全部（匯出 CSV 用） */
const pageSizeOf = (q) => (q.pageSize === undefined || q.pageSize === null || q.pageSize === '' ? 50 : Number(q.pageSize));

/**
 * 盤點明細的篩選（每一件＋這次盤點的結果）
 * @param {{ result: 'waiting'|'ok'|'damaged'|'missing', unitId, category, custodianName, unitName, categoryName, no, name, location, note }[]} rows
 * @param {{ result?: ''|'waiting'|'done'|'ok'|'damaged'|'missing'|'problem', unitId?, category?, keyword?, page?, pageSize? }} q
 *   result：waiting＝還沒確認、done＝已確認、problem＝損壞＋找不到
 * @returns {{ counts: { all, waiting, done, ok, damaged, missing, problem }, items, total, page, pageSize, pages }}
 *   counts 是套用結果以外的篩選後，各種結果有幾件（篩選按鈕上的數字）
 */
export function searchCheckRows(rows, q = {}) {
  const k = str(q.keyword).toLowerCase();
  const base = rows.filter((r) => {
    if (q.unitId && r.unitId !== q.unitId) return false;
    if (q.category && r.category !== q.category) return false;
    if (!k) return true;
    return [r.no, r.name, r.location, r.custodianName, r.unitName, r.categoryName, r.note, r.byName].join(' ').toLowerCase().includes(k);
  });
  const n = (fn) => base.filter(fn).length;
  const counts = {
    all: base.length,
    waiting: n((r) => r.result === 'waiting'),
    done: n((r) => r.result !== 'waiting'),
    ok: n((r) => r.result === 'ok'),
    damaged: n((r) => r.result === 'damaged'),
    missing: n((r) => r.result === 'missing'),
    problem: n((r) => r.result === 'damaged' || r.result === 'missing'),
  };
  const match = {
    waiting: (r) => r.result === 'waiting',
    done: (r) => r.result !== 'waiting',
    problem: (r) => r.result === 'damaged' || r.result === 'missing',
  };
  const want = q.result || '';
  const list = base.filter((r) => !want || (match[want] ? match[want](r) : r.result === want))
    .sort((a, b) => String(a.no).localeCompare(String(b.no)));
  return { counts, ...paginate(list, q.page, pageSizeOf(q)) };
}
