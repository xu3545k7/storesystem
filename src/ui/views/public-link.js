/**
 * 🌐 公開網址（需 public.manage）：開了以後，辦公室外面也能用 https://….trycloudflare.com 連進來
 *   Cloudflare 臨時通道：不用帳號、不用改路由器；伺服器重開網址會變
 */
import { esc } from '../../shared/html.js';
import { fmtTime } from '../../shared/time.js';
import { onOffSwitch } from './workflow-editor.js';

const BOX = 'bg-white rounded-2xl border-2 border-slate-200 p-4';
const BTN = 'min-h-[48px] px-4 rounded-xl border-2 font-bold';

const STATUS = {
  off: ['⚪', '關閉中：只有辦公室網路連得到'],
  downloading: ['⏳', '第一次使用：正在下載 Cloudflare 的程式（約 40 MB，1～2 分鐘）…'],
  starting: ['⏳', '連線中…（約 10 秒）'],
  ready: ['🟢', '開啟中：任何地方都連得到'],
  error: ['⚠', '沒有開成功'],
};

/** @param {{ on, status, url, error, since, installed, viaTunnel, local }} p */
export function publicLinkView(p) {
  const [icon, text] = STATUS[p.status] || STATUS.off;
  return `
    <section class="max-w-3xl mx-auto space-y-4" aria-labelledby="pl-h">
      <div>
        <h2 id="pl-h" class="text-2xl font-extrabold">🌐 公開網址</h2>
        <p class="text-slate-700">開了以後，同事在<b>家裡、外面用手機網路</b>也能用瀏覽器連進來（https 加密）。不用辦帳號、不用改路由器。</p>
      </div>
      ${p.local ? '<p class="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-amber-900">現在是瀏覽器原型（沒有伺服器），沒有公開網址可以開。請用 start.command（Mac）或 start.bat（Windows）啟動。</p>' : `
      <div class="${BOX} space-y-3 ${p.on ? '!border-green-600' : ''}">
        <div class="flex items-start gap-3">
          <div class="flex-1 min-w-0">
            <p class="font-bold text-lg">從辦公室外面連進來</p>
            <p class="${p.status === 'error' ? 'text-red-800 font-semibold' : p.status === 'ready' ? 'text-green-800 font-semibold' : 'text-slate-700'}" role="status" aria-live="polite">${icon} ${esc(text)}</p>
          </div>
          ${onOffSwitch(p.on, `App.setPublicLink(${!p.on})`, '公開網址')}
        </div>
        ${p.url ? `
          <div class="rounded-xl border-2 border-green-600 bg-green-50 p-3 space-y-2">
            <p class="text-sm text-green-900 font-semibold">給同事的網址${p.since ? `（${esc(fmtTime(new Date(p.since * 1000).toISOString()))} 起）` : ''}：</p>
            <p class="font-mono text-lg break-all select-all">${esc(p.url)}</p>
            <div class="flex flex-wrap gap-2">
              <button type="button" onclick="App.copyText('${esc(p.url)}')" class="${BTN} border-green-700 bg-white text-green-800 hover:bg-green-100">📋 複製網址</button>
              <a href="${esc(p.url)}" target="_blank" rel="noopener" class="${BTN} inline-flex items-center border-slate-400 bg-white hover:bg-slate-100">打開看看 ↗</a>
            </div>
          </div>` : ''}
        ${p.error ? `<p class="rounded-xl border-2 ${p.status === 'error' ? 'border-red-400 bg-red-50 text-red-800' : 'border-amber-400 bg-amber-50 text-amber-900'} p-3 font-semibold">⚠ ${esc(p.error)}</p>` : ''}
        ${p.viaTunnel && p.on ? '<p class="text-sm text-amber-900">你現在就是從公開網址連進來的：關掉的話，這個畫面也會斷線（回辦公室網路再開）。</p>' : ''}
      </div>`}
      <div class="${BOX} space-y-2 text-slate-800">
        <p class="font-bold">要知道的事</p>
        <ul class="list-disc pl-6 space-y-1">
          <li><b>網址會變</b>：架系統的電腦或系統重開，會換一個新網址（開關會記著，重開後自動再連）。網址變了要重新發給大家，也可以看啟動視窗裡印的。</li>
          <li><b>任何人拿到網址都看得到登入頁</b>：只靠帳號密碼擋，網址不要貼在公開的地方。登入錯太多次會暫時鎖住（每個人分開算）。</li>
          <li>用的是 Cloudflare 的免費<b>臨時通道</b>（trycloudflare.com）：Cloudflare 說是給測試用、不保證一直穩定；斷了系統會自動重連。</li>
          <li>架系統的電腦要開著、有網路；辦公室網路照樣可以用原本的網址。</li>
          <li>這是機構的系統，對外開放前最好先問過資訊人員。</li>
        </ul>
      </div>
    </section>`;
}
