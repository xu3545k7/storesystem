/**
 * 拖曳時的半透明預覽（滑鼠、手機都一樣）
 *
 *   1. 跟著游標／手指走的半透明方塊（原本的位置變淡）
 *   2. 移到「放得下」的地方時，那裡出現一個半透明、虛線框的方塊：放開後就會在這裡
 *      放不下的地方（例如職稱拖到別的單位）不會出現
 *
 * 標記方式（畫面上加屬性就好，不用寫程式）：
 *   被拖的東西：draggable="true" data-drag-kind="perm"      （data-drag-ghost="選擇器"：預覽改用外框）
 *               data-drag-count="3"：好幾個一起拖（選好的方塊），預覽角落標「×3」
 *   放的區域：  data-drop-zone="perm"（可以寫好幾種，用空白分開）
 *   預覽放哪裡：區域裡的 [data-drop-slot~="perm"]（沒有就放在區域最後面）
 *               data-drop-float：預覽浮在區域上面、不佔位置（流程圖的箭頭：佔了位置會把後面擠到下一排）
 *   預覽一放進去就把區域擠走（換行、往下推，游標不在區域上了）→ 自動改成浮在上面，不然會一直跳
 * 「放不放得下」仍由畫面原本的 ondragover 決定（有 preventDefault 才算），這裡只負責顯示。
 * 手機的拖曳由 ui/touch-drag.js 轉成同樣的事件，所以兩邊共用這一份。
 */

/** 透明圖：把瀏覽器內建的拖曳影像藏起來，改用我們自己的半透明方塊 */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** 好幾個一起拖：預覽角落的「×3」 */
export function addCountBadge(ghost, src, doc = document) {
  const n = Number(src?.dataset?.dragCount || 0);
  if (n < 2) return;
  const b = doc.createElement('span');
  b.textContent = `×${n}`;
  b.style.cssText = 'position:absolute;top:-10px;right:-10px;z-index:1;background:#6d28d9;color:#fff;border-radius:9999px;padding:2px 9px;font-weight:800;font-size:15px;box-shadow:0 2px 6px rgba(0,0,0,.3);';
  ghost.appendChild(b);
}

/** 複製一份當作預覽（拿掉 id、事件、拖曳屬性，避免重複或誤觸） */
function cloneForPreview(box) {
  const c = box.cloneNode(true);
  [c, ...c.querySelectorAll('*')].forEach((n) => {
    n.removeAttribute?.('id');
    n.removeAttribute?.('draggable');
    [...(n.attributes || [])].forEach((a) => { if (/^on/i.test(a.name)) n.removeAttribute(a.name); });
  });
  c.setAttribute('aria-hidden', 'true');
  c.classList.remove('drag-source');
  c.style.opacity = '';
  return c;
}

export function createDragPreview(doc = document, win = window) {
  let blank = null;
  try { blank = new win.Image(); blank.src = BLANK; } catch { /* 測試環境沒有 Image */ }
  let s = null; // { src, box, kind, ghost, dx, dy, zone, preview, clearTimer }

  const removePreview = () => {
    if (s?.preview) s.preview.remove();
    if (s?.posFix) { s.posFix.style.position = ''; s.posFix = null; }
    if (s) { s.preview = null; s.zone = null; }
  };
  /** 預覽改成浮在區域正中間（不佔位置，不會把東西擠來擠去） */
  const floatIn = (p, zone) => {
    if (win.getComputedStyle(zone).position === 'static') { zone.style.position = 'relative'; s.posFix = zone; }
    const w = s.box.getBoundingClientRect().width;
    if (w) p.style.width = `${Math.ceil(w) + 1}px`; // 無條件進位：少一點點字就會折成兩行
    p.classList.add('drag-preview-float');
    if (p.parentElement !== zone) zone.appendChild(p);
    // 一排的開頭／結尾：不要超出流程圖的範圍
    const area = (zone.closest('[data-flow-wrap]') || doc.documentElement).getBoundingClientRect();
    const r = p.getBoundingClientRect();
    const dx = r.left < area.left ? area.left - r.left : r.right > area.right ? area.right - r.right : 0;
    if (dx) p.style.transform = `translate(calc(-50% + ${Math.round(dx)}px), -50%)`;
  };

  const cleanup = () => {
    if (!s) return;
    win.clearTimeout(s.clearTimer);
    removePreview();
    s.ghost?.remove();
    s.box.classList.remove('drag-source');
    s = null;
    doc.querySelectorAll('[data-drag-preview]').forEach((n) => n.remove()); // 畫面重畫時留下的
  };

  /** 被拖的東西開始拖：記住它；滑鼠拖曳時自己畫半透明方塊 */
  doc.addEventListener('dragstart', (e) => {
    const src = e.target?.closest?.('[draggable="true"]');
    if (!src) return;
    if (e.isTrusted && src.closest('[data-pointer-drag]')) return; // 這一區用 touch-drag.js 自己拖（不用瀏覽器內建的）
    cleanup();
    const box = (src.dataset.dragGhost && src.closest(src.dataset.dragGhost)) || src;
    s = { src, box, kind: src.dataset.dragKind || '', ghost: null, zone: null, preview: null, clearTimer: 0, native: !!e.isTrusted };
    box.classList.add('drag-source');
    if (e.isTrusted && e.dataTransfer) {
      // 滑鼠（電腦）：藏起瀏覽器的拖曳影像，改用自己的（手機的由 touch-drag.js 畫）
      try { if (blank) e.dataTransfer.setDragImage(blank, 0, 0); } catch { /* 不支援就用瀏覽器的 */ }
      const r = box.getBoundingClientRect();
      const g = cloneForPreview(box);
      g.classList.add('drag-ghost');
      g.style.width = `${r.width}px`;
      s.dx = e.clientX - r.left;
      s.dy = e.clientY - r.top;
      g.style.transform = `translate(${r.left}px, ${r.top}px)`;
      addCountBadge(g, src, doc);
      doc.body.appendChild(g);
      s.ghost = g;
    }
  }, true);

  /**
   * 拖曳經過：移動半透明方塊；在放得下的區域顯示落點預覽
   * 用冒泡階段（畫面上的 ondragover 先跑完，才知道「放不放得下」）
   */
  doc.addEventListener('dragover', (e) => {
    if (!s) return;
    if (s.ghost && (e.clientX || e.clientY)) s.ghost.style.transform = `translate(${e.clientX - s.dx}px, ${e.clientY - s.dy}px)`;
    // 區域可能一層包一層（組織圖：階層的格子收職稱、裡面的職稱方塊收人員）→ 往外找收這種東西的那一層
    let zone = e.target?.closest?.('[data-drop-zone]');
    while (zone && s.kind && !String(zone.dataset.dropZone).split(/\s+/).includes(s.kind)) zone = zone.parentElement?.closest('[data-drop-zone]');
    const fits = zone && e.defaultPrevented && !zone.contains(s.box); // 原本就在這裡：不用預覽
    if (!fits) {
      // 稍等一下才拿掉：在方塊之間移動時不會一閃一閃
      if (s.preview && !s.clearTimer) s.clearTimer = win.setTimeout(() => { if (s) { s.clearTimer = 0; removePreview(); } }, 150);
      return;
    }
    win.clearTimeout(s.clearTimer);
    s.clearTimer = 0;
    if (s.zone === zone && s.preview?.isConnected) return;
    removePreview();
    const p = cloneForPreview(s.box);
    p.classList.add('drag-preview');
    p.setAttribute('data-drag-preview', '');
    const slot = (s.kind && zone.querySelector(`[data-drop-slot~="${s.kind}"]`)) || zone;
    s.zone = zone;
    s.preview = p;
    if (zone.hasAttribute('data-drop-float')) { floatIn(p, zone); return; }
    slot.appendChild(p);
    // 放進去後區域被擠走了（剛好在換行的地方、變高往下推）：游標下面不再是它 → 改成浮在上面
    if (e.clientX || e.clientY) {
      const r = zone.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) floatIn(p, zone);
    }
  }, false);

  // 放下或取消：都清掉（放下後畫面會重畫）
  doc.addEventListener('drop', () => win.setTimeout(cleanup, 0), true);
  doc.addEventListener('dragend', cleanup, true);
  // 保險：拖著的東西中途被重畫掉的話，瀏覽器的 dragend 送不到這裡 → 半透明方塊會卡在畫面上
  //   滑鼠拖曳中不會有 mousemove；放開後滑鼠一動（沒按著）就表示拖完了，收掉
  doc.addEventListener('mousemove', (e) => { if (s?.native && e.buttons === 0) cleanup(); }, true);

  return { active: () => !!s, cleanup };
}
