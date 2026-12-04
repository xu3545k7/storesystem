/**
 * 一般表格 → 試算表檔案（📊 報表匯出用）
 *   .ods：Excel、LibreOffice、Google 試算表都打得開；一張表一個工作表，第一列標題、第二列欄名，數字是真的數字（可以加總）
 *   .csv：一張接一張，中間空一列
 * sheets：[{ name: '工作表名稱', title: '標題', headers: ['品項', '數量'], rows: [['紙尿褲', 5]], widths?: ['5cm', '2cm'] }]
 */
import { zipStore, escapeXml as x, csvText } from '../shared/spreadsheet.js';

const NS = [
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"',
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"',
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"',
  'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"',
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"',
].join(' ');

const MANIFEST = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
 <manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>
 <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;

const STYLES = `
  <style:style style:name="ceTitle" style:family="table-cell"><style:text-properties fo:font-weight="bold" style:font-weight-asian="bold" fo:font-size="14pt" style:font-size-asian="14pt"/></style:style>
  <style:style style:name="ceHead" style:family="table-cell"><style:table-cell-properties fo:background-color="#e7e6e6" fo:border="0.75pt solid #000000"/><style:text-properties fo:font-weight="bold" style:font-weight-asian="bold"/></style:style>
  <style:style style:name="ceCell" style:family="table-cell"><style:table-cell-properties fo:border="0.75pt solid #000000" fo:wrap-option="wrap"/></style:style>`;

const cell = (v, style) => (typeof v === 'number' && Number.isFinite(v)
  ? `<table:table-cell table:style-name="${style}" office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>`
  : `<table:table-cell table:style-name="${style}" office:value-type="string"><text:p>${x(v ?? '')}</text:p></table:table-cell>`);

/** 工作表名稱不能有 []*?:/\，最多 31 字，不能重複 */
function sheetNames(sheets) {
  const used = new Set();
  return sheets.map((s, i) => {
    const base = String(s.name || `工作表${i + 1}`).replace(/[[\]*?:/\\]/g, '').slice(0, 28) || `工作表${i + 1}`;
    let n = base;
    for (let k = 2; used.has(n); k += 1) n = `${base}(${k})`;
    used.add(n);
    return n;
  });
}

/** @returns {Uint8Array} */
export function tablesOds(sheets, at = new Date()) {
  const names = sheetNames(sheets);
  const colStyles = [];
  const tables = sheets.map((s, si) => {
    const cols = (s.widths || s.headers.map(() => '3cm')).map((w, ci) => {
      const name = `co${si}_${ci}`;
      colStyles.push(`<style:style style:name="${name}" style:family="table-column"><style:table-column-properties style:column-width="${w}"/></style:style>`);
      return `<table:table-column table:style-name="${name}"/>`;
    }).join('');
    return `<table:table table:name="${x(names[si])}">${cols}
      <table:table-row>${cell(s.title || names[si], 'ceTitle')}</table:table-row>
      <table:table-row>${s.headers.map((h) => cell(h, 'ceHead')).join('')}</table:table-row>
      ${s.rows.map((r) => `<table:table-row>${r.map((v) => cell(v, 'ceCell')).join('')}</table:table-row>`).join('')}
    </table:table>`;
  }).join('');
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${NS} office:version="1.2">
 <office:automatic-styles>${STYLES}${colStyles.join('')}</office:automatic-styles>
 <office:body><office:spreadsheet>${tables}</office:spreadsheet></office:body>
</office:document-content>`;
  return zipStore([
    { name: 'mimetype', data: 'application/vnd.oasis.opendocument.spreadsheet' },
    { name: 'META-INF/manifest.xml', data: MANIFEST },
    { name: 'content.xml', data: content },
  ], at);
}

export function tablesCsv(sheets) {
  const rows = [];
  sheets.forEach((s, i) => {
    if (i) rows.push([]);
    rows.push([s.title || s.name || '']);
    rows.push(s.headers);
    s.rows.forEach((r) => rows.push(r));
  });
  return csvText(rows);
}
