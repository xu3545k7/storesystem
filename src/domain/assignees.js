/**
 * 「對象」（slot）：流程中用來指定「誰」的字串
 *
 *   'user:u2'          指定人員
 *   'pos:unit_ga:水電師傅' 某單位的某職稱（顯示「秘書室水電師傅」；各單位常有同名職稱，所以要連單位一起指定）
 *   'title:水電師傅'    （舊）所有單位裡這個職稱的人
 *   'applicant'        申請人本人
 *   'unit_supervisor'  申請人的單位主管（依申請人所屬單位的設定；不含申請人自己；申請人自己就是主管＝沒有這一層（跳過），單位沒設主管才往上一個單位找；
 *                      審核找不到主管＝那一關跳過，見 core/engine.js）
 *   'unit_supervisor:2' 往上第 2 層主管（主管的主管，沿著「上級單位」找；見 domain/units.js 的 supervisorChain）
 *   'assignee_supervisor' 負責這一步的人的主管（只用在 ⏰ 逾時的通知／轉給：依當時負責的人的單位找，他自己是主管就往上；由 engine 展開）
 *   'warehouse_managers' 倉庫管理人員（流程「庫存連動」所選倉庫的管理人；建立單據時記在 record.warehouseManagers）
 *   'everyone'         所有人（「誰可以發起」、倉庫「誰可以查看」）
 *   'field:f3'         表單裡填的人（姓名欄位「代理人」填的那個人；送出時對到系統裡的人，記在 record.fieldPeople）
 *   依單位與層級（層級見 domain/org.js；比對時要傳入 org）：
 *   'unit:unit_3a'            「一堂」全體
 *   'unit:unit_3a:rk_lead'    「一堂」組長以上
 *   'rank:rk_lead'            各單位 組長以上
 *   'applicant_unit'          申請人單位的同仁（不含申請人）
 *   'applicant_unit:rk_lead'  申請人單位的 組長以上（不含申請人）
 *
 * 用在：誰可以發起（start_by）、通知誰（targets）、誰審核 / 處理（assignees）、
 *       倉庫誰可以管理／查看、業務誰可以查看全部單據
 */
import { displayName } from './constants.js';
import { atLeast } from './org.js';

export const APPLICANT = 'applicant';
export const EVERYONE = 'everyone';
export const UNIT_SUPERVISOR = 'unit_supervisor';
export const WAREHOUSE_MANAGERS = 'warehouse_managers';
export const APPLICANT_UNIT = 'applicant_unit';
export const ASSIGNEE_SUPERVISOR = 'assignee_supervisor';
export const userSlot = (id) => `user:${id}`;
/** 👤 表單裡填的人（姓名欄位） */
export const fieldSlot = (key) => `field:${key}`;
export const isFieldSlot = (slot) => parseSlot(slot).kind === 'field';
/** 流程裡用到「表單裡填的人」的欄位 key（審核、處理、確認、通知、逾時、歸檔通知） */
export function fieldSlotKeys(flow = {}) {
  const slots = (flow.stages || []).flatMap((st) => st.tasks || []).flatMap((t) => [...(t.assignees || []), ...(t.targets || []), ...(t.problem_notify || []), ...(t.timeout ? [t.timeout, ...(Array.isArray(t.timeout.then) ? t.timeout.then : [])] : []).flatMap((l) => l?.targets || [])]);
  return [...new Set([...slots, ...(flow.archive?.notify || [])].map(parseSlot).filter((p) => p.kind === 'field').map((p) => p.value))];
}
/** ⬆ 往上第幾層主管：1 = 申請人的單位主管（'unit_supervisor'）、2 = 主管的主管（'unit_supervisor:2'）… */
export const supervisorSlot = (level) => (level > 1 ? `${UNIT_SUPERVISOR}:${level}` : UNIT_SUPERVISOR);
export const supLevel = (value) => Math.max(1, parseInt(value, 10) || 1);
export const isSupervisorSlot = (slot) => slot === UNIT_SUPERVISOR || String(slot ?? '').startsWith(`${UNIT_SUPERVISOR}:`);
/** 單據上第幾層主管是誰（舊單據沒有 supervisorChain：第 1 層＝申請人單位的主管） */
export function supervisorIds(rec, level = 1) {
  if (!rec) return [];
  if (Array.isArray(rec.supervisorChain)) return rec.supervisorChain[level - 1] || [];
  return level === 1 ? (rec.unitSupervisors || []).filter((id) => id !== rec.applicantId) : [];
}
/** 第幾層主管的名稱 */
export const supervisorName = (level) => (level === 1 ? '申請人的單位主管' : level === 2 ? '主管的主管（往上第 2 層）' : `往上第 ${level} 層主管`);
export const titleSlot = (title) => `title:${title}`;
export const posSlot = (unitId, title) => `pos:${unitId}:${title}`;
/** 依單位與層級：unitId 空白 = 各單位；unitId = 'applicant_unit' = 申請人的單位；rankId 空白 = 不限層級 */
export function orgSlot(unitId, rankId = '') {
  if (unitId === APPLICANT_UNIT) return rankId ? `${APPLICANT_UNIT}:${rankId}` : APPLICANT_UNIT;
  if (!unitId) return rankId ? `rank:${rankId}` : EVERYONE;
  return rankId ? `unit:${unitId}:${rankId}` : `unit:${unitId}`;
}

/**
 * @returns {{ kind: string, value: string, unitId?: string, rankId?: string }}
 */
export function parseSlot(slot) {
  const s = String(slot ?? '');
  if (s === APPLICANT || s === EVERYONE || s === UNIT_SUPERVISOR || s === WAREHOUSE_MANAGERS || s === APPLICANT_UNIT || s === ASSIGNEE_SUPERVISOR) return { kind: s, value: '' };
  const i = s.indexOf(':');
  if (i <= 0) return { kind: 'invalid', value: '' };
  const kind = s.slice(0, i);
  const value = s.slice(i + 1);
  if (kind === 'unit') { const [unitId, rankId = ''] = value.split(':'); return { kind, value, unitId, rankId }; }
  if (kind === 'rank') return { kind, value, rankId: value };
  if (kind === 'pos') { const j = value.indexOf(':'); return { kind, value, unitId: value.slice(0, j), title: value.slice(j + 1) }; }
  if (kind === APPLICANT_UNIT) return { kind, value, rankId: value };
  return { kind, value };
}

/** 是否為依單位／層級指定的對象（需要 org 才能比對） */
export const isOrgSlot = (slot) => ['unit', 'rank', APPLICANT_UNIT].includes(parseSlot(slot).kind);

/**
 * 某人是否符合這個對象
 * @param {object|null} [org] 組織（createOrg）；依單位／層級的對象沒有 org 時一律不符合
 */
export function slotMatches(slot, user, rec = null, org = null) {
  if (!user) return false;
  const { kind, value, unitId, rankId, title } = parseSlot(slot);
  if (kind === 'pos') return !!title && user.unitId === unitId && user.title === title;
  if (kind === 'unit') return !!org && user.unitId === unitId && (!rankId || atLeast(org, user, rankId));
  if (kind === 'rank') return !!org && atLeast(org, user, rankId);
  if (kind === APPLICANT_UNIT) {
    return !!org && !!rec && !!rec.unitId && user.unitId === rec.unitId && user.id !== rec.applicantId && (!rankId || atLeast(org, user, rankId));
  }
  if (kind === EVERYONE) return true;
  if (kind === APPLICANT) return !!rec && rec.applicantId === user.id;
  if (kind === UNIT_SUPERVISOR) return !!rec && user.id !== rec.applicantId && supervisorIds(rec, supLevel(value)).includes(user.id);
  if (kind === WAREHOUSE_MANAGERS) return !!rec && (rec.warehouseManagers || []).includes(user.id);
  if (kind === 'user') return user.id === value;
  if (kind === 'title') return !!user.title && user.title === value;
  if (kind === 'field') return !!rec && rec.fieldPeople?.[value] === user.id;
  return false;
}

/** 把對象展開成啟用中的人員 */
export function resolveSlot(slot, users, rec = null, org = null) {
  const { kind, value } = parseSlot(slot);
  const active = users.filter((u) => u.active);
  if (isOrgSlot(slot) || kind === 'pos') return active.filter((u) => slotMatches(slot, u, rec, org));
  if (kind === APPLICANT) return rec ? active.filter((u) => u.id === rec.applicantId) : [];
  if (kind === UNIT_SUPERVISOR) {
    const ids = supervisorIds(rec, supLevel(value));
    return rec ? active.filter((u) => u.id !== rec.applicantId && ids.includes(u.id)) : [];
  }
  if (kind === WAREHOUSE_MANAGERS) return rec ? active.filter((u) => (rec.warehouseManagers || []).includes(u.id)) : [];
  if (kind === 'user') return active.filter((u) => u.id === value);
  if (kind === 'title') return active.filter((u) => u.title === value);
  if (kind === 'field') return rec ? active.filter((u) => u.id === rec.fieldPeople?.[value]) : [];
  if (kind === EVERYONE) return active;
  return [];
}

/** 多個對象展開並去除重複 */
export function resolveSlots(slots, users, rec = null, org = null) {
  const map = new Map();
  (slots || []).forEach((s) => resolveSlot(s, users, rec, org).forEach((u) => map.set(u.id, u)));
  return [...map.values()];
}

/**
 * 讓某一個人在這組對象裡「有／沒有」（🔐 資料權限 👤 依人員：只改這個人）
 *   有：已經被包含（直接指定或整組帶到）就不動；沒有就加上 user:<id>
 *   沒有：拿掉直接指定的 user:<id>；被整組（單位、職稱、層級、所有人…）帶到的，
 *        把那一組拆成「其他人」逐一列出（之後新來的人不會自動有）——拆了哪幾組記在 split
 *        「所有人」拆成其他每個單位（整個單位）＋同單位的其他人
 * @returns {{ slots: string[], split: string[] }}
 */
export function setPersonIn(slots = [], user, on, users = [], org = null) {
  const list = [...(slots || [])];
  const has = (s) => slotMatches(s, user, null, org);
  if (on) return { slots: list.some(has) ? list : [...list, userSlot(user.id)], split: [] };
  const out = [];
  const split = [];
  const push = (s) => { if (!out.includes(s)) out.push(s); };
  list.forEach((s) => {
    if (!has(s)) return push(s);
    if (parseSlot(s).kind === 'user') return;
    split.push(s);
    // 所有人：改成「其他每個單位（整個單位，以後新來的也有）」＋同單位的其他人、沒有單位的人逐一列出
    if (s === EVERYONE && org?.units) {
      const others = org.units.filter((x) => x.active !== false && !x.deleted && x.id !== user.unitId);
      others.forEach((x) => push(`unit:${x.id}`));
      const covered = new Set(others.map((x) => x.id));
      resolveSlot(s, users, null, org).filter((x) => x.id !== user.id && !covered.has(x.unitId)).forEach((x) => push(userSlot(x.id)));
      return;
    }
    resolveSlot(s, users, null, org).filter((x) => x.id !== user.id).forEach((x) => push(userSlot(x.id)));
  });
  return { slots: out, split };
}

/**
 * 顯示文字
 * @param {string} slot
 * @param {Record<string,string>} names 人員 id → 顯示名稱（單據上的 people，或管理員可見的成員表）
 * @param {object|null} rec 有單據時，「申請人的單位主管」會顯示實際的人
 */
export function slotLabel(slot, names = {}, rec = null) {
  const { kind, value, unitId, rankId, title } = parseSlot(slot);
  if (kind === 'pos') return `${names[`unit:${unitId}`] || '（已刪除的單位）'}${title}`;
  // 依單位與層級：names 要含 'unit:<id>'、'rank:<id>'（見 domain/org.js 的 orgNames）
  const rk = (id) => names[`rank:${id}`] || '（已刪除的層級）';
  if (kind === 'unit') return `「${names[`unit:${unitId}`] || '（已刪除的單位）'}」${rankId ? `${rk(rankId)}以上` : '全體'}`;
  if (kind === 'rank') return `各單位 ${rk(rankId)}以上`;
  if (kind === APPLICANT_UNIT) {
    const unit = rec?.unitName ? `「${rec.unitName}」` : '申請人單位';
    return rankId ? `${unit}的${rk(rankId)}以上` : `${unit}的同仁`;
  }
  if (kind === APPLICANT) return '申請人本人';
  if (kind === ASSIGNEE_SUPERVISOR) return '負責這一步的人的主管';
  if (kind === UNIT_SUPERVISOR) {
    const lv = supLevel(value);
    if (!rec) return supervisorName(lv);
    const ids = supervisorIds(rec, lv);
    const who = ids.map((id) => names[id] || '主管');
    if (lv > 1) return who.length ? `往上第 ${lv} 層主管：${who.join('、')}` : `往上第 ${lv} 層主管（沒有這一層）`;
    // 單位沒設主管 → 往上一個單位找的：寫「上級主管」
    const own = (rec.unitSupervisors || []).filter((id) => id !== rec.applicantId);
    const up = who.length && !ids.every((id) => own.includes(id));
    if (who.length) return `${up ? '上級' : rec.unitName || '單位'}主管：${who.join('、')}`;
    if ((rec.unitSupervisors || []).includes(rec.applicantId)) return '單位主管（申請人自己就是主管，這一關跳過）';
    return `單位主管（${rec.unitName ? `${rec.unitName}：申請人沒有主管` : '申請人未設定單位'}）`;
  }
  if (kind === WAREHOUSE_MANAGERS) {
    // 沒有單據時（申請頁的流程說明）：流程清單會在 names 放好「○○管理人員：姓名」
    if (!rec) return names[WAREHOUSE_MANAGERS] || '倉庫管理人員';
    const who = (rec.warehouseManagers || []).map((id) => names[id] || '管理人員');
    return who.length ? `${rec.warehouseName || '倉庫'}管理人員：${who.join('、')}` : `${rec.warehouseName || '倉庫'}管理人員（尚未設定，由管理員代理）`;
  }
  if (kind === EVERYONE) return '所有人';
  if (kind === 'title') return `職稱「${value}」（所有單位）`;
  if (kind === 'user') return names[value] || '指定人員';
  if (kind === 'field') {
    const label = names[`field:${value}`] || rec?.snapshot?.fields?.find((f) => f.key === value)?.label;
    const base = label ? `「${label}」填的人` : '表單上填的人';
    if (!rec) return base;
    const id = rec.fieldPeople?.[value];
    return id ? `${base}：${names[id] || rec.people?.[id] || ''}` : `${base}（沒填）`;
  }
  return '（無效）';
}

/** 姓名欄位 → { 'field:<key>': 欄位名稱 }（「表單裡填的人」顯示用） */
export const fieldNames = (fields = []) => Object.fromEntries((fields || []).filter((f) => f.type === 'person').map((f) => [`field:${f.key}`, f.label || '姓名']));
/** 人員清單 → { id: 顯示名稱 } */
export const namesOf = (users) => Object.fromEntries(users.map((u) => [u.id, displayName(u)]));
