/**
 * 💬 聊天精靈：在整個流程上直接改（點一格 →「要改哪裡？」→ 一題一題問 → 改好）
 *   每改一次＝一個 op（存在 ans.ops）；流程＝回答組出來的草稿，再依序套用 ops
 *   改前面的回答會重新組草稿、再套一次 ops；套不上的（那一格不見了）略過，並告訴使用者
 *   這裡只有規則（問什麼、怎麼改）；畫面在 ui/views/workflow-wizard.js
 *
 * op：{ k: 種類, t: 步驟 id｜'form'｜'archive', id?: 新步驟 id, key?: 新欄位 key, ...回答 }
 * 問題：{ key, type: 'choice'|'multi'|'people'|'text'|'number', ask, hint?, options?: [{ v, label, sub? }],
 *         groups?: [{ label, items }], special?: [{ v, label }], min?, max?, unit?, suggest?, placeholder?, none? }
 */
import { APPLICANT, EVERYONE, UNIT_SUPERVISOR, WAREHOUSE_MANAGERS, ASSIGNEE_SUPERVISOR, supervisorSlot } from './assignees.js';
import { modesOf } from './constants.js';
import {
  condFields, COND_OPS, NO_VALUE_OPS, TASK_PREFIX, TIME_PREFIX, QUOTA_FIELD, isTaskRule, taskIdOf, isTimeRule, timeTypeOf,
  TIMEOUT_ACTIONS, TIMEOUT_MAX, TIMEOUT_MAX_LEVELS, TIMEOUT_ENDS, fixElses, openElses, MAX_RULES, describeWhen, timeoutShort, branchStart,
  dropRules, leafRules, isAny, DUP_FIELD, SUM_FIELD, WHO_FIELD, NOW_FIELD, TODAY, SELF, REF_OPS, WEEKDAYS, TEXT_FORMATS, SUM_PER, SUM_SAME, DUP_TYPES, opsOfKind, needCount, needOf, needText, NEED_TYPES, TIMEOUT_TEXT_MAX,
} from './conditions.js';
import { RULE_N, RULE_PERIODS, RULE_TYPES, guessConflict } from './conflicts.js';
import { CALC_OPS, CALC_SOURCE_TYPES } from './calc.js';
import { NOTIFY_TEXT_MAX } from './notify-vars.js';
import { insertTemplate } from './workflow-templates.js';
import { sourceOptions, autoMap } from './registers.js';
import { autoMapSubflow, subflowMissing, subflowTargets, SUBFLOW_SPECIAL } from './subflow.js';
import { BATCH_PER, WEEKDAY_NAMES, DEFAULT_BATCH_SCHEDULE, cleanSchedule, scheduleText, pickupVar, parseClock } from './batch.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const str = (v) => String(v ?? '').trim();
const FILL_TYPES = ['APPROVE', 'EXECUTE', 'CONFIRM'];
export const TASK_KINDS = {
  APPROVE: { icon: '✅', name: '審核', verb: '審核', label: '審核' },
  EXECUTE: { icon: '🔧', name: '有人去辦', verb: '去辦', label: '處理' },
  CONFIRM: { icon: '👍', name: '確認', verb: '確認', label: '確認' },
  NOTIFY: { icon: '🔔', name: '通知', verb: '收到通知', label: '通知' },
  REGISTER: { icon: '📒', name: '登記到登記表', verb: '', label: '登記' },
  REJECT: { icon: '🚫', name: '符合條件就駁回', verb: '', label: '駁回' },
  SUBFLOW: { icon: '🧩', name: '幫申請人開另一張單（別的業務）', verb: '', label: '開單' },
  BATCH: { icon: '📅', name: '定時收單（例：每週二收單、週三領物，一起通知）', verb: '', label: '定時收單' },
};
/** 欄位種類（聊天裡全部都能加） */
export const OP_FIELD_TYPES = {
  text: '🔤 一行文字', textarea: '📝 多行文字', date: '📅 日期', time: '🕒 時間', stepper: '🔢 數字', select: '🔽 下拉選單',
  check: '☑️ 是／否（打勾）', person: '👤 姓名', unit: '🏢 單位', phone: '📞 電話', file: '📎 附件', itemlist: '🧺 品項清單（好幾樣各填數量）', calc: '🧮 自動計算（例：數量 × 單價）',
};
const TEXT_KEYS = {
  APPROVE: { approve_text: '「核准」按鈕', reject_text: '「駁回」按鈕', return_text: '「退回」按鈕', notify_text: '通知他的話', reject_notify: '駁回時通知申請人的話', return_notify: '退回時通知申請人的話' },
  EXECUTE: { action_text: '辦好要按的按鈕', return_text: '「退回」按鈕', notify_text: '通知他的話', return_notify: '退回時通知申請人的話' },
  CONFIRM: { action_text: '確認要按的按鈕', problem_text: '「有問題」按鈕', notify_text: '通知他的話' },
  NOTIFY: { notify_text: '通知的話' },
  REJECT: { reject_notify: '告訴申請人的原因' },
};
const SHORT_TEXT = ['approve_text', 'reject_text', 'return_text', 'problem_text', 'action_text'];

/* ---------- 找東西 ---------- */
/** 步驟 id → { si, ti, stage, task }；找不到 null */
export function findTask(d, id) {
  const stages = d?.stages || [];
  for (let si = 0; si < stages.length; si++) {
    const ti = (stages[si].tasks || []).findIndex((t) => t.id === id);
    if (ti >= 0) return { si, ti, stage: stages[si], task: stages[si].tasks[ti] };
  }
  return null;
}
const taskName = (t) => `「${t?.label || '這一步'}」`;
const fieldName = (d, key) => `「${(d.fields || []).find((f) => f.key === key)?.label || '?'}」`;
/** 不重複的名字（「人事審核」「人事審核2」） */
const freeLabel = (list, label, max = 20) => { let l = str(label).slice(0, max); for (let n = 2; list.includes(l); n++) l = `${str(label).slice(0, max - String(n).length)}${n}`; return l; };
const allLabels = (d) => (d.stages || []).flatMap((s) => s.tasks.map((t) => t.label));
/** 有日期欄位（申請時填的）＝可以用 ⏱️ 時間條件 */
const hasDate = (d) => (d.fields || []).some((f) => f.type === 'date' && !f.fill_at);
const quotaOn = (d) => !!(d.quota?.enabled || (d.inventory?.enabled && d.inventory.direction !== 'in'));

/**
 * 在第 si 個階段（之前）能用的條件：前面階段的步驟結果、申請時填的欄位（或前面階段填的）、申請人單位、⏱️ 時間、📊 上限
 * @param {number} si 條件放在第幾個階段的箭頭上（-1＝送出時：只有申請時填的）
 */
export function ruleSources(d, si) {
  const stages = d.stages || [];
  const before = si < 0 ? [] : stages.slice(0, si).flatMap((s) => s.tasks || []);
  const earlyIds = new Set(before.map((t) => t.id));
  const fields = (d.fields || []).filter((f) => !f.fill_at || earlyIds.has(f.fill_at));
  const ok = new Set(fields.map((f) => f.key));
  const usable = fields.filter((f) => f.type !== 'calc' || (f.formula || []).every((tok) => !/^\{/.test(tok) || ok.has(String(tok).slice(1, -1))));
  return condFields(usable, before.filter((t) => t.type !== 'REJECT'), { time: hasDate(d), quota: quotaOn(d) });
}
/** 條件來源分組（選單收起來） */
function sourceGroups(list) {
  const g = (label, icon, items) => (items.length ? [{ label, icon, items }] : []);
  const item = (x) => ({ v: x.key, label: `${x.icon ? `${x.icon} ` : ''}${x.label}`, sub: x.sub || '' });
  return [
    ...g('申請表填的', '📝', list.filter((x) => !x.task && !x.check && !x.who).map(item)),
    ...g('申請人、送出的時間', '🙋', list.filter((x) => x.who).map(item)),
    ...g('前面步驟的結果', '✅', list.filter((x) => x.task).map(item)),
    ...g('送出時檢查（時間衝突、重複、累計、上限）', '🚦', list.filter((x) => x.check).map(item)),
  ];
}
const FIXED = '='; // 「跟一個值比」（不是跟別的欄位）
const DAY_OPTS = [1, 2, 3, 4, 5, 6, 0].map((v) => ({ v, label: `週${WEEKDAYS[v]}` }));

/** 問一條規則（p＝'r0'…）→ { q } 或 { rule } */
function askOne(d, x, p, src, sources, env) {
  const kind = src.kind;
  const rule = { field: src.key };
  const has = (k) => `${p}${k}` in x;
  const val = (k) => x[`${p}${k}`];
  const name = src.label.replace(/^「|」的結果$/g, '');
  if (kind === 'time') {
    const type = timeTypeOf(src.key);
    rule.op = 'hit';
    if (RULE_N[type]) {
      const [lo, hi, def] = RULE_N[type];
      if (!has('n')) {
        const ask = { overlap: '同一時間最多幾筆？（1＝不能重疊）', count: '最多幾次？', hours: '最多幾小時？', rest: '兩次中間至少休息幾小時？', streak: '最多連續幾天？' }[type] || '數字是多少？';
        return { q: { key: `${p}n`, type: 'number', ask, min: lo, max: hi, suggest: [def] } };
      }
      rule.n = Math.min(hi, Math.max(lo, Math.round(Number(val('n'))) || def));
    }
    if (type === 'count' || type === 'hours') {
      if (!has('per')) return { q: { key: `${p}per`, type: 'choice', ask: '算多久的？', options: Object.entries(RULE_PERIODS).map(([v, label]) => ({ v, label })) } };
      rule.per = RULE_PERIODS[val('per')] ? val('per') : 'month';
    }
    if (type === 'cross') {
      const opts = (env.sources || []).filter((s) => s.v !== env.self);
      if (!has('src')) return { q: { key: `${p}src`, type: 'choice', ask: '跟哪一個表比？', options: opts.length ? opts : [{ v: '', label: '（還沒有別的表）' }] } };
      rule.source = str(val('src'));
    }
    return { rule };
  }
  if (kind === 'quota') return { rule: { ...rule, op: 'over' } };
  if (kind === 'dup') {
    const can = (d.fields || []).filter((f) => DUP_TYPES.includes(f.type) && !f.fill_at);
    if (!has('keys')) return { q: { key: `${p}keys`, type: 'multi', ask: '哪幾個欄位一樣就算重複？', hint: '選好幾個＝全部都一樣才算（例：車牌＋日期）。', options: can.map((f) => ({ v: f.key, label: f.label })) } };
    const keys = (val('keys') || []).filter((k) => can.some((f) => f.key === k));
    if (!has('src')) {
      const opts = (env.sources || []).filter((s) => s.v !== env.self);
      return { q: { key: `${p}src`, type: 'choice', ask: '跟哪裡比？', options: [{ v: FIXED, label: '🧾 這個業務的其他單（還在辦的、辦完的）' }, ...opts.map((o) => ({ ...o, label: `${o.label}（欄位名稱一樣的）` }))] } };
    }
    return { rule: { field: DUP_FIELD, op: 'hit', keys, source: val('src') === FIXED ? '' : str(val('src')) } };
  }
  if (kind === 'sum') {
    const nums = sources.filter((s) => s.kind === 'num' && !s.task && !s.itemlist && !s.check && !s.fill_at);
    if (!has('key') && nums.length !== 1) return { q: { key: `${p}key`, type: 'choice', ask: '哪個數字要加起來？', options: nums.map((f) => ({ v: f.key, label: f.label })) } };
    const key = has('key') ? val('key') : nums[0]?.key || '';
    if (!has('same')) return { q: { key: `${p}same`, type: 'choice', ask: '跟誰的一起算？', options: Object.entries(SUM_SAME).map(([v, label]) => ({ v: v || FIXED, label })) } };
    if (!has('per')) return { q: { key: `${p}per`, type: 'choice', ask: '多久算一次？', options: Object.entries(SUM_PER).map(([v, label]) => ({ v, label })) } };
    if (!has('n')) return { q: { key: `${p}n`, type: 'number', ask: `加起來（含這一張）超過多少就算？`, min: 0, max: 1e12 } };
    const same = val('same') === FIXED ? '' : val('same');
    return { rule: { field: SUM_FIELD, op: 'hit', key, n: Number(val('n')), per: SUM_PER[val('per')] ? val('per') : 'month', same: same in SUM_SAME ? same : '@applicant' } };
  }
  const ops = opsOfKind(kind);
  if (!has('o')) {
    const ask = kind === 'who' ? '申請人是不是…？' : kind === 'now' ? '送出的時間怎樣的時候？' : `「${name}」${src.task ? '怎麼了的時候？' : '怎樣的時候？'}`;
    return { q: { key: `${p}o`, type: 'choice', ask, options: ops.map(([v, label]) => ({ v, label })) } };
  }
  rule.op = val('o');
  const opName = (ops.find(([v]) => v === rule.op) || [])[1] || '';
  if (kind === 'who') {
    if (!has('w')) return { q: { key: `${p}w`, type: 'people', ask: rule.op === 'not' ? '不是哪些人（職稱、單位）的時候？' : '是哪些人（職稱、單位）的時候？', units: true, hint: '選好幾個＝其中一個就算。' } };
    const value = [...(val('w') || [])];
    return { rule: { ...rule, value, names: value.map((s) => (env.who ? env.who([s]) : s)) } };
  }
  if (NO_VALUE_OPS.includes(rule.op)) return { rule };
  if (rule.op === 'weekday') {
    if (!has('v')) return { q: { key: `${p}v`, type: 'multi', ask: `「${kind === 'now' ? '送出的那天' : name}」是星期幾的時候？`, hint: '選好幾個＝其中一天就算。', options: DAY_OPTS } };
    return { rule: { ...rule, value: (val('v') || []).map(Number) } };
  }
  if (rule.op === 'fmtbad') {
    if (!has('v')) return { q: { key: `${p}v`, type: 'choice', ask: `「${name}」應該是什麼格式？`, options: Object.entries(TEXT_FORMATS).map(([v, label]) => ({ v, label })) } };
    return { rule: { ...rule, value: val('v') } };
  }
  // 跟什麼比：一個值、別的欄位、今天、申請人自己
  const canRef = (REF_OPS[kind] || []).includes(rule.op);
  const like = { date: ['date'], clock: ['clock'], num: ['num'], text: ['text', 'person'], person: ['text', 'person'] }[kind] || [];
  const others = canRef ? sources.filter((s) => s.key !== src.key && !s.task && !s.check && !s.who && !s.itemlist && like.includes(s.kind)) : [];
  const refOpts = [
    ...(kind === 'date' ? [{ v: TODAY, label: '📅 今天（送出那天）', sub: '例：要提前 3 天申請' }] : []),
    ...(kind === 'person' ? [{ v: SELF, label: '🙋 申請人自己' }] : []),
    { v: FIXED, label: { date: '某一天（打日期）', clock: '某個時間（打時間）', num: '一個數字' }[kind] || '一段文字' },
    ...others.map((s) => ({ v: s.key, label: `「${s.label}」` })),
  ];
  if (refOpts.length > 1 && !has('ref') && !has('v') && !x._done) return { q: { key: `${p}ref`, type: 'choice', ask: `「${name}」${opName}什麼？`, options: refOpts } };
  const ref = refOpts.length > 1 && has('ref') ? val('ref') : FIXED;
  if (ref !== FIXED && refOpts.some((o) => o.v === ref)) {
    rule.ref = ref;
    if (kind === 'date' || kind === 'num') {
      if (!has('add')) {
        const ask = kind === 'date' ? `${ref === TODAY ? '今天' : `「${others.find((s) => s.key === ref)?.label}」`}再加幾天？` : '再加多少？';
        return { q: { key: `${p}add`, type: 'number', ask, hint: kind === 'date' ? '0＝不用加；負的＝往前。例：「開始日期早於今天＋3 天」＝沒有提前 3 天。' : '0＝不用加。', min: kind === 'date' ? -3650 : -1e12, max: kind === 'date' ? 3650 : 1e12, suggest: kind === 'date' ? [0, 1, 3, 7] : [0] } };
      }
      rule.add = Number(val('add')) || 0;
    }
    return { rule };
  }
  if (!has('v')) {
    if (kind === 'num') return { q: { key: `${p}v`, type: 'number', ask: `「${name}」${opName}多少？`, min: -1e9, max: 1e12 } };
    if (kind === 'choice') {
      const options = src.key === '_unit' ? (env.units || []).map((u) => ({ v: u.id, label: `🏢 ${u.name}` })) : (src.options || []).map((o) => ({ v: o, label: o }));
      return { q: { key: `${p}v`, type: 'choice', ask: `「${name}」${opName}哪一個？`, options } };
    }
    if (kind === 'date') return { q: { key: `${p}v`, type: 'text', input: 'date', ask: `「${name}」${opName}哪一天？`, max: 10 } };
    if (kind === 'clock' || kind === 'now') return { q: { key: `${p}v`, type: 'text', input: 'time', ask: `${kind === 'now' ? '送出的時間' : `「${name}」`}${opName}幾點？`, max: 5 } };
    return { q: { key: `${p}v`, type: 'text', ask: `「${name}」${opName}什麼字？`, max: 50 } };
  }
  rule.value = kind === 'num' ? Number(val('v')) : str(val('v'));
  return { rule };
}

/* ---------- 🔀 條件：一題一題問（可以好幾個「而且」「或」） ---------- */
/**
 * @param {object} x 目前的回答（r0f、r0o、r0v、r0ref、r0add、r0n、r0per、r0src、r0keys、r0w、r0more…）
 *   r{n}more：'and'＝而且、'or'＝或（跟上一個條件放在同一組，符合其中一個就算）
 * @returns {{ q?: object, rules?: object[] }} 還要問 → q；問完 → rules
 */
export function askRules(d, x, sources, env = {}, { first = '什麼情況？', max = MAX_RULES } = {}) {
  const items = [];
  let orNext = false;
  for (let n = 0; n < max; n++) {
    const p = `r${n}`;
    const used = new Set(items.map((it) => it.rule.field));
    if (!(`${p}f` in x)) {
      const list = sources.filter((s) => !used.has(s.key) || !s.check);
      const ask = !n ? first : orNext ? '或是什麼情況？' : '而且還要符合什麼？';
      return { q: { key: `${p}f`, type: 'choice', ask, groups: sourceGroups(list), hint: n ? (orNext ? '跟上一個條件符合其中一個就算（「或」）。' : '兩個都符合才算（「而且」）。') : '' } };
    }
    const src = sources.find((s) => s.key === x[`${p}f`]);
    if (!src) break;
    const one = askOne(d, x, p, src, sources, env);
    if (one.q) return one;
    items.push({ rule: one.rule, or: orNext });
    if (n + 1 >= max) break;
    if (!(`${p}more` in x)) {
      return { q: { key: `${p}more`, type: 'choice', ask: '還有別的條件嗎？', options: [
        { v: 'done', label: '✓ 好了，就這樣' },
        { v: 'and', label: '➕ 而且還要…（兩個都符合才算）' },
        { v: 'or', label: '🔀 或是…（符合其中一個就算）', sub: '例：金額超過 5 萬，或是假別是事假' },
      ] } };
    }
    const more = x[`${p}more`];
    if (more !== 'and' && more !== 'or') break;
    orNext = more === 'or';
  }
  // 「或」接在上一個後面：放成同一組（{ any: [...] }）
  const rules = [];
  for (const it of items) {
    const last = rules[rules.length - 1];
    if (it.or && last) rules[rules.length - 1] = isAny(last) ? { any: [...last.any, it.rule] } : { any: [last, it.rule] };
    else rules.push(it.rule);
  }
  return { rules };
}

/** 🧩 可以開的別的業務（不含自己）：{ id, name, label, sub, fields } */
const subflowChoices = (d, env) => (env.flowList || []).filter((f) => f.v?.startsWith('wf:') && f.v !== `wf:${d.id}`)
  .map((f) => ({ id: f.v.slice(3), name: f.name, label: f.label, sub: f.sub, fields: f.flow?.fields || [] }));

/* ---------- 👤 選人：特別的對象 ---------- */
export function specialSlots(kind, d = {}) {
  const inv = !!d.inventory?.enabled;
  const sup = [{ v: UNIT_SUPERVISOR, label: '⬆ 申請人的單位主管' }, { v: supervisorSlot(2), label: '⬆ 主管的主管' }, { v: supervisorSlot(3), label: '⬆ 往上第 3 層主管' }];
  if (kind === 'start' || kind === 'viewers') return [{ v: EVERYONE, label: '👥 所有人' }];
  if (kind === 'timeout') return [{ v: ASSIGNEE_SUPERVISOR, label: '⬆ 負責這一步的人的主管' }, ...sup, { v: APPLICANT, label: '🙋 申請人' }];
  if (kind === 'BATCH') return inv ? [{ v: WAREHOUSE_MANAGERS, label: '📦 倉庫管理人員' }] : []; // 📅 另外收到總表的人
  const byForm = (d.fields || []).filter((f) => f.type === 'person').map((f) => ({ v: `field:${f.key}`, label: `👤「${f.label}」填的人` }));
  return [
    ...(kind === 'APPROVE' ? [] : [{ v: APPLICANT, label: '🙋 申請人自己' }]),
    ...sup,
    ...byForm,
    ...(inv ? [{ v: WAREHOUSE_MANAGERS, label: '📦 倉庫管理人員' }] : []),
  ];
}

/* ---------- 新步驟 ---------- */
/** 新的一步（op.task：{ type, label, slots, mode, action, text, register_id }） */
export function makeTask(spec = {}, id) {
  const type = TASK_KINDS[spec.type] ? spec.type : 'APPROVE';
  const label = str(spec.label).slice(0, 20) || TASK_KINDS[type].label;
  const slots = Array.isArray(spec.slots) ? [...spec.slots] : [];
  if (type === 'NOTIFY') return { id, type, label, targets: slots, ...(spec.text ? { notify_text: str(spec.text).slice(0, NOTIFY_TEXT_MAX) } : {}) };
  if (type === 'REGISTER') return { id, type, label, register_id: str(spec.register_id), register_map: {} };
  if (type === 'REJECT') return { id, type, label: label === '駁回' ? '駁回' : label, ...(spec.text ? { reject_notify: str(spec.text).slice(0, NOTIFY_TEXT_MAX) } : {}) };
  if (type === 'SUBFLOW') return { id, type, label, workflow_id: str(spec.workflow_id), field_map: { ...(spec.field_map || {}) }, wait: spec.wait !== false };
  if (type === 'BATCH') return { id, type, label, schedule: cleanSchedule(spec.schedule).schedule || { ...DEFAULT_BATCH_SCHEDULE }, notify: slots };
  if (type === 'APPROVE') return { id, type, label, assignees: slots, mode: modesOf(type)[spec.mode] ? spec.mode : slots.length > 1 ? 'sequential' : 'any', notify_assignee: true };
  if (type === 'CONFIRM') return { id, type, label, assignees: slots.length ? slots : [APPLICANT], mode: 'any', action_text: str(spec.action).slice(0, 10) || '確認沒問題', problem_notify: [], notify_assignee: true };
  return { id, type: 'EXECUTE', label, assignees: slots, mode: modesOf(type)[spec.mode] ? spec.mode : 'any', action_text: str(spec.action).slice(0, 10) || '完成', require_note: false, notify_assignee: true };
}
/** 在流程上加的審核、處理：照「要不要設處理期限」的回答一起設（buildWizardDraft 放在 d.wizDeadline） */
function newTask(d, spec, id) {
  const t = makeTask(spec, id);
  if (d.wizDeadline && (t.type === 'APPROVE' || t.type === 'EXECUTE')) t.timeout = clone(d.wizDeadline);
  return t;
}
/**
 * 📅 收單時間：多久一次 → 星期幾／幾號 → 幾點（k：問題代碼的前綴；cur：現在的設定）
 * @returns {{ q?: object, schedule?: object }}
 */
function askSchedule(x, k, cur = null) {
  if (!(k('per') in x)) return { q: { key: k('per'), type: 'choice', ask: cur ? `現在是「${scheduleText(cur)}」收單。要改成多久收一次？` : '多久收一次單？', hint: '例：每週二 17:00 收單，週三領物。', options: Object.entries(BATCH_PER).map(([v, label]) => ({ v, label })) } };
  const per = x[k('per')];
  const sc = { per };
  if (per === 'week') {
    if (!(k('day') in x)) return { q: { key: k('day'), type: 'choice', ask: '星期幾收單？', options: [1, 2, 3, 4, 5, 6, 0].map((n) => ({ v: String(n), label: `星期${WEEKDAY_NAMES[n]}` })) } };
    sc.day = Number(x[k('day')]);
  }
  if (per === 'month') {
    if (!(k('day') in x)) return { q: { key: k('day'), type: 'text', ask: '每月幾號收單？（1～31，那個月沒有就用最後一天）', max: 2, suggest: ['1', '15', '25'] } };
    sc.day = Math.min(31, Math.max(1, Number(String(x[k('day')]).replace(/[^\d]/g, '')) || 1));
  }
  if (!(k('time') in x)) return { q: { key: k('time'), type: 'text', ask: '幾點收單？', hint: '例：17:00、下午5點。', max: 10, suggest: ['12:00', '17:00'], value: cur?.time || '' } };
  sc.time = parseClock(x[k('time')]) || cur?.time || DEFAULT_BATCH_SCHEDULE.time; // 看不懂的時間：用原本的（沒有就 17:00），回覆會寫出實際的
  return { schedule: cleanSchedule(sc).schedule || { ...DEFAULT_BATCH_SCHEDULE } };
}
/** 收單之後接「📣 通知申請人來領」 */
const pickupTask = (b, id) => ({ id, type: 'NOTIFY', label: '通知來領', targets: [APPLICANT], notify_text: `已收單，請於${pickupVar(b.schedule)} 14:00 到倉庫領取` });

/** 問新步驟要什麼（種類 → 誰／條件／登記表 → 名字 → 按鈕） */
function askTask(d, x, env, { prefix = 'n', types = ['APPROVE', 'EXECUTE', 'CONFIRM', 'NOTIFY', 'REGISTER', 'REJECT', 'SUBFLOW', 'BATCH'], si = 0, ask = '要加哪一種？' } = {}) {
  const k = (s) => `${prefix}${s}`;
  const flows = subflowChoices(d, env);
  if (!(k('type') in x)) {
    return { q: { key: k('type'), type: 'choice', ask, options: types.filter((t) => (t !== 'REGISTER' || (env.registers || []).length) && (t !== 'SUBFLOW' || flows.length)).map((t) => ({ v: t, label: `${TASK_KINDS[t].icon} ${TASK_KINDS[t].name}` })) } };
  }
  const type = x[k('type')];
  const spec = { type };
  if (type === 'SUBFLOW') {
    // 🧩 開哪一個業務 → 要不要等 → 那邊必填、名稱對不到的欄位一個一個問帶什麼
    if (!(k('wf') in x)) return { q: { key: k('wf'), type: 'choice', ask: '要幫申請人開哪一個業務的單？', hint: '例：採購核准後開「請款」；申請人一樣，那張照它自己的流程跑。', options: flows.map((f) => ({ v: f.id, label: f.label, sub: f.sub })) } };
    const f = flows.find((w) => w.id === x[k('wf')]);
    if (!f) return {};
    if (!(k('wait') in x)) return { q: { key: k('wait'), type: 'choice', ask: '開了之後呢？', options: [{ v: 'wait', label: '⏳ 等那張辦完才往下', sub: '那張被駁回、撤回 → 這一步算「被駁回」' }, { v: 'go', label: '➡ 開了就往下（不管那張）' }] } };
    const map = autoMapSubflow(d.fields || [], f.fields);
    for (const m of subflowMissing({ field_map: map }, f.fields)) {
      const key = k(`m_${m.key}`);
      if (!(key in x)) return { q: { key, type: 'choice', ask: `「${f.name}」的「${m.label}」是必填，要帶這張單的什麼過去？`, options: [...(d.fields || []).filter((pf) => pf.type !== 'file').map((pf) => ({ v: pf.key, label: `「${pf.label}」` })), { v: '@id', label: `🔢 ${SUBFLOW_SPECIAL['@id']}` }, { v: '@applicant', label: `🙋 ${SUBFLOW_SPECIAL['@applicant']}` }] } };
      map[m.key] = x[key];
    }
    Object.assign(spec, { workflow_id: f.id, wait: x[k('wait')] !== 'go', field_map: map, label: `開${f.name}`.slice(0, 20) });
    return { spec };
  }
  if (type === 'BATCH') {
    // 📅 收單時間 → 收單後要不要通知申請人來領
    const r = askSchedule(x, k);
    if (r.q) return r;
    spec.schedule = r.schedule;
    if (!(k('pick') in x)) return { q: { key: k('pick'), type: 'choice', ask: '收單之後要通知申請人來領嗎？', options: [{ v: 'yes', label: `📣 要：「已收單，請於${pickupVar(r.schedule)} 14:00 到倉庫領取」`, sub: '收單那天換成真的日期；時間、地點之後可以改' }, { v: 'no', label: '不用' }] } };
    spec.pickup = x[k('pick')] === 'yes';
    return { spec };
  }
  if (type === 'REJECT') {
    const sub = Object.fromEntries(Object.entries(x).filter(([key]) => key.startsWith(k('r'))).map(([key, v]) => [key.slice(prefix.length), v]));
    const r = askRules(d, sub, ruleSources(d, si), env, { first: '什麼情況要駁回？' });
    if (r.q) return { q: { ...r.q, key: prefix + r.q.key } };
    spec.rules = r.rules;
    if (!(k('text') in x)) return { q: { key: k('text'), type: 'text', ask: '要告訴申請人什麼原因？', hint: '不填＝系統寫哪個條件不符合。', max: NOTIFY_TEXT_MAX, none: { label: '不用，照條件寫', v: '' } } };
    spec.text = x[k('text')];
    return { spec };
  }
  if (type === 'REGISTER') {
    if (!(k('reg') in x)) return { q: { key: k('reg'), type: 'choice', ask: '登記到哪一個登記表？', hint: '單據的資料會自動對到登記表的欄位。', options: (env.registers || []).map((r) => ({ v: r.id, label: `${r.icon || '📒'} ${r.name}` })) } };
    spec.register_id = x[k('reg')];
    spec.label = `登記${(env.registers || []).find((r) => r.id === spec.register_id)?.name || ''}`.slice(0, 20);
    return { spec };
  }
  const verb = TASK_KINDS[type].verb;
  if (!(k('who') in x)) return { q: { key: k('who'), type: 'people', ask: type === 'NOTIFY' ? '要通知誰？' : `由誰${verb}？`, special: specialSlots(type, d), hint: type === 'APPROVE' ? '選好幾位：之後再問是一位接一位、其中一位就好、還是輪流。' : '' } };
  spec.slots = x[k('who')] || [];
  if (spec.slots.length > 1 && type !== 'NOTIFY') {
    if (!(k('mode') in x)) return { q: { key: k('mode'), type: 'choice', ask: '好幾位的話怎麼分？', options: Object.entries(modesOf(type)).map(([v, m]) => ({ v, label: m.label, sub: m.desc })) } };
    spec.mode = x[k('mode')];
  }
  if (type === 'NOTIFY') {
    if (!(k('text') in x)) return { q: { key: k('text'), type: 'text', ask: '通知的話要寫什麼？', hint: '可以放 {申請人}、{下週三}、欄位名稱（例：{開始日期}）。', max: NOTIFY_TEXT_MAX, none: { label: '不用，照預設', v: '' } } };
    spec.text = x[k('text')];
  }
  if (!(k('label') in x)) {
    const sug = { APPROVE: ['主管審核', '人事審核', '會計審核', '主任核定'], EXECUTE: ['承辦處理', '採購', '發放', '安排'], CONFIRM: ['確認收到', '確認完成'], NOTIFY: ['通知申請人', '通知主管', '知會人事'] }[type] || [];
    return { q: { key: k('label'), type: 'text', ask: '這一步叫什麼名字？', max: 20, suggest: sug.filter((s) => !allLabels(d).includes(s)) } };
  }
  spec.label = x[k('label')];
  if ((type === 'EXECUTE' || type === 'CONFIRM') && !(k('action') in x)) {
    return { q: { key: k('action'), type: 'text', ask: '辦好要按什麼？', max: 10, suggest: type === 'CONFIRM' ? ['已收到', '確認沒問題'] : ['完成', '已發放', '已安排', '已修好'] } };
  }
  spec.action = x[k('action')];
  return { spec };
}

/* ---------- ⏰ 期限：好幾段 ---------- */
function askTimeout(d, x, t, si) {
  const levels = [];
  const fillers = (d.stages || []).slice(0, si).flatMap((s) => s.tasks).filter((e) => FILL_TYPES.includes(e.type));
  if (t.timeout && !('keep' in x)) return { q: { key: 'keep', type: 'choice', ask: `現在是：${timeoutShort(t.timeout, t.type)}。要怎麼改？`, options: [{ v: 'new', label: '⏰ 重新設定' }, { v: 'off', label: '✕ 不要期限' }] } };
  if (x.keep === 'off') return { levels: [] };
  if (fillers.length && !('setBy' in x)) {
    return { q: { key: 'setBy', type: 'choice', ask: '期限誰定？', options: [{ v: '', label: '📌 固定的（每張單都一樣）' }, ...fillers.map((e) => ({ v: e.id, label: `✏️ 由${taskName(e)}的人每張單自己定`, sub: '下面設的當預設' }))] } };
  }
  for (let n = 0; n < TIMEOUT_MAX_LEVELS; n++) {
    const p = `l${n}`;
    const prev = levels[n - 1];
    if (!(`${p}unit` in x)) return { q: { key: `${p}unit`, type: 'choice', ask: n ? '再過多久？用天還是小時算？' : '多久沒處理算逾時？先選用天還是小時算', hint: n ? '每一段都從輪到這一步開始算，要比前一段晚。' : '', options: [{ v: 'day', label: '📅 天' }, { v: 'hour', label: '🕒 小時' }] } };
    const unit = x[`${p}unit`] === 'hour' ? 'hour' : 'day';
    if (!(`${p}after` in x)) {
      const min = prev ? Math.floor((prev.unit === 'hour' ? prev.after : prev.after * 24) / (unit === 'hour' ? 1 : 24)) + 1 : 1;
      return { q: { key: `${p}after`, type: 'number', ask: `${n ? '再' : ''}幾${unit === 'hour' ? '小時' : '天'}？`, min, max: TIMEOUT_MAX[unit], unit: unit === 'hour' ? '小時' : '天', suggest: unit === 'hour' ? [4, 8, 24, 48].filter((v) => v >= min) : [1, 2, 3, 7].filter((v) => v >= min) } };
    }
    const level = { after: Math.round(Number(x[`${p}after`])), unit };
    if (!(`${p}act` in x)) {
      return { q: { key: `${p}act`, type: 'choice', ask: '到了怎麼辦？', options: Object.entries(TIMEOUT_ACTIONS).filter(([, a]) => a.types.includes(t.type)).map(([v, a]) => ({ v, label: a.label, sub: TIMEOUT_ENDS.includes(v) ? '這一步就結束了（放在最後一段）' : '' })) } };
    }
    level.action = x[`${p}act`];
    if (level.action === 'reassign') {
      if (!(`${p}dep` in x)) return { q: { key: `${p}dep`, type: 'choice', ask: '先轉給他的職務代理人嗎？', options: [{ v: 'yes', label: '🧑‍🤝‍🧑 先給代理人（沒有代理人再給下面選的）' }, { v: 'no', label: '直接轉給我選的人' }] } };
      level.deputy = x[`${p}dep`] === 'yes';
    }
    if (level.action === 'notify' || level.action === 'reassign') {
      if (!(`${p}to` in x)) return { q: { key: `${p}to`, type: 'people', ask: level.action === 'notify' ? '通知誰？' : level.deputy ? '沒有代理人的話轉給誰？' : '轉給誰？', special: specialSlots('timeout'), none: level.deputy ? { label: '不用（只給代理人）', v: [] } : null } };
      level.targets = x[`${p}to`] || [];
    }
    if (['remind', 'notify', 'reassign'].includes(level.action)) {
      if (!(`${p}text` in x) && !x._done) return { q: { key: `${p}text`, type: 'text', ask: '通知要怎麼說？', hint: '可以放 {申請人}、欄位名稱（例：{開始日期}）、{下週三}；後面會自動接上這張單的摘要。', max: TIMEOUT_TEXT_MAX, none: { label: '用系統的說法', v: '' } } };
      if (str(x[`${p}text`])) level.text = str(x[`${p}text`]).slice(0, TIMEOUT_TEXT_MAX);
    }
    levels.push(level);
    if (TIMEOUT_ENDS.includes(level.action) || n + 1 >= TIMEOUT_MAX_LEVELS) break;
    if (!(`${p}more` in x)) return { q: { key: `${p}more`, type: 'choice', ask: '之後還沒處理，還要再一段嗎？', hint: '例：3 天提醒 → 7 天通知主管 → 14 天自動駁回。', options: [{ v: 'done', label: '✓ 好了，就這樣' }, { v: 'more', label: '➕ 再一段' }] } };
    if (x[`${p}more`] !== 'more') break;
  }
  return { levels, setBy: x.setBy || '' };
}

/* ---------- 🧮 自動計算：一段一段問（照講的順序算） ---------- */
function askFormula(d, x, before) {
  const nums = before.filter((f) => CALC_SOURCE_TYPES.includes(f.type));
  const opt = (f) => ({ v: `{${f.key}}`, label: `${f.type === 'calc' ? '🧮' : f.type === 'itemlist' ? '🧺' : '🔢'} ${f.label}` });
  if (!nums.length) return { error: '前面還沒有數字欄位（先加「🔢 數字」欄位）' };
  if (!('c0' in x)) return { q: { key: 'c0', type: 'choice', ask: '從哪一個數字開始算？', options: nums.map(opt) } };
  const formula = [x.c0];
  for (let n = 1; n < 10; n++) {
    if (!(`o${n}` in x)) return { q: { key: `o${n}`, type: 'choice', ask: n === 1 ? '接著要？' : `目前：${formulaText(d, formula)}。接著要？`, options: [...['+', '-', '*', '/'].map((v) => ({ v, label: `${CALC_OPS[v]} ${{ '+': '加', '-': '減', '*': '乘', '/': '除以' }[v]}` })), ...(n > 1 ? [{ v: 'done', label: '✓ 好了' }] : [])] } };
    const op = x[`o${n}`];
    if (op === 'done') break;
    if (!(`c${n}` in x)) return { q: { key: `c${n}`, type: 'choice', ask: `${CALC_OPS[op]} 什麼？`, options: [...nums.map(opt), { v: '#', label: '🔢 一個固定的數字' }] } };
    let tok = x[`c${n}`];
    if (tok === '#') {
      if (!(`k${n}` in x)) return { q: { key: `k${n}`, type: 'number', ask: '數字是多少？', min: 0, max: 1e9 } };
      tok = String(Number(x[`k${n}`]) || 0);
    }
    // 照講的順序算：前面有加減、接著乘除 → 前面先括起來
    if ((op === '*' || op === '/') && formula.some((tk) => tk === '+' || tk === '-')) formula.splice(0, formula.length, '(', ...formula, ')');
    formula.push(op, tok);
  }
  return { formula };
}
export const formulaText = (d, formula = []) => formula.map((tk) => (/^\{/.test(tk) ? fieldName(d, tk.slice(1, -1)).slice(1, -1) : CALC_OPS[tk] || tk)).join(' ');

/* ---------- 一種一種的改法 ---------- */
const yesNo = (key, ask, yes = '是', no = '否') => ({ key, type: 'choice', ask, options: [{ v: 'yes', label: yes }, { v: 'no', label: no }] });
const pickField = (d, key, ask, filter = () => true) => ({ key, type: 'choice', ask, options: (d.fields || []).filter(filter).map((f) => ({ v: f.key, label: `${OP_FIELD_TYPES[f.type]?.split(' ')[0] || '🔤'} ${f.label}${f.fill_at ? `（${taskName(findTask(d, f.fill_at)?.task)}時填）` : ''}` })) });

/**
 * 每一種改法：title（選單上）、next（還要問什麼；問完回 null）、apply（改草稿；回 false＝套不上）、done（改好怎麼說）
 *   next / apply 拿到 (d, x, env, at)：at＝findTask 找到的那一步（form／archive 是 null）
 */
export const OPS = {
  /* ===== 步驟 ===== */
  who: {
    title: (t) => (t?.type === 'NOTIFY' ? '👥 改通知誰' : t?.type === 'BATCH' ? '👥 另外要收到這批總表的人' : '👤 換人'),
    next: (d, x, env, at) => ('slots' in x ? null : at.task.type === 'BATCH'
      ? { key: 'slots', type: 'people', ask: '除了下一步的人，還有誰要收到這一批的總表？', special: specialSlots('BATCH', d), hint: '例：總務主任。他們也可以提早收單。', none: { label: '不用（只給下一步的人）', v: [] } }
      : { key: 'slots', type: 'people', ask: at.task.type === 'NOTIFY' ? '要通知誰？' : `${taskName(at.task)}要由誰${TASK_KINDS[at.task.type]?.verb || '處理'}？`, special: specialSlots(at.task.type, d), hint: '可以選好幾位（人、職稱、主管）。' }),
    apply(d, x, env, at) {
      if (at?.task.type === 'BATCH') { at.task.notify = [...(x.slots || [])]; return true; }
      if (!at || !(x.slots || []).length) return false;
      if (at.task.type === 'NOTIFY') at.task.targets = [...x.slots];
      else if (at.task.assignees) { at.task.assignees = [...x.slots]; if (at.task.type === 'APPROVE' && x.slots.length > 1 && at.task.mode === 'any' && !x.keepMode) at.task.mode = 'sequential'; }
      else return false;
      return true;
    },
    done: (d, x, env, at) => (at.task.type === 'BATCH' ? ((x.slots || []).length ? `這一批的總表另外給 ${env.who(x.slots)}` : '總表只給下一步的人') : `${taskName(at.task)}改由 ${env.who(x.slots)}`),
  },
  /** 📅 定時收單：改收單時間 */
  batch: {
    title: () => '📅 改收單時間',
    next: (d, x, env, at) => askSchedule(x, (s) => s, at.task.schedule).q || null,
    apply(d, x, env, at) {
      if (at?.task.type !== 'BATCH') return false;
      const r = askSchedule(x, (s) => s, at.task.schedule);
      if (!r.schedule) return false;
      at.task.schedule = r.schedule;
      return true;
    },
    done: (d, x, env, at) => `改成${scheduleText(at.task.schedule)} 收單`,
  },
  mode: {
    title: () => '🔁 好幾位時怎麼分（一位接一位／其中一位／輪流）',
    next: (d, x, env, at) => ('mode' in x ? null : { key: 'mode', type: 'choice', ask: `${taskName(at.task)}有好幾位的話怎麼分？`, options: Object.entries(modesOf(at.task.type)).map(([v, m]) => ({ v, label: m.label, sub: m.desc })) }),
    apply: (d, x, env, at) => { if (!at || !modesOf(at.task.type)[x.mode]) return false; at.task.mode = x.mode; return true; },
    done: (d, x, env, at) => `${taskName(at.task)}：${modesOf(at.task.type)[x.mode]?.label}`,
  },
  label: {
    title: () => '🏷️ 改名字',
    next: (d, x, env, at) => ('text' in x ? null : { key: 'text', type: 'text', ask: `${taskName(at.task)}要改叫什麼？`, max: 20, value: at.task.label }),
    apply: (d, x, env, at) => { const v = str(x.text).slice(0, 20); if (!at || !v) return false; at.task.label = v; return true; },
    done: (d, x) => `改叫「${str(x.text).slice(0, 20)}」`,
  },
  text: {
    title: (t) => (t?.type === 'NOTIFY' ? '💬 改通知的話' : t?.type === 'REJECT' ? '💬 改告訴申請人的原因' : '🔘 改按鈕文字、通知的話'),
    next(d, x, env, at) {
      const keys = TEXT_KEYS[at.task.type] || {};
      if (!('key' in x)) {
        const list = Object.entries(keys);
        if (list.length === 1) x.key = list[0][0];
        else return { key: 'key', type: 'choice', ask: '要改哪一個？', options: list.map(([v, label]) => ({ v, label, sub: at.task[v] ? `現在：「${at.task[v]}」` : '' })) };
      }
      if (!('text' in x)) {
        const short = SHORT_TEXT.includes(x.key);
        return { key: 'text', type: 'text', ask: `${keys[x.key] || '文字'}要寫什麼？`, max: short ? 10 : NOTIFY_TEXT_MAX, hint: short ? '最多 10 個字。' : '可以放 {申請人}、{下週三}、欄位名稱（例：{開始日期}）。', value: at.task[x.key] || '', none: { label: '↩ 用預設的', v: '' } };
      }
      return null;
    },
    apply(d, x, env, at) {
      if (!at || !(TEXT_KEYS[at.task.type] || {})[x.key]) return false;
      const v = str(x.text).slice(0, SHORT_TEXT.includes(x.key) ? 10 : NOTIFY_TEXT_MAX);
      if (v) at.task[x.key] = v; else if (x.key === 'action_text') at.task[x.key] = at.task.type === 'CONFIRM' ? '確認沒問題' : '完成'; else delete at.task[x.key];
      return true;
    },
    done: (d, x, env, at) => (str(x.text) ? `${(TEXT_KEYS[at.task.type] || {})[x.key]}改成「${str(x.text)}」` : `${(TEXT_KEYS[at.task.type] || {})[x.key]}用預設的`),
  },
  note: {
    title: () => '📝 辦好一定要寫說明',
    next: (d, x) => ('on' in x ? null : yesNo('on', '辦好的時候一定要寫說明嗎？', '✓ 一定要寫', '不用')),
    apply: (d, x, env, at) => { if (at?.task.type !== 'EXECUTE') return false; at.task.require_note = x.on === 'yes'; return true; },
    done: (d, x) => (x.on === 'yes' ? '辦好一定要寫說明' : '辦好不用寫說明'),
  },
  fill: {
    title: () => '✏️ 這一步要填的資料',
    next(d, x, env, at) {
      const mine = (d.fields || []).filter((f) => f.fill_at === at.task.id);
      if (mine.length && !('act' in x)) return { key: 'act', type: 'choice', ask: `${taskName(at.task)}現在要填：${mine.map((f) => f.label).join('、')}。要怎麼改？`, options: [{ v: 'add', label: '➕ 再加一個' }, ...mine.map((f) => ({ v: `drop:${f.key}`, label: `🗑 拿掉「${f.label}」` }))] };
      if (String(x.act || '').startsWith('drop:')) return null;
      if (!('label' in x)) return { key: 'label', type: 'text', ask: '要填什麼？（欄位名稱）', max: 20, suggest: ['處理結果', '預計完成日', '可提供時間', '審核意見', '金額'].filter((s) => !(d.fields || []).some((f) => f.label === s)) };
      if (!('type' in x)) return { key: 'type', type: 'choice', ask: `「${x.label}」是哪一種？`, options: Object.entries(OP_FIELD_TYPES).filter(([v]) => !['calc', 'itemlist'].includes(v)).map(([v, label]) => ({ v, label })) };
      if (x.type === 'select' && !('options' in x)) return { key: 'options', type: 'text', ask: '有哪些選項？（用、或逗號隔開）', max: 300 };
      if (!('req' in x)) return yesNo('req', '一定要填嗎？', '✓ 一定要填', '可以不填');
      return null;
    },
    apply(d, x, env, at) {
      if (!at || !FILL_TYPES.includes(at.task.type)) return false;
      if (String(x.act || '').startsWith('drop:')) {
        const key = x.act.slice(5);
        if (!(d.fields || []).some((f) => f.key === key && f.fill_at === at.task.id)) return false;
        d.fields = d.fields.filter((f) => f.key !== key);
        dropFieldRules(d, key);
        return true;
      }
      if (!str(x.label)) return false;
      d.fields.push({ ...newField(x, d, x.fk), fill_at: at.task.id });
      return true;
    },
    done: (d, x, env, at) => (String(x.act || '').startsWith('drop:') ? `${taskName(at.task)}不用填那一欄了` : `${taskName(at.task)}時要填「${str(x.label)}」`),
  },
  when: {
    title: () => '🔀 只在某些情況才需要這一步',
    next(d, x, env, at) {
      const cur = at.stage.tasks.length > 1 ? at.task.when : at.stage.when;
      if (at.task.type === 'REJECT') { const r = askRules(d, x, ruleSources(d, at.si), env, { first: '什麼情況要駁回？' }); return r.q || null; }
      if ((cur || []).length && !('keep' in x)) return { key: 'keep', type: 'choice', ask: `現在是：只在${describeWhen(cur, d.fields, env.unitName, allTasksOf(d))}時。要怎麼改？`, options: [{ v: 'new', label: '🔀 重新設定條件' }, { v: 'off', label: '✕ 每張都要（不看條件）' }] };
      if (x.keep === 'off') return null;
      const r = askRules(d, x, ruleSources(d, at.si), env, { first: `什麼情況才要${taskName(at.task)}？` });
      if (r.q) return r.q;
      if (!('else' in x)) return { key: 'else', type: 'choice', ask: '不符合的時候呢？', options: [{ v: 'skip', label: '⏭ 跳過這一步，直接往下' }, { v: 'task', label: '↪ 改做別的（例：改給別人審）' }, { v: 'reject', label: '🚫 不符合就駁回' }] };
      if (x.else === 'task') { const t = askTask(d, x, env, { si: at.si, ask: '不符合的時候改做什麼？', types: ['APPROVE', 'EXECUTE', 'CONFIRM', 'NOTIFY', 'REGISTER', 'SUBFLOW'] }); if (t.q) return t.q; }
      if (x.else === 'reject' && !('ntext' in x)) return { key: 'ntext', type: 'text', ask: '要告訴申請人什麼原因？', max: NOTIFY_TEXT_MAX, none: { label: '不用，照條件寫', v: '' } };
      return null;
    },
    apply(d, x, env, at) {
      if (!at) return false;
      const many = at.stage.tasks.length > 1;
      if (x.keep === 'off') { if (many) delete at.task.when; else { delete at.stage.when; delete at.stage.else; } return true; }
      const { rules = [] } = askRules(d, x, ruleSources(d, at.si), env);
      if (!rules.length) return false;
      if (many) { at.task.when = rules; delete at.task.otherwise; } else at.stage.when = rules;
      if (at.task.type === 'REJECT') return true;
      if (x.else === 'task' || x.else === 'reject') {
        const spec = x.else === 'reject' ? { type: 'REJECT', text: x.ntext } : askTask(d, x, env, { si: at.si }).spec;
        if (!spec) return false;
        const nt = newTask(d, spec, x.id);
        if (spec.type !== 'REJECT') nt.label = freeLabel(allLabels(d), nt.label);
        if (many) { nt.otherwise = true; at.stage.tasks.push(nt); delete at.stage.branch_else; } else {
          delete at.stage.else;
          let k = at.si + 1;
          while (d.stages[k]?.otherwise) k++;
          d.stages.splice(k, 0, { otherwise: true, tasks: [nt] });
        }
      } else if (many) at.stage.branch_else = 'skip'; else at.stage.else = 'skip';
      return true;
    },
    done: (d, x, env, at) => (x.keep === 'off' ? `${taskName(at.task)}每張都要` : `${taskName(at.task)}只在條件符合時才要${{ task: '；不符合改做別的', reject: '；不符合就駁回' }[x.else] || '；不符合就跳過'}`),
  },
  branch: {
    title: () => '🔀 分成好幾條路（依情況給不同的人）',
    next(d, x, env, at) {
      const r = askRules(d, x, ruleSources(d, at.si), env, { first: '什麼情況要走另一條路？（例：假別是病假）' });
      if (r.q) return r.q;
      const t = askTask(d, x, env, { si: at.si, ask: '那條路要做什麼？', types: ['APPROVE', 'EXECUTE', 'CONFIRM', 'NOTIFY', 'REGISTER', 'SUBFLOW'] });
      if (t.q) return t.q;
      if (!at.task.when?.length && !at.task.otherwise && !('keep' in x)) {
        return { key: 'keep', type: 'choice', ask: `原本的${taskName(at.task)}呢？`, options: [{ v: 'else', label: `↪ 其他情況才走${taskName(at.task)}（只走一條）`, sub: '例：病假給人事審，其他假別給主任審' }, { v: 'always', label: `🤝 ${taskName(at.task)}照常也要做`, sub: '符合時兩個同時進行' }] };
      }
      return null;
    },
    apply(d, x, env, at) {
      if (!at) return false;
      const { rules = [] } = askRules(d, x, ruleSources(d, at.si), env);
      const { spec } = askTask(d, x, env, { si: at.si });
      if (!rules.length || !spec) return false;
      const nt = { ...newTask(d, spec, x.id), when: rules };
      at.stage.tasks.push(nt);
      if (x.keep === 'else' && !at.task.when?.length) { at.task.otherwise = true; delete at.stage.branch_else; } else if (!at.stage.tasks.some((t) => t.otherwise)) at.stage.branch_else = 'skip';
      return true;
    },
    done: (d, x, env, at) => `分出一條新的路（${x.keep === 'else' ? `其他情況走${taskName(at.task)}` : `${taskName(at.task)}照常`}）`,
  },
  add: {
    title: (t, x) => ({ after: '➕ 後面再加一步', before: '➕ 前面加一步', parallel: '🤝 同時再加一步（一起進行）' }[x?.where] || '➕ 加一步'),
    next(d, x, env, at) {
      if (!('where' in x)) return { key: 'where', type: 'choice', ask: '加在哪裡？', options: [{ v: 'after', label: '⬇ 後面' }, { v: 'before', label: '⬆ 前面' }, ...(at ? [{ v: 'parallel', label: '🤝 同時（一起進行，都做完才往下）' }] : [])] };
      const si = x.where === 'parallel' ? at.si : x.where === 'after' ? (at ? at.si + 1 : 0) : at ? at.si : (d.stages || []).length;
      const t = askTask(d, x, env, { si, ask: '要加哪一種？' });
      return t.q || null;
    },
    apply(d, x, env, at) {
      const si = x.where === 'parallel' ? at?.si : x.where === 'after' ? (at ? at.si + 1 : 0) : at ? at.si : (d.stages || []).length;
      const { spec } = askTask(d, x, env, { si: si ?? 0 });
      if (!spec || (x.where === 'parallel' && !at)) return false;
      const nt = newTask(d, spec, x.id);
      if (spec.type !== 'REJECT') nt.label = freeLabel(allLabels(d), nt.label);
      const stage = { tasks: [nt] };
      if (spec.type === 'REJECT') { if (!spec.rules?.length) return false; if (x.where === 'parallel') nt.when = spec.rules; else stage.when = spec.rules; }
      if (x.where === 'parallel') { at.stage.tasks.push(nt); if (nt.when) at.stage.branch_else = 'skip'; return true; }
      let pos;
      if (x.t === 'form') pos = leadChecks(d);
      else if (x.t === 'archive' || !at) pos = d.stages.length;
      else if (x.where === 'after') { pos = at.si + 1; while (d.stages[pos]?.otherwise) pos++; } else pos = branchStart(d.stages, at.si);
      d.stages.splice(pos, 0, stage);
      if (spec.type === 'BATCH' && spec.pickup) { const pt = pickupTask(nt, `${x.id}p`); pt.label = freeLabel(allLabels(d), pt.label); d.stages.splice(pos + 1, 0, { tasks: [pt] }); } // 📅 收單後通知來領
      return true;
    },
    done: (d, x) => (x.ntype === 'BATCH' ? `加了一步：📅 定時收單${x.npick === 'yes' ? '，後面接「通知來領」' : ''}`
      : `加了一步：${TASK_KINDS[x.ntype]?.icon || ''}${x.nlabel ? `「${x.nlabel}」` : TASK_KINDS[x.ntype]?.name || ''}`),
  },
  insert: {
    title: (t, x) => ({ after: '📐 後面插入一整段（從模板或別的流程）', before: '📐 前面插入一整段（從模板或別的流程）' }[x?.where] || '📐 插入一整段（從模板或別的流程）'),
    next(d, x, env, at) {
      const groups = [
        { icon: '📐', label: '模板', items: (env.tplList || []).map((t) => ({ v: t.v, label: t.label, sub: t.sub })) },
        { icon: '📝', label: '別的流程（照它的樣子）', items: (env.flowList || []).map((t) => ({ v: t.v, label: t.label, sub: t.sub })) },
      ].filter((g) => g.items.length);
      if (!('src' in x)) return { key: 'src', type: 'choice', ask: '要插入哪一段？', hint: '整段的步驟插進來，欄位加在表單後面（一樣的欄位不重複加）；插進來之後每一格都可以再點來改。', groups };
      if (!('where' in x) && at) return { key: 'where', type: 'choice', ask: '插在哪裡？', options: [{ v: 'after', label: '⬇ 這一步後面' }, { v: 'before', label: '⬆ 這一步前面' }] };
      return null;
    },
    apply(d, x, env, at) {
      const src = [...(env.tplList || []), ...(env.flowList || [])].find((t) => t.v === x.src);
      if (!src?.flow) return false;
      let pos;
      if (x.t === 'form') pos = leadChecks(d);
      else if (x.t === 'archive' || !at) pos = d.stages.length;
      else if (x.where === 'before') pos = branchStart(d.stages, at.si);
      else { pos = at.si + 1; while (d.stages[pos]?.otherwise) pos++; }
      let n = 0;
      let m = 0;
      // 代碼固定（同一個回答＝同一個代碼）：改前面的回答重組時還對得上
      const { draft: nd, added } = insertTemplate(d, src, pos, { makeId: () => `${x.id}i${++n}`, makeKey: () => `${x.fk}i${++m}` });
      if (!added.stages && !added.fields) return false;
      // 原本的步驟留原來的（流程圖上點得到），只把新的插進去
      const old = new Set(d.stages.flatMap((s) => s.tasks.map((t) => t.id)));
      let k = 0;
      d.stages = nd.stages.map((s) => ((s.tasks || []).length && s.tasks.every((t) => !old.has(t.id)) ? s : d.stages[k++]));
      d.fields.push(...nd.fields.slice(d.fields.length));
      for (const key of ['inventory', 'quota', 'conflict', 'summary_fields']) if (nd[key] !== undefined) d[key] = nd[key];
      return true;
    },
    done: (d, x, env) => {
      const src = [...(env.tplList || []), ...(env.flowList || [])].find((t) => t.v === x.src);
      return `插入了「${src?.name || ''}」`;
    },
  },
  onReject: {
    title: () => '↪ 被駁回時改走別的路（例：改給上一層複審）',
    next(d, x, env, at) { const t = askTask(d, x, env, { si: at.si + 1, ask: `${taskName(at.task)}駁回的時候改做什麼？`, types: ['APPROVE', 'EXECUTE', 'NOTIFY', 'REGISTER', 'SUBFLOW'] }); return t.q || null; },
    apply(d, x, env, at) {
      if (at?.task.type !== 'APPROVE') return false;
      const { spec } = askTask(d, x, env, { si: at.si + 1 });
      if (!spec) return false;
      const nt = newTask(d, spec, x.id);
      nt.label = freeLabel(allLabels(d), nt.label);
      let pos = at.si + 1;
      while (d.stages[pos]?.otherwise) pos++;
      d.stages.splice(pos, 0, { when: [{ field: TASK_PREFIX + at.task.id, op: 'rejected' }], else: 'skip', tasks: [nt] });
      return true;
    },
    done: (d, x, env, at) => `${taskName(at.task)}駁回時改走「${x.nlabel || TASK_KINDS[x.ntype]?.name || ''}」，其他照常`,
  },
  sub: {
    title: () => '🧩 換開哪一個業務、要不要等、帶什麼資料過去',
    next(d, x, env, at) {
      const flows = subflowChoices(d, env);
      if (!('what' in x)) return { key: 'what', type: 'choice', ask: `${taskName(at.task)}要改什麼？`, options: [{ v: 'wf', label: '🧩 換開別的業務' }, { v: 'wait', label: '⏳ 要不要等那張辦完' }, { v: 'map', label: '📋 帶什麼資料過去' }] };
      if (x.what === 'wf' && !('wf' in x)) return { key: 'wf', type: 'choice', ask: '改開哪一個業務的單？', options: flows.map((f) => ({ v: f.id, label: f.label, sub: f.sub })) };
      if (x.what === 'wait' && !('wait' in x)) return { key: 'wait', type: 'choice', ask: '開了之後呢？', options: [{ v: 'wait', label: '⏳ 等那張辦完才往下' }, { v: 'go', label: '➡ 開了就往下（不管那張）' }] };
      if (x.what === 'map') {
        const f = flows.find((w) => w.id === at.task.workflow_id);
        if (!f) return null;
        if (!('col' in x)) return { key: 'col', type: 'choice', ask: `「${f.name}」哪一欄要改？`, options: subflowTargets(f.fields).map((cf) => { const v = at.task.field_map?.[cf.key]; return { v: cf.key, label: `${cf.label}${cf.required ? '＊' : ''}`, sub: v ? `現在：${SUBFLOW_SPECIAL[v] || (d.fields || []).find((pf) => pf.key === v)?.label || v}` : '現在：不帶' }; }) };
        if (!('from' in x)) return { key: 'from', type: 'choice', ask: '帶這張單的什麼過去？', options: [...(d.fields || []).map((pf) => ({ v: pf.key, label: `「${pf.label}」` })), { v: '@id', label: `🔢 ${SUBFLOW_SPECIAL['@id']}` }, { v: '@applicant', label: `🙋 ${SUBFLOW_SPECIAL['@applicant']}` }, { v: '-', label: '不帶' }] };
      }
      return null;
    },
    apply(d, x, env, at) {
      const t = at?.task;
      if (t?.type !== 'SUBFLOW') return false;
      if (x.what === 'wait') { t.wait = x.wait !== 'go'; return true; }
      if (x.what === 'wf') {
        const f = subflowChoices(d, env).find((w) => w.id === x.wf);
        if (!f) return false;
        Object.assign(t, { workflow_id: f.id, field_map: autoMapSubflow(d.fields || [], f.fields) });
        return true;
      }
      if (x.what === 'map') {
        t.field_map = { ...(t.field_map || {}) };
        if (x.from === '-') delete t.field_map[x.col]; else t.field_map[x.col] = x.from;
        return true;
      }
      return false;
    },
    done: (d, x, env, at) => ({ wf: '換了要開的業務（名稱一樣的欄位先對好）', wait: x.wait === 'go' ? '開了就往下' : '等那張辦完才往下', map: '改好帶過去的資料' }[x.what] || '改好了'),
  },
  canFail: {
    title: (t) => (t?.can_fail ? '🚧「無法處理」：改按鈕、改走別的路、或拿掉' : '🚧 沒辦法處理時（例：零件停產）：可以按「無法處理」、改走別條路'),
    next(d, x, env, at) {
      if (!('on' in x)) {
        return { key: 'on', type: 'choice', ask: `${taskName(at.task)}沒辦法處理的時候呢？`, hint: '按「無法處理」要寫原因，申請人會看到。', options: [
          { v: 'end', label: '🚧 可以按「無法處理」：這張單就結束' },
          { v: 'task', label: '↪ 可以按「無法處理」：改走別的路（例：改請外包、通知申請人改買）' },
          ...(at.task.can_fail ? [{ v: 'off', label: '✕ 不要這個按鈕' }] : []),
        ] };
      }
      if (x.on === 'off') return null;
      if (!('text' in x)) return { key: 'text', type: 'text', ask: '按鈕要叫什麼？', max: 10, suggest: [], none: { label: '就叫「無法處理」', v: '' } };
      if (x.on === 'task') { const t = askTask(d, x, env, { si: at.si + 1, ask: '無法處理的時候改做什麼？', types: ['APPROVE', 'EXECUTE', 'CONFIRM', 'NOTIFY', 'REGISTER', 'SUBFLOW'] }); if (t.q) return t.q; }
      return null;
    },
    apply(d, x, env, at) {
      if (at?.task.type !== 'EXECUTE') return false;
      const t = at.task;
      if (x.on === 'off') {
        delete t.can_fail; delete t.fail_text;
        dropRulesWhere(d, (r) => r.field === TASK_PREFIX + t.id && r.op === 'failed');
        return true;
      }
      const spec = x.on === 'task' ? askTask(d, x, env, { si: at.si + 1 }).spec : null;
      if (x.on === 'task' && !spec) return false;
      t.can_fail = true;
      if (str(x.text)) t.fail_text = str(x.text).slice(0, 10); else delete t.fail_text;
      if (!spec) return true;
      const nt = newTask(d, spec, x.id);
      nt.label = freeLabel(allLabels(d), nt.label);
      let pos = at.si + 1;
      while (d.stages[pos]?.otherwise) pos++;
      d.stages.splice(pos, 0, { when: [{ field: TASK_PREFIX + t.id, op: 'failed' }], else: 'skip', tasks: [nt] });
      return true;
    },
    done: (d, x, env, at) => (x.on === 'off' ? `${taskName(at.task)}不能按「無法處理」了` : x.on === 'task' ? `${taskName(at.task)}無法處理時改走「${x.nlabel || TASK_KINDS[x.ntype]?.name || ''}」` : `${taskName(at.task)}可以按「${str(x.text) || '無法處理'}」（按了就結束）`),
  },
  rejectAfter: {
    title: () => '🚫 這一步之後檢查：符合就駁回',
    next(d, x, env, at) {
      const r = askRules(d, x, ruleSources(d, at.si + 1), env, { first: `${taskName(at.task)}之後，什麼情況要駁回？` });
      if (r.q) return r.q;
      if (!('text' in x)) return { key: 'text', type: 'text', ask: '要告訴申請人什麼原因？', max: NOTIFY_TEXT_MAX, none: { label: '不用，照條件寫', v: '' } };
      return null;
    },
    apply(d, x, env, at) {
      if (!at) return false;
      const { rules = [] } = askRules(d, x, ruleSources(d, at.si + 1), env);
      if (!rules.length) return false;
      let pos = at.si + 1;
      while (d.stages[pos]?.otherwise) pos++;
      d.stages.splice(pos, 0, { when: rules, tasks: [makeTask({ type: 'REJECT', text: x.text }, x.id)] });
      return true;
    },
    done: () => '加了：符合條件就駁回',
  },
  timeout: {
    title: () => '⏰ 期限（可以好幾段：提醒 → 通知主管 → 自動駁回）',
    next(d, x, env, at) { const r = askTimeout(d, x, at.task, at.si); return r.q || null; },
    apply(d, x, env, at) {
      if (!at || !FILL_TYPES.includes(at.task.type)) return false;
      const { levels = [], setBy = '' } = askTimeout(d, x, at.task, at.si);
      if (!levels.length) { delete at.task.timeout; return true; }
      const clean = levels.map((l) => ({ after: l.after, unit: l.unit, action: l.action, ...(l.action === 'reassign' ? { deputy: !!l.deputy, targets: l.targets || [] } : l.action === 'notify' ? { targets: l.targets || [] } : {}) }));
      at.task.timeout = { ...clean[0], ...(clean.length > 1 ? { then: clean.slice(1) } : {}), ...(setBy ? { set_by: setBy } : {}) };
      return true;
    },
    done: (d, x, env, at) => (x.keep === 'off' ? `${taskName(at.task)}不設期限` : `${taskName(at.task)}：${at.task.timeout ? timeoutShort(at.task.timeout, at.task.type) : '期限'}`),
  },
  move: {
    title: () => '↕ 移到前面／後面',
    next: (d, x) => ('dir' in x ? null : { key: 'dir', type: 'choice', ask: '往哪裡移？', options: [{ v: -1, label: '⬆ 往前一格' }, { v: 1, label: '⬇ 往後一格' }] }),
    apply(d, x, env, at) {
      if (!at) return false;
      const dir = Number(x.dir) < 0 ? -1 : 1;
      if (at.stage.tasks.length > 1) { // 同時進行的其中一步：拉出來自己一格
        at.stage.tasks.splice(at.ti, 1);
        delete at.task.when; delete at.task.otherwise;
        d.stages.splice(dir < 0 ? at.si : at.si + 1, 0, { tasks: [at.task] });
        return true;
      }
      const j = at.si + dir;
      if (j < 0 || j >= d.stages.length) return false;
      [d.stages[at.si], d.stages[j]] = [d.stages[j], d.stages[at.si]];
      return true;
    },
    done: (d, x, env, at) => `${taskName(at.task)}${Number(x.dir) < 0 ? '往前' : '往後'}移了一格`,
  },
  drop: {
    title: () => '🗑 不要這一步',
    next: () => null,
    apply(d, x, env, at) {
      if (!at) return false;
      at.stage.tasks.splice(at.ti, 1);
      if (!at.stage.tasks.length) d.stages.splice(at.si, 1);
      d.fields = (d.fields || []).filter((f) => f.fill_at !== at.task.id); // 這一步要填的也一起拿掉
      dropTaskRules(d, at.task.id);
      return true;
    },
    done: (d, x, env, at) => `拿掉${taskName(at.task)}`,
  },
  deduct: {
    title: (t, x, d) => (d?.inventory?.direction === 'in' ? '📦 這一步辦好時入庫' : '📦 這一步辦好時扣庫存'),
    next: () => null,
    apply: (d, x, env, at) => { if (!at || !d.inventory?.enabled || !FILL_TYPES.includes(at.task.type)) return false; d.inventory.deduct_task_id = at.task.id; return true; },
    done: (d, x, env, at) => `${taskName(at.task)}辦好時${d.inventory?.direction === 'in' ? '入庫' : '扣庫存'}`,
  },
  wait: {
    title: () => '⏳ 等某個日期過了才請他按',
    next(d, x) {
      if ('field' in x) return null;
      const q = pickField(d, 'field', '等哪一個日期過了？', (f) => f.type === 'date' && !f.fill_at);
      return { ...q, options: [...q.options, { v: '', label: '✕ 不用等' }] };
    },
    apply: (d, x, env, at) => { if (at?.task.type !== 'CONFIRM') return false; if (x.field) at.task.wait_field = x.field; else delete at.task.wait_field; return true; },
    done: (d, x) => (x.field ? `${fieldName(d, x.field)}過了才請他按` : '不用等日期'),
  },
  problem: {
    title: () => '📣 回報有問題時還要通知誰',
    next: (d, x) => ('slots' in x ? null : { key: 'slots', type: 'people', ask: '回報有問題時，還要通知誰？', hint: '前一步經手的人一定會收到。', special: specialSlots('CONFIRM', d), none: { label: '不用另外通知', v: [] } }),
    apply: (d, x, env, at) => { if (at?.task.type !== 'CONFIRM') return false; at.task.problem_notify = [...(x.slots || [])]; return true; },
    done: (d, x, env) => ((x.slots || []).length ? `有問題時也通知 ${env.who(x.slots)}` : '有問題只通知前一步經手的人'),
  },
  reply: {
    title: () => '📝 通知完要對方回覆（例：倉庫回填可提供時間）',
    next: (d, x) => ('label' in x ? null : { key: 'label', type: 'text', ask: '要對方回填什麼？', max: 20, suggest: ['可提供時間', '回覆內容', '可配合日期'] }),
    apply(d, x, env, at) {
      if (at?.task.type !== 'NOTIFY') return false;
      const t = at.task;
      const fieldLabel = freeLabel((d.fields || []).map((f) => f.label), str(x.label) || '可提供時間');
      // 「通知倉庫」→「倉庫回覆」
      const who = String(t.label || '').replace(/^通知/, '').trim();
      const label = freeLabel(allLabels(d).filter((l) => l !== t.label), who ? `${who.slice(0, 18)}回覆` : '回覆');
      Object.assign(t, { type: 'EXECUTE', label, assignees: [...(t.targets || [])], mode: 'any', action_text: '已回覆', require_note: false, notify_assignee: true, notify_text: `${t.notify_text || t.label}，請回覆${fieldLabel}`.slice(0, NOTIFY_TEXT_MAX) });
      delete t.targets;
      d.fields.push({ ...newField({ label: fieldLabel, type: 'text', req: 'yes' }, d, x.fk), fill_at: t.id });
      return true;
    },
    done: (d, x, env, at) => `改成要回覆：按「已回覆」時填「${str(x.label) || '可提供時間'}」`,
  },
  ping: {
    title: (t) => (t?.notify_assignee === false ? '🔔 輪到時要通知他' : '🔕 輪到時不用通知他'),
    next: (d, x, env, at) => ('on' in x ? null : { key: 'on', type: 'choice', ask: `輪到「${at.task.label}」時，要通知負責的人嗎？`, options: [{ v: 'yes', label: '🔔 要通知' }, { v: 'no', label: '🔕 不用通知（他看待辦就知道）' }] }),
    apply(d, x, env, at) { if (!['APPROVE', 'EXECUTE', 'CONFIRM'].includes(at?.task.type)) return false; at.task.notify_assignee = x.on !== 'no'; return true; },
    done: (d, x) => (x.on === 'no' ? '輪到時不通知' : '輪到時會通知'),
  },
  need: {
    title: (t, p, d) => '🤝 同時的幾步：全部完成，還是其中幾個就好',
    next(d, x, env, at) {
      if ('n' in x) return null;
      const n = needCount(at.stage);
      const now = needText(at.stage) || '全部完成才往下';
      return { key: 'n', type: 'choice', ask: `${at.stage.tasks.filter((t) => NEED_TYPES.includes(t.type)).map((t) => `「${t.label}」`).join('、')}同時進行，要幾個完成才往下？（現在：${now}）`, hint: '其中幾個完成就往下時，剩下的自動收掉（不用做了）。',
        options: [{ v: 0, label: '✅ 全部完成才往下' }, { v: 1, label: '☝️ 其中一個完成就往下', sub: '例：主任或組長其中一位核准就好' }, ...Array.from({ length: n - 2 }, (_, k) => ({ v: k + 2, label: `${k + 2} 個完成就往下` }))] };
    },
    apply(d, x, env, at) {
      if (!at || needCount(at.stage) < 2) return false;
      const n = Number(x.n) || 0;
      if (n) at.stage.need = n; else delete at.stage.need;
      return !n || !!needOf(at.stage);
    },
    done: (d, x) => (Number(x.n) ? `${Number(x.n) === 1 ? '其中一個' : `${x.n} 個`}完成就往下` : '全部完成才往下'),
  },
  regMap: {
    title: () => '🔗 登記表的每一欄從哪裡帶入',
    next(d, x, env, at) {
      const { reg, map } = regTarget(d, x, env, at);
      if (!reg) return null;
      const opts = sourceOptions(d.fields || []).concat(sourceOptions(d.fields || [], 'file'));
      const auto = autoMap(reg, d.fields || []);
      const now = (f) => { const v = map[f.key]; if (v === '-') return '不帶入'; if (v) return opts.find((o) => o.v === v)?.label || v; return auto[f.key] ? `自動：${opts.find((o) => o.v === auto[f.key])?.label || ''}` : '不帶入'; };
      const cols = (reg.fields || []).filter((f) => f.type !== 'calc');
      if (!('col' in x)) return { key: 'col', type: 'choice', ask: `「${reg.name}」哪一欄要改？`, hint: '沒設定的會自動對應（名稱一樣、或像「申請人」「單號」這種）。', options: cols.map((f) => ({ v: f.key, label: `${f.label}${f.required ? '＊' : ''}`, sub: now(f) })) };
      const col = cols.find((f) => f.key === x.col);
      if (!col) return null;
      if (!('src' in x)) {
        return { key: 'src', type: 'choice', ask: `「${col.label}」從哪裡帶入？`, options: [
          ...(auto[col.key] ? [{ v: 'auto', label: `自動：${opts.find((o) => o.v === auto[col.key])?.label || ''}` }] : []),
          { v: '-', label: '（不帶入，之後人工補）' },
          ...sourceOptions(d.fields || [], col.type === 'file' ? 'file' : ''),
        ] };
      }
      return null;
    },
    apply(d, x, env, at) {
      const { reg, owner } = regTarget(d, x, env, at);
      if (!reg || !(reg.fields || []).some((f) => f.key === x.col)) return false;
      owner.register_map = { ...(owner.register_map || {}) };
      if (x.src === 'auto') delete owner.register_map[x.col]; else owner.register_map[x.col] = String(x.src || '-');
      return true;
    },
    done: (d, x, env, at) => {
      const { reg } = regTarget(d, x, env, at);
      const col = (reg?.fields || []).find((f) => f.key === x.col);
      const src = x.src === 'auto' ? '自動對應' : x.src === '-' ? '不帶入' : (sourceOptions(d.fields || []).concat(sourceOptions(d.fields || [], 'file')).find((o) => o.v === x.src)?.label || x.src);
      return `「${col?.label || ''}」：${src}`;
    },
  },
  register: {
    title: () => '📒 換登記表',
    next: (d, x, env) => ('reg' in x ? null : { key: 'reg', type: 'choice', ask: '登記到哪一個登記表？', options: (env.registers || []).map((r) => ({ v: r.id, label: `${r.icon || '📒'} ${r.name}` })) }),
    apply: (d, x, env, at) => { if (at?.task.type !== 'REGISTER' || !x.reg) return false; at.task.register_id = x.reg; at.task.register_map = {}; return true; },
    done: (d, x, env) => `改登記到「${(env.registers || []).find((r) => r.id === x.reg)?.name || ''}」`,
  },

  /* ===== 申請表 ===== */
  fieldAdd: {
    title: () => '➕ 加欄位（任何種類，含自動計算）',
    next(d, x) {
      if (!('label' in x)) return { key: 'label', type: 'text', ask: '欄位叫什麼？', max: 20 };
      if (!('type' in x)) return { key: 'type', type: 'choice', ask: `「${x.label}」是哪一種？`, options: Object.entries(OP_FIELD_TYPES).map(([v, label]) => ({ v, label })) };
      if (['select', 'itemlist'].includes(x.type) && !('options' in x)) return { key: 'options', type: 'text', ask: '有哪些選項？（用、或逗號隔開）', max: 600 };
      if (x.type === 'stepper') {
        if (!('min' in x)) return { key: 'min', type: 'number', ask: '最少可以填多少？', min: -1e9, max: 1e9, suggest: [0, 1] };
        if (!('max' in x)) return { key: 'max', type: 'number', ask: '最多可以填多少？', min: Number(x.min) || 0, max: 1e9, suggest: [99, 999, 100000] };
      }
      if (x.type === 'calc') {
        const f = askFormula(d, x, d.fields || []);
        if (f.error) return { key: 'calcErr', type: 'choice', ask: f.error, options: [{ v: 'x', label: '知道了' }] };
        if (f.q) return f.q;
        if (!('suffix' in x)) return { key: 'suffix', type: 'text', ask: '算出來的數字後面要加單位嗎？', max: 6, suggest: ['元', '天', '小時', '個'], none: { label: '不用', v: '' } };
        return null;
      }
      if (!('req' in x)) return yesNo('req', '一定要填嗎？', '✓ 一定要填', '可以不填');
      return null;
    },
    apply(d, x) {
      if (!str(x.label) || !OP_FIELD_TYPES[x.type] || x.calcErr) return false;
      const f = newField(x, d, x.fk);
      if (x.type === 'calc') { const { formula } = askFormula(d, x, d.fields || []); if (!formula) return false; Object.assign(f, { formula, decimals: 0, suffix: str(x.suffix).slice(0, 6), required: false }); }
      d.fields.push(f);
      return true;
    },
    done: (d, x) => `加了欄位「${str(x.label)}」（${OP_FIELD_TYPES[x.type]?.replace(/^\S+ /, '')}）`,
  },
  fieldEdit: {
    title: () => '✏️ 改欄位（名字、必填、選項、上下限、預設值、提示）',
    next(d, x) {
      if (!('field' in x)) return pickField(d, 'field', '改哪一個欄位？');
      const f = (d.fields || []).find((y) => y.key === x.field);
      if (!f) return null;
      if (!('what' in x)) {
        const opts = [{ v: 'label', label: '🏷️ 名字' }, ...(f.type === 'calc' ? [{ v: 'formula', label: '🧮 怎麼算' }] : [{ v: 'required', label: f.required ? '必填 → 改成可以不填' : '可以不填 → 改成必填' }])];
        if (['select', 'itemlist'].includes(f.type)) opts.push({ v: 'options', label: '🔽 選項' });
        if (f.type === 'stepper') opts.push({ v: 'min', label: `最少（現在 ${f.min ?? 0}）` }, { v: 'max', label: `最多（現在 ${f.max ?? 99}）` }, { v: 'default', label: `預設值（現在 ${f.default ?? f.min ?? 0}）` });
        if (['text', 'textarea', 'person', 'unit', 'phone'].includes(f.type)) opts.push({ v: 'placeholder', label: '💡 提示文字（框框裡淡淡的字）' });
        if (f.type === 'textarea') opts.push({ v: 'maxLength', label: `字數上限（現在 ${f.maxLength || 500}）` });
        if (f.type === 'file') opts.push({ v: 'maxFiles', label: `最多幾個檔案（現在 ${f.maxFiles || 5}）` });
        if (f.fill_at) opts.push({ v: 'fill_at', label: '📝 改成申請時就填' });
        const fillers = (d.stages || []).flatMap((s) => s.tasks).filter((t) => FILL_TYPES.includes(t.type) && t.id !== f.fill_at);
        if (f.type !== 'calc' && fillers.length) opts.push({ v: 'fillAt', label: '✏️ 改成到某一步才填' });
        return { key: 'what', type: 'choice', ask: `「${f.label}」要改什麼？`, options: opts };
      }
      if (x.what === 'required' || x.what === 'fill_at') return null;
      if (x.what === 'fillAt') return 'step' in x ? null : { key: 'step', type: 'choice', ask: '到哪一步才填？', options: (d.stages || []).flatMap((s) => s.tasks).filter((t) => FILL_TYPES.includes(t.type) && t.id !== f.fill_at).map((t) => ({ v: t.id, label: `${TASK_KINDS[t.type].icon} ${t.label}` })) };
      if (x.what === 'formula') { const r = askFormula(d, x, (d.fields || []).slice(0, d.fields.indexOf(f))); if (r.error) return null; return r.q || null; }
      if (!('value' in x)) {
        if (x.what === 'label') return { key: 'value', type: 'text', ask: '要改叫什麼？', max: 20, value: f.label };
        if (x.what === 'options') return { key: 'value', type: 'text', ask: '選項有哪些？（用、或逗號隔開；會整個換掉）', max: 600, value: (f.options || []).join('、') };
        if (x.what === 'placeholder') return { key: 'value', type: 'text', ask: '提示文字寫什麼？', max: 50, value: f.placeholder || '', none: { label: '不用提示', v: '' } };
        return { key: 'value', type: 'number', ask: '要多少？', min: x.what === 'maxFiles' || x.what === 'maxLength' ? 1 : -1e9, max: x.what === 'maxFiles' ? 10 : x.what === 'maxLength' ? 2000 : 1e9 };
      }
      return null;
    },
    apply(d, x) {
      const f = (d.fields || []).find((y) => y.key === x.field);
      if (!f) return false;
      if (x.what === 'required') f.required = !f.required;
      else if (x.what === 'fill_at') delete f.fill_at;
      else if (x.what === 'fillAt') { if (!findTask(d, x.step)) return false; f.fill_at = x.step; }
      else if (x.what === 'label') { const v = str(x.value).slice(0, 20); if (!v) return false; f.label = v; }
      else if (x.what === 'options') { const list = splitOpts(x.value); if (!list.length) return false; f.options = list; }
      else if (x.what === 'placeholder') f.placeholder = str(x.value).slice(0, 50);
      else if (x.what === 'formula') { const { formula } = askFormula(d, x, (d.fields || []).slice(0, d.fields.indexOf(f))); if (!formula) return false; f.formula = formula; }
      else if (['min', 'max', 'default', 'maxLength', 'maxFiles'].includes(x.what)) f[x.what] = Math.round(Number(x.value)) || 0;
      else return false;
      if (f.type === 'stepper' && (f.default < f.min || f.default > f.max)) f.default = f.min;
      return true;
    },
    done: (d, x) => `改好${fieldName(d, x.field)}`,
  },
  fieldDrop: {
    title: () => '🗑 拿掉欄位',
    next: (d, x) => ('field' in x ? null : pickField(d, 'field', '拿掉哪一個欄位？')),
    apply(d, x) {
      const i = (d.fields || []).findIndex((f) => f.key === x.field);
      if (i < 0 || d.fields.length < 2) return false;
      d.fields.splice(i, 1);
      dropFieldRules(d, x.field);
      return true;
    },
    done: () => '拿掉了欄位',
  },
  fieldMove: {
    title: () => '↕ 改欄位順序',
    next(d, x) {
      if (!('field' in x)) return pickField(d, 'field', '移哪一個欄位？');
      if (!('to' in x)) return { key: 'to', type: 'choice', ask: '移到哪裡？', options: [{ v: 'top', label: '⏫ 最前面' }, { v: 'up', label: '⬆ 往前一格' }, { v: 'down', label: '⬇ 往後一格' }, { v: 'bottom', label: '⏬ 最後面' }] };
      return null;
    },
    apply(d, x) {
      const i = (d.fields || []).findIndex((f) => f.key === x.field);
      if (i < 0) return false;
      const [f] = d.fields.splice(i, 1);
      const j = { top: 0, up: Math.max(0, i - 1), down: Math.min(d.fields.length, i + 1), bottom: d.fields.length }[x.to] ?? i;
      d.fields.splice(j, 0, f);
      return true;
    },
    done: (d, x) => `${fieldName(d, x.field)}移好了`,
  },
  startBy: {
    title: () => '👥 誰可以申請（人、職稱、單位）',
    next: (d, x) => ('slots' in x ? null : { key: 'slots', type: 'people', ask: '誰可以申請？', special: specialSlots('start'), units: true, hint: '可以選單位、職稱、個人，好幾個都可以。' }),
    apply: (d, x) => { const s = (x.slots || []).includes(EVERYONE) || !(x.slots || []).length ? [EVERYONE] : [...x.slots]; d.start_by = s; return true; },
    done: (d, x, env) => `${(x.slots || []).includes(EVERYONE) || !(x.slots || []).length ? '所有人' : env.who(x.slots)}可以申請`,
  },
  viewers: {
    title: () => '👀 誰可以看全部的單',
    next: (d, x) => ('slots' in x ? null : { key: 'slots', type: 'people', ask: '除了經手的人，還有誰可以看全部的單？', units: true, none: { label: '不用（只有經手的人看得到）', v: [] } }),
    apply: (d, x) => { d.viewers = [...(x.slots || [])]; return true; },
    done: (d, x, env) => ((x.slots || []).length ? `${env.who(x.slots)}可以看全部的單` : '只有經手的人看得到'),
  },
  summary: {
    title: () => '📋 清單上要看到哪幾欄',
    next: (d, x) => ('keys' in x ? null : { key: 'keys', type: 'multi', ask: '單子列表上要顯示哪幾欄？', options: (d.fields || []).map((f) => ({ v: f.key, label: f.label })), value: d.summary_fields || [] }),
    apply: (d, x) => { const keys = (x.keys || []).filter((k) => (d.fields || []).some((f) => f.key === k)); if (!keys.length) return false; d.summary_fields = keys; return true; },
    done: () => '改好清單上要看的欄位',
  },
  meta: {
    title: () => '🏷️ 名字、圖示、分類、說明',
    next(d, x) {
      if (!('what' in x)) return { key: 'what', type: 'choice', ask: '要改什麼？', options: [{ v: 'name', label: `🏷️ 名字（${d.name}）` }, { v: 'icon', label: `🙂 圖示（${d.icon}）` }, { v: 'category', label: `🗂️ 分類（${d.category || '其他'}）` }, { v: 'desc', label: '📖 一句話說明' }] };
      if (!('value' in x)) return { key: 'value', type: 'text', ask: { name: '叫什麼？', icon: '用哪一個表情符號？', category: '放在哪一類？', desc: '一句話說明（給申請人看）' }[x.what], max: { name: 20, icon: 4, category: 10, desc: 60 }[x.what], value: d[x.what] || '' };
      return null;
    },
    apply(d, x) { if (!['name', 'icon', 'category', 'desc'].includes(x.what)) return false; const v = str(x.value); if (!v && x.what !== 'desc' && x.what !== 'category') return false; d[x.what] = v; return true; },
    done: (d, x) => `改好${{ name: '名字', icon: '圖示', category: '分類', desc: '說明' }[x.what]}`,
  },
  reject: {
    title: () => '🚫 符合某些情況就擋下（重複、格式不對、累計超過、而且／或…）',
    next(d, x, env) {
      const r = askRules(d, x, ruleSources(d, -1), env, { first: '什麼情況不能送出？' });
      if (r.q) return r.q;
      if (!('text' in x)) return { key: 'text', type: 'text', ask: '要告訴申請人什麼原因？', max: NOTIFY_TEXT_MAX, none: { label: '不用，照條件寫', v: '' } };
      return null;
    },
    apply(d, x, env) {
      const { rules = [] } = askRules(d, x, ruleSources(d, -1), env);
      if (!rules.length) return false;
      d.stages.splice(leadChecks(d), 0, { when: rules, tasks: [makeTask({ type: 'REJECT', text: x.text }, x.id)] });
      return true;
    },
    done: () => '加了一個不能送出的情況',
  },
  time: {
    title: () => '🗓️ 時間怎麼算（哪一天、幾點、跟誰比）',
    next(d, x) {
      const dates = (d.fields || []).filter((f) => f.type === 'date' && !f.fill_at);
      const times = (d.fields || []).filter((f) => f.type === 'time' && !f.fill_at);
      const opt = (f) => ({ v: f.key, label: f.label });
      if (!dates.length) return null;
      if (!('date' in x)) return { key: 'date', type: 'choice', ask: '用哪一個日期算？', options: dates.map(opt) };
      if (!('end_date' in x)) return { key: 'end_date', type: 'choice', ask: '有結束日期嗎？（好幾天的）', options: [{ v: '', label: '沒有，就一天' }, ...dates.filter((f) => f.key !== x.date).map(opt)] };
      if (times.length && !('start' in x)) return { key: 'start', type: 'choice', ask: '幾點開始？', options: [{ v: '', label: '不看幾點（整天）' }, ...times.map(opt)] };
      if (times.length && x.start && !('end' in x)) return { key: 'end', type: 'choice', ask: '幾點結束？', options: [{ v: '', label: '沒有' }, ...times.filter((f) => f.key !== x.start).map(opt)] };
      if (!('same' in x)) return { key: 'same', type: 'choice', ask: '跟誰比？', options: [{ v: '@applicant', label: '🙋 同一個申請人' }, { v: '', label: '👥 全部的單一起比（例：場地只有一個）' }, ...(d.fields || []).filter((f) => ['select', 'person', 'text', 'unit'].includes(f.type) && !f.fill_at).map((f) => ({ v: f.key, label: `同一個「${f.label}」` }))] };
      if (!('cover' in x)) return { key: 'cover', type: 'number', ask: '👥 每天至少要幾筆？（排班表上標出缺人的日子，不會擋）', min: 1, max: RULE_N.cover[1], none: { label: '不用', v: '' } };
      if (x.cover !== '' && !('days' in x)) return { key: 'days', type: 'choice', ask: '哪些日子要算？', options: [{ v: 'all', label: '每天' }, { v: 'weekday', label: '只有平日（週一到週五）' }] };
      return null;
    },
    apply(d, x) {
      if (!x.date) return false;
      const cover = x.cover === '' || x.cover === undefined ? [] : [{ id: 'r1', type: 'cover', n: Math.min(RULE_N.cover[1], Math.max(1, Math.round(Number(x.cover)) || 1)), days: x.days === 'weekday' ? 'weekday' : 'all', mode: 'show' }];
      d.conflict = { ...(d.conflict || {}), enabled: true, date: x.date, end_date: x.end_date || '', start: x.start || '', end: x.start ? x.end || '' : '', same: x.same ? [x.same] : [], rules: cover };
      return true;
    },
    done: () => '改好時間怎麼算',
  },
  stock: {
    title: (t, x, d) => (d?.inventory?.enabled ? '📦 改倉庫（好幾個倉庫、補貨入庫）' : '📦 跟倉庫連動（領用扣庫存／補貨入庫）'),
    next(d, x, env) {
      if (!('dir' in x)) return { key: 'dir', type: 'choice', ask: '跟倉庫怎麼連動？', options: [{ v: 'out', label: '📤 領用：辦好扣庫存' }, { v: 'in', label: '🛒 補貨：辦好入庫' }, ...(d.inventory?.enabled ? [{ v: 'off', label: '✕ 不連動' }] : [])] };
      if (x.dir === 'off') return null;
      if (!('wh' in x)) return { key: 'wh', type: 'multi', ask: x.dir === 'in' ? '補到哪些倉庫？' : '從哪些倉庫領？（可以好幾個）', options: (env.warehouses || []).map((w) => ({ v: w.id, label: `📦 ${w.name}` })), value: d.inventory?.warehouse_ids || [] };
      const items = (d.fields || []).filter((f) => ['select', 'itemlist'].includes(f.type) && !f.fill_at);
      if (!items.length && !('mk' in x)) return { key: 'mk', type: 'choice', ask: '申請表還沒有品項欄位，幫你加「🧺 領取品項」？', options: [{ v: 'yes', label: '✓ 加' }] };
      const cur = items.some((f) => f.key === d.inventory?.item_field);
      if (items.length > 1 && !cur && !('item' in x)) return pickField(d, 'item', '哪一個是品項？', (f) => ['select', 'itemlist'].includes(f.type) && !f.fill_at);
      return null;
    },
    apply(d, x) {
      if (x.dir === 'off') { d.inventory = { ...(d.inventory || {}), enabled: false }; d.quota = { ...(d.quota || {}), enabled: false }; return true; }
      const wh = (x.wh || []).filter(Boolean);
      if (!wh.length) return false;
      const items = (d.fields || []).filter((f) => ['select', 'itemlist'].includes(f.type) && !f.fill_at);
      // 原本設好的品項、數量（例如插入的模板帶來的）留著
      const cur = items.find((f) => f.key === d.inventory?.item_field)?.key;
      let item = x.item || cur || items[0]?.key || '';
      if (!item && x.mk === 'yes') { const f = newField({ label: freeLabel(d.fields.map((y) => y.label), '領取品項'), type: 'itemlist', options: '', req: 'yes' }, d, x.fk); f.options = []; d.fields.unshift(f); item = f.key; }
      if (!item) return false;
      const deduct = d.inventory?.deduct_task_id && findTask(d, d.inventory.deduct_task_id) ? d.inventory.deduct_task_id
        : [...(d.stages || [])].reverse().flatMap((s) => (s.when?.length || s.otherwise ? [] : s.tasks.filter((t) => FILL_TYPES.includes(t.type) && !t.when?.length && !t.otherwise)))[0]?.id || '';
      const qty = item === cur && (d.fields || []).some((f) => f.key === d.inventory?.qty_field) ? d.inventory.qty_field : '';
      d.inventory = { ...(d.inventory || {}), enabled: true, direction: x.dir === 'in' ? 'in' : 'out', warehouse_ids: wh, warehouse_id: wh[0], item_field: item, qty_field: qty, deduct_task_id: deduct };
      d.quota = x.dir === 'in' ? { ...(d.quota || {}), enabled: false } : { ...(d.quota || {}), item_field: item };
      return true;
    },
    done: (d, x, env) => (x.dir === 'off' ? '不跟倉庫連動' : `${x.dir === 'in' ? '補到' : '從'}${(x.wh || []).map((id) => `「${(env.warehouses || []).find((w) => w.id === id)?.name || id}」`).join('')}${x.dir === 'in' ? '' : '領'}`),
  },
  quota: {
    title: (t, x, d) => (d?.quota?.enabled ? '📊 不管單位領用上限' : '📊 管單位領用上限（超過多一關或不能送出）'),
    next: (d, x) => ('on' in x ? null : yesNo('on', '要管各單位的領用上限嗎？（上限在「🗺️ 組織圖」設）', '✓ 要管', '不用管')),
    apply(d, x) {
      if (!d.inventory?.enabled && x.on === 'yes') return false;
      d.quota = { ...(d.quota || {}), enabled: x.on === 'yes', item_field: d.quota?.item_field || d.inventory?.item_field || '' };
      if (x.on !== 'yes') dropRulesWhere(d, (r) => r.field === QUOTA_FIELD);
      return true;
    },
    done: (d, x) => (x.on === 'yes' ? '管單位領用上限' : '不管單位領用上限'),
  },

  /* ===== 結案歸檔 ===== */
  archive: {
    title: () => '🗄️ 歸檔到哪裡、駁回的要不要歸檔、通知誰',
    next(d, x, env) {
      if (!('what' in x)) return { key: 'what', type: 'choice', ask: '要改什麼？', options: [{ v: 'target', label: '🗄️ 歸檔到哪裡' }, { v: 'rejected', label: d.archive?.include_rejected ? '駁回的不歸檔' : '駁回的也要歸檔' }, { v: 'notify', label: '🔔 結案時通知誰' }, ...((env.registers || []).length ? [{ v: 'register', label: d.archive?.register_id ? '📒 改結案時登記到哪個登記表' : '📒 結案時同時登記到登記表' }] : [])] };
      if (x.what === 'register' && !('reg' in x)) return { key: 'reg', type: 'choice', ask: '登記到哪一個登記表？', options: [...(env.registers || []).map((r) => ({ v: r.id, label: `${r.icon || '📒'} ${r.name}` })), ...(d.archive?.register_id ? [{ v: '', label: '✕ 不用登記' }] : [])] };
      if (x.what === 'target' && !('target' in x)) return { key: 'target', type: 'choice', ask: '歸檔到哪裡？', options: (env.archives || []).filter((a) => a.active !== false).map((a) => ({ v: a.id, label: `🗄️ ${a.name}` })) };
      if (x.what === 'notify' && !('slots' in x)) return { key: 'slots', type: 'people', ask: '結案時通知誰？', special: [{ v: APPLICANT, label: '🙋 申請人' }, ...specialSlots('APPROVE', d)], none: { label: '不用通知', v: [] } };
      return null;
    },
    apply(d, x) {
      d.archive ||= { target_id: '', notify: [], include_rejected: false };
      if (x.what === 'target') { if (!x.target) return false; d.archive.target_id = x.target; } else if (x.what === 'rejected') d.archive.include_rejected = !d.archive.include_rejected;
      else if (x.what === 'notify') d.archive.notify = [...(x.slots || [])];
      else if (x.what === 'register') { if (x.reg) Object.assign(d.archive, { register_id: x.reg, register_map: {} }); else { delete d.archive.register_id; delete d.archive.register_map; } }
      else return false;
      return true;
    },
    done: () => '改好結案歸檔',
  },
};

/** 🔗 要對應的登記表：登記步驟的、或結案歸檔時的 */
function regTarget(d, x, env, at) {
  const owner = x.t === 'archive' ? d.archive : at?.task?.type === 'REGISTER' ? at.task : null;
  const reg = owner?.register_id ? (env.registers || []).find((r) => r.id === owner.register_id && Array.isArray(r.fields)) : null;
  return { owner, reg, map: owner?.register_map || {} };
}
/* ---------- 整理 ---------- */
/** 送出時就檢查的那幾格（最前面連著的 🚫 駁回）有幾個階段：「申請後面加一步」加在它們後面 */
function leadChecks(d) { let k = 0; while (d.stages[k] && (d.stages[k].tasks || []).every((t) => t.type === 'REJECT')) k++; return k; }
const allTasksOf = (d) => (d.stages || []).flatMap((s) => s.tasks || []);
const splitOpts = (v) => [...new Set(String(v || '').split(/[、,，;；\n]+/).map((s) => s.trim().slice(0, 30)).filter(Boolean))].slice(0, 200);
function newField(x, d, key) {
  const type = x.type || 'text';
  const label = freeLabel((d.fields || []).map((f) => f.label), str(x.label) || '欄位');
  const f = { key, label, type, required: x.req === 'yes' };
  if (type === 'select' || type === 'itemlist') f.options = splitOpts(x.options);
  if (type === 'itemlist') f.max = 99;
  if (type === 'stepper') { const min = Math.round(Number(x.min)) || 0; const max = Math.max(min, Math.round(Number(x.max ?? 99)) || 99); Object.assign(f, { min, max, default: min }); }
  if (type === 'textarea') Object.assign(f, { maxLength: 500, placeholder: '' });
  if (['text', 'person', 'unit', 'phone'].includes(type)) f.placeholder = '';
  if (type === 'file') f.maxFiles = 5;
  return f;
}
function dropRulesWhere(d, bad) {
  (d.stages || []).forEach((s) => {
    if (s.when) { s.when = dropRules(s.when, bad); if (!s.when.length) { delete s.when; delete s.else; } }
    (s.tasks || []).forEach((t) => { if (t.when) { t.when = dropRules(t.when, bad); if (!t.when.length) delete t.when; } });
  });
  // 🚫 駁回沒有條件了＝每一張都會被駁回 → 拿掉
  d.stages = (d.stages || []).map((s) => ({ ...s, tasks: s.tasks.filter((t) => t.type !== 'REJECT' || s.when?.length || t.when?.length || s.otherwise || t.otherwise) })).filter((s) => s.tasks.length);
}
const dropTaskRules = (d, id) => dropRulesWhere(d, (r) => isTaskRule(r.field) && taskIdOf(r.field) === id);
const dropFieldRules = (d, key) => {
  dropRulesWhere(d, (r) => r.field === key || r.ref === key || r.key === key || (r.keys || []).includes(key));
  (d.fields || []).forEach((f) => { if (f.type === 'calc' && (f.formula || []).includes(`{${key}}`)) f.formula = []; });
  if (d.summary_fields) d.summary_fields = d.summary_fields.filter((k) => k !== key);
};

/**
 * 套完 ops 之後整理：條件不符合時怎麼走沒決定的 → 跳過；用了 ⏱️ 時間條件但時間還沒設定 → 猜一下
 */
export function tidyDraft(d) {
  const keys = new Set((d.fields || []).map((f) => f.key));
  d.summary_fields = (d.summary_fields || []).filter((k) => keys.has(k));
  if (!d.summary_fields.length && d.fields?.[0]) d.summary_fields = [d.fields[0].key];
  fixElses(d.stages || []);
  openElses(d.stages || []).forEach(({ si, kind }) => { if (kind === 'stage') d.stages[si].else = 'skip'; else d.stages[si].branch_else = 'skip'; });
  const rules = (d.stages || []).flatMap((s) => leafRules([...(s.when || []), ...(s.tasks || []).flatMap((t) => t.when || [])]));
  if (rules.some((r) => isTimeRule(r.field)) && !d.conflict?.enabled) {
    d.conflict = { ...(d.conflict || {}), ...guessConflict(d.fields || []), same: ['@applicant'], enabled: true, rules: d.conflict?.rules || [] };
  }
  if (rules.some((r) => r.field === QUOTA_FIELD) && d.inventory?.enabled && !d.quota?.enabled) d.quota = { ...(d.quota || {}), enabled: true, item_field: d.quota?.item_field || d.inventory.item_field };
  // 扣庫存的那一步拿掉了：改掛最後一個沒有條件的審核／處理／確認
  if (d.inventory?.enabled && !findTask(d, d.inventory.deduct_task_id)) {
    d.inventory.deduct_task_id = [...(d.stages || [])].reverse().flatMap((s) => (s.when?.length || s.otherwise ? [] : s.tasks.filter((t) => FILL_TYPES.includes(t.type) && !t.when?.length && !t.otherwise)))[0]?.id || '';
  }
  return d;
}

/**
 * 依序套用 ops（就地改 d）
 * @returns {{ ok: boolean[], skipped: number }} ok[i]＝第 i 個有沒有套上
 */
export function applyOps(d, ops = [], env = {}) {
  const ok = (ops || []).map((op) => {
    const def = OPS[op?.k];
    if (!def) return false;
    const at = op.t && op.t !== 'form' && op.t !== 'archive' ? findTask(d, op.t) : null;
    if (op.t && op.t !== 'form' && op.t !== 'archive' && !at) return false;
    // _done：這一段已經問完了（之前存的回答）：後來才加的問題（沒回答過的）照預設，不要因此套不上
    try { return def.apply(d, { ...clone(op), _done: true }, env, at) !== false; } catch { return false; }
  });
  tidyDraft(d);
  return { ok, skipped: ok.filter((x) => !x).length };
}

/** 這一題問完了沒（問完回 null） */
export function opNext(d, op, env = {}) {
  const def = OPS[op?.k];
  if (!def) return null;
  const at = op.t && op.t !== 'form' && op.t !== 'archive' ? findTask(d, op.t) : null;
  if (op.t && op.t !== 'form' && op.t !== 'archive' && !at) return null;
  return def.next(d, op, env, at) || null;
}
/** 改好怎麼說（套用之後的草稿） */
export function opDone(d, op, env = {}) {
  const def = OPS[op?.k];
  const at = op?.t && op.t !== 'form' && op.t !== 'archive' ? findTask(d, op.t) : null;
  try { return def?.done ? def.done(d, op, { who: (s) => (s || []).join('、'), ...env }, at || { task: { label: '' } }) : '改好了'; } catch { return '改好了'; }
}

/**
 * 點了一格：可以用聊天改的（依分類）
 * @param {string} t 步驟 id｜'form'｜'archive'
 * @returns {{ title: string, items: { label: string, k: string, preset?: object }[] }[]}
 */
export function opMenu(d, t, env = {}) {
  const groups = [];
  const add = (title, items) => { const list = items.filter(Boolean); if (list.length) groups.push({ title, items: list }); };
  const it = (k, preset = {}, task = null) => ({ k, preset, label: OPS[k].title(task, preset, d) });
  if (t === 'form') {
    add('欄位', [it('fieldAdd'), it('fieldEdit'), (d.fields || []).length > 1 ? it('fieldDrop') : null, (d.fields || []).length > 1 ? it('fieldMove') : null]);
    add('誰', [it('startBy'), it('viewers')]);
    add('檢查', [it('reject'), hasDate(d) ? it('time') : null]);
    add('倉庫', [(env.warehouses || []).length ? it('stock') : null, d.inventory?.enabled && d.inventory.direction !== 'in' ? it('quota') : null]);
    add('其他', [it('add', { where: 'after' }), (env.tplList || []).length + (env.flowList || []).length ? it('insert') : null, it('summary'), it('meta')]);
    return groups;
  }
  if (t === 'archive') { add('結案歸檔', [it('archive'), regTarget(d, { t }, env, null).reg ? it('regMap') : null, it('add', { where: 'before' }), (env.tplList || []).length + (env.flowList || []).length ? it('insert') : null]); return groups; }
  const at = findTask(d, t);
  if (!at) return groups;
  const task = at.task;
  const ty = task.type;
  const people = ['APPROVE', 'EXECUTE', 'CONFIRM', 'NOTIFY'].includes(ty);
  add('這一步', [
    people ? it('who', {}, task) : null,
    people && ty !== 'NOTIFY' ? it('mode', {}, task) : null,
    ty === 'REGISTER' ? it('register', {}, task) : null,
    ty === 'SUBFLOW' ? it('sub', {}, task) : null,
    ty === 'BATCH' ? it('batch', {}, task) : null,
    ty === 'BATCH' ? it('who', {}, task) : null,
    ty === 'REGISTER' && regTarget(d, { t }, env, at).reg ? it('regMap', {}, task) : null,
    ['APPROVE', 'EXECUTE', 'CONFIRM'].includes(ty) ? it('ping', {}, task) : null,
    TEXT_KEYS[ty] ? it('text', {}, task) : null,
    ty === 'EXECUTE' ? it('note', {}, task) : null,
    ty === 'NOTIFY' ? it('reply', {}, task) : null,
    ty === 'CONFIRM' ? it('wait', {}, task) : null,
    ty === 'CONFIRM' ? it('problem', {}, task) : null,
    it('label', {}, task),
  ]);
  add('前後加一步', [it('add', { where: 'after' }, task), it('add', { where: 'before' }, task), it('add', { where: 'parallel' }, task), needCount(at.stage) >= 2 && NEED_TYPES.includes(ty) ? it('need', {}, task) : null, ty !== 'REJECT' ? it('branch', {}, task) : null, (env.tplList || []).length + (env.flowList || []).length ? it('insert', {}, task) : null]);
  add('什麼情況', [
    FILL_TYPES.includes(ty) ? it('fill', {}, task) : null,
    it('when', {}, task),
    ty === 'APPROVE' ? it('onReject', {}, task) : null,
    ty === 'EXECUTE' ? it('canFail', {}, task) : null,
    ty !== 'REJECT' ? it('rejectAfter', {}, task) : null,
    FILL_TYPES.includes(ty) ? it('timeout', {}, task) : null,
  ]);
  add('其他', [
    d.inventory?.enabled && FILL_TYPES.includes(ty) && d.inventory.deduct_task_id !== task.id ? it('deduct', {}, task) : null,
    it('move', {}, task),
    it('drop', {}, task),
  ]);
  return groups;
}
