/**
 * 試算表檔案（不需要外部套件）
 *   寫：zipStore（.ods 用，不壓縮）、csvText
 *   讀：readSpreadsheet(file) → .ods／.xlsx／.csv 的每一張工作表（二維陣列：數字欄是 number，其餘是字串）
 * 解壓縮用瀏覽器內建的 DecompressionStream；XML 用簡單的掃描器（不靠 DOMParser，後端測試也能跑）
 */

/* ---------------- ZIP ---------------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

const utf8 = (s) => new TextEncoder().encode(s);

/**
 * 打包成 zip（不壓縮；.ods 規定 mimetype 要第一個、不壓縮）
 * @param {{ name: string, data: string|Uint8Array }[]} files
 * @returns {Uint8Array}
 */
export function zipStore(files, at = new Date()) {
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  const date = ((at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = utf8(f.name);
    const data = typeof f.data === 'string' ? utf8(f.data) : f.data;
    const crc = crc32(data);
    const flags = /[^\x20-\x7e]/.test(f.name) ? 0x0800 : 0;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 10, true);
    local.setUint16(6, flags, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 10, true);
    cd.setUint16(8, flags, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at2 = 0;
  for (const p of all) { out.set(p, at2); at2 += p.length; }
  return out;
}

const NOT_SPREADSHEET = '看不懂這個檔案，請選 .ods、.xlsx 或 .csv 的試算表';

/** 讀 zip 目錄：回傳 { names, read(name) → Promise<Uint8Array> } */
export function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error(NOT_SPREADSHEET);
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries = new Map();
  const dec = new TextDecoder();
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > bytes.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error(NOT_SPREADSHEET);
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const n = dv.getUint16(p + 28, true);
    const e = dv.getUint16(p + 30, true);
    const c = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    entries.set(dec.decode(bytes.subarray(p + 46, p + 46 + n)), { method, csize, local });
    p += 46 + n + e + c;
  }
  return {
    names: [...entries.keys()],
    async read(name) {
      const en = entries.get(name);
      if (!en) return null;
      const start = en.local + 30 + dv.getUint16(en.local + 26, true) + dv.getUint16(en.local + 28, true);
      const data = bytes.subarray(start, start + en.csize);
      if (en.method === 0) return data;
      if (en.method !== 8) throw new Error('檔案用了不支援的壓縮方式，請用 LibreOffice／Excel 另存一次再試');
      return inflateRaw(data);
    },
  };
}

async function inflateRaw(data) {
  if (typeof DecompressionStream === 'undefined') throw new Error('這個瀏覽器不能讀 .ods／.xlsx，請更新瀏覽器，或把檔案另存成 .csv');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/* ---------------- XML ---------------- */

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export const unescapeXml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return ENTITIES[e] ?? m;
  const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  try { return String.fromCodePoint(code); } catch { return ''; }
});
export const escapeXml = (s) => String(s ?? '')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const TOKEN = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[?!][^>]*>|<(\/?)([^\s>/]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** 依序丟出 { open, close, name, attrs, self } 或 { text } */
function scan(xml, on) {
  TOKEN.lastIndex = 0;
  let m;
  while ((m = TOKEN.exec(xml))) {
    if (m[1] !== undefined) { on({ text: m[1] }); continue; }
    if (m[6] !== undefined) { on({ text: unescapeXml(m[6]) }); continue; }
    if (!m[3]) continue; // 註解、宣告
    if (m[2] === '/') { on({ close: true, name: m[3] }); continue; }
    const attrs = {};
    if (m[4]) {
      ATTR.lastIndex = 0;
      let a;
      while ((a = ATTR.exec(m[4]))) attrs[a[1]] = unescapeXml(a[2] ?? a[3] ?? '');
    }
    on({ open: true, name: m[3], attrs, self: m[5] === '/' });
    if (m[5] === '/') on({ close: true, name: m[3] });
  }
}

const MAX_ROWS = 20000;
const MAX_REPEAT = 1000;
const local = (name) => name.slice(name.indexOf(':') + 1);

/** ODS content.xml → [{ name, rows }] */
export function odsTables(xml) {
  const tables = [];
  let table = null;
  let row = null;
  let rowRepeat = 1;
  let emptyRows = 0;
  let cell = null;
  let emptyCells = 0;
  let skip = 0; // 註解（office:annotation）裡的字不算
  let para = 0;
  let inP = 0; // 只收段落（text:p）裡的字，排版用的空白不算
  const finishCell = () => {
    const text = cell.text.join('');
    const value = cell.value !== null ? cell.value : text;
    if (value === '') emptyCells += cell.repeat;
    else {
      for (let i = 0; i < emptyCells; i += 1) row.push('');
      emptyCells = 0;
      for (let i = 0; i < Math.min(cell.repeat, MAX_REPEAT); i += 1) row.push(value);
    }
    cell = null;
  };
  scan(xml, (t) => {
    if (t.open) {
      if (t.name === 'office:annotation') { skip += 1; return; }
      if (t.name === 'table:table') { table = { name: t.attrs['table:name'] || `工作表${tables.length + 1}`, rows: [] }; tables.push(table); emptyRows = 0; return; }
      if (!table) return;
      if (t.name === 'table:table-row') { row = []; emptyCells = 0; rowRepeat = Number(t.attrs['table:number-rows-repeated']) || 1; return; }
      if ((t.name === 'table:table-cell' || t.name === 'table:covered-table-cell') && row) {
        const type = t.attrs['office:value-type'];
        let value = null;
        if (['float', 'percentage', 'currency'].includes(type) && t.attrs['office:value'] !== undefined) value = Number(t.attrs['office:value']);
        else if (type === 'date') value = t.attrs['office:date-value'] || null;
        else if (type === 'boolean') value = t.attrs['office:boolean-value'] === 'true' ? 'TRUE' : 'FALSE';
        cell = { repeat: Number(t.attrs['table:number-columns-repeated']) || 1, value, text: [] };
        para = 0;
        inP = 0;
        return;
      }
      if (!cell || skip) return;
      if (t.name === 'text:p' || t.name === 'text:h') { if (para) cell.text.push('\n'); para += 1; inP += 1; return; }
      if (t.name === 'text:s') { cell.text.push(' '.repeat(Number(t.attrs['text:c']) || 1)); return; }
      if (t.name === 'text:tab') { cell.text.push('\t'); return; }
      if (t.name === 'text:line-break') cell.text.push('\n');
      return;
    }
    if (t.close) {
      if (t.name === 'office:annotation') { skip = Math.max(0, skip - 1); return; }
      if (t.name === 'text:p' || t.name === 'text:h') { inP = Math.max(0, inP - 1); return; }
      if ((t.name === 'table:table-cell' || t.name === 'table:covered-table-cell') && cell) { finishCell(); return; }
      if (t.name === 'table:table-row' && row && table) {
        if (!row.length) emptyRows += rowRepeat;
        else {
          for (let i = 0; i < emptyRows && table.rows.length < MAX_ROWS; i += 1) table.rows.push([]);
          emptyRows = 0;
          for (let i = 0; i < Math.min(rowRepeat, MAX_REPEAT) && table.rows.length < MAX_ROWS; i += 1) table.rows.push(row.slice());
        }
        row = null;
        return;
      }
      if (t.name === 'table:table') table = null;
      return;
    }
    if (cell && !skip && inP && t.text !== undefined) cell.text.push(t.text.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' '));
  });
  return tables;
}

/** 'AB12' → 欄 27（從 0 開始） */
const colOf = (ref) => {
  const letters = String(ref || '').match(/^[A-Z]+/i)?.[0].toUpperCase() || '';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/** xlsx 共用字串表 */
function xlsxStrings(xml) {
  const list = [];
  let cur = null;
  let inT = false;
  let ph = 0;
  scan(xml, (t) => {
    const n = t.name && local(t.name);
    if (t.open) {
      if (n === 'si') cur = [];
      else if (n === 'rPh') ph += 1;
      else if (n === 't' && !t.self) inT = true;
    } else if (t.close) {
      if (n === 'si') { list.push(cur.join('')); cur = null; } else if (n === 'rPh') ph -= 1; else if (n === 't') inT = false;
    } else if (cur && inT && !ph) cur.push(t.text);
  });
  return list;
}

/** xlsx 一張工作表 → rows */
function xlsxSheet(xml, strings) {
  const rows = [];
  let r = -1;
  let c = -1;
  let cell = null;
  let tag = '';
  scan(xml, (t) => {
    const n = t.name && local(t.name);
    if (t.open) {
      if (n === 'row') { r = t.attrs.r ? Number(t.attrs.r) - 1 : r + 1; c = -1; return; }
      if (n === 'c') { c = t.attrs.r ? colOf(t.attrs.r) : c + 1; cell = { type: t.attrs.t || 'n', v: '', is: '' }; tag = ''; return; }
      if (cell && (n === 'v' || n === 't')) tag = n;
      return;
    }
    if (t.close) {
      if (n === 'c' && cell) {
        let value = '';
        if (cell.type === 's') value = strings[Number(cell.v)] ?? '';
        else if (cell.type === 'inlineStr') value = cell.is;
        else if (cell.type === 'b') value = cell.v === '1' ? 'TRUE' : 'FALSE';
        else if (cell.type === 'str' || cell.type === 'e') value = cell.v;
        else if (cell.v !== '') value = Number(cell.v);
        if (value !== '' && r >= 0 && r < MAX_ROWS && c >= 0 && c < 200) {
          while (rows.length <= r) rows.push([]);
          const row = rows[r];
          while (row.length < c) row.push('');
          row[c] = value;
        }
        cell = null;
        return;
      }
      if (n === 'v' || n === 't') tag = '';
      return;
    }
    if (!cell) return;
    if (tag === 'v') cell.v += t.text;
    else if (tag === 't') cell.is += t.text;
  });
  return rows;
}

async function xlsxTables(zip) {
  const text = async (name) => { const b = await zip.read(name); return b ? new TextDecoder().decode(b) : ''; };
  const strings = xlsxStrings(await text('xl/sharedStrings.xml'));
  const rels = {};
  scan(await text('xl/_rels/workbook.xml.rels'), (t) => {
    if (t.open && local(t.name) === 'Relationship') {
      const target = t.attrs.Target || '';
      rels[t.attrs.Id] = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    }
  });
  const sheets = [];
  scan(await text('xl/workbook.xml'), (t) => {
    if (t.open && local(t.name) === 'sheet') {
      const rid = Object.keys(t.attrs).find((k) => /(^|:)id$/.test(k) && k !== 'sheetId');
      sheets.push({ name: t.attrs.name || `工作表${sheets.length + 1}`, path: rels[t.attrs[rid]] || `xl/worksheets/sheet${sheets.length + 1}.xml` });
    }
  });
  const out = [];
  for (const s of sheets) out.push({ name: s.name, rows: xlsxSheet(await text(s.path), strings) });
  return out;
}

/* ---------------- CSV ---------------- */

/** 文字檔解碼：UTF-8（有沒有 BOM 都可以），不是的話當成 Big5（Excel 存的中文 CSV） */
export function decodeText(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    try { return new TextDecoder('big5').decode(bytes); } catch { return new TextDecoder().decode(bytes); }
  }
}

/** CSV／TSV → rows（逗號、Tab、分號自動判斷；數字留字串，交給使用端判斷） */
export function parseCsv(text) {
  const firstLine = (text.split(/\r?\n/).find((l) => l.trim()) || '').replace(/"[^"]*"/g, '');
  const counts = [',', '\t', ';'].map((d) => [d, firstLine.split(d).length]);
  const sep = counts.sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
      if (rows.length >= MAX_ROWS) return rows.map(unguard);
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map(unguard);
}
/** 匯出時為了不讓 Excel 當成公式，開頭加了 ' → 讀回來拿掉 */
const unguard = (row) => row.map((c) => (/^'[=+\-@]/.test(c) ? c.slice(1) : c));

/** rows → CSV 文字（文字欄開頭是 = + - @ 時加 '，避免被當成公式） */
export function csvText(rows) {
  const cell = (v) => {
    if (typeof v === 'number') return String(v);
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

/* ---------------- 讀檔 ---------------- */

export const NUMBERS_FILE = '這是 Numbers 檔（.numbers），系統讀不了。請在 Numbers 打開它 → 選單「檔案」→「輸出至」→「Excel…」→ 存好後選那個 .xlsx 檔匯入。';

/**
 * @param {Uint8Array} bytes
 * @param {string} fileName
 * @returns {Promise<{ kind: 'ods'|'xlsx'|'csv', sheets: { name: string, rows: Array<Array<string|number>> }[] }>}
 */
export async function readSpreadsheetBytes(bytes, fileName = '') {
  const ext = (String(fileName).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  const isZip = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  // Mac 的 Numbers 檔（.numbers）是 Apple 自己的格式，讀不了：請先輸出成 Excel
  if (ext === 'numbers') throw new Error(NUMBERS_FILE);
  if (ext === 'xls' || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) throw new Error('舊的 .xls 格式讀不了，請用 Excel 或 LibreOffice「另存新檔」成 .xlsx 或 .ods 再匯入');
  if (isZip) {
    const zip = unzip(bytes);
    if (zip.names.includes('content.xml')) {
      const xml = new TextDecoder().decode(await zip.read('content.xml'));
      return { kind: 'ods', sheets: odsTables(xml) };
    }
    if (zip.names.includes('xl/workbook.xml')) return { kind: 'xlsx', sheets: await xlsxTables(zip) };
    throw new Error(NOT_SPREADSHEET);
  }
  if (['ods', 'xlsx', 'numbers', 'pdf', 'doc', 'docx'].includes(ext)) throw new Error(NOT_SPREADSHEET);
  const text = decodeText(bytes);
  if (text.includes('\u0000')) throw new Error(NOT_SPREADSHEET);
  return { kind: 'csv', sheets: [{ name: String(fileName).replace(/\.[^.]+$/, '') || 'CSV', rows: parseCsv(text) }] };
}

/** 瀏覽器的 File → readSpreadsheetBytes */
export async function readSpreadsheet(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error('檔案太大（超過 20 MB）');
  return readSpreadsheetBytes(new Uint8Array(await file.arrayBuffer()), file.name);
}
