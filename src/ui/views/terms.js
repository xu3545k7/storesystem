/** 🔤 用詞設定（需 settings.manage）：修改畫面與通知上的名稱 */
import { esc } from '../../shared/html.js';
import { TERM_DEFS, TERM_MAX_LENGTH, termOf } from '../../domain/terms.js';

const INPUT = 'w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white text-lg';

/** 依目前輸入的用詞，組出庫存畫面的範例 */
export function termsPreview(draft) {
  const t = (k) => esc(termOf(draft, k));
  return `
    <div class="rounded-xl border-2 border-slate-300 bg-slate-50 p-3">
      <p>📦 ${t('stock.available')} <b class="text-xl">25</b> 箱</p>
      <p class="text-sm text-slate-600">${t('stock.onHand')} 28 箱・${t('stock.reserved')} 3 箱・${t('stock.minimum')} 10 箱</p>
      <p class="mt-2 flex flex-wrap gap-2">
        <span class="rounded-full border-2 border-green-600 bg-green-100 px-3 py-0.5 text-sm font-bold text-green-900">${t('stock.status.ok')}</span>
        <span class="rounded-full border-2 border-amber-500 bg-amber-100 px-3 py-0.5 text-sm font-bold text-amber-900">${t('stock.status.low')}</span>
        <span class="rounded-full border-2 border-red-600 bg-red-100 px-3 py-0.5 text-sm font-bold text-red-900">${t('stock.status.empty')}</span>
        <span class="rounded-full border-2 border-red-600 bg-red-100 px-3 py-0.5 text-sm font-bold text-red-900">${t('stock.status.short')}</span>
      </p>
      <p class="mt-2 text-sm text-slate-700">通知範例：【庫存】成人紙尿褲(箱) ${t('stock.available')} 8 箱，低於${t('stock.minimum')} 10（${t('stock.onHand')} 20），請安排進貨</p>
    </div>`;
}

export function termsView({ terms }) {
  const groups = [...new Set(TERM_DEFS.map((d) => d.group))];
  return `
    <h2 class="text-xl font-extrabold mb-1">🔤 用詞設定</h2>
    <p class="text-slate-700 mb-4">修改後，所有人的畫面與通知訊息都會使用新的名稱。留空或按「恢復預設」就會用預設用詞（每個最多 ${TERM_MAX_LENGTH} 字）。</p>
    <form id="terms-form" class="grid gap-4 lg:grid-cols-[1fr_360px] items-start" novalidate>
      <div class="space-y-4">
        ${groups.map((g) => `
          <section class="bg-white rounded-2xl border-2 border-slate-200 p-4">
            <h3 class="font-extrabold text-lg mb-2">${esc(g)}</h3>
            <div class="space-y-3">
              ${TERM_DEFS.filter((d) => d.group === g).map((d) => `
                <div>
                  <label for="term-${d.key.replace(/\./g, '-')}" class="block font-bold">${esc(d.default)}<span class="ml-2 text-sm font-normal text-slate-600">${esc(d.hint)}</span></label>
                  <div class="flex gap-2 mt-1">
                    <input id="term-${d.key.replace(/\./g, '-')}" data-term="${esc(d.key)}" value="${esc(terms[d.key] || '')}" placeholder="${esc(d.default)}"
                      maxlength="${TERM_MAX_LENGTH}" class="${INPUT}" oninput="App.previewTerms()">
                    <button type="button" onclick="App.resetTerm('${esc(d.key)}')" class="shrink-0 min-h-[48px] px-3 rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">恢復預設</button>
                  </div>
                </div>`).join('')}
            </div>
          </section>`).join('')}
      </div>
      <aside class="lg:sticky lg:top-36 space-y-3">
        <section class="bg-white rounded-2xl border-2 border-blue-300 p-4">
          <h3 class="font-extrabold text-lg mb-2">預覽</h3>
          <div id="terms-preview">${termsPreview(terms)}</div>
        </section>
        <button type="submit" class="w-full min-h-[52px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-lg font-bold">儲存用詞</button>
        <button type="button" onclick="App.resetAllTerms()" class="w-full min-h-[48px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">全部恢復預設</button>
      </aside>
    </form>`;
}
