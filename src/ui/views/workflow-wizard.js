/**
 * 💬 流程精靈的畫面：聊天視窗（左邊是問題、右邊是自己的回答；點自己的回答可以改）
 *   問題順序、組草稿的規則在 domain/workflow-wizard.js；這裡只負責畫
 */
import { esc } from '../../shared/html.js';
import { STEP_TYPES } from '../../domain/constants.js';
import { EVERYONE, APPLICANT, UNIT_SUPERVISOR, WAREHOUSE_MANAGERS, slotLabel, namesOf, supervisorSlot } from '../../domain/assignees.js';
import { orgNames } from '../../domain/org.js';
import { FIELD_TYPES } from '../../core/workflow-rules.js';
import {
  wizardSteps, currentStep, prevStep, answered, approversOf, suggestIcon, suggestOptions, tplOpenTasks, guessFieldType,
  fieldSuggestions, attachLabel, confirmSuggest, wizTextSlots, condChoices, condText, DEADLINE_ACTS, DEADLINE_DAYS, deadlineActText, WIZ_ICONS, WIZ_NAME_EXAMPLES,
} from '../../domain/workflow-wizard.js';
import { COND_OPS, describeTimeout, timeoutLevels, timeoutShort } from '../../domain/conditions.js';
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
const namesFor = (ctx) => ({ ...namesOf(ctx.users || []), ...orgNames(ctx.org) });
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
  if (step === 'notify') return '辦好了要通知申請人嗎？<span class="block text-sm text-slate-600">被駁回本來就會通知。</span>';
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
const chip = (label, onclick, cls = CHIP) => `<button type="button" onclick="${onclick}" class="${cls}">${label}</button>`;
/** 放進 onclick 的參數（JSON＋HTML 跳脫，名字裡有引號也不會壞） */
const js = (v) => esc(JSON.stringify(v));
const ans1 = (step, value) => `App.wizAnswer(${js(step)}, ${js(value)})`;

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
        <input id="wiz-in" name="v" type="number" inputmode="decimal" value="${esc(prev?.value ?? '')}" placeholder="例如 10000" class="${INPUT} min-w-[8rem]">
        <button class="${SEND}">送出</button>
      </form>`;
  }
  if (step === 'condWho') {
    const list = [chip('👔 申請人的單位主管', ans1('condWho', UNIT_SUPERVISOR))];
    if (ans.stock) list.push(chip('📦 倉庫管理人員', ans1('condWho', WAREHOUSE_MANAGERS)));
    list.push(personSelect('condWho', ctx));
    list.push(chip('↩ 不用條件了', ans1('cond', ''), CHIP_SOFT));
    return chips(list);
  }
  if (step === 'deadline') return chips([chip('不用', ans1('deadline', 0), CHIP_SOFT), ...DEADLINE_DAYS.map((n) => chip(`⏰ ${dayText(n)}`, ans1('deadline', n)))]);
  if (step === 'deadlineAct') return chips(Object.keys(DEADLINE_ACTS).map((k) => chip(esc(deadlineActText(k, ans.deadline)), ans1('deadlineAct', k))));
  if (step.startsWith('opt:')) {
    const sug = suggestOptions(step.slice(4));
    return `
      ${textRow(step, { value: (prev || []).join('、'), placeholder: '例如：選項一、選項二', max: 600 })}
      ${sug.length ? `<div class="mt-2">${chip(`👍 用建議的：${esc(sug.join('、'))}`, `App.wizText(${js(step)}, ${esc(JSON.stringify(sug.join('、')))})`, CHIP_SOFT)}</div>` : ''}`;
  }
  if (step === 'who') {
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
    return chips(list);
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

/** 流程長什麼樣子（最後確認用）：由上往下一格一格 */
function flowLine(draft, ctx, cond = '') {
  const deduct = draft.inventory?.enabled ? draft.inventory.deduct_task_id : '';
  const box = (cls, html) => `<li class="rounded-xl border-2 px-3 py-2 ${cls}">${html}</li>`;
  const arrow = '<li aria-hidden="true" class="pl-5 leading-none text-slate-500 font-bold">↓</li>';
  const nodes = [box(STEP_TYPES.FORM.chip, `<b>📝 申請人填寫</b><span class="block text-sm">${esc(draft.fields.map((f) => f.label).join('、'))}</span>`)];
  draft.stages.forEach((st) => st.tasks.forEach((t) => {
    const timeout = t.timeout ? `⏰ ${timeoutLevels(t.timeout).length > 1 ? timeoutShort(t.timeout, t.type) : describeTimeout(t.timeout, t.type).replace(' → ', '就')}` : '';
    const ty = STEP_TYPES[t.type] || {};
    const slots = t.type === 'NOTIFY' ? t.targets : t.assignees;
    const seq = t.type === 'APPROVE' && t.mode === 'sequential' && slots.length > 1;
    const people = seq ? slots.map((x) => who([x], ctx)).join(' → ') : who(slots, ctx);
    const extra = [
      seq ? '一位接一位審' : '',
      t.action_text && t.type !== 'APPROVE' ? `按「${t.action_text}」` : '',
      t.approve_text || t.reject_text ? `按鈕「${t.approve_text || '核准'}／${t.reject_text || '駁回'}」` : '',
      t.problem_text ? `「${t.problem_text}」可以回報` : '',
      t.notify_text ? `💬「${t.notify_text}」` : '',
      t.id === deduct ? '📦 這時扣庫存' : '',
      timeout,
    ].filter(Boolean).join('・');
    const ifText = st.when?.length ? `<span class="block text-sm font-bold">🔀 只在${esc(cond || '符合條件')}時</span>` : '';
    nodes.push(box(ty.chip || 'border-slate-300 bg-white', `${ifText}<b>${ty.icon || ''} ${esc(t.label)}</b><span class="block text-sm">${esc(people || '⚠ 還沒指定')}${extra ? `<span class="block font-semibold">${esc(extra)}</span>` : ''}</span>`));
  }));
  nodes.push(box(STEP_TYPES.ARCHIVE.chip, '<b>🗄️ 結案歸檔</b>'));
  return `<ol class="flex flex-col gap-1" aria-label="流程">${nodes.join(arrow)}</ol>`;
}

/** 全部答完：確認＋建立 */
function summary(ans, ctx, st) {
  const d = st.draft;
  const errs = st.errors || [];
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
      ${flowLine(d, ctx, condText(ans))}
      ${errs.length ? `<div role="alert" class="rounded-xl border-2 border-amber-500 bg-amber-50 px-3 py-2 text-amber-950"><p class="font-bold">還要補一下（打開方塊就能補）：</p><ul class="list-disc pl-5">${errs.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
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
    botBubble(`👋 我來幫你新增一個申請業務，一題一題回答就好。<span class="block text-sm text-slate-600">答錯了按「← 上一步」，或點自己的回答（藍色的）就能改；最後會給你看整個流程再建立。</span>`),
    ...shown.filter((s) => answered(ans, s)).map((s) => botBubble(question(s, ans, sctx)) + userBubble(s, answerText(s, ans, ctx))),
    cur ? botBubble(question(cur, ans, sctx)) : botBubble(`好了！看一下對不對：${summary(ans, ctx, st)}`),
  ];
  const foot = cur
    ? `${st.err && cur !== 'fields' ? `<p role="alert" class="mb-2 font-semibold text-red-700">⚠ ${esc(st.err)}</p>` : ''}
       ${composer(cur, ans, ctx, { ...st, back })}
       ${cur !== 'fields' && (back || st.editing) ? `<div class="mt-3">${navRow(st, back)}</div>` : ''}`
    : `<div class="flex flex-wrap gap-2">
        ${(st.errors || []).length ? '' : `<button type="button" onclick="App.wizFinish('save')" class="${SEND} flex-1">✅ 建立並上線</button>`}
        <button type="button" onclick="App.wizFinish('open')" class="min-h-[48px] px-4 rounded-xl ${(st.errors || []).length ? 'bg-blue-700 hover:bg-blue-800 text-white flex-1' : 'border-2 border-blue-600 bg-white text-blue-800'} font-bold">🧩 打開方塊再調整</button>
      </div>
      ${back ? `<div class="mt-2">${navRow(st, back)}</div>` : ''}
      <p class="mt-2 text-sm text-slate-600">還要更細的（好幾個條件、途中要填的欄位、自動計算），打開方塊後點步驟的「⚙️ 進階」設定。</p>`;
  return `
    <div id="wiz" class="flex flex-col h-[88vh] sm:h-[80vh]">
      <header class="flex items-center gap-2 px-4 py-3 border-b-2 border-slate-200">
        <h2 class="flex-1 min-w-0 whitespace-nowrap text-xl font-extrabold">💬 新增流程</h2>
        ${Object.keys(ans).length ? `<button type="button" onclick="App.wizRestart()" aria-label="重新開始" title="重新開始" class="min-h-[40px] px-3 rounded-xl border-2 border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50">↺<span class="hidden sm:inline"> 重新開始</span></button>` : ''}
        <button type="button" onclick="App.wizSkip()" class="min-h-[40px] px-3 rounded-xl border-2 border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50" title="不用聊天，直接打開空白的方塊畫面" aria-label="不用聊天，直接用方塊">🧩<span class="hidden sm:inline"> 直接用方塊</span></button>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉（答到一半的會留著）" class="w-11 h-11 rounded-xl text-xl hover:bg-slate-100">✕</button>
      </header>
      <div id="wiz-log" class="flex-1 overflow-y-auto px-4 py-3" aria-live="polite"><div class="min-h-full flex flex-col justify-end gap-3">${log.join('')}</div></div>
      <div id="wiz-foot" class="border-t-2 border-slate-200 bg-slate-50 px-4 py-3 max-h-[50vh] overflow-y-auto">${foot}</div>
    </div>`;
}
