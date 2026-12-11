/**
 * 分類：東西一多（品項、人員）就分組顯示，清單、卡片、下拉選單都一樣
 *
 * 品項的「類型」：每個倉庫自己設定（warehouse.itemTypes = [{ name, words }]，在 📦 庫存 →「🗂️ 類型設定」改）
 *   品項自己指定的（item.category）優先；沒指定 → 品名有某個類型的關鍵字（words）就歸那類，照類型的順序先中先贏；都沒有＝其他
 *   倉庫還沒設定過 → 用預設類型（DEFAULT_TYPES）裡這個倉庫用得到的
 *   後端回傳品項時會先算好：type（類型名稱）、typeAt（類型的順序），畫面直接用
 * 人員：依單位分組（沒有單位的放最後）。
 */

/** 東西少於這個數字就不分組（分了反而難找） */
export const GROUP_FROM = 12;

/** 沒有類型的放這組（排最後） */
export const OTHER_GROUP = '其他';

/** 類型名稱、關鍵字的上限 */
export const TYPE_NAME_MAX = 10;
export const TYPE_MAX = 40;
export const TYPE_WORDS_MAX = 40;

/** 預設類型（倉庫還沒設定過時用）—— 順序有意義：「便條紙」先算「便條・標籤」，不會掉到「紙張」 */
export const DEFAULT_TYPES = [
  ['照護用品', '紙尿褲 尿布 尿片 看護墊 口罩 紗布 棉棒'],
  ['衛生紙・擦手紙', '衛生紙 擦手紙 面紙 紙巾'],
  ['垃圾袋', '垃圾袋 塑膠袋 夾鏈袋'],
  ['手套', '手套'],
  ['清潔劑・洗劑', '清潔劑 洗碗精 洗手乳 洗衣 除臭 通樂 殺蟲 鹽酸 漂白 消毒 酒精 清除劑 芳香'],
  ['清潔用具', '掃帚 掃把 畚箕 拖把 刷 水桶 水杓 杓 菜瓜布 抹布 刮刀 耙 垃圾桶 海綿'],
  ['電池', '電池'],
  ['便條・標籤', '便條 標籤 豆豆貼 指示 貼紙'],
  ['印泥・印台', '印泥 打印 印油 印台 印章'],
  ['檔案・收納', '文件夾 資料冊 內頁 公文袋 拱型夾 卷宗 板夾 雜誌箱 拉鍊包 強力夾 中間強力 資料夾 檔案 收納 名片簿 L型夾'],
  ['膠帶・黏貼', '膠帶 膠水 口紅膠 膠台 雙面膠 黏'],
  ['夾子・迴紋針', '長尾夾 轉尾夾 迴紋針 票夾 夾 橡皮圈 事務帶 磁鐵 圖釘'],
  ['釘書・剪裁', '釘書 除針 剪刀 美工刀 刀片 裁 打孔 削鉛筆'],
  ['書寫用具', '筆 橡皮擦 修正 白板擦'],
  ['紙張・護貝', '紙 護貝 膠膜 信封'],
  ['水電材料', '燈 水龍頭 開關 插座 電線 延長線 水管 螺絲'],
  ['事務用品', '尺 計算機 點鈔 國旗 名牌'],
].map(([name, words]) => ({ name, words: words.split(' ') }));

/** 關鍵字：用空白、頓號、逗號分開都可以 */
export const splitWords = (text) => [...new Set(String(text ?? '').split(/[\s,，、;；/]+/).map((w) => w.trim()).filter(Boolean))].slice(0, TYPE_WORDS_MAX);

/** 品名比對關鍵字（全形半形、大小寫當成一樣） */
const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase();

/** 依關鍵字猜類型（猜不到＝其他） */
export function guessCategory(name = '', types = DEFAULT_TYPES) {
  const s = norm(name);
  return types.find((t) => (t.words || []).some((w) => w && s.includes(norm(w))))?.name || OTHER_GROUP;
}

/** 品項的類型：自己指定的優先，沒有就依關鍵字 */
export const resolveType = (item, types = DEFAULT_TYPES) => String(item?.category || '').trim() || guessCategory(item?.name, types);

/**
 * 倉庫實際用的類型清單：設定過就用設定的；沒設定過 → 預設類型裡用得到的＋品項自己指定、清單裡沒有的
 * @param {{ itemTypes?: {name, words}[] }|null} wh
 * @param {object[]} items 這個倉庫的品項
 */
export function warehouseTypes(wh, items = []) {
  if (Array.isArray(wh?.itemTypes)) return wh.itemTypes;
  const used = new Set(items.map((i) => resolveType(i)));
  const list = DEFAULT_TYPES.filter((t) => used.has(t.name));
  for (const n of used) if (n !== OTHER_GROUP && !list.some((t) => t.name === n)) list.push({ name: n, words: [] });
  return list;
}

/**
 * 幫品項標上 type、typeAt（後端回傳前用）
 * @param {object[]} items
 * @param {(item: object) => {name, words}[]} typesOf 這個品項所在倉庫的類型
 */
export function withTypes(items, typesOf) {
  return items.map((i) => {
    const types = typesOf(i);
    const type = resolveType(i, types);
    const at = types.findIndex((t) => t.name === type);
    return { ...i, type, typeAt: at < 0 ? 999 : at };
  });
}

/** 品項的類型（畫面用）：後端算好的 type 優先 */
export const itemCategory = (item) => item?.type || String(item?.category || '').trim() || guessCategory(item?.name);

/** 類型的排序：倉庫設定的順序（typeAt）→ 預設類型的順序 → 照筆畫 → 「其他」最後 */
const ORDER = new Map(DEFAULT_TYPES.map((t, i) => [t.name, i]));
const rankOf = (name, list) => Math.min(...list.map((x) => (typeof x?.typeAt === 'number' ? x.typeAt : 1e3)), (ORDER.get(name) ?? 1e3) + 2e3);

/**
 * 分組（每組裡面保持原本順序）
 * @template T
 * @param {T[]} list
 * @param {(x: T) => string} keyOf
 * @param {{ sort?: boolean }} [opts] sort=false：照第一次出現的順序（例如已經照單位排好的人員）
 * @returns {{ name: string, list: T[] }[]}
 */
export function groupBy(list, keyOf, { sort = true } = {}) {
  const map = new Map();
  for (const x of list) {
    const k = keyOf(x) || OTHER_GROUP;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(x);
  }
  const names = [...map.keys()];
  if (sort) {
    const rank = new Map(names.map((n) => [n, rankOf(n, map.get(n))]));
    names.sort((a, b) => ((a === OTHER_GROUP) - (b === OTHER_GROUP)) || rank.get(a) - rank.get(b) || a.localeCompare(b, 'zh-Hant-TW'));
  }
  return names.map((name) => ({ name, list: map.get(name) }));
}

/** 品項分組 */
export const groupItems = (items, keyOf = itemCategory) => groupBy(items, keyOf);

/** 要不要分組：夠多，而且分得出兩組以上 */
export const shouldGroup = (list, keyOf = itemCategory, from = GROUP_FROM) =>
  list.length >= from && new Set(list.map(keyOf)).size > 1;

/** 這些品項用過的分類（品項設定的建議清單） */
export const categoriesOf = (items) => groupItems(items).map((g) => g.name).filter((n) => n !== OTHER_GROUP);

/**
 * 下拉選單的選項：多的時候用 <optgroup> 依分類分組
 * @param {object[]} list
 * @param {(x: object) => string} optionHtml 一個 <option>
 * @param {{ keyOf?: (x: object) => string, from?: number, esc: (s: string) => string }} opts
 */
export function groupedOptions(list, optionHtml, { keyOf = itemCategory, from = GROUP_FROM, esc }) {
  if (!shouldGroup(list, keyOf, from)) return list.map(optionHtml).join('');
  return groupBy(list, keyOf, { sort: keyOf === itemCategory })
    .map((g) => `<optgroup label="${esc(g.name)}（${g.list.length}）">${g.list.map(optionHtml).join('')}</optgroup>`).join('');
}

/** 人員的分組名：單位（沒有單位的放「（沒有單位）」） */
export const NO_UNIT = '（沒有單位）';
export const unitGroupOf = (unitName) => (p) => (typeof unitName === 'function' ? unitName(p) : p?.unitName) || NO_UNIT;
