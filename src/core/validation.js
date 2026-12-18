/**
 * 資料驗證（前端即時提示 + 後端強制檢查，共用同一套規則）
 */
import { ASSIGNABLE_ROLES } from '../domain/constants.js';
import { normalizeLines, ITEMLIST_MAX_LINES, ITEMLIST_DEFAULT_MAX, coerceLines } from '../domain/item-lines.js';
import { cleanFiles, FILE_LIMITS } from '../domain/attachments.js';
import { applyCalcs } from '../domain/calc.js';
import { pairedEndDate, daysLink, spanDays } from '../domain/workflows.js';

export const MAX_NOTE_LENGTH = 500;

/**
 * 依流程配方的 fields 驗證表單
 * @returns {{ ok: boolean, data: object, errors: Record<string,string> }}
 */
export function validateFormData(workflow, input = {}, { step = '', all = false } = {}) {
  const data = {};
  const errors = {};
  // 申請時只檢查申請時填的欄位；step＝某一步的人按下去時填的欄位（fill_at）；all＝資料修正：全部欄位（途中才填的不算必填）
  for (const g of workflow.fields) {
    if (g.type === 'calc') continue; // 🧮 系統算（下面），不用填
    if (!all && (g.fill_at || '') !== step) { if (!step) data[g.key] = ['itemlist', 'file'].includes(g.type) ? [] : ''; continue; }
    const f = all && g.fill_at ? { ...g, required: false } : g;
    let v = input[f.key];
    if (f.type === 'check') {
      // 是／否：打勾＝是；必填＝一定要打勾（例如「已確認數量無誤」）
      const on = v === true || v === 'true' || v === '1' || v === 1 || v === '是';
      if (f.required && !on) errors[f.key] = `請勾選「${f.label}」`;
      data[f.key] = on ? '是' : '';
      continue;
    }
    if (f.type === 'file') {
      // 📎 附件：[{ id, name, size, type }]（檔案先上傳拿到 id；後端另外檢查 id 是不是自己上傳的）
      const files = cleanFiles(v);
      data[f.key] = files;
      const max = f.maxFiles ?? FILE_LIMITS.perField;
      if (!files.length) { if (f.required) errors[f.key] = `請附上「${f.label}」`; continue; }
      if (files.length > max) errors[f.key] = `「${f.label}」最多 ${max} 個檔案`;
      continue;
    }
    if (f.type === 'itemlist') {
      // 品項清單：[{ item, qty, warehouseId }]；一樣都沒選＝空白
      const lines = coerceLines(f, v, input); // 舊的寫法（品名＋數量欄位）也當成一行
      data[f.key] = lines;
      const max = f.max ?? ITEMLIST_DEFAULT_MAX;
      if (!lines.length) { if (f.required) errors[f.key] = `請選擇「${f.label}」（至少一樣）`; continue; }
      if (lines.length > ITEMLIST_MAX_LINES) errors[f.key] = `「${f.label}」一張單最多 ${ITEMLIST_MAX_LINES} 樣，請分成兩張申請`;
      else if (lines.some((l) => !f.options.includes(l.item))) errors[f.key] = `「${lines.find((l) => !f.options.includes(l.item)).item}」目前不能申請，請重新選擇`;
      else if (lines.some((l) => !Number.isInteger(l.qty) || l.qty < 1 || l.qty > max)) errors[f.key] = `「${lines.find((l) => !Number.isInteger(l.qty) || l.qty < 1 || l.qty > max).item}」的數量需為 1–${max} 的整數`;
      continue;
    }
    if (typeof v === 'string') v = v.trim();
    const empty = v === undefined || v === null || v === '';

    if (empty) {
      if (f.required) errors[f.key] = `請填寫「${f.label}」`;
      data[f.key] = '';
      continue;
    }
    if (f.type === 'select') {
      if (!f.options.includes(v)) errors[f.key] = `「${f.label}」的選項無效`;
    } else if (f.type === 'stepper') {
      const n = Number(v), min = f.min ?? 0, max = f.max ?? 999;
      if (!Number.isInteger(n) || n < min || n > max) errors[f.key] = `「${f.label}」需為 ${min}–${max} 的整數`;
      else v = n;
    } else if (f.type === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || Number.isNaN(new Date(`${v}T00:00:00`).getTime())) errors[f.key] = `「${f.label}」日期格式不對`;
    } else if (f.type === 'time') {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) errors[f.key] = `「${f.label}」時間格式不對`;
    } else if (f.type === 'phone') {
      if (String(v).length > 30 || !/\d/.test(String(v)) || /[^\d\s()+#*,\-－（）轉分機ext.]/i.test(String(v))) errors[f.key] = `「${f.label}」請填電話號碼（可以加分機，例如 02-1234-5678 轉 12）`;
    } else if (['text', 'person', 'unit'].includes(f.type)) {
      if (String(v).length > (f.type === 'text' ? 100 : 30)) errors[f.key] = `「${f.label}」最多 ${f.type === 'text' ? 100 : 30} 字`;
    } else if (String(v).length > (f.maxLength ?? 500)) {
      errors[f.key] = `「${f.label}」最多 ${f.maxLength ?? 500} 字`;
    }
    data[f.key] = v;
  }
  // 📅 開始～結束日期：結束不能比開始早；「天數」不能比日期多（含頭尾；扣掉假日可以比較少）
  if (!step || all) {
    const label = (k) => workflow.fields.find((f) => f.key === k)?.label || '';
    workflow.fields.filter((f) => f.type === 'date').forEach((f) => {
      const end = pairedEndDate(workflow, f.key);
      if (end && data[f.key] && data[end.key] && !errors[f.key] && !errors[end.key] && spanDays(data[f.key], data[end.key]) === null) errors[end.key] = `「${end.label}」不能比「${f.label}」早`;
    });
    const link = daysLink(workflow);
    const span = link && !errors[link.from] && !errors[link.to] ? spanDays(data[link.from], data[link.to]) : null;
    if (span !== null && !errors[link.days] && data[link.days] !== '' && Number(data[link.days]) > span) {
      errors[link.days] = `「${label(link.days)}」不能比「${label(link.from)}」～「${label(link.to)}」的 ${span} 天多`;
    }
  }
  // 🧮 自動計算（申請時、資料修正：用這次的資料算；途中填的由引擎合併後再算）
  if (!step) applyCalcs(workflow.fields, Object.assign(data, Object.fromEntries(workflow.fields.filter((f) => f.type === 'calc').map((f) => [f.key, '']))));
  return { ok: Object.keys(errors).length === 0, data, errors };
}

export const validatePassword = (pw) => (String(pw ?? '').length >= 4 ? '' : '密碼至少 4 碼');

/** 帳號：3–20 個英文、數字或 . _ -（不分大小寫，不能重複） */
export const validateAccount = (account) => (/^[A-Za-z0-9._-]{3,20}$/.test(String(account ?? '')) ? '' : '帳號需為 3–20 個英文、數字或 . _ -');

/** 暫時密碼有效多久（忘記密碼 → 系統管理員同意後發給本人） */
export const TEMP_PASSWORD_HOURS = 24;
/** 管理員幫別人設的密碼（新增帳號、重設密碼）＝暫時密碼：預設幾天內要登入改掉；可以指定 1–30 天 */
export const ADMIN_TEMP_PASSWORD_DAYS = 7;
export const tempDaysOf = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 ? Math.min(n, 30) : ADMIN_TEMP_PASSWORD_DAYS; };

/** 暫時密碼：8 碼，不用容易看錯的字（0/O、1/l/I） */
export function makeTempPassword(rand = Math.random) {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const pick = () => {
    const r = rand();
    if (!(r >= 0 && r < 1)) throw new Error('random() must return 0 <= x < 1'); // 亂數來源有問題就不要產生（避免少字）
    return chars[Math.floor(r * chars.length)];
  };
  return Array.from({ length: 8 }, pick).join('');
}

/** 職稱（選填，例如：主任、組長、堂長、照服員） */
export const validateTitle = (title) => (String(title ?? '').trim().length > 10 ? '職稱最多 10 字' : '');

/** 分機（選填，例如：1234、#123、1234／1235） */
export const validateExt = (ext) => (String(ext ?? '').trim().length > 20 ? '分機最多 20 字' : '');

/** 新增帳號 */
export function validateNewUser(input = {}) {
  const data = {
    name: String(input.name ?? '').trim(),
    title: String(input.title ?? '').trim(),
    ext: String(input.ext ?? '').trim(),
    unitId: String(input.unitId ?? '').trim(),
    account: String(input.account ?? '').trim(),
    password: String(input.password ?? ''),
    role: input.role,
  };
  const errors = {};
  if (!data.name) errors.name = '請輸入姓名';
  else if (data.name.length > 20) errors.name = '姓名最多 20 字';
  const titleErr = validateTitle(data.title);
  if (titleErr) errors.title = titleErr;
  const extErr = validateExt(data.ext);
  if (extErr) errors.ext = extErr;
  const accountErr = validateAccount(data.account);
  if (accountErr) errors.account = accountErr;
  const pwErr = validatePassword(data.password);
  if (pwErr) errors.password = pwErr;
  if (!ASSIGNABLE_ROLES.includes(data.role)) errors.role = '請選擇角色';
  return { ok: Object.keys(errors).length === 0, data, errors };
}
