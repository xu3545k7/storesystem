/**
 * 🔀 條件分支：條件寫在「箭頭」上
 *   stage.when＝進到這個階段的箭頭；task.when＝同一階段好幾個步驟時，分岔到這一步的箭頭
 *   流程走到那裡時判斷，不符合就自動略過（算完成，歷程記一筆 skip）
 *   when = [{ field, op, value }]：全部符合才走（AND）；空的＝一定走
 *   field：
 *     表單欄位的 key
 *     '_unit'＝申請人的單位（value 是單位 id）
 *     '@task:<步驟代碼>'＝前面某一步的結果（核准／駁回／確認沒問題／回報過問題／逾時／被略過）
 *     🚦 送出時檢查（送出時算好記在單上 rec.timeHits、rec.quota，後面的箭頭也照那時候的結果）：
 *       '@time:<規則>'＝⏱️ 時間規則不符合（op 'hit'）：overlap 時間重疊（n＝同時最多幾筆；跟誰比看 🗓️ 時間設定的「同一個」）、count 次數超過（per、n）、
 *                     hours 時數超過（per、n）、rest 中間休息不夠（n 小時）、streak 連續太多天（n）、cross 撞到別的表（source）
 *                     規則的參數直接寫在條件上：{ field: '@time:count', op: 'hit', n: 2, per: 'month' }
 *                     「同一個」（同一位申請人、同一間會議室…）和哪個欄位是日期，看流程的 🗓️ 時間設定（conflict）
 *       '@quota'＝📊 超過單位領用上限（op 'over'）
 *       '@dup'＝🧾 跟別張單（或登記表、別的流程）重複（op 'hit'）：{ keys: [欄位…], source: ''｜'reg:<id>'｜'wf:<id>' }
 *       '@sum'＝➕ 累計超過（op 'hit'）：{ key: 數字欄位, n: 上限, per: day|week|month|year, same: '@applicant'｜'@unit'｜'' }
 *     '_who'＝申請人是誰（op 'is'｜'not'，value＝對象 slot 清單：人、職稱、單位、層級；建立單據時算好記在 rec.whoHits）
 *     '_now'＝送出（走到箭頭）的時間：星期幾（weekday）、幾點以前／以後（before／after，value 'HH:MM'）
 *   比較別的東西（ref）：{ field, op, ref: 欄位 key｜'@today'（今天）｜'@applicant'（申請人自己）, add: 加幾天（日期）／加多少（數字） }
 *     例：「結束日期」早於「開始日期」、「開始日期」早於「今天 + 3 天」（要提前 3 天申請）、「數量」大於「庫存」
 *   日期欄位：早於／晚於／同一天／是星期幾（value [0..6]，0＝日）；時間欄位：早於／晚於；文字：開頭是、格式不對（手機、Email、身分證…）
 *   「或」：when 裡的一項可以是 { any: [規則, 規則…] }（符合其中一個就算），跟其他項「而且」
 *   例：「金額 > 10000」才走院長審核；「院長審 駁回時」→ 通知申請人（駁回不再直接結束，改走這條）
 *       申請後面「⏱️ 同一個人時間重疊」→ 🚫 駁回（送出時就擋下來，告訴申請人跟哪一筆撞）
 *       「📊 超過單位上限」→ ✅ 單位主管審核（＝超量審核）
 *   要走「二選一」：兩條箭頭各寫相反的條件（例如 >10000 給院長、≤10000 給主任）
 *
 * 🚫 駁回（REJECT）：一種步驟，走到就駁回這張單；要接在條件後面（不然每張都駁回）
 *   在任何人經手之前就走到（例如接在申請後面）＝送出時就擋下來，不會產生單據，申請人當場看到原因
 *   只有駁回的階段：不符合就繼續往下走（不用另外決定「否則」）
 *
 * 判斷的時間：流程「走到箭頭」的時候（途中才填的欄位、前面步驟的結果，要在更前面的階段就有）
 */
import { isItemList } from './item-lines.js';
import { RULE_TYPES, RULE_N, RULE_PERIODS } from './conflicts.js';

export const APPLICANT_UNIT_FIELD = '_unit';
export const TASK_PREFIX = '@task:';
export const isTaskRule = (key) => String(key || '').startsWith(TASK_PREFIX);
export const taskIdOf = (key) => String(key || '').slice(TASK_PREFIX.length);
export const MAX_RULES = 10;

/* ---------- 🚦 送出時檢查：⏱️ 時間規則、📊 超過單位上限 ---------- */
export const TIME_PREFIX = '@time:';
export const QUOTA_FIELD = '@quota';
/** 🧾 跟別張單重複、➕ 累計超過（送出時算好記在 rec.timeHits，跟時間規則一樣） */
export const DUP_FIELD = '@dup';
export const SUM_FIELD = '@sum';
/** 申請人是誰（人、職稱、單位、層級）；送出的時間 */
export const WHO_FIELD = '_who';
export const NOW_FIELD = '_now';
/** 比較的對象：今天、申請人自己 */
export const TODAY = '@today';
export const SELF = '@applicant';
export const isTimeRule = (key) => String(key || '').startsWith(TIME_PREFIX);
/** 送出時要查別的單才算得出來的（⏱️ 時間、🧾 重複、➕ 累計） */
export const isCheckRule = (key) => isTimeRule(key) || key === DUP_FIELD || key === SUM_FIELD;
/** 「或」的一組 */
export const isAny = (r) => Array.isArray(r?.any);
/** 全部的規則（「或」的那一組攤開） */
export const leafRules = (when) => (Array.isArray(when) ? when : []).flatMap((r) => (isAny(r) ? r.any : [r]));
/**
 * 拿掉某些規則（例如用到被刪掉的欄位）：「或」的那一組裡拿掉後剩一個就變回一般的，沒了就整組拿掉
 * @returns {object[]}
 */
export function dropRules(when, bad) {
  return (Array.isArray(when) ? when : []).map((r) => {
    if (!isAny(r)) return bad(r) ? null : r;
    const left = r.any.filter((x) => !bad(x));
    return left.length > 1 ? { ...r, any: left } : left[0] || null;
  }).filter(Boolean);
}
/** 每一條規則都換掉（例如換欄位代碼） */
export const mapRules = (when, fn) => (Array.isArray(when) ? when : []).map((r) => (isAny(r) ? { ...r, any: r.any.map(fn) } : fn(r)));
export const timeTypeOf = (key) => String(key || '').slice(TIME_PREFIX.length);
/** 條件可以用的時間規則（👥 每天至少幾筆只在排班表標缺人，不是條件） */
export const TIME_COND_TYPES = ['overlap', 'count', 'hours', 'rest', 'streak', 'cross'];
/** 選單上的名字 */
export const TIME_COND_LABEL = { overlap: '時間重疊', count: '次數超過上限', hours: '時數超過上限', rest: '中間休息不夠', streak: '連續太多天', cross: '撞到別的表' };
/** 🔗 別的表叫什麼（畫面、伺服器各自設定；不知道＝「別的表」） */
let sourceNamer = () => '';
export const setSourceNamer = (fn) => { sourceNamer = typeof fn === 'function' ? fn : () => ''; };
/** 新加的時間條件（預設值跟 📏 規則一樣） */
export function newTimeCond(type) {
  const out = { field: TIME_PREFIX + type, op: 'hit' };
  if (RULE_N[type]) out.n = RULE_N[type][2];
  if (type === 'count') out.per = 'month';
  if (type === 'hours') out.per = 'week';
  if (type === 'cross') out.source = '';
  return out;
}
/** 同樣的規則＝同一個代碼（送出時算一次，記在 rec.timeHits[代碼]） */
export const timeSig = (r) => [timeTypeOf(r.field), r.n ?? '', r.per || '', r.source || ''].join(':');
/** 🚦 送出時檢查的代碼（⏱️ 時間規則、🧾 重複、➕ 累計） */
export const checkSig = (r) => (isTimeRule(r.field) ? timeSig(r)
  : r.field === DUP_FIELD ? ['dup', (r.keys || []).join('+'), r.source || ''].join(':')
    : ['sum', r.key || '', r.n ?? '', r.per || '', r.same ?? ''].join(':'));
/** 「申請人是…」的代碼（rec.whoHits） */
export const whoSig = (r) => `who:${(Array.isArray(r.value) ? r.value : []).join('|')}`;
/** 時間條件 → 📏 規則（time-rules.js 的 checkRules 用） */
export const timeRuleOf = (r) => {
  const type = timeTypeOf(r.field);
  const out = { id: timeSig(r), type };
  if (RULE_N[type]) out.n = Number(r.n) || RULE_N[type][2];
  if (r.per) out.per = r.per;
  if (type === 'cross') out.source = r.source || '';
  return out;
};
/**
 * 「同一個人時間重疊」「同一個人每月超過 2 筆」「撞到「值班表」」
 * @param {string} [scope] 跟誰比（scopeText：「同一個人」「同一個「會議室」」）；不知道或任何兩筆都比＝''
 */
export function timeCondText(r, scope = '') {
  const type = timeTypeOf(r.field);
  const n = r.n ?? RULE_N[type]?.[2];
  const per = RULE_PERIODS[r.per] || '';
  const who = scope || '';
  const text = {
    overlap: Number(n) > 1 ? `${who}同一時間超過 ${n} 筆` : `${who}時間重疊`,
    count: `${who}${per || '每月'}超過 ${n} 筆`,
    hours: `${who}${per || '每週'}超過 ${n} 小時`,
    rest: `${who}跟前後一筆隔不到 ${n} 小時`,
    streak: `${who}連續超過 ${n} 天`,
    cross: r.source ? `撞到「${sourceNamer(r.source) || r.name || '別的表'}」` : '撞到別的表（還沒選哪一個）',
  }[type] || '時間規則';
  return `${RULE_TYPES[type]?.icon || '⏱️'} ${text}`;
}
const usesQuota = (when) => leafRules(when).some((r) => r.field === QUOTA_FIELD);
/** 📊 超量審核：箭頭寫「超過單位上限」的審核（舊的單：系統插在最前面的 gate === 'quota'） */
export const isQuotaGate = (task, stage) => task?.type === 'APPROVE' && (task.gate === 'quota' || usesQuota(task.when) || usesQuota(stage?.when));
/** 流程有沒有用到「超過單位上限」 */
export const flowUsesQuota = (stages = []) => stages.some((st) => usesQuota(st.when) || (st.tasks || []).some((t) => usesQuota(t.when)));
/**
 * 超過單位上限時流程圖上怎麼走（填單畫面的提示、要不要寫需求說明）：
 *   'reject'＝接到 🚫 駁回（不能送出）；'review'＝有一關審核（超量審核，要寫需求說明）；'none'＝照常走（單上標超量）
 */
export function quotaOverAction(stages = []) {
  const rejects = stages.some((st) => (onlyReject(st) && usesQuota(st.when)) || (st.tasks || []).some((t) => t.type === 'REJECT' && usesQuota(t.when)));
  if (rejects) return 'reject';
  return stages.some((st) => (st.tasks || []).some((t) => isQuotaGate(t, st))) ? 'review' : 'none';
}
/**
 * 流程圖上的 🚦 送出時檢查（⏱️ 時間規則、📊 超過單位上限）寫在哪、接到哪：
 *   [{ rule, text: '⏱️ 同一個人時間重疊', reject: 接到 🚫 駁回, to: ['主任審核'], si, ti? }]（ti：分岔到某一步的箭頭）
 *   填單畫面的提示、🗓️ 時間設定、📊 數量管控的方塊都用這個說明「哪些情況會怎樣」
 * @param {{ scope?: string }} [opts] scope：時間規則跟誰比（scopeText）
 */
export function flowChecks(stages = [], { scope = '' } = {}) {
  const out = [];
  const isCheck = (r) => isCheckRule(r.field) || r.field === QUOTA_FIELD;
  stages.forEach((st, si) => {
    const early = stagesBeforeHuman(stages, si);
    leafRules(st.when).filter(isCheck).forEach((r) => out.push({ rule: r, text: describeRule(r, [], undefined, [], scope), reject: onlyReject(st), early, to: (st.tasks || []).map((t) => t.label || '未命名'), si }));
    (st.tasks || []).forEach((t, ti) => leafRules(t.when).filter(isCheck).forEach((r) => out.push({ rule: r, text: describeRule(r, [], undefined, [], scope), reject: t.type === 'REJECT', early, to: [t.label || '未命名'], si, ti })));
  });
  return out;
}
/** 第 si 階段之前都沒有人要經手（只有通知、登記、駁回）＝走到這裡的時候還在「送出」：🚫 駁回＝送出時就擋下來 */
export const stagesBeforeHuman = (stages = [], si) => stages.slice(0, si).every((st) => (st.tasks || []).every((t) => ['NOTIFY', 'REGISTER', 'REJECT'].includes(t.type)));
/** 「⏱️ 同一個人時間重疊就不能送出；🔢 同一個人每月超過 2 筆要多「主任審核」」 */
export const flowChecksText = (stages = [], { only = null, scope = '' } = {}) => flowChecks(stages, { scope })
  .filter((x) => !only || only(x.rule))
  .map((x) => `${x.text}${x.reject ? (x.early ? '就不能送出' : '會被駁回') : `要多一關「${x.to.join('」「')}」`}`).join('；');
/** 只有 🚫 駁回的階段 */
export const onlyReject = (st) => (st?.tasks || []).length > 0 && st.tasks.every((t) => t.type === 'REJECT');

/**
 * 流程裡用到的時間規則（🔀 條件裡的 ⏱️）→ 規則清單（排班表、送出時檢查用）
 *   接到 🚫 駁回的＝block（排班表標紅）；其他（例如走主管審核）＝warn（標黃）
 */
export function flowTimeRules(stages = []) {
  const map = new Map();
  const add = (when, reject) => leafRules(when).forEach((r) => {
    if (!isTimeRule(r.field)) return;
    const rule = timeRuleOf(r);
    map.set(rule.id, { ...rule, mode: reject || map.get(rule.id)?.mode === 'block' ? 'block' : 'warn' });
  });
  stages.forEach((st) => {
    add(st.when, onlyReject(st));
    (st.tasks || []).forEach((t) => add(t.when, t.type === 'REJECT'));
  });
  return [...map.values()];
}
/** 流程的時間設定（哪一天、同一個什麼）＋流程裡的時間規則＋👥 每天至少幾筆：檢查、排班表都用這個 */
export const flowConflict = (wf) => (wf?.conflict
  ? { ...wf.conflict, rules: [...flowTimeRules(wf.stages || []), ...(Array.isArray(wf.conflict.rules) ? wf.conflict.rules : []).filter((r) => r.type === 'cover')] }
  : null);

/** 每一類欄位能用的比較方式 */
export const COND_OPS = {
  num: [['gt', '大於'], ['gte', '大於或等於'], ['lt', '小於'], ['lte', '小於或等於'], ['eq', '等於'], ['ne', '不等於']],
  choice: [['eq', '是'], ['ne', '不是']],
  check: [['on', '有打勾'], ['off', '沒打勾']],
  text: [['has', '包含'], ['starts', '開頭是'], ['eq', '等於'], ['ne', '不等於'], ['fmtbad', '格式不對'], ['filled', '有填'], ['empty', '沒填']],
  person: [['self', '是申請人自己'], ['notself', '不是申請人自己'], ['eq', '是'], ['ne', '不是'], ['filled', '有填'], ['empty', '沒填']],
  file: [['filled', '有附件'], ['empty', '沒有附件']],
  date: [['before', '早於'], ['after', '晚於'], ['same', '是同一天'], ['weekday', '是星期…'], ['filled', '有填'], ['empty', '沒填']],
  clock: [['before', '早於'], ['after', '晚於'], ['filled', '有填'], ['empty', '沒填']],
  who: [['is', '是'], ['not', '不是']],
  now: [['weekday', '是星期…'], ['before', '早於'], ['after', '晚於']],
  // 前面某一步的結果（依步驟種類）
  APPROVE: [['approved', '核准了'], ['rejected', '駁回了'], ['timeout', '逾時了'], ['skipped', '被略過']],
  CONFIRM: [['ok', '確認沒問題'], ['problem', '回報過問題'], ['timeout', '逾時了'], ['skipped', '被略過']],
  EXECUTE: [['done', '完成了'], ['failed', '無法處理'], ['timeout', '逾時了'], ['skipped', '被略過']],
  NOTIFY: [['done', '有通知'], ['skipped', '被略過']],
  REGISTER: [['done', '有登記'], ['skipped', '被略過']],
  SUBFLOW: [['done', '開好了（或那張辦完了）'], ['rejected', '那張被駁回'], ['skipped', '被略過']],
  BATCH: [['done', '收好單了'], ['skipped', '被略過']],
  // 🚦 送出時檢查：只有一種（不符合規則／超過上限／重複／累計超過）；「否則」就是沒有
  time: [['hit', '是']],
  quota: [['over', '是']],
  dup: [['hit', '是']],
  sum: [['hit', '是']],
};
const SYMBOL = { gt: '>', gte: '≥', lt: '<', lte: '≤', eq: '＝', ne: '≠' };
/** 不用填比較值的比較方式 */
export const NO_VALUE_OPS = ['on', 'off', 'filled', 'empty', 'approved', 'rejected', 'timeout', 'skipped', 'ok', 'problem', 'done', 'failed', 'hit', 'over', 'self', 'notself'];
/** 可以跟別的欄位（或今天、申請人）比的比較方式 */
export const REF_OPS = { num: ['gt', 'gte', 'lt', 'lte', 'eq', 'ne'], date: ['before', 'after', 'same'], clock: ['before', 'after'], text: ['eq', 'ne'], person: ['eq', 'ne'] };
/** 星期幾（0＝日） */
export const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
export const weekdaysText = (v) => (Array.isArray(v) ? [...v].map(Number).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => `週${WEEKDAYS[d]}`).join('、') : '');
/** 文字的格式（「格式不對」用） */
export const TEXT_FORMATS = {
  digits: '只有數字', mobile: '手機號碼（09 開頭 10 碼）', phone: '電話號碼', email: 'Email', twid: '身分證字號', ban: '統一編號（8 碼）',
};
const twIdOk = (s) => {
  const m = /^([A-Z])([12890])(\d{8})$/.exec(s);
  if (!m) return false;
  const code = 'ABCDEFGHJKLMNPQRSTUVXYWZIO'.indexOf(m[1]) + 10;
  const digits = [Math.floor(code / 10), code % 10, ...`${m[2]}${m[3]}`.split('').map(Number)];
  const w = [1, 9, 8, 7, 6, 5, 4, 3, 2, 1, 1];
  return digits.reduce((n, d, i) => n + d * w[i], 0) % 10 === 0;
};
const banOk = (s) => {
  if (!/^\d{8}$/.test(s)) return false;
  const w = [1, 2, 1, 2, 1, 2, 4, 1];
  const sum = s.split('').reduce((n, d, i) => { const p = Number(d) * w[i]; return n + Math.floor(p / 10) + (p % 10); }, 0);
  return sum % 5 === 0 || (s[6] === '7' && (sum + 1) % 5 === 0);
};
/** 這個值符不符合格式 */
export function formatOk(fmt, raw) {
  const s = String(raw ?? '').trim();
  const bare = s.replace(/[\s\-－()（）]/g, '');
  switch (fmt) {
    case 'digits': return /^\d+$/.test(bare);
    case 'mobile': return /^09\d{8}$/.test(bare.replace(/^\+?886/, '0'));
    case 'phone': return /^\+?\d{6,15}(#\d{1,6})?$/.test(bare.replace(/(轉|分機|ext\.?)/i, '#'));
    case 'email': return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
    case 'twid': return twIdOk(s.toUpperCase());
    case 'ban': return banOk(bare);
    default: return true;
  }
}

/**
 * 欄位 → 條件的類別（null＝不能當條件）
 * @param {object|null} f 欄位；null 且 key 是 '_unit' 等特別的時候是申請人的事
 */
export function condKind(f, key = f?.key) {
  if (key === APPLICANT_UNIT_FIELD) return 'choice';
  if (key === WHO_FIELD) return 'who';
  if (key === NOW_FIELD) return 'now';
  if (isTimeRule(key)) return 'time';
  if (key === QUOTA_FIELD) return 'quota';
  if (key === DUP_FIELD) return 'dup';
  if (key === SUM_FIELD) return 'sum';
  if (!f) return null;
  if (f.type === 'stepper' || f.type === 'number' || f.type === 'calc' || isItemList(f)) return 'num'; // 品項清單：比「總數量」
  if (f.type === 'select') return 'choice';
  if (f.type === 'check') return 'check';
  if (f.type === 'file') return 'file';
  if (f.type === 'date') return 'date';
  if (f.type === 'time') return 'clock';
  if (f.type === 'person') return 'person';
  if (['text', 'textarea', 'unit', 'phone'].includes(f.type)) return 'text';
  return null;
}
/** 舊的條件：人的欄位以前算文字（包含、等於…），還是照文字比 */
const kindOps = (kind) => (kind === 'person' ? [...COND_OPS.person, ...COND_OPS.text.filter(([k]) => !COND_OPS.person.some(([p]) => p === k))] : COND_OPS[kind] || []);
export const opsOfKind = kindOps;

/**
 * 能當條件的東西：前面步驟的結果、申請人、欄位、🚦 送出時檢查：[{ key, label, kind, options?, task?, check? }]
 * @param {object[]} [tasks] 前面階段的步驟（箭頭之前就有結果的）
 * @param {{ time?: boolean, quota?: boolean, dup?: boolean }} [checks] time：表單有日期（可以用 ⏱️ 時間規則）；quota：有品項（可以用 📊 超過單位上限）
 */
export function condFields(fields = [], tasks = [], { time = false, quota = false, dup = true } = {}) {
  const nums = fields.filter((f) => condKind(f) === 'num' && !isItemList(f));
  return [
    ...tasks.map((t) => ({ key: TASK_PREFIX + t.id, label: `「${t.label || '未命名'}」的結果`, kind: t.type, task: true })),
    { key: APPLICANT_UNIT_FIELD, label: '申請人的單位', kind: 'choice', who: true },
    { key: WHO_FIELD, label: '申請人是誰（人、職稱、單位）', kind: 'who', who: true },
    { key: NOW_FIELD, label: '送出的時間（星期幾、幾點）', kind: 'now', who: true },
    ...fields.map((f) => ({ key: f.key, label: f.label || '（未命名）', kind: condKind(f), options: f.options, itemlist: isItemList(f), fill_at: f.fill_at || '', type: f.type })).filter((x) => x.kind),
    ...(time ? TIME_COND_TYPES.map((type) => ({ key: TIME_PREFIX + type, label: TIME_COND_LABEL[type], icon: RULE_TYPES[type].icon, sub: RULE_TYPES[type].hint, kind: 'time', check: true })) : []),
    ...(dup && fields.some((f) => DUP_TYPES.includes(f.type) && !f.fill_at) ? [{ key: DUP_FIELD, label: '跟別張單重複（單號、發票號碼、車牌＋日期…）', icon: '🧾', sub: '也可以跟登記表、別的流程比', kind: 'dup', check: true }] : []),
    ...(nums.length ? [{ key: SUM_FIELD, label: '累計超過（例：每月金額加起來超過 5000）', icon: '➕', sub: '同一個人／同一個單位／全部，每天、每週、每月、每年', kind: 'sum', check: true }] : []),
    ...(quota ? [{ key: QUOTA_FIELD, label: '超過單位領用上限', icon: '📊', sub: '依「🗺️ 組織圖」各單位的上限', kind: 'quota', check: true }] : []),
  ];
}
/**
 * 選了「看什麼」之後的新條件（預設值）：🧾 重複先勾第一個號碼類欄位、➕ 累計先選第一個數字、日期先跟今天比
 * @param {object} f condFields 的一項
 */
export function newCondRule(f, fields = []) {
  if (!f) return { field: '', op: '', value: '' };
  if (f.kind === 'dup') {
    const first = fields.find((x) => ['text', 'phone'].includes(x.type) && !x.fill_at) || fields.find((x) => DUP_TYPES.includes(x.type) && !x.fill_at);
    return { field: DUP_FIELD, op: 'hit', keys: first ? [first.key] : [], source: '' };
  }
  if (f.kind === 'sum') {
    const num = fields.find((x) => condKind(x) === 'num' && !isItemList(x) && !x.fill_at);
    return { field: SUM_FIELD, op: 'hit', key: num?.key || '', n: '', per: 'month', same: '@applicant' };
  }
  if (f.kind === 'who') return { field: WHO_FIELD, op: 'is', value: [] };
  if (f.kind === 'now') return { field: NOW_FIELD, op: 'weekday', value: [] };
  if (f.kind === 'date') return { field: f.key, op: 'before', ref: TODAY, add: 0 };
  const op = (kindOps(f.kind)[0] || [''])[0];
  return { field: f.key, op, value: '' };
}
/** 換比較方式時：不能跟別的比就拿掉 ref；星期幾換成陣列 */
export function ruleOpChanged(r, kind) {
  const out = { ...r };
  if (out.ref && !(REF_OPS[kind] || []).includes(out.op)) { delete out.ref; delete out.add; }
  if (out.op === 'weekday') out.value = Array.isArray(out.value) ? out.value : [];
  else if (Array.isArray(out.value)) out.value = '';
  if (out.op === 'fmtbad' && !TEXT_FORMATS[out.value]) out.value = 'mobile';
  if (NO_VALUE_OPS.includes(out.op)) { delete out.ref; delete out.add; out.value = ''; }
  return out;
}
/** 同一階段好幾個步驟：要幾個完成才往下（need：沒有＝全部；1＝其中一個；N＝N 個）；算在裡面的是要有人做的步驟 */
export const NEED_TYPES = ['APPROVE', 'EXECUTE', 'CONFIRM', 'SUBFLOW'];
export const needCount = (st) => (st?.tasks || []).filter((t) => NEED_TYPES.includes(t.type)).length;
export const needOf = (st) => { const n = Math.round(Number(st?.need)) || 0; return n >= 1 && n < needCount(st) ? n : 0; };
export const needText = (st) => { const n = needOf(st); return !n ? '' : n === 1 ? '其中一個完成就往下' : `${n} 個完成就往下`; };
/** 可以拿來比重複的欄位種類 */
export const DUP_TYPES = ['text', 'select', 'date', 'person', 'unit', 'phone', 'stepper', 'number', 'time'];
/** ➕ 累計：跟誰一起算 */
export const SUM_SAME = { '@applicant': '同一個人', '@unit': '同一個單位', '': '全部的單' };
/** ➕ 累計：多久算一次 */
export const SUM_PER = { day: '每天', week: '每週', month: '每月', year: '每年' };

const sumQty = (v) => (Array.isArray(v) ? v.reduce((n, l) => n + (Number(l?.qty) || 0), 0) : Number(v) || 0);
const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
const pad = (n) => String(n).padStart(2, '0');
/** 本地時間的日期 'YYYY-MM-DD'、時間 'HH:MM' */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localClock = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** 'YYYY-MM-DD' 加幾天 */
export function addDays(day, n = 0) {
  const d = new Date(`${day}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + (Number(n) || 0));
  return localDay(d);
}
const dayOk = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''));
const clockOf = (v) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(v ?? '')); return m ? `${pad(m[1])}:${m[2]}` : ''; };
/** 申請人是不是這個名字（人的欄位存名字；送出時對到人的記在 rec.fieldPeople） */
const isApplicant = (rec, key, raw) => {
  const id = rec?.fieldPeople?.[key];
  if (id) return id === rec?.applicantId;
  const s = String(raw ?? '').trim();
  return !!s && (s === String(rec?.applicantName ?? '').trim());
};

/**
 * 一條規則符不符合
 * @param {{ now?: Date }} [opt] now：現在（測試用）
 */
export function ruleMet(rule, rec, fields = rec?.snapshot?.fields || [], { now = new Date() } = {}) {
  if (isAny(rule)) return rule.any.some((r) => ruleMet(r, rec, fields, { now }));
  if (isCheckRule(rule.field)) return !!rec?.timeHits?.[checkSig(rule)]; // 送出時算好的
  if (rule.field === QUOTA_FIELD) return !!rec?.quota?.over;
  if (rule.field === WHO_FIELD) { const hit = !!rec?.whoHits?.[whoSig(rule)]; return rule.op === 'not' ? !hit : hit; }
  if (isTaskRule(rule.field)) {
    const st = rec?.tasks?.[taskIdOf(rule.field)];
    if (!st) return rule.op === 'skipped'; // 沒走到（例如被駁回的支線略過）
    const finished = st.status === 'done' && !st.skipped && st.result !== 'rejected' && st.result !== 'failed';
    switch (rule.op) {
      case 'approved': case 'ok': case 'done': return finished;
      case 'rejected': return st.result === 'rejected';
      case 'failed': return st.result === 'failed';
      case 'problem': return !!st.hadProblem;
      case 'timeout': return !!st.timedOut;
      case 'skipped': return !!st.skipped;
      default: return false;
    }
  }
  const data = rec?.data || {};
  // 比的對象：別的欄位、今天、申請人自己（可以加幾天／加多少）
  const refVal = (kind) => {
    if (rule.ref === TODAY) return kind === 'clock' ? localClock(now) : localDay(now);
    if (rule.ref === SELF) return rec?.applicantName || '';
    const rf = fields.find((x) => x.key === rule.ref);
    const v = data[rule.ref];
    return rf && (isItemList(rf) || Array.isArray(v)) ? sumQty(v) : v;
  };
  if (rule.field === NOW_FIELD) {
    if (rule.op === 'weekday') return (Array.isArray(rule.value) ? rule.value.map(Number) : []).includes(now.getDay());
    const c = localClock(now);
    const v = clockOf(rule.value);
    return !!v && (rule.op === 'before' ? c < v : c > v);
  }
  const f = fields.find((x) => x.key === rule.field);
  const kind = condKind(f, rule.field);
  const raw = rule.field === APPLICANT_UNIT_FIELD ? rec?.unitId || '' : data[rule.field];
  switch (kind) {
    case 'num': {
      const n = isItemList(f) || Array.isArray(raw) ? sumQty(raw) : Number(raw);
      const tv = rule.ref ? refVal('num') : rule.value;
      const v = Number(tv) + (rule.ref ? Number(rule.add) || 0 : 0);
      if (Number.isNaN(n) || isEmpty(raw)) return rule.op === 'ne'; // 沒填：只有「不等於」算符合
      if (rule.ref && (isEmpty(tv) || Number.isNaN(v))) return false; // 比的那一欄沒填：不算
      return { gt: n > v, gte: n >= v, lt: n < v, lte: n <= v, eq: n === v, ne: n !== v }[rule.op] ?? false;
    }
    case 'choice': return rule.op === 'ne' ? String(raw ?? '') !== String(rule.value) : String(raw ?? '') === String(rule.value);
    case 'check': { const on = raw === true || raw === '是' || raw === 'true'; return rule.op === 'off' ? !on : on; }
    case 'file': return rule.op === 'empty' ? isEmpty(raw) : !isEmpty(raw);
    case 'date': {
      if (rule.op === 'filled') return !isEmpty(raw);
      if (rule.op === 'empty') return isEmpty(raw);
      if (!dayOk(raw)) return false;
      if (rule.op === 'weekday') return (Array.isArray(rule.value) ? rule.value.map(Number) : []).includes(new Date(`${raw}T00:00:00`).getDay());
      const base = rule.ref ? refVal('date') : rule.value;
      if (!dayOk(base)) return false;
      const t = addDays(base, rule.add);
      return { before: raw < t, after: raw > t, same: raw === t }[rule.op] ?? false;
    }
    case 'clock': {
      if (rule.op === 'filled') return !isEmpty(raw);
      if (rule.op === 'empty') return isEmpty(raw);
      const c = clockOf(raw);
      const t = clockOf(rule.ref ? refVal('clock') : rule.value);
      if (!c || !t) return false;
      return rule.op === 'before' ? c < t : rule.op === 'after' ? c > t : false;
    }
    case 'person':
      if (rule.op === 'self') return isApplicant(rec, rule.field, raw);
      if (rule.op === 'notself') return !isEmpty(raw) && !isApplicant(rec, rule.field, raw);
    // falls through（人的欄位存名字：其他比較跟文字一樣）
    case 'text': {
      const s = String(raw ?? '').trim();
      if (rule.op === 'filled') return !!s;
      if (rule.op === 'empty') return !s;
      if (rule.op === 'fmtbad') return !!s && !formatOk(rule.value, s);
      const target = String((rule.ref ? refVal('text') : rule.value) ?? '').trim();
      if (rule.op === 'eq') return s === target;
      if (rule.op === 'ne') return s !== target;
      if (rule.op === 'starts') return !!target && s.startsWith(target);
      return !!target && s.includes(target);
    }
    default: return false; // 欄位不見了：當作不符合（略過比卡住好；設定畫面會先擋）
  }
}

/* ======================================================================
 * 🚫 數字的駁回條件，用「限制」的說法給申請人看：「天數 > 14」→「最多 14 天」
 * ==================================================================== */
const NUM_UNIT = [[/天數|幾天/, ' 天'], [/時數|小時/, ' 小時'], [/金額|費用|價|預算/, ' 元'], [/人數|幾人/, ' 人'], [/次數/, ' 次']];
/** 數字欄位的單位（看名稱猜；猜不到就不寫） */
export const numUnit = (label) => NUM_UNIT.find(([re]) => re.test(String(label || '')))?.[1] || '';
const LIMIT_WORD = { gt: '最多', gte: '要少於', lt: '至少', lte: '要多於', eq: '不能是', ne: '只能是' };
/** 「最多 14 天」；不是數字欄位的條件 → '' */
export function limitOfRule(rule, fields = []) {
  const f = fields.find((x) => x.key === rule.field);
  if (!f || rule.ref || isAny(rule) || condKind(f, rule.field) !== 'num' || !LIMIT_WORD[rule.op]) return '';
  return `${LIMIT_WORD[rule.op]} ${rule.value}${isItemList(f) ? '' : numUnit(f.label)}`;
}
/** 駁回的原因：「天數」最多 14 天（這次 15 天）；不是數字欄位 → '' */
export function limitReason(rule, rec, fields = rec?.snapshot?.fields || []) {
  const limit = limitOfRule(rule, fields);
  if (!limit) return '';
  const f = fields.find((x) => x.key === rule.field);
  const raw = rec?.data?.[rule.field];
  const n = isItemList(f) || Array.isArray(raw) ? sumQty(raw) : Number(raw);
  return `「${f.label}${isItemList(f) ? '（總數量）' : ''}」${limit}${isEmpty(raw) || Number.isNaN(n) ? '' : `（這次 ${n}${isItemList(f) ? '' : numUnit(f.label)}）`}`;
}
/**
 * 送出時就會擋下來的數字限制（申請後面、還沒有人經手的 🚫 駁回）：填單畫面在欄位下面先講、填超過當場提醒
 *   有時間規則、單位上限、步驟結果的：送出時才算得出來，不列
 * @returns {{ key: string, text: string, when: object[], cond: string }[]} cond：其他條件（「假別 是「特休」時」）
 */
export function sendLimits(stages = [], fields = []) {
  const out = [];
  stages.forEach((st, si) => {
    if (!stagesBeforeHuman(stages, si)) return;
    const whens = onlyReject(st) && st.when?.length ? [st.when]
      : (st.tasks || []).filter((t) => t.type === 'REJECT' && t.when?.length).map((t) => [...(st.when || []), ...t.when]);
    whens.forEach((when) => {
      if (!when.every((r) => fields.some((f) => f.key === r.field))) return;
      when.forEach((r) => {
        const text = limitOfRule(r, fields);
        const others = when.filter((x) => x !== r);
        if (text) out.push({ key: r.field, text, when, cond: others.length ? `${describeWhen(others, fields)}時` : '' });
      });
    });
  });
  return out;
}

/** 整個條件：全部符合才算（沒有條件＝符合；「或」的那一組符合其中一個就算） */
export const whenMet = (when, rec, fields, opt) => !Array.isArray(when) || !when.length || when.every((r) => ruleMet(r, rec, fields, opt));

/**
 * 還沒走到、但照現在填的內容已經確定不符合的條件（單據詳情：這一步「不會走到」，不要列成待處理）
 *   看得出來的：申請內容（途中才填、還沒填的不算）、申請人、🚦 送出時檢查（送出時就算好了）
 *   看不出來的：前面步驟的結果（還沒發生）、跟「今天」比、送出的時間（到時候才知道）
 * @returns {object[]} 不符合的規則（空＝可能會走到）
 */
export function knownUnmet(when, rec, fields = rec?.snapshot?.fields || []) {
  if (!Array.isArray(when) || !when.length) return [];
  const known = (r) => {
    if (isAny(r)) return r.any.every(known);
    if (isTaskRule(r.field) || r.field === NOW_FIELD || r.ref === TODAY) return false;
    const f = fields.find((x) => x.key === r.field);
    if (f?.fill_at && isEmpty(rec?.data?.[r.field])) return false;
    const rf = r.ref && fields.find((x) => x.key === r.ref);
    if (rf?.fill_at && isEmpty(rec?.data?.[r.ref])) return false;
    return true;
  };
  return when.filter((r) => known(r) && !ruleMet(r, rec, fields));
}

/** 欄位的名字（「申請人的單位」、品項清單加「（總數量）」） */
const fieldName = (key, fields) => {
  if (key === APPLICANT_UNIT_FIELD) return '申請人的單位';
  if (key === NOW_FIELD) return '送出的時間';
  const f = fields.find((x) => x.key === key);
  return f ? `${f.label}${isItemList(f) ? '（總數量）' : ''}` : '（欄位已刪除）';
};
/** 比的對象：「今天 + 3 天」「開始日期」「申請人自己」 */
function refText(rule, fields, kind) {
  const add = Number(rule.add) || 0;
  const base = rule.ref === TODAY ? (kind === 'clock' ? '現在' : '今天') : rule.ref === SELF ? '申請人自己' : `「${fieldName(rule.ref, fields)}」`;
  if (!add) return base;
  const unit = kind === 'date' ? ' 天' : '';
  return `${base}${add > 0 ? ' ＋ ' : ' － '}${Math.abs(add)}${unit}`;
}
/** 申請人是誰：存下來的名字（names）或代碼 */
const whoText = (rule) => {
  const v = Array.isArray(rule.value) ? rule.value : [];
  const names = Array.isArray(rule.names) && rule.names.length === v.length ? rule.names : v;
  return names.map((x) => `「${x}」`).join('或') || '（還沒選）';
};
/** 🧾 重複、➕ 累計的說法 */
function checkText(rule, fields) {
  const name = (k) => `「${fieldName(k, fields)}」`;
  if (rule.field === DUP_FIELD) {
    const keys = (rule.keys || []).map(name).join('＋') || '（還沒選欄位）';
    return rule.source ? `🧾 ${keys}在「${sourceNamer(rule.source) || rule.name || '別的表'}」已經有了` : `🧾 ${keys}跟別張單重複`;
  }
  const same = SUM_SAME[rule.same ?? '@applicant'] ?? '同一個人';
  return `➕ ${same}${SUM_PER[rule.per] || '每月'}${name(rule.key)}加起來超過 ${rule.n ?? '？'}`;
}

/**
 * 給人看的條件：「金額 > 10000」「申請人的單位 是 保健組」「（假別 是「病假」，或 天數 > 3）」
 * @param {(id: string) => string} [unitName]
 */
export function describeRule(rule, fields = [], unitName = (id) => id, tasks = [], scope = '') {
  if (isAny(rule)) return rule.any.map((r) => describeRule(r, fields, unitName, tasks, scope)).join('，或 ');
  if (isTimeRule(rule.field)) return timeCondText(rule, scope);
  if (rule.field === DUP_FIELD || rule.field === SUM_FIELD) return checkText(rule, fields);
  if (rule.field === QUOTA_FIELD) return '📊 超過單位上限';
  if (rule.field === WHO_FIELD) return `申請人${rule.op === 'not' ? '不是' : '是'}${whoText(rule)}`;
  if (isTaskRule(rule.field)) {
    const t = tasks.find((x) => x.id === taskIdOf(rule.field));
    const opName = (COND_OPS[t?.type] || Object.values(COND_OPS).flat()).find(([k]) => k === rule.op)?.[1] || rule.op;
    return `「${t?.label || '（步驟已刪除）'}」${opName}`;
  }
  const f = fields.find((x) => x.key === rule.field);
  const label = fieldName(rule.field, fields);
  const kind = condKind(f, rule.field);
  if (rule.op === 'weekday') return `${label} 是 ${weekdaysText(rule.value) || '（還沒選星期幾）'}`;
  if (rule.op === 'fmtbad') return `${label} 不是${(TEXT_FORMATS[rule.value] || '正確').replace(/（.*）/, '')}的格式`;
  const opName = kindOps(kind).find(([k]) => k === rule.op)?.[1] || rule.op;
  if (NO_VALUE_OPS.includes(rule.op)) return `${label} ${opName}`;
  if (rule.ref) return `${label} ${kind === 'num' ? SYMBOL[rule.op] || opName : opName} ${refText(rule, fields, kind)}`;
  if (kind === 'num') return `${label} ${SYMBOL[rule.op] || opName} ${rule.value}`;
  if (kind === 'clock' || kind === 'now') return `${label} ${opName} ${rule.value}`;
  const value = rule.field === APPLICANT_UNIT_FIELD ? unitName(rule.value) : rule.value;
  return `${label} ${opName}「${value}」`;
}
export const describeWhen = (when, fields, unitName, tasks = [], scope = '') => {
  const list = Array.isArray(when) ? when : [];
  return list.map((r) => {
    const t = describeRule(r, fields, unitName, tasks, scope);
    return isAny(r) && list.length > 1 ? `（${t}）` : t;
  }).join('，而且 ');
};

/** 數字條件「沒發生」怎麼說：「天數」沒有超過 14 天 */
const NOT_NUM = { gt: '沒有超過', gte: '不到', lt: '沒有少於', lte: '超過', eq: '不是', ne: '是' };
const NOT_WORD = { before: '沒有早於', after: '沒有晚於', same: '不是同一天：', eq: '不是', ne: '是' };
/**
 * 條件「沒發生」的說法（說明為什麼沒被擋下來、為什麼跳過這一步）
 *   「「天數」沒有超過 14 天」「「假別」不是「病假」」「沒有 ⏱️ 同一個人時間重疊」「沒有超過單位上限」
 */
export function describeRuleNot(rule, fields = [], unitName = (id) => id, tasks = [], scope = '') {
  if (isAny(rule)) return rule.any.map((r) => describeRuleNot(r, fields, unitName, tasks, scope)).join('，也');
  if (isTimeRule(rule.field)) return `沒有 ${timeCondText(rule, scope)}`;
  if (rule.field === DUP_FIELD) return checkText(rule, fields).replace(/^🧾 /, '').replace(/跟別張單重複$/, '沒有跟別張單重複').replace(/已經有了$/, '還沒有');
  if (rule.field === SUM_FIELD) return `沒有 ${checkText(rule, fields)}`;
  if (rule.field === QUOTA_FIELD) return '沒有超過單位上限';
  if (rule.field === WHO_FIELD) return `申請人${rule.op === 'not' ? '是' : '不是'}${whoText(rule)}`;
  if (isTaskRule(rule.field)) return `不是${describeRule(rule, fields, unitName, tasks, scope)}`;
  const f = fields.find((x) => x.key === rule.field);
  const L = `「${fieldName(rule.field, fields)}」`;
  const kind = condKind(f, rule.field);
  const v = rule.field === APPLICANT_UNIT_FIELD ? unitName(rule.value) : rule.value;
  if (rule.ref) {
    const target = refText(rule, fields, kind);
    if (kind === 'num' && NOT_NUM[rule.op]) return `${L}${NOT_NUM[rule.op]} ${target}`;
    if (rule.op === 'same') return `${L}跟${target}不是同一天`;
    return `${L}${NOT_WORD[rule.op] || '不是'}${target}`;
  }
  if (kind === 'num' && NOT_NUM[rule.op]) return `${L}${NOT_NUM[rule.op]} ${v}${f && !isItemList(f) ? numUnit(f.label) : ''}`;
  if (rule.op === 'weekday') return `${L}不是 ${weekdaysText(rule.value)}`;
  if (rule.op === 'fmtbad') return `${L}格式正確`;
  if (rule.op === 'before') return `${L}沒有早於 ${v}`;
  if (rule.op === 'after') return `${L}沒有晚於 ${v}`;
  if (rule.op === 'self') return `${L}不是申請人自己`;
  if (rule.op === 'notself') return `${L}是申請人自己`;
  if (rule.op === 'starts') return `${L}開頭不是「${v}」`;
  if (rule.op === 'eq') return `${L}不是「${v}」`;
  if (rule.op === 'ne') return `${L}是「${v}」`;
  if (rule.op === 'on') return `${L}沒打勾`;
  if (rule.op === 'off') return `${L}有打勾`;
  if (rule.op === 'has') return `${L}沒有包含「${v}」`;
  if (rule.op === 'filled') return kind === 'file' ? `沒有附${L}` : `${L}沒填`;
  if (rule.op === 'empty') return kind === 'file' ? `有附${L}` : `${L}有填`;
  return `不是「${describeRule(rule, fields, unitName, tasks, scope)}」`;
}
/** 整個條件「沒發生」：一條就照那一條說；好幾條（全部符合才算）＝「不是「A，而且 B」」 */
export const describeWhenNot = (when, fields, unitName, tasks = [], scope = '') => ((when || []).length === 1
  ? describeRuleNot(when[0], fields, unitName, tasks, scope)
  : `不是「${describeWhen(when, fields, unitName, tasks, scope)}」`);

/** 流程裡所有步驟（給條件說明、檢查用） */
export const allStageTasks = (stages = []) => stages.flatMap((st) => st?.tasks || []);

/** 這個條件有沒有寫「某一步駁回時」 */
export const routesReject = (when, taskId, op = 'rejected') => leafRules(when).some((r) => r.field === TASK_PREFIX + taskId && r.op === op);

/* ======================================================================
 * 🔀「否則」：條件不符合時怎麼走（排外：符合走上面，不符合走這裡）
 *   階段（箭頭上的條件）：stage.otherwise＝接在有條件的階段後面，「上面的條件都不符合」才走（也可以再寫自己的條件＝否則如果…）
 *                         stage.else = 'skip'＝設計的人決定「不符合就直接往下走」
 *   同一階段的分岔：task.otherwise＝同一階段有條件的步驟都不符合才做；stage.branch_else = 'skip'＝都不符合就不做
 *   有條件、又還沒決定不符合時怎麼走 → 畫面上留一條空的箭頭等設定，存檔（上線）時擋下
 *   條件寫「某一步核准了／確認沒問題／完成了」→ 那一步駁回時不直接結束，改走「否則」
 * ====================================================================== */
const PASS_OPS = ['approved', 'ok', 'done'];
/** 「否則」這一組從哪一個階段開始（往前找到第一個不是 otherwise 的） */
export function branchStart(stages = [], si) {
  let k = si;
  while (k > 0 && stages[k]?.otherwise) k--;
  return k;
}
/** 階段分組：有條件的階段＋後面接著的「否則」階段算一組 → [[0], [1, 2], [3]] */
export function stageGroups(stages = []) {
  const out = [];
  stages.forEach((st, si) => { if (st?.otherwise && out.length) out[out.length - 1].push(si); else out.push([si]); });
  return out;
}
/** 第 si 個階段那一組到 si 為止的條件（「不符合…」的說明用） */
export const groupConds = (stages = [], si) => stages.slice(branchStart(stages, si), si + 1).map((s) => s.when || []).filter((w) => w.length);
/** 編輯中的草稿整理：「否則」前面沒有條件了 → 拿掉「否則」（變成一定會走）；回傳這樣改了幾個 */
export function fixElses(stages = []) {
  let n = 0;
  stages.forEach((st, si) => {
    if (st.otherwise && !(si > 0 && (stages[si - 1].when?.length || stages[si - 1].otherwise))) { delete st.otherwise; n++; }
    if (st.else && !st.when?.length) delete st.else;
    (st.tasks || []).forEach((t) => { if (t.otherwise && t.when?.length) delete t.otherwise; }); // 「否則」的步驟加了條件＝變成一般的分岔
    const cond = (st.tasks || []).some((t) => !t.otherwise && t.when?.length);
    (st.tasks || []).forEach((t) => { if (t.otherwise && !cond) { delete t.otherwise; n++; } });
    if (st.branch_else && !cond) delete st.branch_else;
  });
  return n;
}
/** 第 si 個階段（有條件的）不符合時：'branch'＝有「否則」的階段、'skip'＝直接往下走、'open'＝還沒設定、''＝沒有條件 */
export function stageElse(stages = [], si) {
  const st = stages[si];
  if (!st?.when?.length) return '';
  if (stages[si + 1]?.otherwise) return 'branch';
  if (onlyReject(st)) return 'skip'; // 🚫 駁回：不符合就繼續往下走
  return st.else === 'skip' ? 'skip' : 'open';
}
/** 同一階段的分岔：'' 沒有分岔、'branch' 有「否則」的步驟、'skip'、'open' */
export function taskElse(stage) {
  const tasks = stage?.tasks || [];
  const cond = tasks.filter((t) => !t.otherwise && t.when?.length);
  if (!cond.length) return '';
  if (tasks.some((t) => t.otherwise)) return 'branch';
  if (cond.every((t) => t.type === 'REJECT')) return 'skip'; // 🚫 駁回的分岔：不符合就不駁回
  return stage.branch_else === 'skip' ? 'skip' : 'open';
}
/** 「否則」的階段：前面同一組的條件（給說明、駁回改道用） */
export const otherwiseOf = (stages = [], si) => stages.slice(branchStart(stages, si), si).map((s) => s.when || []);
/** 「否則」這條路是不是駁回時要走的：同一組前面的條件寫了「某一步核准了／完成了」 */
export function elseRoutesReject(stages = [], si, taskId, task = null) {
  const hit = (when) => leafRules(when).some((r) => r.field === TASK_PREFIX + taskId && PASS_OPS.includes(r.op));
  if (task?.otherwise) return (stages[si]?.tasks || []).some((t) => !t.otherwise && hit(t.when));
  return !!stages[si]?.otherwise && otherwiseOf(stages, si).some(hit);
}
/**
 * 這一步（審核）被駁回時往哪裡走：後面有「駁回時」的路 → { si, task? }（往第 si 階段；task＝那個階段裡的分岔步驟）；沒有 → null＝⛔ 流程結束
 *   （跟 core/engine.js 駁回時的判斷同一套：流程圖上畫的就是實際會走的）
 */
export function rejectExit(stages = [], si, taskId, op = 'rejected') {
  for (let k = si + 1; k < stages.length; k++) {
    const stg = stages[k];
    if (routesReject(stg.when, taskId, op) || elseRoutesReject(stages, k, taskId)) return { si: k };
    const task = (stg.tasks || []).find((t) => routesReject(t.when, taskId, op) || (t.otherwise && elseRoutesReject(stages, k, taskId, t)));
    if (task) return { si: k, task };
  }
  return null;
}
/** 會讓流程停下來的步驟：🚫 駁回一定是；✅ 審核被駁回（沒有「駁回時」的路）也是 */
export const endsOnReject = (stages = [], si, t) => t?.type === 'REJECT' || (t?.type === 'APPROVE' && !rejectExit(stages, si, t.id));
/** 這一組（有條件的階段＋否則）全部是 🚫 駁回：走過去的只有「沒被駁回」的那條路 */
export const groupOnlyReject = (stages = [], g = []) => g.length > 0 && g.every((si) => onlyReject(stages[si]));
/** 還沒決定「不符合時怎麼走」的地方：[{ si, kind: 'stage'|'task' }] */
export function openElses(stages = []) {
  const out = [];
  stages.forEach((st, si) => {
    if (stageElse(stages, si) === 'open') out.push({ si, kind: 'stage' });
    if (taskElse(st) === 'open') out.push({ si, kind: 'task' });
  });
  return out;
}
/** 「否則」的說明：「不符合『總額 > 10000』」 */
export function describeOtherwise(stages = [], si, fields = [], unitName, task = null) {
  const tasks = allStageTasks(stages);
  const list = task?.otherwise ? (stages[si]?.tasks || []).filter((t) => !t.otherwise && t.when?.length).map((t) => t.when) : otherwiseOf(stages, si);
  const txt = list.map((w) => describeWhen(w, fields, unitName, tasks)).filter(Boolean);
  return txt.length ? `不符合「${txt.join('」也不符合「')}」` : '上面的條件都不符合';
}

/**
 * 檢查並整理條件（流程設定存檔時）
 * @param {object[]} fields 這個流程的欄位（已整理過）
 * @param {{ unitIds?: string[]|null }} opt
 * @returns {{ when: object[], errors: string[] }}
 */
export function cleanWhen(raw, fields = [], opts = {}) {
  const errors = [];
  const list = (Array.isArray(raw) ? raw : []).slice(0, MAX_RULES);
  const when = [];
  list.forEach((r, i) => {
    if (isAny(r)) {
      // 「或」的一組：符合其中一個就算；裡面不能再分組
      const n = `條件 ${i + 1}（或）`;
      const any = [];
      r.any.slice(0, MAX_RULES).forEach((x, k) => {
        if (isAny(x)) { errors.push(`${n}：「或」裡面不能再分一組`); return; }
        const out = cleanRule(x, `${n}的第 ${k + 1} 個`, fields, opts, errors);
        if (out) any.push(out);
      });
      if (r.any.length > MAX_RULES) errors.push(`${n}：最多 ${MAX_RULES} 個`);
      if (any.length > 1) when.push({ any });
      else if (any.length === 1) when.push(any[0]);
      return;
    }
    const out = cleanRule(r, `條件 ${i + 1}`, fields, opts, errors);
    if (out) when.push(out);
  });
  if (Array.isArray(raw) && raw.length > MAX_RULES) errors.push(`條件最多 ${MAX_RULES} 個`);
  return { when, errors };
}
const SLOT_RE = /^[\w:@.㐀-鿿\-（）()]{1,80}$/;
const CLOCK_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** 一條規則（不是「或」的一組）；不行就記錯誤回 null */
function cleanRule(r, n, fields, { unitIds = null, tasks = [], allTasks = null, time = null, quota = true, self = '' } = {}, errors) {
  const field = String(r?.field ?? '').trim();
  if (isTimeRule(field)) {
    // ⏱️ 時間規則：參數寫在條件上；time＝流程的時間設定（null＝不檢查，例如還沒整理好）
    const type = timeTypeOf(field);
    if (!TIME_COND_TYPES.includes(type)) { errors.push(`${n}：請重新選要看什麼`); return null; }
    const name = `${n}（${TIME_COND_LABEL[type]}）`;
    if (time && !time.on) { errors.push(`${name}：要先在「🗓️ 時間・排班表」選哪一天（日期欄位）`); return null; }
    const out = { field, op: 'hit' };
    if (RULE_N[type]) {
      const [lo, hi, def] = RULE_N[type];
      const v = r.n === undefined || r.n === null || r.n === '' ? def : Number(r.n);
      if (!Number.isInteger(v) || v < lo || v > hi) { errors.push(`${name}：要填 ${lo}～${hi} 的整數`); return null; }
      out.n = v;
    }
    if (type === 'count' || type === 'hours') out.per = RULE_PERIODS[r.per] ? r.per : type === 'count' ? 'month' : 'week';
    if (type === 'cross') {
      const src = String(r.source ?? '').trim();
      if (!/^(reg|wf):[\w-]{1,60}$/.test(src)) { errors.push(`${name}：請選要跟哪一個表比`); return null; }
      if (self && src === self) { errors.push(`${name}：不能選自己（同一個業務用「時間重疊」）`); return null; }
      out.source = src;
      const srcLabel = (sourceNamer(src) || String(r.name ?? '')).trim().slice(0, 60);
      if (srcLabel) out.name = srcLabel; // 存一份名字：看不到那個表的人（例如申請人看單）也知道撞到哪個
    }
    const needs = RULE_TYPES[type].needs;
    if (time && needs === 'end' && !(time.start && time.end)) { errors.push(`${name}：要先在「🗓️ 時間・排班表」選幾點開始、幾點結束`); return null; }
    if (time && needs === 'start' && !time.start) { errors.push(`${name}：要先在「🗓️ 時間・排班表」選幾點開始`); return null; }
    return out;
  }
  if (field === QUOTA_FIELD) {
    if (!quota) { errors.push(`${n}（超過單位上限）：要先開「📊 數量管控」`); return null; }
    return { field, op: 'over' };
  }
  if (field === DUP_FIELD) {
    // 🧾 跟別張單重複：哪幾個欄位一起比（例：車牌＋日期）、跟誰比（這個業務自己、登記表、別的流程）
    const name = `${n}（跟別張單重複）`;
    const keys = [...new Set((Array.isArray(r.keys) ? r.keys : []).map(String))].slice(0, 4);
    if (!keys.length) { errors.push(`${name}：請選要比哪個欄位`); return null; }
    const bad = keys.find((k) => !fields.some((f) => f.key === k && DUP_TYPES.includes(f.type) && !f.fill_at));
    if (bad) { errors.push(`${name}：要比的欄位不在了（或是途中才填的），請重新選`); return null; }
    const out = { field, op: 'hit', keys };
    const src = String(r.source ?? '').trim();
    if (src && src !== self) {
      if (!/^(reg|wf):[\w-]{1,60}$/.test(src)) { errors.push(`${name}：請重新選要跟哪一個表比`); return null; }
      out.source = src;
      const srcLabel = (sourceNamer(src) || String(r.name ?? '')).trim().slice(0, 60);
      if (srcLabel) out.name = srcLabel;
    }
    return out;
  }
  if (field === SUM_FIELD) {
    const name = `${n}（累計超過）`;
    const key = String(r.key ?? '');
    const f = fields.find((x) => x.key === key);
    if (!f || condKind(f) !== 'num' || isItemList(f) || f.fill_at) { errors.push(`${name}：請選要加起來的數字欄位（申請時填的）`); return null; }
    const v = Number(r.n);
    if (r.n === '' || r.n === undefined || !Number.isFinite(v) || v < 0) { errors.push(`${name}：請填上限（數字）`); return null; }
    return { field, op: 'hit', key, n: v, per: SUM_PER[r.per] ? r.per : 'month', same: Object.prototype.hasOwnProperty.call(SUM_SAME, r.same ?? '@applicant') ? r.same ?? '@applicant' : '@applicant' };
  }
  if (field === WHO_FIELD) {
    const op = r.op === 'not' ? 'not' : r.op === 'is' ? 'is' : '';
    if (!op) { errors.push(`${n}：請選「是」或「不是」`); return null; }
    const value = [...new Set((Array.isArray(r.value) ? r.value : []).map(String).filter((x) => SLOT_RE.test(x)))].slice(0, 20);
    if (!value.length) { errors.push(`${n}（申請人是誰）：請選人、職稱或單位`); return null; }
    const out = { field, op, value };
    const names = Array.isArray(r.names) ? r.names.map((x) => String(x ?? '').slice(0, 40)) : [];
    if (names.length === value.length && names.every(Boolean)) out.names = names;
    return out;
  }
  if (field === NOW_FIELD) {
    const op = String(r?.op ?? '');
    if (op === 'weekday') {
      const days = [...new Set((Array.isArray(r.value) ? r.value : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
      if (!days.length) { errors.push(`${n}（送出的時間）：請選星期幾`); return null; }
      return { field, op, value: days };
    }
    if (op === 'before' || op === 'after') {
      if (!CLOCK_RE.test(String(r.value ?? ''))) { errors.push(`${n}（送出的時間）：請填幾點（例：17:30）`); return null; }
      return { field, op, value: String(r.value) };
    }
    errors.push(`${n}（送出的時間）：請選比較方式`);
    return null;
  }
  if (isTaskRule(field)) {
    const t = tasks.find((x) => x.id === taskIdOf(field));
    if (!t) { errors.push(`${n}：${(allTasks || []).some((x) => x.id === taskIdOf(field)) ? '只能用前面階段的步驟結果（同一階段、後面的還沒有結果）' : '用到的步驟不在了，請重新選'}`); return null; }
    const op = String(r?.op ?? '');
    if (!(COND_OPS[t.type] || []).some(([k]) => k === op)) { errors.push(`${n}：請選「${t.label}」的哪個結果`); return null; }
    if (op === 'failed' && !t.can_fail) { errors.push(`${n}：「${t.label}」沒有開「無法處理」的按鈕（在那一步的 ⚙️ 進階打開）`); return null; }
    return { field, op };
  }
  const f = fields.find((x) => x.key === field);
  const kind = condKind(f, field);
  if (!kind) { errors.push(`${n}：請選一個欄位`); return null; }
  const op = String(r?.op ?? '');
  if (!kindOps(kind).some(([k]) => k === op)) { errors.push(`${n}：請選比較方式`); return null; }
  const out = { field, op };
  if (NO_VALUE_OPS.includes(op)) return out;
  // 跟別的東西比：別的欄位、今天、申請人自己
  if (r.ref !== undefined && r.ref !== null && r.ref !== '') {
    const ref = String(r.ref);
    const rk = ref === TODAY ? (['date', 'clock'].includes(kind) ? kind : null) : ref === SELF ? (['text', 'person'].includes(kind) ? kind : null) : condKind(fields.find((x) => x.key === ref), ref);
    const same = (a, b) => a === b || (['text', 'person'].includes(a) && ['text', 'person'].includes(b));
    if (!(REF_OPS[kind] || []).includes(op) || ref === field || !rk || !same(kind, rk)) { errors.push(`${n}（${fieldName(field, fields)}）：要比的對象不對，請重新選`); return null; }
    out.ref = ref;
    if (r.add !== undefined && r.add !== null && r.add !== '' && Number(r.add)) {
      const add = Number(r.add);
      if (kind === 'date' && (!Number.isInteger(add) || Math.abs(add) > 3650)) { errors.push(`${n}：加幾天要是整數（-3650～3650）`); return null; }
      if (kind === 'num' && !Number.isFinite(add)) { errors.push(`${n}：加多少要是數字`); return null; }
      if (['date', 'num'].includes(kind)) out.add = add;
    }
    return out;
  }
  if (op === 'weekday') {
    const days = [...new Set((Array.isArray(r.value) ? r.value : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
    if (!days.length) { errors.push(`${n}（${fieldName(field, fields)}）：請選星期幾`); return null; }
    out.value = days;
    return out;
  }
  if (op === 'fmtbad') {
    if (!TEXT_FORMATS[r.value]) { errors.push(`${n}（${fieldName(field, fields)}）：請選哪一種格式`); return null; }
    out.value = r.value;
    return out;
  }
  const value = String(r?.value ?? '').trim();
  if (!value) { errors.push(`${n}（${describeRule(out, fields)}）：請填要比較的值`); return null; }
  if (kind === 'num' && Number.isNaN(Number(value))) { errors.push(`${n}：要比較的值要是數字`); return null; }
  if (kind === 'date' && !dayOk(value)) { errors.push(`${n}：要比較的日期格式不對（或改成跟「今天」比）`); return null; }
  if (kind === 'clock' && !CLOCK_RE.test(value)) { errors.push(`${n}：要比較的時間格式不對（例：08:30）`); return null; }
  if (field === APPLICANT_UNIT_FIELD && unitIds && !unitIds.includes(value)) { errors.push(`${n}：選的單位不在了，請重新選`); return null; }
  if (kind === 'choice' && field !== APPLICANT_UNIT_FIELD && f.options?.length && !f.options.includes(value)) { errors.push(`${n}：「${value}」不在「${f.label}」的選項裡`); return null; }
  out.value = kind === 'num' ? Number(value) : value.slice(0, 50);
  return out;
}

/* ======================================================================
 * ⏰ 逾時：某一步放太久沒人處理（從輪到這一步開始算）
 *   task.timeout = { after: 數字, unit: 'hour'|'day', action, targets?, set_by? }
 *   set_by：期限由誰定（流程設計的人決定）：空的＝流程固定（after／unit）；某一步的代碼＝那一步（前面階段的審核、處理、確認）
 *     的人按核准／完成／確認時定這一步的期限（after／unit 是預設值；也可以選「不設期限」）→ 記在 record.deadlines[這一步]
 *   action：remind＝再提醒一次負責的人；notify＝通知某些人（targets）；
 *           pass＝自動通過（審核＝核准、處理＝完成、確認＝確認沒問題）；reject＝自動駁回（只有審核）
 *   每一段只觸發一次；之後的箭頭可以用「某一步 逾時了」當條件（第一段到了就算）
 *
 * 好幾段（一段一段升級）：task.timeout 是第一段；task.timeout.then = [{ after, unit, action, targets?, deputy? }, …] 是後面幾段
 *   例：3 天再提醒 → 7 天轉給職務代理人 → 14 天通知負責的人的主管
 *   每一段都從「輪到這一步」開始算，要一段比一段晚；自動通過、自動駁回會結束這一步，只能放在最後一段
 *   期限由前面的人定（set_by）：他定的是第一段，後面幾段跟著挪一樣多（3/7/14 天，他定 5 天 → 5/9/16 天）
 *   單據上：st.timedOut＝第一段到了；st.timeoutLevel＝已經處理到第幾段（舊單據沒有：timedOut 就當 1）
 * ====================================================================== */
export const TIMEOUT_TYPES = ['APPROVE', 'EXECUTE', 'CONFIRM'];
export const TIMEOUT_UNITS = { hour: '小時', day: '天' };
export const TIMEOUT_ACTIONS = {
  remind: { label: '再提醒一次負責的人', types: TIMEOUT_TYPES },
  notify: { label: '通知某些人（例如主管）', types: TIMEOUT_TYPES },
  reassign: { label: '轉給別人處理（代理人、主管）', types: TIMEOUT_TYPES },
  pass: { label: '自動通過', types: TIMEOUT_TYPES },
  reject: { label: '自動駁回', types: ['APPROVE'] },
};
/** 一步最多幾段 */
export const TIMEOUT_MAX_LEVELS = 5;
/** 會結束這一步的處理方式（只能放最後一段） */
export const TIMEOUT_ENDS = ['pass', 'reject'];
/** 自動通過時，各種步驟叫什麼 */
export const PASS_TEXT = { APPROVE: '自動核准', EXECUTE: '自動算完成', CONFIRM: '自動算確認沒問題' };
const NOT_DONE = { APPROVE: '沒審核', EXECUTE: '沒處理', CONFIRM: '沒確認' };
const STILL = { APPROVE: '還沒審核', EXECUTE: '還沒處理', CONFIRM: '還沒確認' };

export const timeoutMs = (to) => (Number(to?.after) || 0) * (to?.unit === 'hour' ? 3600e3 : 86400e3);

/** 期限上限（流程設定、經手的人定的都一樣；後面幾段也是） */
export const TIMEOUT_MAX = { hour: 720, day: 90 };

/** 第一段＋後面幾段 */
export const timeoutLevels = (to) => (to ? [to, ...(Array.isArray(to.then) ? to.then : [])] : []);
/** 毫秒 → 整天就寫天，不然寫小時 */
const fromMs = (ms) => (ms % 86400e3 === 0 ? { after: ms / 86400e3, unit: 'day' } : { after: Math.max(1, Math.round(ms / 3600e3)), unit: 'hour' });
/** 下一段建議幾天／幾小時（大約前一段的兩倍：3 → 7 → 14） */
const NEXT_STEPS = { day: [1, 2, 3, 5, 7, 10, 14, 21, 30, 45, 60, 90], hour: [1, 2, 4, 8, 12, 24, 48, 72, 120, 168, 336, 720] };
export function nextLevelAfter(after, unit = 'day') {
  const list = NEXT_STEPS[unit] || NEXT_STEPS.day;
  return list.find((n) => n >= Number(after) * 1.8) || Math.min(Number(after) + 1, TIMEOUT_MAX[unit] || 90);
}

/**
 * 經手的人定的期限
 * @param {{ after?, unit?, off? }} raw off：不設期限
 * @returns {{ value: { after, unit } | { off: true } | null, error: string }}
 */
export function cleanDeadline(raw) {
  if (!raw || typeof raw !== 'object') return { value: null, error: '' };
  if (raw.off === true) return { value: { off: true }, error: '' };
  const unit = TIMEOUT_UNITS[raw.unit] ? raw.unit : 'day';
  const after = Number(raw.after);
  if (!Number.isInteger(after) || after < 1 || after > TIMEOUT_MAX[unit]) return { value: null, error: `期限請填 1–${TIMEOUT_MAX[unit]} ${TIMEOUT_UNITS[unit]}` };
  return { value: { after, unit }, error: '' };
}

/** 哪些步驟的期限由這一步的人定 */
export const deadlineTargets = (snapshot, taskId) => (snapshot?.stages || []).flatMap((st) => st.tasks).filter((t) => t.timeout?.set_by && t.timeout.set_by === taskId);

/**
 * 這張單上這一步實際用的逾時：期限由前面的人定的，用他定的（他選「不設期限」＝沒有逾時）；還沒定（例如那一步被略過）就用流程的預設值
 * @returns {object|null}
 */
export function effectiveTimeout(rec, def) {
  const to = def?.timeout;
  if (!to) return null;
  const d = to.set_by ? rec?.deadlines?.[def.id] : null;
  if (!d) return to;
  if (d.off) return null;
  return { ...to, after: d.after, unit: d.unit };
}

/**
 * 這張單上這一步的每一段：[{ ...那一段, after, unit, ms, level }]（ms＝從輪到這一步開始，多久之後；level 從 0 開始）
 *   期限由前面的人定的：第一段用他定的，後面幾段挪一樣多；他選「不設期限」＝一段都沒有
 */
export function timeoutPlan(rec, def) {
  const first = effectiveTimeout(rec, def);
  if (!first) return [];
  const shift = timeoutMs(first) - timeoutMs(def.timeout);
  return timeoutLevels(def.timeout).map((lv, i) => {
    const ms = i === 0 ? timeoutMs(first) : timeoutMs(lv) + shift;
    return { ...lv, ...fromMs(ms), ms, level: i };
  }).filter((x) => x.ms > 0);
}

/** 已經處理到第幾段（舊單據只有 timedOut） */
export const timeoutDone = (st) => (Number.isInteger(st?.timeoutLevel) ? st.timeoutLevel : st?.timedOut ? 1 : 0);

/**
 * 一段要做什麼：「再提醒一次負責的人」「通知申請人的單位主管」「轉給職務代理人，沒有就給…」
 * @param {string} [targetsText] 實際的人（逾時發生時）
 * @param {(slot: string) => string} [labelOf] 對象的名稱（還沒發生時，例如流程設定、單據詳情）
 */
function timeoutAct(to, type, targetsText = '', labelOf = null) {
  const named = labelOf && to.targets?.length ? to.targets.map(labelOf).join('、') : '';
  const boss = (to.targets || []).includes('assignee_supervisor') ? `負責這一步的人的主管${to.targets.length > 1 ? '等' : ''}` : '';
  const chosen = named || boss || (to.targets?.length ? '指定的人' : '');
  if (to.action === 'pass') return PASS_TEXT[type] || '自動通過';
  if (to.action === 'notify') return `通知${targetsText || chosen || '（還沒選人）'}`;
  if (to.action === 'reassign') return `轉給${targetsText || [to.deputy !== false ? '職務代理人' : '', chosen].filter(Boolean).join('，沒有就給') || '（還沒選人）'}`;
  return TIMEOUT_ACTIONS[to.action]?.label || '';
}

/** 「3 天沒確認 → 自動算確認沒問題」（later：後面的段，寫「7 天還沒確認 → …」） */
export function describeTimeout(to, type, targetsText = '', { labelOf = null, later = false } = {}) {
  if (!to) return '';
  return `${to.after} ${TIMEOUT_UNITS[to.unit] || '天'}${(later ? STILL : NOT_DONE)[type] || (later ? '還沒處理' : '沒處理')} → ${timeoutAct(to, type, targetsText, labelOf)}`;
}

/** 每一段都寫出來：「3 天沒審核 → 再提醒一次負責的人；7 天還沒審核 → 轉給職務代理人；14 天還沒審核 → 通知負責這一步的人的主管」 */
export function describeTimeouts(to, type, { labelOf = null, sep = '；' } = {}) {
  return timeoutLevels(to).map((lv, i) => describeTimeout(lv, type, '', { labelOf, later: i > 0 })).join(sep);
}

/** 很短的版本（流程圖上的標籤）：「3天提醒 → 7天轉人 → 14天通知」 */
const SHORT_ACT = { remind: '提醒', notify: '通知', reassign: '轉人', reject: '自動駁回' };
export const timeoutShort = (to, type) => timeoutLevels(to)
  .map((lv) => `${lv.after}${lv.unit === 'hour' ? '小時' : '天'}${lv.action === 'pass' ? (PASS_TEXT[type] || '自動通過') : SHORT_ACT[lv.action] || ''}`).join(' → ');

/**
 * 檢查並整理逾時設定
 * @param {(slots: any[]) => string[]} cleanTargets 整理通知對象（流程設定那邊給）
 * @returns {{ timeout: object|null, errors: string[] }}
 */
export function cleanTimeout(raw, type, cleanTargets = (x) => x || []) {
  if (!raw || typeof raw !== 'object') return { timeout: null, errors: [] };
  if (!TIMEOUT_TYPES.includes(type)) return { timeout: null, errors: ['只有審核、處理、確認可以設定逾時'] };
  const more = Array.isArray(raw.then) ? raw.then : [];
  const many = more.length > 0;
  const { level: out, errors } = cleanLevel(raw, type, cleanTargets, many ? '逾時第 1 段' : '逾時', raw.set_by ? '預設' : '');
  // 期限由前面某一步的人定（是不是前面階段的步驟，由流程設定那邊檢查）
  const setBy = String(raw.set_by ?? '').trim();
  if (setBy) out.set_by = setBy;
  if (more.length > TIMEOUT_MAX_LEVELS - 1) errors.push(`逾時最多 ${TIMEOUT_MAX_LEVELS} 段`);
  const then = [];
  let prev = timeoutMs(out);
  more.slice(0, TIMEOUT_MAX_LEVELS - 1).forEach((x, i) => {
    const { level, errors: e } = cleanLevel(x || {}, type, cleanTargets, `逾時第 ${i + 2} 段`);
    errors.push(...e);
    if (!e.length && prev && timeoutMs(level) <= prev) errors.push(`逾時第 ${i + 2} 段：要比前一段晚（每一段都從輪到這一步開始算）`);
    prev = timeoutMs(level) || prev;
    then.push(level);
  });
  if (then.length) out.then = then;
  // 自動通過、自動駁回會結束這一步：後面的段就不會發生了
  if ([out, ...then].slice(0, -1).some((x) => TIMEOUT_ENDS.includes(x.action))) errors.push('逾時：「自動通過」「自動駁回」會結束這一步，要放在最後一段');
  return { timeout: out, errors };
}

/** 一段：多久、怎麼處理、通知／轉給誰 */
/** ⏰ 逾時自己寫的通知最多幾個字 */
export const TIMEOUT_TEXT_MAX = 100;
function cleanLevel(raw, type, cleanTargets, prefix, pre = '') {
  const errors = [];
  const after = Number(raw.after);
  const unit = TIMEOUT_UNITS[raw.unit] ? raw.unit : 'day';
  if (!Number.isInteger(after) || after < 1 || after > TIMEOUT_MAX[unit]) errors.push(`${prefix}：${pre}請填 1–${TIMEOUT_MAX[unit]} ${TIMEOUT_UNITS[unit]}`);
  const action = TIMEOUT_ACTIONS[raw.action]?.types.includes(type) ? raw.action : '';
  if (!action) errors.push(`${prefix}：請選要怎麼處理`);
  const level = { after, unit, action };
  if (action === 'notify') {
    level.targets = cleanTargets(raw.targets);
    if (!level.targets.length) errors.push(`${prefix}：請選要通知誰`);
  }
  if (action === 'reassign') {
    // 先給負責人的職務代理人（deputy，預設要）；沒有代理人就給 targets（例如單位主管）
    level.deputy = raw.deputy !== false;
    level.targets = cleanTargets(raw.targets);
    if (!level.deputy && !level.targets.length) errors.push(`${prefix}：請選要轉給誰`);
  }
  // 💬 自己寫通知的話（再提醒、通知、轉給別人）：可以放 {申請人}、{欄位名稱}、{下週三}…；沒寫＝系統預設的說法
  const text = String(raw.text ?? '').trim();
  if (text && ['remind', 'notify', 'reassign'].includes(action)) {
    if ([...text].length > TIMEOUT_TEXT_MAX) errors.push(`${prefix}：通知的話最多 ${TIMEOUT_TEXT_MAX} 字`);
    level.text = [...text].slice(0, TIMEOUT_TEXT_MAX).join('');
  }
  return { level, errors };
}
