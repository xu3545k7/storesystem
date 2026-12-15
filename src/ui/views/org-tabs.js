/**
 * 🏢 組織／🛡️ 權限：兩組後台頁面各自的上方分頁
 *   🏢 組織＝誰在哪裡（組織圖〔圖／清單＝單位與上限〕、人員清單）
 *   🛡️ 權限＝誰能做什麼、看得到什麼、做過什麼（功能權限、資料權限、操作紀錄）
 * 依權限顯示；目前的分頁標示出來；右邊可以直接跳到另一組
 */
import { esc } from '../../shared/html.js';

export const ORG_GROUPS = [
  { id: 'org', label: '🏢 組織', tabs: [
    { view: 'org', label: '🗺️ 組織圖', perm: ['unit.manage', 'permission.grant', 'delegation.manage'] },
    { view: 'access', label: '👥 人員清單', perm: ['user.manage'] },
  ] },
  { id: 'perm', label: '🛡️ 權限', tabs: [
    { view: 'permissions', label: '🔑 功能權限', perm: ['user.manage', 'unit.manage', 'access.manage'] },
    { view: 'data-access', label: '🔐 資料權限', perm: ['access.manage'] },
    { view: 'audit', label: '📜 操作紀錄', perm: ['audit.view'] },
  ] },
];
/** 全部分頁（不分組） */
export const ORG_TABS = ORG_GROUPS.flatMap((g) => g.tabs);

export function orgTabs(view, can) {
  const current = view === 'units' ? 'org' : view; // 「單位與上限」＝組織圖的清單模式
  const visible = ORG_GROUPS.map((g) => ({ ...g, tabs: g.tabs.filter((t) => t.perm.some(can)) })).filter((g) => g.tabs.length);
  const group = visible.find((g) => g.tabs.some((t) => t.view === current));
  if (!group) return '';
  const others = visible.filter((g) => g !== group);
  if (group.tabs.length < 2 && !others.length) return '';
  return `
    <nav aria-label="${esc(group.label.replace(/^\S+\s/, ''))}" class="flex flex-wrap items-center gap-2 mb-4 border-b-2 border-slate-200 pb-3">
      <span class="mr-1 font-extrabold text-slate-700">${esc(group.label)}</span>
      ${group.tabs.map((t) => `<button onclick="App.go('${t.view}')" aria-current="${t.view === current ? 'page' : 'false'}"
        class="min-h-[44px] px-3 rounded-xl border-2 font-bold ${t.view === current ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300 hover:bg-slate-100'}">${esc(t.label)}</button>`).join('')}
      ${others.map((g, k) => `<button onclick="App.go('${g.tabs[0].view}')" title="${esc(g.tabs.map((t) => t.label).join('、'))}"
        class="${k ? '' : 'ml-auto '}min-h-[44px] px-3 rounded-xl border-2 border-dashed border-blue-500 bg-white font-bold text-blue-800 hover:bg-blue-50">${esc(g.label)} ↗</button>`).join('')}
    </nav>`;
}

/**
 * 🗺️ 組織圖：圖／清單切換（清單＝📊 單位與上限：主管、上級單位、領用上限一覽）
 *   兩個是同一份資料；選過的模式記在這台裝置，下次點「組織圖」直接打開（App.orgMode）
 */
export function orgModeSwitch(view, can) {
  if (!can('unit.manage')) return '';
  const seg = (v, label) => `<button type="button" onclick="App.orgMode('${v}')" aria-pressed="${view === v}"
    class="min-h-[44px] px-4 font-bold ${view === v ? 'bg-slate-800 text-white' : 'bg-white hover:bg-slate-100'}">${label}</button>`;
  return `<div class="mb-3 inline-flex rounded-xl border-2 border-slate-800 overflow-hidden divide-x-2 divide-slate-800" role="group" aria-label="怎麼看">${seg('org', '🗺️ 圖')}${seg('units', '📋 清單（主管、上限）')}</div>`;
}
