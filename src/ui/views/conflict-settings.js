/**
 * 🗓️ 時間・排班表的設定（流程 ns='wf'、登記表 ns='reg' 共用；規則見 domain/conflicts.js、time-rules.js）
 *   流程：規則寫在流程圖的 🔀 條件上（「⏱️ 同一個人時間重疊 → 🚫 駁回」），這裡列出來、可以點去改、＋ 加在申請後面
 *   登記表：沒有流程圖，規則就在這裡：「如果 ⏱️ 時間重疊 → 🚫 擋下來／⚠ 只提醒」（跟流程的條件同一種說法）
 *
 *   [開啟] 時間規則
 *   哪一天 [值班日期 ▾]   到哪一天 [（同一天）▾]
 *   幾點開始 [開始 ▾]     幾點結束 [結束 ▾]
 *   同一個什麼才算衝突：[☑ 值班人員] [☐ 班別] [☐ 登記的人]
 *   → 同一個「值班人員」：「值班日期」「開始」～「結束」不能重疊
 *
 *   📏 規則（拘束）：預設「⏱️ 時間不能重疊」；＋ 加規則（次數上限、時數上限、中間要休息、最多連續幾天、每天至少幾筆、不能跟別的表撞）
 *     每一條：數字、每天／每週／每月、擋下來／只提醒、✕ 拿掉（↩ 復原）
 *
 * 沒有日期／時間欄位：直接「＋ 加日期欄位」「＋ 加開始、結束時間」（不用先跑去加欄位）
 */
import { esc, jsArg } from '../../shared/html.js';
import { onOffSwitch } from './workflow-editor.js';
import { groupPicker } from './group-picker.js';
import { CONFLICT_SAME_TYPES, SAME_EXTRA, describeConflict, RULE_TYPES, RULE_PERIODS, RULE_N, RULE_MAX, rulesOf } from '../../domain/conflicts.js';
import { TIME_COND_LABEL, TIME_COND_TYPES } from '../../domain/conditions.js';

/** 不符合時（登記表）：🚫 擋下來／⚠ 只提醒 */
const MODES = { block: '🚫 擋下來', warn: '⚠ 只提醒' };
/** 條件的說法（跟流程的 🔀 條件一樣）：「時間重疊」（跟誰比看上面的「同一個」）；👥 不是條件，是排班表標缺人 */
const condLabel = (type) => TIME_COND_LABEL[type] || (type === 'cover' ? '每天至少幾筆' : RULE_TYPES[type]?.label || '');

const SEL = 'w-full min-h-[44px] rounded-xl border-2 border-slate-400 px-2 bg-white';
const ADD = 'min-h-[40px] px-3 rounded-xl border-2 border-dashed border-blue-500 bg-white text-sm font-semibold text-blue-800 hover:bg-blue-50';
const NUM = 'w-20 min-h-[40px] rounded-lg border-2 border-slate-400 px-2 bg-white text-center tabular-nums';
const MINI = 'min-h-[40px] rounded-lg border-2 border-slate-400 px-1 bg-white';

/** ＋ 加條件：依分類收起來 */
const RULE_GROUPS = [
  { label: '⏱️ 時間', types: ['overlap', 'rest', 'streak'] },
  { label: '🔢 數量', types: ['count', 'hours', 'cover'] },
  { label: '🔗 跟別的表比', types: ['cross'] },
];

/** 📏 一條規則：說明＋可以改的數字、選項 */
function ruleRow(ns, r, { c, sources }) {
  const t = RULE_TYPES[r.type];
  const on = (key, v) => `App.cfRule('${ns}', '${esc(r.id)}', '${key}', ${v})`;
  const num = (label, unit) => {
    const [lo, hi] = RULE_N[r.type];
    return `<label class="inline-flex items-center gap-1">${label}<input type="number" inputmode="numeric" min="${lo}" max="${hi}" step="1" value="${esc(r.n ?? RULE_N[r.type][2])}" aria-label="${esc(t.label)}：幾${unit}"
      onchange="${on('n', 'Number(this.value)')}" class="${NUM}">${unit}</label>`;
  };
  const sel = (key, opts, cur, aria) => `<select aria-label="${esc(aria)}" onchange="${on(key, 'this.value')}" class="${MINI}">${Object.entries(opts).map(([k, v]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
  const per = () => sel('per', RULE_PERIODS, r.per || 'week', '多久算一次');
  const needTime = (t.needs === 'end' && !(c.start && c.end)) || (t.needs === 'start' && !c.start);
  const src = sources.find((x) => x.value === r.source);
  const body = {
    overlap: () => `${num('同一時間最多', ' 筆')}<span class="text-sm text-slate-600">（1＝不能重疊）</span>`,
    count: () => `<span class="text-sm font-semibold">上限：</span>${per()}${num('', ' 筆')}`,
    hours: () => `<span class="text-sm font-semibold">上限：</span>${per()}${num('', ' 小時')}`,
    rest: () => num('至少要隔', ' 小時'),
    streak: () => num('最多連續', ' 天'),
    cover: () => `${sel('days', { all: '每天', weekday: '平日（一～五）' }, r.days || 'all', '哪幾天')}${num('至少', ' 筆')}<span class="text-sm text-slate-600">（排班表標「缺人」，不擋）</span>`,
    cross: () => `<select aria-label="跟哪一個表比" onchange="${on('source', 'this.value')}" class="${MINI} max-w-full">
        <option value="" ${r.source ? '' : 'selected'}>請選要跟哪一個表比…</option>
        ${sources.map((x) => `<option value="${esc(x.value)}" ${x.value === r.source ? 'selected' : ''} ${x.on ? '' : 'disabled'}>${esc(`${x.icon || ''} ${x.label}`)}${x.on ? '' : '（沒開時間規則）'}</option>`).join('')}
      </select>${r.source && !src ? '<span class="text-sm font-semibold text-amber-800">⚠ 找不到這個表（可能刪掉了）</span>' : ''}
      <span class="block w-full text-sm text-slate-600">比「同一個」的第一個（例如人名）：同一個人在那個表上的時段不能撞。那個表也要開「⏱️ 時間規則」。</span>`,
  }[r.type]?.() || ''; // 只算這一種（數字的上下限只有數字類的規則有）
  const mode = r.type === 'cover' ? '<span class="font-semibold text-slate-700">→ 排班表標「缺人」</span>'
    : `<span class="inline-flex items-center gap-1 font-bold">→ ${sel('mode', MODES, r.mode === 'warn' ? 'warn' : 'block', '符合的時候')}</span>`;
  return `<li data-cf-rule="${esc(r.id)}" class="rounded-xl border-2 ${needTime ? 'border-amber-400 bg-amber-50' : r.type === 'cover' ? 'border-slate-300 bg-white' : 'border-fuchsia-300 bg-white'} p-2 flex flex-wrap items-center gap-2">
      <b class="shrink-0">${r.type === 'cover' ? '' : '<span class="text-sm text-fuchsia-800">如果</span> '}${t.icon} ${esc(condLabel(r.type))}</b>
      <span class="flex flex-wrap items-center gap-2 flex-1 min-w-[12rem]">${body}</span>
      ${mode}
      <button type="button" onclick="App.cfRuleDel('${ns}', ${jsArg(r.id)})" aria-label="拿掉「${esc(condLabel(r.type))}」" title="拿掉（可以 ↩ 復原）" class="min-h-[40px] min-w-[40px] rounded-lg border-2 border-red-300 bg-white font-bold text-red-700 hover:bg-red-50">✕</button>
      ${needTime ? `<span class="block w-full text-sm font-semibold text-amber-800">⚠ 要先選上面的「${t.needs === 'end' ? '幾點開始、幾點結束' : '幾點開始'}」</span>` : ''}
    </li>`;
}

/**
 * @param {{ ns: 'wf'|'reg', c: object|undefined, fields: object[], extra: string[], heading?: boolean, sources?: { value, label, icon?, on }[] }} p
 *   extra：可以選的特別「同一個」（流程 '@applicant'、登記表 '@by'）；sources：🔗 可以比的別的表（reg:id、wf:id）
 */
export function conflictSettings({ ns, c, fields = [], extra = [], heading = true, sources = [], flow = null }) {
  const on = !!c?.enabled;
  const usable = fields.filter((f) => String(f.label || '').trim() && !f.fill_at);
  const dates = usable.filter((f) => f.type === 'date');
  const times = usable.filter((f) => f.type === 'time');
  const sames = usable.filter((f) => CONFLICT_SAME_TYPES.includes(f.type));
  const opt = (f, cur) => `<option value="${esc(f.key)}" ${cur === f.key ? 'selected' : ''}>${esc(f.label)}</option>`;
  const pick = (key, label, list, none, hint = '') => `
    <label class="block"><span class="block font-bold mb-1">${label}</span>
      <select class="${SEL}" onchange="App.cfSet('${ns}', '${key}', this.value)">
        ${none !== null ? `<option value="" ${c?.[key] ? '' : 'selected'}>${esc(none)}</option>` : (c?.[key] ? '' : '<option value="" selected>請選擇…</option>')}
        ${list.map((f) => opt(f, c?.[key])).join('')}
      </select>${hint ? `<span class="block text-sm text-slate-600 mt-0.5">${hint}</span>` : ''}</label>`;
  const sameChips = [...extra.map((k) => ({ key: k, label: SAME_EXTRA[k] })), ...sames.map((f) => ({ key: f.key, label: f.label }))].map((x) => {
    const checked = (c?.same || []).includes(x.key);
    return `<label class="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-xl border-2 ${checked ? 'border-blue-600 bg-blue-50' : 'border-slate-300 bg-white'} cursor-pointer font-semibold">
      <input type="checkbox" class="w-5 h-5 accent-blue-700" ${checked ? 'checked' : ''} onchange="App.cfSame('${ns}', '${esc(x.key)}', this.checked)">${esc(x.label)}</label>`;
  }).join('');
  const body = on ? `
    <div class="mt-3 grid gap-3 sm:grid-cols-2">
      ${dates.length ? pick('date', '📅 哪一天', dates, null) : `<div><p class="font-bold mb-1">📅 哪一天</p><p class="text-sm font-semibold text-amber-800 mb-1">⚠ 還沒有日期欄位</p><button type="button" onclick="App.cfAddField('${ns}', 'date')" class="${ADD}">＋ 加「日期」欄位</button></div>`}
      ${dates.length > 1 ? pick('end_date', '📅 到哪一天（選填）', dates.filter((f) => f.key !== c?.date), '（同一天）', '跨好幾天才要選，例如請假、借用 12/23～12/25') : '<div class="hidden sm:block"></div>'}
      ${times.length ? `${pick('start', '🕒 幾點開始（選填）', times, '（整天）')}${pick('end', '🕒 幾點結束', times.filter((f) => f.key !== c?.start), '（沒有）', '結束比開始早＝跨夜，例如夜班 16:00～08:00')}`
        : `<div class="sm:col-span-2"><p class="font-bold mb-1">🕒 幾點到幾點（選填）</p><p class="text-sm text-slate-600 mb-1">沒有時間欄位＝整天算（同一天就算重疊）。</p><button type="button" onclick="App.cfAddField('${ns}', 'time')" class="${ADD}">＋ 加「開始時間」「結束時間」欄位</button></div>`}
    </div>
    <fieldset class="mt-3">
      <legend class="font-bold mb-1">👥 同一個什麼才算衝突</legend>
      ${sameChips ? `<div class="flex flex-wrap gap-2">${sameChips}</div>` : ''}
      <p class="text-sm text-slate-600 mt-1">例如值班表勾「值班人員」：同一個人時間不能重疊、🗓️ 排班表一人一列；會議室勾「會議室」。都不勾＝全部算在一起（只有一個可以排）。</p>
    </fieldset>
    ${ns === 'wf' ? flowRulesBox(c, flow || [], sources) : rulesBox(ns, c, sources)}
    ${c?.date && ns !== 'wf' ? `<p class="mt-3 rounded-xl border-2 border-blue-300 bg-blue-50 px-3 py-2 font-semibold text-blue-900">✅ ${esc(describeConflict(c, fields, { sourceName: (v) => sources.find((x) => x.value === v)?.label || '' }))}${rulesOf(c).some((r) => r.type !== 'cover') ? '。符合條件的擋下來（或只提醒），並說跟哪一筆衝突' : ''}</p>` : ''}
    ${c?.date && ns === 'wf' ? `<p class="mt-3 rounded-xl border-2 border-blue-300 bg-blue-50 px-3 py-2 font-semibold text-blue-900">✅ ${esc(describeConflict({ ...c, rules: rulesOf(c).filter((r) => r.type === 'cover') }, fields))}</p>` : ''}` : '';
  return `
    <div data-conflict-settings="${ns}">
      ${heading ? '<h3 class="font-extrabold text-lg mb-1">🗓️ 時間・排班表</h3>' : ''}
      <p class="text-slate-700 mb-2">${ns === 'wf'
    ? '請假、值班、會議室、公務車：選好哪一天、幾點、同一個什麼，就有 🗓️ 排班表（📋 紀錄選這個業務）；流程圖的 🔀 條件也可以用「⏱️ 時間重疊」等，例如申請後面接 🚫 駁回。'
    : '值班表、會議室、公務車：選好哪一天、幾點、同一個什麼，就有 🗓️ 排班表（登記表上面切換）；下面的條件（預設「時間重疊就擋下來」：跟上面選的「同一個」比）在登記、修改、匯入時檢查。'}</p>
      <div class="flex flex-wrap items-center gap-3">${onOffSwitch(on, `App.cfToggle('${ns}', ${!on})`, '時間・排班表')}<span class="font-semibold">${on ? (ns === 'wf' ? '開著：有排班表，條件可以用時間' : '開著：有排班表、照條件檢查') : '不檢查'}</span></div>
      ${body}
    </div>`;
}

/** 📏 規則（拘束）清單＋「＋ 加規則」 */
function rulesBox(ns, c, sources) {
  const rules = rulesOf(c);
  const groups = RULE_GROUPS.map((g) => ({
    label: g.label,
    items: g.types.map((type) => {
      const used = type === 'overlap' && rules.some((r) => r.type === 'overlap');
      return { value: type, label: condLabel(type), icon: RULE_TYPES[type].icon, sub: RULE_TYPES[type].hint, disabled: used, note: '（已經有了）' };
    }),
  }));
  return `
    <fieldset class="mt-3" data-cf-rules>
      <legend class="font-bold mb-1">🔀 條件：符合就擋下來或提醒</legend>
      ${rules.length ? `<ul class="space-y-2">${rules.map((r) => ruleRow(ns, r, { c, sources })).join('')}</ul>`
        : '<p class="rounded-xl border-2 border-dashed border-slate-300 px-3 py-2 text-slate-700">沒有條件：只有 🗓️ 排班表，登記都不檢查。</p>'}
      ${rules.length < RULE_MAX ? `<div class="mt-2 max-w-md">${groupPicker({ id: `cf-add-${ns}`, label: '＋ 加條件（次數、時數、休息、連續、缺人、跟別的表比）', groups, pick: (v) => `App.cfRuleAdd('${ns}', '${v}')`, close: true, small: true })}</div>` : ''}
    </fieldset>`;
}

/**
 * 流程：時間規則寫在流程圖的 🔀 條件上 → 列出來（點了去改那條箭頭）、＋ 加在申請後面就駁回；👥 每天至少幾筆（排班表標缺人）留在這裡
 * @param {{ text, reject, early, to, open }[]} flow
 */
function flowRulesBox(c, flow, sources) {
  const covers = rulesOf(c).filter((r) => r.type === 'cover');
  const groups = [{ label: '⏱️ 時間規則', items: TIME_COND_TYPES.map((type) => ({ value: type, label: TIME_COND_LABEL[type], icon: RULE_TYPES[type].icon, sub: RULE_TYPES[type].hint })) }];
  const outcome = (x) => (x.reject ? (x.early ? '🚫 不能送出' : '🚫 駁回') : `走「${x.to}」`);
  return `
    <fieldset class="mt-3" data-cf-rules>
      <legend class="font-bold mb-1">🔀 時間規則（寫在流程圖的條件上）</legend>
      ${flow.length ? `<ul class="space-y-2">${flow.map((x) => `
        <li class="rounded-xl border-2 border-fuchsia-300 bg-white p-2 flex flex-wrap items-center gap-2">
          <span class="flex-1 min-w-[12rem] font-bold"><span class="text-sm text-fuchsia-800">如果</span> ${esc(x.text)} <span class="${x.reject ? 'text-red-800' : 'text-slate-800'}">→ ${esc(outcome(x))}</span></span>
          <button type="button" onclick="${x.open}" class="min-h-[40px] px-3 rounded-lg border-2 border-blue-600 bg-white text-sm font-bold text-blue-800 hover:bg-blue-50">✏️ 在流程圖上改</button>
        </li>`).join('')}</ul>`
    : '<p class="rounded-xl border-2 border-dashed border-slate-300 px-3 py-2 text-slate-700">流程圖上還沒有時間規則：送出時不檢查時間，只有 🗓️ 排班表。</p>'}
      <div class="mt-2 max-w-md">${groupPicker({ id: 'cf-add-wf', label: '＋ 申請後面加：符合就 🚫 駁回', groups, pick: (v) => `App.wfAddTimeReject('${v}')`, close: true, small: true })}</div>
      <p class="mt-1 text-sm text-slate-600">要「次數超過就多一關主任審」：把 🔀 條件拖到那條箭頭上，選「🚦 送出時檢查」。</p>
    </fieldset>
    <fieldset class="mt-3">
      <legend class="font-bold mb-1">👥 排班表標缺人（選用）</legend>
      ${covers.length ? `<ul class="space-y-2">${covers.map((r) => ruleRow('wf', r, { c, sources })).join('')}</ul>` : ''}
      ${covers.length ? '' : `<button type="button" onclick="App.cfRuleAdd('wf', 'cover')" class="${ADD}">＋ 每天至少幾筆（排班表標「缺人」，不擋）</button>`}
    </fieldset>`;
}
