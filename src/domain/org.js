/**
 * 組織：位階與職稱
 *
 * 位階（ranks）：全系統一份，依順序由低到高，例如「基層人員 < 組長 < 主管」。名稱、順序都可以改。
 *   以 id 記錄（rk_…），所以改名稱或調順序後，「組長以上」這類設定仍指向同一個位階。
 * 職稱（unit.titles）：每個單位自己的職稱清單，每個職稱對應一個位階，例如
 *   一堂（各堂）：照服員 → 基層人員、堂長 → 主管
 *   保健組（多數單位）：同仁 → 基層人員、組長 → 組長、主任 → 主管
 * 人員的位階 = 他所屬單位裡，他的職稱對應的位階（沒有單位或職稱不在清單裡 → 沒有位階）。
 *
 * 「對象」（slot，見 domain/assignees.js）可以用單位與位階指定：
 *   unit:<單位>            該單位全體
 *   unit:<單位>:<位階>     該單位、這個位階以上
 *   rank:<位階>            各單位、這個位階以上
 *   applicant_unit[:<位階>] 申請人所屬單位（這個位階以上），不含申請人自己
 */

export const DEFAULT_RANKS = [
  { id: 'rk_staff', name: '基層人員' },
  { id: 'rk_lead', name: '組長' },
  { id: 'rk_head', name: '主管' },
];

/**
 * 預設單位的職稱（seed 與舊資料升級用）
 *   各堂：堂長、照服員；其他單位大多是主任、組長、同仁（秘書室另有水電師傅）
 */
const HALL_TITLES = () => [{ title: '照服員', rankId: 'rk_staff' }, { title: '堂長', rankId: 'rk_head' }];
const OFFICE_TITLES = () => [{ title: '同仁', rankId: 'rk_staff' }, { title: '組長', rankId: 'rk_lead' }, { title: '主任', rankId: 'rk_head' }];
export const DEFAULT_UNIT_TITLES = {
  unit_hr: OFFICE_TITLES(), unit_acc: OFFICE_TITLES(), unit_ethics: OFFICE_TITLES(), unit_counsel: OFFICE_TITLES(),
  unit_3a: HALL_TITLES(), unit_h2: HALL_TITLES(), unit_h3: HALL_TITLES(), unit_care: HALL_TITLES(),
  unit_2n: OFFICE_TITLES(),
  unit_ga: [...OFFICE_TITLES(), { title: '水電師傅', rankId: 'rk_staff' }],
};

/** 舊資料升級：依職稱猜位階（猜不到就當基層） */
export function guessRankId(title) {
  if (/主任|主管|長$|經理|院長|督導/.test(title)) return 'rk_head';
  if (/組長|領班|副/.test(title)) return 'rk_lead';
  return 'rk_staff';
}

export const TITLE_MAX = 10;
export const RANK_NAME_MAX = 10;

/**
 * 組織查詢（純函式，前後端共用）
 * @param {{ ranks?: {id, name}[], units?: {id, name, titles?}[] }} data
 */
export function createOrg({ ranks = [], units = [] } = {}) {
  const level = new Map(ranks.map((r, i) => [r.id, i + 1]));
  const rankIdOf = (user) => units.find((u) => u.id === user?.unitId)?.titles?.find((t) => t.title === user?.title)?.rankId || null;
  return {
    ranks,
    units,
    /** 位階的層級：1 = 最低；0 = 不存在 */
    levelOf: (rankId) => level.get(rankId) || 0,
    rankIdOf,
    /** 人員的層級：0 = 沒有位階 */
    userLevel: (user) => level.get(rankIdOf(user)) || 0,
    rankName: (rankId) => ranks.find((r) => r.id === rankId)?.name || '',
    unitName: (unitId) => units.find((u) => u.id === unitId)?.name || '',
  };
}

/** 是否達到某位階以上（位階已刪除 → 不符合） */
export const atLeast = (org, user, rankId) => {
  const need = org?.levelOf(rankId) || 0;
  return need > 0 && (org.userLevel(user) || 0) >= need;
};

/** 顯示名稱表（給 slotLabel 用）：'unit:<id>' → 單位名、'rank:<id>' → 位階名 */
export function orgNames(org) {
  if (!org) return {};
  return Object.fromEntries([
    ...org.units.map((u) => [`unit:${u.id}`, u.name]),
    ...org.ranks.map((r) => [`rank:${r.id}`, r.name]),
  ]);
}
