/**
 * 🔍 找功能：打幾個字就找到要去的頁面、設定、要做的事、可以申請的業務、人
 *   電腦：上方 🔍（或按 / 、Ctrl＋K）；手機：「☰ 更多」最上面的搜尋框
 *   ↑↓ 選、Enter 前往；沒打字時列出常用的
 *
 * 每一筆 entry：{ kind, icon, label, sub, keys, run }（run 在 App 裡，用 index 找回去）
 */
import { esc } from '../../shared/html.js';

export const FINDER_KINDS = {
  action: { tag: '做這件事', cls: 'bg-rose-100 text-rose-900' },
  page: { tag: '頁面', cls: 'bg-blue-100 text-blue-900' },
  perm: { tag: '功能', cls: 'bg-violet-100 text-violet-900' },
  apply: { tag: '申請', cls: 'bg-green-100 text-green-900' },
  flow: { tag: '流程設定', cls: 'bg-amber-100 text-amber-900' },
  person: { tag: '人員', cls: 'bg-slate-200 text-slate-900' },
};

/** 打的字（空白分開）每一段都要找得到；名稱開頭符合的排前面 */
export function finderSearch(entries, q, limit = 40) {
  const words = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries.map((e, i) => ({ e, i })).filter(({ e }) => e.suggest).slice(0, limit);
  const scored = [];
  entries.forEach((e, i) => {
    const label = e.label.toLowerCase();
    const hay = `${label} ${(e.sub || '').toLowerCase()} ${(e.keys || '').toLowerCase()}`;
    if (!words.every((w) => hay.includes(w))) return;
    const first = words[0];
    const score = (label.replace(/^[^\p{L}\p{N}]+/u, '').startsWith(first) ? 4 : 0) + (label.includes(first) ? 2 : 0) + (e.kind === 'action' || e.kind === 'page' ? 1 : 0);
    scored.push({ e, i, score });
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function finderList(results, sel = 0, q = '') {
  if (!results.length) return `<p class="p-4 text-center text-slate-600">找不到「${esc(q)}」。可以換個說法，例如「公告」「權限」「請假」「盤點」。</p>`;
  return results.map(({ e, i }, n) => {
    const k = FINDER_KINDS[e.kind] || FINDER_KINDS.page;
    return `<li role="option" aria-selected="${n === sel}">
      <button type="button" data-finder="${i}" onclick="App.finderGo(${i})" onmousemove="App.finderHover(${n})"
        class="w-full text-left min-h-[56px] px-3 py-2 rounded-xl border-2 flex items-center gap-3 ${n === sel ? 'border-blue-600 bg-blue-50' : 'border-transparent hover:bg-slate-50'}">
        <span class="flex-1 min-w-0"><span class="block font-bold truncate">${esc(e.label)}</span>${e.sub ? `<span class="block text-sm text-slate-600 truncate">${esc(e.sub)}</span>` : ''}</span>
        <span class="shrink-0 rounded-md px-2 py-0.5 text-xs font-bold ${k.cls}">${k.tag}</span>
      </button></li>`;
  }).join('');
}

export function finderModal() {
  return `
    <div class="p-4 space-y-3">
      <div class="flex items-center gap-2">
        <label for="finder-q" class="sr-only">要找什麼</label>
        <input id="finder-q" type="search" autocomplete="off" enterkeyhint="go" placeholder="🔍 要找什麼？例如：公告、權限、請假、王小明"
          oninput="App.finderInput(this.value)" onkeydown="App.finderKey(event)"
          class="flex-1 min-w-0 min-h-[56px] rounded-xl border-2 border-blue-600 px-4 text-lg bg-white">
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 shrink-0 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <p id="finder-hint" class="text-sm text-slate-600">頁面、設定、要做的事、可以申請的業務都找得到（看得到人員名單的人也可以找人）。<span class="hidden sm:inline">↑↓ 選、Enter 前往；隨時按 <kbd class="rounded border border-slate-300 px-1">/</kbd> 打開。</span></p>
      <ul id="finder-list" role="listbox" aria-label="找到的" class="max-h-[60vh] overflow-y-auto space-y-1"></ul>
    </div>`;
}
