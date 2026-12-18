/**
 * 🗓️ 排班表：有開 ⏱️ 時間規則的登記表（值班、會議室、公務車…）、流程（請假、借用…），用「誰（同一個）× 哪一天」的表直接看衝突
 *   橫的一列＝「同一個」（例如值班人員、會議室）；直的一欄＝一天；格子裡是那天的時段
 *   📏 不符合規則的（後端算好的 issues）：擋下來的規則標紅、只提醒的標黃；👥 每天至少幾筆不夠的日子標「缺」
 *   登記表：跟清單是同一份資料，點時段＝修改、拖到別的格子＝換天／換人（後端照樣檢查規則）；流程：點時段＝看那張單
 *
 * 日期都用 UTC 的毫秒算（跟 conflicts.js 的 spanOf 一樣，只拿來比大小、排位置，不會有時區問題）
 */
import { conflictOn, spanOf, spanText, rulesOf, SAME_EXTRA, RULE_TYPES } from './conflicts.js';
import { coverGaps } from './time-rules.js';
import { fieldText } from './item-lines.js';

export const DAY = 86_400_000;
const WEEK = '日一二三四五六';
const str = (v) => String(v ?? '').trim();
const pad = (n) => String(n).padStart(2, '0');

/** '2026-12-23' → 毫秒（UTC）；格式不對 → null */
export const ymdMs = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(s));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
export const msYmd = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (s, n) => msYmd(ymdMs(s) + n * DAY);
const md = (ms) => { const d = new Date(ms); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
const hm = (ms) => { const d = new Date(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
/** 12/23（三） */
export const dayText = (ms) => `${md(ms)}（${WEEK[new Date(ms).getUTCDay()]}）`;

export const SCHED_SPANS = { week: '週', month: '月' };

/**
 * 要看的那一段：週（星期一開始，7 天）／月（1 號到月底）
 * @param {'week'|'month'} span @param {string} at 那段時間裡的任何一天（YYYY-MM-DD）
 */
export function schedRange(span, at) {
  const t = ymdMs(at) ?? ymdMs(msYmd(Date.now()));
  const d = new Date(t);
  if (span === 'month') {
    const from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    const to = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    return { from, days: Math.round((to - from) / DAY), title: `${d.getUTCFullYear()} 年 ${d.getUTCMonth() + 1} 月` };
  }
  const from = t - ((d.getUTCDay() + 6) % 7) * DAY; // 星期一
  return { from, days: 7, title: `${dayText(from)}～${dayText(from + 6 * DAY)}` };
}

/** ← → 移一段：週＝7 天、月＝下個月 1 號 */
export function schedStep(span, at, dir) {
  if (span !== 'month') return addDays(at, 7 * dir);
  const d = new Date(ymdMs(at) ?? Date.now());
  return msYmd(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + dir, 1));
}

/** 時間設定用到的欄位（不放在時段旁邊的小字） */
const timeKeys = (c) => [c.date, c.end_date, c.start, c.end, ...(c.same || [])].filter(Boolean);

/**
 * 排班表要畫的東西
 * @param {object} reg 登記表（fields、conflict）；流程的排班表也用這個樣子（同一個可以是 @applicant 申請人）
 * @param {object[]} rows 全部看得到的列（data、createdBy、createdByName、canEdit、issues、tag）
 *   issues：📏 不符合規則（後端 ruleIssues 算好的）；tag：時段後面的小字（流程的「審核中」）
 * @param {{ from: number, days: number, today?: string, visible?: (row) => boolean, counts?: object|null, who?: string }} opt
 *   visible：搜尋、篩選後看得到的（只畫這些；沒給＝全部）；counts：👥 後端算好的每天幾筆；who：「登記」「申請人」
 *   me：{ id, name } 自己（「同一個」是人的時候：自己那一列一定有，＋ 只在自己那一列）
 * @returns {{ days, groups, issues, before, after, total, undated, nextAt, prevAt, sameLabel, filtered, gaps, onlyOverlap }}
 *   groups：[{ key, label, values, canAdd, count, cells: [{ ymd, clash, chips: [...] }] }]（canAdd：這一列可以按 ＋）
 *   issues：這段時間裡不符合規則的 [{ type, mode, icon, text, rows: [{ id, text, canEdit }] }]；before／after：前後最近一個的日期（跳過去用）
 *   gaps：👥 這段時間裡不夠的日子 [{ ymd, text, have, need }]（今天以前的不算）
 */
export function scheduleModel(reg, rows = [], { from, days, today = '', visible = null, counts = null, who = '登記', me = null } = {}) {
  const c = reg.conflict || {};
  if (!conflictOn(c)) return null;
  const fields = reg.fields || [];
  const to = from + days * DAY;
  const same = c.same || [];
  const fieldOf = (k) => fields.find((f) => f.key === k);
  const labelOf = (k) => SAME_EXTRA[k] || fieldOf(k)?.label || k;
  const person = (k) => k === '@by' || k === '@applicant';
  const rawOf = (r, k) => (person(k) ? r.createdBy : SAME_EXTRA[k] ? '' : r.data?.[k]);
  const textOf = (r, k) => (person(k) ? r.createdByName || '' : fieldText(fieldOf(k), r.data?.[k]));
  const shown = (r) => !visible || visible(r);
  const filtered = !!visible && rows.some((r) => !visible(r));
  // 時段旁邊的小字：第一個不是時間設定用到的短欄位（例如「班別」；沒選「同一個」時通常是值班人員）
  const used = timeKeys(c);
  const noteField = fields.find((f) => ['select', 'person', 'text', 'unit'].includes(f.type) && !used.includes(f.key));

  const groups = new Map();
  const group = (key, label, values, order = 1000) => {
    if (!groups.has(key)) groups.set(key, { key, label, values, order, items: [] });
    return groups.get(key);
  };
  // 「同一個」只有一個下拉選單（例如會議室）：每個選項都列出來（空的也能點 ＋ 登記、拖過去）
  const one = same.length === 1 ? fieldOf(same[0]) : null;
  if (one?.type === 'select' && !filtered) (one.options || []).forEach((o, i) => group(JSON.stringify([str(o).toLowerCase()]), str(o), { [one.key]: str(o) }, i));
  if (!same.length) group('[]', '全部', {}, 0);
  // 「同一個」是人（申請人、登記的人）：自己那一列一定有、排最上面；＋ 只在自己那一列（在別人那一列按 ＋ 也是用自己的名字）
  const personKeys = same.filter(person);
  if (me?.id && same.length === 1 && personKeys.length) group(JSON.stringify([str(me.id).toLowerCase()]), me.name || '我', { [same[0]]: me.id }, 500);
  const addable = (values) => !me?.id || personKeys.every((k) => str(values?.[k]).toLowerCase() === str(me.id).toLowerCase());

  let undated = 0;
  const spanById = new Map();
  rows.forEach((r) => {
    const s = spanOf(c, r.data || {});
    if (!s) { if (shown(r)) undated++; return; }
    const raw = same.map((k) => str(rawOf(r, k)));
    const blank = same.filter((k, i) => !raw[i]);
    const g = blank.length
      ? group('?', `（沒填${blank.map(labelOf).join('、')}）`, null, 9999)
      : group(JSON.stringify(raw.map((v) => v.toLowerCase())), same.length ? same.map((k) => textOf(r, k) || '？').join('・') : '全部', Object.fromEntries(same.map((k, i) => [k, raw[i]])));
    const x = { row: r, from: s.from, to: s.to, bad: s.bad || '' };
    g.items.push(x);
    if (!x.bad) spanById.set(r.id, x);
  });

  // 📏 不符合規則：後端算好放在每一列（同一個問題在好幾列都有，用 key 去掉重複）
  const all = new Map();
  rows.forEach((r) => (r.issues || []).forEach((i) => { if (!all.has(i.key)) all.set(i.key, i); }));
  const issueList = [...all.values()].map((i) => {
    const xs = (i.ids || []).map((id) => spanById.get(id)).filter(Boolean);
    return { ...i, a: xs.length ? Math.min(...xs.map((x) => x.from)) : i.from, b: xs.length ? Math.max(...xs.map((x) => x.to)) : i.from + 1, xs };
  }).sort((p, q) => p.a - q.a);
  const inRange = issueList.filter((i) => i.a < to && i.b > from);
  const before = [...issueList].reverse().find((i) => i.b <= from);
  const after = issueList.find((i) => i.a >= to);
  const rules = rulesOf(c);
  const onlyOverlap = rules.length === 1 && rules[0].type === 'overlap';

  // 👥 每天至少幾筆
  const gapMap = coverGaps(c, rows, { from, days, counts });
  const todayMs = ymdMs(today);
  const dayList = Array.from({ length: days }, (_, i) => {
    const ms = from + i * DAY;
    const wd = new Date(ms).getUTCDay();
    const gap = todayMs !== null && ms < todayMs ? null : gapMap.get(ms) || null;
    return { ms, ymd: msYmd(ms), text: dayText(ms), md: md(ms), wd: WEEK[wd], weekend: wd === 0 || wd === 6, today: msYmd(ms) === today, gap };
  });

  /** 一個時段在某一天的樣子 */
  const chip = (g, x, d) => {
    const r = x.row;
    const dEnd = d.ms + DAY;
    const startsHere = x.from >= d.ms;
    let text;
    if (x.bad) text = '⚠ 時間填錯';
    else if (!c.start) { // 整天（可能好幾天）
      const last = x.to - DAY;
      text = startsHere ? (last > x.from ? `整天～${md(last)}` : '整天') : '↪ 續';
    } else if (!startsHere) text = x.to >= dEnd ? '↪ 整天' : `↪ ～${hm(x.to)}`;
    else if (x.to - x.from <= 60_000 && !c.end) text = hm(x.from); // 只有開始時間
    else if (x.to <= dEnd) text = `${hm(x.from)}～${x.to === dEnd ? '24:00' : hm(x.to)}`;
    else {
      const n = Math.floor((x.to - d.ms) / DAY);
      text = `${hm(x.from)}～${n === 1 ? '隔天 ' : `${md(d.ms + n * DAY)} `}${hm(x.to)}`;
    }
    const note = noteField ? fieldText(noteField, r.data?.[noteField.key]) : '';
    const iss = [...new Map((r.issues || []).map((i) => [i.key, i])).values()];
    const mark = iss.some((i) => i.mode !== 'warn') ? 'block' : iss.length ? 'warn' : '';
    return {
      id: r.id, text, note, tag: r.tag || '', cont: !startsHere, bad: !!x.bad, mark, clash: iss.some((i) => i.type === 'overlap'),
      icons: [...new Set(iss.map((i) => RULE_TYPES[i.type]?.icon || '⚠'))].join(''), canEdit: r.canEdit !== false,
      title: [same.length ? g.label : '', spanText(c, r.data), note, r.tag, x.bad ? `⚠ ${x.bad}` : '', ...iss.map((i) => i.text), r.createdByName ? `${who}：${r.createdByName}` : ''].filter(Boolean).join('｜'),
    };
  };

  const near = 31 * DAY; // 前後一個月內有排的人才列出來（很久以前的人不要一直掛著）
  const out = [...groups.values()]
    .map((g) => {
      const vis = g.items.filter((x) => shown(x.row));
      const inR = vis.filter((x) => x.from < to && x.to > from);
      const cells = dayList.map((d) => {
        const dEnd = d.ms + DAY;
        const here = inR.filter((x) => (x.bad ? x.from >= d.ms && x.from < dEnd : x.from < dEnd && x.to > d.ms)).sort((a, b) => a.from - b.from);
        const chips = here.map((x) => chip(g, x, d));
        return { ymd: d.ymd, chips, clash: g.key !== '?' && chips.some((x) => x.clash) };
      });
      const keep = inR.length || (!filtered && (g.order < 1000 || vis.some((x) => x.from < to + near && x.to > from - near)));
      return keep ? { key: g.key, label: g.label, values: g.values, canAdd: !!g.values && addable(g.values), order: g.order, count: inR.filter((x) => !x.bad).length, cells } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'zh-Hant'));

  const items = [...groups.values()].flatMap((g) => g.items).filter((x) => shown(x.row));
  const nextAt = items.filter((x) => x.from >= to).sort((a, b) => a.from - b.from)[0];
  const prevAt = items.filter((x) => x.to <= from).sort((a, b) => b.to - a.to)[0];
  return {
    days: dayList,
    groups: out,
    sameLabel: same.length ? same.map(labelOf).join('＋') : '',
    issues: inRange.map((i) => ({ type: i.type, mode: i.mode, icon: RULE_TYPES[i.type]?.icon || '⚠', text: i.text, rows: i.xs.map((x) => ({ id: x.row.id, text: spanText(c, x.row.data), canEdit: x.row.canEdit !== false })) })),
    before: before ? msYmd(before.a) : '',
    after: after ? msYmd(after.a) : '',
    total: issueList.length,
    gaps: dayList.filter((d) => d.gap).map((d) => ({ ymd: d.ymd, text: d.text, ...d.gap })),
    onlyOverlap,
    undated,
    nextAt: nextAt ? msYmd(nextAt.from) : '',
    prevAt: prevAt ? msYmd(prevAt.from) : '',
    filtered,
  };
}

/**
 * 拖到別的格子：要改哪些欄位（日期照天數差移、結束日期一起移；換到別的「同一個」就改那些欄位）
 * @param {object} reg @param {object} row 拖的那一列
 * @param {string} fromYmd 從哪一天拖（拖的是第二天的「↪ 續」也照差幾天算）
 * @param {string} toYmd 放到哪一天 @param {object|null} values 放到哪一組（null＝同一組，例如手機只換天）
 * @returns {{ set?: object, error?: string, text?: string }} set：要改的欄位；沒有要改的 → set 為 {}
 */
export function moveSet(reg, row, fromYmd, toYmd, values = null) {
  const c = reg.conflict || {};
  const set = {};
  const delta = Math.round(((ymdMs(toYmd) ?? 0) - (ymdMs(fromYmd) ?? 0)) / DAY);
  const changes = [];
  if (delta) {
    const d0 = row.data?.[c.date];
    if (ymdMs(d0) === null) return { error: '這一筆沒有日期' };
    set[c.date] = addDays(d0, delta);
    if (c.end_date && ymdMs(row.data?.[c.end_date]) !== null) set[c.end_date] = addDays(row.data[c.end_date], delta);
    changes.push(`${dayText(ymdMs(d0))} → ${dayText(ymdMs(set[c.date]))}`);
  }
  if (values) {
    for (const k of c.same || []) {
      const want = str(values[k]);
      const now = k === '@by' ? str(row.createdBy) : str(row.data?.[k]);
      if (want.toLowerCase() === now.toLowerCase()) continue;
      if (SAME_EXTRA[k]) return { error: `「${SAME_EXTRA[k]}」不能用拖的換（是誰登記的就是誰）` };
      set[k] = want;
      const f = (reg.fields || []).find((x) => x.key === k);
      changes.push(`${f?.label || k}：${fieldText(f, now) || '（空白）'} → ${fieldText(f, want)}`);
    }
  }
  return { set, text: changes.join('、') };
}
