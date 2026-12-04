/** 彈出面板：我的帳號、通知中心 */
import { titleLabel } from '../../domain/constants.js';
import { esc } from '../../shared/html.js';
import { relTime } from '../../shared/time.js';
import { PERMISSION_DEFS } from '../../domain/permissions.js';
import { UI } from '../components.js';

/** 通知設定區塊：提示音、桌面通知 */
function notifySettings({ sound, desktop }) {
  const desktopRow = {
    unsupported: '<span class="text-slate-600">此瀏覽器不支援系統通知</span>',
    granted: '<span class="flex items-center gap-2"><span class="font-semibold text-green-800">✓ 已開啟</span><button onclick="App.testNotify()" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-50">試試看</button></span>',
    denied: '<span class="text-slate-700">已被瀏覽器封鎖，請到瀏覽器的網站設定（網址列左邊的圖示）改成允許</span>',
    default: '<button onclick="App.enableDesktopNotify()" class="min-h-[44px] px-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">開啟</button>',
    insecure: '<span class="text-amber-900">現在的連線不是 <b>https</b>，瀏覽器不讓網頁跳通知。在伺服器那台電腦用 http://127.0.0.1 可以；手機、其他電腦要請系統管理員設定 https（說明在 docs/security.md）。</span>',
    'ios-install': '<span class="text-amber-900">iPhone／iPad：在 Safari 按「分享 → 加入主畫面」，再從主畫面的「行政管理」打開，就可以開啟（iOS 16.4 以上，而且要 https）。</span>',
  }[desktop] || '';
  return `
    <section>
      <h3 class="font-bold mb-2">🔔 通知設定</h3>
      <div class="rounded-xl border-2 border-slate-200 divide-y divide-slate-200">
        <div class="flex items-center justify-between gap-3 p-3">
          <span>提示音</span>
          <button onclick="App.toggleSound()" role="switch" aria-checked="${sound}"
            class="min-h-[44px] min-w-[72px] px-3 rounded-full font-bold border-2 ${sound ? 'bg-green-700 border-green-700 text-white' : 'bg-white border-slate-400 text-slate-700'}">${sound ? '開' : '關'}</button>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-3 p-3">
          <span>系統通知<span class="block text-sm text-slate-600">視窗在背景、切到別的程式時也跳出提醒（電腦、手機都可以）</span></span>
          ${desktopRow}
        </div>
      </div>
    </section>`;
}

/** 🛠️ 系統管理：不常用的系統設定，收在「我的帳號」裡（不佔上方選單）；有權限才看得到 */
export const SYSTEM_MENU = [
  { view: 'terms', label: '🔤 用詞設定', perm: 'settings.manage', desc: '改畫面上的叫法，例如「最低庫存」「剩餘可領」' },
  { view: 'audit', label: '📜 操作紀錄', perm: 'audit.view', desc: '誰在什麼時候做了什麼：登入、改人員、送出申請、進貨盤點…（出問題時查這裡）' },
  { view: 'trash', label: '🗑 已刪除的資料', perm: 'trash.manage', desc: '刪除後保留幾天（預設 3 天，之後自動永久刪除）；全部的已刪除資料在這裡恢復或永久刪除' },
];

export function accountMenu({ session, startable = [], notify }) {
  const { user, permissions } = session;
  const mine = PERMISSION_DEFS.filter((p) => permissions.includes(p.key));
  const system = SYSTEM_MENU.filter((i) => permissions.includes(i.perm));
  return `
    <div class="p-5 space-y-5">
      <div class="flex items-start gap-3">
        <span class="w-14 h-14 rounded-full bg-blue-900 text-white font-extrabold text-2xl flex items-center justify-center shrink-0" aria-hidden="true">${esc(user.avatar)}</span>
        <div class="flex-1 min-w-0">
          <h2 class="text-xl font-extrabold">${esc(user.name)}${titleLabel(user) ? ` <span class="font-semibold text-slate-700">${esc(titleLabel(user))}</span>` : ''}</h2>
          <div class="text-slate-600"><span class="font-mono">帳號：${esc(user.account)}</span>${user.unitName ? `・單位：${esc(user.unitName)}` : ''}</div>
          <div class="mt-1">${UI.rankBadge(user)}</div>
        </div>
        <button onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl shrink-0">✕</button>
      </div>
      <button type="button" onclick="App.jumpTo('account')" class="w-full min-h-[56px] rounded-xl border-2 border-blue-600 bg-white px-3 text-left font-bold text-blue-900 hover:bg-blue-50">
        👤 帳號設定與我的職權 <span class="block text-sm font-normal text-slate-600">改帳號、改密碼；看自己有哪些職權（${mine.length} 項權限${startable.length ? `、可以申請 ${startable.length} 種業務` : ''}）</span>
      </button>
      ${system.length ? `
      <section aria-labelledby="h-system">
        <h3 id="h-system" class="font-extrabold text-slate-700 mb-2">🛠️ 系統管理</h3>
        <div class="space-y-2">${system.map((i) => `
          <button type="button" onclick="App.navTo('${i.view}')" class="w-full min-h-[56px] rounded-xl border-2 border-slate-300 bg-white px-3 text-left font-bold hover:bg-slate-50">
            ${esc(i.label)} <span class="block text-sm font-normal text-slate-600">${esc(i.desc)}</span></button>`).join('')}</div>
      </section>` : ''}
      ${notify ? notifySettings(notify) : ''}
      <div class="flex flex-col gap-2">
        ${permissions.includes('system.reset') ? '<button onclick="App.resetData()" class="min-h-[48px] rounded-xl border-2 border-red-600 text-red-700 font-bold hover:bg-red-50">↺ 重置假資料</button>' : ''}
        ${user.role === 'admin' ? '' : '<button onclick="App.requestHelp()" class="min-h-[48px] rounded-xl border-2 border-blue-600 text-blue-800 font-bold hover:bg-blue-50">🙋 請系統管理員協助</button>'}
        <button onclick="App.logout()" class="min-h-[48px] rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold">登出</button>
      </div>
    </div>`;
}

export function notificationsPanel(list) {
  return `
    <div class="sticky top-0 bg-white border-b-2 border-slate-200 px-5 py-4 flex items-center gap-3">
      <h2 class="flex-1 text-xl font-extrabold">🔔 通知中心</h2>
      ${list.some((n) => !n.read) ? '<button onclick="App.markAllRead()" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">全部已讀</button>' : ''}
      <button onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl">✕</button>
    </div>
    <ul class="p-3 space-y-2">
      ${list.length ? list.map((n) => `
        <li>
          <button onclick="App.openNotification('${esc(n.id)}', '${esc(n.recordId || '')}', '${esc(n.link?.view || '')}', '${esc(n.link?.warehouseId || '')}')"
            class="w-full text-left min-h-[56px] rounded-xl border-2 p-3 flex gap-3 items-start ${n.read ? 'border-slate-200 bg-white text-slate-700' : 'border-blue-500 bg-blue-50 text-slate-900'}">
            <span class="mt-2 w-3 h-3 rounded-full shrink-0 ${n.read ? 'bg-transparent' : 'bg-red-600'}" aria-hidden="true"></span>
            <span class="flex-1 min-w-0">
              <span class="block ${n.read ? '' : 'font-bold'} break-words">${esc(n.text)}</span>
              <span class="block text-sm text-slate-600 mt-0.5">${esc(relTime(n.time))}${n.read ? '' : '・未讀'}</span>
            </span>
          </button>
        </li>`).join('') : '<li class="p-8 text-center text-slate-600 text-lg">目前沒有通知</li>'}
    </ul>`;
}
