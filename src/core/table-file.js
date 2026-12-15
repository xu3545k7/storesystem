/**
 * 一般表格 → 試算表檔案（📊 報表匯出用）
 *   .ods：Excel、LibreOffice、Google 試算表都打得開；一張表一個工作表，第一列標題、第二列欄名，數字是真的數字（可以加總）
 *   .csv：一張接一張，中間空一列
 *   .xlsx：Excel 原生格式（tablesXlsx）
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

/* ---------------- .xlsx（Excel 原生格式） ---------------- */

const XLSX_TYPES = (n) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${Array.from({ length: n }, (_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n')}
</Types>`;

const XLSX_ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

/* 0 一般、1 標題（粗體 14）、2 欄名（灰底粗體框線）、3 內容（框線、換行） */
const XLSX_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7E6E6"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color auto="1"/></left><right style="thin"><color auto="1"/></right><top style="thin"><color auto="1"/></top><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

const colName = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
/* 寬度 '3cm' → Excel 字元寬（約 1cm ≈ 4.6 字） */
const xlsxWidth = (w) => { const m = /^([\d.]+)\s*cm$/.exec(String(w)); return m ? Math.max(4, Math.round(Number(m[1]) * 4.6 * 10) / 10) : 14; };
const xcell = (ref, v, s) => (typeof v === 'number' && Number.isFinite(v)
  ? `<c r="${ref}" s="${s}"><v>${v}</v></c>`
  : `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${x(v ?? '')}</t></is></c>`);

/** 同 tablesOds 的 sheets → .xlsx（Excel 直接開；第一列標題、第二列欄名凍結） @returns {Uint8Array} */
export function tablesXlsx(sheets, at = new Date()) {
  const names = sheetNames(sheets);
  const files = [
    { name: '[Content_Types].xml', data: XLSX_TYPES(sheets.length) },
    { name: '_rels/.rels', data: XLSX_ROOT_RELS },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${
  names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${
  names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: XLSX_STYLES },
  ];
  sheets.forEach((s, si) => {
    const widths = s.widths || s.headers.map(() => '3cm');
    const top = s.noTitle ? 0 : 1; // noTitle：不要標題列，第一列就是欄名（給人填的範本）
    // onlyColumns：後面用不到的欄藏起來，打開只看到要填的那幾欄
    const rows = [
      ...(top ? [`<row r="1">${xcell('A1', s.title || names[si], 1)}</row>`] : []),
      `<row r="${top + 1}">${s.headers.map((h, ci) => xcell(`${colName(ci)}${top + 1}`, h, 2)).join('')}</row>`,
      ...s.rows.map((r, ri) => `<row r="${ri + top + 2}">${r.map((v, ci) => xcell(`${colName(ci)}${ri + top + 2}`, v, 3)).join('')}</row>`),
      // footer：最下面的合計列（粗體，跟欄名同一個樣式）
      ...(s.footer && s.rows.length ? [`<row r="${s.rows.length + top + 2}">${s.footer.map((v, ci) => xcell(`${colName(ci)}${s.rows.length + top + 2}`, v, 2)).join('')}</row>`] : []),
    ];
    files.push({ name: `xl/worksheets/sheet${si + 1}.xml`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"${si ? '' : ' tabSelected="1"'}><pane ySplit="${top + 1}" topLeftCell="A${top + 2}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${
  widths.map((w, ci) => `<col min="${ci + 1}" max="${ci + 1}" width="${xlsxWidth(w)}" customWidth="1"/>`).join('')}${
  s.onlyColumns ? `<col min="${widths.length + 1}" max="16384" width="9" hidden="1" customWidth="1"/>` : ''}</cols><sheetData>${rows.join('')}</sheetData></worksheet>` });
  });
  return zipStore(files, at);
}
