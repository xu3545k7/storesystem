/**
 * 🖥️ 系統開關（需 server.manage）：開機自動開啟、從網頁關閉或重新啟動整個系統
 *   系統在背景執行：關掉啟動視窗不會停，要停只能從這裡（或到架系統的電腦用工作管理員）
 */
import { esc } from '../../shared/html.js';
import { fmtTime } from '../../shared/time.js';
import { onOffSwitch } from './workflow-editor.js';
import { fold } from './page-help.js';
import { jumpLink } from './links.js';

const BOX = 'bg-white rounded-2xl border-2 border-slate-200 p-4';
const BTN = 'min-h-[48px] px-4 rounded-xl border-2 font-bold';
const WHERE = { windows: 'Windows 的「啟動」資料夾', mac: 'Mac 的「登入項目」（LaunchAgents）', linux: '「自動啟動」資料夾' };

/** 🔒 https（server/https/ 有憑證才有）：手機用的網址、憑證到期日、下載根憑證 */
function httpsRow(h, port) {
  if (!h) {
    return `<span class="text-slate-700">沒有開：手機收不到跳出的通知。</span>
      ${fold('server-https-how', '<span class="text-sm font-semibold">📖 怎麼開（一次就好）</span>', `
        <ol class="list-decimal pl-6 space-y-1 text-sm text-slate-700">
          <li>在<b>架系統的這台電腦</b>雙擊程式資料夾裡的 <b class="font-mono">https.command</b>（Windows：<span class="font-mono">https.bat</span>）。</li>
          <li>Mac 會問登入密碼（讓這台信任憑證）；系統自動重新啟動一次（大約 10 秒）。</li>
          <li>之後雙擊 start、開機自動開啟都會一起開 https；http（${esc(String(port || ''))}）照常可以用，電腦不用改。</li>
          <li>手機：每支裝一次根憑證，再用 https 網址打開（手機的「👤 我的帳號 → 🔔 通知設定 → 🔒 改用 https」有步驟）。</li>
        </ol>`)}`;
  }
  const urls = (h.urls || []).length ? h.urls : [`https://127.0.0.1:${h.port}`];
  const warn = h.daysLeft != null && h.daysLeft < 30;
  return `<span class="font-mono break-all">${urls.map(esc).join('<br>')}</span>
    <span class="block text-sm ${warn ? 'text-amber-900 font-semibold' : 'text-slate-600'}">手機用（每支手機先裝一次根憑證）${h.until ? `・憑證到 ${esc(h.until)}` : ''}${warn ? (h.ca ? '：快到期了，按下面的「🔄 重新啟動」會自動換新（手機不用重裝）' : '：快到期了，請換新憑證') : ''}</span>
    <span class="flex flex-wrap gap-2 mt-1">
      <button type="button" onclick="App.openHttpsGuide()" class="min-h-[44px] px-3 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-50">📱 手機怎麼裝</button>
      ${h.ca ? '<a href="/ca.crt" class="inline-flex items-center min-h-[44px] px-3 rounded-xl border-2 border-slate-400 bg-white font-semibold hover:bg-slate-50">📥 下載根憑證</a>' : ''}
    </span>`;
}

/** 關掉／重新啟動之後：整個畫面換成這個（系統已經不在了，其他按鈕都沒用） */
export function serverStoppedView({ restart = false, failed = false, backup = '', backupProblem = '' } = {}) {
  const [icon, title, body] = restart
    ? failed
      ? ['⚠', '重新啟動比平常久', '可能還在開，等一下再按「重新整理」。一直打不開的話，到架系統的電腦雙擊 start 再開。']
      : ['🔄', '重新啟動中…', '大約 10 秒，好了會自動重新整理。']
    : ['⏻', '系統已關閉', '大家都連不上了。要再開：到架系統的電腦雙擊 start（Windows：start.bat；Mac：start.command），或重新開機（有開「開機自動開啟」的話）。'];
  return `
    <section class="max-w-xl mx-auto mt-10 ${BOX} space-y-3 text-center" role="status" aria-live="polite">
      <p class="text-5xl" aria-hidden="true">${icon}</p>
      <h2 class="text-2xl font-extrabold">${title}</h2>
      <p class="text-slate-700">${body}</p>
      ${backup ? `<p class="text-green-800 font-semibold">💾 關閉前已備份：<span class="font-mono text-sm break-all">${esc(backup)}</span></p>` : ''}
      ${backupProblem ? `<p class="text-amber-900 font-semibold">⚠ 關閉前沒辦法備份（${esc(backupProblem)}）；資料檔本身還在，下次啟動時會再備份。</p>` : ''}
      ${restart ? '<button type="button" onclick="location.reload()" class="' + BTN + ' border-slate-400 bg-white hover:bg-slate-100">↻ 重新整理</button>' : ''}
    </section>`;
}

/** 💾 最近一次備份＋備份相關功能的連結（關閉、重新啟動前看一眼） */
function backupLine(b = {}, { canData, canStorage }) {
  const last = b.last;
  const when = last?.time ? last.time.replace('T', ' ').slice(0, 16) : '';
  const links = [
    canData ? `<button type="button" onclick="App.downloadBackup()" class="${BTN} border-slate-400 bg-white hover:bg-slate-100">⬇ 下載完整備份</button>` : '',
    canData ? jumpLink('💾 備份與還原', "App.jumpTo('database', { tab: 'overview' })") : '',
    canStorage ? jumpLink('💽 備份放在哪', "App.jumpTo('storage')") : '',
  ].join('');
  return `
        <div class="rounded-xl border-2 border-slate-200 p-3 space-y-2">
          <p class="text-slate-800">💾 最近一次自動備份：${last ? `<b class="tabular-nums">${esc(when || last.name)}</b>（${esc(last.reason || '')}）` : '還沒有'}。<b>關閉系統前會再自動備份一份。</b></p>
          ${links ? `<div class="flex flex-wrap gap-2">${links}</div>` : ''}
        </div>`;
}

/**
 * @param {{ autostart, startedAt, host, port, urls, https, background, here, log, platform, backup, version, local }} s
 * @param {{ canData?: boolean, canStorage?: boolean }} can 備份的連結：有「資料庫管理」「存放位置」權限才顯示
 */
export function serverControlView(s, can = {}) {
  const head = `
      <div>
        <h2 id="sc-h" class="text-2xl font-extrabold">🖥️ 系統開關</h2>
        <p class="text-slate-700">系統在架系統的電腦<b>背景執行</b>：關掉黑色視窗不會停，大家照樣能用。要關掉或重新啟動，在這裡按。</p>
      </div>`;
  if (s.local) {
    return `<section class="max-w-3xl mx-auto space-y-4" aria-labelledby="sc-h">${head}
      <p class="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-amber-900">現在是瀏覽器原型（沒有伺服器），沒有系統可以開關。請用 start.command（Mac）或 start.bat（Windows）啟動。</p></section>`;
  }
  const a = s.autostart || {};
  const auto = !a.supported
    ? '<p class="text-slate-700">⚪ 這種電腦還不支援開機自動開啟。</p>'
    : a.on
      ? `<p class="text-green-800 font-semibold">🟢 開著：登入${s.platform === 'windows' ? ' Windows ' : '電腦'}後系統自己開（不用雙擊 start）</p>`
      : `<p class="text-slate-700">⚪ 關著：開機後要有人雙擊 start 才會開${a.changedBy ? `（${esc(a.changedBy)} ${esc(a.changedAt)} 關掉的）` : ''}</p>`;
  const since = s.startedAt ? esc(fmtTime(s.startedAt)) : '';
  const ver = s.version || {};
  const verText = (v = {}) => [v.commit, v.at ? `${fmtTime(v.at)} 的程式` : ''].filter(Boolean).map(esc).join('・');
  return `
    <section class="max-w-3xl mx-auto space-y-4" aria-labelledby="sc-h">
      ${head}
      ${ver.changed ? `
      <div class="rounded-2xl border-2 border-blue-600 bg-blue-50 p-4 space-y-2 text-blue-900" role="status">
        <p class="font-bold text-lg">🆕 程式更新過了，現在跑的還是舊版</p>
        <p>${ver.disk?.at ? `${esc(fmtTime(ver.disk.at))} 更新的` : '更新過'}${ver.disk?.commit && ver.disk.commit !== ver.running?.commit ? `（版本 ${esc(ver.running?.commit || '?')} → ${esc(ver.disk.commit)}）` : ''}。按「🔄 重新啟動」套用（大約 10 秒，資料不會動）；到架系統的電腦雙擊 start 也會自動套用。</p>
        <button type="button" onclick="App.serverPower('restart')" class="${BTN} border-blue-700 bg-blue-700 text-white hover:bg-blue-800">🔄 重新啟動，套用新版</button>
      </div>` : ''}
      <div class="${BOX} space-y-3 ${a.on ? '!border-green-600' : ''}">
        <div class="flex items-start gap-3">
          <div class="flex-1 min-w-0">
            <p class="font-bold text-lg">開機自動開啟</p>
            <div role="status" aria-live="polite">${auto}</div>
          </div>
          ${a.supported ? onOffSwitch(a.on, `App.setAutostart(${!a.on})`, '開機自動開啟') : ''}
        </div>
        ${a.supported ? fold('server-autostart-info', '<span class="font-semibold">📖 怎麼運作</span>', `
          <ul class="list-disc pl-6 space-y-1 text-slate-700 mt-2">
            <li>是「<b>登入</b>這台電腦之後」自動開：電腦要設成<b>自動登入</b>（或有人登入），才算一開機就開。</li>
            <li>放在${esc(WHERE[a.platform] || '系統的自動啟動設定')}：<span class="font-mono text-sm break-all">${esc(a.where || '')}</span></li>
            <li>程式資料夾搬家了，雙擊一次 start 就會更新成新位置。</li>
          </ul>`, { cls: 'text-sm' }) : ''}
      </div>
      <div class="${BOX} space-y-3">
        <p class="font-bold text-lg">現在的狀態</p>
        <p class="text-green-800 font-semibold">🟢 執行中${since ? `（${since} 開始）` : ''}</p>
        <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-slate-800">
          <dt class="text-slate-600">電腦</dt><dd class="font-mono break-all">${esc(s.host || '')}</dd>
          ${ver.running ? `<dt class="text-slate-600">版本</dt><dd>${verText(ver.running)}</dd>` : ''}
          <dt class="text-slate-600">網址</dt><dd class="${(s.urls || []).length ? 'font-mono break-all' : 'text-amber-900'}">${(s.urls || []).length ? s.urls.map(esc).join('<br>') : '沒有接網路線：只有這台電腦自己能用。接上後按下面的「🔄 重新啟動」'}</dd>
          <dt class="text-slate-600">🔒 https</dt><dd>${httpsRow(s.https, s.port)}</dd>
          ${s.log ? `<dt class="text-slate-600">紀錄檔</dt><dd class="font-mono text-sm break-all">${esc(s.log)}</dd>` : ''}
        </dl>
        ${s.background ? '' : '<p class="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-amber-900">這次是開在<b>視窗裡</b>（前景模式）：關掉那個視窗系統就會停。下次雙擊 start 會改成背景執行。</p>'}
      </div>
      <div class="${BOX} space-y-3">
        <p class="font-bold text-lg">關閉或重新啟動</p>
        <p class="text-slate-700">${s.here ? '你就在架系統的這台電腦上。' : '<b>你不在架系統的電腦上</b>：關掉之後要有人到那台電腦（或重新開機）才能再開。'}</p>
        ${backupLine(s.backup, can)}
        <div class="flex flex-wrap gap-2">
          <button type="button" onclick="App.serverPower('restart')" class="${BTN} border-sky-700 bg-white text-sky-800 hover:bg-sky-50">🔄 重新啟動</button>
          <button type="button" onclick="App.serverPower('shutdown')" class="${BTN} border-red-700 bg-white text-red-800 hover:bg-red-50">⏻ 關閉系統</button>
        </div>
        <p class="text-sm text-slate-600">重新啟動：大約 10 秒，資料不會不見；登入時有勾「保持登入」的人不用重新登入。更新程式（git pull）後套用新版、接上網路線、換了 IP、系統卡卡的時候用。</p>
      </div>
    </section>`;
}
