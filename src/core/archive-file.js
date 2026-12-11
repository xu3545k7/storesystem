/**
 * 存成檔案（💽 存放位置 → 「歸檔與申請紀錄存成檔案」打開時，後端把單據寫到指定資料夾，例如 NAS）
 *   電子歸檔／…／<歸檔日>／：每張電子歸檔的單據；申請紀錄／<年>／<申請日>／：每一張申請單
 *   一張單一個 .html：瀏覽器、Word 都打得開，不需要本系統也看得懂；樣式寫在檔案裡，可以直接列印
 *   每天的資料夾裡一份「清冊_<日期>.xlsx」（當天的）；最上層「歸檔清冊.xlsx」是全部電子歸檔
 * 純函式：伺服器（server/engine.mjs）和測試都用這一份
 */
import { escapeXml as esc } from '../shared/spreadsheet.js';
import { fmtDate, fmtTime } from '../shared/time.js';
import { archiveFilePath, recordFilePath, isExpired, kindOf, ARCHIVE_KINDS, wantsFile, wantsRecordFile } from '../domain/archives.js';
import { flowOf, summaryOf } from '../domain/workflows.js';
import { STATUS } from '../domain/constants.js';
import { fieldText } from '../domain/item-lines.js';
import { tablesXlsx } from './table-file.js';

const VERB = {
  submit: '送出申請', approve: '核准', reject: '駁回', execute: '完成', confirm: '確認', problem: '回報有問題', remind: '提醒確認',
  notify: '通知', assign: '分派', return: '退回補正', resubmit: '補正後重新送出', amend: '修正資料', archive: '歸檔', register: '紀錄歸檔', withdraw: '撤回',
};

export { wantsFile, wantsRecordFile };

/** 內容版本：單據有改（修正資料、補歸檔資訊）就重寫檔案 */
export function archiveFileVersion(rec) {
  const s = JSON.stringify([rec.updatedAt, rec.status, rec.archive, (rec.history || []).length, rec.data]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

const row = (k, v) => `<tr><th>${esc(k)}</th><td>${esc(v === '' || v == null ? '—' : v)}</td></tr>`;

/** 一張單的檔案內容（完整的 HTML 文件） */
export function archiveFileHtml(rec, { exportedAt = new Date().toISOString() } = {}) {
  const wf = flowOf(rec) || { name: '', fields: [] };
  const a = rec.archive;
  const history = (rec.history || []).map((h) => `<tr><td>${esc(fmtTime(h.time))}</td><td>${esc(h.actorName || '系統')}${h.onBehalfOfName ? `（代理 ${esc(h.onBehalfOfName)}）` : ''}</td><td>${esc(h.label || '')}</td><td>${esc(VERB[h.action] || h.action || '')}</td><td>${esc(h.note || '')}</td></tr>`).join('');
  return `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(a?.archiveNo || rec.id)} ${esc(wf.name)}</title>
<style>
  body{font-family:"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif;color:#111;background:#fff;max-width:860px;margin:24px auto;padding:0 16px;line-height:1.6}
  h1{font-size:22px;margin:0 0 4px} h2{font-size:17px;margin:24px 0 8px;border-bottom:2px solid #333;padding-bottom:2px}
  .meta{color:#444;margin:0 0 12px} table{width:100%;border-collapse:collapse;font-size:14px}
  th,td{border:1px solid #888;padding:5px 8px;text-align:left;vertical-align:top;white-space:pre-wrap;word-break:break-word}
  th{background:#eee;width:9em} .hist th{width:auto} .hist td:first-child{white-space:nowrap} .foot{margin-top:24px;color:#555;font-size:12px}
  @media print{body{margin:0}}
</style></head>
<body>
<h1>${esc(wf.icon || '')} ${esc(wf.name)}</h1>
<p class="meta">單號 ${esc(rec.id)}　狀態 ${esc(STATUS[rec.status]?.label || rec.status)}　流程第 ${esc(wf.version ?? '')} 版</p>
${a?.archiveNo ? `<h2>🗄️ 歸檔資訊</h2>
<table>
${row('歸檔編號', a.archiveNo)}
${row('歸檔目標', a.targetName)}
${row('存放方式', ARCHIVE_KINDS[kindOf(a)].icon + ' ' + ARCHIVE_KINDS[kindOf(a)].label)}
${a.location ? row('紙本位置', a.location) : ''}
${row('歸檔時間', fmtTime(a.archivedAt))}
${row('保存至', a.retainUntil ? fmtDate(a.retainUntil) + (isExpired(a) ? '（已逾保存期限）' : '') : '永久保存')}
</table>
` : ''}<h2>📄 申請明細</h2>
<table>
${(wf.fields || []).map((f) => row(f.label, fieldText(f, rec.data?.[f.key]))).join('\n')}
${row('申請人', rec.applicantName)}
${rec.unitName ? row('單位', rec.unitName) : ''}
${row('申請時間', fmtTime(rec.createdAt))}
${row('最後更新', fmtTime(rec.updatedAt))}
</table>
<h2>🚚 處理紀錄</h2>
<table class="hist"><tr><th>時間</th><th>處理人</th><th>步驟</th><th>動作</th><th>說明</th></tr>
${history}
</table>
<p class="foot">由行政流程系統自動存檔：${esc(fmtTime(exportedAt))}。單據之後若有修正，這個檔案會自動更新。</p>
</body></html>`;
}

/** 歸檔清冊.xlsx：依歸檔編號排序（title 給了就是當天的清冊） */
export function archiveRegisterXlsx(records, at = new Date(), title = '') {
  const list = records.filter(wantsFile).sort((x, y) => String(x.archive.archiveNo).localeCompare(String(y.archive.archiveNo)));
  return tablesXlsx([{
    name: '歸檔清冊',
    title: `${title || '電子歸檔清冊'}（共 ${list.length} 件，更新：${fmtTime(at.toISOString())}）`,
    headers: ['歸檔編號', '單號', '業務', '內容', '申請人', '單位', '歸檔目標', '歸檔日', '保存至', '狀態', '檔案'],
    widths: ['3.4cm', '3.4cm', '3.4cm', '6cm', '2.4cm', '2.6cm', '3cm', '2.4cm', '2.6cm', '1.8cm', '8cm'],
    rows: list.map((r) => [
      r.archive.archiveNo, r.id, flowOf(r)?.name || '', summaryOf(r), r.applicantName || '', r.unitName || '', r.archive.targetName || '',
      fmtDate(r.archive.archivedAt), r.archive.retainUntil ? `${fmtDate(r.archive.retainUntil)}${isExpired(r.archive) ? '（逾期）' : ''}` : '永久',
      STATUS[r.status]?.label || r.status, archiveFilePath(r).rel,
    ]),
  }], at);
}

/** 申請紀錄的清冊（每天一份）：依申請時間排序 */
export function recordRegisterXlsx(records, at = new Date(), title = '申請紀錄清冊') {
  const list = records.filter(wantsRecordFile).sort((x, y) => String(x.createdAt).localeCompare(String(y.createdAt)));
  return tablesXlsx([{
    name: '申請紀錄',
    title: `${title}（共 ${list.length} 件，更新：${fmtTime(at.toISOString())}）`,
    headers: ['申請時間', '單號', '業務', '內容', '申請人', '單位', '狀態', '最後更新', '歸檔編號', '檔案'],
    widths: ['3cm', '3.4cm', '3.4cm', '6cm', '2.4cm', '2.6cm', '1.8cm', '3cm', '3.4cm', '8cm'],
    rows: list.map((r) => [
      fmtTime(r.createdAt), r.id, flowOf(r)?.name || '', summaryOf(r), r.applicantName || '', r.unitName || '',
      STATUS[r.status]?.label || r.status, fmtTime(r.updatedAt || r.createdAt), r.archive?.archiveNo || '', recordFilePath(r).rel,
    ]),
  }], at);
}
