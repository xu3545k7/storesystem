/**
 * 📅 定時收單：這一批的總表（點合併通知、單據裡「看這一批」、🔍 找功能 打開）
 *   上面：收單時間、收了沒；品項合計（同一樣東西才加，也分單位）；這一批的單
 *   可以：👀 預覽／⬇ Excel／🖨️ 列印、一次把輪到自己的同一步做完、⏩ 提早收單
 *   確認用同一個視窗裡的一列（不另外跳視窗）：S.ask＝'release' 或 'bulk:<taskId>'
 */
import { esc } from '../../shared/html.js';
import { cutoffText, byUnitText } from '../../domain/batch.js';
import { STATUS } from '../../domain/constants.js';

const btn = 'min-h-[48px] px-4 rounded-xl font-bold';

/** 預覽／Excel／列印用的兩張表：品項合計、這一批的單 */
export function batchSheets(b) {
  const head = `${b.workflow.name}・${cutoffText(b.cutoff)} 收單`;
  const items = {
    title: `📦 ${head}（品項合計）`, tab: '📦 品項合計', name: '品項合計', sub: `同一樣東西加起來；後面是各單位要多少${b.hidden ? `（另外 ${b.hidden} 張你看不到，沒有算進來）` : ''}`,
    headers: ['品項', '合計', '各單位'], numeric: [1],
    rows: b.totals.map((t) => [t.item, t.qty, byUnitText(t.byUnit)]),
  };
  const recs = {
    title: `📄 ${head}（${b.rows.length} 張）`, tab: `📄 這一批的單（${b.rows.length} 張）`, name: '這一批的單',
    headers: ['單號', '申請人', '單位', '內容', '現在到'],
    rows: b.rows.map((r) => [r.id, r.applicantName, r.unitName, r.summary, r.now || STATUS[r.status]?.label || '']),
  };
  return b.totals.length ? [items, recs] : [recs];
}

/** 一次做完的確認列 */
const askRow = (text, ok, okText, cls = 'bg-blue-700 hover:bg-blue-800 text-white') => `
  <div class="mt-2 p-3 rounded-xl border-2 border-amber-500 bg-amber-50 space-y-2" role="alert">
    <p class="font-semibold text-amber-900">${text}</p>
    <div class="flex flex-wrap gap-2">
      <button type="button" onclick="App.batchAsk('')" class="${btn} border-2 border-slate-400 hover:bg-slate-100">取消</button>
      <button type="button" onclick="${ok}" class="${btn} ${cls}">${esc(okText)}</button>
    </div>
  </div>`;

/**
 * @param {object} b records.batch 的結果
 * @param {{ ask?: string }} S
 */
export function batchModal(b, S = {}) {
  const when = cutoffText(b.cutoff);
  const state = b.released
    ? `<span class="px-2 py-0.5 rounded-full border-2 border-green-600 bg-green-50 text-green-900 text-sm font-bold">✔ 已收單</span>`
    : `<span class="px-2 py-0.5 rounded-full border-2 border-cyan-600 bg-cyan-50 text-cyan-900 text-sm font-bold">⏳ 等收單</span>`;
  const totals = b.totals.length ? `
    <section aria-labelledby="bt-items" class="space-y-2">
      <h3 id="bt-items" class="font-bold text-lg">📦 品項合計 <span class="text-sm font-normal text-slate-600">同一樣東西加起來，後面是各單位要多少</span></h3>
      <div class="overflow-auto rounded-xl border-2 border-slate-200" tabindex="0" aria-label="品項合計，可以左右捲動">
        <table class="min-w-full text-sm">
          <thead class="bg-slate-100 text-slate-800"><tr>
            <th scope="col" class="px-3 py-2 text-left whitespace-nowrap">品項</th>
            <th scope="col" class="px-3 py-2 text-right whitespace-nowrap">合計</th>
            <th scope="col" class="px-3 py-2 text-left">各單位</th>
          </tr></thead>
          <tbody class="divide-y divide-slate-200 bg-white">
            ${b.totals.map((t) => `<tr>
              <td class="px-3 py-2 font-semibold whitespace-nowrap">${esc(t.item)}</td>
              <td class="px-3 py-2 text-right tabular-nums font-bold">${esc(t.qty.toLocaleString('en-US'))}</td>
              <td class="px-3 py-2 text-slate-700">${esc(byUnitText(t.byUnit))}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>` : '';
  // open: false＝收單前還不是自己經手的單：看得到要什麼（備貨），詳情要等送到自己這一步
  const list = b.rows.length ? b.rows.map((r) => `
    <li>
      <${r.open === false ? 'div' : 'button type="button"'} ${r.open === false ? 'title="送到你這一步後才能打開詳情"' : `onclick="App.batchOpenRecord('${esc(r.id)}')"`} class="block w-full text-left p-3 rounded-xl border-2 border-slate-200 bg-white ${r.open === false ? '' : 'hover:border-blue-500 focus:border-blue-700'}">
        <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span class="font-mono font-bold">${esc(r.id)}</span>
          <span class="text-slate-700">${esc(r.applicantName)}${r.unitName ? `・${esc(r.unitName)}` : ''}</span>
          <span class="ml-auto text-sm text-slate-600">${r.now ? `現在到「${esc(r.now)}」` : esc(STATUS[r.status]?.label || '')}</span>
        </span>
        <span class="block mt-1 text-slate-800 break-words">${esc(r.summary)}</span>
      </${r.open === false ? 'div' : 'button'}>
    </li>`).join('') : '<li class="p-4 text-center text-slate-600">這一批還沒有單</li>';
  const bulk = b.bulk.map((x) => {
    const ask = S.ask === `bulk:${x.taskId}`;
    return `<div>
      <button type="button" onclick="App.batchAsk('bulk:${esc(x.taskId)}')" aria-expanded="${ask}" class="${btn} w-full sm:w-auto bg-green-700 hover:bg-green-800 text-white">✅ 這 ${x.ids.length} 張全部「${esc(x.action)}」<span class="font-normal">（${esc(x.label)}）</span></button>
      ${ask ? askRow(`確定這 ${x.ids.length} 張「${esc(x.label)}」都${esc(x.action)}？會一張一張送出，做不了的會列出來。`, `App.batchBulk('${esc(x.taskId)}')`, `確定全部${x.action}`, 'bg-green-700 hover:bg-green-800 text-white') : ''}
    </div>`;
  }).join('');
  const waiting = b.rows.length;
  const release = b.canRelease ? `<div>
      <button type="button" onclick="App.batchAsk('release')" aria-expanded="${S.ask === 'release'}" class="${btn} w-full sm:w-auto border-2 border-cyan-700 text-cyan-900 hover:bg-cyan-50">⏩ 現在就收單</button>
      ${S.ask === 'release' ? askRow(`不等到 ${esc(when)}，現在就把這一批（${waiting + b.hidden} 張）往下送？之後送出的單會算下一批。`, 'App.batchRelease()', '現在就收單', 'bg-cyan-700 hover:bg-cyan-800 text-white') : ''}
    </div>` : '';
  return `
    <div class="p-4 sm:p-5 space-y-4" id="batch-modal">
      <div class="flex items-start gap-3">
        <div class="flex-1 min-w-0">
          <h2 class="text-xl font-extrabold break-words">📅 ${esc(b.workflow.icon || '')} ${esc(b.workflow.name)}・這一批的總表</h2>
          <p class="mt-1 flex flex-wrap items-center gap-2 text-slate-700">
            ${state}
            <span>「${esc(b.label)}」${esc(when)} ${b.planned ? `提早收單（原本 ${esc(cutoffText(b.planned))}）` : `收單${b.schedule ? `（${esc(b.schedule)}）` : ''}`}</span>
          </p>
          <p class="text-sm text-slate-600">${b.released
            ? `這一批已經一起往下送了${b.releasedAt && !b.planned ? `（${esc(cutoffText(b.releasedAt))}）` : ''}${b.planned ? '；之後才到的單算下一批' : ''}`
            : `還沒到收單時間：在那之前送到這一步的單都會加進這一批`}</p>
        </div>
        <button onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl shrink-0">✕</button>
      </div>
      ${bulk || release ? `<div class="flex flex-col gap-2">${bulk}${release}</div>` : ''}
      ${totals}
      <section aria-labelledby="bt-recs" class="space-y-2">
        <h3 id="bt-recs" class="font-bold text-lg">📄 這一批的單（${b.rows.length} 張）</h3>
        ${b.hidden ? `<p class="text-sm text-slate-600">另外 ${b.hidden} 張你沒有權限看，沒有列出來${b.totals.length ? '，也沒有算進品項合計' : ''}</p>` : ''}
        <ul class="space-y-2">${list}</ul>
      </section>
      <div class="flex flex-wrap gap-2 justify-end pt-1">
        <button type="button" onclick="UI.closeModal()" class="${btn} border-2 border-slate-400 font-semibold hover:bg-slate-100">關閉</button>
        ${b.rows.length ? `<button type="button" onclick="App.batchPreview()" class="${btn} border-2 border-slate-500 hover:bg-slate-100">👀 預覽總表（Excel、列印）</button>` : ''}
      </div>
    </div>`;
}

/** 🔍 找功能／選單打開的「📅 定時收單」清單：最近的幾批 */
export function batchListModal(list = []) {
  const item = (x) => `
    <li>
      <button type="button" onclick="App.openBatch('${esc(x.workflowId)}', '${esc(x.key)}')" class="w-full text-left p-3 rounded-xl border-2 border-slate-200 bg-white hover:border-blue-500 focus:border-blue-700">
        <span class="flex flex-wrap items-center gap-2">
          <span class="font-bold">${esc(x.icon)} ${esc(x.name)}</span>
          <span class="text-slate-700">「${esc(x.label)}」${esc(cutoffText(x.cutoff))}${x.planned ? '（提早收）' : ''}</span>
          <span class="ml-auto text-sm ${x.waiting ? 'text-cyan-900 font-bold' : 'text-slate-600'}">${x.waiting ? `⏳ 等收單 ${x.waiting} 張` : `✔ 已收 ${x.count} 張`}</span>
        </span>
      </button>
    </li>`;
  return `
    <div class="p-4 sm:p-5 space-y-4">
      <div class="flex items-start gap-3">
        <div class="flex-1 min-w-0">
          <h2 class="text-xl font-extrabold">📅 定時收單</h2>
          <p class="text-sm text-slate-600">流程裡有「📅 定時收單」方塊的，單會先等著，到時間一起往下送。點一批看總表（品項合計、一次核准）。</p>
        </div>
        <button onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl shrink-0">✕</button>
      </div>
      ${list.length ? `<ul class="space-y-2">${list.map(item).join('')}</ul>`
        : '<p class="p-4 rounded-xl border-2 border-dashed border-slate-300 text-center text-slate-600">目前沒有你看得到的批次。<br>在流程設定拉一個「📅 定時收單」方塊（例：每週二 17:00 收單、週三領物），送出的單就會在這裡一批一批出現。</p>'}
    </div>`;
}
