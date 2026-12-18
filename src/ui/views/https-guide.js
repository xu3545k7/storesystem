/**
 * 🔒 手機改用 https：手機用 http 連的時候，瀏覽器不讓網頁跳通知、不能加入主畫面收通知
 * 架系統的電腦雙擊 https.command 之後，系統會另外開 https（server/https_cert.py）；
 * 每支手機裝一次根憑證（/ca.crt），再用 https 網址打開就好。電腦照常用 http。
 */
import { esc } from '../../shared/html.js';

const HEAD = `
  <div class="flex items-start justify-between gap-3">
    <h2 class="text-xl font-extrabold pt-2">🔒 手機改用 https</h2>
    <button onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl shrink-0">✕</button>
  </div>`;
const BTN = 'inline-flex items-center justify-center min-h-[48px] px-4 rounded-xl font-bold border-2';

/** 這台用 https 要打開的網址（同一個主機名稱、https 的 port） */
export function httpsUrl(port, loc = window.location) {
  return `https://${loc.hostname}${Number(port) === 443 ? '' : `:${port}`}/`;
}

const IOS_STEPS = `
  <ol class="list-decimal pl-6 space-y-1">
    <li>按上面的「📥 下載憑證」，跳出「要允許下載描述檔嗎？」按<b>允許</b>。</li>
    <li>打開手機的「<b>設定</b>」，最上面點「<b>已下載描述檔</b>」→ 右上角「安裝」（會要手機密碼）。</li>
    <li>再到「設定 → 一般 → 關於本機 → <b>憑證信任設定</b>」，把「Storesystem Office CA」<b>打開</b>。</li>
  </ol>`;
const ANDROID_STEPS = `
  <ol class="list-decimal pl-6 space-y-1">
    <li>按上面的「📥 下載憑證」。</li>
    <li>打開手機的「<b>設定</b>」，搜尋「<b>憑證</b>」→「安裝憑證」→「<b>CA 憑證</b>」（跳出警告按「仍要安裝」）。</li>
    <li>選剛下載的「storesystem-ca」。</li>
  </ol>
  <p class="text-sm text-slate-600">各家手機位置不太一樣，大多在「安全性 → 更多安全性設定 → 加密和憑證」。</p>`;

/**
 * @param {{ port: number|null, ca: boolean }} info GET /api/https
 * @param {{ ios?: boolean, android?: boolean, canServer?: boolean }} opts canServer：可以管 🖥️ 系統開關的人（看得到怎麼設定）
 */
export function httpsGuide(info, { ios = false, android = false, canServer = false } = {}) {
  if (!info?.port) {
    return `
      <div class="p-5 space-y-3">
        ${HEAD}
        <p>手機用 <b>https</b> 打開，才收得到跳出的通知（iPhone 還要加入主畫面）。這個系統<b>還沒有開 https</b>。</p>
        ${canServer
          ? `<div class="rounded-xl border-2 border-blue-400 bg-blue-50 p-3 space-y-1 text-blue-900">
              <p class="font-bold">怎麼開（一次就好）：</p>
              <ol class="list-decimal pl-6 space-y-1">
                <li>到<b>架系統的那台電腦</b>，雙擊程式資料夾裡的 <b class="font-mono">https.command</b>（Windows：<span class="font-mono">https.bat</span>）。</li>
                <li>Mac 會問登入密碼（讓這台信任憑證）；系統會自動重新啟動一次（大約 10 秒）。</li>
                <li>之後手機在這裡就會看到「改用 https」的步驟。電腦照常用 http，不用裝什麼。</li>
              </ol>
            </div>
            <button type="button" onclick="App.navTo('server')" class="${BTN} border-slate-400 bg-white hover:bg-slate-50">🖥️ 系統開關 ↗</button>`
          : '<p class="text-slate-700">請系統管理員在架系統的電腦雙擊「https.command」設定（一次就好）。</p>'}
      </div>`;
  }
  const url = httpsUrl(info.port);
  const both = !ios && !android;
  const steps = (title, body) => (both ? `<p class="font-bold mt-2">${title}</p>${body}` : body);
  return `
    <div class="p-5 space-y-3">
      ${HEAD}
      <p>手機用 <b>https</b> 網址打開，才收得到跳出的通知${ios ? '、加入主畫面' : ''}。<b>每支手機做一次</b>：</p>
      <section class="rounded-xl border-2 border-slate-300 p-3 space-y-2">
        <p class="font-bold">① 裝根憑證（讓手機認得這台系統）</p>
        ${info.ca
          ? `<a href="/ca.crt" class="${BTN} border-blue-700 bg-blue-700 text-white hover:bg-blue-800">📥 下載憑證</a>
             <div class="text-slate-800">${ios || both ? steps('iPhone／iPad', IOS_STEPS) : ''}${android || both ? steps('Android', ANDROID_STEPS) : ''}</div>`
          : '<p class="text-slate-700">這台用的是自己準備的憑證：請系統管理員把根憑證傳給你安裝。</p>'}
      </section>
      <section class="rounded-xl border-2 border-slate-300 p-3 space-y-2">
        <p class="font-bold">② 改用這個網址打開（要再登入一次）</p>
        <a href="${esc(url)}" class="${BTN} border-green-700 bg-green-700 text-white hover:bg-green-800 font-mono break-all">🔒 ${esc(url.replace(/\/$/, ''))}</a>
        <p class="text-sm text-slate-600">看到「連線不是私人連線」＝憑證還沒裝好或沒打開信任，回到 ①。</p>
      </section>
      <section class="rounded-xl border-2 border-slate-300 p-3 space-y-1">
        <p class="font-bold">③ 開啟通知</p>
        <p>${ios ? '在 Safari 按「分享 →<b>加入主畫面</b>」，之後從主畫面的「行政管理」打開，' : ''}到「👤 我的帳號 → 🔔 通知設定」按「開啟」。</p>
      </section>
      <p class="text-sm text-slate-600">電腦不用改：照常用現在的網址。</p>
    </div>`;
}

/** 首頁（手機用 http 連、這台有開 https）：提醒改用 https */
export const httpsBanner = () => `
  <div class="mb-5 rounded-2xl border-2 border-blue-400 bg-blue-50 p-4 flex flex-wrap items-center gap-3" role="region" aria-label="改用 https 提醒">
    <span class="text-3xl" aria-hidden="true">🔒</span>
    <p class="flex-1 min-w-[200px]">手機改用 <b>https</b> 網址，才收得到跳出的通知（每支手機設定一次）。</p>
    <button onclick="App.openHttpsGuide()" class="min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold">怎麼改</button>
    <button onclick="App.dismissHttpsBanner()" class="min-h-[48px] px-4 rounded-xl border-2 border-slate-400 font-semibold hover:bg-white">不用了</button>
  </div>`;
