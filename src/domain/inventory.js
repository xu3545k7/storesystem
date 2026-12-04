/**
 * 庫存：品項與進出紀錄
 *
 * 每個品項的「目前庫存」= 所有進出紀錄的結果；每筆紀錄都記下結存（balanceAfter），可完整追溯。
 *   IN      進貨登記（數量 > 0）
 *   OUT     領用出庫（由流程的「扣庫存步驟」完成時自動產生，連結單號）
 *   ADJUST  盤點調整（輸入實際數量，系統算出差額；必填原因）
 *
 * 每個品項屬於一個倉庫（warehouseId，見 domain/warehouses.js）；名稱在同一個倉庫內不可重複。
 * 有「庫存連動」的流程，品項欄位的選項自動等於所選倉庫的啟用中品項（core/inventory.js 的 withInventoryOptions）。
 *
 * 三個數字（重點是第一個；畫面上的名稱可在「🔤 用詞設定」修改，見 domain/terms.js）：
 *   剩餘可領（available）     = 倉庫實際數量 − 已申請未領（還能讓人申請的量）
 *   倉庫實際數量（stock）     = 倉庫裡實際有的（包含已經有人申請、還沒領走的）
 *   已申請未領（reserved）    = 進行中、還沒扣帳的申請
 *   最低庫存（safety_stock）  = 剩餘可領低於此數就提醒補貨
 *
 * 品項圖片：image 為圖片網址或 data URL（上傳時會先縮小）；預設品項先放示意插圖（domain/item-art.js）。
 */
import { ITEM_ART_SVG, svgDataUrl } from './item-art.js';

/** 示意圖（還沒上傳照片時用） */
export const placeholderImage = (emoji, bg, label) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240"><rect width="240" height="240" rx="28" fill="${bg}"/><text x="120" y="132" font-size="104" text-anchor="middle" dominant-baseline="middle">${emoji}</text><text x="120" y="214" font-size="24" font-family="sans-serif" fill="#334155" text-anchor="middle">${label}</text></svg>`,
)}`;

export const DEFAULT_ITEMS = [
  { id: 'item_diaper', warehouseId: 'wh_med', name: '成人紙尿褲(箱)', unit: '箱', safety_stock: 10, note: '', active: true, image: svgDataUrl(ITEM_ART_SVG.item_diaper) },
  { id: 'item_glove', warehouseId: 'wh_med', name: '醫療手套(盒)', unit: '盒', safety_stock: 20, note: '', active: true, image: svgDataUrl(ITEM_ART_SVG.item_glove) },
  { id: 'item_tissue', warehouseId: 'wh_med', name: '抽取式衛生紙(串)', unit: '串', safety_stock: 15, note: '', active: true, image: svgDataUrl(ITEM_ART_SVG.item_tissue) },
  { id: 'item_alcohol', warehouseId: 'wh_med', name: '75%酒精(桶)', unit: '桶', safety_stock: 4, note: '易燃品，存放於 B1 防火櫃', active: true, image: svgDataUrl(ITEM_ART_SVG.item_alcohol) },
  // 水電庫存（沒有預設圖片，示範由管理人員自己上傳）
  { id: 'item_led', warehouseId: 'wh_util', name: 'LED燈管(支)', unit: '支', safety_stock: 10, note: 'T8 4 呎', active: true, image: '' },
  { id: 'item_faucet', warehouseId: 'wh_util', name: '水龍頭(個)', unit: '個', safety_stock: 3, note: '', active: true, image: '' },
  { id: 'item_breaker', warehouseId: 'wh_util', name: '無熔絲開關(個)', unit: '個', safety_stock: 2, note: '20A', active: true, image: '' },
  { id: 'item_tape', warehouseId: 'wh_util', name: '止水膠帶(卷)', unit: '卷', safety_stock: 5, note: '', active: true, image: '' },
];

/** 預設水電材料的期初進貨數量（seed 與舊資料升級共用） */
export const UTILITY_OPENING_STOCK = { item_led: 30, item_faucet: 5, item_breaker: 4, item_tape: 3 };

/** 圖片上限（data URL 字元數）；上傳前會先縮成最長邊 480px */
export const MAX_IMAGE_CHARS = 400000;

export const MOVEMENT_TYPES = {
  IN:     { label: '進貨',     cls: 'bg-green-100 text-green-900 border-green-600' },
  OUT:    { label: '領用出庫', cls: 'bg-red-100 text-red-900 border-red-500' },
  ADJUST: { label: '盤點調整', cls: 'bg-purple-100 text-purple-900 border-purple-500' },
  TRANSFER_OUT: { label: '移轉出', cls: 'bg-amber-100 text-amber-900 border-amber-500' },
  TRANSFER_IN:  { label: '移轉入', cls: 'bg-teal-100 text-teal-900 border-teal-600' },
};

/** 庫存狀態：以「剩餘可領」判斷 */
export function stockStatus({ available, safety_stock: safety }) {
  if (available < 0) return { key: 'short', label: '申請量超過庫存', cls: 'bg-red-100 text-red-900 border-red-600' };
  if (available === 0) return { key: 'empty', label: '已無可領', cls: 'bg-red-100 text-red-900 border-red-600' };
  if (safety && available < safety) return { key: 'low', label: '低於最低庫存', cls: 'bg-amber-100 text-amber-900 border-amber-500' };
  return { key: 'ok', label: '充足', cls: 'bg-green-100 text-green-900 border-green-600' };
}

/** 剩餘可領是否跌破最低庫存（或用完） */
export const crossesLow = (before, after, safety) =>
  (safety && before >= safety && after < safety) || (before > 0 && after <= 0);
