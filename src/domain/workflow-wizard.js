/**
 * 💬 流程精靈：用聊天的方式新增流程（一問一答，不用 AI）
 *   問題順序由「已經回答的」決定（wizardSteps）：答案改了，後面要問的會跟著變；
 *   改前面的答案不會清掉後面的，改完直接回到最後的確認。
 *   全部答完 → buildWizardDraft 組成流程草稿（跟 🧩 方塊畫面用同一份草稿），可以直接上線或打開方塊再調整。
 *
 * 答案 ans：
 *   tpl      📐 從哪個模板開始（沒有＝一題一題問）
 *   name     名稱
 *   icon     圖示
 *   fields   [{ label, type, required? }]   申請人要填的欄位（點「＋」加：建議的欄位、或選種類自己取名字）
 *   attach   附件：'' 不用／'optional' 可以不附／'required' 一定要附
 *   'opt:<欄位名稱>'  下拉選單的選項 string[]
 *   stock    從哪個倉庫領（'' ＝不用）
 *   who      誰可以申請 slot[]
 *   appr0…   第幾位審核（slot；'' ＝不用／沒有了）
 *   cond     🔀 依哪個欄位多加一關審核（欄位名稱；'' ＝不用）
 *   condRule 條件 { op, value }（例如 { op: 'gt', value: 10000 }）
 *   condWho  符合時多一關誰審核（slot）
 *   exec     核准後誰去辦 slot[]（[] ＝不用）
 *   action   辦好按什麼（按鈕文字）
 *   confirm  申請人最後確認的按鈕文字（'' ＝不用）
 *   notify   辦好通知申請人（true／false）
 *   deadline ⏰ 審核、處理的期限（天；0 ＝不用）
 *   deadlineAct 超過期限怎麼辦：'remind' 再提醒／'reassign' 轉給職務代理人／'escalate' 一段一段來（提醒 → 轉代理人 → 通知他的主管）／'pass' 自動通過
 */
import { APPLICANT, EVERYONE, UNIT_SUPERVISOR, WAREHOUSE_MANAGERS, ASSIGNEE_SUPERVISOR } from './assignees.js';
import { COND_OPS, NO_VALUE_OPS, nextLevelAfter } from './conditions.js';
import { NOTIFY_TEXT_MAX } from './notify-vars.js';

/** 模板裡還沒指定人的步驟（例如「報修」的維修處理）：聊天裡接著問 */
export const tplOpenTasks = (tpl) => (tpl?.flow?.stages || []).flatMap((st) => st.tasks || [])
  .filter((t) => ['APPROVE', 'EXECUTE', 'CONFIRM'].includes(t.type) && !(t.assignees || []).length);

/** 最多排幾位審核 */
export const WIZ_MAX_APPROVERS = 20; // 一位一位問「還要誰接著審」，答「沒有了」就停

/** 名稱裡的字 → 建議：圖示、單號前綴、分類、要填的欄位 */
const KINDS = [
  { re: /請假|休假|假單/, icon: '🏖️', prefix: 'LV', category: '人事', fields: ['假別', '開始日期', '結束日期', '天數', '事由', '職務代理人'], confirm: ['已銷假', '已交接'], approve: ['准假', '不准假'] },
  { re: /出差/, icon: '✈️', prefix: 'BT', category: '人事', fields: ['出差地點', '出發日期', '回程日期', '交通方式', '事由'], confirm: ['已回來', '已交報告'] },
  { re: /加班/, icon: '🌙', prefix: 'OT', category: '人事', fields: ['加班日期', '開始時間', '結束時間', '時數', '事由'], confirm: ['已加完班'] },
  { re: /用車|派車|公務車|車輛/, icon: '🚗', prefix: 'CAR', category: '借用', fields: ['用車日期', '出發時間', '目的地', '人數', '事由'], confirm: ['已還車', '已拿到鑰匙'] },
  { re: /會議室|場地|教室|借用/, icon: '🏢', prefix: 'MR', category: '借用', fields: ['借用日期', '開始時間', '結束時間', '人數', '用途'], confirm: ['已歸還', '已用完'] },
  { re: /採購|購買|請購|買/, icon: '🛒', prefix: 'PO', category: '採購', fields: ['品名', '數量', '預估金額', '用途', '附件'], confirm: ['已收到'] },
  { re: /報修|維修|修繕|故障/, icon: '🔧', prefix: 'RP', category: '設施維修', fields: ['地點', '狀況描述', '照片'], confirm: ['已修好'] },
  { re: /領用|領取|領料|耗材/, icon: '📦', prefix: 'WR', category: '物品領用', fields: ['用途'], confirm: ['已領到'] },
  { re: /訓練|課程|研習|進修|教育/, icon: '🎓', prefix: 'TR', category: '教育訓練', fields: ['課程名稱', '上課日期', '地點', '費用', '說明'], confirm: ['已上完課', '已交心得'] },
  { re: /用印|蓋章|印章/, icon: '🧾', prefix: 'SE', category: '文書', fields: ['文件名稱', '用印日期', '份數', '用途'], confirm: ['已用印', '已取回'] },
  { re: /清潔|打掃/, icon: '🧹', prefix: 'CL', category: '環境', fields: ['地點', '日期', '說明'] },
  { re: /餐|便當|訂餐/, icon: '🍱', prefix: 'ML', category: '餐飲', fields: ['用餐日期', '份數', '備註'], confirm: ['已收到'] },
  { re: /藥/, icon: '💊', prefix: 'MD', category: '', fields: ['藥品名稱', '數量', '用途'], confirm: ['已領到'] },
  { re: /列印|影印|印刷/, icon: '🖨️', prefix: 'PR', category: '文書', fields: ['文件名稱', '份數', '日期', '說明'], confirm: ['已拿到'] },
  { re: /鑰匙|門禁|磁卡/, icon: '🔑', prefix: 'KY', category: '借用', fields: ['借用日期', '歸還日期', '用途'], confirm: ['已歸還'] },
];
const kindOf = (name) => KINDS.find((k) => k.re.test(String(name || ''))) || null;

/** 申請人最後確認的按鈕：依業務建議（請假不會出現「已領到」） */
export const confirmSuggest = (ans = {}) => (ans.stock ? ['已領到'] : kindOf(ans.name)?.confirm || ['確認沒問題', '已收到']);

/**
 * 🔘 按鈕與通知文字（一題問完）：有哪些可以改
 * @returns {{ key: string, label: string, ph: string, max: number, hint?: string }[]}
 */
export function wizTextSlots(ans = {}) {
  const k = kindOf(ans.name);
  const out = [];
  if (approversOf(ans).length || (ans.cond && ans.condWho)) {
    out.push({ key: 'approve_text', label: '審核：同意的按鈕', ph: '核准', max: 10, hint: k?.approve ? `例：${k.approve[0]}` : '例：同意' });
    out.push({ key: 'reject_text', label: '審核：不同意的按鈕', ph: '駁回', max: 10, hint: k?.approve ? `例：${k.approve[1]}` : '例：不同意' });
  }
  if (ans.confirm) {
    out.push({ key: 'confirm_notify', label: `請申請人按「${ans.confirm}」時，通知他說`, ph: `請確認「確認${String(ans.confirm).replace(/^已/, '')}」`, max: NOTIFY_TEXT_MAX, hint: ans.stock ? '例：東西備好了，請於{最近的週三} 下午 2 點到倉庫領取，領到請按確認（{最近的週三} 會換成日期）' : '例：處理好了，請確認' });
    out.push({ key: 'problem_text', label: '申請人回報有問題的按鈕', ph: '有問題', max: 10, hint: ans.stock ? '例：沒領到' : '例：還沒好' });
  }
  if (!ans.confirm && ans.notify) out.push({ key: 'notify_text', label: '通知申請人的話', ph: '通知申請人結果', max: NOTIFY_TEXT_MAX, hint: k?.approve ? '例：假單已核准' : '例：您的申請已辦好' });
  return out;
}
const textOf = (ans, key) => String(ans.texts?.[key] || '').trim().slice(0, key.endsWith('notify') || key === 'notify_text' ? NOTIFY_TEXT_MAX : 10);

/** 可以選的圖示（猜到的放第一個） */
export const WIZ_ICONS = ['📋', '📦', '🔧', '🏖️', '✈️', '🚗', '🏢', '🛒', '🎓', '🧾', '🧹', '🍱', '💊', '🖨️', '🔑', '🛏️', '🌙', '📅', '💰', '📝'];

/** 名稱還沒想好時的例子 */
export const WIZ_NAME_EXAMPLES = ['請假', '出差', '加班', '用車', '會議室借用', '採購', '教育訓練', '用印'];

export const suggestIcon = (name) => kindOf(name)?.icon || '📋';
export const suggestCategory = (name) => kindOf(name)?.category || '';
/** 依名稱建議要填的欄位（名稱看不出來就給「申請內容」） */
export const suggestFields = (name) => kindOf(name)?.fields || ['申請內容'];
/** 「要填什麼」的建議（還沒加的；附件另外問、領取品項倉庫會自動加） */
export const fieldSuggestions = (ans = {}, rows = []) => {
  const have = new Set(rows.map((f) => f.label));
  return suggestFields(ans.name).filter((x) => !have.has(x) && !(ans.stock && /品項/.test(x)) && guessFieldType(x) !== 'file');
};
/** 附件叫什麼（依名稱） */
export function attachLabel(name) {
  const s = String(name || '');
  if (/報修|維修|修繕|故障|清潔/.test(s)) return '現場照片';
  if (/採購|購買|請購/.test(s)) return '報價單';
  if (/請假|休假/.test(s)) return '證明文件';
  return '附件';
}

/** 超過期限怎麼辦（聊天裡的選項） */
export const DEADLINE_ACTS = { remind: '🔔 再提醒一次', reassign: '🧑‍🤝‍🧑 轉給他的職務代理人', escalate: '📈 一段一段來（提醒 → 轉代理人 → 通知他的主管）', pass: '✅ 自動通過' };
/** 📈 一段一段來：N 天再提醒 → 大約兩倍轉給職務代理人 → 再兩倍通知負責的人的主管（3 → 7 → 14 天） */
export function escalateTimeout(days) {
  const n2 = nextLevelAfter(days);
  const n3 = nextLevelAfter(n2);
  return {
    after: Number(days), unit: 'day', action: 'remind',
    then: [{ after: n2, unit: 'day', action: 'reassign', deputy: true, targets: [] }, { after: n3, unit: 'day', action: 'notify', targets: [ASSIGNEE_SUPERVISOR] }],
  };
}
/** 聊天選項上的字：「📈 3 天提醒 → 7 天轉代理人 → 14 天通知他的主管」 */
export const deadlineActText = (key, days) => {
  if (key !== 'escalate' || !days) return DEADLINE_ACTS[key] || '';
  const to = escalateTimeout(days);
  return `📈 ${days} 天提醒 → ${to.then[0].after} 天轉代理人 → ${to.then[1].after} 天通知他的主管`;
};
export const DEADLINE_DAYS = [1, 2, 3, 7];

/** 能拿來當條件的欄位：數字（含領取品項的總數量）、下拉選單、是／否 */
export function condChoices(ans = {}) {
  const out = [];
  if (ans.stock) out.push({ label: '領取品項', kind: 'num', note: '總數量' });
  (ans.fields || []).forEach((f) => {
    const kind = f.type === 'stepper' ? 'num' : f.type === 'select' ? 'choice' : f.type === 'check' ? 'check' : null;
    if (kind && f.label) out.push({ label: f.label, kind, options: kind === 'choice' ? ans[`opt:${f.label}`] || [] : undefined });
  });
  return out;
}
/** 「預估金額 大於 10000」 */
export function condText(ans = {}) {
  const c = condChoices(ans).find((x) => x.label === ans.cond);
  const r = ans.condRule;
  if (!c || !r) return '';
  const op = (COND_OPS[c.kind] || []).find(([k]) => k === r.op)?.[1] || '';
  if (c.kind === 'choice') return `「${c.label}」${op}「${r.value}」`;
  return `「${c.label}」${c.note ? `的${c.note}` : ''}${op}${NO_VALUE_OPS.includes(r.op) ? '' : ` ${r.value}`}`;
}
/** 欄位改了以後，用不到的條件答案拿掉（欄位不在了、種類變了） */
export function pruneAnswers(ans = {}) {
  if (!ans.cond) return ans;
  const c = condChoices(ans).find((x) => x.label === ans.cond);
  if (c && ans.condKind === undefined) ans.condKind = c.kind; // 剛選的
  const ok = c && ans.condKind === c.kind && (c.kind !== 'choice' || !ans.condRule || (c.options || []).includes(ans.condRule.value));
  if (!c) { delete ans.cond; delete ans.condRule; delete ans.condKind; }
  else if (!ok) { delete ans.condRule; ans.condKind = c.kind; }
  return ans;
}

/**
 * 建議單號前綴（2–4 個英文字母、不跟別的流程重複；用過的也不行）
 * @param {string} name
 * @param {Iterable<string>} used 已經用掉的前綴（含已刪除的流程）
 */
export function suggestPrefix(name, used = []) {
  const taken = new Set([...used].map((p) => String(p || '').toUpperCase()));
  const base = kindOf(name)?.prefix;
  const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (base) {
    if (!taken.has(base)) return base;
    if (base.length < 4) for (const c of L) if (!taken.has(base + c)) return base + c;
  }
  for (const a of L) for (const b of L) if (!taken.has(`A${a}${b}`)) return `A${a}${b}`;
  return 'AZZZ';
}

/** 欄位名稱 → 猜種類（猜錯可以在聊天裡改） */
export function guessFieldType(label, { stock = false } = {}) {
  const s = String(label || '');
  if (/附件|照片|檔案|證明|圖片|相片|掃描/.test(s)) return 'file';
  if (/是否|要不要|有無|需不需要|需要.*嗎/.test(s)) return 'check';
  if (/電話|分機|手機|聯絡方式/.test(s)) return 'phone';
  if (/日期|生日|期限|到期|哪一天/.test(s) || /^(開始|結束|出發|回程|返回|歸還|借用|上課)日$/.test(s)) return 'date';
  if (/時數/.test(s)) return 'stepper';
  if (/時間|幾點|時段/.test(s)) return 'time';
  if (/數量|人數|天數|次數|份數|張數|個數|幾個|幾人|幾天|金額|費用|價錢|單價|預算/.test(s)) return 'stepper';
  if (/單位|部門|科室/.test(s)) return 'unit';
  if (/代理人|聯絡人|負責人|經手人|姓名|陪同|同行/.test(s)) return 'person';
  if (/品項/.test(s)) return stock ? 'itemlist' : 'text';
  if (/假別|類別|種類|類型|方式|車種|項目別|等級/.test(s)) return 'select';
  if (/地點|地址|目的地|位置|場所/.test(s)) return 'text';
  if (/事由|原因|說明|內容|用途|描述|備註|狀況|理由|目的|需求/.test(s)) return 'textarea';
  return 'text';
}

/** 下拉選單的建議選項（猜不到就空的，讓使用者自己打） */
export function suggestOptions(label) {
  const s = String(label || '');
  if (/假別/.test(s)) return ['特休', '事假', '病假', '公假', '喪假', '婚假', '補休'];
  if (/交通/.test(s)) return ['自行開車', '公務車', '大眾運輸', '高鐵', '飛機'];
  if (/車種/.test(s)) return ['小客車', '九人座', '貨車'];
  if (/方式/.test(s)) return ['方式一', '方式二'];
  return [];
}

/** 「假別、開始日期，天數／事由」→ ['假別','開始日期','天數','事由']（去掉重複、空白、太長的截到 20 字） */
export function splitList(text) {
  const out = [];
  String(text || '').split(/[、，,；;／/\n\t]+|\s{2,}/).map((x) => x.trim()).filter(Boolean).forEach((x) => {
    const v = x.slice(0, 20);
    if (!out.includes(v)) out.push(v);
  });
  return out;
}

/**
 * 依目前的答案，列出要問的問題（照順序）
 * @param {object} ans
 * @param {{ warehouses?: object[], templates?: object[] }} ctx
 */
export function wizardSteps(ans = {}, { warehouses = [], templates = [] } = {}) {
  const tpl = ans.tpl ? templates.find((t) => t.id === ans.tpl) : null;
  if (tpl) {
    return ['tpl', 'name', 'icon', ...(tpl.flow?.inventory?.enabled && warehouses.length ? ['stock'] : []), ...tplOpenTasks(tpl).map((t) => `tplwho:${t.id}`)];
  }
  const steps = ['name', 'icon'];
  if (warehouses.length) steps.push('stock');
  steps.push('fields', 'attach');
  (ans.fields || []).filter((f) => f.type === 'select').forEach((f) => steps.push(`opt:${f.label}`));
  steps.push('who');
  for (let i = 0; i < WIZ_MAX_APPROVERS; i += 1) {
    steps.push(`appr${i}`);
    if (!(`appr${i}` in ans) || !ans[`appr${i}`]) break; // 還沒答、或「不用／沒有了」：後面不用再問
  }
  // 🔀 條件：有數字、下拉選單、是／否的欄位才問
  if (condChoices(ans).length) {
    steps.push('cond');
    if (ans.cond) steps.push('condRule', 'condWho');
  }
  steps.push('exec');
  if ((ans.exec || []).length) steps.push('action');
  steps.push('confirm');
  if (!ans.confirm) steps.push('notify');
  // ⏰ 期限：有人要審、要辦才問
  if (approversOf(ans).length || (ans.exec || []).length || (ans.cond && ans.condWho)) {
    steps.push('deadline');
    if (ans.deadline) steps.push('deadlineAct');
  }
  if (wizTextSlots(ans).length) steps.push('texts'); // 🔘 按鈕與通知要用什麼字
  return steps;
}

/** 這一題答了沒（'' 和 false、[] 也算答了：表示「不用」） */
export const answered = (ans, step) => step in (ans || {}) && ans[step] !== undefined && ans[step] !== null;

/** 現在要問哪一題：改答案中的那一題；不然是第一個還沒答的；全部答完＝null */
export function currentStep(ans, ctx, editing = '') {
  const steps = wizardSteps(ans, ctx);
  if (editing && steps.includes(editing)) return editing;
  return steps.find((s) => !answered(ans, s)) || null;
}

/** 「← 上一步」要改哪一題：現在這題（或最後的總覽）前面最近一個答過的；沒有＝'' */
export function prevStep(ans, ctx, editing = '') {
  const steps = wizardSteps(ans, ctx);
  const cur = currentStep(ans, ctx, editing);
  for (let i = (cur ? steps.indexOf(cur) : steps.length) - 1; i >= 0; i -= 1) if (answered(ans, steps[i])) return steps[i];
  return '';
}

/** 依序審核的人 */
export function approversOf(ans) {
  const out = [];
  for (let i = 0; i < WIZ_MAX_APPROVERS; i += 1) {
    const v = ans[`appr${i}`];
    if (!v) break;
    out.push(v);
  }
  return out;
}

/**
 * 答案 → 流程草稿
 * @param {object} ans
 * @param {{ blank: object, makeId: () => string, makeKey: () => string, usedPrefixes?: string[], templates?: object[], fromTemplate?: Function }} deps
 *   blank：空白流程（blankWorkflow()）；fromTemplate(base, tpl)：用模板當基底（applyTemplateAsBase）
 */
export function buildWizardDraft(ans, { blank, makeId, makeKey, usedPrefixes = [], templates = [], fromTemplate = null }) {
  const name = String(ans.name || '').trim().slice(0, 20);
  const base = {
    ...JSON.parse(JSON.stringify(blank)),
    name, icon: ans.icon || suggestIcon(name),
    prefix: ans.prefix || suggestPrefix(name, usedPrefixes),
    category: suggestCategory(name),
  };
  const tpl = ans.tpl ? templates.find((t) => t.id === ans.tpl) : null;
  if (tpl && fromTemplate) {
    const d = fromTemplate(base, tpl);
    Object.assign(d, { name, icon: ans.icon || tpl.icon || d.icon, prefix: base.prefix });
    if (ans.stock && d.inventory?.enabled) { d.inventory.warehouse_id = ans.stock; d.inventory.warehouse_ids = [ans.stock]; }
    // 聊天裡補的處理人：模板和草稿的步驟一格對一格（換了代碼，順序不變）
    (tpl.flow?.stages || []).forEach((st, si) => (st.tasks || []).forEach((t, ti) => {
      const v = ans[`tplwho:${t.id}`];
      const nt = d.stages?.[si]?.tasks?.[ti];
      if (nt && Array.isArray(v) && v.length) nt.assignees = [...v];
    }));
    return d;
  }

  /* ---------- 欄位 ---------- */
  pruneAnswers(ans);
  const fields = [];
  const keyOf = {}; // 欄位名稱 → 代碼（條件用）
  let itemKey = '';
  if (ans.stock) {
    itemKey = makeKey();
    keyOf['領取品項'] = itemKey;
    fields.push({ key: itemKey, label: '領取品項', type: 'itemlist', required: true, options: [], max: 99 });
  }
  (ans.fields || []).forEach((f) => {
    if (ans.stock && f.type === 'itemlist') return; // 已經有「領取品項」
    const key = makeKey();
    const label = String(f.label || '').trim().slice(0, 20);
    if (!label) return;
    const type = f.type || 'text';
    keyOf[label] = key;
    const field = { key, label, type, required: typeof f.required === 'boolean' ? f.required : !['check', 'file'].includes(type) };
    if (type === 'select') field.options = (ans[`opt:${f.label}`] || []).slice(0, 50);
    else if (type === 'itemlist') Object.assign(field, { options: ans[`opt:${f.label}`] || ['選項一', '選項二'], max: 99 });
    else if (type === 'stepper') {
      const money = /金額|費用|價錢|單價|預算/.test(label);
      Object.assign(field, money ? { min: 0, max: 10000000, default: 0 } : { min: /時數/.test(label) ? 0 : 1, max: 999, default: /時數/.test(label) ? 0 : 1 });
    } else if (type === 'textarea') Object.assign(field, { maxLength: 500, placeholder: '' });
    else if (['text', 'person', 'unit', 'phone'].includes(type)) field.placeholder = '';
    else if (type === 'file') field.maxFiles = 5;
    if (type === 'textarea' && /備註|說明/.test(label) && typeof f.required !== 'boolean') field.required = false;
    fields.push(field);
  });
  if (ans.attach && !fields.some((f) => f.type === 'file')) {
    fields.push({ key: makeKey(), label: attachLabel(name), type: 'file', required: ans.attach === 'required', maxFiles: 5 });
  }
  if (!fields.length) fields.push({ key: makeKey(), label: '申請內容', type: 'textarea', required: true, maxLength: 500, placeholder: '' });

  /* ---------- 步驟 ---------- */
  const stages = [];
  const approvers = approversOf(ans);
  let deductId = '';
  if (approvers.length) {
    const many = approvers.length > 1;
    const t = { id: makeId(), type: 'APPROVE', label: many ? `${name}審核`.slice(0, 20) : (approvers[0] === UNIT_SUPERVISOR ? '主管審核' : `${name}審核`.slice(0, 20)), assignees: approvers, mode: many ? 'sequential' : 'any', notify_assignee: true };
    stages.push({ tasks: [t] });
    deductId = t.id;
  }
  const cond = condChoices(ans).find((x) => x.label === ans.cond);
  if (cond && ans.condRule && ans.condWho && keyOf[cond.label]) {
    const r = ans.condRule;
    const rule = { field: keyOf[cond.label], op: r.op, ...(NO_VALUE_OPS.includes(r.op) ? {} : { value: cond.kind === 'num' ? Number(r.value) : String(r.value) }) };
    // 符合才多這一關；不符合直接往下走
    stages.push({ when: [rule], else: 'skip', tasks: [{ id: makeId(), type: 'APPROVE', label: '加一關審核', assignees: [ans.condWho], mode: 'any', notify_assignee: true }] });
  }
  if ((ans.exec || []).length) {
    const t = { id: makeId(), type: 'EXECUTE', label: (ans.stock ? '備貨發放' : '承辦處理'), assignees: [...ans.exec], mode: 'any', action_text: String(ans.action || '完成').slice(0, 10), require_note: false, notify_assignee: true };
    stages.push({ tasks: [t] });
    deductId = t.id;
  }
  if (ans.confirm) {
    const t = { id: makeId(), type: 'CONFIRM', label: `確認${String(ans.confirm).replace(/^已/, '')}`.slice(0, 20), assignees: [APPLICANT], mode: 'any', action_text: String(ans.confirm).slice(0, 10), problem_notify: ans.stock ? [WAREHOUSE_MANAGERS] : [], notify_assignee: true };
    stages.push({ tasks: [t] });
    deductId = t.id;
  } else if (ans.notify) {
    stages.push({ tasks: [{ id: makeId(), type: 'NOTIFY', label: '通知申請人結果', targets: [APPLICANT] }] });
  }

  // 🔘 按鈕與通知文字（沒改＝預設）
  stages.forEach((st) => st.tasks.forEach((t) => {
    const set = (k, v) => { if (v) t[k] = v; };
    if (t.type === 'APPROVE') { set('approve_text', textOf(ans, 'approve_text')); set('reject_text', textOf(ans, 'reject_text')); }
    if (t.type === 'CONFIRM') { set('problem_text', textOf(ans, 'problem_text')); set('notify_text', textOf(ans, 'confirm_notify')); }
    if (t.type === 'NOTIFY') set('notify_text', textOf(ans, 'notify_text'));
  }));

  // ⏰ 期限：審核、處理都套用（申請人自己確認的不套）
  if (ans.deadline && DEADLINE_ACTS[ans.deadlineAct]) {
    stages.forEach((st) => st.tasks.forEach((t) => {
      if (t.type !== 'APPROVE' && t.type !== 'EXECUTE') return;
      t.timeout = ans.deadlineAct === 'escalate' ? escalateTimeout(ans.deadline)
        : { after: Number(ans.deadline), unit: 'day', action: ans.deadlineAct, ...(ans.deadlineAct === 'reassign' ? { deputy: true, targets: [] } : {}) };
    }));
  }

  const d = {
    ...base,
    start_by: (ans.who || []).length ? [...ans.who] : [EVERYONE],
    fields,
    summary_fields: fields.filter((f) => !['file', 'check'].includes(f.type)).slice(0, 2).map((f) => f.key),
    stages,
  };
  if (ans.stock) {
    const reason = fields.find((f) => f.type === 'textarea');
    d.inventory = { ...d.inventory, enabled: true, warehouse_id: ans.stock, warehouse_ids: [ans.stock], item_field: itemKey, qty_field: '', deduct_task_id: deductId };
    d.quota = { enabled: true, item_field: itemKey, qty_field: '', reason_field: reason?.key || '' };
  }
  return d;
}
