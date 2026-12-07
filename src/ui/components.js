/**
 * 共用 UI 元件：Toast、Modal、輸入對話框、標籤
 */
import { $, esc } from '../shared/html.js';
import { ROLES, STATUS, STEP_TYPES } from '../domain/constants.js';

export const UI = {
  _promptResolve: null,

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
    $('#toast-root').appendChild(el);
    setTimeout(remove, duration);
  },

  openModal(innerHtml, { label = '對話框', wide = false } = {}) {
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

  closeModal() {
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

  /** 位階名稱（session 的 user.rankName）；系統管理員已經標在職稱上（titleLabel），這裡不再重複 */
  rankBadge(user) {
    if (user?.role === 'admin') return '';
    return user?.rankName ? `<span class="inline-flex rounded-full px-2.5 py-0.5 text-sm font-bold bg-violet-100 text-violet-900">🪜 ${esc(user.rankName)}</span>` : '';
  },

  roleBadge(role) {
    const r = ROLES[role];
    return `<span class="inline-block rounded-md px-2 py-0.5 text-sm font-semibold ${r?.badge || ''}">${esc(r?.label || role)}</span>`;
  },

  stepChip(step) {
    const t = STEP_TYPES[step.type];
    return `<span class="inline-flex items-center gap-1 rounded-lg border-2 px-2 py-1 text-sm font-semibold ${t.chip}">${t.icon} ${esc(step.label)}</span>`;
  },
};
