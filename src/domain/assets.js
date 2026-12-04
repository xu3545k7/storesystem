/**
 * 🏷️ 財產保管：耐用的東西（電動床、電腦、冷氣…）一件一件登記，每一件都有「保管人」
 *
 * 和庫存不同：庫存是消耗品、算數量；財產是一件一件，有財產編號、取得日期、使用年限。
 *
 * 保管人：任何單位的任何人都可以；保管單位跟著保管人的單位走
 * 生命循環：登錄 → 使用中 ⇄ 送修中／閒置 → 報廢（可以撤銷）；登錄錯誤可以刪除、恢復
 * 移交：財產管理人員指定新的保管人 → 新保管人「確認接收」才算數（不接收就退回）
 * 盤點：財產管理人員開始一次盤點 → 每位保管人確認自己保管的（還在／損壞／找不到）→ 結束盤點
 * 回報：保管人可以回報要送修、遺失、想移交、想報廢，財產管理人員會收到通知
 *
 * 誰看得到：有「查看全部財產」「管理財產」權限的人看全部；其他人看自己保管的、等自己接收的、
 *           以及自己當主管的單位的財產
 */

export const ASSET_STATUS = {
  IN_USE:   { label: '使用中', cls: 'bg-green-100 text-green-900 border-green-600' },
  REPAIR:   { label: '送修中', cls: 'bg-amber-100 text-amber-900 border-amber-500' },
  IDLE:     { label: '閒置',   cls: 'bg-slate-100 text-slate-800 border-slate-400' },
  SCRAPPED: { label: '已報廢', cls: 'bg-red-100 text-red-900 border-red-500' },
};

/**
 * 預設類別（第一次啟動時建立；之後由有「管理財產類別」權限的人新增、修改、停用、刪除）
 * code：用在財產編號（MED-0001），建立後不能改、用過的不能再用
 */
export const DEFAULT_ASSET_CATEGORIES = [
  { code: 'MED', name: '醫療設備', icon: '🩺' },
  { code: 'IT',  name: '資訊設備', icon: '💻' },
  { code: 'ELE', name: '機電設備', icon: '⚡' },
  { code: 'FUR', name: '家具',     icon: '🪑' },
  { code: 'OTH', name: '其他',     icon: '📦' },
];
/** 依代碼找類別（找不到 → 顯示代碼本身） */
export const assetCategory = (code, list = DEFAULT_ASSET_CATEGORIES) => list.find((c) => c.code === code) || { code, name: code, icon: '📦' };

/** 盤點結果 */
export const CHECK_RESULTS = {
  ok:      { label: '還在・狀況良好', icon: '✅', cls: 'bg-green-100 text-green-900 border-green-600' },
  damaged: { label: '損壞',           icon: '⚠️', cls: 'bg-amber-100 text-amber-900 border-amber-500' },
  missing: { label: '找不到',         icon: '❓', cls: 'bg-red-100 text-red-900 border-red-500' },
};

/** 保管人回報的種類 */
export const REPORT_KINDS = {
  repair:   '要送修',
  lost:     '遺失／找不到',
  transfer: '想移交給別人',
  scrap:    '想報廢',
  other:    '其他',
};

/** 下一個財產編號：類別代碼-流水號（已刪除的也算，恢復時才不會撞號） */
export function nextAssetNo(allAssets, code) {
  const prefix = `${code}-`;
  const max = allAssets.reduce((n, a) => (String(a.no).startsWith(prefix) ? Math.max(n, Number(String(a.no).slice(prefix.length)) || 0) : n), 0);
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

/** 已經用了幾年（取得日期到現在，取到小數一位） */
export function usedYears(acquiredAt, at = new Date().toISOString()) {
  if (!acquiredAt) return 0;
  const ms = new Date(at) - new Date(`${acquiredAt}T00:00:00`);
  return Math.max(0, Math.floor((ms / (365.25 * 24 * 3600 * 1000)) * 10) / 10);
}
/** 超過使用年限（還沒報廢的才提醒） */
export const overLife = (a, at) => a.status !== 'SCRAPPED' && Number(a.lifeYears) > 0 && usedYears(a.acquiredAt, at) >= Number(a.lifeYears);

/** 假資料：保管人分散在各單位（保管人可以是任何單位的任何人） */
export const DEFAULT_ASSETS = [
  { id: 'as_bed1', no: 'MED-0001', name: '三馬達電動床', category: 'MED', spec: '附床欄、防褥瘡床墊', location: '一堂 101 房', custodianId: 'u2', acquiredAt: '2019-03-15', cost: 68000, lifeYears: 8, status: 'IN_USE', note: '' },
  { id: 'as_bed2', no: 'MED-0002', name: '三馬達電動床', category: 'MED', spec: '附床欄', location: '一堂 102 房', custodianId: 'u2', acquiredAt: '2016-06-01', cost: 62000, lifeYears: 8, status: 'IN_USE', note: '' },
  { id: 'as_bp',   no: 'MED-0003', name: '電子血壓計', category: 'MED', spec: 'OMRON HBP-9030', location: '一堂', custodianId: 'u1', acquiredAt: '2023-01-10', cost: 18500, lifeYears: 5, status: 'IN_USE', note: '' },
  { id: 'as_ecg',  no: 'MED-0004', name: '心電圖機', category: 'MED', spec: '12 導程', location: '保健組', custodianId: 'u5', acquiredAt: '2020-08-20', cost: 156000, lifeYears: 7, status: 'REPAIR', note: '列印模組故障，原廠維修中' },
  { id: 'as_nb1',  no: 'IT-0001', name: '筆記型電腦', category: 'IT', spec: '14 吋、16GB', location: '保健組', custodianId: 'u5', acquiredAt: '2022-02-14', cost: 32000, lifeYears: 4, status: 'IN_USE', note: '' },
  { id: 'as_pc1',  no: 'IT-0002', name: '桌上型電腦', category: 'IT', spec: 'i5、8GB', location: '秘書室', custodianId: 'u7', acquiredAt: '2018-09-01', cost: 26000, lifeYears: 4, status: 'IDLE', note: '已換新，待報廢' },
  { id: 'as_ac1',  no: 'ELE-0001', name: '分離式冷氣', category: 'ELE', spec: '5.6kW 變頻', location: '一堂交誼廳', custodianId: 'u3', acquiredAt: '2021-05-30', cost: 45000, lifeYears: 9, status: 'IN_USE', note: '' },
  { id: 'as_gen',  no: 'ELE-0002', name: '緊急發電機', category: 'ELE', spec: '20kVA 柴油', location: 'B1 機房', custodianId: 'u3', acquiredAt: '2015-11-11', cost: 380000, lifeYears: 15, status: 'IN_USE', note: '每月試車' },
  { id: 'as_wc1',  no: 'FUR-0001', name: '輪椅', category: 'FUR', spec: '可拆扶手', location: '行政大樓一樓大廳', custodianId: 'u6', acquiredAt: '2024-04-01', cost: 9800, lifeYears: 5, status: 'IN_USE', note: '' },
];
