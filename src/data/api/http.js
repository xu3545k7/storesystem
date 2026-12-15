/**
 * fetch 包裝：統一 JSON、登入憑證與錯誤格式
 *
 * 身分驗證建議採用後端發的 httpOnly cookie（前端 JS 讀不到，較安全），
 * 因此這裡只需 credentials: 'include'，不在前端保存 token。
 *
 * 後端錯誤回應格式（見 docs/api.md）：
 *   { "error": { "code": "FORBIDDEN", "message": "您沒有執行此動作的權限", "details": { ... } } }
 */
import { AppError } from '../../shared/errors.js';

export function createHttp(baseUrl) {
  let version = ''; // 🆕 伺服器的程式版本：換了（更新後重新啟動）→ 通知畫面提醒重新整理
  const seeVersion = (res) => {
    const v = res.headers?.get?.('X-Storesystem-Version') || '';
    if (!v) return;
    if (version && v !== version) window.dispatchEvent(new CustomEvent('storesystem:updated', { detail: { from: version, to: v } }));
    version = v;
  };
  async function request(method, path, body) {
    let res;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method,
        credentials: 'include',
        headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new AppError('無法連線到伺服器，請檢查網路後再試', 0, 'NETWORK_ERROR');
    }
    seeVersion(res);
    if (res.status === 204) return null;
    const payload = await res.json().catch(() => null);
    if (!res.ok) {
      const e = payload?.error || {};
      throw new AppError(e.message || `伺服器錯誤（${res.status}）`, res.status, e.code || 'HTTP_ERROR', e.details || null);
    }
    return payload;
  }

  return {
    get: (path) => request('GET', path),
    post: (path, body = {}) => request('POST', path, body),
    put: (path, body) => request('PUT', path, body),
    patch: (path, body) => request('PATCH', path, body),
    del: (path) => request('DELETE', path),
  };
}

/** { workflowId: 'x', status: '', fields: { item: 'a' } } → '?workflowId=x&fields=%7B...%7D'（物件以 JSON 傳送） */
export const toQueryString = (params = {}) => {
  const entries = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '' && !(typeof v === 'object' && !Object.keys(v).length))
    .map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)]);
  const qs = new URLSearchParams(entries);
  const s = qs.toString();
  return s ? `?${s}` : '';
};
