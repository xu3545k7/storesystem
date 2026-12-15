/**
 * 🧮 自動計算欄位（type: 'calc'）：例如「數量 × 單價」算總額
 *   公式存成 token 陣列：['{qty}', '*', '{price}']；只有欄位、數字、+ − × ÷、括號
 *   可以用的欄位：數字（加減器；登記表的數字欄位）、品項清單（總數量）、前面的計算欄位
 *   流程的申請表、📒 登記表（每一列自己算）都用這一份
 *   前後端共用：畫面即時算給申請人看，送出時伺服器再算一次（以伺服器的為準），可以當箭頭的條件
 */
export const CALC_OPS = { '+': '＋', '-': '－', '*': '×', '/': '÷', '(': '（', ')': '）' };
export const CALC_LIMITS = { tokens: 40, decimals: 4, suffix: 6, abs: 1e12 };
/** 能放進公式的欄位類型 */
export const CALC_SOURCE_TYPES = ['stepper', 'number', 'itemlist', 'calc'];

const REF_RE = /^\{([A-Za-z0-9_-]{1,40})\}$/;
export const refKey = (tok) => REF_RE.exec(String(tok))?.[1] || null;
const isNum = (tok) => typeof tok === 'number' || (typeof tok === 'string' && /^\d+(\.\d+)?$/.test(tok));

/** 公式用到的欄位 key */
export const calcRefs = (f) => (f?.formula || []).map(refKey).filter(Boolean);

/** 某個欄位在公式裡的數值（品項清單＝總數量）；沒填 → null */
export function sourceValue(f, v) {
  if (!f) return null;
  if (f.type === 'itemlist') {
    const lines = Array.isArray(v) ? v : [];
    return lines.length ? lines.reduce((s, l) => s + (Number(l?.qty) || 0), 0) : null;
  }
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * 算公式（遞迴下降，不用 eval）
 * @param {string[]} formula
 * @param {(key: string) => number|null} valueOf
 * @returns {{ ok: boolean, value?: number, missing?: boolean, error?: string }}
 */
export function evalFormula(formula = [], valueOf = () => null) {
  const toks = formula.map(String);
  let i = 0;
  let missing = false;
  const fail = (error) => { throw Object.assign(new Error(error), { calc: true }); };
  const expr = () => {
    let v = term();
    while (toks[i] === '+' || toks[i] === '-') { const op = toks[i++]; const r = term(); v = op === '+' ? v + r : v - r; }
    return v;
  };
  const term = () => {
    let v = factor();
    while (toks[i] === '*' || toks[i] === '/') {
      const op = toks[i++]; const r = factor();
      if (op === '/' && r === 0) { missing = true; v = 0; } else v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  const factor = () => {
    const t = toks[i];
    if (t === undefined) fail('公式還沒寫完');
    if (t === '-') { i++; return -factor(); }
    if (t === '(') { i++; const v = expr(); if (toks[i] !== ')') fail('括號沒有配對'); i++; return v; }
    if (isNum(t)) { i++; return Number(t); }
    const k = refKey(t);
    if (k) { i++; const v = valueOf(k); if (v === null || v === undefined || !Number.isFinite(v)) { missing = true; return 0; } return v; }
    fail(`看不懂「${CALC_OPS[t] || t}」的位置`);
    return 0;
  };
  try {
    if (!toks.length) return { ok: false, error: '公式是空的' };
    const v = expr();
    if (i < toks.length) fail(`看不懂「${CALC_OPS[toks[i]] || toks[i]}」的位置`);
    if (missing) return { ok: true, missing: true };
    return { ok: true, value: v };
  } catch (e) {
    if (e.calc) return { ok: false, error: e.message };
    throw e;
  }
}

const round = (v, d) => { const p = 10 ** d; return Math.round((v + Number.EPSILON) * p) / p; };

/**
 * 把表單裡所有計算欄位算出來（直接改 data；算不出來＝''）
 *   照欄位順序算，後面的計算欄位可以用前面的
 */
export function applyCalcs(fields = [], data = {}) {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  fields.filter((f) => f.type === 'calc').forEach((f) => {
    const r = evalFormula(f.formula || [], (k) => sourceValue(byKey.get(k), data[k]));
    data[f.key] = r.ok && !r.missing && Number.isFinite(r.value) && Math.abs(r.value) <= CALC_LIMITS.abs ? round(r.value, f.decimals ?? 0) : '';
  });
  return data;
}

/** 公式的文字：「數量 × 單價」 */
export function formulaText(formula = [], fields = []) {
  return formula.map((t) => {
    const k = refKey(t);
    if (k) return fields.find((f) => f.key === k)?.label || '（已刪除的欄位）';
    return CALC_OPS[t] || String(t);
  }).join(' ');
}

/** 顯示：千分位＋單位（「12,500 元」） */
export function calcText(f, v) {
  if (v === '' || v === null || v === undefined || !Number.isFinite(Number(v))) return '';
  const d = f?.decimals ?? 0;
  return `${Number(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: d })}${f?.suffix ? ` ${f.suffix}` : ''}`;
}

/**
 * 存流程時清理、檢查公式
 * @param {object} f 原始欄位
 * @param {object[]} before 這個欄位前面的欄位（已清理）：只能用這些，避免互相引用
 * @returns {{ out: { formula, decimals, suffix }, error: string }}
 */
export function cleanCalc(f, before = []) {
  const raw = Array.isArray(f.formula) ? f.formula.slice(0, CALC_LIMITS.tokens + 1) : [];
  const ok = new Set(before.filter((x) => CALC_SOURCE_TYPES.includes(x.type)).map((x) => x.key));
  const formula = [];
  let error = '';
  raw.forEach((t) => {
    const s = typeof t === 'number' ? String(t) : String(t ?? '').trim();
    const k = refKey(s);
    if (k) { if (ok.has(k)) formula.push(`{${k}}`); else error ||= '公式用到的欄位要是前面的數字或計算欄位'; return; }
    if (CALC_OPS[s]) { formula.push(s); return; }
    if (isNum(s) && s.length <= 15) { formula.push(s); return; }
    error ||= `公式裡有看不懂的「${s}」`;
  });
  if (raw.length > CALC_LIMITS.tokens) error ||= `公式最多 ${CALC_LIMITS.tokens} 個項目`;
  if (!formula.length) error ||= '請設定公式（例如 數量 × 單價）';
  else if (!formula.some(refKey)) error ||= '公式至少要用到一個欄位';
  if (!error) { const r = evalFormula(formula, () => 1); if (!r.ok) error = r.error; }
  const decimals = Math.min(CALC_LIMITS.decimals, Math.max(0, Math.round(Number(f.decimals) || 0)));
  const suffix = String(f.suffix ?? '').trim().slice(0, CALC_LIMITS.suffix);
  return { out: { formula, decimals, ...(suffix ? { suffix } : {}) }, error };
}

/* ======================================================================
 * 📊 統計：數字、計算欄位的總和／平均（📒 登記表下面那一列）
 *   agg：'sum'（預設）｜'avg'｜'none'
 * ====================================================================== */
export const AGG_KINDS = { sum: '總和', avg: '平均', none: '不用統計' };
export const aggOf = (f) => (AGG_KINDS[f?.agg] ? f.agg : 'sum');

/** 一欄的統計：{ agg, value, n }（n＝有填的列數；沒有可以算的 → value: null） */
export function aggregate(f, values = []) {
  const agg = aggOf(f);
  const nums = values.map((v) => (v === '' || v === null || v === undefined ? NaN : Number(v))).filter(Number.isFinite);
  if (agg === 'none' || !nums.length) return { agg, value: null, n: nums.length };
  const sum = nums.reduce((a, b) => a + b, 0);
  const d = Math.max(f?.decimals ?? 0, ...nums.map((n) => (String(n).split('.')[1] || '').length));
  const value = round(agg === 'avg' ? sum / nums.length : sum, agg === 'avg' ? Math.min(4, d + 2) : Math.min(4, d));
  return { agg, value, n: nums.length };
}

/** 數字顯示：千分位（小數最多 4 位）＋單位 */
export const numText = (v, suffix = '') => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '' : `${Number(v).toLocaleString('en-US', { maximumFractionDigits: 4 })}${suffix ? ` ${suffix}` : ''}`);
