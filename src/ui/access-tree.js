/**
 * 「誰」勾選器（views/access-picker.js）裡每個單位的上下關係：整個單位 → 職稱 → 人
 *   - 勾上面的（整個單位、職稱）→ 下面相關的一起顯示打勾，標「符合職稱「堂長」」「包含在整個一堂」
 *     存的時候只存上面那一個（之後換成這個職稱的人也適用）
 *   - 改了下面被帶著勾的任何一個 → 上面那個拆掉，其他原本被帶著的改成各自勾（標注拿掉），改的那個取消
 *   - 取消上面的 → 下面跟著取消（勾上面時，下面原本各自的勾就清掉了，不會留著看不見的設定）
 *
 * 每個勾選框：data-ap-node = u（整個單位）／t（職稱）／p（人），data-ap-title = 職稱，
 *   data-ap-on = 自己有沒有被勾（不含被上面帶著的）；畫面上的 checked = 自己勾 或 被上面帶著
 */

const nodes = (group) => [...group.querySelectorAll('input[data-ap-node]')];
const on = (el) => el.dataset.apOn === '1';
const setOn = (el, v) => { el.dataset.apOn = v ? '1' : ''; };

/** 上一層：人 → 他的職稱（單位裡有這個職稱時）或整個單位；職稱 → 整個單位 */
function parentOf(el, group) {
  const all = nodes(group);
  const unit = all.find((x) => x.dataset.apNode === 'u') || null;
  if (el.dataset.apNode === 'p') {
    const title = el.dataset.apTitle && all.find((x) => x.dataset.apNode === 't' && x.dataset.apTitle === el.dataset.apTitle);
    return title || unit;
  }
  return el.dataset.apNode === 't' ? unit : null;
}

const childrenOf = (el, group) => nodes(group).filter((x) => x !== el && parentOf(x, group) === el);
const descendantsOf = (el, group) => childrenOf(el, group).flatMap((c) => [c, ...descendantsOf(c, group)]);

/** 被上面帶著勾的話，是哪一個（最上面那個） */
function coveredBy(el, group) {
  let by = null;
  for (let x = parentOf(el, group); x; x = parentOf(x, group)) if (on(x)) by = x;
  return by;
}

/** 依 data-ap-on 重畫：打勾、標注 */
export function paintAccessGroup(group) {
  nodes(group).forEach((el) => {
    const by = coveredBy(el, group);
    el.checked = on(el) || !!by;
    const tag = el.closest('label')?.querySelector('[data-ap-via]');
    if (!tag) return;
    tag.textContent = by ? (by.dataset.apNode === 't' ? `✓ 符合職稱「${by.dataset.apTitle}」` : `✓ 包含在「${by.dataset.apLabel || '整個單位'}」`) : '';
    tag.classList.toggle('hidden', !by);
  });
  // 單位標題旁的「已勾 N」
  const badge = group.querySelector(':scope > summary [data-ap-count]');
  if (badge) {
    const n = nodes(group).filter((el) => el.checked).length;
    badge.textContent = `已勾 ${n}`;
    badge.classList.toggle('hidden', !n);
  }
}

/**
 * 勾選框被點了（瀏覽器已經切換好 el.checked）
 * @param {HTMLInputElement} el
 */
export function changeAccessNode(el) {
  const group = el.closest('[data-ap-group]');
  if (!group) return;
  const v = el.checked;
  const by = coveredBy(el, group);
  if (by) {
    // 改了被帶著的 → 從帶著它的那層一路拆到它的上一層：每一層的其他項目改成各自勾
    const path = [];
    for (let x = parentOf(el, group); x; x = parentOf(x, group)) { path.unshift(x); if (x === by) break; }
    path.forEach((x, i) => {
      const next = path[i + 1] || el;
      setOn(x, false);
      childrenOf(x, group).forEach((y) => { if (y !== next) setOn(y, true); });
    });
  }
  setOn(el, v);
  if (v && !by) descendantsOf(el, group).forEach((d) => setOn(d, false)); // 下面改由這一個帶著
  paintAccessGroup(group);
}

/** 直接設定（例如「依單位與層級」加了「整個一堂」） */
export function setAccessNode(el, v) {
  el.checked = v;
  changeAccessNode(el);
}

/** 讀設定時要不要算這個勾選框：被上面帶著的不另外存 */
export function accessPicked(el) {
  if (!el.dataset.apNode) return el.checked;
  const group = el.closest('[data-ap-group]');
  return on(el) && !(group && coveredBy(el, group));
}
