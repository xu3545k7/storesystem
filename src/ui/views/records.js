/** 單據卡片、等待中的步驟、處理按鈕（首頁、詳情共用） */
import { esc } from '../../shared/html.js';
import { deductTaskOf, stockOutText } from '../../domain/workflows.js';
import { relTime } from '../../shared/time.js';
import { isActive, displayName } from '../../domain/constants.js';
import { slotLabel, APPLICANT } from '../../domain/assignees.js';
import { flowOf, summaryOf, activeTasks, namesOnRecord, waitingSince, returnTargets, heldUntil, heldText } from '../../domain/workflows.js';
import { QUOTA_DECISIONS } from '../../domain/units.js';
import { deadlineTargets } from '../../domain/conditions.js';
import { cutoffText } from '../../domain/batch.js';
import { UI } from '../components.js';
import { groupPicker, peopleGroups } from './group-picker.js';

/** 某個進行中的步驟正在等誰 */
export function waitingFor(rec, def, st) {
  if (def.type === 'SUBFLOW') return st.child ? `「${st.child.name}」${st.child.id} 辦完` : '開單中'; // 🧩 等開出去的那張
  if (def.type === 'BATCH') return st.cutoff ? `${cutoffText(st.cutoff)} 收單` : '收單時間'; // 📅 等收單時間到
  if (st.unassigned) return '沒有符合的人員，需由管理員代理處理';
  const names = namesOnRecord(rec);
  // 申請人本人：直接寫名字（例如「等 王小明 照服員（申請人）確認」）
  const label = (s) => (s === APPLICANT && rec.applicantName ? `${rec.applicantName}（申請人）` : slotLabel(s, names, rec));
  const parts = [];
  if (!st.baseDone) {
    if (st.override?.length) parts.push(`${st.override.map((id) => names[id] || id).join('、')}（⏰ 逾時轉給）`);
    else if (def.mode === 'sequential') parts.push(`${label(st.slots[st.pointer])}（第 ${st.pointer + 1}/${st.slots.length} 位）`);
    else parts.push(st.slots.map(label).join('、'));
  }
  // ➕ 臨時加簽／會簽、現在要簽的
  const ex = (st.extra || []).filter((x) => !x.done && (x.kind === 'cosign' || st.baseDone));
  if (ex.length) parts.push(ex.map((x) => `${x.name}（${x.kind === 'cosign' ? '會簽' : '加簽'}）`).join('、'));
  return parts.join('、') || '—';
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
        <li>⏳ <b>${esc(def.label)}</b>：${heldUntil(state) ? `${esc(heldText(state.waitUntil))}再請 ${esc(waitingFor(rec, def, state))} 確認<span class="block text-sm text-slate-600">（要提早確認，打開「查看詳情」按）</span>` : `等待 ${esc(waitingFor(rec, def, state))}${def.type === 'CONFIRM' ? ' 確認' : ''}`}${state.problem ? ' <span class="font-semibold text-amber-900">⚠️ 回報有問題</span>' : ''}</li>`).join('')}
    </ul>`;
}

/**
 * 此人可以處理的每個步驟各一組按鈕
 *   承辦（自己負責的）在前面、實心按鈕；代理（不是自己負責的）在後面、外框按鈕並標「🤝 代理」
 * @param {'all'|'own'|'proxy'|'later'} [only] 只顯示承辦或代理的（首頁兩區分開用）；later＝⏳ 還沒到日期的確認（詳情裡提早按）
 */
/** 我是不是被臨時請來加簽／會簽的（而且現在輪到我） */
const mineExtra = (st, user) => (st?.extra || []).find((x) => x.userId === user?.id && !x.done && (x.kind === 'cosign' || st.baseDone)) || null;

export function actionButtons(rec, { user, access }, only = 'all') {
  const own = only === 'later' ? access.laterTasks(user, rec) : only === 'proxy' ? [] : access.ownTasks(user, rec); // later：⏳ 還沒到日期、要提早按的
  const proxy = only === 'own' || only === 'later' ? [] : access.proxyTasks(user, rec);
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
      : mineExtra(state, user) ? `<span class="w-full text-sm font-semibold text-indigo-900">➕ ${esc(mineExtra(state, user).addedByName)}請你${mineExtra(state, user).kind === 'cosign' ? '會簽' : '加簽'}：${esc(def.label)}${mineExtra(state, user).note ? `<span class="block font-normal">💬 ${esc(mineExtra(state, user).note)}</span>` : ''}</span>`
      : multi ? `<span class="w-full text-sm font-semibold text-slate-700">${esc(def.label)}</span>` : '';
    const verb = asProxy ? '代理' : '';
    // ↩ 退回：審核、處理的步驟，退回申請人補正，或退回前面做過的某一步重新處理（已經出庫的只能退到出庫之後的步驟）
    const rt = returnTargets(rec, def.id);
    const back = rt.applicant || rt.steps.length
      ? `<button onclick="App.returnRecord('${id}', '${tid}')" class="w-full sm:w-auto min-h-[48px] px-4 rounded-xl border-2 border-orange-500 bg-white text-orange-900 hover:bg-orange-50 font-bold">↩ ${verb}${esc(def.return_text || '退回')}</button>` : '';
    const buttons = def.type === 'APPROVE'
      ? `<button onclick="App.approve('${id}', '${tid}')" class="flex-1 min-h-[48px] px-4 rounded-xl font-bold ${asProxy ? 'border-2 border-green-700 bg-white text-green-800 hover:bg-green-50' : 'bg-green-700 hover:bg-green-800 text-white'}">✔ ${verb}${esc(def.approve_text || '核准')}</button>
         <button onclick="App.reject('${id}', '${tid}')" class="flex-1 min-h-[48px] px-4 rounded-xl border-2 border-red-600 text-red-700 hover:bg-red-50 font-bold">✖ ${verb}${esc(def.reject_text || '駁回')}</button>${back}
         <button onclick="App.addSigner('${id}', '${tid}')" title="臨時請別人一起審（會簽），或你核准後再給他審（加簽）" class="w-full sm:w-auto min-h-[48px] px-4 rounded-xl border-2 border-indigo-500 bg-white text-indigo-900 hover:bg-indigo-50 font-bold">➕ 加簽／會簽</button>`
      : def.type === 'CONFIRM'
      ? `${state.problem ? `<p class="w-full rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-1.5 text-amber-900"><b>⚠️ ${esc(state.problem.name)} 回報過有問題：</b>${esc(state.problem.note)}<span class="block text-sm">處理好了就按「${esc(def.action_text || '確認沒問題')}」</span></p>` : ''}
         <button onclick="App.confirmTask('${id}', '${tid}')" class="flex-1 min-h-[48px] px-4 rounded-xl font-bold ${asProxy ? 'border-2 border-teal-700 bg-white text-teal-800 hover:bg-teal-50' : 'bg-teal-700 hover:bg-teal-800 text-white'}">👍 ${verb}${esc(def.action_text || '確認沒問題')}</button>
         <button onclick="App.reportProblem('${id}', '${tid}')" class="flex-1 min-h-[48px] px-4 rounded-xl border-2 border-amber-600 text-amber-900 hover:bg-amber-50 font-bold">⚠️ ${verb}${esc(def.problem_text || '有問題')}</button>`
      : `<button onclick="App.execute('${id}', '${tid}')" class="flex-1 min-h-[48px] px-4 rounded-xl font-bold ${asProxy ? 'border-2 border-blue-700 bg-white text-blue-800 hover:bg-blue-50' : 'bg-blue-700 hover:bg-blue-800 text-white'}">🛠️ ${verb}${esc(def.action_text || '完成')}</button>${def.can_fail ? `<button onclick="App.failTask('${id}', '${tid}')" class="w-full sm:w-auto min-h-[48px] px-4 rounded-xl border-2 border-red-600 bg-white text-red-800 hover:bg-red-50 font-bold">🚧 ${verb}${esc(def.fail_text || '無法處理')}</button>` : ''}${back}`;
    // 扣庫存的步驟：提醒按下去會自動扣
    const stockTip = def.id === deductTaskOf(rec.snapshot) && !rec.stockOut
      ? `<p class="w-full text-sm font-semibold text-blue-900">📦 按下後系統會自動${esc(stockOutText(rec))}</p>` : '';
    // 途中才填的欄位：提醒按下去時要填什麼
    const fill = (rec.snapshot?.fields || []).filter((f) => f.fill_at === def.id);
    const dls = deadlineTargets(rec.snapshot, def.id);
    const fillTip = (fill.length ? `<p class="w-full text-sm font-semibold text-slate-700">✏️ 按下去時要填：${fill.map((f) => esc(f.label)).join('、')}</p>` : '')
      + (dls.length ? `<p class="w-full text-sm font-semibold text-orange-900">⏰ 按下去時要定期限：${dls.map((t) => `「${esc(t.label)}」`).join('、')}</p>` : '');
    return `<div class="w-full flex flex-wrap gap-2 ${asProxy ? 'rounded-xl border-2 border-dashed border-slate-300 p-2' : on ? 'rounded-xl border-2 border-violet-300 bg-violet-50/50 p-2' : ''}">${tag}${buttons}${fillTip}${stockTip}</div>`;
  };
  return [...own.map((t) => group(t, false)), ...proxy.map((t) => group(t, true))].join('');
}

/**
 * @param {boolean|'own'|'proxy'} withActions 要不要顯示處理按鈕；'own' / 'proxy' 只顯示承辦或代理的
 */
export function recordCard(rec, ctx, withActions, { batch = null } = {}) {
  const wf = flowOf(rec);
  // ☑ 一次核准好幾張：可以一起核准的卡片右上角有勾選框（Shift 點一段、手機長按卡片也可以選）
  const pick = batch ? `
        <label class="shrink-0 -m-1 p-1 flex items-center gap-1 cursor-pointer text-sm font-semibold text-slate-600" title="選起來，一次核准好幾張（Shift 點＝選一段；手機長按卡片）">
          <input type="checkbox" data-batch="${esc(rec.id)}" ${batch.on ? 'checked' : ''} onclick="App.batchToggle(event, '${esc(rec.id)}')" class="w-7 h-7 accent-green-700">
          <span class="sr-only">選這張，一次核准好幾張</span>
        </label>` : '';
  return `
    <article ${batch ? `data-batch-card="${esc(rec.id)}"` : ''} class="${batch?.on ? 'batch-on ' : ''}bg-white rounded-2xl border-2 border-slate-200 shadow-sm p-4 flex flex-col gap-2">
      <div class="flex items-start gap-3">
        <span class="text-3xl" aria-hidden="true">${esc(wf.icon)}</span>
        <div class="flex-1 min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-extrabold text-lg">${esc(wf.name)}</span>${UI.statusBadge(rec.status)}
          </div>
          <div class="font-mono text-slate-600 text-sm">${esc(rec.id)}</div>
        </div>${pick}
      </div>
      <p class="text-lg font-semibold break-words">${esc(summaryOf(rec))}</p>
      <p class="text-slate-700">申請人：${esc(rec.applicantName)}${rec.unitName ? `（${esc(rec.unitName)}）` : ''}・${esc(relTime(rec.createdAt))}${rec.filedBy ? `<span class="ml-1 rounded-md bg-violet-100 px-1.5 text-sm font-semibold text-violet-900">🤝 由 ${esc(rec.filedBy.name)} 代填</span>` : ''}</p>
      ${activeTasksHtml(rec)}
      ${rec.status === 'RETURNED' && rec.returned ? `<p class="rounded-lg border-2 border-orange-400 bg-orange-50 px-3 py-1.5 text-orange-950"><b>↩ ${esc(rec.returned.byName)} 退回補正：</b>${esc(rec.returned.note)}</p>` : ''}
      ${rec.status === 'VOIDED' && rec.voided ? `<p class="rounded-lg border-2 border-stone-400 bg-stone-50 px-3 py-1.5 text-stone-900"><b>🚫 ${esc(rec.voided.byName)} 作廢：</b>${esc(rec.voided.note)}</p>` : ''}
      ${withActions === 'own' || withActions === 'proxy' ? `<p class="text-sm text-slate-600">⏳ 從 ${esc(relTime(waitingSince(rec, withActions === 'own' ? ctx.access.ownTasks(ctx.user, rec) : ctx.access.proxyTasks(ctx.user, rec))))}開始等</p>` : ''}
      ${rec.quota?.over ? `<p class="rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-1.5 text-amber-900 font-semibold">⚠ 超量申請・${esc(QUOTA_DECISIONS[rec.quota.decision] || '')}</p>` : ''}
      ${rec.archive ? `<p class="text-slate-700">🗄️ 已歸檔：<span class="font-mono">${esc(rec.archive.archiveNo)}</span>・${esc(rec.archive.targetName)}</p>` : ''}
      <div class="flex flex-wrap gap-2 mt-1">
        ${withActions ? actionButtons(rec, ctx, withActions === true ? 'all' : withActions) : ''}
        ${withActions === 'own' && ctx.access.proxyTasks(ctx.user, rec).length ? `<p class="w-full text-sm text-slate-600">這張單另有 ${ctx.access.proxyTasks(ctx.user, rec).length} 個步驟你可以代理（查看詳情）</p>` : ''}
        ${rec.status === 'RETURNED' && rec.applicantId === ctx.user.id ? `<button onclick="App.resubmitRecord('${esc(rec.id)}')" class="flex-1 min-h-[48px] px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold">✏️ 修改後重新送出</button>` : ''}
        ${!withActions && rec.applicantId === ctx.user.id && ['COMPLETED', 'REJECTED', 'WITHDRAWN', 'VOIDED'].includes(rec.status) && ctx.access.canStart(ctx.user, rec.workflowId)
          ? `<button onclick="App.reapply('${esc(rec.id)}')" title="這張填的內容先帶入，改一改就能送出" class="min-h-[48px] px-4 rounded-xl border-2 border-blue-700 bg-white text-blue-800 hover:bg-blue-50 font-semibold">📝 ${rec.status === 'COMPLETED' ? '照這張再申請' : '再申請一次'}</button>` : ''}
        <button onclick="App.openDetail('${esc(rec.id)}')" class="min-h-[48px] px-4 rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">查看詳情</button>
      </div>
    </article>`;
}

/**
 * ➕ 臨時加簽／會簽的視窗：選人（依單位分組）、選方式、要說的話
 * @param {{ id, name, unitName }[]} people
 */
export function signerModal(rec, def, people = []) {
  const radio = (k, title, desc, on) => `
    <label class="flex items-start gap-3 rounded-xl border-2 border-slate-300 bg-white p-3 cursor-pointer has-[:checked]:border-indigo-600 has-[:checked]:bg-indigo-50">
      <input type="radio" name="sg-kind" value="${k}" ${on ? 'checked' : ''} class="mt-1 w-6 h-6 shrink-0 accent-indigo-700">
      <span><b>${title}</b><span class="block text-sm text-slate-600">${desc}</span></span></label>`;
  return `
    <form id="signer-form" class="p-5 space-y-4" novalidate onsubmit="event.preventDefault(); App.submitSigner('${esc(rec.id)}', '${esc(def.id)}')">
      <div class="flex items-center gap-3">
        <h2 class="flex-1 text-xl font-extrabold">➕ 臨時請人審核「${esc(def.label)}」</h2>
        <button type="button" onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
      </div>
      <p class="text-slate-700">流程裡沒有排到、但這張單需要他看一下的人。加的人都核准，這一步才算通過；他駁回就照駁回處理。</p>
      <div>
        <p class="block font-bold mb-1">請誰 <span class="font-normal text-sm text-slate-600">（依單位分組，點單位展開）</span></p>
        <div class="rounded-xl border-2 border-slate-400 bg-white p-1">
          ${groupPicker({ id: 'sg', inline: true, searchMin: 0, groups: peopleGroups(people), empty: '沒有可以請的人', input: { id: 'sg-user', value: '' } })}
        </div>
      </div>
      <fieldset class="space-y-2"><legend class="font-bold mb-1">怎麼簽</legend>
        ${radio('cosign', '👥 會簽：現在就一起審', '他和原本的人同時審，兩邊都核准才通過。', true)}
        ${radio('after', '➡️ 加簽：我核准之後再給他審', '原本的人都核准了，才輪到他。', false)}
      </fieldset>
      <div>
        <label for="sg-note" class="block font-bold mb-1">要跟他說的話 <span class="font-normal text-slate-600">（選填）</span></label>
        <input id="sg-note" maxlength="500" placeholder="例：金額比較大，麻煩主計幫忙看預算" class="w-full min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white">
      </div>
      <p id="sg-err" class="hidden text-red-700 font-semibold" role="alert"></p>
      <div class="flex gap-3">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[52px] rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-100">取消</button>
        <button type="submit" class="flex-[2] min-h-[52px] rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-lg font-bold">➕ 請他簽</button>
      </div>
    </form>`;
}
