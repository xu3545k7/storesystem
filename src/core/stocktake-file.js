/**
 * 📋 盤存表檔案：.ods（每個倉庫一張工作表，跟原本的試算表一樣的版面）、.csv
 * sheets = inventory.stocktake 回傳的資料（title、label、monthText、asOf、rows、totals）
 */
import { zipStore, escapeXml as x, csvText } from '../shared/spreadsheet.js';
import { STOCKTAKE_HEADERS, sheetName } from './stocktake.js';

const NS = [
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"',
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"',
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"',
  'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"',
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"',
  'xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2"',
].join(' ');

const BORDER = 'fo:border="0.75pt solid #000000"';
const cellStyle = (name, { align = 'start', bold = false, size = '', border = true, bg = '', wrap = false } = {}) => `
  <style:style style:name="${name}" style:family="table-cell">
    <style:table-cell-properties style:vertical-align="middle" ${border ? BORDER : ''} ${bg ? `fo:background-color="${bg}"` : ''} ${wrap ? 'fo:wrap-option="wrap"' : ''}/>
    <style:paragraph-properties fo:text-align="${align}"/>
    <style:text-properties ${bold ? 'fo:font-weight="bold" style:font-weight-asian="bold"' : ''} ${size ? `fo:font-size="${size}" style:font-size-asian="${size}"` : ''}/>
  </style:style>`;

// 欄寬加起來 18cm：A4 直式、左右各留 1.5cm 剛好一頁寬
const COLUMNS = [['co1', '1.1cm'], ['co2', '5.6cm'], ['co3', '1.3cm'], ['co4', '1.8cm'], ['co5', '2.8cm']];
const COLUMN_STYLES = ['co1', 'co2', 'co3', 'co4', 'co4', 'co4', 'co4', 'co5'];

const STYLES = `
  ${COLUMNS.map(([n, w]) => `<style:style style:name="${n}" style:family="table-column"><style:table-column-properties style:column-width="${w}"/></style:style>`).join('')}
  <style:style style:name="ro1" style:family="table-row"><style:table-row-properties style:row-height="1cm" style:use-optimal-row-height="false"/></style:style>
  <style:style style:name="ro2" style:family="table-row"><style:table-row-properties style:row-height="0.75cm" style:use-optimal-row-height="false"/></style:style>
  <style:style style:name="ro3" style:family="table-row"><style:table-row-properties style:row-height="0.7cm" style:use-optimal-row-height="true"/></style:style>
  <style:style style:name="ta1" style:family="table" style:master-page-name="Default"><style:table-properties table:display="true" style:writing-mode="lr-tb"/></style:style>
  ${cellStyle('ceTitle', { align: 'center', bold: true, size: '16pt', border: false })}
  ${cellStyle('ceLabel', { bold: true, size: '12pt', border: false })}
  ${cellStyle('ceMonth', { align: 'end', size: '12pt', border: false })}
  ${cellStyle('ceHead', { align: 'center', bold: true, bg: '#e7e6e6' })}
  ${cellStyle('ceText', { wrap: true })}
  ${cellStyle('ceCenter', { align: 'center' })}
  ${cellStyle('ceNum', { align: 'end' })}
  ${cellStyle('ceTotal', { align: 'center', bold: true })}
  ${cellStyle('ceTotalNum', { align: 'end', bold: true })}`;

const text = (v, style, extra = '') => `<table:table-cell table:style-name="${style}" office:value-type="string" ${extra}><text:p>${x(v)}</text:p></table:table-cell>`;
const number = (v, style, formula = '') => `<table:table-cell table:style-name="${style}" ${formula ? `table:formula="${x(formula)}"` : ''} office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>`;
const blank = (style) => `<table:table-cell table:style-name="${style}"/>`;
const covered = (n) => `<table:covered-table-cell table:number-columns-repeated="${n}"/>`;

/** 一個倉庫一張工作表 */
function sheetXml(s, title, names) {
  let name = sheetName(s.label, s.asOf);
  for (let i = 2; names.has(name); i += 1) name = `${sheetName(s.label, s.asOf).slice(0, 28)}(${i})`;
  names.add(name);
  const first = 4; // 第 4 列開始是品項
  const last = first + s.rows.length - 1;
  const data = s.rows.map((r, i) => {
    const n = first + i;
    return `<table:table-row table:style-name="ro3">
      ${number(r.no, 'ceCenter')}${text(r.name, 'ceText')}${text(r.unit, 'ceCenter')}
      ${number(r.opening, 'ceNum')}
      ${r.in ? number(r.in, 'ceNum') : blank('ceNum')}
      ${r.out ? number(r.out, 'ceNum') : blank('ceNum')}
      ${number(r.closing, 'ceNum', `of:=[.D${n}]+[.E${n}]-[.F${n}]`)}
      ${r.note ? text(r.note, 'ceText') : blank('ceText')}
    </table:table-row>`;
  }).join('');
  const sum = (col, v) => (s.rows.length ? number(v, 'ceTotalNum', `of:=SUM([.${col}${first}:.${col}${last}])`) : number(v, 'ceTotalNum'));
  return `
  <table:table table:name="${x(name)}" table:style-name="ta1">
    ${COLUMN_STYLES.map((c) => `<table:table-column table:style-name="${c}"/>`).join('')}
    <table:table-row table:style-name="ro1">${text(title, 'ceTitle', 'table:number-columns-spanned="8" table:number-rows-spanned="1"')}${covered(7)}</table:table-row>
    <table:table-row table:style-name="ro2">
      ${text(`《${s.label}》`, 'ceLabel', 'table:number-columns-spanned="3" table:number-rows-spanned="1"')}${covered(2)}
      <table:table-cell table:number-columns-repeated="2"/>
      ${text(s.monthText, 'ceMonth', 'table:number-columns-spanned="3" table:number-rows-spanned="1"')}${covered(2)}
    </table:table-row>
    <table:table-header-rows><table:table-row table:style-name="ro2">${STOCKTAKE_HEADERS.map((h) => text(h, 'ceHead')).join('')}</table:table-row></table:table-header-rows>
    ${data}
    <table:table-row table:style-name="ro2">
      ${text('總 計', 'ceTotal', 'table:number-columns-spanned="3" table:number-rows-spanned="1"')}${covered(2)}
      ${sum('D', s.totals.opening)}${sum('E', s.totals.in)}${sum('F', s.totals.out)}${sum('G', s.totals.closing)}${blank('ceTotal')}
    </table:table-row>
  </table:table>`;
}

const MANIFEST = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
 <manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>
 <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
 <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;

// 列印：A4 直式、置中、每頁重複表頭、頁尾印頁碼
const PAGE_STYLES = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles ${NS} office:version="1.2">
 <office:automatic-styles>
  <style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" style:print-orientation="portrait"
    fo:margin-top="1.2cm" fo:margin-bottom="1cm" fo:margin-left="1.5cm" fo:margin-right="1.5cm" style:table-centering="horizontal" style:print="objects charts drawings zero-values"/></style:page-layout>
 </office:automatic-styles>
 <office:master-styles>
  <style:master-page style:name="Default" style:page-layout-name="pm1">
   <style:header style:display="false"/>
   <style:footer><text:p>第 <text:page-number>1</text:page-number> 頁</text:p></style:footer>
  </style:master-page>
 </office:master-styles>
</office:document-styles>`;

/**
 * @param {Object[]} sheets inventory.stocktake 的結果（一個倉庫一個）
 * @param {{ title: string }} opts
 * @returns {Uint8Array} .ods 檔案內容
 */
export function stocktakeOds(sheets, { title }, at = new Date()) {
  const names = new Set();
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${NS} office:version="1.2">
 <office:automatic-styles>${STYLES}</office:automatic-styles>
 <office:body><office:spreadsheet>${sheets.map((s) => sheetXml(s, title, names)).join('')}</office:spreadsheet></office:body>
</office:document-content>`;
  return zipStore([
    { name: 'mimetype', data: 'application/vnd.oasis.opendocument.spreadsheet' },
    { name: 'META-INF/manifest.xml', data: MANIFEST },
    { name: 'styles.xml', data: PAGE_STYLES },
    { name: 'content.xml', data: content },
  ], at);
}

/** .csv：好幾個倉庫就一段一段接下去（中間空一列），匯入時一樣看得懂 */
export function stocktakeCsv(sheets, { title }) {
  const rows = [];
  sheets.forEach((s, i) => {
    if (i) rows.push([]);
    rows.push([title]);
    rows.push([`《${s.label}》`, '', '', '', '', s.monthText]);
    rows.push(STOCKTAKE_HEADERS);
    s.rows.forEach((r) => rows.push([r.no, r.name, r.unit, r.opening, r.in || '', r.out || '', r.closing, r.note]));
    rows.push(['總 計', '', '', s.totals.opening, s.totals.in, s.totals.out, s.totals.closing, '']);
  });
  return csvText(rows);
}

/** 檔名：盤存表_115年12月.ods */
export const stocktakeFileName = (month, ext) => {
  const [y, m] = String(month).split('-').map(Number);
  return `盤存表_${y - 1911}年${m}月.${ext}`;
};
