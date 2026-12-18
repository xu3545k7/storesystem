/**
 * 📒 登記表：自己設計欄位的紀錄表（例如「訪客登記」「鑰匙借用」「冰箱溫度」）
 *   登記表：{ id, name, icon, desc, fields: [{ key, label, type, required, options?, hint?, formula?, decimals?, suffix?, agg? }], add_by, view_by, managers, active }
 *     🧮 計算欄位（type: 'calc'）：每一列自己算，例如「數量 × 單價」（規則見 domain/calc.js；值一律由系統算，不能手填）
 *     📊 統計：數字、計算欄位預設在表格最下面算總和（agg: 'sum'｜'avg'｜'none'）；另外一律算筆數；有搜尋／篩選時只算符合的列（見 regTotals）
 *     add_by：誰可以登記（預設所有人）；view_by：誰看得到全部的列（自己登記的一定看得到）；managers：誰可以改欄位、改／刪任何一列
 *     sort：預設排序 { key: 欄位 key | '@createdAt' | '@by', dir: 'asc'|'desc' }（大家打開時、存成的 Excel 都照這個排；見 sortRows）
 *     conflict：⏱️ 時間不能重疊 { enabled, date, end_date, start, end, same }（值班表：同一個人的時段不能重疊；見 domain/conflicts.js）
 *     places：紙本放哪（跟 🗄️ 歸檔目標一樣；空的＝💾 只做電子）；💽 存成檔案打開時，電子檔在 登記表/<名稱>.xlsx（registerFilePath）
 *   一列：{ id, registerId, data: { key: 值 }, createdBy, createdByName, createdAt, updatedAt?, updatedBy?, source?: { recordId, workflowName }, deleted? }
 *   流程歸檔時也可以順便登記一列（流程設定 → 🗄️ 歸檔 → 📒 同時登記到登記表；欄位從單據帶入，見 recordToRow）
 */
import { fieldText } from './item-lines.js';
import { safeFileName } from './archives.js';

import { cleanFiles, filesText, FILE_LIMITS } from './attachments.js';
import { applyCalcs, calcText, cleanCalc, aggregate, aggOf, AGG_KINDS, numText } from './calc.js';
import { cleanConflict } from './conflicts.js';
export const REG_FIELD_TYPES = {
  text: { label: '一行文字', icon: '🔤' },
  textarea: { label: '多行文字', icon: '📝' },
  number: { label: '數字', icon: '🔢' },
  date: { label: '日期', icon: '📅' },
  time: { label: '時間', icon: '🕒' },
  person: { label: '姓名', icon: '👤' },
  unit: { label: '單位', icon: '🏢' },
  phone: { label: '電話', icon: '📞' },
  select: { label: '下拉選單', icon: '🔽' },
  check: { label: '是／否', icon: '☑️' },
  file: { label: '附件', icon: '📎' },
  calc: { label: '自動計算', icon: '🧮' },
};
/** 可以統計（總和／平均）的欄位 */
export const isNumeric = (f) => f?.type === 'number' || f?.type === 'calc';
export const REG_LIMITS = { places: 5, place: 40, name: 20, fields: 30, label: 20, options: 50, option: 30, hint: 60, text: 200, textarea: 2000 };
export const REG_ICONS = ['📒', '🔑', '🚪', '🌡️', '🧯', '🚗', '📞', '🧾', '🩺', '🧹', '📦', '🗒️'];

const str = (v) => String(v ?? '').trim();

/** 新的空白登記表 */
export function blankRegister() {
  return {
    name: '', icon: '📒', desc: '',
    fields: [
      { key: 'f1', label: '日期', type: 'date', required: true },
      { key: 'f2', label: '內容', type: 'text', required: true },
      { key: 'f3', label: '備註', type: 'textarea', required: false },
    ],
    add_by: ['everyone'], view_by: [], managers: [], edit_by: [], own_edit: true, places: [], active: true,
  };
}

/* ---- 存放位置（跟歸檔一樣：💾 只做電子／🗄️ 紙本＋電子） ---- */
export const REGISTER_FILE_ROOT = '登記表';
/** 紙本放在哪些地點（空陣列＝只做電子） */
export const regPlaces = (reg) => [...new Set((Array.isArray(reg?.places) ? reg.places : []).map((n) => str(n).replace(/\s+/g, ' ')).filter(Boolean))];
/** 電子檔放哪（相對於 💽 存成檔案的資料夾）：登記表/<名稱>.xlsx */
export const registerFilePath = (reg) => {
  const name = `${safeFileName(reg?.name || reg?.id || '登記表')}.xlsx`;
  return { dir: [REGISTER_FILE_ROOT], name, rel: `${REGISTER_FILE_ROOT}/${name}` };
};
/** 存放說明：「💾 只做電子」或「🗄️ 紙本＋電子・📍 秘書室 檔案櫃」 */
export const regPlaceText = (reg) => (regPlaces(reg).length ? `🗄️ 紙本＋電子・📍 ${regPlaces(reg).join('、')}` : '💾 只做電子');

/** 新欄位的代號：f1、f2…（不和現有的重複；改名不會改代號，資料才接得上） */
export function nextFieldKey(fields = []) {
  let n = fields.length + 1;
  while (fields.some((f) => f.key === `f${n}`)) n++;
  return `f${n}`;
}

/**
 * 檢查登記表設定
 * @param {object} input
 * @param {{ others?: object[], cleanSlots?: (slots) => string[] }} ctx
 * @returns {{ ok: boolean, value: object, errors: string[] }}
 */
export function validateRegister(input = {}, { others = [], cleanSlots = (s) => s } = {}) {
  const errors = [];
  const name = str(input.name);
  if (!name) errors.push('請輸入登記表名稱');
  else if (name.length > REG_LIMITS.name) errors.push(`名稱最多 ${REG_LIMITS.name} 字`);
  else if (others.some((r) => r.name === name)) errors.push(`已有名為「${name}」的登記表`);
  const icon = str(input.icon) || '📒';
  if ([...icon].length > 4) errors.push('圖示請用 1 個表情符號');
  const raw = Array.isArray(input.fields) ? input.fields : [];
  if (!raw.length) errors.push('至少要有一個欄位');
  if (raw.length > REG_LIMITS.fields) errors.push(`欄位最多 ${REG_LIMITS.fields} 個`);
  const keys = new Set();
  const labels = new Set();
  const fields = [];
  raw.slice(0, REG_LIMITS.fields).forEach((f, i) => {
    const where = `第 ${i + 1} 個欄位`;
    let key = str(f?.key).replace(/[^\w]/g, '').slice(0, 20);
    if (!key || keys.has(key)) key = nextFieldKey([...keys].map((k) => ({ key: k })));
    keys.add(key);
    const label = str(f?.label);
    if (!label) errors.push(`${where}：請輸入欄位名稱`);
    else if (label.length > REG_LIMITS.label) errors.push(`${where}：名稱最多 ${REG_LIMITS.label} 字`);
    else if (labels.has(label)) errors.push(`欄位名稱「${label}」重複了`);
    labels.add(label);
    const type = REG_FIELD_TYPES[f?.type] ? f.type : 'text';
    const out = { key, label, type, required: type === 'calc' ? false : !!f?.required };
    const hint = str(f?.hint).slice(0, REG_LIMITS.hint);
    if (hint) out.hint = hint;
    if (type === 'calc') {
      const c = cleanCalc(f, fields);
      if (c.error) errors.push(`${where}「${label || '計算'}」：${c.error}`);
      Object.assign(out, c.out);
    }
    if (isNumeric(out) && aggOf(f) !== 'sum') out.agg = aggOf(f);
    if (type === 'select') {
      const opts = [...new Set((Array.isArray(f.options) ? f.options : String(f.options ?? '').split(/[,，、\n]/)).map((o) => str(o).slice(0, REG_LIMITS.option)).filter(Boolean))];
      if (!opts.length) errors.push(`${where}「${label}」：下拉選單至少要有一個選項`);
      out.options = opts.slice(0, REG_LIMITS.options);
    }
    fields.push(out);
  });
  const value = {
    name, icon, desc: str(input.desc).slice(0, 60), fields,
    add_by: cleanSlots(Array.isArray(input.add_by) ? input.add_by : []),
    view_by: cleanSlots(Array.isArray(input.view_by) ? input.view_by : []),
    managers: cleanSlots(Array.isArray(input.managers) ? input.managers : []),
    // ✏️ 誰可以修改全部的列（管理的人本來就可以）；登記的人能不能改／刪自己登記的（預設可以）
    edit_by: cleanSlots(Array.isArray(input.edit_by) ? input.edit_by : []),
    own_edit: input.own_edit !== false,
    places: regPlaces(input),
    active: input.active !== false,
  };
  value.sort = cleanSort(input.sort, fields); // null＝照登記時間，新的在上面
  // ⏱️ 時間不能重疊（值班表…）：關掉也留著設定，再打開不用重選
  if (input.conflict) {
    const cf = cleanConflict(input.conflict, fields, { extra: ['@by'], self: input.id ? `reg:${input.id}` : '' });
    errors.push(...cf.errors);
    value.conflict = cf.value;
  }
  if (value.places.length > REG_LIMITS.places) errors.push(`紙本最多放 ${REG_LIMITS.places} 個地點`);
  if (value.places.some((n) => n.length > REG_LIMITS.place)) errors.push(`存放地點名稱最多 ${REG_LIMITS.place} 字`);
  return { ok: !errors.length, value, errors };
}

/** 是／否欄位存成 true／false；顯示成「是」「否」 */
const yes = (v) => v === true || v === 'true' || v === '1' || v === 1 || v === '是';

/**
 * 檢查一列的內容（必填、數字、日期、選項）
 * @param {{ partial?: boolean }} [opt] partial：流程帶進來的（必填沒有也先收下，標出來讓人補）
 * @returns {{ ok: boolean, value: object, errors: Record<string, string>, missing: string[] }}
 */
/** 2026-12-23：格式對、而且真的有這一天（2026-02-30、2026-13-40 不行） */
const realDate = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
};
export function validateRow(reg, input = {}, { partial = false } = {}) {
  const errors = {};
  const missing = [];
  const value = {};
  (reg.fields || []).forEach((f) => {
    let v = input[f.key];
    if (f.type === 'calc') return; // 🧮 系統算（下面）
    if (f.type === 'check') {
      value[f.key] = yes(v);
      if (f.required && !value[f.key] && !partial) errors[f.key] = '請勾選';
      return;
    }
    if (f.type === 'file') {
      // 📎 附件：[{ id, name, size, type }]（後端另外檢查是不是自己上傳的）
      const files = cleanFiles(v);
      if (files.length) value[f.key] = files.slice(0, FILE_LIMITS.perField);
      else if (f.required) { missing.push(f.label); if (!partial) errors[f.key] = '請附上檔案'; }
      if (files.length > FILE_LIMITS.perField && !partial) errors[f.key] = `最多 ${FILE_LIMITS.perField} 個檔案`;
      return;
    }
    v = str(v);
    if (!v) {
      if (f.required) { missing.push(f.label); if (!partial) errors[f.key] = '必填'; }
      return;
    }
    if (f.type === 'number') {
      const n = Number(v.replace(/,/g, ''));
      if (!Number.isFinite(n)) { if (partial) value[f.key] = v; else errors[f.key] = '請填數字'; return; }
      value[f.key] = n;
      return;
    }
    if (f.type === 'date' && !realDate(v)) { if (partial) value[f.key] = v; else errors[f.key] = '日期格式不對'; return; }
    if (f.type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(v)) { if (partial) value[f.key] = v; else errors[f.key] = '時間格式不對'; return; }
    if (f.type === 'select' && !(f.options || []).includes(v) && !partial) { errors[f.key] = '請從選項裡選'; return; }
    value[f.key] = v.slice(0, f.type === 'textarea' ? REG_LIMITS.textarea : REG_LIMITS.text);
  });
  withCalcs(reg, value);
  return { ok: !Object.keys(errors).length, value, errors, missing };
}

/** 🧮 算出這一列的計算欄位（直接改 data；算不出來＝不存）；欄位、公式改了之後舊的列也照新的算 */
export function withCalcs(reg, data = {}) {
  const fields = reg?.fields || [];
  if (!fields.some((f) => f.type === 'calc')) return data;
  applyCalcs(fields, data);
  fields.forEach((f) => { if (f.type === 'calc' && data[f.key] === '') delete data[f.key]; });
  return data;
}
/** 一批列：計算欄位都照現在的公式重算（不改原本的） */
export const rowsWithCalcs = (reg, rows = []) => ((reg?.fields || []).some((f) => f.type === 'calc') ? rows.map((r) => ({ ...r, data: withCalcs(reg, { ...(r.data || {}) }) })) : rows);

/** 一格的顯示文字 */
export function cellText(f, v) {
  if (f.type === 'calc') return calcText(f, v);
  if (f.type === 'check') return v === undefined || v === '' ? '' : yes(v) ? '是' : '否';
  if (f.type === 'file') return filesText(v);
  if (v === undefined || v === null) return '';
  return String(v);
}

/** 一列有沒有缺必填（流程帶進來、還沒補的） */
export const rowMissing = (reg, row) => (reg.fields || []).filter((f) => f.required && f.type !== 'check' && (f.type === 'file' ? !cleanFiles(row.data?.[f.key]).length : str(row.data?.[f.key]) === '')).map((f) => f.label);

/** 搜尋：任何一格、登記人、來源單號 */
export function rowMatches(reg, row, q) {
  const s = str(q).toLowerCase();
  if (!s) return true;
  const hay = [...(reg.fields || []).map((f) => cellText(f, row.data?.[f.key])), row.createdByName, row.source?.recordId, row.source?.workflowName].join(' ').toLowerCase();
  return s.split(/\s+/).every((w) => hay.includes(w));
}

/* ======================================================================
 * 依欄位找：每種類型用自己的方式篩
 *   文字類（一行、多行、姓名、單位、電話）：包含這些字；數字：最小～最大；日期、時間：從～到；
 *   下拉選單：等於這個選項；是／否：是或否。另外可以依登記人找（@by）
 * filters：{ 欄位 key: 字串 | { from, to } | { min, max } }
 * ====================================================================== */
export const FILTER_KIND = { text: 'text', textarea: 'text', person: 'text', unit: 'text', phone: 'text', number: 'range', date: 'range', time: 'range', select: 'pick', check: 'yesno', file: 'text', calc: 'range' };

/** 這個篩選有沒有填東西 */
export const filterOn = (v) => (v && typeof v === 'object' ? Object.values(v).some((x) => str(x) !== '') : str(v) !== '');

/** 有填的篩選（顯示「依欄位找（2）」用） */
export const activeFilters = (reg, filters = {}) => [...(reg.fields || []).map((f) => f.key), '@by'].filter((k) => filterOn(filters[k]));

export function rowFilterMatch(reg, row, filters = {}) {
  if (filterOn(filters['@by']) && !str(row.createdByName).toLowerCase().includes(str(filters['@by']).toLowerCase())) return false;
  return (reg.fields || []).every((f) => {
    const want = filters[f.key];
    if (!filterOn(want)) return true;
    const v = row.data?.[f.key];
    switch (FILTER_KIND[f.type] || 'text') {
      case 'yesno': return (want === 'yes') === yes(v);
      case 'pick': return str(v) === str(want);
      case 'range': {
        if (str(v) === '') return false;
        if (isNumeric(f)) {
          const n = Number(v);
          const lo = str(want.min) === '' ? -Infinity : Number(want.min);
          const hi = str(want.max) === '' ? Infinity : Number(want.max);
          return Number.isFinite(n) && n >= lo && n <= hi;
        }
        const s = str(v); // 日期 YYYY-MM-DD、時間 HH:MM：照字串比就對
        return (!str(want.from) || s >= str(want.from)) && (!str(want.to) || s <= str(want.to));
      }
      default: return cellText(f, v).toLowerCase().includes(str(want).toLowerCase());
    }
  });
}

/* ======================================================================
 * ⬆ 匯入：Excel／ODS／CSV → 先比對（importPlan，畫面上預覽）→ 確定才寫入
 *   欄名一樣就對上（不管順序；匯出的檔案直接可以匯回來）；也可以自己改對應
 *   日期認得 2026/12/1、2026-12-01、115/12/01（民國）、Excel 的日期；時間認得 9:00、Excel 的時間；是／否認得 是、✓、v、Y、1
 *   跟登記表裡已經有的一模一樣的列＝重複，略過（同一個檔匯兩次不會變兩份）
 * ====================================================================== */
export const IMPORT_MAX = 2000;
/** 匯出時多出來的欄（不是登記表的欄位，匯入時略過） */
export const IMPORT_EXTRA_HEADERS = ['登記人', '登記時間', '來源單號'];
const normHead = (v) => str(v).replace(/[（(]必填[)）]/g, '').replace(/[\s*＊:：]/g, '').toLowerCase();
const pad = (n) => String(n).padStart(2, '0');

/** 找欄名那一列（前 15 列裡對上最多欄位的那一列），和每個欄位在第幾欄（-1＝檔案裡沒有） */
export function findHeader(rows = [], reg) {
  let best = { index: -1, hits: 0, map: {} };
  rows.slice(0, 15).forEach((cells, index) => {
    const heads = (cells || []).map(normHead);
    const map = {};
    let hits = 0;
    (reg.fields || []).forEach((f) => { const col = heads.indexOf(normHead(f.label)); map[f.key] = col; if (col >= 0) hits++; });
    if (hits > best.hits) best = { index, hits, map };
  });
  if (best.index < 0) best = { index: 0, hits: 0, map: Object.fromEntries((reg.fields || []).map((f) => [f.key, -1])) };
  return best;
}

/** 檔案裡的一格 → 這個欄位要的格式（還沒檢查；交給 validateRow） */
export function importCell(f, v) {
  if (v === undefined || v === null) return '';
  if (f.type === 'check') return /^(是|v|✓|✔|y|yes|true|1|o|○|已|有|√)$/i.test(str(v));
  if (f.type === 'date') {
    if (typeof v === 'number' && v > 59 && v < 2958466) { // Excel 的日期（1900 起算的天數）
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    }
    const m = /^(\d{2,4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(str(v));
    if (m) { const y = Number(m[1]) < 1000 ? Number(m[1]) + 1911 : Number(m[1]); return `${y}-${pad(m[2])}-${pad(m[3])}`; } // 三位數＝民國年
    return str(v);
  }
  if (f.type === 'time') {
    if (typeof v === 'number' && v >= 0 && v < 1) { const mins = Math.round(v * 1440); return `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`; }
    const m = /^(\d{1,2})\s*[:：時]\s*(\d{1,2})/.exec(str(v));
    return m ? `${pad(m[1])}:${pad(m[2])}` : str(v);
  }
  return typeof v === 'number' ? String(v) : str(v);
}

/** 一列內容的「長相」：用來比對重複 */
export const rowSignature = (reg, data) => JSON.stringify((reg.fields || []).map((f) => cellText(f, data?.[f.key])));

/**
 * 比對要匯入的表
 * @param {Array<Array<string|number>>} sheetRows 工作表的每一列
 * @param {{ map?: Record<string, number>, existing?: object[] }} [opt] map：欄位 key → 第幾欄（不給就自動對）；existing：已經有的列
 * @returns {{ headerIndex, headers: string[], map, unused: string[], rows: { line, data, errors, status: 'new'|'dup'|'bad' }[], counts: { new, dup, bad }, tooMany: boolean }}
 */
export function importPlan(reg, sheetRows = [], { map = null, existing = [] } = {}) {
  const head = findHeader(sheetRows, reg);
  const use = map || head.map;
  const headers = (sheetRows[head.index] || []).map((h) => str(h));
  const usedCols = new Set(Object.values(use).filter((c) => c >= 0));
  const unused = headers.filter((h, i) => h && !usedCols.has(i) && !IMPORT_EXTRA_HEADERS.includes(h));
  const seen = new Set(existing.map((r) => rowSignature(reg, r.data)));
  const cols = (reg.fields || []).filter((f) => f.type !== 'calc' && use[f.key] >= 0);
  const body = sheetRows.slice(head.index + 1)
    .map((cells, i) => ({ line: head.index + 2 + i, cells: cells || [] }))
    .filter(({ cells }) => !cells.some((c) => TOTAL_ROW_RE.test(str(c)))) // 匯出時加的「合計」那一列
    .filter(({ cells }) => cols.some((f) => str(cells[use[f.key]]) !== ''));
  const rows = body.slice(0, IMPORT_MAX).map(({ line, cells }) => {
    const input = {};
    cols.forEach((f) => { input[f.key] = importCell(f, cells[use[f.key]]); });
    const { ok, value, errors } = validateRow(reg, input);
    if (!ok) return { line, data: { ...input }, errors, status: 'bad' };
    const sig = rowSignature(reg, value);
    if (seen.has(sig)) return { line, data: value, errors: {}, status: 'dup' };
    seen.add(sig);
    return { line, data: value, errors: {}, status: 'new' };
  });
  const counts = { new: 0, dup: 0, bad: 0 };
  rows.forEach((r) => { counts[r.status]++; });
  return { headerIndex: head.index, headers, map: use, unused, rows, counts, tooMany: body.length > IMPORT_MAX };
}

/** ⬇ 空白範本：第 1 列標題（怎麼填）、第 2 列欄名，從第 3 列開始填 */
export function registerTemplate(reg) {
  const how = (f) => ({ date: '2026/12/01', time: '09:30', check: '是／空白', select: (f.options || []).slice(0, 3).join('／') }[f.type] || '');
  const tips = (reg.fields || []).filter((f) => f.type !== 'calc' && how(f)).map((f) => `${f.label}：${how(f)}`).join('；');
  return {
    title: `${reg.icon || '📒'} ${reg.name}（從第 3 列開始填${tips ? `；${tips}` : ''}）`,
    headers: (reg.fields || []).filter((f) => f.type !== 'calc').map((f) => f.label),
    rows: [],
  };
}

/* ======================================================================
 * 排序：依某一欄（或登記時間、登記人）由小到大／由大到小；空的永遠排在最後
 * ====================================================================== */
export const DEFAULT_SORT = { key: '@createdAt', dir: 'desc' };
export const SORT_EXTRA = { '@createdAt': { label: '登記時間', type: 'date' }, '@by': { label: '登記人', type: 'text' } };

/** 排序設定是不是有效（欄位還在）；不是就回 null */
export function cleanSort(sort, fields = []) {
  const key = str(sort?.key);
  if (!key || !(SORT_EXTRA[key] || fields.some((f) => f.key === key))) return null;
  return { key, dir: sort.dir === 'asc' ? 'asc' : 'desc' };
}

/** 這個排序鍵是什麼類型（決定怎麼比、方向怎麼說） */
export const sortType = (reg, key) => { const t = SORT_EXTRA[key]?.type || (reg.fields || []).find((f) => f.key === key)?.type || 'text'; return t === 'calc' ? 'number' : t; };
export const sortLabel = (reg, key) => SORT_EXTRA[key]?.label || (reg.fields || []).find((f) => f.key === key)?.label || '';

/** 方向的說法：日期「舊→新」、數字「小→大」、是／否「是在前」… */
export function dirLabel(type, dir) {
  const L = {
    date: ['舊→新', '新→舊'], time: ['早→晚', '晚→早'], number: ['小→大', '大→小'], check: ['否在前', '是在前'],
  }[type] || ['A→Z（筆畫少→多）', 'Z→A（筆畫多→少）'];
  return dir === 'asc' ? L[0] : L[1];
}

const collator = typeof Intl !== 'undefined' ? new Intl.Collator('zh-Hant-u-co-stroke', { numeric: true }) : null;
function sortValue(reg, row, key) {
  if (key === '@createdAt') return row.createdAt || '';
  if (key === '@by') return row.createdByName || '';
  const f = (reg.fields || []).find((x) => x.key === key);
  const v = row.data?.[key];
  if (!f) return '';
  if (f.type === 'check') return v === undefined || v === '' ? '' : yes(v) ? 1 : 0;
  if (isNumeric(f)) { const n = Number(v); return str(v) === '' || !Number.isFinite(n) ? '' : n; }
  if (f.type === 'select') { const i = (f.options || []).indexOf(str(v)); return str(v) === '' ? '' : i >= 0 ? i : 1000; } // 照選項的順序（不在選項裡的排在後面）
  return str(v);
}

/** 照 sort 排（不改原陣列）；一樣的再照登記時間新的在上面 */
export function sortRows(reg, rows, sort) {
  const s = cleanSort(sort, reg.fields) || DEFAULT_SORT;
  const sign = s.dir === 'asc' ? 1 : -1;
  return rows.map((r) => ({ r, v: sortValue(reg, r, s.key) })).sort((a, b) => {
    const ea = a.v === '';
    const eb = b.v === '';
    if (ea !== eb) return ea ? 1 : -1; // 空的放最後
    let c = 0;
    if (!ea) c = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : collator ? collator.compare(String(a.v), String(b.v)) : String(a.v).localeCompare(String(b.v));
    if (c) return c * sign;
    return a.r.createdAt < b.r.createdAt ? 1 : a.r.createdAt > b.r.createdAt ? -1 : 0;
  }).map((x) => x.r);
}

/* ======================================================================
 * 流程歸檔 → 登記一列
 * ====================================================================== */
/** 單據本身的資訊（不是表單欄位）：@ 開頭 */
export const RECORD_SOURCES = {
  '@id': '單號',
  '@workflow': '申請業務名稱',
  '@applicant': '申請人',
  '@unit': '申請人單位',
  '@createdAt': '申請日期',
  '@archivedAt': '歸檔日期',
  '@archiveNo': '歸檔編號',
  '@status': '結果（核准／駁回）',
  '@note': '最後的處理備註',
  '@handler': '最後處理的人',
};
/** 📎 附件欄位專用：單據上所有附件（申請時附的＋途中附的）全部帶過去 */
export const ALL_FILES = '@files';
const day = (iso) => (iso ? String(iso).slice(0, 10) : '');
const hm = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** 可以帶入的來源：單據資訊＋流程的欄位 */
export function sourceOptions(wfFields = [], type = '') {
  const files = wfFields.filter((f) => f.type === 'file');
  if (type === 'file') { // 附件欄位只能放單據的附件
    return files.length ? [{ v: ALL_FILES, label: '📎 全部附件' }, ...files.map((f) => ({ v: f.key, label: `📎 ${f.label || f.key}` }))] : [];
  }
  return [
    ...Object.entries(RECORD_SOURCES).map(([v, label]) => ({ v, label: `🧾 ${label}` })),
    ...wfFields.filter((f) => f.type !== 'file').map((f) => ({ v: f.key, label: `✏️ ${f.label || f.key}` })),
  ];
}

/**
 * 沒設定時自動對應：欄位名稱一樣（或像「日期」「申請人」「單號」這種）就帶入
 * @returns {Record<string, string>} 登記表欄位 key → 來源
 */
export function autoMap(reg, wfFields = []) {
  const map = {};
  const norm = (s) => str(s).replace(/[\s（）()：:]/g, '');
  const alias = { 單號: '@id', 申請單號: '@id', 申請人: '@applicant', 登記人: '@applicant', 姓名: '@applicant', 單位: '@unit', 申請單位: '@unit', 業務: '@workflow', 申請業務: '@workflow', 歸檔編號: '@archiveNo', 結果: '@status', 申請日期: '@createdAt', 處理結果: '@note', 處理說明: '@note', 處理備註: '@note', 處理人: '@handler', 承辦人: '@handler', 日期: '@archivedAt', 歸檔日期: '@archivedAt', 時間: '@archivedAt' };
  const hasFiles = wfFields.some((x) => x.type === 'file');
  (reg?.fields || []).filter((f) => f.type !== 'calc').forEach((f) => {
    const isFile = f.type === 'file';
    const w = wfFields.find((x) => (x.type === 'file') === isFile && norm(x.label) === norm(f.label));
    if (w) map[f.key] = w.key;
    else if (isFile) { if (hasFiles) map[f.key] = ALL_FILES; } // 附件欄位：名稱對不上就整張單的附件都帶過去
    else if (alias[norm(f.label)]) map[f.key] = alias[norm(f.label)];
  });
  return map;
}

/** 最後一個有人經手的步驟（核准、駁回、完成、確認） */
const lastDone = (rec) => [...(rec.history || [])].reverse().find((h) => ['approve', 'reject', 'execute', 'confirm'].includes(h.action) && h.actorId && h.actorId !== 'system');

/** 某個來源在這張單上的值 */
function sourceValue(src, rec, f) {
  const fields = rec.snapshot?.fields || [];
  const at = f.type === 'time' ? hm : day;
  switch (src) {
    case '@id': return rec.id;
    case '@workflow': return rec.snapshot?.name || '';
    case '@applicant': return rec.applicantName || '';
    case '@unit': return rec.unitName || '';
    case '@createdAt': return at(rec.createdAt);
    case '@archivedAt': return at(rec.archive?.archivedAt || rec.updatedAt);
    case '@archiveNo': return rec.archive?.archiveNo || '';
    case '@status': return rec.status === 'REJECTED' ? '駁回' : rec.status === 'COMPLETED' ? '核准' : rec.status || '';
    case '@note': return lastDone(rec)?.note || '';
    case '@handler': return lastDone(rec)?.actorName || '';
    default: {
      if (!src) return '';
      const wf = fields.find((x) => x.key === src);
      return fieldText(wf || {}, rec.data?.[src]);
    }
  }
}

/**
 * 歸檔的單據 → 登記表的一列內容（還沒檢查；交給 validateRow(…, { partial: true })）
 * @param {object} reg 登記表
 * @param {object} rec 單據（已歸檔）
 * @param {Record<string, string>} [map] 欄位 key → 來源；沒設定的欄位用 autoMap
 */
export function recordToRow(reg, rec, map = {}) {
  const auto = autoMap(reg, rec.snapshot?.fields || []);
  const data = {};
  (reg.fields || []).forEach((f) => {
    if (f.type === 'calc') return; // 🧮 登記時系統算
    const src = map[f.key] !== undefined ? map[f.key] : auto[f.key];
    if (!src) return;
    if (f.type === 'file') { // 📎 附件：單據上的附件直接帶過來（同一個檔案，不另存一份）
      const keys = src === ALL_FILES ? (rec.snapshot?.fields || []).filter((x) => x.type === 'file').map((x) => x.key) : [src];
      const files = cleanFiles(keys.flatMap((k) => rec.data?.[k] || []));
      if (files.length) data[f.key] = files;
      return;
    }
    let v = sourceValue(src, rec, f);
    if (f.type === 'check') v = v && v !== '否' && v !== '0' ? true : '';
    if (f.type === 'number') { const n = Number(String(v).replace(/[^\d.-]/g, '')); v = String(v).trim() && Number.isFinite(n) ? n : v; }
    if (f.type === 'select' && v && !(f.options || []).includes(String(v))) { /* 不在選項裡：照原樣留著 */ }
    data[f.key] = v;
  });
  return data;
}

/* ======================================================================
 * 📊 統計：筆數（一定有）＋數字、計算欄位的總和／平均；傳進來的是「現在看到的列」（有搜尋、篩選就只算符合的）
 * ====================================================================== */
/** @returns {{ count: number, cols: { key, label, agg, value, text }[] }} */
export function regTotals(reg, rows = []) {
  const cols = (reg?.fields || []).filter((f) => isNumeric(f) && aggOf(f) !== 'none').map((f) => {
    const a = aggregate(f, rows.map((r) => r.data?.[f.key]));
    return { key: f.key, label: f.label, agg: a.agg, value: a.value, text: a.value === null ? '' : numText(a.value, f.suffix) };
  });
  return { count: rows.length, cols };
}
export { AGG_KINDS, aggOf };
/** 匯出的「合計」列第一格：「合計（共 12 筆）」；匯入時認得這一列、略過 */
export const totalLabel = (n) => `合計（共 ${n} 筆）`;
const TOTAL_ROW_RE = /^合計（共 \d+ 筆）$/;

/** 匯出／預覽用的表：欄位＋登記人、登記時間、來源單號；最後一列是合計（筆數、總和／平均） */
export function registerSheet(reg, rows) {
  const fmt = (iso) => (iso ? new Date(iso).toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
  const fields = reg.fields || [];
  const list = rowsWithCalcs(reg, rows);
  const t = regTotals(reg, list);
  const first = fields.findIndex((f) => !isNumeric(f));
  const labelAt = first >= 0 ? first : fields.length; // 「合計（共 N 筆）」放在第一個不是數字的欄（都是數字就放「登記人」那一欄）
  const footer = [...fields.map((f, i) => {
    if (i === labelAt) return totalLabel(t.count);
    const c = t.cols.find((x) => x.key === f.key);
    if (!c || c.value === null) return '';
    return c.agg === 'avg' ? `平均 ${c.text}` : c.value;
  }), labelAt === fields.length ? totalLabel(t.count) : '', '', ''];
  return {
    title: `${reg.icon || '📒'} ${reg.name}`,
    sub: `存放：${regPlaceText(reg)}`,
    headers: [...fields.map((f) => f.label), '登記人', '登記時間', '來源單號'],
    rows: list.map((r) => [...fields.map((f) => (isNumeric(f) && typeof r.data?.[f.key] === 'number' ? r.data[f.key] : cellText(f, r.data?.[f.key]))), r.createdByName || '', fmt(r.createdAt), r.source?.recordId || '']),
    numeric: fields.map((f, i) => (isNumeric(f) ? i : -1)).filter((i) => i >= 0),
    footer,
  };
}
