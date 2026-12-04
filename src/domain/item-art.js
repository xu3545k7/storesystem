/**
 * 預設品項的預覽圖（向量插圖，實際使用時可在「品項設定」換成真實照片）
 */

const svg = (body, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240">`
  + `<rect width="240" height="240" rx="28" fill="${bg}"/>${body}`
  + '<text x="228" y="232" font-size="12" font-family="sans-serif" fill="#64748b" text-anchor="end">示意圖</text></svg>';

const FONT = 'font-family="PingFang TC, Noto Sans TC, Microsoft JhengHei, sans-serif" text-anchor="middle"';

/** 成人紙尿褲：紙箱 + 標籤上的尿布圖案 */
const DIAPER = svg(`
  <rect x="34" y="58" width="172" height="150" rx="12" fill="#d6a15c"/>
  <rect x="34" y="58" width="172" height="30" rx="12" fill="#b9833f"/>
  <rect x="34" y="76" width="172" height="12" fill="#b9833f"/>
  <rect x="112" y="58" width="16" height="30" fill="#e8c48f"/>
  <rect x="52" y="96" width="136" height="90" rx="12" fill="#ffffff"/>
  <path d="M86 104 h68 l-5 12 c-4 8 -6 14 -6 20 c0 9 -9 14 -23 14 c-14 0 -23 -5 -23 -14 c0 -6 -2 -12 -6 -20 z" fill="#bfdbfe" stroke="#3b82f6" stroke-width="3" stroke-linejoin="round"/>
  <rect x="82" y="102" width="13" height="11" rx="3" fill="#60a5fa"/>
  <rect x="145" y="102" width="13" height="11" rx="3" fill="#60a5fa"/>
  <path d="M104 124 q16 8 32 0" fill="none" stroke="#93c5fd" stroke-width="3"/>
  <text x="120" y="176" font-size="17" font-weight="800" fill="#1e3a8a" ${FONT}>成人紙尿褲</text>
  <text x="120" y="201" font-size="15" font-weight="700" fill="#ffffff" ${FONT}>L 號・10 片 × 6 包</text>`, '#e0f2fe');

/** 醫療手套：抽取式紙盒 + 冒出來的手套 */
const GLOVE = svg(`
  <path d="M95 112 C93 84 96 58 104 58 C111 58 111 80 112 92 C112 68 114 44 122 44 C130 44 130 70 130 92 C131 70 134 52 141 53 C149 54 147 80 146 96 C149 86 155 78 161 81 C168 85 156 104 150 118 Z"
    fill="#93c5fd" stroke="#1d4ed8" stroke-width="3" stroke-linejoin="round"/>
  <rect x="28" y="104" width="184" height="104" rx="14" fill="#ffffff" stroke="#3b82f6" stroke-width="4"/>
  <ellipse cx="120" cy="122" rx="54" ry="10" fill="#1e3a8a" opacity="0.18"/>
  <path d="M28 168 h184 v26 a14 14 0 0 1 -14 14 h-156 a14 14 0 0 1 -14 -14 z" fill="#2563eb"/>
  <text x="120" y="156" font-size="20" font-weight="800" fill="#1e3a8a" ${FONT}>醫療手套</text>
  <text x="120" y="196" font-size="15" font-weight="700" fill="#ffffff" ${FONT}>NITRILE・M・100 入</text>`, '#dcfce7');

/** 抽取式衛生紙：一串三包 + 提把 */
const TISSUE = svg(`
  <path d="M96 64 q24 -30 48 0" fill="none" stroke="#65a30d" stroke-width="7" stroke-linecap="round"/>
  <rect x="40" y="62" width="160" height="44" rx="14" fill="#ffffff" stroke="#84cc16" stroke-width="3"/>
  <rect x="92" y="78" width="56" height="10" rx="5" fill="#d9f99d"/>
  <rect x="40" y="108" width="160" height="44" rx="14" fill="#ffffff" stroke="#84cc16" stroke-width="3"/>
  <text x="120" y="137" font-size="17" font-weight="800" fill="#3f6212" ${FONT}>抽取式衛生紙</text>
  <rect x="40" y="154" width="160" height="44" rx="14" fill="#ffffff" stroke="#84cc16" stroke-width="3"/>
  <rect x="92" y="170" width="56" height="10" rx="5" fill="#d9f99d"/>
  <rect x="36" y="58" width="168" height="144" rx="18" fill="none" stroke="#a3a3a3" stroke-width="2" stroke-dasharray="6 5" opacity="0.6"/>
  <text x="112" y="222" font-size="14" font-weight="700" fill="#3f6212" ${FONT}>100 抽 × 6 包 / 串</text>`, '#fef9c3');

/** 75% 酒精：大桶 + 警示標誌 */
const ALCOHOL = svg(`
  <rect x="104" y="36" width="34" height="22" rx="6" fill="#2563eb"/>
  <rect x="110" y="56" width="22" height="12" fill="#e2e8f0"/>
  <path d="M60 86 q0 -20 20 -20 h80 q20 0 20 20 v110 q0 16 -16 16 h-88 q-16 0 -16 -16 z" fill="#ffffff" stroke="#94a3b8" stroke-width="4"/>
  <path d="M150 74 h18 q8 0 8 8 v26" fill="none" stroke="#94a3b8" stroke-width="7" stroke-linecap="round"/>
  <rect x="74" y="94" width="94" height="80" rx="10" fill="#dbeafe"/>
  <text x="121" y="136" font-size="34" font-weight="900" fill="#1d4ed8" ${FONT}>75%</text>
  <text x="121" y="164" font-size="17" font-weight="800" fill="#1e3a8a" ${FONT}>酒精 4L</text>
  <path d="M86 202 l11 -19 l11 19 z" fill="#fbbf24" stroke="#b45309" stroke-width="2" stroke-linejoin="round"/>
  <text x="97" y="200" font-size="12" font-weight="900" fill="#7c2d12" ${FONT}>!</text>
  <text x="138" y="199" font-size="14" font-weight="800" fill="#b45309" ${FONT}>易燃品</text>`, '#fee2e2');

export const ITEM_ART_SVG = {
  item_diaper: DIAPER,
  item_glove: GLOVE,
  item_tissue: TISSUE,
  item_alcohol: ALCOHOL,
};

export const svgDataUrl = (s) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
