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
 *   stock    從哪個倉庫領（'' ＝不用）；請假、出差這類業務不問（noStockKind）
 *   who      誰可以申請 slot[]
 *   appr0…   第幾位審核（slot；'' ＝不用／沒有了）
 *   cond     🔀 依哪個欄位多加一關審核（欄位名稱；'' ＝不用）
 *   condRule 條件 { op, value }（例如 { op: 'gt', value: 10000 }）
 *   condWho  符合時多一關誰審核（slot）
 *   rejects  🚫 什麼情況不能送出（選填的小問題：在「誰可以申請」下面，點了才問；沒點＝沒有這個答案）
 *            [{ kind: 'time', type: 'overlap'|'count', n?, per? } | { kind: 'quota' } | { kind: 'field', label, op, value? }]
 *            → 申請後面接「🔀 條件 → 🚫 駁回」（送出時就擋下來）；選了 📊 超過單位上限＝不給主管超量審核，直接不能送出
 *   exec     核准後誰去辦 slot[]（[] ＝不用）
 *   action   辦好按什麼（按鈕文字）
 *   confirm  申請人最後確認的按鈕文字（'' ＝不用）
 *   notify   辦好（或審核通過）通知申請人（true／false）；沒有人審、沒有人辦就不問
 *   deadline ⏰ 審核、處理的期限（天；0 ＝不用）
 *   deadlineAct 超過期限怎麼辦：'remind' 再提醒／'reassign' 轉給職務代理人／'escalate' 一段一段來（提醒 → 轉代理人 → 通知他的主管）／'pass' 自動通過
 *   extras   🔖 每一步旁邊的書籤（選填，點了才有）：{ appr|condWho|exec|confirm: { fill?, when?, deadline? } }
 *            fill     ✏️ 這一步要填的資料 [{ label, type, required }]（輪到的人按下去時跳出來填）
 *            when     🔀 只在符合時才要這一步 { label, op, value? }（不符合就跳過）
 *            deadline ⏰ 這一步自己的期限 { days, act }（days 0 ＝這一步不設；沒設＝照上面「處理期限」的回答）
 */
import { APPLICANT, EVERYONE, UNIT_SUPERVISOR, WAREHOUSE_MANAGERS, ASSIGNEE_SUPERVISOR } from './assignees.js';
import { COND_OPS, NO_VALUE_OPS, nextLevelAfter, TIME_PREFIX, QUOTA_FIELD } from './conditions.js';
import { guessConflict, RULE_N, RULE_PERIODS } from './conflicts.js';
import { addQuotaGate, waitFieldFor } from './workflows.js';
import { NOTIFY_TEXT_MAX } from './notify-vars.js';
import { opMenu } from './wizard-ops.js';
import { describeWhen, stagesBeforeHuman, allStageTasks, leafRules } from './conditions.js';
import { scopeText } from './conflicts.js';

/** 模板裡還沒指定人的步驟（例如「報修」的維修處理）：聊天裡接著問 */
export const tplOpenTasks = (tpl) => (tpl?.flow?.stages || []).flatMap((st) => st.tasks || [])
  .filter((t) => ['APPROVE', 'EXECUTE', 'CONFIRM'].includes(t.type) && !(t.assignees || []).length);

/** 最多排幾位審核 */
export const WIZ_MAX_APPROVERS = 20; // 一位一位問「還要誰接著審」，答「沒有了」就停

/** 名稱裡的字 → 建議：圖示、單號前綴、分類、要填的欄位 */
const KINDS = [
  { re: /請假|休假|假單/, noStock: true, icon: '🏖️', prefix: 'LV', category: '人事', fields: ['假別', '開始日期', '結束日期', '天數', '事由', '職務代理人'], confirm: ['已銷假', '已交接'], approve: ['准假', '不准假'], done: '假放完了', problem: '假期有變動' },
  { re: /出差/, noStock: true, icon: '✈️', prefix: 'BT', category: '人事', fields: ['出差地點', '出發日期', '回程日期', '交通方式', '事由'], confirm: ['已回來', '已交報告'], done: '出差辛苦了', problem: '行程有變' },
  { re: /加班/, noStock: true, icon: '🌙', prefix: 'OT', category: '人事', fields: ['加班日期', '開始時間', '結束時間', '時數', '事由'], confirm: ['已加完班'], done: '加班時間到了', problem: '時數有變' },
  { re: /用車|派車|公務車|車輛/, noStock: true, icon: '🚗', prefix: 'CAR', category: '借用', fields: ['用車日期', '出發時間', '目的地', '人數', '事由'], confirm: ['已還車', '已拿到鑰匙'], done: '用車時間到了', problem: '車子有狀況' },
  { re: /會議室|場地|教室|借用/, noStock: true, icon: '🏢', prefix: 'MR', category: '借用', fields: ['借用日期', '開始時間', '結束時間', '人數', '用途'], confirm: ['已歸還', '已用完'], done: '借用時間到了', problem: '場地有問題' },
  { re: /採購|購買|請購|買/, icon: '🛒', prefix: 'PO', category: '採購', fields: ['品名', '數量', '預估金額', '用途', '附件'], confirm: ['已收到'], done: '東西到了', problem: '東西有問題' },
  { re: /報修|維修|修繕|故障/, icon: '🔧', prefix: 'RP', category: '設施維修', fields: ['地點', '狀況描述', '照片'], confirm: ['已修好'], done: '修好了', problem: '還沒修好' },
  { re: /領用|領取|領料|耗材/, icon: '📦', prefix: 'WR', category: '物品領用', fields: ['用途'], confirm: ['已領到'] },
  { re: /訓練|課程|研習|進修|教育/, noStock: true, icon: '🎓', prefix: 'TR', category: '教育訓練', fields: ['課程名稱', '上課日期', '地點', '費用', '說明'], confirm: ['已上完課', '已交心得'], done: '課程結束了', problem: '課程有變' },
  { re: /用印|蓋章|印章/, noStock: true, icon: '🧾', prefix: 'SE', category: '文書', fields: ['文件名稱', '用印日期', '份數', '用途'], confirm: ['已用印', '已取回'], done: '用印好了', problem: '還沒拿到' },
  { re: /清潔|打掃/, icon: '🧹', prefix: 'CL', category: '環境', fields: ['地點', '日期', '說明'] },
  { re: /餐|便當|訂餐/, icon: '🍱', prefix: 'ML', category: '餐飲', fields: ['用餐日期', '份數', '備註'], confirm: ['已收到'] },
  { re: /藥/, icon: '💊', prefix: 'MD', category: '', fields: ['藥品名稱', '數量', '用途'], confirm: ['已領到'] },
  { re: /列印|影印|印刷/, icon: '🖨️', prefix: 'PR', category: '文書', fields: ['文件名稱', '份數', '日期', '說明'], confirm: ['已拿到'] },
  { re: /鑰匙|門禁|磁卡/, noStock: true, icon: '🔑', prefix: 'KY', category: '借用', fields: ['借用日期', '歸還日期', '用途'], confirm: ['已歸還'], done: '借用時間到了', problem: '還不能還' },
];
const kindOf = (name) => KINDS.find((k) => k.re.test(String(name || ''))) || null;
/** 這種業務不會從倉庫領東西（請假、出差、借會議室…）：不問「要從倉庫領嗎」 */
export const noStockKind = (name) => !!kindOf(name)?.noStock;
export { waitFieldFor };

/** 數字條件的例子：看欄位名稱（「天數」不要寫「例如 10000」） */
export function numExample(label = '', { reject = false } = {}) {
  const s = String(label);
  if (/金額|費用|價|元|預算/.test(s)) return reject ? 50000 : 10000;
  if (/天數|天/.test(s)) return reject ? 14 : 3;
  if (/時數|小時/.test(s)) return reject ? 12 : 8;
  if (/人數/.test(s)) return 20;
  if (/次數/.test(s)) return 3;
  return 10;
}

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
    out.push({ key: 'confirm_notify', label: `請申請人按「${ans.confirm}」時，通知他說`, ph: `請確認${String(ans.confirm).replace(/^已/, '')}`, max: NOTIFY_TEXT_MAX, hint: ans.stock ? '例：東西備好了，請於{最近的週三} 下午 2 點到倉庫領取，領到請按確認（{最近的週三} 會換成日期）' : `例：${k?.done || '處理好了'}，請按「${ans.confirm}」` });
    out.push({ key: 'problem_text', label: '申請人回報有問題的按鈕', ph: '有問題', max: 10, hint: ans.stock ? '例：沒領到' : `例：${k?.problem || '還沒好'}` });
  }
  if (!ans.confirm && ans.notify && hasWork(ans)) out.push({ key: 'notify_text', label: '通知申請人的話', ph: '通知申請人結果', max: NOTIFY_TEXT_MAX, hint: k?.approve ? '例：假單已核准' : '例：您的申請已辦好' });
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
/** 「「預估金額」大於 10000」 */
function ruleText(c, r) {
  const op = (COND_OPS[c.kind] || []).find(([k]) => k === r.op)?.[1] || '';
  if (c.kind === 'choice') return `「${c.label}」${op}「${r.value}」`;
  const v = NO_VALUE_OPS.includes(r.op) ? '' : ` ${r.value === '' || r.value === undefined ? '？' : r.value}`;
  return `「${c.label}」${c.note ? `的${c.note}` : ''}${op}${v}`;
}
export function condText(ans = {}) {
  const c = condChoices(ans).find((x) => x.label === ans.cond);
  return c && ans.condRule ? ruleText(c, ans.condRule) : '';
}

/* ---------- 🚫 什麼情況不能送出（選填的小問題） ---------- */
const NUM_OPS = ['gt', 'gte', 'lt', 'lte', 'eq'];
/** 有日期欄位才能看時間 */
const hasDate = (ans) => (ans.fields || []).some((f) => f.type === 'date' && f.label);
/** 可以選哪些：🚦 送出時檢查（時間、超過上限）、📝 申請內容（數字、下拉選單、是／否） */
export function rejectChoices(ans = {}) {
  const checks = [];
  if (hasDate(ans)) checks.push({ kind: 'time', type: 'overlap' }, { kind: 'time', type: 'count', n: 2, per: 'month' });
  if (ans.stock) checks.push({ kind: 'quota' });
  const fields = [];
  condChoices(ans).forEach((c) => {
    if (c.kind === 'num') fields.push({ kind: 'field', label: c.label, op: 'gt', value: '' });
    else if (c.kind === 'choice') (c.options || []).forEach((o) => fields.push({ kind: 'field', label: c.label, op: 'eq', value: o }));
    else if (c.kind === 'check') fields.push({ kind: 'field', label: c.label, op: 'on' }, { kind: 'field', label: c.label, op: 'off' });
  });
  return { checks, fields };
}
/** 同一個（已經加過的不能再加）：時間看種類、數字欄位一個欄位一條、下拉看選項、是／否一個欄位一條 */
export function sameReject(a, b, ans = {}) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'quota') return true;
  if (a.kind === 'time') return a.type === b.type;
  if (a.label !== b.label) return false;
  const c = condChoices(ans).find((x) => x.label === a.label);
  return c?.kind === 'choice' ? String(a.value) === String(b.value) : true;
}
/** 「⏱️ 同一個人時間重疊」「🔢 同一個人每月超過 2 次」「📊 超過單位上限」「「天數」大於 14」 */
export function rejectText(r, ans = {}) {
  if (r?.kind === 'quota') return '📊 超過單位上限';
  if (r?.kind === 'time') return r.type === 'count' ? `🔢 同一個人${RULE_PERIODS[r.per] || '每月'}超過 ${r.n ?? RULE_N.count[2]} 次` : '⏱️ 同一個人時間重疊';
  const c = condChoices(ans).find((x) => x.label === r?.label);
  return c ? ruleText(c, r) : '';
}
/** 這一條還沒填完（數字還沒填） */
export const rejectUnfinished = (r, ans = {}) => r?.kind === 'field' && condChoices(ans).find((x) => x.label === r.label)?.kind === 'num' && !Number.isFinite(Number(r.value === '' ? NaN : r.value));
/** 還能用的（欄位改了、選項拿掉了、不從倉庫領了的拿掉） */
function rejectOk(r, ans) {
  if (r?.kind === 'quota') return !!ans.stock;
  if (r?.kind === 'time') return hasDate(ans) && ['overlap', 'count'].includes(r.type);
  const c = condChoices(ans).find((x) => x.label === r?.label);
  if (!c) return false;
  if (c.kind === 'num') return NUM_OPS.includes(r.op);
  if (c.kind === 'choice') return r.op === 'eq' && (c.options || []).includes(r.value);
  return ['on', 'off'].includes(r.op);
}

/** 欄位改了以後，用不到的條件答案拿掉（欄位不在了、種類變了） */
export function pruneAnswers(ans = {}) {
  if (Array.isArray(ans.rejects)) ans.rejects = ans.rejects.filter((r) => rejectOk(r, ans));
  Object.values(ans.extras || {}).forEach((x) => { // 🔖 條件的欄位不在了、種類變了、選項拿掉了 → 拿掉
    if (!x?.when) return;
    const c = condChoices(ans).find((y) => y.label === x.when.label);
    const ok = c && (!x.when.op || (c.kind === 'choice' ? x.when.op === 'eq' && (c.options || []).includes(x.when.value) : c.kind === 'check' ? ['on', 'off'].includes(x.when.op) : NUM_OPS.includes(x.when.op)));
    if (!ok) delete x.when;
  });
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
/** 有人要審核或去辦 */
/* ---------- 🔖 每一步旁邊的書籤：✏️ 要填的資料、🔀 條件、⏰ 期限 ---------- */
export const EXTRA_KINDS = {
  fill: { icon: '✏️', tab: '填寫', name: '這一步要填的資料', ask: '需要額外填寫資料？', on: '要填：' },
  when: { icon: '🔀', tab: '條件', name: '什麼時候才要這一步', ask: '只在某些情況才需要？', on: '只在', after: '時' },
  deadline: { icon: '⏰', tab: '期限', name: '這一步的期限', ask: '需要期限？', on: '期限：' },
};
/** 步驟名稱（書籤標題、草稿共用） */
export const apprLabel = (ans = {}) => {
  const name = String(ans.name || '').trim().slice(0, 20);
  return approversOf(ans).length > 1 || approversOf(ans)[0] !== UNIT_SUPERVISOR ? `${name}審核`.slice(0, 20) : '主管審核';
};
export const execLabel = (ans = {}) => (ans.stock ? '備貨發放' : '承辦處理');
export const confirmLabel = (ans = {}) => `確認${String(ans.confirm || '').replace(/^已/, '')}`.slice(0, 20);
/** 聊天裡哪一題的回答代表流程的哪一步（有答才算）：書籤掛在那個回答旁邊 */
export function extraKeyOf(step, ans = {}) {
  if (step === 'appr0') return ans.appr0 ? 'appr' : '';
  if (step === 'condWho') return ans.cond && ans.condWho ? 'condWho' : '';
  if (step === 'exec') return (ans.exec || []).length ? 'exec' : '';
  if (step === 'confirm') return ans.confirm ? 'confirm' : '';
  return '';
}
/** 這一步叫什麼 */
export const extraStepName = (key, ans = {}) => ({ appr: apprLabel(ans), condWho: '加一關審核', exec: execLabel(ans), confirm: confirmLabel(ans) }[key] || '');
/** 這一步可以加哪些書籤（「多一關審核」本來就是有條件的；沒有可以當條件的欄位就不給條件） */
export const extraKinds = (key, ans = {}) => ['fill', ...(key !== 'condWho' && condChoices(ans).length ? ['when'] : []), 'deadline'];
/** 這一步的期限可以怎麼處理（申請人自己確認：提醒、自動算確認） */
export const extraDeadlineActs = (key) => (key === 'confirm' ? ['remind', 'pass'] : Object.keys(DEADLINE_ACTS));
/** 欄位名稱都用掉哪些（申請人填的、領取品項、附件、各步驟要填的） */
export function usedLabels(ans = {}, skip = null) {
  const out = [...(ans.fields || []).map((f) => f.label), ...(ans.stock ? ['領取品項'] : []), ...(ans.attach ? [attachLabel(ans.name)] : [])];
  Object.values(ans.extras || {}).forEach((x) => (x?.fill || []).forEach((f) => { if (f !== skip) out.push(f.label); }));
  return out.map((x) => String(x || '').trim()).filter(Boolean);
}
const FILL_SUGGEST = {
  appr: [['審核意見', 'textarea']],
  condWho: [['審核意見', 'textarea']],
  exec: [['處理結果', 'text'], ['完成日期', 'date'], ['經手人', 'person'], ['費用', 'stepper'], ['照片', 'file']],
  confirm: [['完成日期', 'date'], ['意見', 'textarea']],
};
/** ✏️ 建議的欄位（還沒用過的） */
export function extraFillSuggestions(key, ans = {}) {
  const used = new Set(usedLabels(ans));
  return (FILL_SUGGEST[key] || []).filter(([l]) => !used.has(l)).map(([label, type]) => ({ label, type }));
}
/** 書籤上的字：「處理結果、完成日期」「「天數」大於 3」「3 天・🔔 再提醒一次」 */
export function extraText(key, kind, ans = {}) {
  const x = ans.extras?.[key] || {};
  if (kind === 'fill') return (x.fill || []).map((f) => f.label).filter(Boolean).join('、');
  if (kind === 'when') { const c = condChoices(ans).find((y) => y.label === x.when?.label); return c && x.when.op ? ruleText(c, x.when) : ''; }
  if (kind === 'deadline') {
    if (!x.deadline) return '';
    if (!x.deadline.days) return '不設期限';
    return `${Number(x.deadline.days) === 7 ? '1 週' : `${x.deadline.days} 天`}・${String(deadlineActText(x.deadline.act, x.deadline.days)).replace(/^\S+\s/, '')}`;
  }
  return '';
}
/** 這個書籤有沒有設 */
export const extraSet = (key, kind, ans = {}) => !!extraText(key, kind, ans);

export const hasWork = (ans = {}) => !!(approversOf(ans).length || (ans.exec || []).length || (ans.cond && ans.condWho));

export function wizardSteps(ans = {}, { warehouses = [], templates = [] } = {}) {
  const tpl = ans.tpl ? templates.find((t) => t.id === ans.tpl) : null;
  if (tpl) {
    return ['tpl', 'name', 'icon', ...(tpl.flow?.inventory?.enabled && warehouses.length ? ['stock'] : []), ...tplOpenTasks(tpl).map((t) => `tplwho:${t.id}`)];
  }
  const steps = ['name', 'icon'];
  if (warehouses.length && (!noStockKind(ans.name) || ans.stock)) steps.push('stock'); // 請假、出差…不問（已經選了倉庫的照樣顯示，才改得掉）
  steps.push('fields');
  (ans.fields || []).filter((f) => f.type === 'select').forEach((f) => steps.push(`opt:${f.label}`)); // 下拉選單：緊接著問選項
  steps.push('attach');
  steps.push('who');
  if (Array.isArray(ans.rejects)) steps.push('rejects'); // 🚫 選填的小問題：點了才有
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
  if (!ans.confirm && hasWork(ans)) steps.push('notify'); // 沒有人審、沒有人辦：不用問「要通知申請人嗎」
  // ⏰ 期限：有人要審、要辦才問
  if (hasWork(ans)) {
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
 * 單據卡片、通知上的一行摘要用哪幾欄：短的欄位前 4 個（多行文字、附件、是／否、姓名不放）
 *   請假＝「特休：12/21（一）～12/23（三）・3 天」
 */
const summaryKeys = (fields) => {
  const own = fields.filter((f) => !f.fill_at); // 途中才填的不放（送出時還沒有）
  const keys = own.filter((f) => !['file', 'check', 'textarea', 'person'].includes(f.type)).slice(0, 4).map((f) => f.key);
  return keys.length ? keys : own.slice(0, 1).map((f) => f.key);
};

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
    itemKey = makeKey('領取品項');
    keyOf['領取品項'] = itemKey;
    fields.push({ key: itemKey, label: '領取品項', type: 'itemlist', required: true, options: [], max: 99 });
  }
  const mkField = (f, label) => {
    const key = makeKey(label); // 同一個名字＝同一個代碼（改前面的回答重組時，在流程上改的還對得上）
    const type = f.type || 'text';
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
    return field;
  };
  (ans.fields || []).forEach((f) => {
    if (ans.stock && f.type === 'itemlist') return; // 已經有「領取品項」
    const label = String(f.label || '').trim().slice(0, 20);
    if (!label) return;
    const field = mkField(f, label);
    keyOf[label] = field.key;
    fields.push(field);
  });
  if (ans.attach && !fields.some((f) => f.type === 'file')) {
    fields.push({ key: makeKey(attachLabel(name)), label: attachLabel(name), type: 'file', required: ans.attach === 'required', maxFiles: 5 });
  }
  if (!fields.length) fields.push({ key: makeKey('申請內容'), label: '申請內容', type: 'textarea', required: true, maxLength: 500, placeholder: '' });

  /* ---------- 步驟 ---------- */
  const stages = [];
  const approvers = approversOf(ans);
  const taskOf = {}; // 🔖 書籤要掛在哪一步：appr、condWho、exec、confirm
  let deductId = '';
  if (approvers.length) {
    const many = approvers.length > 1;
    const t = { id: makeId('appr'), type: 'APPROVE', label: apprLabel(ans), assignees: approvers, mode: many ? 'sequential' : 'any', notify_assignee: true };
    stages.push({ tasks: [t] });
    deductId = t.id;
    taskOf.appr = t;
  }
  const cond = condChoices(ans).find((x) => x.label === ans.cond);
  if (cond && ans.condRule && ans.condWho && keyOf[cond.label]) {
    const r = ans.condRule;
    const rule = { field: keyOf[cond.label], op: r.op, ...(NO_VALUE_OPS.includes(r.op) ? {} : { value: cond.kind === 'num' ? Number(r.value) : String(r.value) }) };
    // 符合才多這一關；不符合直接往下走
    taskOf.condWho = { id: makeId('condWho'), type: 'APPROVE', label: '加一關審核', assignees: [ans.condWho], mode: 'any', notify_assignee: true };
    stages.push({ when: [rule], else: 'skip', tasks: [taskOf.condWho] });
  }
  if ((ans.exec || []).length) {
    const t = { id: makeId('exec'), type: 'EXECUTE', label: execLabel(ans), assignees: [...ans.exec], mode: 'any', action_text: String(ans.action || '完成').slice(0, 10), require_note: false, notify_assignee: true };
    stages.push({ tasks: [t] });
    deductId = t.id;
    taskOf.exec = t;
  }
  if (ans.confirm) {
    const t = { id: makeId('confirm'), type: 'CONFIRM', label: confirmLabel(ans), assignees: [APPLICANT], mode: 'any', action_text: String(ans.confirm).slice(0, 10), problem_notify: ans.stock ? [WAREHOUSE_MANAGERS] : [], notify_assignee: true };
    const wait = waitFieldFor(ans.confirm, fields);
    if (wait) t.wait_field = wait.key; // ⏳ 請假「結束日期」過了才請他按「已銷假」
    stages.push({ tasks: [t] });
    deductId = t.id;
    taskOf.confirm = t;
  } else if (ans.notify && hasWork(ans)) {
    taskOf.notify = { id: makeId('notify'), type: 'NOTIFY', label: '通知申請人結果', targets: [APPLICANT] };
    stages.push({ tasks: [taskOf.notify] });
  }

  // 🔘 按鈕與通知文字（沒改＝預設）
  stages.forEach((st) => st.tasks.forEach((t) => {
    const set = (k, v) => { if (v) t[k] = v; };
    if (t.type === 'APPROVE') { set('approve_text', textOf(ans, 'approve_text')); set('reject_text', textOf(ans, 'reject_text')); }
    if (t.type === 'CONFIRM') { set('problem_text', textOf(ans, 'problem_text')); set('notify_text', textOf(ans, 'confirm_notify')); }
    if (t.type === 'NOTIFY') set('notify_text', textOf(ans, 'notify_text'));
  }));

  // ⏰ 期限：審核、處理都套用（申請人自己確認的不套）
  const timeoutOf = (days, act) => (act === 'escalate' ? escalateTimeout(days)
    : { after: Number(days), unit: 'day', action: act, ...(act === 'reassign' ? { deputy: true, targets: [] } : {}) });
  if (ans.deadline && DEADLINE_ACTS[ans.deadlineAct]) {
    stages.forEach((st) => st.tasks.forEach((t) => {
      if (t.type !== 'APPROVE' && t.type !== 'EXECUTE') return;
      t.timeout = timeoutOf(ans.deadline, ans.deadlineAct);
    }));
  }

  /* ---------- 🔖 每一步的書籤：✏️ 這一步要填的資料、🔀 什麼時候才要這一步、⏰ 這一步的期限 ---------- */
  const taken = new Set(fields.map((f) => f.label));
  const freeLabel = (label) => { let l = label; for (let n = 2; taken.has(l); n++) l = `${label}${n}`.slice(0, 20); taken.add(l); return l; };
  Object.entries(taskOf).forEach(([key, t]) => {
    Object.defineProperty(t, 'wizKey', { value: key, enumerable: false, configurable: true }); // 總覽上的書籤找得到是哪一步（存檔時不會留下）
    const x = ans.extras?.[key];
    if (!x) return;
    (x.fill || []).forEach((f) => {
      const label = String(f.label || '').trim().slice(0, 20);
      if (label) fields.push({ ...mkField(f, freeLabel(label)), fill_at: t.id });
    });
    const c = x.when && key !== 'condWho' ? condChoices(ans).find((y) => y.label === x.when.label) : null;
    const st = stages.find((s) => s.tasks.includes(t));
    if (c && x.when.op && keyOf[c.label] && st && (c.kind !== 'num' || Number.isFinite(Number(x.when.value)))) {
      st.when = [{ field: keyOf[c.label], op: x.when.op, ...(NO_VALUE_OPS.includes(x.when.op) ? {} : { value: c.kind === 'num' ? Number(x.when.value) : String(x.when.value) }) }];
      st.else = 'skip'; // 不符合就跳過這一步
    }
    if (x.deadline && !x.deadline.days) delete t.timeout;
    else if (x.deadline && extraDeadlineActs(key).includes(x.deadline.act)) t.timeout = timeoutOf(x.deadline.days, x.deadline.act);
  });

  const d = {
    ...base,
    start_by: (ans.who || []).length ? [...ans.who] : [EVERYONE],
    fields,
    summary_fields: summaryKeys(fields),
    stages,
  };
  const rejects = (ans.rejects || []).filter((r) => rejectOk(r, ans) && !rejectUnfinished(r, ans));
  if (ans.stock) {
    const reason = fields.find((f) => f.type === 'textarea');
    d.inventory = { ...d.inventory, enabled: true, warehouse_id: ans.stock, warehouse_ids: [ans.stock], item_field: itemKey, qty_field: '', deduct_task_id: deductId };
    d.quota = { enabled: true, item_field: itemKey, qty_field: '', reason_field: reason?.key || '' };
    // 📊 超過單位上限：預設多一關「超量審核」（單位主管）；小問題選了「超過單位上限」＝直接不能送出
    if (!rejects.some((r) => r.kind === 'quota')) addQuotaGate(d);
  }
  // 🚫 什麼情況不能送出：申請後面接「🔀 條件 → 🚫 駁回」（送出時就擋下來，申請人當場看到原因）
  const rj = rejects.map((r) => {
    if (r.kind === 'quota') return { field: QUOTA_FIELD, op: 'over' };
    if (r.kind === 'time') {
      const [lo, hi, def] = RULE_N.count;
      const n = Math.min(hi, Math.max(lo, Math.round(Number(r.n) || def)));
      return r.type === 'count' ? { field: `${TIME_PREFIX}count`, op: 'hit', n, per: RULE_PERIODS[r.per] ? r.per : 'month' } : { field: `${TIME_PREFIX}overlap`, op: 'hit', n: 1 };
    }
    const c = condChoices(ans).find((x) => x.label === r.label);
    if (!keyOf[r.label]) return null;
    return { field: keyOf[r.label], op: r.op, ...(NO_VALUE_OPS.includes(r.op) ? {} : { value: c.kind === 'num' ? Number(r.value) : String(r.value) }) };
  }).filter(Boolean);
  if (rj.some((x) => x.field.startsWith(TIME_PREFIX))) {
    // ⏱️ 時間：用日期（時間）欄位、同一個申請人算
    d.conflict = { ...(d.conflict || {}), ...guessConflict(fields), same: ['@applicant'], enabled: true, rules: [] };
  }
  // 🚫 一條：箭頭上的條件；好幾條：同一個階段裡分岔（一欄放得下，不會一條一個階段拉很長）
  const rjTask = (i) => { const t = { id: makeId(`rj${i}`), type: 'REJECT', label: '駁回' }; Object.defineProperty(t, 'wizKey', { value: 'rejects', enumerable: false, configurable: true }); return t; };
  if (rj.length === 1) d.stages = [{ when: rj, tasks: [rjTask(0)] }, ...d.stages];
  else if (rj.length) d.stages = [{ tasks: rj.map((rule, i) => Object.assign(rjTask(i), { when: [rule] })) }, ...d.stages];
  // 📊 超量審核（聊天裡選了倉庫才有）：總覽上叫「quota」
  d.stages.forEach((st) => st.tasks.forEach((t) => { if (!t.wizKey && t.type === 'APPROVE' && leafRules(st.when).some((r) => r.field === QUOTA_FIELD)) Object.defineProperty(t, 'wizKey', { value: 'quota', enumerable: false, configurable: true }); }));
  // ⏰ 之後在流程上加的審核、處理也照「處理期限」的回答（wizard-ops.js；存檔時不會留下）
  if (ans.deadline && DEADLINE_ACTS[ans.deadlineAct]) Object.defineProperty(d, 'wizDeadline', { value: timeoutOf(ans.deadline, ans.deadlineAct), enumerable: false, configurable: true });
  return d;
}

/* ---------- 🎯 最後的整個流程：點一格＝「這一格要改哪裡？」，選了接著用聊天改 ---------- */
/** 點進去的那一格旁邊的「需要…？」：哪幾種步驟有哪幾個 */
export const TAB_TYPES = { APPROVE: ['fill', 'when', 'deadline'], EXECUTE: ['fill', 'when', 'deadline'], CONFIRM: ['fill', 'when', 'deadline'], NOTIFY: ['when'], REGISTER: ['when'] };
const FILL_TASK = ['APPROVE', 'EXECUTE', 'CONFIRM'];
/** 這幾格的「需要…？」用聊天回答裡的（ans.extras）；其他的直接改流程（op） */
export const EXTRA_KEYS = ['appr', 'condWho', 'exec', 'confirm'];
/**
 * 流程圖上的這一格是哪一個（點了要問什麼）
 *   'form' 申請人填寫｜'rejects' 不能送出／會被駁回｜'appr' 審核｜'condWho' 多一關｜'exec' 處理｜'confirm' 確認
 *   'notify' 通知申請人結果｜'quota' 超量審核｜'archive' 結案歸檔｜'pos:<階段>:<步驟>'（模板的步驟、其他）
 */
export function blockTarget(draft, si, ti, ans = {}) {
  const st = draft?.stages?.[si];
  const t = st?.tasks?.[ti];
  if (!t) return '';
  if (t.wizKey) return t.wizKey;
  return `task:${t.id}`; // 模板的步驟、在流程上加的步驟（代碼固定，重組也找得到）
}
/** 這一格在流程裡的位置 [階段, 步驟]（打開方塊用；找不到＝null） */
export function blockAt(draft, target, ans = {}) {
  const stages = draft?.stages || [];
  for (let si = 0; si < stages.length; si += 1) {
    for (let ti = 0; ti < (stages[si].tasks || []).length; ti += 1) if (blockTarget(draft, si, ti, ans) === target) return [si, ti];
  }
  return null;
}
/** 這一格叫什麼（「主管審核」「申請人填寫」） */
export function blockName(draft, target, ans = {}) {
  if (target === 'form') return '申請人填寫';
  if (target === 'archive') return '結案歸檔';
  if (target === 'rejects') return '不能送出的情況';
  const at = blockAt(draft, target, ans);
  return at ? String(draft.stages[at[0]].tasks[at[1]].label || '這一步') : '';
}

/**
 * 點了這一格：可以改哪些（依分類）
 * @returns {{ name: string, groups: { title: string, items: { label: string, act: object }[] }[] }}
 *   要填的資料、條件、期限不在這裡：在那一格旁邊（「需要額外填寫資料？」「需要期限？」…）
 *   act：{ edit: 題目 }（回到那一題重答）｜{ rejects: true }（改「不能送出」）｜{ drop: 哪一格 }（不要這一格）
 *        ｜{ quotaReject: true }（超過上限改成不能送出）｜{ open: 方塊種類, at?: [階段, 步驟] }（🧩 打開方塊改）；mark＝改完標哪一格
 */
export function blockMenu(target, ans = {}, draft = {}, ctx = {}) {
  const steps = wizardSteps(ans, ctx);
  const has = (s) => steps.includes(s);
  const at = blockAt(draft, target, ans);
  const open = (label = '🧩 打開方塊改這一步（更細的設定）') => ({ label, act: { open: 'task', at } });
  const groups = [];
  const add = (title, items, adv = false) => { const list = items.filter(Boolean); if (list.length) groups.push({ title, items: list, ...(adv ? { adv: true } : {}) }); };
  // 💬 在流程上直接改（加一步、同時、分岔、駁回時改走、好幾段期限、任何欄位…）：見 domain/wizard-ops.js
  const task = at ? draft.stages[at[0]].tasks[at[1]] : null;
  const opT = target === 'form' || target === 'archive' ? target : task?.id || '';
  const tabbed = (k) => (task && ['fill', 'when', 'timeout'].includes(k) && (TAB_TYPES[task.type] || []).length && (k !== 'fill' || FILL_TASK.includes(task.type)) && (k !== 'timeout' || FILL_TASK.includes(task.type)));
  const skip = new Set({ appr: ['who', 'drop', 'text'], condWho: ['who', 'drop', 'text', 'when'], exec: ['who', 'drop', 'note'], confirm: ['drop', 'text'], notify: ['drop', 'text'], rejects: ['drop'], quota: ['when'] }[target] || []);
  const opGroups = opT ? opMenu(draft, opT, ctx).map((g) => ({ ...g, items: g.items.filter((x) => !skip.has(x.k) && !tabbed(x.k)) })).filter((g) => g.items.length) : [];
  const opItem = (x) => ({ label: x.label, act: { op: x.k, t: opT, preset: x.preset } });
  const addOps = (only = null, adv = false) => opGroups.forEach((g) => add(g.title, g.items.filter((x) => !only || only.includes(x.k)).map(opItem), adv));
  const MAIN_OPS = ['who', 'add', 'branch', 'onReject', 'when', 'text', 'drop', 'reject', 'fieldAdd', 'startBy'];
  const isMain = (x) => MAIN_OPS.includes(x.k) && !(task?.wizKey && x.k === 'text'); // 聊天裡問過按鈕的：更細的文字收進進階
  const allDeadline = has('deadline') ? { label: ans.deadline ? `⏰ 改全部步驟的期限（${ans.deadline === 7 ? '1 週' : `${ans.deadline} 天`}）` : '⏰ 全部步驟設期限', act: { edit: 'deadline' } } : null;
  const texts = (label) => (has('texts') ? { label, act: { edit: 'texts' } } : null);

  // 🚫 連在一起的駁回（流程圖上收成一格）：一個一個改、拿掉；再加一個（可以好幾個條件同時符合）
  const run = at && task?.type === 'REJECT' ? rejectRunOf(draft, at[0]) : null;
  if (run) {
    const early = stagesBeforeHuman(draft.stages, run.from);
    const unitName = (id) => (ctx.units || []).find((u) => u.id === id)?.name || id;
    const desc = ({ t, st }) => describeWhen([...(st.when || []), ...(t.when || [])], draft.fields, unitName, allStageTasks(draft.stages), scopeText(draft.conflict, draft.fields));
    if (run.list.some(({ t }) => t.wizKey === 'rejects')) add(early ? '送出時的檢查' : '這些情況', [{ label: '🚫 改聊天裡選的情況（加、拿掉、改數字）', act: { rejects: true } }, { label: '🗑 聊天裡選的都不要了', act: { drop: 'rejects' } }]);
    run.list.filter(({ t }) => t.wizKey !== 'rejects').forEach((x) => add(`「${desc(x)}」`, [
      { label: '🔀 改條件', act: { op: 'when', t: x.t.id } },
      { label: `💬 改告訴申請人的原因${x.t.reject_notify ? `（${x.t.reject_notify}）` : ''}`, act: { op: 'text', t: x.t.id } },
      { label: '🗑 拿掉', act: { op: 'drop', t: x.t.id } },
    ]));
    const before = draft.stages.slice(0, run.from).flatMap((st) => st.tasks).filter((t) => t.type !== 'REJECT').pop();
    add('再加', [early || !before ? { label: '➕ 再加一個不能送出的情況（可以好幾個條件同時符合）', act: { op: 'reject', t: 'form' } } : { label: '➕ 再加一個會被駁回的情況', act: { op: 'rejectAfter', t: before.id } }]);
    add('更細的', [open('🧩 打開方塊改條件')], true);
    return { name: blockName(draft, target, ans), groups };
  }
  if (target === 'form') {
    if (ans.tpl) {
      add('名稱', [{ label: '🏷️ 改名字', act: { edit: 'name' } }, { label: '🙂 換圖示', act: { edit: 'icon' } }, { label: '📐 換一個模板', act: { edit: 'tpl' } }, has('stock') ? { label: '📦 改從哪個倉庫領', act: { edit: 'stock' } } : null]);
    } else {
      add('要填什麼', [
        { label: '📝 改要填的欄位（加、拿掉、改名字）', act: { edit: 'fields' } },
        ...(ans.fields || []).filter((f) => f.type === 'select' && f.label).map((f) => ({ label: `🔽 改「${f.label}」的選項`, act: { edit: `opt:${f.label}` } })),
        { label: '📎 改附件', act: { edit: 'attach' } },
      ]);
      add('誰、什麼情況', [
        { label: '👥 改誰可以申請', act: { edit: 'who' } },
        rejectChoices(ans).checks.length + rejectChoices(ans).fields.length ? { label: (ans.rejects || []).length ? '🚫 改「什麼情況不能送出」' : '🚫 加「什麼情況不能送出」', act: { rejects: true, mark: 'rejects' } } : null,
      ]);
      add('名稱', [{ label: '🏷️ 改名字', act: { edit: 'name' } }, { label: '🙂 換圖示', act: { edit: 'icon' } }, has('stock') ? { label: '📦 改從哪個倉庫領', act: { edit: 'stock' } } : null]);
    }
    addOps(null, true);
    add('更細的', [{ label: '🧩 打開方塊改', act: { open: '' } }], true);
    return { name: blockName(draft, target, ans), groups };
  } else if (target === 'rejects') {
    add('不能送出的情況', [{ label: '🚫 改這些情況（加、拿掉、改數字）', act: { rejects: true } }, { label: '🗑 都不要了，照常送出', act: { drop: 'rejects' } }]);
  } else if (target === 'appr') {
    const list = approversOf(ans);
    add('誰審核', [
      ...list.map((_, i) => ({ label: list.length > 1 ? `👤 換第 ${i + 1} 位` : '👤 換人審核', act: { edit: `appr${i}` } })),
      list.length < WIZ_MAX_APPROVERS ? { label: '➕ 審完再加一位接著審', act: { edit: `appr${list.length}` } } : null,
      has('cond') && !ans.cond ? { label: '🔀 某些情況多一關審核（例如天數大於 3）', act: { edit: 'cond', mark: 'condWho' } } : null,
    ]);
    add('其他', [allDeadline, texts('🔘 改按鈕文字（核准／駁回）'), { label: '🗑 不用審核', act: { drop: 'appr' } }]);
  } else if (target === 'condWho') {
    add('什麼時候多這一關', [{ label: `🔀 改條件${condText(ans) ? `（${condText(ans)}）` : ''}`, act: { edit: 'condRule' } }, { label: '🔀 改看哪一欄', act: { edit: 'cond' } }]);
    add('誰審核', [{ label: '👤 換人審核', act: { edit: 'condWho' } }]);
    add('其他', [allDeadline, texts('🔘 改按鈕文字（核准／駁回）'), { label: '🗑 不要這一關', act: { drop: 'condWho' } }]);
  } else if (target === 'exec') {
    add('誰去辦', [{ label: '👥 換人／加人', act: { edit: 'exec' } }, { label: `🔘 改辦好要按什麼${ans.action ? `（「${ans.action}」）` : ''}`, act: { edit: 'action' } }]);
    add('其他', [allDeadline, { label: '🗑 不用人去辦', act: { drop: 'exec' } }]);
  } else if (target === 'confirm') {
    add('申請人確認', [{ label: `🔘 改要按什麼${ans.confirm ? `（「${ans.confirm}」）` : ''}`, act: { edit: 'confirm' } }, texts('💬 改通知的話、「有問題」按鈕')]);
    add('其他', [{ label: '🗑 不用申請人確認', act: { drop: 'confirm' } }]);
  } else if (target === 'notify') {
    add('通知申請人', [texts('💬 改通知的話'), { label: '🗑 不用通知', act: { drop: 'notify' } }]);
  } else if (target === 'quota') {
    add('超過單位上限', [
      rejectChoices(ans).checks.some((r) => r.kind === 'quota') ? { label: '🚫 改成超過就不能送出', act: { quotaReject: true, mark: 'rejects' } } : null,
      { label: '📊 改各單位上限、超量要填的理由', act: { open: 'quota' } },
    ]);
  } else if (target === 'archive') {
    addOps();
    add('更細的', [{ label: '🧩 打開方塊改歸檔', act: { open: 'archive' } }], true);
    return { name: blockName(draft, target, ans), groups };
  } else if (at) {
    // 模板的步驟：聊天裡問過「由誰」的可以換人
    const tpl = ans.tpl ? (ctx.templates || []).find((t) => t.id === ans.tpl) : null;
    const tt = tpl?.flow?.stages?.[at[0]]?.tasks?.[at[1]];
    const step = tt && tplOpenTasks(tpl).includes(tt) ? `tplwho:${tt.id}` : '';
    if (step) add('這一步', [{ label: '👤 換人', act: { edit: step } }]);
  }
  if (at) {
    // 常用的直接列；其他收在「⚙️ 進階選項」
    opGroups.forEach((g) => {
      const main = g.items.filter((x) => isMain(x));
      if (main.length) add(g.title, main.map(opItem));
    });
    opGroups.forEach((g) => add(g.title, g.items.filter((x) => !isMain(x)).map(opItem), true));
    add('更細的', [open()], true);
  }
  return { name: blockName(draft, target, ans), groups };
}

/** 第 si 個階段所在的那一串 🚫 駁回（只有駁回的階段連在一起）：{ from, list: [{ t, st }] }；不是＝null */
export function rejectRunOf(draft, si) {
  const st = draft?.stages || [];
  const rj = (k) => (st[k]?.tasks || []).length > 0 && st[k].tasks.every((t) => t.type === 'REJECT');
  if (!rj(si)) return null;
  let a = si;
  let b = si;
  while (a > 0 && rj(a - 1) && stagesBeforeHuman(st, a - 1) === stagesBeforeHuman(st, si)) a--;
  while (rj(b + 1) && stagesBeforeHuman(st, b + 1) === stagesBeforeHuman(st, si)) b++;
  return { from: a, list: st.slice(a, b + 1).flatMap((s) => s.tasks.map((t) => ({ t, st: s }))) };
}

/** 🗑 不要這一格（回答改成「不用」；可以 ↩ 復原）：回傳說明，沒改＝'' */
export function dropBlock(ans, target) {
  if (!ans) return '';
  const unmark = (k) => { if (ans.extras?.[k]) { delete ans.extras[k]; if (!Object.keys(ans.extras).length) delete ans.extras; } };
  if (target === 'rejects' && (ans.rejects || []).length) { delete ans.rejects; return '🚫 拿掉「什麼情況不能送出」：照常送出'; }
  if (target === 'appr' && approversOf(ans).length) {
    Object.keys(ans).filter((k) => /^appr\d+$/.test(k) && k !== 'appr0').forEach((k) => delete ans[k]);
    ans.appr0 = '';
    unmark('appr');
    return '🗑 拿掉審核：送出後不用人審';
  }
  if (target === 'condWho' && ans.cond) { ans.cond = ''; delete ans.condRule; delete ans.condKind; delete ans.condWho; unmark('condWho'); return '🗑 拿掉多一關審核'; }
  if (target === 'exec' && (ans.exec || []).length) { ans.exec = []; unmark('exec'); return '🗑 拿掉「有人去辦」'; }
  if (target === 'confirm' && ans.confirm) { ans.confirm = ''; unmark('confirm'); return '🗑 拿掉申請人確認'; }
  if (target === 'notify' && ans.notify) { ans.notify = false; return '🗑 拿掉通知申請人'; }
  return '';
}
