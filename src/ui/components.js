/**
 * 共用 UI 元件：Toast、Modal、輸入對話框、標籤
 */
import { $, esc } from '../shared/html.js';
import { ROLES, STATUS, STEP_TYPES } from '../domain/constants.js';

export const UI = {
  _promptResolve: null,

  /* ---------- 📂 分組選擇器（views/group-picker.js）：開著的外框、分類記在這裡，畫面重畫後保持 ---------- */
  _gp: new Set(),
  gpToggle(key, open, el = null) {
    if (el?.closest('[data-gp-panel]')?.dataset.searching) return; // 打字找時自動展開的不記
    if (open) UI._gp.add(key); else UI._gp.delete(key);
  },
  /** 打字找：每一段字都要符合（名稱、說明、分類名稱）；符合的分類自動展開，沒有的藏起來 */
  gpFilter(input) {
    const panel = input.closest('[data-gp-panel]');
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) panel.dataset.searching = '1';
    let shown = 0;
    panel.querySelectorAll('[data-gp-item]').forEach((b) => {
      const ok = !words.length || words.every((w) => b.dataset.q.includes(w));
      b.hidden = !ok;
      if (ok) shown++;
    });
    panel.querySelectorAll('[data-gp-group]').forEach((g) => {
      const hits = 'gpHtml' in g.dataset
        ? !words.length || words.every((w) => g.dataset.q.includes(w))
        : [...g.querySelectorAll('[data-gp-item]')].some((b) => !b.hidden);
      if ('gpHtml' in g.dataset && hits && words.length) shown++;
      g.hidden = !hits;
      g.open = words.length ? hits : UI._gp.has(g.dataset.gpKey);
    });
    panel.querySelector('[data-gp-none]')?.classList.toggle('hidden', shown > 0);
    if (!words.length) setTimeout(() => { delete panel.dataset.searching; }, 0);
  },
  /** 用法 2（表單的值）：寫進 hidden input、按鈕換成選的名稱、收起來、觸發 change */
  gpSet(id, btn) {
    const input = document.getElementById(id);
    const root = btn.closest('[data-gp]');
    if (!input || !root) return;
    input.value = JSON.parse(btn.dataset.v);
    const label = root.querySelector('[data-gp-label]');
    if (label) { label.textContent = btn.dataset.label; label.classList.remove('text-slate-500'); }
    root.querySelectorAll('[data-gp-item][aria-current]').forEach((b) => { b.removeAttribute('aria-current'); b.classList.remove('border-blue-600', 'bg-blue-50'); });
    btn.setAttribute('aria-current', 'true');
    btn.classList.add('border-blue-600', 'bg-blue-50');
    if (root.tagName === 'DETAILS') { root.open = false; UI._gp.delete(root.id); }
    input.dispatchEvent(new Event('change', { bubbles: true }));
  },
  /** 用法 1＋close：選了就收起來 */
  gpClose(gid) {
    UI._gp.delete(gid);
    const el = document.getElementById(gid);
    if (el?.tagName === 'DETAILS') el.open = false;
  },
  /** 用法 1（選了就做事）：搜尋框清掉（畫面沒重畫時也看得到全部） */
  gpAfterPick(gid) {
    const q = document.getElementById(`${gid}-q`);
    if (q?.value) { q.value = ''; UI.gpFilter(q); }
  },

  /**
   * 提示訊息
   * @param {string} msg
   * @param {'info'|'success'|'notify'|'warn'|'error'} kind
   * @param {{ action?: { label: string, onClick: () => void }, actions?: { label: string, onClick: () => void }[], duration?: number }} [opts]
   *   actions：好幾個按鈕（例如「↩ 復原」「📄 兩邊都放」）
   */
  toast(msg, kind = 'info', { action = null, actions = [], duration = 3800 } = {}) {
    const colors = {
      info: 'bg-slate-900 text-white', success: 'bg-green-700 text-white',
      notify: 'bg-blue-800 text-white', warn: 'bg-amber-400 text-slate-900', error: 'bg-red-700 text-white',
    };
    const el = document.createElement('div');
    el.className = `anim-pop pointer-events-auto max-w-md w-full rounded-xl shadow-lg px-4 py-3 text-base font-medium flex items-center gap-3 ${colors[kind] || colors.info}`;
    const text = document.createElement('span');
    text.className = 'flex-1 min-w-0 break-words';
    text.textContent = msg;
    el.appendChild(text);

    const remove = () => {
      el.style.transition = 'opacity .3s';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 300);
    };
    [action, ...(actions || [])].filter(Boolean).forEach((a) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'shrink-0 min-h-[44px] px-3 rounded-lg border-2 border-current hover:bg-black/15 font-bold'; // 外框：文字直接在 toast 底色上，對比跟訊息一樣
      btn.textContent = a.label;
      btn.addEventListener('click', () => { remove(); a.onClick(); });
      el.appendChild(btn);
    });
    const root = $('#toast-root');
    root.style.bottom = `${UI._bottomBarHeight() + 16}px`; // 不要蓋住下面的「儲存」列、手機的選單列
    root.appendChild(el);
    setTimeout(remove, duration);
  },

  /** 畫面最下面貼著的列（流程編輯的「儲存流程」、視窗的按鈕列、手機的選單列）有多高：提示訊息放在它上面 */
  _bottomBarHeight() {
    const vh = window.innerHeight;
    const hs = [...document.querySelectorAll('.sticky.bottom-0, .fixed.bottom-0')]
      .filter((el) => el.tagName !== 'TFOOT' && el.id !== 'toast-root')
      .map((el) => el.getBoundingClientRect())
      // 電腦上視窗在正中間，按鈕列離底部還有一點距離：也算（不然提示會蓋住「送出」）
      .filter((r) => r.height > 0 && r.width > 0 && r.bottom >= vh - Math.min(120, vh * 0.12) && r.top < vh)
      .map((r) => vh - r.top);
    return Math.min(Math.max(0, ...hs), vh * 0.5);
  },

  /** @param {{ label?: string, wide?: boolean|'xl', onClose?: () => void }} opts onClose：視窗被關掉或換掉之前（例如申請單存草稿） */
  openModal(innerHtml, { label = '對話框', wide = false, onClose = null } = {}) {
    UI._runOnClose();
    UI._onClose = onClose;
    $('#modal-root').innerHTML = `
      <div class="fixed inset-0 z-[60] flex items-end sm:items-center justify-center anim-fade">
        <div class="absolute inset-0 bg-slate-900/60" data-close-modal></div>
        <div role="dialog" aria-modal="true" aria-label="${esc(label)}"
             class="anim-pop relative bg-white w-full ${wide === 'xl' ? 'sm:max-w-6xl' : wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'} max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl shadow-2xl">
          ${innerHtml}
        </div>
      </div>`;
    $('#modal-root [data-close-modal]').addEventListener('click', () => UI.closeModal());
    setTimeout(() => $('#modal-root [autofocus], #modal-root select, #modal-root textarea, #modal-root input, #modal-root button')?.focus(), 30);
  },

  _runOnClose() {
    const f = UI._onClose;
    UI._onClose = null;
    if (f) { try { f(); } catch { /* 關視窗不能因為這個卡住 */ } }
  },
  closeModal() {
    UI._runOnClose();
    $('#modal-root').innerHTML = '';
    if (UI._promptResolve) { UI._promptResolve(null); UI._promptResolve = null; }
  },

  isModalOpen() { return !!$('#modal-root').innerHTML.trim(); },

  /** 備註輸入對話框；確認回傳字串，取消回傳 null */
  /**
   * @param {{ notice?: string, match?: string, rows?: number }} opts
   *   notice：放在輸入框上方的提醒（HTML，呼叫端負責 escape）
   *   match：危險動作要打一樣的字才能按確認（例如「重置」）
   */
  prompt({ title, desc = '', label = '備註', placeholder = '', required = false, confirmText = '確認', confirmClass = 'bg-blue-700 hover:bg-blue-800 text-white', notice = '', match = '', rows = 3 }) {
    return new Promise((resolve) => {
      UI.openModal(`
        <form id="prompt-form" class="p-5 space-y-4" novalidate>
          <h2 class="text-xl font-bold">${esc(title)}</h2>
          ${desc ? `<p class="text-slate-700">${esc(desc)}</p>` : ''}
          ${notice}
          <div>
            <label for="prompt-input" class="block font-semibold mb-1">${esc(label)}${required ? ' <span class="text-red-700">*（必填）</span>' : ' <span class="text-slate-600">（選填）</span>'}</label>
            <textarea id="prompt-input" rows="${rows}" autofocus class="w-full rounded-xl border-2 border-slate-400 p-3 text-lg focus:border-blue-700" placeholder="${esc(placeholder)}"></textarea>
            <p id="prompt-err" class="hidden mt-1 text-red-700 font-semibold">⚠ 請填寫${esc(label)}</p>
          </div>
          <div class="flex gap-3">
            <button type="button" data-cancel class="flex-1 min-h-[48px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
            <button type="submit" class="flex-1 min-h-[48px] rounded-xl font-bold ${confirmClass}">${esc(confirmText)}</button>
          </div>
        </form>`, { label: title });
      UI._promptResolve = resolve;
      $('#prompt-form [data-cancel]').addEventListener('click', () => UI.closeModal());
      $('#prompt-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = $('#prompt-input').value.trim();
        if ((required && !v) || (match && v !== match)) {
          if (match && v) $('#prompt-err').textContent = `⚠ 請輸入「${match}」才會執行`;
          $('#prompt-err').classList.remove('hidden'); $('#prompt-input').focus(); return;
        }
        UI._promptResolve = null;
        $('#modal-root').innerHTML = '';
        resolve(v);
      });
    });
  },

  download(filename, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },

  statusBadge(status) {
    const s = STATUS[status] || STATUS.PENDING;
    return `<span class="inline-flex items-center gap-1 rounded-full border-2 px-3 py-0.5 text-sm font-bold ${s.cls}">${esc(s.label)}</span>`;
  },

  roleBadge(role) {
    const r = ROLES[role];
    return `<span class="inline-block rounded-md px-2 py-0.5 text-sm font-semibold ${r?.badge || ''}">${esc(r?.label || role)}</span>`;
  },

  stepChip(step) {
    const t = STEP_TYPES[step.type];
    return `<span class="inline-flex items-center gap-1 rounded-lg border-2 px-2 py-1 text-sm font-semibold ${t.chip}">${t.icon} ${esc(step.label)}</span>`;
  },

  /** ⛔ 流程結束：駁回、不能送出的那條路畫到這裡就停（流程圖都用這一個） */
  flowEnd(text = '流程結束') {
    return `<span class="inline-flex items-center gap-1 whitespace-nowrap rounded-full border-2 border-red-700 bg-red-100 px-2 py-0.5 text-sm font-extrabold text-red-900">⛔ ${esc(text)}</span>`;
  },
};
