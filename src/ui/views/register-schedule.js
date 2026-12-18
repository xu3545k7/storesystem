/**
 * 🗓️ 排班表（📒 登記表、📋 紀錄選一個流程；有開 ⏱️ 時間規則的才有）：誰 × 哪一天，📏 不符合規則的標紅（擋下來的）、黃（只提醒的）
 *   電腦：表格（橫的一列＝同一個，例如值班人員；直的一欄＝一天）
 *   手機：一天一張卡片，列出那天的時段
 *   登記表：點時段＝修改；拖到別的格子＝換天／換人（⌥ Option／Ctrl 拖＝複製一份）；空白格的 ＋＝在那天登記
 *   流程（kind: 'rec'）：點時段＝看那張單（不能拖）；＋＝用那天申請
 *   資料計算見 domain/schedule.js
 */
import { esc, jsArg } from '../../shared/html.js';
import { scheduleModel, schedRange, SCHED_SPANS } from '../../domain/schedule.js';

const SMALL = 'min-h-[44px] px-3 rounded-xl border-2 border-slate-400 bg-white font-bold hover:bg-slate-100';

/** 📋 清單／🗓️ 排班表 切換（跟 🗺️ 組織圖的圖／清單同一個樣子）；fn：登記表 regView、流程 recView */
export function regViewSwitch(view, fn = 'regView') {
  const seg = (v, label) => `<button type="button" onclick="App.${fn}('${v}')" aria-pressed="${view === v}"
    class="min-h-[44px] px-4 font-bold ${view === v ? 'bg-slate-800 text-white' : 'bg-white hover:bg-slate-100'}">${label}</button>`;
  return `<div class="inline-flex rounded-xl border-2 border-slate-800 overflow-hidden divide-x-2 divide-slate-800" role="group" aria-label="怎麼看">${seg('grid', '🗓️ 排班表')}${seg('list', '📋 清單')}</div>`;
}

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** 登記表、流程各自叫哪個 App 的函式（流程的單不能拖，點了是看那張單） */
const HANDLERS = {
  reg: { go: 'regSchedGo', at: 'regSchedAt', span: 'regSchedSpan', open: 'regRowEdit', add: 'regSchedAdd', view: 'regView', drag: true, who: '登記', thing: '登記', openText: '修改', verb: '登記' },
  rec: { go: 'recSchedGo', at: 'recSchedAt', span: 'recSchedSpan', open: 'openDetail', add: 'recSchedAdd', view: 'recView', drag: false, who: '申請人', thing: '申請', openText: '看那張單', verb: '申請' },
};

/**
 * @param {object} reg 登記表（流程：{ fields, conflict, canAdd }） @param {object[]} rows 全部的列 @param {object} st at、span
 * @param {(row) => boolean} visible 搜尋、篩選後看得到的
 * @param {{ kind?: 'reg'|'rec', counts?: object|null, me?: { id, name } }} [opt] kind：流程＝rec；counts：👥 後端算好的每天幾筆；me：自己（同一個是人的時候，＋ 只在自己那一列）
 */
export function scheduleView(reg, rows, st, visible, { kind = 'reg', counts = null, me = null } = {}) {
  const H = HANDLERS[kind] || HANDLERS.reg;
  const span = st.span === 'month' ? 'month' : 'week';
  const at = st.at || today();
  const range = schedRange(span, at);
  const m = scheduleModel(reg, rows, { ...range, today: today(), visible, counts, who: H.who, me });
  if (!m) return '';
  const canAdd = !!reg.canAdd;
  const unit = span === 'month' ? '這個月' : '這週';
  const jump = (ymd, label) => `<button type="button" onclick="App.${H.at}(${jsArg(ymd)})" class="font-bold underline">${label}</button>`;

  /* ---- 上面：← 今天 → ＋ 週／月 ---- */
  const seg = (v) => `<button type="button" onclick="App.${H.span}('${v}')" aria-pressed="${span === v}" class="min-h-[44px] px-3 font-bold ${span === v ? 'bg-blue-700 text-white' : 'bg-white hover:bg-slate-100'}">${SCHED_SPANS[v]}</button>`;
  const nav = `
    <div class="flex flex-wrap items-center gap-2">
      <button type="button" onclick="App.${H.go}(-1)" class="${SMALL}" aria-label="上一${SCHED_SPANS[span]}">←</button>
      <button type="button" onclick="App.${H.go}(0)" class="${SMALL}">今天</button>
      <button type="button" onclick="App.${H.go}(1)" class="${SMALL}" aria-label="下一${SCHED_SPANS[span]}">→</button>
      <h3 class="text-lg font-extrabold tabular-nums" aria-live="polite">${esc(range.title)}</h3>
      <span class="flex-1"></span>
      <div class="inline-flex rounded-xl border-2 border-slate-300 overflow-hidden divide-x-2 divide-slate-300" role="group" aria-label="一次看多久">${seg('week')}${seg('month')}</div>
    </div>`;

  /* ---- ⚠ 不符合規則一覽 ---- */
  const what = m.onlyOverlap ? '時間重疊' : '不符合規則';
  const others = [m.before && jump(m.before, `← 上一個（${m.before.slice(5).replace('-', '/')}）`), m.after && jump(m.after, `下一個（${m.after.slice(5).replace('-', '/')}）→`)].filter(Boolean).join('　');
  // 有問題的那幾筆：點一下就改（流程：看那張單）
  const rowBtn = (x) => (x.canEdit ? `<button type="button" onclick="App.${H.open}(${jsArg(x.id)})" title="${H.openText}" class="font-semibold underline hover:bg-red-100 rounded">${esc(x.text)} ${kind === 'rec' ? '📄' : '✏️'}</button>` : `<span>${esc(x.text)}</span>`);
  const hard = m.issues.some((i) => i.mode !== 'warn');
  const issueLi = (i) => `<li><span class="${i.mode === 'warn' ? 'text-amber-900' : ''}">${i.mode === 'warn' ? '<b>提醒</b> ' : ''}${esc(i.text)}</span>${i.rows.length ? ` <span class="text-sm">→ ${i.rows.slice(0, 4).map(rowBtn).join('、')}${i.rows.length > 4 ? '…' : ''}</span>` : ''}</li>`;
  const gapLine = m.gaps.length ? `<p class="mt-1 font-bold text-amber-900">👥 ${m.gaps.length} 天不夠：${m.gaps.slice(0, 10).map((g) => `${esc(g.text)} ${g.have}／${g.need}`).join('、')}${m.gaps.length > 10 ? '…' : ''}</p>` : '';
  const summary = m.issues.length
    ? `<div class="rounded-2xl border-2 ${hard ? 'border-red-400 bg-red-50 text-red-900' : 'border-amber-400 bg-amber-50 text-amber-900'} p-3" data-sched-clashes role="status">
        <p class="font-extrabold">⚠ ${unit}有 ${m.issues.length} 個${what}${others ? `<span class="font-semibold text-sm ms-2">其他時間：${others}</span>` : ''}</p>
        <ul class="mt-1 space-y-1">${m.issues.slice(0, 8).map(issueLi).join('')}</ul>
        ${m.issues.length > 8 ? `<p class="text-sm">…還有 ${m.issues.length - 8} 個，表格上${hard ? '紅色、' : ''}黃色的就是</p>` : ''}
        ${gapLine}
      </div>`
    : `<div class="rounded-2xl border-2 ${m.gaps.length ? 'border-amber-400 bg-amber-50' : 'border-green-300 bg-green-50'} px-3 py-2" data-sched-clashes role="status">
        <p class="font-semibold text-green-900">✓ ${unit}${m.onlyOverlap ? '沒有時間重疊' : '都符合規則'}${m.total ? `<span class="ms-2 text-red-800">其他時間有 ${m.total} 個${what}：${others}</span>` : ''}</p>${gapLine}</div>`;

  const empty = !m.groups.some((g) => g.count) && !m.groups.some((g) => g.cells.some((c) => c.chips.length));
  const emptyNote = empty ? `<p class="text-slate-700">${unit}沒有${m.filtered ? '符合的' : ''}${H.thing}。${[m.prevAt && jump(m.prevAt, '← 前一筆'), m.nextAt && jump(m.nextAt, '下一筆 →')].filter(Boolean).join('　')}</p>` : '';
  const hint = H.drag
    ? `<p class="text-sm text-slate-700" data-sched-hint>點時段＝修改；<b>拖到別的格子</b>＝換天${m.sameLabel ? `、換${esc(m.sameLabel)}` : ''}（按住 ⌥ Option／Ctrl 拖＝複製一份）${canAdd ? '；空白格的 <b>＋</b>＝在那天登記' : ''}。弄錯了按提示上的「↩ 復原」。</p>`
    : `<p class="text-sm text-slate-700" data-sched-hint>還有效的單（審核中、已完成、退回補正中）；點時段＝看那張單${canAdd ? '；空白格的 <b>＋</b>＝用那天申請' : ''}。</p>`;
  const hintMobile = H.drag
    ? `<p class="text-sm text-slate-700">點時段＝修改；<b>按住時段拖到別天</b>＝換天${canAdd ? '；<b>＋</b>＝在那天登記' : ''}。</p>`
    : `<p class="text-sm text-slate-700">點時段＝看那張單${canAdd ? '；<b>＋</b>＝用那天申請' : ''}。</p>`;
  const undated = m.undated ? `<p class="text-sm text-amber-800">⚠ ${m.undated} 筆沒有填日期，排班表上看不到：<button type="button" onclick="App.${H.view}('list')" class="font-bold underline">到 📋 清單${H.drag ? '補' : '看'}</button></p>` : '';

  /* ---- 一個時段 ---- */
  // 「23:00～隔天 07:00」窄的時候只在「～」後面換行（不要把「隔天」拆開）
  const timeHtml = (t) => t.split('～').map((p, i, all) => `<span class="whitespace-nowrap">${esc(p)}${i < all.length - 1 ? '～' : ''}</span>`).join('');
  const chipCls = (x) => (x.mark === 'block' ? 'border-red-500 bg-red-100 text-red-900' : x.mark === 'warn' || x.bad ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-blue-300 bg-blue-50 text-blue-900');
  // 一個月：格子窄，只放時間（班別等等在滑鼠停留的說明裡）
  const compact = span === 'month';
  const act = (x) => `onclick="App.${H.open}(${jsArg(x.id)})" onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); App.${H.open}(${jsArg(x.id)}); }"`;
  const dragAttrs = (x, ymd) => (H.drag ? `draggable="true" ondragstart="App.regSchedDragStart(event, ${jsArg(x.id)}, ${jsArg(ymd)})" ondragend="App.regSchedDragEnd()"` : '');
  const chip = (x, ymd, who = '', small = false) => `<div ${x.canEdit ? `role="button" tabindex="0" ${dragAttrs(x, ymd)} ${act(x)}` : ''}
      data-sched-chip="${esc(x.id)}" title="${esc(x.title)}${x.canEdit ? (H.drag ? '（點一下修改、拖到別的格子換）' : '（點一下看那張單）') : ''}"
      class="rounded-lg border-2 ${small ? 'px-1 py-0.5 text-xs' : 'px-2 py-1 text-sm'} font-semibold leading-snug select-none ${chipCls(x)} ${x.canEdit ? `${H.drag ? 'cursor-grab' : 'cursor-pointer'} hover:shadow focus:outline-none focus:ring-2 focus:ring-blue-700` : ''} ${x.cont || x.tag ? 'border-dashed' : ''}">
      ${who ? `<b class="me-1">${esc(who)}</b>` : ''}${x.icons ? `<span aria-label="${x.mark === 'warn' ? '提醒' : '不符合規則'}">${x.icons} </span>` : ''}<span class="tabular-nums">${timeHtml(x.text)}</span>${x.tag ? `<span class="ms-1 text-xs font-bold opacity-90 whitespace-nowrap">${esc(x.tag)}</span>` : ''}${x.note && !small ? `<span class="block text-xs font-normal opacity-90 truncate">${esc(x.note)}</span>` : ''}</div>`;
  const drop = (ymd, values) => (H.drag ? `data-sched-cell="${esc(ymd)}" data-group="${esc(values ? JSON.stringify(values) : '')}" ondragover="App.regSchedOver(event)" ondragleave="App.regSchedLeave(event)" ondrop="App.regSchedDrop(event)"` : `data-sched-cell="${esc(ymd)}"`);
  const addBtn = (ymd, g, always) => (canAdd ? `<button type="button" onclick="App.${H.add}(${jsArg(ymd)}, ${jsArg(g?.values ? JSON.stringify(g.values) : '')})"
      aria-label="在 ${esc(ymd)}${g && m.sameLabel ? `幫「${esc(g.label)}」` : ''}${H.verb}一筆" title="在這天${g && m.sameLabel ? `幫「${g.label}」` : ''}${H.verb}"
      class="w-full min-h-[28px] rounded-lg text-slate-500 hover:bg-blue-100 hover:text-blue-900 focus:opacity-100 ${always ? '' : 'opacity-0 group-hover:opacity-100'}">＋</button>` : '');

  /* ---- 電腦：表格 ---- */
  const gapTag = (d) => (d.gap ? `<span class="block text-xs font-extrabold ${d.today ? '' : 'text-amber-800'}" title="每天至少 ${d.gap.need} 筆，只有 ${d.gap.have} 筆">👥 缺 ${d.gap.need - d.gap.have}</span>` : '');
  const dayHead = (d) => `<th scope="col" class="px-2 py-1 text-center font-bold whitespace-nowrap ${d.today ? 'bg-blue-700 text-white' : d.gap ? 'bg-amber-100' : d.weekend ? 'text-red-800' : ''}">
      <span class="block tabular-nums">${esc(d.md)}</span><span class="block text-sm font-semibold">（${esc(d.wd)}）${d.today ? '今天' : ''}</span>${gapTag(d)}</th>`;
  const cellBg = (c, d) => (c.clash ? 'bg-red-50' : d.today ? 'bg-blue-50' : d.gap ? 'bg-amber-50' : d.weekend ? 'bg-slate-50' : '');
  const table = `
    <div class="hidden md:block overflow-x-auto rounded-2xl border-2 border-slate-200 bg-white" ${H.drag ? 'data-pointer-drag' : ''} data-keep-scroll="${kind}-sched">
      <table class="border-collapse text-left ${span === 'month' ? 'min-w-full' : 'w-full table-fixed min-w-[56rem]'}">
        <thead class="bg-slate-100 text-slate-800">
          <tr><th scope="col" class="sticky left-0 z-10 bg-slate-100 px-3 py-2 font-bold whitespace-nowrap ${span === 'month' ? '' : 'w-36'}">${esc(m.sameLabel || '時段')}</th>${m.days.map(dayHead).join('')}</tr>
        </thead>
        <tbody>
          ${m.groups.map((g) => `<tr class="border-t-2 border-slate-200">
            <th scope="row" class="sticky left-0 z-10 bg-white px-3 py-2 align-top font-bold border-e-2 border-slate-200 break-words">${esc(g.label)}${g.count ? `<span class="block text-xs font-semibold text-slate-600">${g.count} 筆</span>` : ''}</th>
            ${g.cells.map((c, i) => `<td ${drop(c.ymd, g.values)} class="group align-top p-1 border-s border-slate-200 ${span === 'month' ? 'min-w-[5.5rem]' : ''} ${cellBg(c, m.days[i])}">
              <div class="flex flex-col gap-1">${c.chips.map((x) => chip(x, c.ymd, '', compact)).join('')}${g.values && g.canAdd ? addBtn(c.ymd, g, !c.chips.length) : ''}</div></td>`).join('')}
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;

  /* ---- 手機：一天一張卡片 ---- */
  const byDay = m.days.map((d, i) => ({ d, chips: m.groups.flatMap((g) => g.cells[i].chips.map((x) => ({ x, who: m.sameLabel ? g.label : '' }))), clash: m.groups.some((g) => g.cells[i].clash) }));
  const one = m.groups.length === 1 ? m.groups[0] : null; // 只有一組（沒選「同一個」）：＋ 就是那一組
  const cards = `
    <ul class="md:hidden space-y-2">
      ${byDay.map(({ d, chips, clash }) => `<li ${drop(d.ymd, null)} class="rounded-2xl border-2 ${clash ? 'border-red-400 bg-red-50' : d.gap ? 'border-amber-400 bg-amber-50' : d.today ? 'border-blue-500 bg-white' : 'border-slate-200 bg-white'} p-2">
        <div class="flex items-center gap-2">
          <b class="flex-1 tabular-nums ${d.weekend ? 'text-red-800' : ''}">${esc(d.text)}${d.today ? ' <span class="rounded-lg bg-blue-700 px-2 text-sm text-white">今天</span>' : ''}${clash ? ' <span class="text-red-800">⚠ 重疊</span>' : ''}${d.gap ? ` <span class="text-amber-800">👥 缺 ${d.gap.need - d.gap.have}</span>` : ''}</b>
          ${canAdd ? `<button type="button" onclick="App.${H.add}(${jsArg(d.ymd)}, ${jsArg(one?.values ? JSON.stringify(one.values) : '')})" aria-label="在 ${esc(d.text)} ${H.verb}一筆" class="min-h-[40px] min-w-[40px] rounded-lg border-2 border-slate-300 font-bold">＋</button>` : ''}
        </div>
        ${chips.length ? `<div class="mt-1 flex flex-col gap-1">${chips.map(({ x, who }) => chip(x, d.ymd, who)).join('')}</div>` : `<p class="text-sm text-slate-500">沒有${H.thing}</p>`}
      </li>`).join('')}
    </ul>`;

  return `
    <div class="space-y-3" data-reg-schedule>
      ${nav}
      ${summary}
      ${undated}
      ${emptyNote}
      <div class="hidden md:block">${hint}</div><div class="md:hidden">${hintMobile}</div>
      ${m.groups.length ? table : ''}
      ${cards}
    </div>`;
}

/** 流程的單 → 排班表的列（申請人當「登記的人」；審核中、補正中的在時段後面標出來；🔒 看不到的單只有時間，不能點） */
const REC_TAG = { PENDING: '審核中', IN_PROGRESS: '審核中', RETURNED: '補正中' };
export const recordRows = (rows) => rows.map((r) => (r.busy
  ? { id: r.id, data: r.data, createdBy: '', createdByName: '', canEdit: false, tag: '🔒 已有人申請', status: r.status, busy: true }
  : { id: r.id, data: r.data, createdBy: r.applicantId, createdByName: r.applicantName, canEdit: true, issues: r.issues, tag: REC_TAG[r.status] || '', status: r.status }));

/**
 * 📋 紀錄選了一個有 ⏱️ 時間規則的流程：上面切換＋排班表
 * @param {{ workflow, rows, dayCounts? }} data records.schedule 回來的 @param {object} st at、span
 * @param {(row) => boolean} visible 篩選條件（我申請的、狀態、關鍵字…）
 * @param {{ ignored?: string[], me?: { id, name } }} [opt] ignored：排班表用不到的篩選條件（提醒一下到清單看）；me：自己那一列
 */
export function recordScheduleView(data, st, visible, { ignored = [], me = null } = {}) {
  const wf = data.workflow;
  const rows = recordRows(data.rows);
  const mine = rows.filter((r) => !r.busy);
  const n = mine.filter(visible).length;
  const busy = rows.length - mine.length;
  return `
    <div class="space-y-3" data-rec-schedule>
      <div class="flex flex-wrap items-center gap-2">
        ${regViewSwitch('grid', 'recView')}
        <p class="flex-1 min-w-[12rem] font-semibold text-slate-700">${esc(wf.icon || '')} ${esc(wf.name)}・還有效的單 ${n} 張${n !== mine.length ? `（共 ${mine.length}）` : ''}${busy ? `<span class="block text-sm font-normal">🔒 另外 ${busy} 張別人的單只看得到時間（哪天被申請走了）</span>` : ''}</p>
        ${wf.canApply ? `<button type="button" onclick="App.recSchedAdd('', '')" class="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">＋ 申請</button>` : ''}
      </div>
      ${ignored.length ? `<p class="text-sm text-slate-700">「${esc(ignored.join('、'))}」排班表不看，要用這些條件找請切到 <button type="button" onclick="App.recView('list')" class="font-bold underline">📋 清單</button></p>` : ''}
      ${scheduleView({ fields: wf.fields, conflict: wf.conflict, canAdd: wf.canApply }, rows, st, visible, { kind: 'rec', counts: data.dayCounts || null, me })}
    </div>`;
}
