/**
 * 後端引擎的「瀏覽器環境」替身（一定要最先載入）
 *
 * src/data/local/ 的程式原本跑在瀏覽器，用 localStorage 存資料、sessionStorage 記登入者。
 * 在伺服器上：
 *   localStorage   → 記憶體裡的一張表；每次請求後把改過的鍵交給 Python 寫進資料庫（server/data/db.sqlite）
 *   sessionStorage → 只記「這個請求是誰」：由 Python 依 HttpOnly cookie 查出登入者後傳進來
 */
const store = new Map();
const dirty = new Set();
let sessionUserId = null;
let sessionChanged = false;

// 用 defineProperty 蓋過去：新版 Node.js 本身有 localStorage（唯讀的 getter），直接指定會出錯
const define = (name, value) => {
  try { Object.defineProperty(globalThis, name, { value, writable: true, configurable: true, enumerable: true }); }
  catch { globalThis[name] = value; }
};

define('localStorage', {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); dirty.add(k); },
  removeItem: (k) => { store.delete(k); dirty.add(k); },
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
  clear: () => { [...store.keys()].forEach((k) => dirty.add(k)); store.clear(); },
});

/** 只有「目前登入者」這一個鍵：登入時寫入、登出時清掉，由 Python 換成 cookie */
define('sessionStorage', {
  getItem: (k) => (String(k).endsWith('session') ? sessionUserId : null),
  setItem: (k, v) => { if (String(k).endsWith('session')) { sessionUserId = String(v); sessionChanged = true; } },
  removeItem: (k) => { if (String(k).endsWith('session')) { sessionUserId = null; sessionChanged = true; } },
});

// 即時更新（其他分頁寫入）在伺服器上用不到
define('window', { addEventListener() {}, removeEventListener() {} });

// jsc 沒有 TextEncoder（產生 .xlsx 等試算表檔要用）：只需要 UTF-8 編碼
if (typeof globalThis.TextEncoder === 'undefined') {
  define('TextEncoder', class TextEncoder {
    get encoding() { return 'utf-8'; }
    encode(str = '') {
      const s = String(str); const out = [];
      for (let i = 0; i < s.length; i += 1) {
        let c = s.codePointAt(i);
        if (c > 0xffff) i += 1;
        if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
        if (c < 0x80) out.push(c);
        else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
        else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      }
      return new Uint8Array(out);
    }
  });
}

export const bridge = {
  /** 啟動時載入資料檔 */
  load(data = {}) {
    store.clear();
    Object.entries(data).forEach(([k, v]) => store.set(k, v));
    dirty.clear();
  },
  raw: (k) => store.get(k),
  /** 這次請求改過的鍵：{ 鍵: 值 }，刪除的是 null */
  takeChanges() {
    const out = {};
    dirty.forEach((k) => { out[k] = store.has(k) ? store.get(k) : null; });
    dirty.clear();
    return out;
  },
  beginRequest(userId) { sessionUserId = userId || null; sessionChanged = false; },
  endRequest: () => ({ changed: sessionChanged, userId: sessionUserId }),
};
