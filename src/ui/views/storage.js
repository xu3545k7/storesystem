/**
 * 💽 存放位置（需 storage.manage）：資料庫、自動備份、電子歸檔檔案各放在哪（例如 NAS）、連不連得到、剩多少空間
 *   三個方塊由上往下：點「📂 換位置」選資料夾（可以瀏覽 NAS、建新資料夾）
 *   歸檔與申請紀錄存成檔案：外面的開關直接開／關；開了以後每張電子歸檔、每張申請單各存成一個 .html，
 *   依日期分資料夾（<年>／<YYYY-MM-DD>），每天的資料夾一份「清冊_<日期>.xlsx」，最上層另有「歸檔清冊.xlsx」
 */
import { esc } from '../../shared/html.js';
import { fmtTime } from '../../shared/time.js';
import { onOffSwitch } from './workflow-editor.js';
import { jumpLink } from './links.js';

const BOX = 'bg-white rounded-2xl border-2 border-slate-200 p-4';
const BTN = 'min-h-[48px] px-4 rounded-xl border-2 font-bold';
const size = (b) => (b >= 1024 ** 4 ? `${(b / 1024 ** 4).toFixed(1)} TB` : b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const PLACE = {
  nas: { icon: '🗄️', label: 'NAS（網路磁碟）' },
  external: { icon: '💽', label: '外接磁碟' },
  local: { icon: '💻', label: '這台電腦' },
};
const place = (k) => `<span class="inline-flex items-center gap-1 rounded-full border-2 border-slate-300 bg-slate-50 px-2 py-0.5 text-sm font-semibold text-slate-800">${PLACE[k]?.icon || '💻'} ${PLACE[k]?.label || '這台電腦'}</span>`;
const okBadge = (ok, problem) => (ok
  ? '<span class="inline-flex items-center gap-1 rounded-full border-2 border-green-600 bg-green-50 px-2 py-0.5 text-sm font-bold text-green-800">✓ 連得到</span>'
  : `<span class="inline-flex items-center gap-1 rounded-full border-2 border-red-600 bg-red-50 px-2 py-0.5 text-sm font-bold text-red-800">⚠ ${esc(problem || '連不到')}</span>`);
const pathLine = (p) => `
  <div class="mt-2 flex items-stretch gap-2">
    <code class="flex-1 min-w-0 rounded-lg bg-slate-100 px-2 py-2 font-mono text-sm break-all">${esc(p)}</code>
    <button type="button" onclick="App.copyText(${esc(JSON.stringify(p))})" class="shrink-0 min-h-[44px] px-3 rounded-lg border-2 border-slate-300 font-semibold hover:bg-slate-100" aria-label="複製路徑 ${esc(p)}">📋 複製</button>
  </div>`;
const freeLine = (b) => (typeof b === 'number'
  ? `<p class="mt-1 text-sm ${b < 1024 ** 3 ? 'text-red-700 font-bold' : 'text-slate-600'}">剩餘空間 ${size(b)}${b < 1024 ** 3 ? '（快滿了，請清出空間）' : ''}</p>` : '');

function card({ n, icon, title, desc, body, action = '', tone = '' }) {
  return `
    <section class="${BOX} ${tone}" aria-labelledby="st-h-${n}">
      <div class="flex flex-wrap items-start gap-3">
        <span class="w-9 h-9 rounded-full bg-blue-900 text-white font-extrabold flex items-center justify-center shrink-0" aria-hidden="true">${n}</span>
        <div class="flex-1 min-w-[200px]">
          <h3 id="st-h-${n}" class="font-extrabold text-lg">${icon} ${esc(title)}</h3>
          <p class="text-sm text-slate-600">${desc}</p>
        </div>
        ${action}
      </div>
      <div class="mt-2">${body}</div>
    </section>`;
}

/** @param {object} s ds.system.storage() 的結果 */
export function storageView(s) {
  const head = `
    <div class="flex flex-wrap items-end justify-between gap-2 mb-1">
      <h2 class="text-xl font-extrabold">💽 存放位置</h2>
      <div class="flex flex-wrap gap-2 text-sm">
        ${jumpLink('🗄️ 歸檔查詢', "App.jumpTo('archive')")}
        ${jumpLink('⚙️ 歸檔設定', "App.jumpTo('archive-setup')")}
      </div>
    </div>
    <p class="text-slate-700 mb-4">資料庫、自動備份、歸檔與申請紀錄的檔案各放在哪裡（可以放 NAS）。找不到資料夾（NAS 沒連上）時不會另外建一份空的，也不會蓋掉資料。</p>`;
  const af = s.archiveFiles || {};
  if (s.mode !== 'server') {
    return `${head}
      <section class="${BOX} border-amber-400 bg-amber-50">
        <h3 class="font-extrabold text-lg">🧪 現在是瀏覽器試用版</h3>
        <p class="mt-1 text-slate-800">資料存在這台電腦的瀏覽器裡，沒有資料夾可以選。改用後端版（README「正式上線」）之後，這裡可以：</p>
        <ul class="mt-2 list-disc pl-6 text-slate-800 space-y-1">
          <li>把資料庫、備份搬到 NAS 或別的磁碟（不用關伺服器）</li>
          <li>把電子歸檔、申請紀錄存成檔案（一張一個 .html，依日期分資料夾，每天一份 Excel 清冊），同事直接從 NAS 打開</li>
        </ul>
        <p class="mt-2 text-sm text-slate-600">目前有 ${s.recordCount || 0} 張申請單，其中 ${s.electronicCount || 0} 張是電子歸檔。</p>
      </section>`;
  }
  const v = s.server || {};
  const fixed = !v.canRelocate;
  const move = (purpose, label) => (fixed ? '' : `<button type="button" onclick="App.storagePick('${purpose}')" class="${BTN} border-blue-700 text-blue-900 hover:bg-blue-50">📂 ${label}</button>`);
  const nArc = af.counts?.archive ?? s.electronicCount ?? 0;
  const nRec = af.counts?.records ?? s.recordCount ?? 0;
  const nReg = af.counts?.registers ?? 0;
  const total = nArc + nRec + nReg;
  const archiveBody = af.on ? `
      <div class="flex flex-wrap items-center gap-2">${place(af.kind)} ${okBadge(af.reachable, af.problem)}</div>
      ${pathLine(af.folder)}
      ${freeLine(af.freeBytes)}
      <div class="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2">
        <div class="rounded-xl border-2 border-slate-200 p-2"><span class="block text-sm text-slate-600">已存成檔案</span><span class="text-2xl font-extrabold">${af.done ?? 0}</span><span class="text-slate-600">／${total} 份</span><span class="block text-xs text-slate-600">申請紀錄 ${nRec}・電子歸檔 ${nArc}・登記表 ${nReg}</span></div>
        <div class="rounded-xl border-2 ${af.pending ? 'border-amber-500 bg-amber-50' : 'border-slate-200'} p-2"><span class="block text-sm text-slate-600">還沒寫進去</span><span class="text-2xl font-extrabold">${af.pending ?? 0}</span><span class="text-slate-600"> 份</span></div>
        <div class="rounded-xl border-2 border-slate-200 p-2 col-span-2 sm:col-span-1"><span class="block text-sm text-slate-600">最近一次寫入</span><span class="font-bold">${af.busy ? '寫入中…' : af.lastAt ? esc(fmtTime(af.lastAt)) : '—'}</span></div>
      </div>
      ${af.error ? `<p class="mt-2 rounded-lg border-2 border-red-300 bg-red-50 px-3 py-2 text-red-900 font-semibold">⚠ ${esc(af.error)}（連上之後會自動補寫，每 5 分鐘再試一次）</p>` : ''}
      ${af.registerError ? `<p class="mt-2 rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-2 text-amber-900">⚠ ${esc(af.registerError)}</p>` : ''}
      <details class="mt-3">
        <summary class="cursor-pointer font-semibold text-blue-900 min-h-[44px] flex items-center">📁 資料夾裡長這樣</summary>
        <pre class="mt-1 rounded-lg bg-slate-100 p-3 text-sm overflow-x-auto">${esc(af.folder)}
├─ ${esc(af.register || '歸檔清冊.xlsx')}          ← 全部電子歸檔，每張一列（Excel）
├─ 登記表／                                 ← 📒 每個登記表一份 Excel，有人登記就更新
│    └─ 鑰匙借用登記.xlsx
├─ 申請紀錄／2026／2026-12-07／              ← 依「申請日」一天一個資料夾
│    ├─ 清冊_2026-12-07.xlsx               ← 當天的申請，每張一列
│    └─ WR-20261207-001_耗材領用.html      ← 一張單一個檔，瀏覽器、Word 都打得開
└─ 電子歸檔／EA_電子歸檔／2026／2026-12-07／  ← 依「歸檔日」一天一個資料夾
     ├─ 清冊_2026-12-07.xlsx
     └─ EA-2026-0001_WR-20261205-001.html</pre>
        <p class="text-sm text-slate-600 mt-1">登記表每次有人登記、修改就重寫成最新的。每張申請單一送出就會存一份，之後審核、修正、歸檔都會自動重寫成最新的。單據刪掉了，檔案留著不刪（只從清冊拿掉）。</p>
      </details>`
    : `<p class="text-slate-700">關閉中：申請單和電子歸檔只存在資料庫裡。打開後，每張申請單、每張電子歸檔都會另外存成一個檔案，依日期分資料夾、每天一份清冊（Excel），放到你選的資料夾（例如 NAS），不用登入系統也打得開。${total ? `目前有申請紀錄 ${nRec} 張、電子歸檔 ${nArc} 張。` : ''}</p>
       ${af.folder ? `<p class="mt-1 text-sm text-slate-600">上次選的資料夾：<span class="font-mono break-all">${esc(af.folder)}</span></p>` : ''}`;
  return `${head}
    ${fixed ? `<p class="mb-3 rounded-xl border-2 border-amber-400 bg-amber-50 px-3 py-2 text-amber-900">資料位置是用 <b>${esc(v.source)}</b> 指定的（啟動參數或環境變數），要換位置請改那裡；這頁只能看。</p>` : ''}
    <div class="space-y-4">
      ${card({
        n: 1, icon: '🗃️', title: '資料庫',
        desc: '所有單據、流程、帳號、庫存都在這裡（db.sqlite）；同一份資料只能有一個伺服器在用',
        action: move('data', '搬到別的位置…'),
        body: `<div class="flex flex-wrap items-center gap-2">${place(v.dataKind)} ${okBadge(v.dataReachable, v.dataProblem)}
            <span class="text-sm text-slate-600">資料大小 ${size(v.dbBytes || 0)}</span></div>
          ${pathLine(v.dataDir)}
          ${freeLine(v.freeBytes)}`,
      })}
      ${card({
        n: 2, icon: '💾', title: '自動備份',
        desc: '啟動時、從網頁關閉前、重置／還原前自動備份（各留最近 30 份）；放在另一顆磁碟或 NAS 更安全',
        action: move('backups', '換備份資料夾…'),
        body: `<div class="flex flex-wrap items-center gap-2">${place(v.backupKind)} ${okBadge(v.backupReachable, v.backupProblem)}
            <span class="text-sm text-slate-600">${v.customBackups ? '另外指定的資料夾' : '放在資料夾裡的 backups'}</span></div>
          ${pathLine(v.backupDir)}
          <p class="mt-1 text-sm text-slate-600">最近一次備份：${v.lastBackupAt ? esc(fmtTime(v.lastBackupAt)) : '還沒有'}</p>`,
      })}
      ${card({
        n: 3, icon: '📄', title: '歸檔與申請紀錄存成檔案',
        desc: '每張申請單、每張「💾 電子歸檔」各存成一個檔案，以天分資料夾，每天一份清冊（Excel）；📒 每個登記表也存成一份 Excel',
        tone: af.on ? '!border-green-600' : '',
        action: `<div class="flex flex-wrap items-center gap-2">
            ${af.on ? `<button type="button" onclick="App.storagePick('archive')" class="${BTN} border-blue-700 text-blue-900 hover:bg-blue-50">📂 換資料夾…</button>` : ''}
            ${onOffSwitch(!!af.on, `App.storageArchiveToggle(${!af.on})`, '歸檔與申請紀錄存成檔案')}</div>`,
        body: archiveBody,
      })}
    </div>
    <p class="mt-4 text-sm text-slate-600">設定記在 <span class="font-mono break-all">${esc(v.config || '')}</span>；伺服器：${esc(v.host || '')}。搬資料前會先自動備份；舊的資料夾留著不刪，標記「已搬走」，避免被誤用。</p>`;
}

const PURPOSE = {
  data: { title: '把資料庫搬到…', hint: '選一個空的資料夾（例如 NAS 上的「行政系統」）。會先備份、複製、讀回來比對，成功才換過去；舊的留著不刪。', confirm: '📦 搬到這裡' },
  backups: { title: '自動備份放在…', hint: '建議選另一顆磁碟或 NAS（資料庫壞掉時備份還在）。舊的備份留在原處。', confirm: '💾 備份放這裡' },
  archive: { title: '歸檔與申請紀錄的檔案放在…', hint: '選同事打得開的資料夾（例如 NAS 的共用資料夾）。不能和資料庫、備份放在一起（備份有帳號資料）。', confirm: '📄 存到這裡' },
};

/** 選資料夾的視窗 @param {object} b ds.system.browseFolders() 的結果 */
export function folderPicker(purpose, b, { current = '', newName = null } = {}) {
  const p = PURPOSE[purpose];
  const sep = b.path && b.path.includes('\\') ? '\\' : '/';
  const crumbs = b.path ? b.path.split(/[\\/]/).filter(Boolean) : [];
  const crumbPath = (i) => (b.path.startsWith('\\\\') ? '\\\\' : b.path.startsWith('/') ? '/' : '') + crumbs.slice(0, i + 1).join(sep) + (i === 0 && /:$/.test(crumbs[0]) ? sep : '');
  const warnDb = purpose === 'data' && b.hasDb;
  const can = b.path && b.writable && !warnDb;
  return `
    <div class="p-5 space-y-3" id="folder-picker">
      <div class="flex items-start gap-3">
        <div class="flex-1 min-w-0"><h2 class="text-xl font-extrabold">📂 ${esc(p.title)}</h2><p class="text-slate-700 text-sm mt-1">${esc(p.hint)}</p></div>
        <button onclick="UI.closeModal()" aria-label="關閉" class="w-12 h-12 rounded-full hover:bg-slate-100 text-2xl shrink-0">✕</button>
      </div>
      <div class="flex gap-2 overflow-x-auto pb-1" role="list" aria-label="磁碟與常用位置">
        ${(b.roots || []).map((r) => `<button type="button" role="listitem" onclick="App.storageBrowse(${esc(JSON.stringify(r.path))})"
          class="shrink-0 min-h-[44px] px-3 rounded-xl border-2 ${b.path && (b.path === r.path || b.path.startsWith(r.path + sep)) ? 'border-blue-700 bg-blue-50 text-blue-900' : 'border-slate-300 hover:bg-slate-100'} font-semibold">${r.icon} ${esc(r.name)}</button>`).join('')}
      </div>
      ${b.path ? `
      <nav aria-label="目前位置" class="flex flex-wrap items-center gap-1 text-sm">
        ${b.parent ? `<button type="button" onclick="App.storageBrowse(${esc(JSON.stringify(b.parent))})" class="min-h-[40px] px-2 rounded-lg border-2 border-slate-300 font-semibold hover:bg-slate-100" aria-label="上一層">⬆ 上一層</button>` : ''}
        ${crumbs.map((c, i) => `<button type="button" onclick="App.storageBrowse(${esc(JSON.stringify(crumbPath(i)))})" class="min-h-[40px] px-1 rounded hover:underline ${i === crumbs.length - 1 ? 'font-extrabold' : 'text-blue-900'}">${esc(c)}</button>${i < crumbs.length - 1 ? '<span class="text-slate-500" aria-hidden="true">›</span>' : ''}`).join('')}
        <span class="ml-auto">${place(b.kind)}</span>
      </nav>
      <ul class="rounded-xl border-2 border-slate-200 divide-y divide-slate-200 max-h-[40vh] overflow-y-auto" aria-label="子資料夾">
        ${b.dirs.length ? b.dirs.map((d) => `<li><button type="button" onclick="App.storageBrowse(${esc(JSON.stringify(d.path))})"
            class="w-full min-h-[48px] px-3 text-left font-semibold hover:bg-slate-50 flex items-center gap-2 ${d.path === current ? 'bg-green-50' : ''}">📁 <span class="flex-1 min-w-0 break-all">${esc(d.name)}</span><span class="text-slate-500" aria-hidden="true">›</span></button></li>`).join('')
          : '<li class="px-3 py-3 text-slate-600">（沒有子資料夾）</li>'}
        ${b.truncated ? '<li class="px-3 py-2 text-sm text-slate-600">資料夾太多，只列前 500 個</li>' : ''}
      </ul>
      ${newName !== null ? `
      <form id="folder-new" class="flex gap-2" onsubmit="event.preventDefault(); App.storageNewFolder()">
        <label for="folder-new-name" class="sr-only">新資料夾名稱</label>
        <input id="folder-new-name" autofocus maxlength="80" value="${esc(newName)}" placeholder="新資料夾名稱，例如 行政系統" class="flex-1 min-w-0 min-h-[48px] rounded-xl border-2 border-slate-400 px-3 bg-white">
        <button type="submit" class="${BTN} border-blue-700 bg-blue-700 text-white hover:bg-blue-800">建立</button>
      </form>` : `<button type="button" onclick="App.storageNewFolder(true)" class="${BTN} border-slate-400 hover:bg-slate-100">＋ 新資料夾</button>`}
      ${typeof b.freeBytes === 'number' ? `<p class="text-sm text-slate-600">這裡剩餘空間 ${size(b.freeBytes)}</p>` : ''}
      ${!b.writable ? '<p class="rounded-lg border-2 border-red-300 bg-red-50 px-3 py-2 text-red-900 font-semibold">⚠ 這個資料夾沒有寫入的權限（NAS 的話確認這台電腦登入的帳號可以寫）</p>' : ''}
      ${warnDb ? '<p class="rounded-lg border-2 border-red-300 bg-red-50 px-3 py-2 text-red-900 font-semibold">⚠ 這裡已經有一份資料庫（db.sqlite 或 db.json），不會覆蓋；請選空的資料夾，或建一個新資料夾</p>' : ''}
      <div class="flex gap-3 pt-1">
        <button type="button" onclick="UI.closeModal()" class="flex-1 min-h-[48px] rounded-xl border-2 border-slate-400 font-semibold hover:bg-slate-100">取消</button>
        <button type="button" ${can ? '' : 'disabled'} onclick="App.storageChoose()" class="flex-1 min-h-[48px] rounded-xl font-bold ${can ? 'bg-blue-700 hover:bg-blue-800 text-white' : 'bg-slate-200 text-slate-500 cursor-not-allowed'}">${esc(p.confirm)}</button>
      </div>` : '<p class="text-slate-700">先從上面選一個磁碟或位置（NAS 要先在這台電腦連上，才會出現在這裡）。</p>'}
    </div>`;
}
