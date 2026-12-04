/**
 * 畫面用詞：App 每次重繪時從資料來源載入，views 用 t('stock.available') 取用
 */
import { termOf } from '../domain/terms.js';

let current = {};

export function setTerms(map) { current = map || {}; }
export const getTerms = () => current;
export const t = (key) => termOf(current, key);
