/**
 * 框選：在 🧩 方塊畫面的空白處按住滑鼠拖出框框，框到的步驟、欄位就選起來
 * 選好的可以一起拖曳移動、複製，或拖到 📐 模板存成模板（不用切換模式、不用按鈕）
 *
 * - 只處理滑鼠和觸控筆；手指在手機上是捲動畫面，手機是「按住方塊不動再放開」來選（touch-drag.js 的 onHold）
 * - 從按鈕、方塊、輸入框上開始拖不算（那是點擊或拖曳方塊）
 * - 按住 Shift（Mac 的 ⌘ 也可以）= 加選；不然換成這次框到的
 * - 點一下空白處、按 Esc = 取消選取（回傳空的選取）
 * - 可以框的區域標 data-marquee；可以被框到的方塊標 data-sel-task="步驟代碼" / data-sel-field="欄位代碼"
 * - 📍 地點管理：區域標 data-marquee="wh"、倉庫標 data-sel-wh="倉庫 id"（回傳 whs；opts.zone = 'wh'）
 * - 🗄️ 歸檔設定：區域標 data-marquee="arc"、申請業務標 data-sel-wf、歸檔目標標 data-sel-at（回傳 wfs、ats）
 */
const MIN_MOVE = 6; // 移動超過幾 px 才算開始框（不然是點一下）
const SEL_ATTRS = { selTask: 'task', selField: 'field', selWh: 'wh', selWf: 'wf', selAt: 'at' };
const SEL_QUERY = '[data-sel-task], [data-sel-field], [data-sel-wh], [data-sel-wf], [data-sel-at]';
const SKIP = `button, a, input, select, textarea, label, summary, [draggable="true"], ${SEL_QUERY}`;

/** 兩個矩形有沒有重疊 */
export const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
/** 兩個點 → 矩形 */
export const boxOf = (x1, y1, x2, y2) => ({ left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) });
/**
 * 框到哪些
 * @param {{ left, top, right, bottom }} box
 * @param {{ kind: 'task'|'field', id: string, rect: object }[]} items
 */
export function pickInBox(box, items) {
  const out = { tasks: [], fields: [], whs: [], wfs: [], ats: [] };
  const key = { task: 'tasks', field: 'fields', wh: 'whs', wf: 'wfs', at: 'ats' };
  items.forEach((i) => { if (intersects(box, i.rect)) out[key[i.kind] || 'fields'].push(i.id); });
  return out;
}

/**
 * @param {Document} doc
 * @param {Window} win
 * @param {{ onSelect: (picked: { tasks: string[], fields: string[] }, opts: { additive: boolean }) => void }} p
 */
export function createMarquee(doc = document, win = window, { onSelect }) {
  let start = null; // 按下去的位置：{ x, y, zone, additive }
  let box = null;   // 畫在畫面上的框

  const clear = () => {
    start = null;
    if (box) { box.remove(); box = null; }
    doc.body.style.userSelect = '';
  };

  doc.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || ev.pointerType === 'touch') return;
    const zone = ev.target.closest?.('[data-marquee]');
    if (!zone || ev.target.closest(SKIP)) return;
    start = { x: ev.clientX, y: ev.clientY, zone, additive: ev.shiftKey || ev.metaKey || ev.ctrlKey };
  });

  doc.addEventListener('pointermove', (ev) => {
    if (!start) return;
    if (!box) {
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < MIN_MOVE) return;
      box = doc.createElement('div');
      box.setAttribute('aria-hidden', 'true');
      box.style.cssText = 'position:fixed;z-index:60;border:2px dashed #7c3aed;background:rgba(124,58,237,.12);border-radius:8px;pointer-events:none;';
      doc.body.appendChild(box);
      doc.body.style.userSelect = 'none'; // 框的時候不要反白文字
      win.getSelection?.()?.removeAllRanges();
    }
    const r = boxOf(start.x, start.y, ev.clientX, ev.clientY);
    Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px` });
    ev.preventDefault();
  });

  doc.addEventListener('pointerup', (ev) => {
    if (!start) return;
    const s = start;
    const drew = !!box;
    clear();
    const zoneKind = s.zone.dataset.marquee || '';
    if (!drew) { onSelect({ tasks: [], fields: [], whs: [], wfs: [], ats: [] }, { additive: false, click: true, zone: zoneKind }); return; } // 點一下空白處＝取消選取
    const r = boxOf(s.x, s.y, ev.clientX, ev.clientY);
    const root = s.zone.closest('#wf-editor') || doc;
    const items = [...root.querySelectorAll(SEL_QUERY)].map((el) => {
      const attr = Object.keys(SEL_ATTRS).find((k) => el.dataset[k]) || 'selField';
      return { kind: SEL_ATTRS[attr], id: el.dataset[attr], rect: el.getBoundingClientRect() };
    });
    // 放開後瀏覽器會送一次 click：擋掉，免得剛好點到東西
    const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
    doc.addEventListener('click', stop, { capture: true, once: true });
    win.setTimeout(() => doc.removeEventListener('click', stop, { capture: true }), 0);
    onSelect(pickInBox(r, items), { additive: s.additive, zone: zoneKind });
  });

  doc.addEventListener('pointercancel', clear);
  win.addEventListener('blur', clear);
  doc.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !ev.target.closest?.('input, select, textarea')) onSelect({ tasks: [], fields: [] }, { additive: false, key: true });
  });
}
