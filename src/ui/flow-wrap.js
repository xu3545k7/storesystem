/**
 * 流程圖自動換行：電腦上一排放不下就接到下一排，不用左右捲動，一張圖看完整個流程
 * 換行的地方畫一條線：從上一排最後一個方塊的下面 → 往左 → 往下，箭頭指著下一排的第一個
 *
 * 標記方式（畫面 HTML 裡）：
 * - 流程容器標 data-flow-wrap（要是 relative、flex-wrap）
 * - 裡面每一段標 data-flow-unit：「箭頭區 data-flow-sep（符號標 data-flow-arrow）＋方塊 data-flow-node」
 *   箭頭和它後面的方塊在同一段，換行時一起走，所以一排的最後不會留下指向空白的箭頭
 * - 手機由上到下一直排（flex-col），不用畫線
 * 畫面重畫、視窗大小改變、旁邊的面板開關（容器變寬變窄）都會重算
 */
const LINE = 'rgb(var(--l-slate-400))'; // 和 → 一樣的灰色（slate-400；深色模式自動對應，見 ui/theme.js）
let seq = 0;

/**
 * 算出換行的連接線（純計算，方便測試）；座標都相對於流程容器
 * @param {{ top: number, bottom: number }[]} units 每一段
 * @param {{ left: number, top: number, bottom: number, width: number, height: number }[]} nodes 每一段的方塊
 * @param {({ left: number, width: number }|null)[]} seps 每一段的箭頭區（第一段沒有）
 * @returns {{ rowStarts: number[], paths: string[] }} rowStarts：哪幾段是新的一排的開頭
 */
export function wrapLines(units, nodes, seps) {
  const rowStarts = [];
  const paths = [];
  const r = Math.round;
  let start = 0; // 這一排從第幾段開始
  for (let i = 1; i < units.length; i++) {
    if (units[i].top <= units[i - 1].top + 2) continue; // 同一排
    rowStarts.push(i);
    const prev = nodes[i - 1];
    const node = nodes[i];
    const sep = seps[i] || { left: node.left - 24, width: 16 };
    // 上一排最低的地方（別欄比較高時，例如打開了「＋ 同時再做一件事」，線不能從它中間穿過去）
    const rowBottom = Math.max(prev.bottom, ...units.slice(start, i).map((u) => u.bottom), ...nodes.slice(start, i).map((n) => n.bottom));
    start = i;
    const yGap = r((rowBottom + units[i].top) / 2);           // 兩排中間
    const x1 = r(prev.left + prev.width / 2);                 // 上一排最後一個的下面
    const x2 = r(sep.left + sep.width / 2);                   // 下一排開頭的箭頭區
    const y2 = r(node.top + node.height / 2);                 // 和其他 → 一樣在中間高度
    paths.push(`M${x1} ${r(prev.bottom)} V${yGap} H${x2} V${y2} H${r(node.left - 3)}`);
  }
  return { rowStarts, paths };
}

/** 重算一個流程容器的換行線 */
export function layoutFlowWrap(box, win = window) {
  const units = [...box.children].filter((el) => el.hasAttribute?.('data-flow-unit'));
  const arrows = units.map((u) => u.querySelector('[data-flow-arrow]'));
  arrows.forEach((a) => { if (a && a.style.visibility) a.style.visibility = ''; });
  let svg = [...box.children].find((el) => el.hasAttribute?.('data-flow-lines')) || null;
  const rowWise = String(win.getComputedStyle(box).flexDirection || '').startsWith('row');
  if (!rowWise || units.length < 2) { svg?.remove(); return; }

  const base = box.getBoundingClientRect();
  const rel = (el) => {
    const b = el.getBoundingClientRect();
    return { left: b.left - base.left, top: b.top - base.top, bottom: b.bottom - base.top, width: b.width, height: b.height };
  };
  const { rowStarts, paths } = wrapLines(
    units.map(rel),
    units.map((u) => rel(u.querySelector('[data-flow-node]') || u)),
    units.map((u) => { const s = u.querySelector('[data-flow-sep]'); return s ? rel(s) : null; }),
  );
  // 新的一排開頭：→ 換成畫的線（線從上面下來再轉進方塊）
  rowStarts.forEach((i) => { if (arrows[i]) arrows[i].style.visibility = 'hidden'; });
  const d = paths.join(' ');
  if (!d) { svg?.remove(); return; }
  if (svg && svg.getAttribute('data-d') === d) return; // 沒變就不動（免得一直重畫）
  if (!svg) {
    svg = box.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('data-flow-lines', '');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none;';
    box.appendChild(svg);
  }
  const id = svg.getAttribute('data-id') || `flow-arrow-${++seq}`;
  svg.setAttribute('data-id', id);
  svg.setAttribute('data-d', d);
  svg.innerHTML = `<defs><marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M1 1 L9 5 L1 9" fill="none" style="stroke:${LINE}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
    ${paths.map((p) => `<path d="${p}" fill="none" style="stroke:${LINE}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" marker-end="url(#${id})"/>`).join('')}`;
}

/**
 * 開始自動重算：畫面有變（重畫、樣式載入）、視窗大小改變、容器寬度改變時
 * @param {Document} doc
 * @param {Window} win
 */
export function createFlowWrap(doc = document, win = window) {
  if (!win.MutationObserver) return;
  let queued = false;
  const watched = new WeakSet();
  const ro = win.ResizeObserver ? new win.ResizeObserver(() => schedule()) : null;
  const run = () => {
    queued = false;
    doc.querySelectorAll('[data-flow-wrap]').forEach((box) => {
      if (ro && !watched.has(box)) { watched.add(box); ro.observe(box); }
      layoutFlowWrap(box, win);
    });
  };
  // 連續好幾個變動只算一次（用計時器，不用 requestAnimationFrame：分頁在背景時它不會跑）
  function schedule() {
    if (queued) return;
    queued = true;
    win.setTimeout(run, 30);
  }
  // 自己畫的線改了不用再算
  const ours = (n) => n?.nodeType === 1 && !!n.closest?.('[data-flow-lines]');
  new win.MutationObserver((recs) => {
    if (recs.some((r) => !ours(r.target))) schedule();
  }).observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] }); // 打開／收起（例如「＋ 同時再做一件事」）方塊會變高，線要重畫
  win.addEventListener('resize', schedule);
  schedule();
}
