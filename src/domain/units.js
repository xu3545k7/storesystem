/**
 * 單位與領用上限
 *
 * 每位人員可以設定所屬單位；每個單位可以對「有啟用數量管控的流程」的各品項設定：
 *   per_request  單次上限（一張單最多領多少；null = 不限）
 *   monthly      每月上限（整個單位當月合計；null = 不限；不含被駁回的單）
 * 超過上限時，申請人必須說明額外需求，流程最前面會自動加一關「超量審核」給單位主管。
 *
 * 職稱：titles: [{ title, rankId }]，這個單位有哪些職稱、各是哪個層級（見 domain/org.js）
 */
import { DEFAULT_UNIT_TITLES } from './org.js';

/** 超量審核關卡的固定 id（流程設定不可使用） */
export const QUOTA_TASK_ID = 'quota_gate';

/**
 * 單位（依職掌表）：phone = 電話、location = 位置；總機 (03)365-1285
 * id 沿用舊的（unit_3a = 一堂、unit_2n = 保健組、unit_ga = 秘書室），舊的設定、單據都還對得上
 */
const TEL = '(03)365-1285 分機';
export const DEFAULT_UNITS = [
  { id: 'unit_hr', name: '人事', phone: `${TEL} 222；(03)365-9435`, location: '行政大樓二樓', supervisors: [], active: true, note: '', titles: DEFAULT_UNIT_TITLES.unit_hr, quotas: [] },
  { id: 'unit_acc', name: '主計', phone: `${TEL} 211、239；(03)368-2731`, location: '行政大樓二樓', supervisors: [], active: true, note: '', titles: DEFAULT_UNIT_TITLES.unit_acc, quotas: [] },
  { id: 'unit_ethics', name: '兼辦政風', phone: `${TEL} 203`, location: '行政大樓二樓', supervisors: [], active: true, note: '', titles: DEFAULT_UNIT_TITLES.unit_ethics, quotas: [] },
  { id: 'unit_counsel', name: '輔導組', phone: `${TEL} 215、216、227；(03)368-1476`, location: '行政大樓一樓', supervisors: [], active: true, note: '', titles: DEFAULT_UNIT_TITLES.unit_counsel, quotas: [] },
  {
    id: 'unit_3a', name: '一堂', phone: `${TEL} 260、256`, location: '一堂', supervisors: ['u2'], active: true, note: '', titles: DEFAULT_UNIT_TITLES.unit_3a,
    quotas: [
      { workflow_id: 'warehouse_req', item: '成人紙尿褲(箱)', per_request: 5, monthly: 10 },
      { workflow_id: 'warehouse_req', item: '醫療手套(盒)', per_request: 10, monthly: 20 },
      { workflow_id: 'warehouse_req', item: '抽取式衛生紙(串)', per_request: null, monthly: 20 },
      { workflow_id: 'warehouse_req', item: '75%酒精(桶)', per_request: 1, monthly: 2 },
    ],
  },
  { id: 'unit_h2', name: '二堂', phone: `${TEL} 236、253`, location: '二堂', supervisors: [], active: true, note: '', titles: DEFAULT_UNIT_TITLES.unit_h2, quotas: [] },
  { id: 'unit_h3', name: '三堂', phone: `${TEL} 272、280`, location: '三堂', supervisors: [], active: true, note: '', titles: DEFAULT_UNIT_TITLES.unit_h3, quotas: [] },
  { id: 'unit_care', name: '養護堂', phone: `${TEL} 309、305`, location: '養護堂', supervisors: [], active: true, note: '', titles: DEFAULT_UNIT_TITLES.unit_care, quotas: [] },
  {
    id: 'unit_2n', name: '保健組', phone: `${TEL} 268、265、266；(03)365-4532`, location: '行政大樓一樓', supervisors: ['u5'], active: true, note: '', titles: DEFAULT_UNIT_TITLES.unit_2n,
    quotas: [
      { workflow_id: 'warehouse_req', item: '醫療手套(盒)', per_request: 15, monthly: 30 },
      { workflow_id: 'warehouse_req', item: '75%酒精(桶)', per_request: 2, monthly: 4 },
    ],
  },
  { id: 'unit_ga', name: '秘書室', phone: `${TEL} 219、267、289、285；FAX (03)365-9251`, location: '行政大樓一樓', supervisors: ['u7'], active: true, note: '', titles: DEFAULT_UNIT_TITLES.unit_ga, quotas: [] },
];

/** 往上找主管最多幾層（流程可以指定「往上第 2～5 層主管」） */
export const CHAIN_MAX = 5;

/**
 * ⬆ 申請人往上的主管：[[第 1 層], [第 2 層], …]
 *   從申請人的單位開始，沿著「上級單位」（parent_id）往上；每一個單位取「在職、不是申請人、前面層級沒出現過」的主管，
 *   這個單位沒有這種主管（例如單位沒設主管）就再往上一個單位，不算一層
 *   申請人自己就是自己單位的主管（同單位沒有別的主管）：第 1 層是空的（「申請人的單位主管」那一關跳過），
 *   第 2 層「主管的主管」＝上級單位的主管
 * @param {(id: string) => object|null} findUnit 啟用中的單位
 * @param {(id: string) => boolean} isActiveUser
 */
export function supervisorChain(findUnit, isActiveUser, unitId, applicantId) {
  const chain = [];
  const seen = new Set([applicantId]);
  const visited = new Set();
  let unit = unitId ? findUnit(unitId) : null;
  let own = true;
  while (unit && !visited.has(unit.id) && chain.length < CHAIN_MAX) {
    visited.add(unit.id);
    const ids = (unit.supervisors || []).filter((id) => !seen.has(id) && isActiveUser(id));
    if (ids.length) { chain.push(ids); ids.forEach((id) => seen.add(id)); }
    else if (own && (unit.supervisors || []).includes(applicantId)) chain.push([]);
    own = false;
    unit = unit.parent_id ? findUnit(unit.parent_id) : null;
  }
  return chain;
}
/**
 * ⬆「申請人的單位主管」「主管的主管」…設定流程時檢查：哪些人送來會找不到這一層（單位沒設主管、沒設上級單位）
 *   審核找不到人會跳過（＝直接通過）、處理確認改由管理員代理 → 設定的人要先知道，去組織圖補
 *   自己就是主管的那一層（chain 裡的 []）是故意跳過的，不算缺
 * @param {number} level 第幾層（1＝申請人的單位主管）
 * @param {{id, unitId, active}[]} applicants 可以申請的人（沒有單位的人不算）
 * @param {{id, name, active, supervisors, parent_id}[]} unitList
 * @param {Set<string>} activeIds 啟用中的人
 * @returns {{ level: number, units: string[], people: number, total: number }} units：找不到的單位名稱
 */
export function chainGaps(level, applicants, unitList, activeIds) {
  const find = (id) => (unitList || []).find((u) => u.id === id && u.active !== false) || null;
  const miss = new Map();
  let total = 0;
  (applicants || []).forEach((p) => {
    if (!p.unitId || !find(p.unitId)) return;
    total++;
    if (supervisorChain(find, (id) => activeIds.has(id), p.unitId, p.id).length >= level) return;
    const name = find(p.unitId).name || p.unitId;
    miss.set(name, (miss.get(name) || 0) + 1);
  });
  return { level, units: [...miss.keys()], people: [...miss.values()].reduce((a, b) => a + b, 0), total };
}
/** 「主管的主管」…這一層的稱呼（短） */
export const chainLevelName = (level) => (level === 1 ? '單位主管' : level === 2 ? '主管的主管' : `往上第 ${level} 層主管`);
/**
 * chainGaps 的提醒文字
 * @param {'APPROVE'|'EXECUTE'|'CONFIRM'} type 審核跳過＝直接通過；處理、確認改由管理員代理
 * @param {boolean} [shared] 這一步還有別人（依序審核的其中一位）：只有這一位跳過
 * @param {boolean} [short] 方塊上用的短句
 */
export function chainGapText(g, type = 'APPROVE', { shared = false, short = false } = {}) {
  const name = chainLevelName(g.level);
  const all = g.people >= g.total;
  const where = all
    ? (g.level === 1 ? '組織圖的單位都還沒設主管' : '組織圖還沒設「上級單位」')
    : `${g.units.slice(0, 3).join('、')}${g.units.length > 3 ? ` 等 ${g.units.length} 個單位` : ''}${g.level === 1 ? '沒有設主管' : `往上找不到${name}`}`;
  const then = shared ? `「${name}」這一位會跳過` : type === 'APPROVE' ? '這一關會跳過（等於直接通過）' : '改由管理員代理';
  if (short) return `${all ? where : `${g.units.length} 個單位找不到${name}`}：${shared ? '這一位跳過' : type === 'APPROVE' ? '會跳過' : '管理員代理'}`;
  return `${where}，${all ? `找不到${name}，` : '這些單位的人送來'}${then}`;
}

/** 往上第一個找得到的主管（自己就是主管＝上級單位的主管）：🙋 找真人、⏰「負責這一步的人的主管」用 */
export const nearestSupervisors = (chain) => (chain || []).find((ids) => ids.length) || [];

/** 2026-12（本地時間） */
export const monthKey = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** 某單位對某流程某品項的上限設定 */
export const quotaRule = (unit, workflowId, item) =>
  unit?.quotas?.find((q) => q.workflow_id === workflowId && q.item === item) || null;

export const limitText = (n) => (n === null || n === undefined ? '不限' : String(n));

export const QUOTA_DECISIONS = {
  pending: '待主管審核',
  approved: '主管已核准',
  rejected: '主管已駁回',
};
