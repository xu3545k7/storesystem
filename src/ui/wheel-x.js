/**
 * 滑鼠滾輪改成左右捲動：游標在標了 data-wheel-x 的區塊（例如很寬的 🗺️ 組織圖）裡面時，
 * 滾輪往下＝往右、往上＝往左；移到外面就恢復原本的上下捲動
 *
 * - 區塊本身放得下（不用左右捲）時不改
 * - 已經捲到最左／最右，還往同一個方向滾 → 交還給整頁上下捲（不會卡在圖上下不去）
 * - 觸控板本來就能左右滑（deltaX 比較大）、Shift＋滾輪、Ctrl＋滾輪（縮放）：照瀏覽器原本的
 */

/**
 * 這次滾輪要讓區塊左右移多少（0＝不改，照原本的上下捲）
 * @param {{ deltaX: number, deltaY: number, deltaMode?: number, shiftKey?: boolean, ctrlKey?: boolean }} ev
 * @param {{ scrollLeft: number, scrollWidth: number, clientWidth: number }} box
 */
export function wheelToX(ev, box) {
  if (!box || ev.ctrlKey || ev.shiftKey) return 0;
  if (Math.abs(ev.deltaX) >= Math.abs(ev.deltaY)) return 0; // 觸控板左右滑：瀏覽器自己會處理
  const max = box.scrollWidth - box.clientWidth;
  if (max <= 1) return 0; // 放得下，不用左右捲
  const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? box.clientWidth : 1; // 以行／頁為單位的滑鼠
  const dx = ev.deltaY * unit;
  if (dx < 0 && box.scrollLeft <= 0) return 0;      // 已經在最左邊
  if (dx > 0 && box.scrollLeft >= max - 1) return 0; // 已經在最右邊
  return dx;
}

/** 開始處理（整頁一個監聽，畫面重畫也不用重新綁） */
export function createWheelX(doc = document) {
  doc.addEventListener('wheel', (ev) => {
    const box = ev.target?.closest?.('[data-wheel-x]');
    const dx = wheelToX(ev, box);
    if (!dx) return;
    ev.preventDefault();
    box.scrollLeft += dx;
  }, { passive: false });
}
