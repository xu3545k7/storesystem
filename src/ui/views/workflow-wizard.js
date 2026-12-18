/**
 * 💬 流程精靈的畫面：聊天視窗（左邊是問題、右邊是自己的回答；點自己的回答可以改）
 *   問題順序、組草稿的規則在 domain/workflow-wizard.js；這裡只負責畫
 */
import { esc } from '../../shared/html.js';
import { STEP_TYPES } from '../../domain/constants.js';
import { EVERYONE, APPLICANT, UNIT_SUPERVISOR, WAREHOUSE_MANAGERS, slotLabel, namesOf, supervisorSlot, isSupervisorSlot, supLevel, resolveSlots, fieldNames } from '../../domain/assignees.js';
import { chainGaps, chainGapText, chainLevelName } from '../../domain/units.js';
import { orgNames } from '../../domain/org.js';
import { FIELD_TYPES } from '../../core/workflow-rules.js';
import {
  wizardSteps, currentStep, prevStep, answered, approversOf, suggestIcon, suggestOptions, tplOpenTasks, guessFieldType,
  fieldSuggestions, attachLabel, confirmSuggest, wizTextSlots, condChoices, condText, DEADLINE_ACTS, DEADLINE_DAYS, deadlineActText, WIZ_ICONS, WIZ_NAME_EXAMPLES,
  rejectChoices, rejectText, sameReject, rejectUnfinished, numExample,
  EXTRA_KINDS, extraKinds, extraStepName, extraText, extraSet, extraFillSuggestions, extraDeadlineActs,
  blockTarget, blockMenu, blockAt, TAB_TYPES, EXTRA_KEYS,
} from '../../domain/workflow-wizard.js';
import { COND_OPS, describeTimeout, timeoutLevels, timeoutShort, describeWhen, describeWhenNot, stagesBeforeHuman, rejectExit, allStageTasks, describeOtherwise, otherwiseOf, needText } from '../../domain/conditions.js';
import { subflowText } from '../../domain/subflow.js';
import { scheduleText } from '../../domain/batch.js';
import { OPS, opNext, findTask } from '../../domain/wizard-ops.js';
import { UI } from '../components.js';
import { RULE_PERIODS, scopeText } from '../../domain/conflicts.js';
import { unitGroups, onOffSwitch } from './workflow-editor.js';
import { groupPicker, fieldTypeGroups } from './group-picker.js';

/** 聊天裡可以加的欄位種類（品項清單由倉庫自動加、附件另外問；計算之後在方塊裡加） */
export const WIZ_FIELD_TYPES = [['text', '🔤'], ['textarea', '📝'], ['date', '📅'], ['time', '🕒'], ['stepper', '🔢'], ['select', '🔽'], ['check', '☑️'], ['person', '👤'], ['unit', '🏢'], ['phone', '📞']];
const typeIcon = (t) => (WIZ_FIELD_TYPES.find(([k]) => k === t) || [null, t === 'itemlist' ? '🧺' : t === 'file' ? '📎' : '🔤'])[1];
/** 新加的欄位要取名字時的例子 */
const NAME_HINT = { text: '地點', textarea: '事由', date: '開始日期', time: '開始時間', stepper: '人數', select: '類別', check: '是否需要停車位', person: '職務代理人', unit: '單位', phone: '聯絡電話' };
const isReq = (f) => (typeof f.required === 'boolean' ? f.required : f.type !== 'check');
const dayText = (n) => (Number(n) === 7 ? '1 週' : `${n} 天`);
const typeName = (t) => String(FIELD_TYPES[t] || '').replace(/（.*$/, '');

const CHIP = 'min-h-[44px] px-4 rounded-full border-2 border-blue-600 bg-white text-blue-800 font-semibold hover:bg-blue-50';
const CHIP_ADD = 'min-h-[44px] px-3 rounded-xl border-2 border-dashed border-blue-500 bg-white text-blue-900 font-semibold hover:bg-blue-50';
const BACK = 'min-h-[40px] px-3 rounded-xl border-2 border-slate-300 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50';
/** 「← 上一步」＋改答案時的「↩ 不改了」 */
const navRow = (st, back) => (back || st.editing ? `<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
  ${back ? `<button type="button" onclick="App.wizBack()" class="${BACK}" title="回去改上一題的回答（後面答過的會留著）">← 上一步</button>` : ''}
  ${st.editing ? '<button type="button" onclick="App.wizEdit(\'\')" class="min-h-[40px] text-sm font-semibold text-slate-700 underline">↩ 不改了，回到剛才的地方</button>' : ''}
</div>` : '');
const CHIP_SOFT = 'min-h-[44px] px-4 rounded-full border-2 border-slate-300 bg-white text-slate-800 font-semibold hover:bg-slate-50';
const INPUT = 'min-h-[48px] flex-1 min-w-0 rounded-xl border-2 border-slate-400 px-3 text-lg focus:border-blue-700';
const SEND = 'min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold';

const botBubble = (html) => `
  <div class="flex gap-2 items-start">
    <span class="shrink-0 w-9 h-9 rounded-full bg-blue-100 grid place-items-center text-lg" aria-hidden="true">💬</span>
    <div class="max-w-[85%] rounded-2xl rounded-tl-sm bg-slate-100 px-3 py-2 text-slate-900">${html}</div>
  </div>`;
const userBubble = (step, html) => `
  <div class="flex justify-end">
    <button type="button" onclick="App.wizEdit(${js(step)})" title="點一下修改" aria-label="修改這個回答"
      class="max-w-[85%] text-left rounded-2xl rounded-tr-sm bg-blue-700 hover:bg-blue-800 text-white px-3 py-2">${html}<span class="ml-2 text-sm opacity-80" aria-hidden="true">✏️</span></button>
  </div>`;

/** 人員、職稱、單位都叫得出名字 */
const namesFor = (ctx) => ({ ...namesOf(ctx.users || []), ...orgNames(ctx.org), ...fieldNames(ctx.fields) });
const who = (slots, ctx) => (slots || []).map((s) => slotLabel(s, namesFor(ctx))).join('、');

/** 題目（左邊的泡泡） */
function question(step, ans, ctx) {
  if (step === 'tpl') return '要從哪裡開始？';
  if (step === 'name') return ans.tpl ? '新的申請叫什麼名字？' : '這個申請叫什麼名字？';
  if (step === 'icon') return `選一個圖示（我先幫「${esc(ans.name || '')}」選了 ${esc(suggestIcon(ans.name))}，直接按也可以）`;
  if (step === 'stock') return '申請的東西要從倉庫領嗎？<span class="block text-sm text-slate-600">選了會自動加「領取品項」：送出時看得到庫存，申請人領到時自動扣。</span>';
  if (step === 'fields') {
    return `${ans.stock ? '「🧺 領取品項」已經加好了。申請的人還要填什麼？' : '申請的人要填什麼？'}<span class="block text-sm text-slate-600">點下面的「＋」加進來：建議的欄位直接加，或選種類再取名字。</span>`;
  }
  if (step === 'attach') return '申請時要附檔案或照片嗎？<span class="block text-sm text-slate-600">例如證明文件、報價單、現場照片。</span>';
  if (step === 'cond') return '有沒有要看條件，多加一關審核？<span class="block text-sm text-slate-600">例如：金額超過 1 萬多一關院長審、請病假多一關人事審。不符合的照原本的走。</span>';
  if (step === 'condRule') {
    const c = condChoices(ans).find((x) => x.label === ans.cond);
    return `「${esc(ans.cond || '')}」${c?.note ? `的${esc(c.note)}` : ''}怎樣的時候，要多一關？`;
  }
  if (step === 'condWho') return `${esc(condText(ans))}的時候，多一關誰審核？`;
  if (step === 'deadline') return '要不要設處理期限？<span class="block text-sm text-slate-600">審核、處理太久沒動作時，系統自動提醒或處理。</span>';
  if (step === 'deadlineAct') return `超過 ${esc(dayText(ans.deadline))}還沒處理，要怎麼辦？`;
  if (step.startsWith('opt:')) return `「${esc(step.slice(4))}」有哪些選項？<span class="block text-sm text-slate-600">用「、」隔開。</span>`;
  if (step === 'who') return '誰可以申請？';
  if (step === 'rejects') return '🚫 有什麼情況不能送出？<span class="block text-sm text-slate-600">符合就在送出時擋下來（系統駁回），申請人當場看到原因、改了可以再送；不符合照常走。</span>';
  if (step === 'appr0') return '要誰審核？';
  if (step.startsWith('appr')) return '審完之後，還要誰接著審？<span class="block text-sm text-slate-600">會照順序一位接一位審。</span>';
  if (step === 'exec') return `${approversOf(ans).length ? '審核通過後' : '送出後'}，要有人去辦嗎？<span class="block text-sm text-slate-600">例如：發放、修理、訂車、安排場地。</span>`;
  if (step === 'action') return '他辦好要按什麼？';
  if (step.startsWith('tplwho:')) {
    const t = tplTask(step, ans, ctx);
    return `模板裡的「${esc(t?.label || '?')}」要由誰${VERB[t?.type] || '處理'}？<span class="block text-sm text-slate-600">${esc(MODE_NOTE[t?.mode] || '')}</span>`;
  }
  if (step === 'confirm') return `最後要申請人自己確認嗎？<span class="block text-sm text-slate-600">例如按「${esc(confirmSuggest(ans).join('」「'))}」；有問題可以回報。</span>`;
  if (step === 'texts') return '按鈕和通知要用什麼字？<span class="block text-sm text-slate-600">預設是「核准／駁回」「有問題」這些；想配合這個業務的說法可以改（之後在步驟的「⚙️ 進階」也能改）。</span>';
  if (step === 'notify') return `${(ans.exec || []).length ? '辦好了' : '審核通過後'}要通知申請人嗎？<span class="block text-sm text-slate-600">被駁回本來就會通知。</span>`;
  return '';
}

/** 自己的回答（右邊的泡泡） */
function answerText(step, ans, ctx) {
  const v = ans[step];
  if (step === 'tpl') { const t = (ctx.templates || []).find((x) => x.id === v); return `📐 用模板「${esc(t ? `${t.icon || ''} ${t.name}` : '?')}」`; }
  if (step === 'name' || step === 'icon' || step === 'action') return esc(v);
  if (step === 'stock') { const w = (ctx.warehouses || []).find((x) => x.id === v); return v ? `從 ${esc(w ? `${w.icon || ''} ${w.name}` : '倉庫')} 領` : '不用'; }
  if (step === 'fields') {
    const list = [...(ans.stock ? [{ label: '領取品項', type: 'itemlist', required: true }] : []), ...(v || [])];
    return list.length ? `<span class="inline-flex flex-wrap gap-1 align-middle">${list.map((f) => `<span class="rounded-lg bg-white/15 px-2 py-0.5">${typeIcon(f.type)} ${esc(f.label)}${isReq(f) ? '' : '（選填）'}</span>`).join('')}</span>` : '只要領取品項';
  }
  if (step === 'attach') return v ? `📎 要「${esc(attachLabel(ans.name))}」，${v === 'required' ? '一定要附' : '可以不附'}` : '不用';
  if (step === 'cond') return v ? `🔀 看「${esc(v)}」` : '不用';
  if (step === 'condRule') return esc(condText(ans)) || '?';
  if (step === 'condWho') return esc(who([v], ctx));
  if (step === 'deadline') return v ? `⏰ ${esc(dayText(v))}` : '不用';
  if (step === 'deadlineAct') return esc(deadlineActText(v, ans.deadline) || '?');
  if (step.startsWith('opt:')) return esc((v || []).join('、'));
  if (step === 'who') return (v || []).includes(EVERYONE) || !(v || []).length ? '所有人' : esc(who(v, ctx));
  if (step === 'rejects') return (v || []).length ? `🚫 ${(v || []).map((r) => esc(rejectText(r, ans))).join('、')}就不能送出` : '不用';
  if (step.startsWith('appr')) return v ? esc(who([v], ctx)) : (step === 'appr0' ? '不用審核' : '沒有了，就這樣');
  if (step === 'exec') return (v || []).length ? esc(who(v, ctx)) : '不用';
  if (step.startsWith('tplwho:')) return (v || []).length ? esc(who(v, ctx)) : '之後再設定';
  if (step === 'confirm') return v ? `要，按「${esc(v)}」` : '不用';
  if (step === 'texts') {
    const set = wizTextSlots(ans).filter((x) => String(v?.[x.key] || '').trim());
    return set.length ? set.map((x) => `${esc(x.label.replace(/^審核：/, ''))}「${esc(v[x.key])}」`).join('・') : '👍 用預設的';
  }
  if (step === 'notify') return v ? '要' : '不用';
  return esc(String(v ?? ''));
}

const VERB = { APPROVE: '審核', EXECUTE: '處理', CONFIRM: '確認' };
const MODE_NOTE = { round_robin: '選好幾位時輪流分派：每張單輪到其中一位。', any: '選好幾位時其中一位辦好就算。', sequential: '選好幾位時照順序一位接一位。' };
/** 模板裡要補人的那一步 */
const tplTask = (step, ans, ctx) => {
  const tpl = (ctx.templates || []).find((t) => t.id === ans.tpl);
  return tplOpenTasks(tpl).find((t) => `tplwho:${t.id}` === step) || null;
};

/** 選好幾個人（處理人、模板裡要補的人）：已選的可以 ✕，選好按「好了」 */
function pickComposer(step, ctx, st, { stock = false, none = '不用', note = '由這些人處理（其中一位辦好就算）：' } = {}) {
  const picked = st.pick || [];
  const list = [];
  if (stock && !picked.includes(WAREHOUSE_MANAGERS)) list.push(chip('📦 倉庫管理人員', `App.wizPick(${js(step)}, '${WAREHOUSE_MANAGERS}')`));
  list.push(personSelect(step, ctx, { exclude: picked, label: picked.length ? '＋ 再加一個人或職稱…' : '👤 選一個人或職稱…' }));
  if (!picked.length) list.push(chip(esc(none), ans1(step, []), CHIP_SOFT));
  return `
    ${picked.length ? `<p class="text-sm font-semibold text-slate-700 mb-1">${esc(note)}</p>
      <div class="mb-2 flex flex-wrap gap-2">${picked.map((s) => `<span class="inline-flex items-center gap-1 min-h-[40px] rounded-full border-2 border-green-700 bg-green-50 pl-3 pr-1 font-semibold text-green-900">${esc(who([s], ctx))}<button type="button" onclick="App.wizUnpick(${js(s)})" aria-label="拿掉 ${esc(who([s], ctx))}" class="w-8 h-8 rounded-full hover:bg-green-100">✕</button></span>`).join('')}</div>` : ''}
    ${chips(list)}
    ${picked.length ? `<div class="mt-2"><button type="button" onclick="App.wizAnswer(${js(step)}, App._wiz.pick)" class="${SEND}">✓ 好了</button></div>` : ''}`;
}

/** 選人：依單位分組（職稱、人），單位先收起來，點開才列 */
function personSelect(step, ctx, { exclude = [], label = '👤 選一個人或職稱…' } = {}) {
  const active = (ctx.users || []).filter((u) => u.active !== false);
  const groups = unitGroups(ctx.org, active).map((g) => ({
    icon: '👥', label: g.label,
    items: [
      ...g.titles.filter((t) => t.count).map((t) => ({ value: t.slot, label: `👔 ${g.label} ${t.title}`, sub: `${t.count} 人，之後換人也適用` })),
      ...g.people.map((u) => ({ value: `user:${u.id}`, label: `${u.name}${u.title ? ` ${u.title}` : ''}` })),
    ].map((x) => ({ ...x, disabled: exclude.includes(x.value), note: '（已選）' })),
  }));
  return groupPicker({ id: `wiz-person-${String(step).replace(/[^\w-]/g, '_')}`, label, groups, pick: (v) => `App.wizPick(${JSON.stringify(step)}, ${JSON.stringify(v)})` });
}

/** 文字輸入列（Enter 送出） */
const textRow = (step, { value = '', placeholder = '', max = 200 } = {}) => `
  <form onsubmit="event.preventDefault(); App.wizText(${js(step)}, this.elements.q.value)" class="flex gap-2">
    <label class="sr-only" for="wiz-in">回答</label>
    <input id="wiz-in" name="q" value="${esc(value)}" maxlength="${max}" autocomplete="off" placeholder="${esc(placeholder)}" class="${INPUT}">
    <button class="${SEND}">送出</button>
  </form>`;
const chips = (list) => `<div class="flex flex-wrap gap-2">${list.join('')}</div>`;

/** ⬆ 主管這一層：可以申請的人裡，哪些單位找不到（組織圖沒設主管、上級單位）；沒有缺 → null */
function gapsFor(slot, ctx, startBy) {
  const users = ctx.users || [];
  if (!isSupervisorSlot(slot) || !users.length || !(ctx.units || []).length) return null;
  const applicants = resolveSlots(startBy?.length ? startBy : [EVERYONE], users, null, ctx.org);
  const g = chainGaps(supLevel(String(slot).split(':')[1]), applicants, ctx.units, new Set(users.filter((u) => u.active).map((u) => u.id)));
  return g.people ? g : null;
}
/** 選主管的那幾個鈕下面：這一層整個組織都找不到人 → 先講（選了也會跳過） */
const gapHint = (slots, ctx, ans) => slots.map((x) => gapsFor(x, ctx, ans.who)).filter((g) => g && g.people >= g.total)
  .map((g) => `<p class="mt-2 text-sm font-semibold text-amber-800">⚠「${esc(chainLevelName(g.level))}」：${esc(chainGapText(g))}。${g.level > 1 ? '要用的話，先到「🗺️ 組織圖」設上級單位' : '要用的話，先到「🗺️ 組織圖」設各單位的主管'}</p>`).join('');
const toOrg = (ctx) => (ctx.canEditUnits ? `<button type="button" onclick="App.jumpTo('units')" class="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-xl border-2 border-blue-300 bg-white text-blue-800 font-semibold hover:bg-blue-50">前往組織圖設定（答好的會留著） <span aria-hidden="true">↗</span></button>` : '');
const chip = (label, onclick, cls = CHIP) => `<button type="button" onclick="${onclick}" class="${cls}">${label}</button>`;
/** 放進 onclick 的參數（JSON＋HTML 跳脫，名字裡有引號也不會壞） */
const js = (v) => esc(JSON.stringify(v));
const ans1 = (step, value) => `App.wizAnswer(${js(step)}, ${js(value)})`;

/* ---------- 🔖 點進去的那一格旁邊：白話的「需要額外填寫資料？」「只在某些情況才需要？」「需要期限？」（跟方塊畫面同一種顏色） ---------- */
const MARK_ON = { fill: 'border-blue-500 bg-blue-50 text-blue-900', when: 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-900', deadline: 'border-orange-500 bg-orange-50 text-orange-900' };
const TAB_OP = { fill: 'fill', when: 'when', deadline: 'timeout' };
/**
 * 一步旁邊的「需要…？」：設了＝實心寫設了什麼（「要填：處理結果」）；沒設＝虛線問一句（「需要期限？」）。電腦掛在步驟右邊，手機在下面
 *   聊天裡問過的那幾步（審核、處理、確認）用簡單的設定；其他步驟、或用過「更多」設的，直接在流程上改（好幾個條件、好幾段期限）
 */
function stepTabs(n, ans, st) {
  const d = st.draft;
  const t = d && findTask(d, n.tid)?.task;
  if (!t) return '';
  const xk = EXTRA_KEYS.includes(n.key) ? n.key : '';
  const kinds = (TAB_TYPES[t.type] || []).filter((k) => !(n.key === 'condWho' && k === 'when'));
  if (!kinds.length) return '';
  const html = kinds.map((k) => {
    const K = EXTRA_KINDS[k];
    const txt = k === 'fill' ? d.fields.filter((f) => f.fill_at === t.id).map((f) => f.label).join('、') : k === 'when' ? n.cond : t.timeout ? timeoutShort(t.timeout, t.type) : '';
    const viaOp = !xk || !extraKinds(xk, ans).includes(k) || (ans.ops || []).some((o) => o.t === t.id && o.k === TAB_OP[k]);
    const open = viaOp ? st.op?.t === t.id && st.op?.k === TAB_OP[k] : st.extra?.key === xk && st.extra?.kind === k;
    const label = txt ? `${K.on}${txt}${K.after || ''}` : K.ask;
    return `<button type="button" onclick="${viaOp ? `App.wizOp(${js(TAB_OP[k])}, ${js(t.id)})` : `App.wizExtra(${js(xk)}, ${js(k)})`}" aria-pressed="${open}" aria-label="「${esc(n.name)}」${esc(label)}" title="${esc(label)}"
      class="min-h-[40px] max-w-full sm:w-full border-2 px-2 py-1 text-left text-sm font-bold rounded-b-lg border-t-0 sm:rounded-b-none sm:rounded-r-lg sm:border-t-2 sm:border-l-0 ${txt ? MARK_ON[k] : 'border-dashed border-slate-400 bg-white text-slate-800 hover:bg-slate-50'} ${open ? 'ring-2 ring-blue-600' : ''}">${K.icon} ${esc(label)}</button>`;
  }).join('');
  return `<div class="flex flex-wrap sm:flex-col gap-1 pl-3 sm:pl-0 sm:pt-2 sm:w-52 sm:shrink-0" role="group" aria-label="「${esc(n.name)}」還需要什麼：要填的資料、條件、期限">${html}</div>`;
}

/** 下面的回答區：每一題不一樣 */
function composer(step, ans, ctx, st) {
  const prev = ans[step];
  if (step === 'tpl' || (step === 'name' && !ans.tpl && st.showTpl)) {
    return `
      <p class="text-sm font-semibold text-slate-700 mb-2">📐 從模板開始（之後還是可以改）：</p>
      ${chips([...(ctx.templates || []).map((t) => chip(`${esc(t.icon || '📋')} ${esc(t.name)}`, `App.wizTpl(${js(t.id)})`)),
        chip('💬 不用模板，一題一題問我', 'App.wizTpl(\'\')', CHIP_SOFT)])}`;
  }
  if (step === 'name') {
    const taken = new Set((ctx.workflows || []).map((w) => w.name));
    return `
      ${textRow('name', { value: prev || '', placeholder: '例如：請假', max: 20 })}
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <span class="text-sm text-slate-600">例如：</span>
        ${WIZ_NAME_EXAMPLES.filter((n) => !taken.has(n)).slice(0, 6).map((n) => chip(esc(n), ans1('name', n), CHIP_SOFT)).join('')}
      </div>
      ${ans.tpl ? '' : `<button type="button" onclick="App.wizShowTpl()" class="mt-2 min-h-[40px] text-sm font-semibold text-blue-800 underline">📐 或從模板開始（物品領用、報修…）</button>`}`;
  }
  if (step === 'icon') {
    const g = suggestIcon(ans.name);
    const on = prev || g; // 改的時候框起來的是原本選的
    const list = [g, ...WIZ_ICONS.filter((x) => x !== g)];
    if (prev && !list.includes(prev)) list.unshift(prev);
    return chips(list.map((ic) => `<button type="button" onclick="${ans1('icon', ic)}" aria-label="圖示 ${esc(ic)}${ic === g ? '（推薦）' : ''}${ic === prev ? '（原本的）' : ''}" aria-pressed="${ic === on}" class="w-12 h-12 rounded-xl border-2 ${ic === on ? 'border-blue-600 bg-blue-50' : 'border-slate-300 bg-white'} text-2xl hover:bg-blue-50">${esc(ic)}</button>`));
  }
  if (step === 'stock') {
    return chips([chip('不用', ans1('stock', ''), CHIP_SOFT), ...(ctx.warehouses || []).filter((w) => w.active !== false).map((w) => chip(`${esc(w.icon || '📦')} 從${esc(w.name)}領`, ans1('stock', w.id)))]);
  }
  if (step === 'fields') {
    const rows = st.fieldsDraft || [];
    const sug = fieldSuggestions(ans, rows);
    const row = (f, i) => `
      <li class="flex flex-wrap items-center gap-2 rounded-xl border-2 border-slate-200 bg-white p-2">
        <span class="text-xl" aria-hidden="true">${typeIcon(f.type)}</span>
        <label class="sr-only" for="wiz-fn-${i}">第 ${i + 1} 個欄位的名稱</label>
        <input id="wiz-fn-${i}" value="${esc(f.label)}" maxlength="20" autocomplete="off" placeholder="取個名字，例如：${esc(NAME_HINT[f.type] || '欄位名稱')}" oninput="App.wizFieldName(${i}, this.value)"
          class="flex-1 min-w-[9rem] min-h-[44px] rounded-xl border-2 ${f.label ? 'border-slate-300' : 'border-amber-500'} px-3 text-lg focus:border-blue-700">
        ${groupPicker({ id: `wiz-ft-${i}`, small: true, groups: fieldTypeGroups([...WIZ_FIELD_TYPES, ...(WIZ_FIELD_TYPES.some(([k]) => k === f.type) ? [] : [[f.type, typeIcon(f.type)]])].map(([k, ic]) => [k, typeName(k) || k, ic])),
          input: { id: `wiz-ftv-${i}`, value: f.type, onchange: `App.wizFieldType(${i}, this.value)` } })}
        <label class="inline-flex items-center gap-1 min-h-[44px] px-1 font-semibold"><input type="checkbox" ${isReq(f) ? 'checked' : ''} onchange="App.wizFieldReq(${i}, this.checked)" class="w-5 h-5"> 必填</label>
        <button type="button" onclick="App.wizFieldDel(${i})" aria-label="不要「${esc(f.label || '這一欄')}」" class="w-11 h-11 rounded-xl border-2 border-slate-300 bg-white text-red-700 font-bold hover:bg-red-50">✕</button>
      </li>`;
    return `
      ${ans.stock ? '<p class="mb-2 font-semibold text-slate-700">🧺 領取品項 <span class="text-sm font-normal text-slate-600">（從倉庫自動帶品項，已經加好）</span></p>' : ''}
      ${rows.length ? `<ul class="space-y-2 mb-3">${rows.map(row).join('')}</ul>` : `<p class="mb-2 text-slate-600">${ans.stock ? '其他要填的，點下面的 ＋ 加進來（不用也可以直接下一步）。' : '還沒有欄位：點下面的 ＋ 加進來。'}</p>`}
      ${sug.length ? `<p class="text-sm font-semibold text-slate-700 mb-1">建議（點一下就加）：</p>
        <div class="flex flex-wrap gap-2 mb-3">${sug.map((x) => chip(`＋ ${typeIcon(guessFieldType(x))} ${esc(x)}`, `App.wizFieldAdd(${js(x)})`, CHIP_ADD)).join('')}
          ${sug.length > 1 ? chip('＋ 全部加', 'App.wizFieldAddAll()', CHIP) : ''}</div>` : ''}
      ${groupPicker({ id: 'wiz-add-field', label: '＋ 自己加一個欄位（選種類，再取名字）', close: true, groups: fieldTypeGroups(WIZ_FIELD_TYPES.map(([k, ic]) => [k, typeName(k), ic])), pick: (k) => `App.wizFieldNew(${JSON.stringify(k)})` })}
      <div class="sticky -bottom-3 -mx-4 -mb-3 mt-3 px-4 py-2 border-t-2 border-slate-200 bg-slate-50">
        ${st.err ? `<p role="alert" class="mb-2 font-semibold text-red-700">⚠ ${esc(st.err)}</p>` : ''}
        <div class="flex flex-wrap items-center gap-3">
          <button type="button" onclick="App.wizFieldsOk()" ${rows.length || ans.stock ? '' : 'disabled'} class="${SEND} disabled:opacity-50">✓ 好了，下一步${rows.length ? `（${rows.length + (ans.stock ? 1 : 0)} 欄）` : ''}</button>
          ${navRow(st, st.back)}
        </div>
      </div>`;
  }
  if (step === 'attach') {
    const lb = attachLabel(ans.name);
    return chips([chip('不用', ans1('attach', ''), CHIP_SOFT), chip(`📎 要「${esc(lb)}」，可以不附`, ans1('attach', 'optional')), chip(`📎 要「${esc(lb)}」，一定要附`, ans1('attach', 'required'))]);
  }
  if (step === 'cond') {
    return chips([chip('不用', ans1('cond', ''), CHIP_SOFT), ...condChoices(ans).map((c) => chip(`🔀 看「${esc(c.label)}」${c.note ? `的${esc(c.note)}` : ''}`, ans1('cond', c.label)))]);
  }
  if (step === 'condRule') {
    const c = condChoices(ans).find((x) => x.label === ans.cond);
    if (!c) return '';
    if (c.kind === 'choice') return chips((c.options || []).map((o) => chip(`是「${esc(o)}」的時候`, ans1('condRule', { op: 'eq', value: o }))));
    if (c.kind === 'check') return chips([chip('有打勾的時候', ans1('condRule', { op: 'on' })), chip('沒打勾的時候', ans1('condRule', { op: 'off' }))]);
    return `
      <form onsubmit="event.preventDefault(); App.wizCondNum(this)" class="flex flex-wrap gap-2">
        <label class="sr-only" for="wiz-op">比較方式</label>
        <select id="wiz-op" name="op" class="min-h-[48px] rounded-xl border-2 border-slate-400 bg-white px-2 text-lg">
          ${COND_OPS.num.filter(([k]) => k !== 'ne').map(([k, l]) => `<option value="${k}" ${(prev?.op || 'gt') === k ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <label class="sr-only" for="wiz-in">數字</label>
        <input id="wiz-in" name="v" type="number" inputmode="decimal" value="${esc(prev?.value ?? '')}" placeholder="例如 ${numExample(c.label)}" class="${INPUT} min-w-[8rem]">
        <button class="${SEND}">送出</button>
      </form>`;
  }
  if (step === 'condWho') {
    // 前面已經有單位主管審：最自然的是「⬆ 主管的主管」（往上一層），放第一個；同一個主管不用再審一次
    const used = approversOf(ans);
    const nextUp = [2, 3, 4, 5].find((n) => !used.includes(supervisorSlot(n)));
    const list = [];
    if (!used.includes(UNIT_SUPERVISOR)) list.push(chip('👔 申請人的單位主管', ans1('condWho', UNIT_SUPERVISOR)));
    if (nextUp) list.push(chip(nextUp === 2 ? '⬆ 主管的主管' : `⬆ 往上第 ${nextUp} 層主管`, ans1('condWho', supervisorSlot(nextUp))));
    if (ans.stock) list.push(chip('📦 倉庫管理人員', ans1('condWho', WAREHOUSE_MANAGERS)));
    list.push(personSelect('condWho', ctx));
    list.push(chip('↩ 不用條件了', ans1('cond', ''), CHIP_SOFT));
    return chips(list) + gapHint([...(used.includes(UNIT_SUPERVISOR) ? [] : [UNIT_SUPERVISOR]), ...(nextUp ? [supervisorSlot(nextUp)] : [])], ctx, ans);
  }
  if (step === 'deadline') return chips([chip('不用', ans1('deadline', 0), CHIP_SOFT), ...DEADLINE_DAYS.map((n) => chip(`⏰ ${dayText(n)}`, ans1('deadline', n)))]);
  if (step === 'deadlineAct') return chips(Object.keys(DEADLINE_ACTS).map((k) => chip(esc(deadlineActText(k, ans.deadline)), ans1('deadlineAct', k))));
  if (step.startsWith('opt:')) {
    const sug = suggestOptions(step.slice(4));
    return `
      ${textRow(step, { value: (prev || []).join('、'), placeholder: '例如：選項一、選項二', max: 600 })}
      ${sug.length ? `<div class="mt-2">${chip(`👍 用建議的：${esc(sug.join('、'))}`, `App.wizText(${js(step)}, ${esc(JSON.stringify(sug.join('、')))})`, CHIP_SOFT)}</div>` : ''}`;
  }
  if (step === 'rejects') {
    return `${rejectEditor(ans)}
      <div class="mt-3"><button type="button" onclick="App.wizRejectsOk()" class="${SEND}">✓ 好了</button></div>`;
  }
  if (step === 'who') return `${whoComposer(ans, ctx, st)}${rejectLink(ans, st)}`;
  return composerRest(step, ans, ctx, st, prev);
}

/** 🚫 選填的小問題（在「誰可以申請」下面）：不點就不用回答；點開直接在下面選 */
function rejectLink(ans, st) {
  const { checks, fields } = rejectChoices(ans);
  if (!checks.length && !fields.length) return '';
  if (st.rejOpen) {
    return `
      <div class="mt-3 rounded-xl border-2 border-red-300 bg-white p-3">
        <div class="flex items-start gap-2 mb-2">
          <p class="flex-1 font-bold text-red-900">🚫 有什麼情況不能送出？<span class="block text-sm font-normal text-slate-600">選填。符合就在送出時擋下來，申請人當場看到原因；不符合照常走。</span></p>
          <button type="button" onclick="App.wizRejectClose()" class="min-h-[40px] px-3 rounded-xl border-2 border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50">收起來</button>
        </div>
        ${rejectEditor(ans)}
      </div>`;
  }
  if ((ans.rejects || []).length) return `<p class="mt-3 text-sm text-red-900">🚫 ${(ans.rejects || []).map((r) => esc(rejectText(r, ans))).join('、')}就不能送出 <button type="button" onclick="App.wizRejectOpen()" class="min-h-[40px] font-semibold underline">改</button></p>`;
  return `<button type="button" onclick="App.wizRejectOpen()" class="mt-3 min-h-[40px] text-sm font-semibold text-red-800 underline">🚫 有什麼情況不能送出嗎？（選填，例如時間重疊、超過上限）</button>`;
}

/** 🚫 不能送出的條件：已經加的（可以改數字、✕ 拿掉）＋「＋ 加一個」（分類收起來） */
function rejectEditor(ans) {
  const list = ans.rejects || [];
  const { checks, fields } = rejectChoices(ans);
  const SUB = {
    overlap: '同一個申請人，跟自己已經申請（還有效）的時間重疊',
    count: '例如每人每月最多 2 次（次數在加了之後改）',
    quota: '超過時直接不能送出，不給主管審（沒選＝超過時給單位主管「超量審核」）',
  };
  const item = (x) => ({ value: x, label: rejectText(x, ans), sub: SUB[x.kind === 'time' ? x.type : x.kind] || '', disabled: list.some((r) => sameReject(r, x, ans)) });
  const groups = [
    { icon: '🚦', label: '送出時檢查', hint: '時間衝突、次數、超過上限', items: checks.map(item) },
    { icon: '📝', label: '申請內容', hint: '數字、下拉選單、是／否的欄位', items: fields.map(item) },
  ];
  const SEL = 'min-h-[44px] rounded-xl border-2 border-slate-400 bg-white px-2';
  const row = (r, i) => {
    let params = '';
    if (r.kind === 'time' && r.type === 'count') {
      params = `<label class="sr-only" for="wiz-rj-per-${i}">期間</label>
        <select id="wiz-rj-per-${i}" onchange="App.wizRejectSet(${i}, 'per', this.value)" class="${SEL}">${Object.entries(RULE_PERIODS).map(([k, l]) => `<option value="${k}" ${(r.per || 'month') === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <span>超過</span>
        <label class="sr-only" for="wiz-rj-n-${i}">幾次</label>
        <input id="wiz-rj-n-${i}" type="number" inputmode="numeric" min="1" max="999" value="${esc(r.n ?? 2)}" onchange="App.wizRejectSet(${i}, 'n', this.value)" class="${SEL} w-20 text-center">
        <span>次</span>`;
    } else if (r.kind === 'field' && condChoices(ans).find((x) => x.label === r.label)?.kind === 'num') {
      const bad = rejectUnfinished(r, ans);
      params = `<label class="sr-only" for="wiz-rj-op-${i}">比較方式</label>
        <select id="wiz-rj-op-${i}" onchange="App.wizRejectSet(${i}, 'op', this.value)" class="${SEL}">${COND_OPS.num.filter(([k]) => k !== 'ne').map(([k, l]) => `<option value="${k}" ${r.op === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <label class="sr-only" for="wiz-rj-v-${i}">數字</label>
        <input id="wiz-rj-v-${i}" type="number" inputmode="decimal" value="${esc(r.value ?? '')}" placeholder="例如 ${numExample(r.label, { reject: true })}" onchange="App.wizRejectSet(${i}, 'value', this.value)" class="${SEL} w-28 ${bad ? 'border-amber-500' : ''}">`;
    }
    const head = params && r.kind === 'field' ? `「${esc(r.label)}」` : params ? '🔢 同一個人' : esc(rejectText(r, ans));
    return `<li class="flex flex-wrap items-center gap-2 rounded-xl border-2 border-red-200 bg-red-50 px-2 py-1">
        <span class="font-semibold text-red-900">${head}</span>${params}
        <span class="text-sm text-red-900">→ 🚫 不能送出</span>
        <button type="button" onclick="App.wizRejectDel(${i})" aria-label="拿掉「${esc(rejectText(r, ans))}」" class="ml-auto w-10 h-10 rounded-xl border-2 border-slate-300 bg-white text-red-700 font-bold hover:bg-red-50">✕</button>
      </li>`;
  };
  return `
    ${list.length ? `<ul class="space-y-2 mb-2">${list.map(row).join('')}</ul>` : ''}
    ${groupPicker({ id: 'wiz-reject', label: list.length ? '＋ 再加一個' : '＋ 加一個：什麼情況不能送出', groups, close: true, pick: (v) => `App.wizRejectAdd(${JSON.stringify(v)})` })}
    <p class="mt-1 text-sm text-slate-600">要「符合就多一關審核」、或審到一半才駁回：建立後在流程圖上拖 🔀 條件、🚫 駁回。</p>`;
}

/** 誰可以申請 */
function whoComposer(ans, ctx, st) {
  if (!st.pickUnits) return chips([chip('👥 所有人', ans1('who', [EVERYONE])), chip('🏢 只有某些單位…', 'App.wizPickUnits()', CHIP_SOFT)]);
  const on = new Set(st.pick || []);
  const units = (ctx.org?.units || []).filter((u) => u.active !== false);
  return `
    <p class="text-sm font-semibold text-slate-700 mb-2">點選單位（可以選好幾個）：</p>
    ${chips(units.map((u) => `<button type="button" aria-pressed="${on.has(`unit:${u.id}`)}" onclick="App.wizToggle(${js(`unit:${u.id}`)})" class="min-h-[44px] px-4 rounded-full border-2 font-semibold ${on.has(`unit:${u.id}`) ? 'border-green-700 bg-green-50 text-green-900' : 'border-slate-300 bg-white text-slate-800'}">${on.has(`unit:${u.id}`) ? '✓ ' : ''}🏢 ${esc(u.name)}</button>`))}
    <div class="mt-2 flex flex-wrap gap-2">
      <button type="button" onclick="App.wizAnswer('who', App._wiz.pick)" ${on.size ? '' : 'disabled'} class="${SEND} disabled:opacity-50">✓ 好了</button>
      ${chip('↩ 改成所有人', ans1('who', [EVERYONE]), CHIP_SOFT)}
    </div>`;
}

/** 其他題目的回答區 */
function composerRest(step, ans, ctx, st, prev) {
  if (step.startsWith('appr')) {
    const used = approversOf(ans).filter((s) => s !== prev);
    const list = [];
    if (!used.includes(UNIT_SUPERVISOR)) list.push(chip('👔 申請人的單位主管', ans1(step, UNIT_SUPERVISOR)));
    // ⬆ 一路往上簽：選過單位主管之後，可以再加「主管的主管」…
    const nextUp = [2, 3, 4, 5].find((n) => !used.includes(supervisorSlot(n)));
    if (used.includes(UNIT_SUPERVISOR) && nextUp) list.push(chip(nextUp === 2 ? '⬆ 主管的主管' : `⬆ 往上第 ${nextUp} 層主管`, ans1(step, supervisorSlot(nextUp))));
    if (ans.stock && !used.includes(WAREHOUSE_MANAGERS)) list.push(chip('📦 倉庫管理人員', ans1(step, WAREHOUSE_MANAGERS)));
    list.push(personSelect(step, ctx, { exclude: used }));
    list.push(chip(step === 'appr0' ? '不用審核' : '沒有了，就這樣', ans1(step, ''), CHIP_SOFT));
    return chips(list) + gapHint([...(used.includes(UNIT_SUPERVISOR) ? (nextUp ? [supervisorSlot(nextUp)] : []) : [UNIT_SUPERVISOR])], ctx, ans);
  }
  if (step === 'exec') return pickComposer('exec', ctx, st, { stock: !!ans.stock });
  if (step.startsWith('tplwho:')) {
    const t = tplTask(step, ans, ctx);
    const tpl = (ctx.templates || []).find((x) => x.id === ans.tpl);
    return pickComposer(step, ctx, st, { stock: !!tpl?.flow?.inventory?.enabled, none: '之後再設定', note: `由這些人${VERB[t?.type] || '處理'}：` });
  }
  if (step === 'action') {
    const sug = ans.stock ? ['已發放', '已備好'] : ['完成', '已處理', '已安排', '已訂好', '已修好'];
    return `${chips(sug.map((x) => chip(esc(x), ans1('action', x))))}<div class="mt-2">${textRow('action', { value: prev || '', placeholder: '或自己打（最多 10 字）', max: 10 })}</div>`;
  }
  if (step === 'confirm') {
    return `${chips([chip('不用', ans1('confirm', ''), CHIP_SOFT), ...confirmSuggest(ans).map((x) => chip(`要，按「${esc(x)}」`, ans1('confirm', x)))])}
      <div class="mt-2">${textRow('confirm', { value: prev || '', placeholder: '或自己打按鈕上的字（最多 10 字）', max: 10 })}</div>`;
  }
  if (step === 'texts') {
    const slots = wizTextSlots(ans);
    const cur = prev || {};
    if (!st.textsOpen && !Object.values(cur).some((x) => String(x || '').trim())) {
      return chips([chip('👍 用預設的', ans1('texts', {})), chip('✏️ 我要改', 'App.wizTextsOpen()', CHIP_SOFT)]);
    }
    return `
      <form onsubmit="event.preventDefault(); App.wizTexts(this)" class="space-y-3">
        ${slots.map((x) => `
          <div>
            <label for="wiz-tx-${x.key}" class="block font-semibold mb-1">${esc(x.label)}</label>
            <input id="wiz-tx-${x.key}" name="${x.key}" value="${esc(cur[x.key] || '')}" maxlength="${x.max}" placeholder="${esc(x.ph)}（預設）" class="${INPUT} w-full">
            ${x.hint ? `<p class="text-sm text-slate-600 mt-0.5">${esc(x.hint)}</p>` : ''}
          </div>`).join('')}
        <p class="text-sm text-slate-600">沒填的用預設的字。</p>
        <button class="${SEND}">✓ 好了</button>
      </form>`;
  }
  if (step === 'notify') return chips([chip('📣 要', ans1('notify', true)), chip('不用', ans1('notify', false), CHIP_SOFT)]);
  return '';
}

/** 走完這一步怎麼說（「核准」「辦好（按「已登錄」）」） */
const passOf = (t) => ({
  APPROVE: t.approve_text || '核准', EXECUTE: `辦好（按「${t.action_text || '完成'}」）`, CONFIRM: `申請人按「${t.action_text || '確認'}」`,
  NOTIFY: '通知好', REGISTER: '登記好', REJECT: '不符合', SUBFLOW: t.wait === false ? '開好單' : '那張辦完', BATCH: '收單時間到',
}[t.type] || '做完');

/**
 * 整個流程一格一格（總覽、點進去的那一格共用）
 *   🚫 駁回、審核被駁回 → ⛔ 流程結束（不往下一步）；駁回後面的箭頭寫「都沒有／沒被駁回」才往下
 *   同一個階段的好幾步＝同一列（row 一樣）：🤝 同時進行、🔀 依情況走
 * @returns {{ target, key, tid, ty, row, kind, cls, inner, icon, name, who, pass, next, cond, notCond, nots, early, exit }[]}
 *   pass＝走完這一格怎麼說；next＝往下一格的箭頭上寫什麼；cond＝只在什麼時候才走這一格（不符合就跳過）、notCond＝不符合怎麼說
 *   nots＝🚫 這一格每一種情況「沒發生」怎麼說（「天數」沒有超過 14 天）；exit＝會讓流程停下來的路
 */
function flowNodes(draft, ctx, cond = '', ans = {}) {
  const deduct = draft.inventory?.enabled ? draft.inventory.deduct_task_id : '';
  const endRow = (text) => `<span class="mt-1 flex flex-wrap items-center gap-1 text-sm font-bold">${esc(text)} <span aria-hidden="true">→</span>${UI.flowEnd()}</span>`;
  const formFields = draft.fields.filter((f) => !f.fill_at).map((f) => f.label).join('、');
  const everyTask = allStageTasks(draft.stages);
  const scope = scopeText(draft.conflict, draft.fields);
  const unitName = (id) => (ctx.org?.units || ctx.units || []).find((u) => u.id === id)?.name || id;
  const dw = (w) => describeWhen(w, draft.fields, unitName, everyTask, scope);
  const dwn = (w) => describeWhenNot(w, draft.fields, unitName, everyTask, scope);
  let row = 0;
  const nodes = [{ target: 'form', kind: 'FORM', row: row++, cls: STEP_TYPES.FORM.chip, icon: '📝', name: '申請人填寫', who: '申請人', pass: '申請人送出', inner: `<b>📝 申請人填寫</b><span class="block text-sm">${esc(formFields)}</span>` }];
  // 🚫 連在一起的駁回：收成一格（申請後面＝「這些情況不能送出」；有人經手之後＝「這些情況會被駁回」）
  const rejectRun = [];
  const rejectNots = [];
  let runEarly = true;
  let runTarget = '';
  const flushRejects = () => {
    if (!rejectRun.length) return;
    const list = `<span class="block text-sm font-semibold">${rejectRun.map((w) => `<span class="block pl-2">• ${esc(w)}</span>`).join('')}</span>`;
    nodes.push({
      target: runTarget, kind: 'REJECTS', row: row++, cls: STEP_TYPES.REJECT.chip, icon: '🚫', name: runEarly ? '這些情況不能送出' : '這些情況會被駁回', who: '',
      inner: runEarly
        ? `<b>🚫 這些情況不能送出</b><span class="block text-sm">送出時擋下來，申請人當場看到原因：</span>${list}${endRow('有其中一種')}`
        : `<b>🚫 這些情況會被駁回</b><span class="block text-sm">告訴申請人原因：</span>${list}${endRow('有其中一種')}`,
      next: runEarly ? '都沒有才往下' : '沒被駁回才往下', pass: runEarly ? '都沒有' : '沒被駁回', nots: [...rejectNots], early: runEarly,
      exit: { label: runEarly ? '有其中一種（不能送出）' : '有其中一種（駁回）', end: true },
    });
    rejectRun.length = 0;
    rejectNots.length = 0;
    runTarget = '';
  };
  draft.stages.forEach((st, si) => {
    const early = stagesBeforeHuman(draft.stages, si);
    const run = (whens) => {
      if (rejectRun.length && runEarly !== early) flushRejects();
      runEarly = early;
      runTarget ||= blockTarget(draft, si, 0, ans);
      rejectRun.push(...whens.map((w) => dw(w)));
      rejectNots.push(...whens.map((w) => dwn(w)));
    };
    if (!st.otherwise && st.when?.length && st.tasks.length && st.tasks.every((t) => t.type === 'REJECT')) { run([st.when]); return; }
    if (!st.otherwise && st.tasks.length && st.tasks.every((t) => t.type === 'REJECT' && t.when?.length)) { run(st.tasks.map((t) => [...(st.when || []), ...t.when])); return; }
    flushRejects();
    const r = row++;
    // 「否則」：上面的條件都不符合才走（describeOtherwise：不符合「…」）；符合的那幾條怎麼說
    //   白話：「假別不是「病假」」「不是 A，也不是 B」
    const notAll = (whens) => whens.filter((w) => w?.length).map((w, k) => { const t = dwn(w); return k && t.startsWith('不是') ? `也${t}` : t; }).join('，');
    const owText = st.otherwise ? notAll(otherwiseOf(draft.stages, si)) || describeOtherwise(draft.stages, si, draft.fields, unitName) : '';
    const owPos = st.otherwise ? otherwiseOf(draft.stages, si).map(dw).filter(Boolean).join('」或「') : '';
    const branchWhens = st.tasks.filter((x) => !x.otherwise && x.when?.length).map((x) => x.when);
    const branchPos = branchWhens.map(dw).join('」或「');
    st.tasks.forEach((t, ti) => {
      const timeout = t.timeout ? `⏰ ${timeoutLevels(t.timeout).length > 1 ? timeoutShort(t.timeout, t.type) : describeTimeout(t.timeout, t.type).replace(' → ', '就')}` : '';
      const ty = STEP_TYPES[t.type] || {};
      const slots = (t.type === 'NOTIFY' ? t.targets : t.type === 'BATCH' ? t.notify : t.assignees) || [];
      const seq = t.type === 'APPROVE' && t.mode === 'sequential' && slots.length > 1;
      const people = seq ? slots.map((x) => who([x], ctx)).join(' → ') : who(slots, ctx);
      const extra = [
        seq ? '一位接一位審' : '',
        slots.length > 1 && t.mode === 'round_robin' ? '輪流分派' : '',
        slots.length > 1 && t.mode === 'any' && t.type !== 'NOTIFY' ? '其中一位就好' : '',
        t.action_text && t.type !== 'APPROVE' ? `按「${t.action_text}」` : '',
        t.require_note ? '一定要寫說明' : '',
        t.approve_text || t.reject_text ? `按鈕「${t.approve_text || '核准'}／${t.reject_text || '駁回'}」` : '',
        t.problem_text ? `「${t.problem_text}」可以回報` : '',
        t.wait_field ? `⏳「${draft.fields.find((f) => f.key === t.wait_field)?.label || '日期'}」過了才請他按` : '',
        (() => { const l = draft.fields.filter((f) => f.fill_at === t.id); return l.length ? `✏️ 要填：${l.map((f) => f.label).join('、')}` : ''; })(),
        t.notify_text ? `💬「${t.notify_text}」` : '',
        t.reject_notify && t.type === 'REJECT' ? `💬「${t.reject_notify}」` : '',
        t.type === 'REGISTER' ? `📒 ${(ctx.registers || []).find((x) => x.id === t.register_id)?.name || '登記表'}` : '',
        t.id === deduct ? (draft.inventory?.direction === 'in' ? '📦 這時入庫' : '📦 這時扣庫存') : '',
        timeout,
      ].filter(Boolean).join('・');
      // 條件：「否則」、進到這一列的箭頭（聊天裡選的「多一關」照回答說）、分岔到這一步的箭頭
      const stageCond = st.when?.length ? (t.wizKey === 'condWho' && cond ? cond : dw(st.when)) : '';
      const parts = [owText, stageCond, t.when?.length ? dw(t.when) : '', t.otherwise ? notAll(branchWhens) || '其他情況' : ''].filter(Boolean);
      const when = parts.join('，而且');
      const not = t.when?.length ? dwn(t.when) : t.otherwise ? `符合「${branchPos}」` : st.when?.length ? (t.wizKey === 'condWho' && cond ? `不是${cond}` : dwn(st.when)) : st.otherwise ? `符合「${owPos}」` : '';
      const ifText = when ? `<span class="block text-sm font-bold">🔀 ${t.type === 'REJECT' ? `如果${esc(when)}` : `只在${esc(when)}時`}</span>` : '';
      const subName = t.type === 'SUBFLOW' ? (ctx.workflows || []).find((w) => w.id === t.workflow_id)?.name || '' : '';
      const body = t.type === 'REJECT' ? (early ? '就不能送出：送出時擋下來，申請人當場看到原因' : '就駁回，告訴申請人原因') : t.type === 'REGISTER' ? '自動登記一筆'
        : t.type === 'SUBFLOW' ? `幫申請人${subflowText(t, subName)}`
          : t.type === 'BATCH' ? `${scheduleText(t.schedule)} 收單，這段時間的單一起往下送${(t.notify || []).length ? `（總表另外給 ${people}）` : ''}` : people || '⚠ 還沒指定';
      // 會讓流程停下來的：🚫 駁回、審核被駁回 → ⛔ 流程結束（審核有「駁回時」的路就寫改走哪裡）
      const canFail = t.type === 'EXECUTE' && t.can_fail;
      const subWait = t.type === 'SUBFLOW' && t.wait !== false;
      const to = t.type === 'APPROVE' || subWait ? rejectExit(draft.stages, si, t.id) : canFail ? rejectExit(draft.stages, si, t.id, 'failed') : null;
      const failLabel = t.fail_text || '無法處理';
      const toName = to ? `「${(to.task || draft.stages[to.si].tasks[0])?.label || ''}」` : '';
      const exitHtml = t.type === 'REJECT' ? endRow('符合')
        : t.type === 'APPROVE' ? (to ? `<span class="mt-1 block text-sm font-bold text-amber-900">${esc(t.reject_text || '駁回')} → 改走${esc(toName)}</span>` : endRow(t.reject_text || '駁回'))
          : canFail ? (to ? `<span class="mt-1 block text-sm font-bold text-amber-900">🚧 ${esc(failLabel)} → 改走${esc(toName)}</span>` : endRow(`🚧 ${failLabel}`))
            : subWait ? (to ? `<span class="mt-1 block text-sm font-bold text-amber-900">那張沒辦成 → 改走${esc(toName)}</span>` : endRow('那張沒辦成')) : '';
      nodes.push({
        target: blockTarget(draft, si, ti, ans), key: t.wizKey || '', tid: t.id, ty: t.type, row: r, need: needText(st), alt: t.otherwise ? 'ow' : t.when?.length ? 'when' : '', kind: t.type, cls: ty.chip || 'border-slate-300 bg-white', icon: ty.icon || '', name: t.label || '這一步',
        who: ['REJECT', 'REGISTER', 'SUBFLOW', 'BATCH'].includes(t.type) ? '' : people, pass: passOf(t),
        inner: `${ifText}<b>${ty.icon || ''} ${esc(t.label)}</b><span class="block text-sm">${esc(body)}${extra ? `<span class="block font-semibold">${esc(extra)}</span>` : ''}</span>${exitHtml}`,
        next: t.type === 'REJECT' ? '否則才往下' : '', cond: when && t.type !== 'REJECT' ? when : '', notCond: when && t.type !== 'REJECT' ? not : '',
        exit: t.type === 'REJECT' ? { label: `如果${when}`, end: true } : t.type === 'APPROVE' ? { label: t.reject_text || '駁回', end: !to, to: toName } : canFail ? { label: failLabel, end: !to, to: toName } : subWait ? { label: '那張沒辦成', end: !to, to: toName } : null,
      });
    });
  });
  flushRejects();
  nodes.push({ target: 'archive', kind: 'ARCHIVE', row: row++, cls: STEP_TYPES.ARCHIVE.chip, icon: '🗄️', name: '結案歸檔', who: '', pass: '', inner: `<b>🗄️ 結案歸檔</b>${draft.archive?.include_rejected ? '<span class="block text-sm">駁回的也歸檔</span>' : ''}` });
  return nodes;
}
/** 同一列（同一個階段）的放一起 */
const groupRows = (nodes) => nodes.reduce((out, n) => { const last = out[out.length - 1]; if (last && last[0].row === n.row) last.push(n); else out.push([n]); return out; }, []);
/** 一列好幾步：'parallel' 同時進行（都要做）、'branch' 依情況走（都有條件）、'mixed' 有的一定做、有的看情況 */
const rowKind = (r) => (r.length < 2 ? '' : r.every((n) => n.cond) ? 'branch' : r.some((n) => n.cond) ? 'mixed' : 'parallel');
const ROW_HEAD = { parallel: '🤝 這幾步同時進行（都做完才往下）', branch: '🔀 依情況走（符合哪一條走哪一條）', mixed: '🤝 同時進行，有的看情況（有走的都做完才往下）' };
const rowNext = (r) => (r.length < 2 ? r[0].next : r[0].need && rowKind(r) !== 'branch' ? r[0].need : rowKind(r) === 'parallel' ? '都做完才往下' : '走完才往下');
/** 這一列的標題：🤝 其中幾個完成就好（stage.need） */
const rowHead = (r) => (r[0]?.need && rowKind(r) !== 'branch' ? `🤝 這幾步同時進行（${r[0].need}，剩下的不用做）` : ROW_HEAD[rowKind(r)]);

/** 流程裡的一格：總覽上可以點（正在改的藍框、剛改好的綠框）；點進去的那一格只是放大，不能再點 */
function nodeCard(n, wst = {}, { zoom = false } = {}) {
  if (zoom || !n.target) return `<div class="rounded-xl border-2 px-3 py-2 ${n.cls} ${zoom ? 'ring-4 ring-blue-600' : ''}">${n.inner}</div>`;
  const sel = wst.focus === n.target;
  const done = !sel && wst.lastBlock === n.target;
  return `<button type="button" data-wiz-block="${esc(n.target)}" onclick="App.wizBlock(${js(n.target)})" aria-pressed="${sel}" title="點一下：跟我說這一格要改哪裡"
    class="relative block w-full text-left rounded-xl border-2 px-3 py-2 pr-9 hover:ring-2 hover:ring-blue-400 ${n.cls} ${sel ? 'ring-4 ring-blue-600' : done ? 'ring-4 ring-green-600' : ''}">
    <span class="absolute right-2 top-1.5 text-sm opacity-70" aria-hidden="true">✏️</span>${n.inner}
    ${sel ? '<span class="mt-1 block text-sm font-extrabold text-blue-800">👉 要改這一格：看下面</span>' : done ? '<span class="mt-1 block text-sm font-extrabold text-green-800">✓ 剛改好</span>' : ''}</button>`;
}
/** 一列：一步就是一格；好幾步框在一起（同時／依情況） */
const rowHtml = (r, wst) => (r.length < 2 ? nodeCard(r[0], wst) : `
  <div role="group" aria-label="${esc(rowHead(r))}" class="rounded-2xl border-2 border-dashed ${rowKind(r) === 'parallel' ? 'border-slate-400' : 'border-fuchsia-500'} p-2">
    <p class="mb-1 text-sm font-bold text-slate-800">${esc(rowHead(r))}</p>
    <div class="grid gap-2 sm:grid-cols-2">${r.map((n) => nodeCard(n, wst)).join('')}</div>
  </div>`);

/** 流程長什麼樣子（最後確認用）：由上往下一格一格，每一格都可以點；設了什麼直接寫在格子裡 */
function flowLine(draft, ctx, cond = '', ans = {}, wst = {}) { // wst：聊天視窗的狀態（點了哪一格、剛改好哪一格）
  const rows = groupRows(flowNodes(draft, ctx, cond, ans));
  const arrow = (label) => (label
    ? `<li class="pl-3 flex items-center gap-2 leading-none text-slate-500 font-bold"><span aria-hidden="true">↓</span><span class="rounded-full border-2 border-slate-400 bg-white px-2 py-0.5 text-sm text-slate-700">${esc(label)}</span></li>`
    : '<li aria-hidden="true" class="pl-5 leading-none text-slate-500 font-bold">↓</li>');
  return `<ol class="flex flex-col gap-1" aria-label="流程">${rows.map((r, i) => `${i ? arrow(rowNext(rows[i - 1])) : ''}<li>${rowHtml(r, wst)}</li>`).join('')}</ol>`;
}

/**
 * 🎯 點進去的那一格：上面一條「從哪來」、下面「下一步是誰」（還有駁回、跳過往哪裡），旁邊是白話的「需要…？」
 */
function focusView(nodes, i, ans, st) {
  const n = nodes[i];
  const rows = groupRows(nodes);
  const r = rows.findIndex((x) => x.includes(n));
  const prevRow = rows[r - 1];
  const nextRow = rows[r + 1];
  const sibs = rows[r].filter((x) => x !== n);
  const nm = (x) => `「${x.icon ? `${x.icon} ` : ''}${esc(x.name)}」`;
  const whoOf = (x) => (x.who ? `（${esc(x.who)}）` : '');
  const onlyIf = (x) => (x.cond ? `（只在${esc(x.cond)}時）` : '');
  const many = (list) => list.map((x) => `${nm(x)}${whoOf(x)}${onlyIf(x)}`).join('、');
  const line = (label, html, tone = 'border-slate-400') => `
    <div class="ml-5 border-l-4 ${tone} pl-3 py-1.5 text-sm"><span class="font-bold">${label}</span> ${html}</div>`;
  // 🚫 沒擋下來／沒被駁回：講清楚是哪些情況沒發生（「天數」沒有超過 14 天、也沒有 ⏱️ 同一個人時間重疊）
  const notList = (x) => (x.nots || []).map((t, k) => esc(k && t.startsWith('沒有') ? `也${t}` : t)).join('、');
  const passed = (x) => (x.early ? `申請人送出時，${notList(x)}，所以沒擋下來` : `${notList(x)}，所以沒被駁回`);
  const fromRow = (row) => (row.length > 1 ? `${row.map(nm).join('、')}${rowKind(row) === 'parallel' ? '都做完後' : '（有走的）都做完後'}`
    : row[0].kind === 'FORM' ? `${nm(row[0])}申請人送出後` : row[0].kind === 'REJECTS' ? `${passed(row[0])}（${nm(row[0])}）` : `${nm(row[0])}${esc(row[0].pass)}後`);
  const ins = [];
  if (!prevRow) ins.push(line('⬇ 從哪來：', '申請人打開申請表、填好按送出'));
  else {
    ins.push(line('⬇ 從哪來：', fromRow(prevRow)));
    const pp = prevRow.every((x) => x.cond) && rows[r - 2];
    if (pp) ins.push(line('⬇ 或是：', `${prevRow.map(nm).join('、')}跳過時（${esc(prevRow.map((x) => x.notCond).join('，而且'))}），${pp.length === 1 && pp[0].kind === 'REJECTS' ? passed(pp[0]) : `從${fromRow(pp).replace(/後$/, '')}`}直接來`));
  }
  // 同一列的其他步驟：一定會做的＝同時；分岔的＝看情況（「其他情況才走」跟有條件的那幾條只會走一邊）
  const together = sibs.filter((x) => !x.alt);
  const others = sibs.filter((x) => x.alt);
  const either = n.alt ? others.filter((x) => (x.alt === 'ow') !== (n.alt === 'ow')) : [];
  const also = others.filter((x) => !either.includes(x));
  if (together.length) ins.push(line('🤝 同時：', `${many(together)}也在進行，都做完才往下`, 'border-fuchsia-500'));
  if (either.length) ins.push(line('🔀 或是：', `${many(either)}；跟這一步只會走一邊`, 'border-fuchsia-500'));
  if (also.length) ins.push(line('🔀 旁邊的路：', `${many(also)}${n.alt ? '；符合的話也會一起走' : '看情況走，也在進行'}`, 'border-fuchsia-500'));
  if (n.cond) ins.push(line('🔀 條件：', `只在${esc(n.cond)}時才到這一步；不符合就${sibs.length ? '不走這一條' : '跳過'}`, 'border-fuchsia-500'));
  const outs = [];
  if (n.kind === 'ARCHIVE') outs.push(line('⬇ 接著：', `整張單結案 ${UI.flowEnd()}`));
  else if (nextRow) {
    const how = n.kind === 'REJECTS' ? `${notList(n)} → ` : n.pass ? `${esc(n.pass)}後${sibs.length && rowKind(rows[r]) !== 'branch' ? `（等${sibs.map(nm).join('、')}也做完）` : ''} → ` : '';
    if (nextRow.length > 1) outs.push(line('⬇ 下一步：', `${how}${rowKind(nextRow) === 'parallel' ? '同時開始：' : '依情況走：'}${many(nextRow)}`));
    else {
      const next = nextRow[0];
      const after = next.cond && rows[r + 2];
      outs.push(line('⬇ 下一步：', `${how}${nm(next)}${whoOf(next)}${after ? `<span class="block">（${nm(next)}只在${esc(next.cond)}時才要；${esc(next.notCond)}就直接到${after.map(nm).join('、')}）</span>` : ''}`));
    }
  }
  if (n.cond && nextRow && !sibs.length) outs.push(line('⬇ 跳過時：', `${esc(n.notCond)} → 直接到${nextRow.map(nm).join('、')}`, 'border-fuchsia-500'));
  if (n.exit) outs.push(line(n.exit.end ? '⛔ 結束：' : '↪ 駁回時：', n.exit.end ? `${esc(n.exit.label)} → ${UI.flowEnd()}` : `${esc(n.exit.label)} → 改走${esc(n.exit.to)}`, n.exit.end ? 'border-red-600' : 'border-amber-500'));
  const tabs = n.tid ? stepTabs(n, ans, st) : '';
  return `
    <div class="rounded-2xl border-2 border-slate-200 bg-white p-2" aria-label="${esc(n.name)}：從哪來、下一步">
      ${ins.join('')}
      <div class="flex flex-col sm:flex-row sm:items-start"><div class="flex-1 min-w-0">${nodeCard(n, st, { zoom: true })}</div>${tabs}</div>
      ${outs.join('')}
    </div>`;
}

/** 🔖 書籤的設定（在下面的回答區）：✏️ 要填的資料／🔀 條件／⏰ 期限 */
function extraEditor(ex, ans, ctx, st) {
  const { key, kind } = ex;
  const K = EXTRA_KINDS[kind];
  const name = extraStepName(key, ans);
  const x = ans.extras?.[key] || {};
  const on = (yes) => (yes ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-600' : '');
  const at = st.draft ? blockAt(st.draft, key, ans) : null;
  const tid = at ? st.draft.stages[at[0]].tasks[at[1]].id : ''; // 「⚙️ 更多」直接在流程上改
  let hint = '';
  let body = '';
  if (kind === 'fill') {
    hint = `輪到「${name}」的人按下去時跳出來填，例如處理結果、完成日期。`;
    const rows = x.fill || [];
    const types = [...WIZ_FIELD_TYPES, ['file', '📎']];
    const row = (f, i) => `
      <li class="flex flex-wrap items-center gap-2 rounded-xl border-2 border-slate-200 bg-white p-2">
        <span class="text-xl" aria-hidden="true">${typeIcon(f.type)}</span>
        <label class="sr-only" for="wiz-xf-${i}">第 ${i + 1} 個要填的資料的名稱</label>
        <input id="wiz-xf-${i}" value="${esc(f.label)}" maxlength="20" autocomplete="off" placeholder="取個名字，例如：${esc(f.type === 'file' ? '照片' : NAME_HINT[f.type] || '處理結果')}" oninput="App.wizXFillName(${i}, this.value)"
          class="flex-1 min-w-[9rem] min-h-[44px] rounded-xl border-2 ${f.label ? 'border-slate-300' : 'border-amber-500'} px-3 text-lg focus:border-blue-700">
        ${groupPicker({ id: `wiz-xft-${i}`, small: true, groups: fieldTypeGroups(types.map(([k, ic]) => [k, typeName(k) || k, ic])), input: { id: `wiz-xftv-${i}`, value: f.type, onchange: `App.wizXFillType(${i}, this.value)` } })}
        <label class="inline-flex items-center gap-1 min-h-[44px] px-1 font-semibold"><input type="checkbox" ${isReq(f) ? 'checked' : ''} onchange="App.wizXFillReq(${i}, this.checked)" class="w-5 h-5"> 必填</label>
        <button type="button" onclick="App.wizXFillDel(${i})" aria-label="不要「${esc(f.label || '這一欄')}」" class="w-11 h-11 rounded-xl border-2 border-slate-300 bg-white text-red-700 font-bold hover:bg-red-50">✕</button>
      </li>`;
    const sug = extraFillSuggestions(key, ans);
    body = `
      ${rows.length ? `<ul class="space-y-2 mb-2">${rows.map(row).join('')}</ul>` : ''}
      ${sug.length ? `<div class="flex flex-wrap gap-2 mb-2">${sug.map((f) => chip(`＋ ${typeIcon(f.type)} ${esc(f.label)}`, `App.wizXFillAdd(${js(f.label)}, ${js(f.type)})`, CHIP_ADD)).join('')}</div>` : ''}
      ${groupPicker({ id: 'wiz-xf-add', label: '＋ 自己加一個（選種類，再取名字）', close: true, groups: fieldTypeGroups(types.map(([k, ic]) => [k, typeName(k), ic])), pick: (k) => `App.wizXFillNew(${JSON.stringify(k)})` })}`;
  } else if (kind === 'when') {
    hint = `只在符合時才要「${name}」；不符合就跳過這一步，直接往下走。`;
    const c = condChoices(ans).find((y) => y.label === x.when?.label);
    let rule = '';
    if (c?.kind === 'choice') rule = chips((c.options || []).map((o) => `<button type="button" onclick="App.wizXWhenRule(${js({ op: 'eq', value: o })})" aria-pressed="${x.when.value === o}" class="${CHIP} ${on(x.when.value === o)}">是「${esc(o)}」的時候</button>`));
    else if (c?.kind === 'check') rule = chips([['on', '有打勾的時候'], ['off', '沒打勾的時候']].map(([op, l]) => `<button type="button" onclick="App.wizXWhenRule(${js({ op })})" aria-pressed="${x.when.op === op}" class="${CHIP} ${on(x.when.op === op)}">${l}</button>`));
    else if (c) {
      rule = `
        <form onsubmit="event.preventDefault(); App.wizXWhenNum(this)" class="flex flex-wrap gap-2">
          <label class="sr-only" for="wiz-xw-op">比較方式</label>
          <select id="wiz-xw-op" name="op" class="min-h-[48px] rounded-xl border-2 border-slate-400 bg-white px-2 text-lg">
            ${COND_OPS.num.filter(([k]) => k !== 'ne').map(([k, l]) => `<option value="${k}" ${(x.when.op || 'gt') === k ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
          <label class="sr-only" for="wiz-in">數字</label>
          <input id="wiz-in" name="v" type="number" inputmode="decimal" value="${esc(x.when.value ?? '')}" placeholder="例如 ${numExample(c.label)}" class="${INPUT} min-w-[8rem]">
          <button class="${SEND}">送出</button>
        </form>`;
    }
    const now = extraText(key, 'when', ans);
    body = `
      ${chips(condChoices(ans).map((y) => `<button type="button" onclick="App.wizXWhenField(${js(y.label)})" aria-pressed="${y.label === x.when?.label}" class="${CHIP} ${on(y.label === x.when?.label)}">🔀 看「${esc(y.label)}」${y.note ? `的${esc(y.note)}` : ''}</button>`))}
      ${rule ? `<div class="mt-2">${rule}</div>` : ''}
      ${now ? `<p class="mt-2 font-semibold text-fuchsia-900">🔀 只在${esc(now)}時才要「${esc(name)}」；不符合就跳過</p>` : ''}
      ${tid ? `<div class="mt-2">${chip('⚙️ 更多：好幾個條件、看前面步驟的結果、時間；不符合改做別的…', `App.wizOp('when', ${js(tid)})`, CHIP_SOFT)}</div>` : ''}`;
  } else {
    hint = `「${name}」放太久沒動作時怎麼辦。${ans.deadline ? `沒設的話照上面的回答（⏰ ${dayText(ans.deadline)}）。` : ''}`;
    const d = x.deadline;
    const acts = extraDeadlineActs(key);
    const actLabel = (k) => (key === 'confirm' && k === 'pass' ? '✅ 自動算確認沒問題' : deadlineActText(k, d?.days));
    body = `
      ${chips([`<button type="button" onclick="App.wizXDeadline(0)" aria-pressed="${!!d && !d.days}" class="${CHIP_SOFT} ${on(!!d && !d.days)}">這一步不設期限</button>`,
        ...DEADLINE_DAYS.map((n) => `<button type="button" onclick="App.wizXDeadline(${n})" aria-pressed="${d?.days === n}" class="${CHIP} ${on(d?.days === n)}">⏰ ${dayText(n)}</button>`)])}
      ${d?.days ? `<p class="mt-2 mb-1 text-sm font-semibold text-slate-700">超過 ${esc(dayText(d.days))}還沒動作：</p>${chips(acts.map((k) => `<button type="button" onclick="App.wizXDeadlineAct(${js(k)})" aria-pressed="${d.act === k}" class="${CHIP} ${on(d.act === k)}">${esc(actLabel(k))}</button>`))}` : ''}
      ${tid ? `<div class="mt-2">${chip('⚙️ 更多：用小時算、好幾段（提醒 → 通知主管 → 自動駁回）、轉給誰…', `App.wizOp('timeout', ${js(tid)})`, CHIP_SOFT)}</div>` : ''}`;
  }
  const set = extraSet(key, kind, ans) || (kind === 'fill' && (x.fill || []).length);
  return `
    <div class="mb-2">
      <p class="font-bold">${K.icon}「${esc(name)}」${esc(K.ask)}</p>
      <p class="text-sm text-slate-600">${esc(hint)}</p>
    </div>
    ${body}
    ${st.err ? `<p role="alert" class="mt-2 font-semibold text-red-700">⚠ ${esc(st.err)}</p>` : ''}
    <div class="mt-3 flex flex-wrap items-center gap-3">
      <button type="button" onclick="App.wizExtraDone()" class="${SEND}">✓ 好了</button>
      ${set ? `<button type="button" onclick="App.wizExtraClear()" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-300 bg-white font-semibold text-red-700 hover:bg-red-50">✕ 不需要</button>` : ''}
    </div>`;
}

/* ---------- 💬 在流程上直接改：一題一題問（domain/wizard-ops.js 決定問什麼） ---------- */
/** 名字（人、職稱、單位、主管…） */
export const slotsText = (slots, ctx) => who(slots, ctx);
/** 回答怎麼寫在自己的泡泡裡 */
export function opAnswerText(q, v, ctx) {
  if (q.type === 'choice') { const o = (q.options || (q.groups || []).flatMap((g) => g.items)).find((x) => x.v === v); return o ? o.label : String(v ?? ''); }
  if (q.type === 'multi') return (v || []).map((x) => (q.options || []).find((o) => o.v === x)?.label || x).join('、') || q.none?.label || '都不要';
  if (q.type === 'people') return (v || []).length ? who(v, ctx) : q.none?.label || '不用';
  if (q.type === 'number') return v === '' ? q.none?.label || '不用' : `${v}${q.unit ? ` ${q.unit}` : ''}`;
  return v ? String(v) : q.none?.label || '（空白）';
}
const optChip = (o, onclick) => `<button type="button" onclick="${onclick}" class="${CHIP} text-left">${esc(o.label)}${o.sub ? `<span class="block text-xs font-normal">${esc(o.sub)}</span>` : ''}</button>`;
/** 下面的回答區：選一個、選好幾個、選人、打字、打數字 */
function opComposer(q, st, ctx) {
  const ans = (v) => `App.wizOpAns(${js(v)})`;
  const none = q.none ? chip(esc(q.none.label), ans(q.none.v), CHIP_SOFT) : '';
  if (q.type === 'choice') {
    const flat = q.options || (q.groups || []).flatMap((g) => g.items);
    if (!flat.length) return '<p class="font-semibold text-amber-800">⚠ 沒有可以選的（先加欄位、步驟，或按「↩ 不改了」）</p>';
    // 多的依分類收起來（申請表填的、前面步驟的結果、送出時檢查…）
    if (q.groups && flat.length > 6) return groupPicker({ id: `wiz-op-${q.key}`, inline: true, groups: q.groups.map((g) => ({ icon: g.icon, label: g.label, items: g.items.map((i) => ({ value: i.v, label: i.label, sub: i.sub })) })), pick: (v) => `App.wizOpAns(${JSON.stringify(v)})` });
    return chips(flat.map((o) => optChip(o, ans(o.v))));
  }
  if (q.type === 'multi') {
    const on = new Set(st.pick ?? q.value ?? []);
    return `${chips((q.options || []).map((o) => `<button type="button" aria-pressed="${on.has(o.v)}" onclick="App.wizOpToggle(${js(o.v)})" class="min-h-[44px] px-4 rounded-full border-2 font-semibold ${on.has(o.v) ? 'border-green-700 bg-green-50 text-green-900' : 'border-slate-300 bg-white text-slate-800'}">${on.has(o.v) ? '✓ ' : ''}${esc(o.label)}</button>`))}
      <div class="mt-2"><button type="button" onclick="App.wizOpPicked()" ${on.size || q.none ? '' : 'disabled'} class="${SEND} disabled:opacity-50">✓ 好了</button></div>`;
  }
  if (q.type === 'people') {
    const picked = st.pick || [];
    const units = (ctx.org?.units || []).filter((u) => u.active !== false);
    const list = [
      ...(q.special || []).filter((x) => !picked.includes(x.v)).map((x) => chip(esc(x.label), `App.wizPick('op', ${js(x.v)})`, CHIP_SOFT)),
      personSelect('op', ctx, { exclude: picked, label: picked.length ? '＋ 再加一個人或職稱…' : '👤 選一個人或職稱…' }),
      q.units && units.length ? groupPicker({ id: 'wiz-op-units', label: '🏢 整個單位…', close: true, groups: [{ icon: '🏢', label: '單位（裡面的人都算）', items: units.map((u) => ({ value: `unit:${u.id}`, label: u.name, disabled: picked.includes(`unit:${u.id}`), note: '（已選）' })) }], pick: (v) => `App.wizPick('op', ${JSON.stringify(v)})` }) : '',
      !picked.length ? none : '',
    ].filter(Boolean);
    return `
      ${picked.length ? `<p class="text-sm font-semibold text-slate-700 mb-1">已選：</p>
        <div class="mb-2 flex flex-wrap gap-2">${picked.map((x) => `<span class="inline-flex items-center gap-1 min-h-[40px] rounded-full border-2 border-green-700 bg-green-50 pl-3 pr-1 font-semibold text-green-900">${esc(who([x], ctx))}<button type="button" onclick="App.wizUnpick(${js(x)})" aria-label="拿掉 ${esc(who([x], ctx))}" class="w-8 h-8 rounded-full hover:bg-green-100">✕</button></span>`).join('')}</div>` : ''}
      ${chips(list)}
      ${picked.length ? `<div class="mt-2"><button type="button" onclick="App.wizOpPicked()" class="${SEND}">✓ 好了</button></div>` : ''}`;
  }
  const num = q.type === 'number';
  const sug = (q.suggest || []).map((v) => chip(esc(`${v}${num && q.unit ? ` ${q.unit}` : ''}`), ans(v), CHIP_ADD));
  return `
    <form onsubmit="event.preventDefault(); App.wizOpText(this)" class="flex gap-2">
      <label class="sr-only" for="wiz-in">回答</label>
      <input id="wiz-in" name="q" ${num ? `type="number" inputmode="decimal" step="any" ${q.min > -1e8 ? `min="${q.min}"` : ''} ${q.max < 1e8 ? `max="${q.max}"` : ''}` : `${q.input ? `type="${esc(q.input)}"` : ''} maxlength="${q.max || 200}"`} value="${esc(q.value ?? '')}" autocomplete="off" placeholder="${esc(q.placeholder || (num ? '打數字' : ''))}" class="${INPUT}">
      ${num && q.unit ? `<span class="self-center font-semibold">${esc(q.unit)}</span>` : ''}
      <button class="${SEND}">送出</button>
    </form>
    ${sug.length || none ? `<div class="mt-2">${chips([...sug, none].filter(Boolean))}</div>` : ''}`;
}
/** 這一段自己的回答（點了從那一題重新回答） */
const opUserBubble = (i, html) => `
  <div class="flex justify-end">
    <button type="button" onclick="App.wizOpBackTo(${i})" title="點一下：從這一題重新回答" aria-label="從這一題重新回答"
      class="max-w-[85%] text-left rounded-2xl rounded-tr-sm bg-blue-700 hover:bg-blue-800 text-white px-3 py-2">${html}<span class="ml-2 text-sm opacity-80" aria-hidden="true">✏️</span></button>
  </div>`;

/** 🎯 點了流程裡的一格：「這一格要改哪裡？」依分類列出（不常用的收在「⚙️ 進階選項」），選了接著用聊天改 */
function blockMenuView(menu) {
  const group = (g, gi) => `
    <div role="group" aria-label="${esc(g.title)}" class="flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-3">
      <p class="sm:w-28 sm:shrink-0 sm:pt-2.5 text-sm font-bold text-slate-600">${esc(g.title)}</p>
      ${chips(g.items.map((it, ii) => `<button type="button" onclick="App.wizBlockDo(${gi}, ${ii})" class="${it.act.drop || it.act.op === 'drop' ? 'min-h-[44px] px-4 rounded-full border-2 border-red-300 bg-white text-red-800 font-semibold hover:bg-red-50' : it.act.open !== undefined ? CHIP_SOFT : CHIP}">${esc(it.label)}</button>`))}
    </div>`;
  const list = menu.groups.map((g, gi) => [g, gi]);
  const main = list.filter(([g]) => !g.adv);
  const adv = list.filter(([g]) => g.adv);
  return `
    <div class="space-y-2">${main.map(([g, gi]) => group(g, gi)).join('')}</div>
    ${adv.length ? `<details class="mt-2 rounded-xl border-2 border-slate-200 bg-white px-2" ${main.length ? '' : 'open'}>
      <summary class="cursor-pointer min-h-[44px] flex items-center font-bold text-slate-800">⚙️ 進階選項</summary>
      <div class="space-y-2 pb-2">${adv.map(([g, gi]) => group(g, gi)).join('')}</div>
    </details>` : ''}
    <div class="mt-3"><button type="button" onclick="App.wizBlock('')" class="${BACK}">↩ 回到整個流程</button></div>`;
}

/** 全部答完：哪幾步的主管在某些單位找不到（組織圖要補）→ 先講，附前往組織圖 */
function gapBox(d, ctx) {
  const lines = (d.stages || []).flatMap((st) => st.tasks).filter((t) => ['APPROVE', 'EXECUTE', 'CONFIRM'].includes(t.type))
    .flatMap((t) => (t.assignees || []).map((x) => gapsFor(x, ctx, d.start_by)).filter(Boolean)
      .map((g) => `「${t.label}」：${chainGapText(g, t.type, { shared: (t.assignees || []).length > 1 })}`));
  if (!lines.length) return '';
  return `<div role="note" class="rounded-xl border-2 border-amber-500 bg-amber-50 px-3 py-2 text-amber-950">
    <p class="font-bold">⚠ 組織圖要補一下（可以先建立，補好就照常找得到人）：</p>
    <ul class="list-disc pl-5 text-sm font-semibold">${lines.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    ${toOrg(ctx) ? `<div class="mt-2">${toOrg(ctx)}</div>` : '<p class="mt-1 text-sm">請管理員到「🗺️ 組織圖」設定主管、上級單位。</p>'}
  </div>`;
}

/** 全部答完：確認＋建立 */
function summary(ans, ctx, st) {
  const d = st.draft;
  const errs = st.errors || [];
  const skipped = (st.opsOk || []).filter((x) => !x).length;
  const startBy = (d.start_by || []).includes(EVERYONE) ? '所有人' : who(d.start_by, ctx);
  return `
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="text-3xl" aria-hidden="true">${esc(d.icon)}</span>
        <span class="text-xl font-extrabold">${esc(d.name)}</span>
        <label class="inline-flex items-center gap-1 text-sm text-slate-700">單號開頭
          <input id="wiz-prefix" value="${esc(d.prefix)}" maxlength="4" autocapitalize="characters" aria-label="單號開頭（2–4 個英文字母）" oninput="App.wizPrefix(this.value)" class="w-20 min-h-[40px] rounded-lg border-2 border-slate-400 px-2 font-mono uppercase">
        </label>
        <span class="text-sm text-slate-700">誰可以申請：<b>${esc(startBy)}</b></span>
      </div>
      ${flowLine(d, { ...ctx, registers: st.registers }, condText(ans), ans, st)}
      ${(ans.rejects || []).length || ans.tpl || !(rejectChoices(ans).checks.length + rejectChoices(ans).fields.length) ? '' : '<button type="button" onclick="App.wizRejectEdit()" class="min-h-[40px] text-sm font-semibold text-red-800 underline">🚫 加「什麼情況不能送出」（選填，例如時間重疊、超過上限）</button>'}
      ${gapBox(d, ctx)}
      ${skipped ? `<div role="note" class="rounded-xl border-2 border-amber-500 bg-amber-50 px-3 py-2 text-amber-950"><p class="font-semibold">⚠ 在流程上改的有 ${skipped} 個沒套上（那一格已經不在了，例如改了前面的回答）。</p><button type="button" onclick="App.wizOpsClean()" class="mt-1 min-h-[40px] font-semibold underline">🧹 拿掉這些</button></div>` : ''}
      ${errs.length ? `<div role="alert" class="rounded-xl border-2 border-amber-500 bg-amber-50 px-3 py-2 text-amber-950"><p class="font-bold">還要補一下（點那一格就能改，或打開方塊）：</p><ul class="list-disc pl-5">${errs.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-semibold">📢 上線時在首頁公告</span>${onOffSwitch(st.announce !== false, `App.wizAnnounce(${st.announce === false})`, '上線時在首頁公告')}
      </div>
    </div>`;
}

/**
 * 整個聊天視窗
 * @param {{ ans: object, editing?: string, pick?: string[], fieldsDraft?: object[]|null, pickUnits?: boolean, showTpl?: boolean, err?: string, draft?: object, errors?: string[], announce?: boolean }} st
 * @param {{ users, org, warehouses, templates, workflows }} ctx
 */
export function wizardView(st, ctx) {
  const ans = st.ans || {};
  const sctx = { warehouses: (ctx.warehouses || []).filter((w) => w.active !== false), templates: ctx.templates || [] };
  const steps = wizardSteps(ans, sctx);
  const cur = currentStep(ans, sctx, st.editing);
  const back = prevStep(ans, sctx, st.editing);
  const shown = cur ? steps.slice(0, steps.indexOf(cur)) : steps;
  const log = [
    botBubble(`👋 我來幫你新增一個申請業務，一題一題回答就好。<span class="block text-sm text-slate-600">答錯了按「← 上一步」，或點自己的回答（藍色的）就能改；最後會給你看整個流程再建立。</span><span class="block text-sm text-slate-600">🎯 答完會列出整個流程：哪一格不滿意就點那一格，可以換人、要不要額外填寫資料、只在某些情況才需要、期限…</span>`),
    ...shown.filter((s) => answered(ans, s) && (s !== 'rejects' || (ans.rejects || []).length)).map((s) => botBubble(question(s, ans, sctx)) + userBubble(s, answerText(s, ans, ctx))),
    cur ? botBubble(question(cur, ans, sctx)) : botBubble(`${st.lastBlock && !st.extra ? '改好了！' : '好了！'}看一下對不對：<span class="block text-sm text-slate-600">哪一格不滿意，直接點那一格，跟我說要改哪裡。</span>${summary(ans, ctx, st)}`),
  ];
  // 🎯 點了一格：接著問「這一格要改哪裡？」
  const nodes = !cur && st.focus && st.draft ? flowNodes(st.draft, { ...ctx, registers: st.registers }, condText(ans), ans) : [];
  const fi = nodes.findIndex((n) => n.target === st.focus);
  const menu = fi >= 0 ? blockMenu(st.focus, ans, st.draft, st.menuCtx || { ...sctx, units: ctx.units }) : null;
  const userSays = (html) => `<div class="flex justify-end"><p class="max-w-[85%] rounded-2xl rounded-tr-sm bg-blue-700 text-white px-3 py-2">${html}</p></div>`;
  if (menu) {
    const n = nodes[fi];
    log.push(userSays(`想改「${esc(n.name)}」`),
      botBubble(`${st.focusTouched ? `✓ ${st.opMsg ? `${esc(st.opMsg)}。` : '改好了。'}` : ''}「${esc(n.name)}」要改哪裡？<span class="block text-sm text-slate-600">${n.tid && n.kind !== 'REJECT' ? '旁邊的「需要…？」直接點；' : ''}其他的在下面選。改好會回到這一步。</span>`),
      `<div id="wiz-focus" class="sm:pl-11">${focusView(nodes, fi, ans, st)}</div>`);
  }
  // 💬 在流程上改：選了哪一種、問過的、現在問的
  const opQ = !cur && st.op ? st.opQ : null;
  if (opQ) {
    const t = findTask(st.draft, st.op.t)?.task || null;
    log.push(userSays(esc(String(OPS[st.op.k]?.title(t, st.op, st.draft) || '').replace(/（.*）$/, ''))),
      ...(st.opLog || []).map((e, i) => botBubble(esc(e.ask)) + opUserBubble(i, esc(e.text))),
      botBubble(`${esc(opQ.ask)}${opQ.hint ? `<span class="block text-sm text-slate-600">${esc(opQ.hint)}</span>` : ''}`));
  }
  const foot = opQ ? `
      ${st.err ? `<p role="alert" class="mb-2 font-semibold text-red-700">⚠ ${esc(st.err)}</p>` : ''}
      ${opComposer(opQ, st, ctx)}
      <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        ${(st.opLog || []).length ? `<button type="button" onclick="App.wizOpBackTo(${st.opLog.length - 1})" class="${BACK}">← 上一題</button>` : ''}
        <button type="button" onclick="App.wizOpCancel()" class="min-h-[40px] text-sm font-semibold text-slate-700 underline">↩ 不改了</button>
      </div>`
    : st.extra && extraKinds(st.extra.key, ans).includes(st.extra.kind) ? extraEditor(st.extra, ans, ctx, st) : menu ? blockMenuView(menu) : cur
    ? `${st.err && cur !== 'fields' ? `<p role="alert" class="mb-2 font-semibold text-red-700">⚠ ${esc(st.err)}</p>` : ''}
       ${composer(cur, ans, ctx, { ...st, back })}
       ${cur !== 'fields' && (back || st.editing) ? `<div class="mt-3">${navRow(st, back)}</div>` : ''}`
    : `<div class="flex flex-wrap gap-2">
        ${(st.errors || []).length ? '' : `<button type="button" onclick="App.wizFinish('save')" class="${SEND} flex-1">✅ 建立並上線</button>`}
        <button type="button" onclick="App.wizFinish('open')" class="min-h-[48px] px-4 rounded-xl ${(st.errors || []).length ? 'bg-blue-700 hover:bg-blue-800 text-white flex-1' : 'border-2 border-blue-600 bg-white text-blue-800'} font-bold">🧩 打開方塊再調整</button>
      </div>
      ${back ? `<div class="mt-2">${navRow(st, back)}</div>` : ''}
      <p class="mt-2 text-sm text-slate-600">哪一格不滿意就點那一格（✏️）：換人、前後加一步、同時進行、分成好幾條路、駁回時改走、好幾個條件、好幾段期限、任何欄位（含自動計算）…都可以在這裡用聊天改。</p>`;
  return `
    <div id="wiz" class="flex flex-col h-[88vh] sm:h-[80vh]">
      <header class="flex items-center gap-2 px-4 py-3 border-b-2 border-slate-200">
        <h2 class="flex-1 min-w-0 whitespace-nowrap text-xl font-extrabold">💬 新增流程</h2>
        ${Object.keys(ans).length ? `<button type="button" onclick="App.wizRestart()" aria-label="重新開始" title="重新開始" class="min-h-[40px] px-3 rounded-xl border-2 border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50">↺<span class="hidden sm:inline"> 重新開始</span></button>` : ''}
        <button type="button" onclick="App.wizSkip()" class="min-h-[40px] px-3 rounded-xl border-2 border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50" title="不用聊天，直接打開空白的方塊畫面" aria-label="不用聊天，直接用方塊">🧩<span class="hidden sm:inline"> 直接用方塊</span></button>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉（答到一半的會留著）" class="w-11 h-11 rounded-xl text-xl hover:bg-slate-100">✕</button>
      </header>
      <div id="wiz-log" class="flex-1 overflow-y-auto px-4 py-3" aria-live="polite"><div class="min-h-full flex flex-col justify-end gap-3">${log.join('')}</div></div>
      <div id="wiz-foot" class="border-t-2 border-slate-200 bg-slate-50 px-4 py-3 max-h-[38vh] sm:max-h-[50vh] overflow-y-auto">${foot}</div>
    </div>`;
}
