/**
 * 系統設定 — 切換資料來源只需要改這個檔案
 */
/**
 * 由後端（server/server.py）提供網頁時，會在 index.html 加上 <meta name="wf-data-source" content="api">，
 * 自動切換成 'api' 模式；直接開檔案或用 serve.py 時維持 'local'（原型）
 */
const DATA_SOURCE_FROM_PAGE = typeof document !== 'undefined'
  ? document.querySelector('meta[name="wf-data-source"]')?.content || '' : '';

export const CONFIG = Object.freeze({
  /**
   * 資料來源
   *  'local'：瀏覽器 localStorage 假資料（目前的原型模式）
   *  'api'  ：連接後端 REST API（規格見 docs/api.md，資料表見 db/schema.sql）
   */
  DATA_SOURCE: DATA_SOURCE_FROM_PAGE || 'local',

  /** 'api' 模式的後端位址 */
  API_BASE_URL: '/api',

  /** 'api' 模式檢查新通知的間隔（毫秒）；local 模式是其他分頁一寫入就即時更新 */
  LIVE_POLL_MS: 15000,

  /** 'api' 模式：多久沒有操作就自動登出（分鐘；護理站共用電腦）。0 = 不自動登出 */
  IDLE_LOGOUT_MIN: 30,

  /** 'local' 模式在 localStorage 使用的鍵名前綴（資料格式改版時遞增，會重新載入假資料） */
  STORAGE_PREFIX: 'wfproto.v9.',

  /** true 時登入頁可展開「測試帳號」提示（正式環境務必為 false） */
  DEMO_MODE: false,
  DEMO_ACCOUNTS: ['wang', 'chen', 'zhang', 'lin', 'li', 'zhou', 'admin'],
  DEMO_PASSWORD: '1234',
});
