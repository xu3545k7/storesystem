/** DOM 與 HTML 小工具 */

export const $ = (selector, root = document) => root.querySelector(selector);

/** 跳脫 HTML，所有使用者輸入在放進 innerHTML 前都必須經過這裡 */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

/**
 * 放進 onclick="App.x(…)" 的「文字」參數（名稱、分類等使用者打的字）：先轉成 JS 字串，再跳脫 HTML
 * 只用 esc 不夠：瀏覽器會先把 &#39; 還原成 '，名稱裡有 ' 就能跳出字串執行程式碼
 * id、內部代碼（只有英數字）可以照舊用 '${esc(id)}'
 */
export const jsArg = (s) => esc(JSON.stringify(String(s ?? '')));
