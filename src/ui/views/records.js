/** 單據卡片、等待中的步驟、處理按鈕（首頁、詳情共用） */
import { esc } from '../../shared/html.js';
import { deductTaskOf, stockOutText } from '../../domain/workflows.js';
import { relTime } from '../../shared/time.js';
import { isActive, displayName } from '../../domain/constants.js';
import { slotLabel, APPLICANT } from '../../domain/assignees.js';
import { flowOf, summaryOf, activeTasks, namesOnRecord, waitingSince } from '../../domain/workflows.js';
import { QUOTA_DECISIONS } from '../../domain/units.js';
import { UI } from '../components.js';

/** 某個進行中的步驟正在等誰 */
export function waitingFor(rec, def, st) {
  if (st.unassigned) return '沒有符合的人員，需由管理員代理處理';
  const names = namesOnRecord(rec);
  // 申請人本人：直接寫名字（例如「等 王小明 照服員（申請人）確認」）
  const label = (s) => (s === APPLICANT && rec.applicantName ? `${rec.applicantName}（申請人）` : slotLabel(s, names, rec));
  if (def.mode === 'sequential') {
    return `${label(st.slots[st.pointer])}（第 ${st.pointer + 1}/${st.slots.length} 位）`;
  }
  return st.slots.map(label).join('、');
}

/** 「目前進行中」的步驟清單（平行階段會有好幾行） */
export function activeTasksHtml(rec) {
  if (!isActive(rec)) return '';
  const list = activeTasks(rec);
  if (!list.length) return '';
  return `
    <ul class="rounded-lg bg-slate-100 px-3 py-2 text-slate-800 space-y-1">
      ${list.length > 1 ? '<li class="text-sm font-semibold text-slate-600">⇉ 以下步驟同時進行</li>' : ''}
      ${list.map(({ def, state }) => `
        <li>⏳ <b>${esc(def.label)}</b>：等待 ${esc(waitingFor(rec, def, state))}${def.type === 'CONFIRM' ? ' 確認' : ''}${state.problem ? ' <span class="font-semibold text-amber-900">⚠️ 回報有問題</span>' : ''}</li>`).join('')}
    </ul>`;
}

/**
 * 此人可以處理的每個步驟各一組按鈕
 *   承辦（自己負責的）在前面、實心按鈕；代理（不是自己負責的）在後面、外框按鈕並標「🤝 代理」
 * @param {'all'|'own'|'proxy'} [only] 只顯示承辦或代理的（首頁兩區分開用）
 */
export function actionButtons(rec, { user, access }, only = 'all') {
  const own = only === 'proxy' ? [] : access.ownTasks(user, rec);
  const proxy = only === 'own' ? [] : access.proxyTasks(user, rec);
  if (!own.length && !proxy.length) return '';
  const multi = own.length + proxy.length > 1;
  const id = esc(rec.id);
  const group = ({ def, state }, asProxy) => {
    const tid = esc(def.id);
    // 職務代理：請假的人指定我代理，輪到他的這一步
    const on = !asProxy && !access.isAssignee(user, rec, def.id) ? access.delegateFor?.(user, rec, def.id) : null;
    const tag = asProxy
      ? `<span class="w-full text-sm font-semibold text-slate-700">🤝 代理：${esc(def.label)}<span class="font-normal">（${state.unassigned ? '<b class="text-red-700">沒有人負責</b>' : `承辦：${esc(waitingFor(rec, def, state))}`}）</span></span>`
      : on ? `<span class="w-full text-sm font-semibold text-violet-900">🧑‍🤝‍🧑 職務代理 ${esc(displayName(on))}：${esc(def.label)}</span>`
      : multi ? `<span class="w-full text-sm font-semibold text-slate-700">${esc(def.label)}</span>` : '';
    const verb = asProxy ? '代理' : '';
    // 退回補正：審核、處理的步驟；已經出庫的不能退
    const back = ['APPROVE', 'EXECUTE'].includes(def.type) && !rec.stockOut
      ? `<button onclick="App.returnRecord('${id}', '${tid}')" class="w-full sm:w-auto min-h-[48px] px-4 rounded-xl border-2 border-orange-500 bg-white text-orange-900 hover:bg-orange-50 font-bold">↩ ${verb}退回補正</button>` : '';
    const buttons = def.type === 'APPROVE'
      ? `<button onclick="App.approve('${id}', '${tid}')" class="flex-1 min-h-[48px] px-4 rounded-xl font-bold ${asProxy ? 'border-2 border-green-700 bg-white text-green-800 hover:bg-green-50' : 'bg-green-700 hover:bg-green-800 text-white'}">✔ ${verb}核准</button>
         <button onclick="App.reject('${id}', '${tid}')" class="flex-1 min-h-[48px] px-4 rounded-xl border-2 border-red-600 text-red-700 hover:bg-red-50 font-bold">✖ ${verb}駁回</button>${back}`
      : def.type === 'CONFIRM'
      ? `${state.problem ? `<p class="w-full rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-1.5 text-amber-900"><b>⚠️ ${esc(state.problem.name)} 回報過有問題：</b>${esc(state.problem.note)}<span class="block text-sm">處理好了就按「${esc(def.action_text || '確認沒問題')}」</span></p>` : ''}
         <button onclick="App.confirmTask('${id}', '${tid}')" class="flex-1 min-h-[48px] px-4 rounded-xl font-bold ${asProxy ? 'border-2 border-teal-700 bg-white text-teal-800 hover:bg-teal-50' : 'bg-teal-700 hover:bg-teal-800 text-white'}">👍 ${verb}${esc(def.action_text || '確認沒問題')}</button>
         <button onclick="App.reportProblem('${id}', '${tid}')" class="flex-1 min-h-[48px] px-4 rounded-xl border-2 border-amber-600 text-amber-900 hover:bg-amber-50 font-bold">⚠️ ${verb}有問題</button>`
      : `<button onclick="App.execute('${id}', '${tid}')" class="flex-1 min-h-[48px] px-4 rounded-xl font-bold ${asProxy ? 'border-2 border-blue-700 bg-white text-blue-800 hover:bg-blue-50' : 'bg-blue-700 hover:bg-blue-800 text-white'}">🛠️ ${verb}${esc(def.action_text || '完成')}</button>${back}`;
    // 扣庫存的步驟：提醒按下去會自動扣
    const stockTip = def.id === deductTaskOf(rec.snapshot) && !rec.stockOut
      ? `<p class="w-full text-sm font-semibold text-blue-900">📦 按下後系統會自動${esc(stockOutText(rec))}</p>` : '';
    // 途中才填的欄位：提醒按下去時要填什麼
    const fill = (rec.snapshot?.fields || []).filter((f) => f.fill_at === def.id);
    const fillTip = fill.length ? `<p class="w-full text-sm font-semibold text-slate-700">✏️ 按下去時要填：${fill.map((f) => esc(f.label)).join('、')}</p>` : '';
    return `<div class="w-full flex flex-wrap gap-2 ${asProxy ? 'rounded-xl border-2 border-dashed border-slate-300 p-2' : on ? 'rounded-xl border-2 border-violet-300 bg-violet-50/50 p-2' : ''}">${tag}${buttons}${fillTip}${stockTip}</div>`;
  };
  return [...own.map((t) => group(t, false)), ...proxy.map((t) => group(t, true))].join('');
}

/**
 * @param {boolean|'own'|'proxy'} withActions 要不要顯示處理按鈕；'own' / 'proxy' 只顯示承辦或代理的
 */
export function recordCard(rec, ctx, withActions) {
  const wf = flowOf(rec);
  return `
    <article class="bg-white rounded-2xl border-2 border-slate-200 shadow-sm p-4 flex flex-col gap-2">
      <div class="flex items-start gap-3">
        <span class="text-3xl" aria-hidden="true">${esc(wf.icon)}</span>
        <div class="flex-1 min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-extrabold text-lg">${esc(wf.name)}</span>${UI.statusBadge(rec.status)}
          </div>
          <div class="font-mono text-slate-600 text-sm">${esc(rec.id)}</div>
        </div>
      </div>
      <p class="text-lg font-semibold break-words">${esc(summaryOf(rec))}</p>
      <p class="text-slate-700">申請人：${esc(rec.applicantName)}${rec.unitName ? `（${esc(rec.unitName)}）` : ''}・${esc(relTime(rec.createdAt))}</p>
      ${activeTasksHtml(rec)}
      ${rec.status === 'RETURNED' && rec.returned ? `<p class="rounded-lg border-2 border-orange-400 bg-orange-50 px-3 py-1.5 text-orange-950"><b>↩ ${esc(rec.returned.byName)} 退回補正：</b>${esc(rec.returned.note)}</p>` : ''}
      ${withActions === 'own' || withActions === 'proxy' ? `<p class="text-sm text-slate-600">⏳ 從 ${esc(relTime(waitingSince(rec, withActions === 'own' ? ctx.access.ownTasks(ctx.user, rec) : ctx.access.proxyTasks(ctx.user, rec))))}開始等</p>` : ''}
      ${rec.quota?.over ? `<p class="rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-1.5 text-amber-900 font-semibold">⚠ 超量申請・${esc(QUOTA_DECISIONS[rec.quota.decision] || '')}</p>` : ''}
      ${rec.archive ? `<p class="text-slate-700">🗄️ 已歸檔：<span class="font-mono">${esc(rec.archive.archiveNo)}</span>・${esc(rec.archive.targetName)}</p>` : ''}
      <div class="flex flex-wrap gap-2 mt-1">
        ${withActions ? actionButtons(rec, ctx, withActions === true ? 'all' : withActions) : ''}
        ${withActions === 'own' && ctx.access.proxyTasks(ctx.user, rec).length ? `<p class="w-full text-sm text-slate-600">這張單另有 ${ctx.access.proxyTasks(ctx.user, rec).length} 個步驟你可以代理（查看詳情）</p>` : ''}
        ${rec.status === 'RETURNED' && rec.applicantId === ctx.user.id ? `<button onclick="App.resubmitRecord('${esc(rec.id)}')" class="flex-1 min-h-[48px] px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold">✏️ 修改後重新送出</button>` : ''}
        <button onclick="App.openDetail('${esc(rec.id)}')" class="min-h-[48px] px-4 rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">查看詳情</button>
      </div>
    </article>`;
}
