/**
 * 💬 通知內容裡的變數：在通知文字裡寫 {下週三}、{明天}、{3天後}、{申請人}、{領取品項}、{可提供時間}…
 *   送出通知的那一刻才換成真的值（日期以那天算），例：
 *     「東西備好了，請於{下週三} 下午 2 點到總務處領取」→「東西備好了，請於12/23（三） 下午 2 點到總務處領取」
 *   固定的時間直接打字就好（「下午 2 點」）；欄位用欄位名稱（途中才填的也可以，例如倉庫回填的「可提供時間」）
 *   前後端共用：流程引擎（core/engine.js）換值、儲存流程時檢查（core/workflow-rules.js）、編輯器的「＋ 插入」和預覽
 */
import { fieldText, isItemList, linesText } from './item-lines.js';

/** 通知文字最長幾個字（有變數會比較長，放寬一點） */
export const NOTIFY_TEXT_MAX = 100;
/** 可以放變數的文字：輪到時／通知步驟的內容、駁回、退回時通知申請人的話 */
export const NOTIFY_TEXT_KEYS = ['notify_text', 'reject_notify', 'return_notify'];

const WEEK = '日一二三四五六';
/** 週一開始的順序（台灣的「本週」從週一算） */
const MON_FIRST = '一二三四五六日';

/** 12/23（三） */
export const fmtNotifyDate = (d) => `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）`;

/** 文字裡的 {變數}（照出現順序，可能重複） */
export const varNames = (text) => [...String(text || '').matchAll(/\{([^{}\n]{1,30})\}/g)].map((m) => m[1].trim());

/**
 * 日期變數 → 那一天（以 base 那天算）；不是日期變數 → null
 *   今天、明天、後天、3天後
 *   本週三／這週三、下週三、下下週三（週也可以寫「星期」「禮拜」：下禮拜三）
 *   最近的週三：明天起第一個週三（今天週三 → 下週三）
 */
export function dateVar(name, base = new Date()) {
  const day = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const add = (n) => { const d = new Date(day); d.setDate(d.getDate() + n); return d; };
  const n = String(name || '').replace(/\s/g, '');
  const fixed = { 今天: 0, 明天: 1, 後天: 2, 大後天: 3 }[n];
  if (fixed !== undefined) return add(fixed);
  let m = /^(\d{1,3})天後$/.exec(n);
  if (m) return add(Number(m[1]));
  m = /^(本|這|下下|下|最近的)(週|周|星期|禮拜)([一二三四五六日天])$/.exec(n);
  if (!m) return null;
  const target = MON_FIRST.indexOf(m[3] === '天' ? '日' : m[3]);
  const today = (day.getDay() + 6) % 7;
  if (m[1] === '最近的') return add(((target - today + 6) % 7) + 1);
  return add(target - today + { 本: 0, 這: 0, 下: 7, 下下: 14 }[m[1]]);
}

/** 這張單的基本資料（不是欄位）：申請人、單位、單號… */
export const RECORD_VARS = [
  { name: '申請人', sub: '送出申請的人', sample: '王小明', of: (rec) => rec.applicantName },
  { name: '單位', sub: '申請人的單位', sample: '一堂', of: (rec) => rec.unitName },
  { name: '單號', sub: '例：WR-20261215-001', sample: 'WR-20261215-001', of: (rec) => rec.id },
  { name: '申請日期', sub: '送出申請那天', sample: null, of: (rec) => (rec.createdAt ? fmtNotifyDate(new Date(rec.createdAt)) : '') },
  { name: '申請內容', sub: '完整的申請摘要（品項全部列出）', sample: '（申請摘要）', of: (rec, ctx) => ctx.summary(rec) },
  { name: '經手人', sub: '最近一位按下去（核准、完成…）的人', sample: '陳大明', of: (rec) => [...(rec.history || [])].reverse().find((h) => h.actorId && h.actorId !== 'system' && h.actorId !== rec.applicantId)?.actorName || '' },
];

/** 欄位的值 → 通知裡的文字：日期「12/23（三）」、品項清單全部列出、沒填「（未填）」 */
export function fieldVarText(f, v) {
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return '（未填）';
  if (f.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) {
    const [y, mo, d] = String(v).split('-').map(Number);
    return fmtNotifyDate(new Date(y, mo - 1, d));
  }
  if (isItemList(f)) return linesText(v);
  return fieldText(f, v);
}

const fieldByName = (fields, name) => (fields || []).find((f) => f.type !== 'file' && String(f.label || '').trim() === name);

/**
 * 把通知文字裡的變數換成真的值；不認得的照原樣留著
 * @param {string} text
 * @param {object} rec 單據（snapshot、data、applicantName…）
 * @param {{ now?: Date|string, summary?: (rec) => string, sample?: boolean }} [opts]
 *   sample：編輯器預覽，欄位顯示成〈欄位名稱〉、申請人等用範例
 */
export function fillNotifyText(text, rec, { now = new Date(), summary = () => '', sample = false } = {}) {
  const base = new Date(now);
  const fields = rec?.snapshot?.fields || [];
  return String(text || '').replace(/\{([^{}\n]{1,30})\}/g, (all, raw) => {
    const name = raw.trim();
    const f = fieldByName(fields, name);
    if (f) return sample ? `〈${name}〉` : fieldVarText(f, rec.data?.[f.key]);
    const r = RECORD_VARS.find((x) => x.name === name);
    if (r) return sample ? (r.sample ?? fmtNotifyDate(base)) : String(r.of(rec, { summary }) ?? '');
    const d = dateVar(name, base);
    return d ? fmtNotifyDate(d) : all;
  });
}

/** 自訂文字後面還要接「（申請人・單位）：摘要」時，先拿掉結尾自己打的「：」（不然變成「：：」） */
export const trimTail = (text) => String(text || '').replace(/[：:]\s*$/, '');

/** 認得的變數：欄位名稱、這張單的資料、日期 */
export const knownVar = (name, fields) => !!(fieldByName(fields, name) || RECORD_VARS.some((x) => x.name === name) || dateVar(name));

/** 通知文字用到的欄位（依名稱） */
export const varFields = (text, fields) => [...new Set(varNames(text))].map((n) => fieldByName(fields, n)).filter(Boolean);

/** 自訂的文字已經放了申請內容（或摘要裡的欄位）→ 後面不用再接一次摘要 */
export function hasSummaryVar(text, flow) {
  const names = varNames(text);
  if (names.includes('申請內容')) return true;
  const keys = flow?.summary_fields?.length ? flow.summary_fields : [flow?.fields?.[0]?.key];
  return varFields(text, flow?.fields).some((f) => keys.includes(f.key));
}
/** 自訂的文字已經放了申請人 → 不用再加「（申請人・單位）」 */
export const hasApplicantVar = (text) => varNames(text).includes('申請人');

/**
 * 編輯器「＋ 插入變數」的分類（📅 日期分幾組、這張單、申請時填的、途中填的）
 * @param {object[]} fields 流程的欄位
 * @param {{ ready?: (f) => boolean, lateNote?: (f) => string, now?: Date }} [opts]
 *   ready：這個途中才填的欄位在這一步之前填好了沒（還沒 → 灰掉，note 說要等哪一步）
 */
export function notifyVarGroups(fields = [], { ready = () => true, lateNote = () => '', now = new Date() } = {}) {
  const item = (name, sub = '') => ({ value: `{${name}}`, label: `{${name}}`, sub });
  const dated = (name, extra = '') => item(name, `${extra}${extra ? '：' : ''}以今天送出 → ${fmtNotifyDate(dateVar(name, now))}`);
  const usable = (fields || []).filter((f) => f.type !== 'file' && String(f.label || '').trim());
  const early = usable.filter((f) => !f.fill_at);
  const late = usable.filter((f) => f.fill_at);
  return [
    { icon: '📅', label: '今天・明天・幾天後', hint: '送出通知那天算', items: [dated('今天'), dated('明天'), dated('後天'), dated('3天後', '數字可以自己改，例：{7天後}')] },
    { icon: '📅', label: '本週幾', hint: '這個禮拜（週一到週日）', items: [...MON_FIRST].map((w) => dated(`本週${w}`)) },
    { icon: '📅', label: '下週幾', hint: '下個禮拜（下下週：{下下週三}）', items: [...MON_FIRST].map((w) => dated(`下週${w}`)) },
    { icon: '📅', label: '最近的週幾', hint: '明天起第一個（今天週三 → 下週三）', items: [...MON_FIRST].map((w) => dated(`最近的週${w}`)) },
    { icon: '👤', label: '這張單', items: RECORD_VARS.map((x) => item(x.name, x.sub)) },
    { icon: '📝', label: '申請時填的欄位', items: early.map((f) => item(f.label.trim(), isItemList(f) ? '品項全部列出' : f.type === 'date' ? '日期顯示成 12/23（三）' : '')) },
    { icon: '🕒', label: '途中填的欄位', hint: '例如倉庫回填的可提供時間', items: late.map((f) => ({ ...item(f.label.trim(), ready(f) ? '前面的步驟填好的' : ''), disabled: !ready(f), note: lateNote(f) })) },
  ].filter((g) => g.items.length);
}
