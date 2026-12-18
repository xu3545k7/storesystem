/**
 * 領域常數：角色（權限等級）、步驟類型、審核方式、單據狀態（前後端共用）
 *
 * 角色只決定「系統權限」（能不能看全部單據、匯出、管理…）；
 * 「誰負責審核 / 處理」由流程設定指定人員或職稱，跟角色無關。
 */

export const ROLES = {
  staff:   { label: '一般同仁',   badge: 'bg-sky-100 text-sky-900' },
  manager: { label: '管理人員',   badge: 'bg-violet-100 text-violet-900' },
  admin:   { label: '系統管理員', badge: 'bg-slate-800 text-white' },
};

export const ASSIGNABLE_ROLES = ['staff', 'manager', 'admin'];

export const STEP_TYPES = {
  FORM:    { icon: '📝', name: '建立單據', auto: false, chip: 'bg-slate-100 text-slate-800 border-slate-400' },
  NOTIFY:  { icon: '📣', name: '通知',     auto: true,  chip: 'bg-sky-50 text-sky-900 border-sky-400' },
  APPROVE: { icon: '✅', name: '審核',     auto: false, chip: 'bg-amber-50 text-amber-900 border-amber-500' },
  EXECUTE: { icon: '🛠️', name: '處理',     auto: false, chip: 'bg-blue-50 text-blue-900 border-blue-500' },
  CONFIRM: { icon: '👍', name: '確認',     auto: false, chip: 'bg-teal-50 text-teal-900 border-teal-500' },
  REGISTER: { icon: '📒', name: '紀錄歸檔', auto: true,  chip: 'bg-lime-50 text-lime-900 border-lime-600' },
  REJECT:  { icon: '🚫', name: '駁回',     auto: true,  chip: 'bg-red-50 text-red-900 border-red-500' },
  SUBFLOW: { icon: '🧩', name: '開另一張單', auto: true, chip: 'bg-violet-50 text-violet-900 border-violet-500' }, // 子流程：幫申請人開別的業務的單（見 domain/subflow.js） // 接在條件後面：符合就駁回（見 domain/conditions.js）
  BATCH:   { icon: '📅', name: '定時收單', auto: true,  chip: 'bg-cyan-50 text-cyan-900 border-cyan-600' }, // 到固定時間（每週二 17:00）一起往下送（見 domain/batch.js）
  ARCHIVE: { icon: '🗄️', name: '歸檔',     auto: true,  chip: 'bg-green-50 text-green-900 border-green-600' },
  AMEND:   { icon: '✏️', name: '資料修正', auto: true,  chip: 'bg-purple-50 text-purple-900 border-purple-500' },
};

/** 審核方式 */
export const APPROVE_MODES = {
  sequential:  { label: '依序審核', desc: '一位接一位，全部通過才算通過' },
  any:         { label: '任一人審核', desc: '其中一位核准即可' },
  round_robin: { label: '輪流分派', desc: '每張單輪到其中一位審核（A、B、C 輪著來）' },
};

/** 處理方式 */
export const EXECUTE_MODES = {
  any:         { label: '任一人處理', desc: '其中一位完成即可' },
  round_robin: { label: '輪流分派', desc: '每張單輪到其中一位處理（A、B、C 輪著來）' },
};

/**
 * 確認方式
 * 「確認」和「審核」很像，但不是決定准不准，而是確認一件事（例如：東西有沒有領到、有沒有修好）
 *   確認沒問題 → 往下走；有問題 → 不會結束這張單，通知前一步的經手人處理，處理好再確認一次
 */
export const CONFIRM_MODES = {
  any:         { label: '任一人確認', desc: '其中一位確認即可' },
  round_robin: { label: '輪流分派', desc: '每張單輪到其中一位確認（A、B、C 輪著來）' },
};

/** 步驟類型 → 方式選項（通知沒有方式） */
export const modesOf = (type) => ({ APPROVE: APPROVE_MODES, EXECUTE: EXECUTE_MODES, CONFIRM: CONFIRM_MODES }[type] || {});

export const STATUS = {
  PENDING:     { label: '待處理', cls: 'bg-amber-100 text-amber-900 border-amber-500' },
  IN_PROGRESS: { label: '進行中', cls: 'bg-blue-100 text-blue-900 border-blue-600' },
  COMPLETED:   { label: '已歸檔', cls: 'bg-green-100 text-green-900 border-green-600' },
  REJECTED:    { label: '已駁回', cls: 'bg-red-100 text-red-900 border-red-600' },
  WITHDRAWN:   { label: '已撤回', cls: 'bg-slate-200 text-slate-800 border-slate-500' }, // 申請人自己撤回（可以「再申請一次」）
  RETURNED:    { label: '退回補正', cls: 'bg-orange-100 text-orange-900 border-orange-500' }, // 審核／處理的人退回：申請人修改後重新送出（暫停中，不算用量、不佔庫存）
  VOIDED:      { label: '已作廢', cls: 'bg-stone-200 text-stone-900 border-stone-600' }, // 有「作廢單據」權限的人作廢（流程停止、不歸檔；已出庫的照算用量）
};

export const ACTIVE_STATUSES = ['PENDING', 'IN_PROGRESS'];
export const isActive = (rec) => ACTIVE_STATUSES.includes(rec.status);

/** 職稱的顯示：系統管理員一律標出來，例如「主管（系統管理員）」；沒有職稱就是「系統管理員」 */
export const titleLabel = (u) => (!u ? '' : u.role === 'admin' ? (u.title ? `${u.title}（系統管理員）` : '系統管理員') : (u.title || ''));

/** 人員顯示名稱：姓名 + 職稱（職稱是後綴），例如「陳美玲 組長」「王小明 主管（系統管理員）」 */
/**
 * 「請確認「確認銷假」」→「請確認銷假」：步驟名稱開頭就是那個動作，不要說兩次
 * @param {string} pre 前面的字（「請」「請你」「已」「請重新」）  @param {string} act 動作（確認、審核、處理）
 */
export const actText = (pre, act, label) => (String(label || '').startsWith(act) ? `${pre}${label}` : `${pre}${act}「${label}」`);
export const displayName = (u) => (!u ? '—' : titleLabel(u) ? `${u.name} ${titleLabel(u)}` : u.name);
