/**
 * 🔽 下拉選單（品項清單）的選項：選了「下拉選單」馬上就能打選項
 *
 *   [特休 ✕] [事假 ✕] [病假 ✕]
 *   [ 打選項，按 Enter 加入        ] [＋ 加入]
 *   ✏️ 一次修改（一行一個，可以排順序）   ← 收起來，要時再開
 *
 * 一次貼好幾個（換行、頓號、逗號分開）也會拆開加入。流程的欄位、登記表的欄位共用（App.optAdd／optRemove／optBulk／optPaste，ns＝'wf'｜'reg'）
 */
import { esc } from '../../shared/html.js';

/** 打的字（可能一次好幾個）→ 一個一個的選項 */
export const splitOptions = (text) => String(text ?? '').split(/[\n,，、;；]/).map((s) => s.trim()).filter(Boolean);

/**
 * @param {{ ns: 'wf'|'reg', i: number, options: string[], label?: string, ph?: string, max?: number, maxLen?: number }} p
 */
export function optionsEditor({ ns, i, options = [], label = '選項', ph = '打一個選項，按 Enter 加入（例：特休）', max = 200, maxLen = 30 }) {
  const id = `opt-${ns}-${i}`;
  const list = options || [];
  const chips = list.map((o, k) => `
    <li class="inline-flex items-center rounded-full border-2 border-slate-300 bg-white pl-3 font-semibold">
      <span class="py-1">${esc(o)}</span>
      <button type="button" onclick="App.optRemove('${ns}', ${i}, ${k})" aria-label="拿掉選項「${esc(o)}」" class="min-w-[36px] min-h-[36px] rounded-full text-red-700 hover:bg-red-50">✕</button>
    </li>`).join('');
  return `
    <div class="sm:col-span-2" data-opt-editor="${id}">
      <label for="${id}-new" class="block font-bold mb-1">${esc(label)}${list.length ? `<span class="font-normal text-slate-600">（${list.length} 個）</span>` : ''}</label>
      ${list.length ? `<ul class="mb-2 flex flex-wrap gap-1.5" aria-label="目前的選項">${chips}</ul>` : '<p class="mb-1 text-sm font-semibold text-amber-800">⚠ 還沒有選項：在下面打，按 Enter 一個一個加</p>'}
      ${list.length < max ? `
      <div class="flex gap-2">
        <input id="${id}-new" maxlength="${maxLen * 20}" autocomplete="off" placeholder="${esc(ph)}" class="min-w-0 flex-1 min-h-[44px] rounded-xl border-2 border-slate-400 px-3 bg-white"
          onkeydown="if(event.key==='Enter'&&!event.isComposing){event.preventDefault();App.optAdd('${ns}', ${i}, this)}" onpaste="App.optPaste(event, '${ns}', ${i})">
        <button type="button" onclick="App.optAdd('${ns}', ${i}, document.getElementById('${id}-new'))" class="shrink-0 min-h-[44px] px-4 rounded-xl border-2 border-blue-600 bg-white font-semibold text-blue-800 hover:bg-blue-50">＋ 加入</button>
      </div>
      <p class="mt-1 text-sm text-slate-600">可以一次貼好幾個（換行、頓號、逗號分開）。</p>` : `<p class="text-sm text-slate-600">最多 ${max} 個選項。</p>`}
      ${list.length > 1 ? `
      <details class="mt-1">
        <summary class="cursor-pointer min-h-[40px] inline-flex items-center text-sm font-semibold text-blue-800">✏️ 一次修改（一行一個，可以排順序）</summary>
        <textarea rows="${Math.min(8, list.length + 1)}" aria-label="選項，一行一個" class="mt-1 w-full rounded-xl border-2 border-slate-300 px-3 py-2 bg-white" onchange="App.optBulk('${ns}', ${i}, this.value)">${esc(list.join('\n'))}</textarea>
        <p class="text-sm text-slate-600">改完點旁邊空白處就會套用。</p>
      </details>` : ''}
    </div>`;
}
