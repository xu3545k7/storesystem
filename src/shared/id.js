/** 產生短隨機 id（僅供 local 模式；正式環境由資料庫產生） */
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
