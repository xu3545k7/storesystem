/** 畫面 4：單據詳情與進度時間軸（階段 → 同時進行的步驟 → 多位審核人） */
import { esc } from '../../shared/html.js';
import { deductTaskOf, stockOutText } from '../../domain/workflows.js';
import { fmtTime, fmtDate } from '../../shared/time.js';
import { isExpired, ARCHIVE_KINDS, kindOf } from '../../domain/archives.js';
import { limitText, QUOTA_DECISIONS } from '../../domain/units.js';
import { STEP_TYPES, modesOf, isActive } from '../../domain/constants.js';
import { slotLabel } from '../../domain/assignees.js';
import { flowOf, namesOnRecord, activeTasks } from '../../domain/workflows.js';
import { UI } from '../components.js';
import { isItemList, normalizeLines } from '../../domain/item-lines.js';
import { actionButtons, activeTasksHtml, waitingFor } from './records.js';

const TASK_ICON = {
  done:      '<span class="w-7 h-7 rounded-full bg-green-600 text-white font-bold flex items-center justify-center shrink-0" aria-label="已完成">✓</span>',
  rejected:  '<span class="w-7 h-7 rounded-full bg-red-600 text-white font-bold flex items-center justify-center shrink-0" aria-label="已駁回">✕</span>',
  cancelled: '<span class="w-7 h-7 rounded-full bg-slate-200 text-slate-500 flex items-center justify-center shrink-0" aria-label="已取消">–</span>',
  active:    '<span class="relative w-7 h-7 shrink-0" aria-label="進行中"><span class="absolute inset-0 rounded-full bg-amber-400 opacity-75 animate-ping"></span><span class="relative w-7 h-7 rounded-full bg-amber-500 text-white flex items-center justify-center">⏳</span></span>',
  waiting:   '<span class="w-7 h-7 rounded-full bg-slate-200 text-slate-500 flex items-center justify-center shrink-0" aria-label="尚未開始">○</span>',
  returned:  '<span class="w-7 h-7 rounded-full bg-orange-500 text-white font-bold flex items-center justify-center shrink-0" aria-label="退回補正">↩</span>',
};

/**
 * 這一輪的歷程：退回補正、重新送出之後，各步驟從頭跑；之前那一輪的紀錄另外列在「之前的處理紀錄」
 * @returns {{ current: object[], before: object[] }}
 */
export function historyRounds(rec) {
  const list = rec.history || [];
  const i = list.map((h) => h.action).lastIndexOf('resubmit');
  return i < 0 ? { current: list, before: [] } : { current: list.slice(i), before: list.slice(0, i) };
}
const VERB = {
  submit: '送出申請', approve: '核准', reject: '駁回', execute: '完成', confirm: '確認', problem: '回報有問題', remind: '提醒確認',
  notify: '通知', assign: '分派', return: '退回補正', resubmit: '補正後重新送出', amend: '修正資料', archive: '歸檔', register: '紀錄歸檔', withdraw: '撤回',
};

const metaLine = (h) => `${esc(fmtTime(h.time))}・${esc(h.actorName)}`;
const noteBox = (note, tone = 'slate') => (note
  ? `<p class="mt-1 rounded-lg ${tone === 'red' ? 'bg-red-50 border border-red-200 text-red-900' : 'bg-slate-100 text-slate-800'} px-3 py-1.5 break-words">💬 ${esc(note)}</p>`
  : '');

/**
 * 一個步驟在時間軸上的內容
 * @param {object} [ctx] { user, access }：扣庫存的提醒只給能處理這一步的人
 */
/** 這一步填了什麼（途中才填的欄位） */
const filledBox = (h) => (h?.filled?.length
  ? `<dl class="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-sm grid grid-cols-[auto_1fr] gap-x-2">${h.filled.map((x) => `<dt class="text-slate-600">${esc(x.label)}</dt><dd class="font-semibold break-words">${esc(x.text)}</dd>`).join('')}</dl>` : '');

function taskHtml(rec, def, ctx = null) {
  const st = rec.tasks?.[def.id];
  const status = st?.status || 'waiting';
  const names = namesOnRecord(rec);
  const entries = historyRounds(rec).current.filter((h) => h.taskId === def.id);
  const ret = entries.find((h) => h.action === 'return'); // 這一步退回申請人補正
  const t = STEP_TYPES[def.type];
  const modeLabel = modesOf(def.type)[def.mode]?.label || '';
  let body = '';

  if (def.type === 'REGISTER') {
    const reg = entries.find((h) => h.action === 'register');
    body = reg ? `<p class="text-slate-700">${esc(fmtTime(reg.time))}・${esc(reg.note)}</p>` : '<p class="text-slate-500">走到這一步時自動登記到登記表</p>';
  } else if (def.type === 'NOTIFY') {
    const sent = entries.find((h) => h.action === 'notify');
    body = sent
      ? `<p class="text-slate-700">${esc(fmtTime(sent.time))}・${esc(sent.note)}</p>`
      : `<p class="text-slate-500">將通知：${esc(def.targets.map((s) => slotLabel(s, names, rec)).join('、'))}</p>`;
  } else if (def.type === 'APPROVE' && def.mode === 'sequential') {
    // 依序審核：列出每一位
    const slots = st?.slots?.length ? st.slots : def.assignees;
    body = `<ol class="mt-1 space-y-1">${slots.map((slot, i) => {
      const a = st?.approvals?.[i];
      const rej = status === 'rejected' && i === st.pointer ? entries.find((h) => h.action === 'reject') : null;
      let line;
      if (a) line = `<span class="text-green-800 font-semibold">✓ ${esc(a.name)}</span><span class="text-slate-600">・${esc(fmtTime(a.time))}</span>${noteBox(a.note)}`;
      else if (rej) line = `<span class="text-red-800 font-semibold">✕ ${esc(rej.actorName)} 駁回</span><span class="text-slate-600">・${esc(fmtTime(rej.time))}</span>${noteBox(rej.note, 'red')}`;
      else if (status === 'active' && i === st.pointer) line = `<span class="font-semibold text-amber-800 animate-pulse">⏳ ${esc(slotLabel(slot, names, rec))} 審核中…</span>`;
      else line = `<span class="text-slate-500">${esc(slotLabel(slot, names, rec))}</span>`;
      return `<li class="flex gap-2"><span class="w-6 text-slate-500 shrink-0">${i + 1}.</span><div class="flex-1 min-w-0">${line}</div></li>`;
    }).join('')}</ol>${stockBox(entries.find((h) => h.stock || h.stockFail))}`;
  } else {
    // 任一人 / 輪流分派 / 處理 / 確認
    const assign = entries.find((h) => h.action === 'assign');
    const doneEntry = entries.find((h) => ['approve', 'execute', 'confirm'].includes(h.action));
    const rej = entries.find((h) => h.action === 'reject');
    if (doneEntry) {
      const verb = doneEntry.action === 'confirm' ? `確認${doneEntry.resolved ? '沒問題了' : ''}` : '';
      body = `<p class="text-slate-700">✓ ${metaLine(doneEntry)}${verb ? ` ${esc(verb)}` : ''}</p>${filledBox(doneEntry)}${noteBox(doneEntry.note)}${stockBox(doneEntry)}`;
    } else if (rej) body = `<p class="text-red-800 font-semibold">✕ ${metaLine(rej)} 駁回</p>${noteBox(rej.note, 'red')}`;
    else if (status === 'active') body = `<p class="font-semibold text-amber-800 animate-pulse">⏳ 等待 ${esc(waitingFor(rec, def, st))}${def.type === 'CONFIRM' ? ' 確認' : ''}</p>`;
    else if (status === 'cancelled') body = `<p class="text-slate-500">已取消（${rec.status === 'WITHDRAWN' ? '申請人撤回' : rec.status === 'RETURNED' ? '退回申請人補正' : '流程被駁回'}）</p>`;
    else body = `<p class="text-slate-500">負責：${esc(def.assignees.map((s) => slotLabel(s, names, rec)).join('、'))}</p>`;
    // 這一步要填的欄位（還沒填時提醒）
    const fill = (rec.snapshot?.fields || []).filter((f) => f.fill_at === def.id);
    if (fill.length && !doneEntry && !rej && status !== 'cancelled') body += `<p class="mt-1 text-sm text-slate-600">✏️ 這一步要填：${esc(fill.map((f) => f.label).join('、'))}</p>`;
    // 扣庫存的步驟：還沒完成前提醒「完成時會自動扣」（只給能處理這一步的人看）
    const canDo = !!ctx?.access && ctx.access.canActTask(ctx.user, rec, def.id);
    if (!doneEntry && !rej && status !== 'cancelled' && def.id === deductTaskOf(rec.snapshot) && !rec.stockOut && canDo) {
      body += `<p class="mt-1 rounded-lg bg-blue-50 border border-blue-300 px-3 py-1.5 text-blue-900">📦 完成這一步時，系統會自動${esc(stockOutText(rec))}</p>`;
    }
    // 確認：回報的問題、提醒，依時間列出
    const log = entries.filter((h) => h.action === 'problem' || h.action === 'remind');
    if (log.length) {
      body = log.map((h) => (h.action === 'problem'
        ? `<p class="text-amber-900 font-semibold">⚠️ ${metaLine(h)} 回報有問題</p>${noteBox(h.note, 'red')}${h.names ? `<p class="text-sm text-slate-600">已通知：${esc(h.names)}</p>` : ''}`
        : `<p class="text-slate-700">🔔 ${metaLine(h)} 提醒${esc(h.names || '')}確認</p>${noteBox(h.note)}`)).join('') + body;
    }
    if (assign) body = `<p class="text-sm text-slate-600">🔄 ${esc(assign.note)}</p>${body}`;
  }

  if (ret) body += `<p class="text-orange-800 font-semibold">↩ ${metaLine(ret)} 退回補正</p>${noteBox(ret.note)}`;
  const shown = ret ? 'returned' : status;
  const muted = shown === 'waiting' || shown === 'cancelled';
  return `
    <div class="rounded-xl border-2 ${shown === 'active' ? 'border-amber-400 bg-amber-50' : shown === 'rejected' ? 'border-red-300 bg-red-50' : shown === 'returned' ? 'border-orange-400 bg-orange-50' : 'border-slate-200 bg-white'} p-3">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        ${TASK_ICON[shown] || TASK_ICON.waiting}
        <span class="font-bold whitespace-nowrap ${muted ? 'text-slate-500' : ''}">${esc(def.label)}</span>
        <span class="text-sm text-slate-600 whitespace-nowrap">${t.icon} ${esc(t.name)}${modeLabel ? `・${esc(modeLabel)}` : ''}</span>
      </div>
      <div class="pl-9">${body}</div>
    </div>`;
}

export function timelineHtml(rec, ctx = null) {
  const flow = flowOf(rec);
  const rejected = rec.status === 'REJECTED';
  const withdrawn = rec.status === 'WITHDRAWN';
  const returned = rec.status === 'RETURNED';
  const ended = rejected || withdrawn;
  const { current, before } = historyRounds(rec);
  const form = rec.history.find((h) => h.type === 'FORM');
  const archive = current.find((h) => h.type === 'ARCHIVE');
  const returnedAt = (stage) => stage.tasks.some((t) => current.some((h) => h.taskId === t.id && h.action === 'return'));

  const stageState = (stage) => {
    const states = stage.tasks.map((t) => rec.tasks?.[t.id]?.status || 'waiting');
    if (returnedAt(stage)) return 'returned';
    if (states.includes('rejected')) return 'rejected';
    if (states.every((s) => s === 'done')) return 'done';
    if (states.includes('active')) return 'current';
    return ended || returned ? 'skipped' : 'todo';
  };
  const circle = (state, n) => ({
    done: '<span class="w-10 h-10 rounded-full bg-green-600 text-white text-xl font-bold flex items-center justify-center">✓</span>',
    rejected: '<span class="w-10 h-10 rounded-full bg-red-600 text-white text-xl font-bold flex items-center justify-center">✕</span>',
    current: '<span class="w-10 h-10 rounded-full bg-amber-500 text-white text-lg font-bold flex items-center justify-center ring-4 ring-amber-200">' + n + '</span>',
    returned: '<span class="w-10 h-10 rounded-full bg-orange-500 text-white text-xl font-bold flex items-center justify-center ring-4 ring-orange-200">↩</span>',
    skipped: '<span class="w-10 h-10 rounded-full bg-slate-200 text-slate-400 flex items-center justify-center">–</span>',
    todo: `<span class="w-10 h-10 rounded-full bg-slate-200 text-slate-500 font-bold flex items-center justify-center">${n}</span>`,
  }[state]);

  const row = (state, n, title, content, last = false) => `
    <li class="relative pl-14 ${last ? '' : 'pb-6'}">
      ${last ? '' : `<span class="absolute left-[18px] top-11 bottom-1 w-1 rounded ${state === 'done' ? 'bg-green-600' : 'bg-slate-300'}" aria-hidden="true"></span>`}
      <span class="absolute left-0 top-0">${circle(state, n)}</span>
      <div class="min-h-[40px]">
        <div class="font-bold text-lg ${state === 'todo' || state === 'skipped' ? 'text-slate-500' : ''}">${title}</div>
        ${content}
      </div>
    </li>`;

  const items = [];
  items.push(row('done', '', '📝 建立單據', form ? `<p class="text-slate-700">${metaLine(form)}</p>` : ''));
  // 退回補正過：每一次「誰退回、為什麼 → 申請人改了什麼重新送出」，之前每一步的紀錄收在下面
  const resubmits = before.length ? [...before, current[0]].filter((h) => h.action === 'resubmit') : [];
  if (resubmits.length) {
    const backs = before.filter((h) => h.action === 'return');
    const content = `<ol class="mt-1 space-y-2">${resubmits.map((h, k) => `
        <li class="rounded-lg border border-orange-200 bg-orange-50/60 p-2">
          ${backs[k] ? `<p class="text-orange-900"><b>↩ ${esc(backs[k].label)}退回</b>・${metaLine(backs[k])}</p>${noteBox(backs[k].note)}` : ''}
          <p class="mt-1 text-slate-800"><b>📝 補正後重新送出</b>・${metaLine(h)}</p>${h.note ? `<p class="text-sm text-slate-700 break-words">${esc(h.note)}</p>` : ''}
        </li>`).join('')}</ol>
      <details class="mt-2 text-sm">
        <summary class="cursor-pointer min-h-[40px] flex items-center font-semibold text-slate-700">之前每一步的紀錄（${before.length - 1} 筆）</summary>
        <ul class="mt-1 space-y-1">${before.filter((h) => h.type !== 'FORM' || h.action === 'resubmit').map((h) => `
          <li class="rounded border border-slate-200 bg-white px-2 py-1 text-slate-700">${esc(fmtTime(h.time))}・${esc(h.label)}・${esc(h.actorName)} ${esc(VERB[h.action] || h.action)}${h.note ? `<span class="block text-slate-600 break-words">💬 ${esc(h.note)}</span>` : ''}</li>`).join('')}</ul>
      </details>`;
    items.push(row('done', '', `🔁 退回補正 ${resubmits.length} 次・重新送出`, content));
  }
  flow.stages.forEach((stage, i) => {
    const state = stageState(stage);
    const parallel = stage.tasks.length > 1;
    const gate = stage.tasks[0]?.gate === 'quota' ? ' <span class="text-base font-semibold text-amber-800">⚠ 超量審核（單位主管）</span>' : '';
    const title = parallel ? `第 ${i + 1} 階段 <span class="text-base font-semibold text-blue-800">⇉ ${stage.tasks.length} 個步驟同時進行</span>` : `第 ${i + 1} 階段${gate}`;
    const content = `<div class="mt-2 grid gap-2 ${parallel ? 'sm:grid-cols-2' : ''}">${stage.tasks.map((t) => taskHtml(rec, t, ctx)).join('')}</div>
      ${state === 'skipped' ? '<p class="text-slate-500 mt-1">流程已終止</p>' : ''}`;
    items.push(row(state, i + 1, title, content));
  });
  // 申請人撤回：標在時間軸上
  const wd = withdrawn ? rec.history.find((h) => h.action === 'withdraw') : null;
  if (wd) items.push(row('rejected', '', '↩ 申請人撤回', `<p class="text-slate-700">${metaLine(wd)}</p>${noteBox(wd.note)}`));
  if (returned) items.push(row('returned', '', '✏️ 等申請人修改後重新送出', `<p class="text-slate-700">${esc(rec.applicantName)} 改好之後重新送出，會從第 1 階段重新跑。</p>`));
  const target = flow.archive?.target_id ? '（流程設定的歸檔目標）' : '';
  items.push(row(archive ? 'done' : ended ? 'skipped' : 'todo', '🗄️', '歷史歸檔',
    archive ? `<p class="text-slate-700">${esc(fmtTime(archive.time))}・${esc(archive.note || '系統自動')}</p>`
      : ended ? `<p class="text-slate-500">${withdrawn ? '撤回' : '駁回'}的單據不歸檔</p>` : `<p class="text-slate-500">完成後自動歸檔${esc(target)}</p>`, true));
  return items.join('');
}

/** 出庫：一樣一行「原子筆 × 2（結存 8 支）」＋時間（看不到倉庫數字的人沒有結存） */
/** 這一步完成時扣的庫存（或扣不下去、交給倉庫管理人員補扣帳） */
function stockBox(h) {
  if (h?.stock) return `<p class="mt-1 rounded-lg bg-green-50 border border-green-300 px-3 py-1.5 text-green-900">📦 ${esc(h.stock)}</p>`;
  if (h?.stockFail) return `<p class="mt-1 rounded-lg bg-amber-50 border border-amber-400 px-3 py-1.5 text-amber-900">⚠ 📦 ${esc(h.stockFail)}</p>`;
  return '';
}

function stockOutRows(so) {
  const list = so.lines?.length ? so.lines : [so];
  const one = (x) => `${x.itemName} × ${x.qty}${x.balanceAfter !== undefined ? `（結存 ${x.balanceAfter} ${x.unit}）` : ''}`;
  return `${list.map(one).join('\n')}\n${fmtTime(so.time)} ${so.in ? '入庫' : '出庫'}`;
}

/** 領用上限檢查（超量申請的需求說明與主管決定永久保留） */
function quotaSection(rec) {
  const q = rec.quota;
  if (!q) return '';
  const item = (k, v) => `<div class="py-1.5 grid grid-cols-3 gap-2"><dt class="text-slate-600 font-semibold">${esc(k)}</dt><dd class="col-span-2 font-semibold break-words">${v}</dd></div>`;
  // 一張單好幾樣：每一樣各自的上限
  const limits = (x) => `單次 ${esc(limitText(x.perRequest))}・每月 ${esc(limitText(x.monthly))}（申請時本月已領 ${esc(x.usedBefore)}）`;
  const many = Array.isArray(q.lines);
  if (!q.over) {
    if (many) return `<p class="rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-700">📊 領用上限：${esc(q.unitName)}・每一樣都在上限內</p>`;
    return `<p class="rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-700">📊 領用上限：${esc(q.unitName)}・在上限內（單次 ${esc(limitText(q.perRequest))}、每月 ${esc(limitText(q.monthly))}，申請時本月已領 ${esc(q.usedBefore)}）</p>`;
  }
  const tone = { pending: 'border-amber-500 bg-amber-50', approved: 'border-blue-500 bg-blue-50', rejected: 'border-red-500 bg-red-50' }[q.decision] || 'border-amber-500 bg-amber-50';
  return `
    <section class="rounded-2xl border-2 ${tone} p-4">
      <h3 class="font-extrabold text-lg mb-2">⚠ 超量申請・${esc(QUOTA_DECISIONS[q.decision] || '')}</h3>
      <dl>
        ${item('單位', esc(q.unitName))}
        ${many
          ? item('超過的品項', q.lines.filter((x) => x.over).map((x) => `${esc(x.item)} × ${esc(x.qty)}：${limits(x)}`).join('<br>'))
          : `${item('品項 / 數量', `${esc(q.item)} × ${esc(q.qty)}`)}${item('上限', limits(q))}`}
        ${item('超出原因', esc(q.reasons.join('；')))}
        ${item('額外需求說明', esc(q.reason))}
        ${q.decidedAt ? item('主管決定', `${esc(QUOTA_DECISIONS[q.decision])}・${esc(q.decidedBy)}・${esc(fmtTime(q.decidedAt))}`) : ''}
        ${q.decisionNote ? item('主管意見', esc(q.decisionNote)) : ''}
      </dl>
      <p class="text-sm text-slate-600 mt-1">此紀錄會永久保留在資料庫的「超量紀錄」中。</p>
    </section>`;
}

/** 歸檔資訊 */
function archiveSection(rec) {
  const a = rec.archive;
  if (!a) return '';
  const expired = isExpired(a);
  const item = (k, v) => `<div class="py-1.5 grid grid-cols-3 gap-2"><dt class="text-slate-600 font-semibold">${esc(k)}</dt><dd class="col-span-2 font-semibold break-words">${v}</dd></div>`;
  return `
    <section class="rounded-2xl border-2 ${expired ? 'border-red-400 bg-red-50' : 'border-green-500 bg-green-50'} p-4">
      <h3 class="font-extrabold text-lg mb-2">🗄️ 歸檔資訊</h3>
      <dl>
        ${item('歸檔目標', esc(a.targetName))}
        ${item('歸檔編號', `<span class="font-mono">${esc(a.archiveNo)}</span>`)}
        ${item('存放方式', `${ARCHIVE_KINDS[kindOf(a)].icon} ${ARCHIVE_KINDS[kindOf(a)].label}`)}
        ${a.location ? item('紙本位置', esc(a.location)) : ''}
        ${item('歸檔時間', esc(fmtTime(a.archivedAt)))}
        ${item('保存至', a.retainUntil ? `${esc(fmtDate(a.retainUntil))}${expired ? ' <span class="text-red-700">（已逾保存期限）</span>' : ''}` : '永久保存')}
      </dl>
    </section>`;
}

/** 資料修正紀錄 */
function amendSection(rec) {
  const list = rec.history.filter((h) => h.action === 'amend');
  if (!list.length) return '';
  return `
    <section class="rounded-2xl border-2 border-purple-300 bg-purple-50 p-4">
      <h3 class="font-extrabold text-lg mb-2">✏️ 資料修正紀錄</h3>
      <ol class="space-y-2">
        ${list.map((h) => `<li class="rounded-lg bg-white border border-purple-200 p-2">
          <p class="text-slate-700">${esc(fmtTime(h.time))}・${esc(h.actorName)}</p>
          <p class="break-words">${esc(h.note)}</p>
        </li>`).join('')}
      </ol>
    </section>`;
}

/**
 * 等別人「確認」的步驟（例如東西發出去了，等申請人確認有沒有領到）：
 *   看得到這張單、但自己不是確認的人 → 可以「🔔 提醒確認」
 */
function confirmWaitHtml(rec, ctx) {
  if (!isActive(rec)) return '';
  const waiting = activeTasks(rec).filter(({ def }) => def.type === 'CONFIRM' && !ctx.access.isAssignee(ctx.user, rec, def.id));
  return waiting.map(({ def, state }) => `
    <section class="rounded-2xl border-2 ${state.problem ? 'border-amber-500 bg-amber-50' : 'border-teal-400 bg-teal-50'} p-4">
      <h3 class="font-extrabold text-lg">👍 等待確認：${esc(def.label)}</h3>
      <p class="text-slate-800">等 ${esc(waitingFor(rec, def, state))} 確認${state.remindedAt ? `<span class="text-sm text-slate-600">（${esc(fmtTime(state.remindedAt))} 提醒過）</span>` : ''}</p>
      ${state.problem ? `<p class="mt-2 rounded-lg border-2 border-amber-400 bg-white px-3 py-1.5 text-amber-900"><b>⚠️ ${esc(state.problem.name)} 回報有問題：</b>${esc(state.problem.note)}<span class="block text-sm text-slate-700">處理好之後，請他再按一次確認（可以用下面的按鈕提醒他）。</span></p>` : ''}
      <button onclick="App.remindConfirm('${esc(rec.id)}', '${esc(def.id)}')" class="mt-3 w-full sm:w-auto min-h-[48px] px-4 rounded-xl border-2 border-teal-700 bg-white text-teal-900 font-bold hover:bg-teal-100">🔔 提醒確認</button>
    </section>`).join('');
}

/** ↩ 退回補正：申請人可以修改後重新送出（或撤回）；其他人看到「等申請人補正」 */
function returnedHtml(rec, ctx) {
  if (rec.status !== 'RETURNED') return '';
  const r = rec.returned || {};
  const mine = rec.applicantId === ctx.user.id;
  return `
    <section class="rounded-2xl border-2 border-orange-500 bg-orange-50 p-4">
      <h3 class="font-extrabold text-lg text-orange-950">↩ ${mine ? '被退回補正，請修改後重新送出' : '已退回申請人補正'}</h3>
      <p class="mt-1 text-slate-800"><b>${esc(r.byName || '')}</b>（${esc(r.label || '')}）・${esc(fmtTime(r.time))}</p>
      ${r.note ? `<p class="mt-2 rounded-lg border-2 border-orange-300 bg-white px-3 py-2 text-lg font-semibold text-orange-950 break-words">💬 ${esc(r.note)}</p>` : ''}
      ${mine ? `
        <p class="mt-2 text-sm text-slate-700">改好之後同一個單號重新送出，會從第 1 階段重新審核；之前的紀錄都會留著。退回期間不算單位用量、也不佔庫存。</p>
        <div class="mt-3 flex flex-wrap gap-2">
          <button onclick="App.resubmitRecord('${esc(rec.id)}')" class="flex-[2] min-h-[52px] px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-lg font-bold">✏️ 修改後重新送出</button>
          <button onclick="App.withdrawRecord('${esc(rec.id)}')" class="flex-1 min-h-[52px] px-4 rounded-xl border-2 border-slate-500 bg-white font-bold hover:bg-slate-100">不要了，撤回</button>
        </div>` : `<p class="mt-2 text-sm text-slate-700">等 ${esc(rec.applicantName)} 修改後重新送出，到時候會再通知負責的人。</p>`}
    </section>`;
}

export function detailDrawer(rec, ctx, animate) {
  const wf = flowOf(rec);
  const own = ctx.access.ownTasks(ctx.user, rec);
  const proxy = ctx.access.proxyTasks(ctx.user, rec);
  const row = (k, v) => `<div class="py-2 grid grid-cols-3 gap-2"><dt class="text-slate-600 font-semibold">${esc(k)}</dt><dd class="col-span-2 font-semibold break-words whitespace-pre-wrap">${esc(v === '' || v == null ? '—' : v)}</dd></div>`;

  return `
    <div class="fixed inset-0 z-40 ${animate ? 'anim-fade' : ''}">
      <div class="absolute inset-0 bg-slate-900/50" onclick="App.closeDetail()"></div>
      <aside role="dialog" aria-modal="true" aria-label="單據詳情 ${esc(rec.id)}"
        class="${animate ? 'anim-slide' : ''} absolute right-0 top-0 h-full w-full sm:max-w-xl bg-slate-50 shadow-2xl flex flex-col">
        <header class="bg-white border-b-2 border-slate-200 px-4 py-3 flex items-start gap-3">
          <span class="text-4xl" aria-hidden="true">${esc(wf.icon)}</span>
          <div class="flex-1 min-w-0">
            <div class="flex flex-wrap items-center gap-2"><h2 class="text-xl font-extrabold">${esc(wf.name)}</h2>${UI.statusBadge(rec.status)}</div>
            <div class="font-mono text-slate-600">${esc(rec.id)}<span class="font-sans text-sm">・流程第 ${esc(wf.version)} 版</span></div>
          </div>
          <button id="drawer-close" onclick="App.closeDetail()" aria-label="關閉詳情" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl shrink-0">✕</button>
        </header>

        <div id="drawer-body" class="flex-1 overflow-y-auto p-4 space-y-5">
          ${own.length ? `
            <section class="rounded-2xl border-2 border-amber-500 bg-amber-50 p-4">
              <h3 class="font-extrabold text-lg">📥 輪到你承辦</h3>
              <div class="flex flex-col gap-3 mt-3">${actionButtons(rec, ctx, 'own')}</div>
            </section>` : ''}
          ${proxy.length ? `
            <section class="rounded-2xl border-2 ${proxy.some(({ state }) => state.unassigned) ? 'border-red-400 bg-red-50' : 'border-slate-300 bg-white'} p-4">
              <h3 class="font-extrabold text-lg">🤝 可以代理</h3>
              <p class="text-slate-700">這${proxy.length > 1 ? '些' : '一'}步不是你承辦的；承辦人請假、或沒有人負責時，你可以代理處理，紀錄會標「（代理）」。</p>
              <div class="flex flex-col gap-3 mt-3">${actionButtons(rec, ctx, 'proxy')}</div>
            </section>` : ''}
          ${!own.length && !proxy.length && isActive(rec) ? activeTasksHtml(rec) : ''}
          ${confirmWaitHtml(rec, ctx)}
          ${rec.applicantId === ctx.user.id && isActive(rec) && !rec.stockOut ? `
            <section class="rounded-2xl border-2 border-slate-300 bg-white p-3 flex flex-wrap items-center gap-2">
              <p class="flex-1 min-w-[200px] text-slate-700">不需要了嗎？還沒出庫前可以撤回，之後也能再申請一次。</p>
              <button onclick="App.withdrawRecord('${esc(rec.id)}')" class="min-h-[48px] px-4 rounded-xl border-2 border-slate-500 font-bold hover:bg-slate-100">↩ 撤回申請</button>
            </section>` : ''}
          ${returnedHtml(rec, ctx)}
          ${rec.applicantId === ctx.user.id && ['REJECTED', 'WITHDRAWN'].includes(rec.status) && ctx.access.canStart(ctx.user, rec.workflowId) ? `
            <section class="rounded-2xl border-2 border-blue-300 bg-blue-50 p-3 flex flex-wrap items-center gap-2">
              <p class="flex-1 min-w-[200px] text-blue-950">這張單${rec.status === 'WITHDRAWN' ? '已撤回' : '被駁回了'}。要的話可以再申請一次，原本填的內容會先帶入。</p>
              <button onclick="App.reapply('${esc(rec.id)}')" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">📝 再申請一次</button>
            </section>` : ''}

          <section class="bg-white rounded-2xl border-2 border-slate-200 p-4">
            <h3 class="font-extrabold text-lg mb-4">🚚 處理進度</h3>
            <ol>${timelineHtml(rec, ctx)}</ol>
          </section>

          ${quotaSection(rec)}
          ${archiveSection(rec)}

          <section class="bg-white rounded-2xl border-2 border-slate-200 p-4">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 class="font-extrabold text-lg">📄 申請明細</h3>
              ${ctx.access.can(ctx.user, 'data.manage') ? `<button onclick="App.openAmend('${esc(rec.id)}')" class="min-h-[44px] px-3 rounded-xl border-2 border-purple-600 text-purple-800 font-semibold hover:bg-purple-50">✏️ 修正資料</button>` : ''}
            </div>
            <dl class="divide-y divide-slate-200">
              ${wf.fields.map((f) => row(f.label, isItemList(f) || Array.isArray(rec.data[f.key]) ? normalizeLines(rec.data[f.key]).map((l) => `${l.item} × ${l.qty}`).join('\n') : rec.data[f.key])).join('')}
              ${row('申請人', rec.applicantName)}
              ${rec.unitName ? row('單位', rec.unitName) : ''}
              ${rec.stockOut ? row(rec.stockOut.in ? '到貨入庫' : '庫存出庫', stockOutRows(rec.stockOut)) : ''}
              ${row('申請時間', fmtTime(rec.createdAt))}
              ${row('最後更新', fmtTime(rec.updatedAt))}
            </dl>
          </section>

          ${amendSection(rec)}
        </div>
      </aside>
    </div>`;
}
