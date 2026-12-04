/**
 * 手機也能拖曳：按住約 0.3 秒 → 方塊浮起來跟著手指走 → 放開就放下
 *
 * 瀏覽器內建的拖曳（draggable、ondragstart、ondragover、ondrop）在手機觸控上不會動，
 * 這裡把觸控轉成同樣的拖曳事件，所以畫面上原本寫好的 ondragstart、ondrop 都不用改：
 *   - 輕點：照常是點擊（例如打開設定）
 *   - 按住不動 → 開始拖；手指一碰就滑動 → 當作捲動畫面，不拖
 *   - 拖到畫面上下邊緣會自動捲動；可以左右捲的區塊（例如流程圖）拖到左右邊緣也會捲
 *   - 拖的時候原本的位置變淡，放開後如果那裡不能放，就什麼都不變
 * 點選的替代方式（⇅、⇄ 再點「移到…」）仍保留，給不方便拖曳的人用。
 *
 * 元素上加 data-drag-ghost="選擇器"：浮起來的影像改用最近的那個外框（例如只有 ⠿ 把手可以拖時，顯示整個方塊）
 *
 * 按住不動、沒有拖就放開 → 呼叫 onHold(元素)；它回傳 true 就當作「長按」處理掉（例如流程方塊的多選），不會放下
 *
 * 滑鼠也可以走這一套：放在 [data-pointer-drag] 區域裡的拖曳（例如 🗄️ 歸檔設定）不用瀏覽器內建的拖曳，
 * 按下去移動超過 5px 就開始拖（不用按住等）。Safari 內建的拖曳在這種卡片裡常常「抓不起來」，這樣跟手機一樣穩。
 */
import { addCountBadge } from './drag-preview.js';

const HOLD_MS = 300;   // 按住多久開始拖
const SLOP = 10;       // 開始前手指移動超過這個距離 → 當作捲動
const EDGE_TOP = 90;   // 上緣自動捲動範圍
const EDGE_BOTTOM = 120; // 下緣（含手機下方選單列）
const EDGE_SIDE = 44;
const MOUSE_SLOP = 5;  // 滑鼠：按下去移動超過這個距離就開始拖

function makeDataTransfer() {
  const data = {};
  const types = [];
  return {
    effectAllowed: 'all', dropEffect: 'none', types,
    setData(k, v) { data[k] = String(v); if (!types.includes(k)) types.push(k); }, getData(k) { return data[k] || ''; }, clearData() {}, setDragImage() {},
  };
}

/**
 * @param {Document} doc
 * @param {Window} win
 * @param {{ onHold?: (src: Element) => boolean }} [opts]
 * @returns {{ begin(src: Element, x: number, y: number): void, move(x: number, y: number): void, end(): void, cancel(): void, active(): boolean }}
 *   begin／move／end 也可以直接呼叫（測試用）
 */
export function createTouchDrag(doc = document, win = window, { onHold = null } = {}) {
  let pending = null; // 按住中、還沒開始拖：{ src, x, y, timer }
  let drag = null;    // 拖曳中：{ src, box, ghost, dx, dy, x, y, dt, over, accepted, raf }
  let touching = false;

  const fire = (el, type, d = drag) => {
    if (!el) return null;
    const ev = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(ev, {
      dataTransfer: { value: d?.dt || makeDataTransfer() },
      clientX: { value: d?.x ?? 0 },
      clientY: { value: d?.y ?? 0 },
      // 滑鼠拖曳時按著的鍵（例如 ⌥ Option／Ctrl＝複製）
      altKey: { value: !!d?.keys?.altKey },
      ctrlKey: { value: !!d?.keys?.ctrlKey },
      metaKey: { value: !!d?.keys?.metaKey },
      shiftKey: { value: !!d?.keys?.shiftKey },
    });
    el.dispatchEvent(ev);
    return ev;
  };

  const cancelPending = () => {
    if (pending) clearTimeout(pending.timer);
    pending = null;
  };

  /** 手指下面是哪個元素：送 dragleave／dragenter／dragover，記下那裡能不能放 */
  const hitTest = () => {
    const el = doc.elementFromPoint(drag.x, drag.y);
    if (el !== drag.over) {
      if (drag.over) fire(drag.over, 'dragleave');
      drag.over = el;
      if (el) fire(el, 'dragenter');
    }
    const ev = fire(el, 'dragover');
    drag.accepted = !!ev?.defaultPrevented; // 跟瀏覽器一樣：ondragover 有 preventDefault 才算可以放
  };

  /** 靠近邊緣時自動捲動 */
  const tick = () => {
    if (!drag) return;
    let moved = false;
    const h = win.innerHeight;
    let dy = 0;
    if (drag.y < EDGE_TOP) dy = -Math.ceil((EDGE_TOP - drag.y) / 5);
    else if (drag.y > h - EDGE_BOTTOM) dy = Math.ceil((drag.y - (h - EDGE_BOTTOM)) / 5);
    if (dy) {
      const before = win.scrollY;
      win.scrollBy(0, dy);
      moved = win.scrollY !== before;
    }
    const box = drag.over?.closest?.('.overflow-x-auto');
    if (box && box.scrollWidth > box.clientWidth) {
      const r = box.getBoundingClientRect();
      const dx = drag.x < r.left + EDGE_SIDE ? -10 : drag.x > r.right - EDGE_SIDE ? 10 : 0;
      if (dx) {
        const before = box.scrollLeft;
        box.scrollLeft += dx;
        moved = moved || box.scrollLeft !== before;
      }
    }
    if (moved) hitTest(); // 畫面捲了，手指下面換了東西
    drag.raf = win.requestAnimationFrame(tick);
  };

  /** 點擊在拖曳結束後會多觸發一次，擋掉 */
  const swallowNextClick = () => {
    const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
    doc.addEventListener('click', stop, true);
    win.setTimeout(() => doc.removeEventListener('click', stop, true), 450);
  };

  const api = {
    active: () => !!drag,
    begin(src, x, y) {
      cancelPending();
      if (drag || !src?.isConnected) return;
      const box = (src.dataset?.dragGhost && src.closest(src.dataset.dragGhost)) || src;
      const r = box.getBoundingClientRect();
      const ghost = box.cloneNode(true);
      ghost.setAttribute('aria-hidden', 'true');
      ghost.setAttribute('data-touch-ghost', '');
      ghost.removeAttribute('id');
      ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
      Object.assign(ghost.style, {
        position: 'fixed', left: '0', top: '0', margin: '0', width: `${r.width}px`, zIndex: '9999',
        pointerEvents: 'none', opacity: '0.6', boxShadow: '0 14px 30px rgba(15,23,42,.35)', borderRadius: '12px', // 半透明：看得到底下要放的位置
      });
      addCountBadge(ghost, src, doc); // 好幾個一起拖：×3
      doc.body.appendChild(ghost);
      drag = { src, box, ghost, dx: x - r.left, dy: y - r.top, x, y, x0: x, y0: y, moved: false, mouse: false, dt: makeDataTransfer(), over: null, accepted: false, raf: 0 };
      box.style.opacity = '0.4';
      win.navigator?.vibrate?.(15);
      fire(src, 'dragstart');
      api.move(x, y);
      drag.raf = win.requestAnimationFrame(tick);
    },
    move(x, y) {
      if (!drag) return;
      drag.x = x;
      drag.y = y;
      if (Math.hypot(x - drag.x0, y - drag.y0) > SLOP) drag.moved = true;
      drag.ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px) scale(1.04)`;
      hitTest();
    },
    end() { finish(false); },
    cancel() { finish(true); },
  };

  function finish(cancelled) {
    const d = drag;
    if (!d) return;
    drag = null;
    win.cancelAnimationFrame(d.raf);
    d.ghost.remove();
    d.box.style.opacity = '';
    // 按住沒拖就放開：交給 onHold（長按）；它沒處理才照一般拖曳放下
    const held = !cancelled && !d.moved && !d.mouse && !!onHold?.(d.src);
    if (d.mouse) Object.assign(doc.body.style, { cursor: '', userSelect: '' });
    if (!cancelled && !held && d.accepted && d.over) fire(d.over, 'drop', d);
    fire(d.src, 'dragend', d);
    if (!d.src.isConnected) fire(doc.documentElement, 'dragend', d); // 拖著的東西中途被重畫掉：送到頁面，讓預覽等收尾
    swallowNextClick();
  }

  doc.addEventListener('touchstart', (e) => {
    touching = true;
    if (drag || e.touches.length !== 1) { cancelPending(); return; }
    const src = e.target.closest?.('[draggable="true"]');
    if (!src || e.target.closest('input, select, textarea')) return;
    const t = e.touches[0];
    const p = { src, x: t.clientX, y: t.clientY, timer: 0 };
    p.timer = win.setTimeout(() => { if (pending === p) api.begin(p.src, p.x, p.y); }, HOLD_MS);
    pending = p;
  }, { passive: true });

  doc.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    if (!t) return;
    if (pending && Math.hypot(t.clientX - pending.x, t.clientY - pending.y) > SLOP) cancelPending();
    if (drag) {
      e.preventDefault(); // 拖曳中不要捲動畫面
      api.move(t.clientX, t.clientY);
    }
  }, { passive: false });

  doc.addEventListener('touchend', (e) => {
    touching = e.touches.length > 0;
    cancelPending();
    if (drag) { e.preventDefault(); finish(false); }
  }, { passive: false });

  doc.addEventListener('touchcancel', () => {
    touching = false;
    cancelPending();
    finish(true);
  });

  // 滑鼠在 [data-pointer-drag] 區域：自己處理（不用瀏覽器內建的拖曳）
  let mouse = null; // 按下去、還沒開始拖：{ src, x, y }
  /** 記下按著的鍵；⌥ Option／Ctrl＝複製：游標換成「複製」 */
  const setKeys = (e) => {
    if (!drag) return;
    drag.keys = { altKey: !!e.altKey, ctrlKey: !!e.ctrlKey, metaKey: !!e.metaKey, shiftKey: !!e.shiftKey };
    doc.body.style.cursor = e.altKey || e.ctrlKey ? 'copy' : 'grabbing';
  };
  doc.addEventListener('pointerdown', (e) => {
    mouse = null;
    if (e.pointerType === 'touch' || e.button !== 0 || drag) return;
    const src = e.target.closest?.('[draggable="true"]');
    if (!src || !src.closest('[data-pointer-drag]') || e.target.closest('button, a, input, select, textarea, label')) return;
    mouse = { src, x: e.clientX, y: e.clientY, btn: e.buttons };
  }, true);
  // 擋掉瀏覽器內建的拖曳和反白（Safari 會先開始內建拖曳／拖反白的字，滑鼠就被搶走）；點擊照常
  doc.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || touching) return;
    const src = e.target.closest?.('[draggable="true"]');
    if (!src || !src.closest('[data-pointer-drag]') || e.target.closest('button, a, input, select, textarea, label')) return;
    e.preventDefault();
    win.getSelection?.()?.removeAllRanges();
  }, true);
  doc.addEventListener('pointermove', (e) => {
    if (!mouse) return;
    if (!drag) {
      if (mouse.btn && !(e.buttons & 1)) { mouse = null; return; } // 在視窗外放開了（有回報按鍵狀態的瀏覽器）
      if (Math.hypot(e.clientX - mouse.x, e.clientY - mouse.y) < MOUSE_SLOP) return;
      api.begin(mouse.src, mouse.x, mouse.y);
      if (!drag) { mouse = null; return; }
      drag.mouse = true;
      Object.assign(doc.body.style, { cursor: 'grabbing', userSelect: 'none' });
      win.getSelection?.()?.removeAllRanges();
    }
    e.preventDefault();
    setKeys(e);
    api.move(e.clientX, e.clientY);
  }, true);
  doc.addEventListener('pointerup', (e) => {
    if (!mouse) return;
    mouse = null;
    if (drag?.mouse) { setKeys(e); finish(false); }
  }, true);
  doc.addEventListener('pointercancel', () => {
    if (!mouse) return;
    mouse = null;
    if (drag?.mouse) finish(true);
  }, true);
  doc.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag?.mouse) { mouse = null; finish(true); return; }
    if (drag?.mouse) { setKeys(e); hitTest(); } // 拖到一半才按 ⌥：馬上看得出是複製
  }, true);
  doc.addEventListener('keyup', (e) => { if (drag?.mouse) { setKeys(e); hitTest(); } }, true);

  // 有的瀏覽器（例如 iPad）觸控也會啟動內建拖曳：觸控時一律交給上面處理，避免拖兩次
  // [data-pointer-drag] 區域裡的滑鼠拖曳也是（上面自己處理）
  doc.addEventListener('dragstart', (e) => {
    if (e.isTrusted && (touching || e.target?.closest?.('[data-pointer-drag]'))) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  // 按住時不要跳出長按選單
  doc.addEventListener('contextmenu', (e) => { if (pending || drag) e.preventDefault(); }, true);

  return api;
}
