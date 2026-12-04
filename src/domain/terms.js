/**
 * 系統用詞：畫面與通知上的名稱，系統管理員可以在「🔤 用詞設定」修改
 *
 * 程式裡用 key 取用（例如 stock.available），沒有改過就用 default。
 */

export const TERM_DEFS = [
  { key: 'stock.available', group: '庫存數量', default: '剩餘可領', hint: '還能讓人申請的數量（倉庫實際數量 − 已申請未領），畫面上的主要數字' },
  { key: 'stock.onHand', group: '庫存數量', default: '倉庫實際數量', hint: '倉庫裡實際有的數量，包含已經有人申請、還沒領走的' },
  { key: 'stock.reserved', group: '庫存數量', default: '已申請未領', hint: '已經有人申請、還沒出庫的數量' },
  { key: 'stock.minimum', group: '庫存數量', default: '最低庫存', hint: '剩餘可領低於這個數字時提醒補貨' },
  { key: 'stock.status.ok', group: '庫存狀態', default: '充足', hint: '剩餘可領足夠' },
  { key: 'stock.status.low', group: '庫存狀態', default: '低於最低庫存', hint: '剩餘可領低於最低庫存' },
  { key: 'stock.status.empty', group: '庫存狀態', default: '已無可領', hint: '剩餘可領剛好是 0' },
  { key: 'stock.status.short', group: '庫存狀態', default: '申請量超過庫存', hint: '申請的量比倉庫實際數量還多' },
];

export const TERM_MAX_LENGTH = 12;

/** 取得用詞（沒改過就用預設） */
export const termOf = (map, key) => map?.[key] || TERM_DEFS.find((d) => d.key === key)?.default || key;

/** 只保留已知的 key；空白或跟預設一樣的就不存（等於用預設） */
export function normalizeTerms(map = {}) {
  const out = {};
  TERM_DEFS.forEach((d) => {
    const v = String(map?.[d.key] ?? '').trim().slice(0, TERM_MAX_LENGTH);
    if (v && v !== d.default) out[d.key] = v;
  });
  return out;
}
