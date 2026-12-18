/**
 * ⏱️ 時間不能重疊（值班表、會議室、公務車、請假…）：新的一筆跟已經有的時間重疊 → 擋下來，說跟哪一筆衝突
 *   跟 📦 庫存（沒有了不能領）、📊 數量管控（超過上限）一樣是送出時檢查，只是比較簡單：只看時間有沒有重疊
 *
 * 設定 conflict：{ enabled, date, end_date?, start?, end?, same: [] }
 *   date      哪一天（日期欄位，必選）
 *   end_date  到哪一天（選填：跨好幾天，例如請假、借用 12/23～12/25）
 *   start/end 幾點到幾點（時間欄位，選填；結束比開始早＝跨夜，例如夜班 16:00～08:00）
 *             沒有時間＝整天算（同一天就重疊）
 *   same      同一個什麼才算衝突（例如「值班人員」「會議室」；流程可以選 @applicant 申請人、登記表 @by 登記的人）
 *             沒選＝任何兩筆時間重疊都算（只有一個東西可以排）
 *
 * 前後端共用：登記表（新增、修改、直接改一格、匯入）、流程（送出、補正重送）在後端檢查；畫面用來設定、在表格標 ⚠
 *
 * 📏 規則（拘束）rules：[{ id, type, n, per?, days?, source?, mode }]，預設只有「⏱️ 時間不能重疊」（舊的設定沒有 rules＝這一條）
 *   overlap 時間不能重疊（n＝同時最多幾筆，預設 1）   count 次數上限（per 每天／每週／每月最多 n 筆）
 *   hours   時數上限（per 最多 n 小時；要有開始、結束）  rest  中間要休息（兩筆之間至少隔 n 小時；要有開始）
 *   streak  最多連續 n 天                             cover 每天至少 n 筆（days：all／weekday；排班表標缺人，不擋）
 *   cross   不能跟別的表撞（source：reg:登記表id／wf:流程id；比「同一個」的第一個：人名、會議室名稱）
 *   mode：block 擋下來／warn 只提醒（登記還是會成功，跳提醒）
 *   檢查、找出不符合的見 time-rules.js
 *
 * 流程：規則不放在這裡，寫在流程圖的 🔀 條件上（'@time:…'，見 conditions.js），接 🚫 駁回＝擋下來、接別的步驟＝走那條路
 *   這裡只留「時間怎麼算」（哪一天、幾點、同一個什麼）和 👥 每天至少幾筆（排班表標缺人）；檢查、排班表用 flowConflict(流程)
 */
import { fmtNotifyDate } from './notify-vars.js';
import { fieldText } from './item-lines.js';

export const CONFLICT_SAME_TYPES = ['person', 'select', 'text', 'unit', 'phone'];
/** 「同一個」可以選的特別項目：申請人（流程）、登記的人（登記表） */
export const SAME_EXTRA = { '@applicant': '申請人', '@by': '登記的人' };

/* ---------- 📏 規則（拘束） ---------- */
export const RULE_TYPES = {
  overlap: { icon: '⏱️', label: '時間不能重疊', hint: '同一個的時間不能重疊；會議室、請假人數這種可以改成「同時最多幾筆」' },
  count: { icon: '🔢', label: '次數上限', hint: '每天／每週／每月最多幾筆，例如每人每月最多值 8 班、每週借車 2 次' },
  hours: { icon: '⏳', label: '時數上限', hint: '每天／每週／每月最多幾小時，例如每週值班不超過 40 小時', needs: 'end' },
  rest: { icon: '😴', label: '中間要休息', hint: '兩筆之間至少隔幾小時，例如夜班下班後至少休 11 小時', needs: 'start' },
  streak: { icon: '📆', label: '最多連續幾天', hint: '例如最多連續上 6 天班' },
  cover: { icon: '👥', label: '每天至少幾筆', hint: '排班表上標出「缺人」的日子（只標出來，不會擋）' },
  cross: { icon: '🔗', label: '不能跟別的表撞', hint: '例如請假不能撞到值班表上自己的班、值班不能排到請假的人' },
};
export const RULE_PERIODS = { day: '每天', week: '每週', month: '每月' };
export const RULE_MODES = { block: '擋下來', warn: '只提醒' };
export const RULE_MAX = 10;
/** n 可以填多少、預設多少 */
export const RULE_N = { overlap: [1, 50, 1], count: [1, 999, 5], hours: [1, 999, 40], rest: [1, 72, 11], streak: [1, 60, 6], cover: [1, 50, 1] };
const RULE_UNIT = { overlap: '筆', count: '筆', hours: '小時', rest: '小時', streak: '天', cover: '筆' };
export const ruleUnit = (type) => RULE_UNIT[type] || '';
export const DEFAULT_RULES = () => [{ id: 'r1', type: 'overlap', n: 1, mode: 'block' }];
/** 設定裡的規則（舊的設定沒有 rules＝只有「時間不能重疊」） */
export const rulesOf = (c) => (Array.isArray(c?.rules) ? c.rules : DEFAULT_RULES());
/** ＋ 加一條規則：預設值 */
export function newRule(type, rules = []) {
  let n = rules.length + 1;
  while (rules.some((r) => r.id === `r${n}`)) n++;
  const base = { id: `r${n}`, type, mode: type === 'cover' ? 'show' : 'block' };
  if (RULE_N[type]) base.n = RULE_N[type][2];
  if (type === 'count' || type === 'hours') base.per = type === 'count' ? 'month' : 'week';
  if (type === 'cover') base.days = 'all';
  if (type === 'cross') base.source = '';
  return base;
}

/**
 * 檢查、整理規則
 * @param {object[]} raw @param {object} c 整理好的時間設定（看有沒有開始、結束時間）
 * @param {{ self?: string }} [opts] self：自己（reg:id／wf:id），🔗 不能選自己
 */
export function cleanRules(raw, c = {}, { self = '' } = {}) {
  const errors = [];
  const seen = new Set();
  const rules = [];
  (Array.isArray(raw) ? raw : []).slice(0, RULE_MAX).forEach((r) => {
    if (!r || typeof r !== 'object' || !RULE_TYPES[r.type]) return;
    const t = RULE_TYPES[r.type];
    if (r.type === 'overlap' && rules.some((x) => x.type === 'overlap')) return; // 只要一條
    let id = /^r\d{1,3}$/.test(str(r.id)) && !seen.has(str(r.id)) ? str(r.id) : '';
    for (let k = rules.length + 1; !id; k++) if (!seen.has(`r${k}`) && !(raw || []).some((x) => x?.id === `r${k}`)) id = `r${k}`;
    seen.add(id);
    const out = { id, type: r.type, mode: r.type === 'cover' ? 'show' : r.mode === 'warn' ? 'warn' : 'block' };
    const name = `${t.icon} ${t.label}`;
    if (RULE_N[r.type]) {
      const [lo, hi] = RULE_N[r.type];
      const n = r.n === undefined || r.n === null || r.n === '' ? RULE_N[r.type][2] : Number(r.n);
      if (!Number.isInteger(n) || n < lo || n > hi) errors.push(`${name}：要填 ${lo}～${hi} 的整數`);
      out.n = Number.isInteger(n) ? Math.min(hi, Math.max(lo, n)) : RULE_N[r.type][2];
    }
    if (r.type === 'count' || r.type === 'hours') out.per = RULE_PERIODS[r.per] ? r.per : 'week';
    if (r.type === 'cover') out.days = r.days === 'weekday' ? 'weekday' : 'all';
    if (r.type === 'cross') {
      out.source = /^(reg|wf):[\w-]{1,60}$/.test(str(r.source)) ? str(r.source) : '';
      if (!out.source) errors.push(`${name}：請選要跟哪一個表比`);
      else if (out.source === self) errors.push(`${name}：不能選自己`);
    }
    if (t.needs === 'end' && !(c.start && c.end)) errors.push(`${name}：要先選「幾點開始」和「幾點結束」`);
    if (t.needs === 'start' && !c.start) errors.push(`${name}：要先選「幾點開始」`);
    rules.push(out);
  });
  return { rules, errors };
}

/** 一條規則的說明：「每月最多 8 筆」「兩筆之間至少隔 11 小時（只提醒）」 */
export function ruleText(r, { sourceName = '' } = {}) {
  const n = r.n ?? RULE_N[r.type]?.[2];
  const text = {
    overlap: n > 1 ? `同時最多 ${n} 筆` : '時間不能重疊',
    count: `${RULE_PERIODS[r.per] || '每週'}最多 ${n} 筆`,
    hours: `${RULE_PERIODS[r.per] || '每週'}最多 ${n} 小時`,
    rest: `兩筆之間至少隔 ${n} 小時`,
    streak: `最多連續 ${n} 天`,
    cover: `${r.days === 'weekday' ? '平日' : '每天'}至少 ${n} 筆（排班表標缺人）`,
    cross: r.source ? `不能跟「${sourceName || '別的表'}」撞` : '不能跟別的表撞（還沒選哪一個）',
  }[r.type] || '';
  return `${RULE_TYPES[r.type]?.icon || ''} ${text}${r.mode === 'warn' ? '（只提醒）' : ''}`;
}
const DAY = 86_400_000;
const str = (v) => String(v ?? '').trim();

/** 2026-12-23 → 那天 00:00（UTC 算，只拿來比大小） */
const dayMs = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(v));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
/** 08:30 → 毫秒 */
const timeMs = (v) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(str(v));
  return m ? (Number(m[1]) * 60 + Number(m[2])) * 60_000 : null;
};

/**
 * 檢查、整理設定
 * @param {object} raw
 * @param {object[]} fields 欄位（流程或登記表）
 * @param {{ extra?: string[], lateFill?: (key) => boolean }} [opts] extra：可以用的特別「同一個」（'@applicant'｜'@by'）；lateFill：途中才填的欄位（流程）
 */
export function cleanConflict(raw, fields = [], { extra = [], lateFill = () => false, self = '' } = {}) {
  const errors = [];
  const c = raw && typeof raw === 'object' ? raw : {};
  const keyOf = (k, types) => { const f = fields.find((x) => x.key === str(c[k]) && types.includes(x.type)); return f ? f.key : ''; };
  const value = {
    enabled: !!c.enabled,
    date: keyOf('date', ['date']),
    end_date: keyOf('end_date', ['date']),
    start: keyOf('start', ['time']),
    end: keyOf('end', ['time']),
    same: [...new Set((Array.isArray(c.same) ? c.same : []).map(str))]
      .filter((k) => extra.includes(k) || fields.some((f) => f.key === k && CONFLICT_SAME_TYPES.includes(f.type))).slice(0, 5),
  };
  if (value.end_date === value.date) value.end_date = '';
  if (value.end === value.start) value.end = '';
  const r = cleanRules(c.rules === undefined ? DEFAULT_RULES() : c.rules, value, { self });
  value.rules = r.rules;
  if (value.enabled) {
    errors.push(...r.errors);
    if (!value.date) errors.push('⏱️ 時間不能重疊：請選「哪一天」的日期欄位');
    if (value.end && !value.start) errors.push('⏱️ 時間不能重疊：有「結束時間」也要選「開始時間」');
    const late = [value.date, value.end_date, value.start, value.end, ...value.same].filter((k) => k && lateFill(k));
    if (late.length) errors.push(`⏱️ 時間不能重疊：「${late.map((k) => fields.find((f) => f.key === k)?.label || k).join('、')}」要在申請時填（不能改成途中才填）`);
  }
  return { value, errors };
}

/** 有開而且設定完整 */
export const conflictOn = (c) => !!(c?.enabled && c.date);

/**
 * 一筆資料佔的時間 [from, to)；日期沒填 → null（不檢查）
 *   沒有時間：整天（到結束日期那天的最後）；有開始沒結束：只佔那一刻（同一個時間開始才算衝突）
 *   結束比開始早：沒有結束日期＝跨夜（隔天）；有結束日期＝填錯 → bad
 */
export function spanOf(c, data = {}) {
  const d0 = dayMs(data[c.date]);
  if (d0 === null) return null;
  const d1 = c.end_date ? dayMs(data[c.end_date]) ?? d0 : d0;
  const t0 = c.start ? timeMs(data[c.start]) : null;
  const t1 = c.end ? timeMs(data[c.end]) : null;
  if (d1 < d0) return { from: d0, to: d1 + DAY, bad: '結束的日期比開始早' };
  if (t0 === null) return { from: d0, to: d1 + DAY };
  const from = d0 + t0;
  if (t1 === null) return { from, to: c.end ? d1 + DAY : from + 60_000 };
  let to = d1 + t1;
  if (to <= from) {
    if (c.end_date && d1 > d0) return { from, to: from + 60_000, bad: '結束的時間比開始早' };
    to += DAY; // 跨夜：16:00～08:00
  }
  return { from, to };
}

/** 「同一個」的值（比對用）：@applicant／@by 由 who 提供 */
export const sameOf = (c, data, who = {}) => (c.same || []).map((k) => (SAME_EXTRA[k] ? str(who[k]) : str(data?.[k])).toLowerCase());

/**
 * 找出跟這一筆時間重疊的
 * @param {object} c 設定
 * @param {object} data 這一筆的內容
 * @param {{ id, data, who?: object }[]} others 已經有的（自己要先排除）
 * @param {object} [who] 這一筆的 @applicant／@by（申請人 id、登記人 id）
 * @param {{ limit?: number }} [opt] hits 最多幾筆（預設 5）
 * @returns {{ bad?: string, hits: object[] }} hits：衝突的（最多 5 筆，照時間）
 */
export function findConflicts(c, data, others = [], who = {}, { limit = 5 } = {}) {
  if (!conflictOn(c)) return { hits: [] };
  const me = spanOf(c, data);
  if (!me) return { hits: [] };
  if (me.bad) return { bad: me.bad, hits: [] };
  const key = sameOf(c, data, who);
  if (key.some((v) => v === '')) return { hits: [] }; // 「同一個」沒填：沒辦法比
  const hits = others.filter((o) => {
    const s = spanOf(c, o.data);
    if (!s || s.bad || !(s.from < me.to && me.from < s.to)) return false;
    const k = sameOf(c, o.data, o.who);
    return k.every((v, i) => v === key[i]);
  }).sort((a, b) => spanOf(c, a.data).from - spanOf(c, b.data).from);
  return { hits: hits.slice(0, limit), total: hits.length };
}

/**
 * 一群資料裡，跟別人重疊的（登記表上標 ⚠）：依「同一個」分組，照開始時間排，前面最晚的結束比我開始晚＝重疊
 * @param {{ id, data, who? }[]} rows @returns {Set<string>} id
 */
export function conflictIds(c, rows = []) {
  const out = new Set();
  if (!conflictOn(c)) return out;
  const groups = new Map();
  rows.forEach((r) => {
    const s = spanOf(c, r.data);
    if (!s || s.bad) return;
    const k = sameOf(c, r.data, r.who);
    if (k.some((v) => v === '')) return;
    const g = JSON.stringify(k);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push({ id: r.id, ...s });
  });
  groups.forEach((list) => {
    list.sort((a, b) => a.from - b.from);
    let maxTo = -Infinity;
    let maxId = null;
    list.forEach((x) => {
      if (x.from < maxTo) { out.add(x.id); out.add(maxId); }
      if (x.to > maxTo) { maxTo = x.to; maxId = x.id; }
    });
  });
  return out;
}

/** 這一筆的時間：「12/23（三）08:00～16:00」「12/23（三）～12/25（五）」 */
export function spanText(c, data = {}) {
  const d = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(v)); return m ? fmtNotifyDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : ''; };
  const from = d(data[c.date]);
  const to = c.end_date && str(data[c.end_date]) && data[c.end_date] !== data[c.date] ? d(data[c.end_date]) : '';
  const t0 = c.start ? str(data[c.start]).slice(0, 5) : '';
  const t1 = c.end ? str(data[c.end]).slice(0, 5) : '';
  return `${from}${t0 ? ` ${t0}` : ''}${t1 || to ? '～' : ''}${to ? `${to}${t1 ? ' ' : ''}` : ''}${t1}`;
}

/**
 * 時間重疊的開頭：同一個申請人比 →「跟自己已經申請的重疊」、同一個登記的人比 →「跟自己已經登記的重疊」，其他「時間跟已經有的重疊」
 *   （只比申請人／登記的人時，撞到的一定是自己的那幾筆）
 */
export const overlapHead = (c) => {
  const same = c?.same || [];
  if (same.length === 1 && same[0] === '@applicant') return '⏱️ 跟自己已經申請的時間重疊';
  if (same.length === 1 && same[0] === '@by') return '⏱️ 跟自己已經登記的時間重疊';
  return '⏱️ 時間跟已經有的重疊';
};

/** 擋下來的話：「時間跟已經有的重疊：值班人員 陳美玲 12/23（三）08:00～16:00（第 3 列）」 */
export function conflictMessage(c, fields = [], hits = [], { total = hits.length, nameOf = () => '' } = {}) {
  const labelOf = (k) => SAME_EXTRA[k] || fields.find((f) => f.key === k)?.label || k;
  const list = hits.slice(0, 3).map((o) => {
    const same = (c.same || []).filter((k) => !SAME_EXTRA[k]).map((k) => `${labelOf(k)} ${fieldText(fields.find((f) => f.key === k), o.data?.[k])}`).join('、');
    const where = nameOf(o);
    return `${same ? `${same} ` : ''}${spanText(c, o.data)}${where ? `（${where}）` : ''}`;
  });
  const swap = (c.same || []).filter((k) => !SAME_EXTRA[k]).map(labelOf);
  return `${overlapHead(c)}：${list.join('；')}${total > 3 ? ` 等 ${total} 筆` : ''}。請換個時間${swap.length ? `，或換別的${swap.join('、')}` : ''}`;
}

/** 設定的說明：「同一個「值班人員」的「值班日期」「開始」～「結束」不能重疊」 */
export function describeConflict(c, fields = [], { short = false, sourceName = () => '' } = {}) {
  if (!conflictOn(c)) return '';
  const l = (k) => `「${SAME_EXTRA[k] || fields.find((f) => f.key === k)?.label || '?'}」`;
  const rules = rulesOf(c);
  const ov = rules.find((r) => r.type === 'overlap');
  const others = rules.filter((r) => r !== ov);
  const who = (c.same || []).length ? `同一個${c.same.map((k) => (short ? l(k).slice(1, -1) : l(k))).join('＋')}` : (ov ? '任何兩筆' : '');
  if (short) { // 小方塊上：「同一個申請人不能重疊＋2 條規則」
    const head = ov ? `${who}${ov.n > 1 ? `同時最多 ${ov.n} 筆` : '不能重疊'}` : (others[0] ? ruleText(others[0], { sourceName: sourceName(others[0].source) }).replace(/^\S+ /, '') : '只看排班表');
    const more = others.length - (ov ? 0 : 1);
    return `${head}${more > 0 ? `＋${more} 條規則` : ''}`;
  }
  const when = `${l(c.date)}${c.end_date ? `～${l(c.end_date)}` : ''}${c.start ? ` ${l(c.start)}${c.end ? `～${l(c.end)}` : ''}` : '（整天）'}`;
  const base = ov ? `${who}：${when}${ov.n > 1 ? `同時最多 ${ov.n} 筆` : '不能重疊'}${ov.mode === 'warn' ? '（只提醒）' : ''}` : `${who ? `${who}：` : ''}${when}`;
  return [base, ...others.map((r) => ruleText(r, { sourceName: sourceName(r.source) }))].join('；');
}

/**
 * ⏱️ 時間規則「誰跟誰比」（條件的說法用）：同一個人／同一個「會議室」；沒選「同一個」＝''（任何兩筆都比）
 *   @applicant（申請人）、@by（登記的人）＝「同一個人」
 */
export function scopeText(c, fields = []) {
  const same = Array.isArray(c?.same) ? c.same.filter(Boolean) : [];
  if (!same.length) return '';
  if (same.length === 1 && SAME_EXTRA[same[0]]) return '同一個人';
  return `同一個「${same.map((k) => SAME_EXTRA[k] || fields.find((f) => f.key === k)?.label || '?').join('＋')}」`;
}

/** 剛打開時猜一下：第一個日期、名字像開始／結束的時間、姓名（或申請人／登記的人） */
export function guessConflict(fields = [], { extra = [] } = {}) {
  const of = (types) => fields.filter((f) => types.includes(f.type));
  const dates = of(['date']);
  const times = of(['time']);
  const pick = (list, re) => list.find((f) => re.test(f.label || '')) || null;
  const date = pick(dates, /開始|起|日期|值班|日/) || dates[0];
  const endDate = dates.length > 1 ? pick(dates.filter((f) => f !== date), /結束|迄|到|止/) : null;
  const start = pick(times, /開始|起|上班/) || times[0];
  const end = pick(times.filter((f) => f !== start), /結束|迄|到|止|下班/) || times.find((f) => f !== start);
  const person = of(['person'])[0];
  const same = person ? [person.key] : extra.slice(0, 1);
  return { enabled: true, date: date?.key || '', end_date: endDate?.key || '', start: start?.key || '', end: end?.key || '', same };
}
