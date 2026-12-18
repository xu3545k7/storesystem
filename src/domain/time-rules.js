/**
 * 📏 時間規則（拘束）的檢查：新的一筆照規則檢查（checkRules）、整份資料裡不符合的（ruleIssues，排班表、清單標出來）
 *   規則的設定、說明見 conflicts.js（RULE_TYPES、cleanRules、ruleText）
 *   前後端共用；🔗 跟別的表比的時候，別的表的時段由呼叫的地方給（cross(rule) → { label, rows }）
 *
 * 時間都用 UTC 的毫秒算（跟 spanOf 一樣，只拿來比大小）
 */
import { conflictOn, spanOf, spanText, conflictMessage, rulesOf, sameOf, SAME_EXTRA, RULE_PERIODS } from './conflicts.js';
import { fieldText } from './item-lines.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const WEEK = '日一二三四五六';
const dayStart = (ms) => ms - (((ms % DAY) + DAY) % DAY);
const dayText = (ms) => { const d = new Date(ms); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${WEEK[d.getUTCDay()]}）`; };
const hoursText = (ms) => { const h = ms / HOUR; return Number.isInteger(h) ? String(h) : h.toFixed(1); };

/** 那一筆開始的時間落在哪一段（每天／每週（星期一開始）／每月） */
export function periodOf(per, ms) {
  const d = new Date(ms);
  if (per === 'day') { const f = dayStart(ms); return { from: f, to: f + DAY }; }
  if (per === 'month') return { from: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), to: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) };
  const f = dayStart(ms) - ((d.getUTCDay() + 6) % 7) * DAY;
  return { from: f, to: f + 7 * DAY };
}
/** 「12/16（三）」「12/14（一）～12/20（日）這週」「12 月」 */
export const periodText = (per, p) => (per === 'day' ? dayText(p.from) : per === 'month' ? `${new Date(p.from).getUTCMonth() + 1} 月` : `${dayText(p.from)}～${dayText(p.to - DAY)} 這週`);

/** 「同一個」是誰（訊息用）：「陳美玲」「A 會議室・王小明」；names：@applicant／@by 的名字 */
export const sameText = (c, fields, data, names = {}) => (c.same || [])
  .map((k) => (SAME_EXTRA[k] ? names[k] || '' : fieldText(fields.find((f) => f.key === k), data?.[k]))).filter(Boolean).join('・');
/** 🔗 跟別的表比的時候用的名字（「同一個」的第一個，小寫）；沒有「同一個」＝''（跟全部比） */
export const personOf = (c, fields, data, names = {}) => {
  const k = (c.same || [])[0];
  if (!k) return '';
  return String(SAME_EXTRA[k] ? names[k] || '' : fieldText(fields.find((f) => f.key === k), data?.[k]) || '').trim().toLowerCase();
};

/** 一筆算哪幾天（連續幾天、每天幾筆用）：有時間、沒有結束日期＝開始那天（夜班算開始那天）；其他＝每一天 */
export function daysOf(c, s) {
  if (c.start && !c.end_date) return [dayStart(s.from)];
  const out = [];
  for (let d = dayStart(s.from); d < s.to && out.length < 400; d += DAY) out.push(d);
  return out;
}

/** 這段時間裡，同時最多幾筆（不含自己） */
function peak(spans, me) {
  const ev = [];
  spans.forEach((s) => { ev.push([Math.max(s.from, me.from), 1], [Math.min(s.to, me.to), -1]); });
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let n = 0;
  let max = 0;
  ev.forEach(([, d]) => { n += d; max = Math.max(max, n); });
  return max;
}

/**
 * 新的一筆（或改過的）照規則檢查
 * @param {object} c 設定 @param {object} data 這一筆
 * @param {{ id, data, who?, names? }[]} others 已經有的（自己要先排除）
 * @param {object} who 這一筆的 @applicant／@by（id，比「同一個」用）
 * @param {{ fields?, names?, cross?: (rule) => ({ label, rows: { name, who?, from, to, text, where? }[] }|null), nameOf?: (o) => string, allow?: Set<string> }} ctx
 *   names：這一筆的 @applicant／@by 名字（訊息、🔗 比名字用）；allow：時間重疊時不算的列（↩ 復原）
 * @returns {{ bad?: string, block: { id, type, text, hits }[], warn: { id, type, text, hits }[] }}
 */
export function checkRules(c, data, others = [], who = {}, { fields = [], names = {}, cross = () => null, nameOf = () => '', allow = null } = {}) {
  const out = { block: [], warn: [] };
  if (!conflictOn(c)) return out;
  const me = spanOf(c, data);
  if (!me) return out;
  if (me.bad) return { ...out, bad: me.bad };
  const key = sameOf(c, data, who);
  const keyed = !key.some((v) => v === '');
  const group = keyed ? others.map((o) => ({ o, s: spanOf(c, o.data) })).filter((x) => x.s && !x.s.bad && sameOf(c, x.o.data, x.o.who).every((v, i) => v === key[i])) : [];
  const label = sameText(c, fields, data, names);
  const pre = label ? `${label} ` : '';
  const push = (rule, text, hits = []) => (rule.mode === 'warn' ? out.warn : out.block).push({ id: rule.id, type: rule.type, text, hits });
  rulesOf(c).forEach((rule) => {
    const n = Number(rule.n) || 1;
    if (rule.type === 'overlap' && keyed) {
      const ov = group.filter((x) => x.s.from < me.to && me.from < x.s.to && !allow?.has(x.o.id)).sort((a, b) => a.s.from - b.s.from);
      if (ov.length && peak(ov.map((x) => x.s), me) + 1 > n) {
        const hits = ov.map((x) => x.o);
        push(rule, n === 1 ? conflictMessage(c, fields, hits.slice(0, 5), { total: hits.length, nameOf })
          : `⏱️ 同一時間最多 ${n} 筆：${pre}這段時間已經有 ${hits.length} 筆（${hits.slice(0, 3).map((o) => spanText(c, o.data)).join('；')}${hits.length > 3 ? '…' : ''}）。請換個時間`, hits);
      }
    } else if ((rule.type === 'count' || rule.type === 'hours') && keyed) {
      const per = rule.per || 'week';
      const p = periodOf(per, me.from);
      const inP = group.filter((x) => x.s.from >= p.from && x.s.from < p.to);
      if (rule.type === 'count' && inP.length + 1 > n) push(rule, `🔢 ${pre}${RULE_PERIODS[per]}最多 ${n} 筆：${periodText(per, p)}已經有 ${inP.length} 筆`, inP.map((x) => x.o));
      if (rule.type === 'hours') {
        const used = inP.reduce((sum, x) => sum + (x.s.to - x.s.from), 0);
        const mine = me.to - me.from;
        if (used + mine > n * HOUR) push(rule, `⏳ ${pre}${RULE_PERIODS[per]}最多 ${n} 小時：${periodText(per, p)}已經 ${hoursText(used)} 小時，加上這筆 ${hoursText(mine)} 小時＝${hoursText(used + mine)} 小時`, inP.map((x) => x.o));
      }
    } else if (rule.type === 'rest' && keyed) {
      const near = group.map((x) => ({ x, gap: Math.max(x.s.from - me.to, me.from - x.s.to) })).filter((y) => y.gap >= 0 && y.gap < n * HOUR).sort((a, b) => a.gap - b.gap);
      if (near.length) push(rule, `😴 ${pre}兩筆之間至少要隔 ${n} 小時：跟 ${spanText(c, near[0].x.o.data)} 只隔 ${hoursText(near[0].gap)} 小時`, near.map((y) => y.x.o));
    } else if (rule.type === 'streak' && keyed) {
      const days = new Set(group.flatMap((x) => daysOf(c, x.s)));
      const mine = daysOf(c, me);
      mine.forEach((d) => days.add(d));
      let a = mine[0];
      while (days.has(a - DAY)) a -= DAY;
      let b = mine[mine.length - 1];
      while (days.has(b + DAY)) b += DAY;
      const len = Math.round((b - a) / DAY) + 1;
      if (len > n) push(rule, `📆 ${pre}最多連續 ${n} 天：這樣會從 ${dayText(a)} 連續到 ${dayText(b)}，共 ${len} 天`);
    } else if (rule.type === 'cross') {
      const src = cross(rule);
      if (!src) return;
      const name = personOf(c, fields, data, names);
      const hit = src.rows.filter((o) => (!name || !o.name || o.name === name) && o.from < me.to && me.from < o.to).sort((x, y) => x.from - y.from);
      if (hit.length) push(rule, `🔗 跟「${src.label}」撞：${hit.slice(0, 3).map((o) => `${o.who ? `${o.who} ` : ''}${o.text}${o.where ? `（${o.where}）` : ''}`).join('；')}${hit.length > 3 ? ` 等 ${hit.length} 筆` : ''}`);
    }
  });
  return out;
}

/**
 * 整份資料裡不符合規則的（排班表、清單標出來）
 * @param {{ id, data, who?, names? }[]} rows 全部（看不到的也要給，才算得準）
 * @returns {Map<string, { key, type, mode, text, from, ids }[]>} 每一筆有哪些問題（同一個問題的 key 一樣，畫面用來去掉重複）
 *   「每天至少幾筆」不在這裡（看 coverGaps）
 */
export function ruleIssues(c, rows = [], { fields = [], cross = () => null } = {}) {
  const out = new Map();
  if (!conflictOn(c)) return out;
  const add = (issue) => issue.ids.forEach((id) => { if (!out.has(id)) out.set(id, []); out.get(id).push(issue); });
  const groups = new Map();
  const items = [];
  rows.forEach((r) => {
    const s = spanOf(c, r.data || {});
    if (!s || s.bad) return;
    const x = { r, ...s, label: sameText(c, fields, r.data, r.names || {}) };
    items.push(x);
    const k = sameOf(c, r.data, r.who || {});
    if (k.some((v) => v === '')) return;
    const g = JSON.stringify(k);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(x);
  });
  const pre = (x) => (x.label ? `${x.label}：` : '');
  rulesOf(c).forEach((rule) => {
    const n = Number(rule.n) || 1;
    const mode = rule.mode === 'warn' ? 'warn' : 'block';
    const mk = (key, text, from, list) => add({ key: `${rule.id}:${key}`, type: rule.type, mode, text, from, ids: [...new Set(list.map((x) => x.r.id))] });
    groups.forEach((list0) => {
      const list = [...list0].sort((a, b) => a.from - b.from);
      if (rule.type === 'overlap') {
        if (n === 1) {
          // 兩兩：後面的開始比前面的結束早
          for (let i = 0; i < list.length; i++) {
            for (let j = i + 1; j < list.length && list[j].from < list[i].to; j++) {
              mk(`${list[i].r.id}|${list[j].r.id}`, `⏱️ ${pre(list[i])}${spanText(c, list[i].r.data)} 跟 ${spanText(c, list[j].r.data)} 重疊`, list[j].from, [list[i], list[j]]);
            }
          }
        } else {
          // 同時超過 n 筆：掃過去，超過的那一刻在場的都標
          const ev = list.flatMap((x) => [[x.from, 1, x], [x.to, -1, x]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
          const live = new Set();
          ev.forEach(([t, d, x]) => {
            if (d < 0) { live.delete(x); return; }
            live.add(x);
            if (live.size > n) mk(`${[...live].map((y) => y.r.id).sort().join('|')}`, `⏱️ ${pre(x)}同一時間 ${live.size} 筆（最多 ${n} 筆）：${dayText(t)}`, t, [...live]);
          });
        }
      } else if (rule.type === 'count' || rule.type === 'hours') {
        const per = rule.per || 'week';
        const buckets = new Map();
        list.forEach((x) => { const p = periodOf(per, x.from); if (!buckets.has(p.from)) buckets.set(p.from, { p, xs: [] }); buckets.get(p.from).xs.push(x); });
        buckets.forEach(({ p, xs }) => {
          if (rule.type === 'count' && xs.length > n) mk(p.from, `🔢 ${pre(xs[0])}${periodText(per, p)} ${xs.length} 筆（${RULE_PERIODS[per]}最多 ${n} 筆）`, p.from, xs);
          if (rule.type === 'hours') {
            const sum = xs.reduce((s, x) => s + (x.to - x.from), 0);
            if (sum > n * HOUR) mk(p.from, `⏳ ${pre(xs[0])}${periodText(per, p)} ${hoursText(sum)} 小時（${RULE_PERIODS[per]}最多 ${n} 小時）`, p.from, xs);
          }
        });
      } else if (rule.type === 'rest') {
        for (let i = 0; i + 1 < list.length; i++) {
          const gap = list[i + 1].from - list[i].to;
          if (gap >= 0 && gap < n * HOUR) mk(`${list[i].r.id}|${list[i + 1].r.id}`, `😴 ${pre(list[i])}${spanText(c, list[i].r.data)} 到 ${spanText(c, list[i + 1].r.data)} 只隔 ${hoursText(gap)} 小時（至少 ${n} 小時）`, list[i + 1].from, [list[i], list[i + 1]]);
        }
      } else if (rule.type === 'streak') {
        const byDay = new Map();
        list.forEach((x) => daysOf(c, x).forEach((d) => { if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(x); }));
        const days = [...byDay.keys()].sort((a, b) => a - b);
        let i = 0;
        while (i < days.length) {
          let j = i;
          while (j + 1 < days.length && days[j + 1] === days[j] + DAY) j++;
          const len = j - i + 1;
          if (len > n) mk(days[i], `📆 ${pre(byDay.get(days[i])[0])}${dayText(days[i])}～${dayText(days[j])} 連續 ${len} 天（最多 ${n} 天）`, days[i], days.slice(i, j + 1).flatMap((d) => byDay.get(d)));
          i = j + 1;
        }
      }
    });
    if (rule.type === 'cross') {
      const src = cross(rule);
      if (!src) return;
      items.forEach((x) => {
        const name = personOf(c, fields, x.r.data, x.r.names || {});
        const hit = src.rows.filter((o) => (!name || !o.name || o.name === name) && o.from < x.to && x.from < o.to);
        if (hit.length) mk(x.r.id, `🔗 ${pre(x)}${spanText(c, x.r.data)} 跟「${src.label}」撞：${hit.slice(0, 2).map((o) => `${o.who ? `${o.who} ` : ''}${o.text}`).join('；')}${hit.length > 2 ? ` 等 ${hit.length} 筆` : ''}`, Math.max(x.from, hit[0].from), [x]);
      });
    }
  });
  return out;
}

/** 👥 每天幾筆（{ 'YYYY-MM-DD': n }）：後端用全部的算好給排班表（看不到別人的單也算得準）；沒有「每天至少幾筆」＝null */
export function dayCounts(c, rows = []) {
  if (!conflictOn(c) || !rulesOf(c).some((r) => r.type === 'cover')) return null;
  const out = {};
  rows.forEach((r) => {
    const s = spanOf(c, r.data || {});
    if (s && !s.bad) daysOf(c, s).forEach((d) => { const k = new Date(d).toISOString().slice(0, 10); out[k] = (out[k] || 0) + 1; });
  });
  return out;
}

/**
 * 👥 每天至少幾筆：這段時間裡每一天差幾筆（排班表標「缺人」）
 * @param {{ from: number, days: number, counts?: object|null }} opt counts：後端算好的 dayCounts（有給就不用 rows 算）
 * @returns {Map<number, { have: number, need: number }>} 只有不夠的那幾天（key：那天 00:00 的毫秒）
 */
export function coverGaps(c, rows = [], { from, days, counts = null }) {
  const out = new Map();
  if (!conflictOn(c)) return out;
  const rules = rulesOf(c).filter((r) => r.type === 'cover');
  if (!rules.length) return out;
  const count = new Map();
  if (counts) Object.entries(counts).forEach(([k, n]) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k); if (m) count.set(Date.UTC(+m[1], +m[2] - 1, +m[3]), Number(n) || 0); });
  else {
    rows.forEach((r) => {
      const s = spanOf(c, r.data || {});
      if (s && !s.bad) daysOf(c, s).forEach((d) => count.set(d, (count.get(d) || 0) + 1));
    });
  }
  for (let i = 0; i < days; i++) {
    const d = from + i * DAY;
    const wd = new Date(d).getUTCDay();
    const need = Math.max(0, ...rules.filter((r) => r.days !== 'weekday' || (wd >= 1 && wd <= 5)).map((r) => Number(r.n) || 1));
    const have = count.get(d) || 0;
    if (need && have < need) out.set(d, { have, need });
  }
  return out;
}
