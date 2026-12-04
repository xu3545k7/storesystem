/**
 * 畫面重畫時，留住裡面可以捲動的區塊捲到的位置
 * （例如左右捲動的組織圖、手機的單位分頁、📐 模板面板）。不然一按展開、勾選，就跳回最前面
 *
 * 標記：可以捲動的區塊加 data-keep-scroll="名稱"（同一個畫面裡不要重複）
 * 用法：const snap = scrollSnapshot(main); main.innerHTML = …; scrollRestore(main, snap);
 */

/** 記下每個標記區塊捲到哪裡 */
export function scrollSnapshot(root) {
  const out = {};
  root?.querySelectorAll?.('[data-keep-scroll]')?.forEach((el) => {
    if (el.scrollLeft || el.scrollTop) out[el.dataset.keepScroll] = [el.scrollLeft, el.scrollTop];
  });
  return out;
}

/** 重畫之後捲回原本的位置（名稱一樣的區塊） */
export function scrollRestore(root, snap = {}) {
  if (!Object.keys(snap).length) return;
  root?.querySelectorAll?.('[data-keep-scroll]')?.forEach((el) => {
    const pos = snap[el.dataset.keepScroll];
    if (!pos) return;
    el.scrollLeft = pos[0];
    el.scrollTop = pos[1];
  });
}
