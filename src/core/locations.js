/**
 * 📍 地點：倉庫的分類方式（例如「行政大樓5樓」「B1」）
 *   - 倉庫的「存放位置」（warehouse.location）就是它所在的地點
 *   - 地點清單（設定 settings.locations）記順序和還沒有倉庫的地點；倉庫上寫了、清單沒有的也算（排在後面）
 *   - 改名 → 裡面的倉庫一起改；刪除 → 裡面的倉庫變成「未指定地點」（倉庫本身不動）
 */
export const LOCATION_MAX = 30;
export const LOCATION_LIST_MAX = 200;

const str = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');

/** 地點順序：清單上的，再加上倉庫寫了、清單沒有的（照倉庫順序） */
export function locationNames(saved = [], warehouses = []) {
  const out = [];
  const seen = new Set();
  const add = (n) => { const s = str(n); if (s && !seen.has(s)) { seen.add(s); out.push(s); } };
  (Array.isArray(saved) ? saved : []).forEach(add);
  warehouses.forEach((w) => add(w.location));
  return out;
}

/** 地點名稱檢查；others = 其他地點（改名時不含自己）；max：歸檔的存放地點可以比較長 */
export function validateLocation(name, others = [], max = LOCATION_MAX) {
  const s = str(name);
  if (!s) return { ok: false, value: s, error: '請輸入地點名稱' };
  if (s.length > max) return { ok: false, value: s, error: `地點名稱最多 ${max} 字` };
  if (others.includes(s)) return { ok: false, value: s, error: `已經有「${s}」這個地點` };
  return { ok: true, value: s, error: '' };
}

/** 依地點分組（照地點順序；沒有地點的放最後，name = ''） */
export function groupByLocation(warehouses, names) {
  const groups = names.map((name) => ({ name, warehouses: warehouses.filter((w) => str(w.location) === name) }));
  const rest = warehouses.filter((w) => !str(w.location) || !names.includes(str(w.location)));
  return [...groups, { name: '', warehouses: rest }];
}

/* ---------- 🗄️ 紙本歸檔的存放地點（例如「B1 檔案室 A 櫃」）：和倉庫的地點分開 ---------- */
export const ARCHIVE_LOCATION_MAX = 40;

/** 存放地點順序：清單（settings.archiveLocations）上的，再加上「紙本＋電子」歸檔目標寫了、清單沒有的 */
export const archiveLocationNames = (saved = [], targets = []) =>
  locationNames(saved, targets.filter((t) => t.kind !== 'electronic')
    .flatMap((t) => [t.location, ...(Array.isArray(t.locations) ? t.locations : [])].map((location) => ({ location }))));
