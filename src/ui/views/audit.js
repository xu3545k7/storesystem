/**
 * 📜 操作紀錄：誰在什麼時候做了什麼（audit.view）
 *   - 期間（今天／7 天／30 天／自訂）向伺服器重新拿；人、類別、搜尋在畫面上篩
 *   - 預設不顯示瑣碎的（看過通知、填單時的即時檢查、還沒登入）；可以打開
 *   - 電腦：表格；手機：卡片
 */
import { esc } from '../../shared/html.js';
import { AUDIT_CATS, describeAudit, auditFailText } from '../../core/audit-describe.js';
import { pageHelp, advancedOptions } from './page-help.js';

const INPUT = 'min-h-[44px] rounded-xl border-2 border-slate-400 px-3 bg-white';
export const AUDIT_PERIODS = [
  { key: '1', label: '今天' },
  { key: '7', label: '最近 7 天' },
  { key: '30', label: '最近 30 天' },
  { key: 'custom', label: '自訂日期' },
];

/** 把伺服器給的紀錄翻成白話，套上篩選 */
export function auditRows(data, f) {
  const names = data?.names || {};
  const q = String(f.q || '').trim().toLowerCase();
  return (data?.items || []).map((e) => ({ e, d: describeAudit(e, names) }))
    .filter(({ e, d }) => (f.trivial || !d.trivial)
      && (!f.cat || d.cat === f.cat)
      && (!f.user || e.user === f.user)
      && (!f.failed || d.failed)
      && (!q || `${d.who} ${d.text} ${e.ip || ''} ${e.time}`.toLowerCase().includes(q)));
}

/**
 * @param {object} p
 * @param {{ items: object[], names: object, local?: boolean, truncated?: boolean }|null} p.data
 * @param {{ period: string, from: string, to: string, user: string, cat: string, q: string, trivial: boolean, failed: boolean, limit: number }} p.f
 */
export function auditView({ data, f }) {
  if (data?.local) {
    return `<div class="space-y-3"><h2 class="text-xl font-extrabold">📜 操作紀錄</h2>
      <p class="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-amber-900">現在是原型模式（資料在瀏覽器裡），沒有伺服器，所以沒有操作紀錄。接上後端（雙擊 start.command／start.bat）之後，每個寫入動作都會記下來。</p></div>`;
  }
  const rows = auditRows(data, f);
  const shown = rows.slice(0, f.limit);
  const names = data?.names || {};
  const people = [...new Set((data?.items || []).map((e) => e.user).filter(Boolean))]
    .map((id) => ({ id, name: names[id] || id })).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  if (f.user && !people.some((p) => p.id === f.user)) people.unshift({ id: f.user, name: names[f.user] || f.user });
  const chip = (key, label) => `<button type="button" onclick="App.auditSet('cat', '${key}')" aria-pressed="${f.cat === key}"
      class="min-h-[40px] px-3 rounded-full border-2 font-semibold ${f.cat === key ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 bg-white hover:bg-slate-50'}">${esc(label)}</button>`;
  const fail = (d, e) => (d.failed ? ` <span class="whitespace-nowrap rounded border border-red-400 bg-red-50 px-1 text-sm font-semibold text-red-800">✕ ${esc(auditFailText(Number(e.status)))}</span>` : '');
  const day = (e) => String(e.time || '').slice(0, 10);
  let lastDay = '';
  const tableRows = shown.map(({ e, d }) => {
    const head = day(e) !== lastDay ? `<tr class="bg-slate-100"><th colspan="4" class="px-3 py-1 text-left text-sm font-bold text-slate-700">${esc(day(e))}</th></tr>` : '';
    lastDay = day(e);
    return `${head}<tr class="border-t border-slate-200 ${d.failed ? 'bg-red-50/40' : ''}">
        <td class="px-3 py-2 font-mono text-sm whitespace-nowrap align-top">${esc(String(e.time || '').slice(11, 16))}</td>
        <td class="px-3 py-2 align-top whitespace-nowrap">${d.who ? `<button type="button" onclick="App.auditSet('user', '${esc(e.user)}')" class="font-semibold text-blue-900 hover:underline" title="只看這個人">${esc(d.who)}</button>` : '<span class="text-slate-500">（未登入）</span>'}</td>
        <td class="px-3 py-2 align-top">${esc(d.text)}${fail(d, e)}</td>
        <td class="px-3 py-2 align-top font-mono text-xs text-slate-500 whitespace-nowrap">${esc(e.ip || '')}</td>
      </tr>`;
  }).join('');
  lastDay = '';
  const cards = shown.map(({ e, d }) => {
    const head = day(e) !== lastDay ? `<h3 class="pt-2 font-bold text-slate-700">${esc(day(e))}</h3>` : '';
    lastDay = day(e);
    return `${head}<div class="rounded-xl border-2 ${d.failed ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'} p-2">
        <div class="flex items-baseline gap-2"><span class="font-mono text-sm">${esc(String(e.time || '').slice(11, 16))}</span>
          <span class="font-semibold">${esc(d.who || '（未登入）')}</span></div>
        <div>${esc(d.text)}${fail(d, e)}</div>
      </div>`;
  }).join('');
  return `
    <div class="space-y-3">
      <div>
        <h2 class="text-xl font-extrabold">📜 操作紀錄</h2>
        ${pageHelp('audit', '誰在什麼時候做了什麼；<b>不能修改或刪除</b>。', '<p>每一個寫入動作（登入、改人員與組織、送出與審核申請、進貨盤點…）伺服器都會記下來。</p><p>點人名＝只看這個人；不記密碼、申請內容。</p><p>要看失敗的（沒有權限、登入失敗）或瑣碎的（看過通知、填單時的即時檢查），打開「⚙️ 進階選項」。</p>')}
      </div>
      <div class="rounded-2xl border-2 border-slate-200 bg-white p-3 space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <label for="au-period" class="sr-only">期間</label>
          <select id="au-period" onchange="App.auditSet('period', this.value)" class="${INPUT}">
            ${AUDIT_PERIODS.map((p) => `<option value="${p.key}" ${f.period === p.key ? 'selected' : ''}>${p.label}</option>`).join('')}
          </select>
          ${f.period === 'custom' ? `
            <label class="flex items-center gap-1">從 <input type="date" value="${esc(f.from)}" onchange="App.auditSet('from', this.value)" class="${INPUT}"></label>
            <label class="flex items-center gap-1">到 <input type="date" value="${esc(f.to)}" onchange="App.auditSet('to', this.value)" class="${INPUT}"></label>` : ''}
          <label for="au-user" class="sr-only">人</label>
          <select id="au-user" onchange="App.auditSet('user', this.value)" class="${INPUT} max-w-[14rem]">
            <option value="">👤 全部的人</option>
            ${people.map((p) => `<option value="${esc(p.id)}" ${f.user === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
          <label for="au-q" class="sr-only">搜尋</label>
          <input id="au-q" type="search" value="${esc(f.q)}" placeholder="🔍 搜尋：人名、單號、品項、IP…" oninput="App.auditSearch(this.value)" class="${INPUT} flex-1 min-w-[12rem]">
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${chip('', '全部')}${AUDIT_CATS.map((c) => chip(c.key, c.label)).join('')}
        </div>
        ${advancedOptions('audit', [f.failed && '只看失敗的', f.trivial && '也顯示瑣碎的'].filter(Boolean), `
          <div class="flex flex-wrap items-center gap-4">
            <label class="inline-flex items-center gap-2 min-h-[44px]"><input type="checkbox" ${f.failed ? 'checked' : ''} onchange="App.auditSet('failed', this.checked)" class="w-5 h-5"> 只看失敗的（沒有權限、登入失敗…）</label>
            <label class="inline-flex items-center gap-2 min-h-[44px]"><input type="checkbox" ${f.trivial ? 'checked' : ''} onchange="App.auditSet('trivial', this.checked)" class="w-5 h-5"> 也顯示瑣碎的（看過通知、填單時的即時檢查）</label>
          </div>`, { cls: '', hint: '失敗的、瑣碎的紀錄' })}
      </div>
      <p class="text-sm text-slate-600" role="status">共 ${rows.length} 筆${rows.length > shown.length ? `，先顯示 ${shown.length} 筆` : ''}${data?.truncated ? '（太多了，只列出最新的；請縮短期間）' : ''}</p>
      ${rows.length ? `
        <div class="hidden md:block overflow-x-auto rounded-2xl border-2 border-slate-200 bg-white">
          <table class="w-full">
            <thead class="bg-slate-50 text-left text-sm text-slate-600"><tr><th class="px-3 py-2 w-20">時間</th><th class="px-3 py-2 w-48">誰</th><th class="px-3 py-2">做了什麼</th><th class="px-3 py-2 w-32">IP</th></tr></thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>
        <div class="md:hidden space-y-2">${cards}</div>
        ${rows.length > shown.length ? `<button type="button" onclick="App.auditMore()" class="w-full min-h-[48px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-50">顯示更多（還有 ${rows.length - shown.length} 筆）</button>` : ''}`
    : '<p class="rounded-xl border-2 border-dashed border-slate-300 p-6 text-center text-slate-600">這段期間沒有符合的紀錄。</p>'}
    </div>`;
}
