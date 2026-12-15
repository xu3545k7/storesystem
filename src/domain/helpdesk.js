/**
 * 💬 客服小幫手：照關鍵字回答（不是真人、也不是 AI）
 *   這裡只放「聽懂哪一句」的規則和常見問題；要查的資料（我的單、待辦、可以申請的、品項、單位）由畫面帶進來
 *
 * 比對方式：中文沒有空白，所以
 *   - 問題、常見問題：看打的字裡有沒有它的關鍵字（越長的關鍵字分數越高）
 *   - 業務、品項、單位名稱：看兩邊「連續一樣的字」有幾個（「手套」對到「醫療手套(盒)」）
 */

/** 問句裡的贅字和標點：比對前拿掉 */
const FILLER = /請問|想問|問一下|麻煩|怎麼辦|怎麼|怎樣|如何|要怎|可不可以|能不能|有沒有|一下|嗎|呢|啊|吧|喔|耶|唷|[\s?？!！,，.。、~～:：;；"'「」『』()（）]/g;
export const normalizeAsk = (s) => String(s || '').toLowerCase().replace(FILLER, '');

/** 是在問「怎麼做」（這時常見問題優先，不是直接查資料） */
const HOW = /怎麼|怎樣|如何|要怎|可不可以|能不能|可以|嗎|\?|？|為什麼|為何|誰|哪/;

/** 單號：WR-20261215-001 */
export const RECORD_ID_RE = /\b([a-z]{1,6}-\d{8}-\d{3,})\b/i;

const GREET_WORDS = /你好|您好|哈囉|哈啰|嗨|hi|hello|hey|安安|早安|午安|晚安|在嗎|有人嗎|客服/gi;
const THANKS_WORDS = /謝謝你|謝謝|感謝|感恩|thank you|thanks|thank|3q|好的|好喔|好哦|了解|知道了|okay|ok|沒問題|好|嗯|喔/gi;
/** 整句只有這些字（「你好～」「謝謝！」）；「你好，我的單到哪了」不算 */
const onlyWords = (text, re) => {
  const s = String(text || '');
  re.lastIndex = 0;
  if (!re.test(s)) return false;
  return normalizeAsk(s.replace(re, '')).length < 2;
};
export const isGreet = (text) => onlyWords(text, GREET_WORDS);
export const isThanks = (text) => onlyWords(text, THANKS_WORDS);
/** 問電話、地點（配合單位名稱） */
export const CONTACT_RE = /電話|分機|在哪|哪裡|位置|地點|聯絡|找誰|辦公室/;

/** 兩段文字最長的「連續一樣的字」有幾個字 */
export function commonRun(a, b) {
  const s = String(a || '');
  const t = String(b || '');
  let best = 0;
  for (let i = 0; i < s.length; i++) {
    for (let j = 0; j < t.length; j++) {
      let k = 0;
      while (i + k < s.length && j + k < t.length && s[i + k] === t[j + k]) k++;
      if (k > best) best = k;
    }
  }
  return best;
}

/** 直接查資料回答的問題（我的單、待辦、可以申請的、找真人） */
export const HELP_ASKS = [
  { id: 'track', keys: ['我的單', '我的申請', '我申請的', '到哪', '進度', '審了沒', '審好了沒', '好了沒', '跑到', '卡在', '狀態', '送出去的', '還沒好', '還沒核准', '還沒下來'] },
  { id: 'todo', keys: ['待辦', '要處理', '要我處理', '要審', '待審', '等我', '承辦', '要核准', '要簽', '要我確認', '我處理'] },
  { id: 'apply', keys: ['我要申請', '想申請', '要申請', '申請什麼', '可以申請', '能申請', '填單', '送單', '申請單'] },
  { id: 'human', keys: ['真人', '客服人員', '找人', '人工', '管理員', '聯絡', '打電話', '電話', '分機', '投訴', '反應'] },
];

/** 常見問題的分類（先選分類再看問題，不一次全部列出） */
export const HELP_TOPICS = [
  { id: 'apply', label: '📝 申請' },
  { id: 'track', label: '🔎 進度、撤回、補正' },
  { id: 'review', label: '✅ 審核、處理' },
  { id: 'account', label: '👤 帳號、通知' },
  { id: 'other', label: '🧭 其他' },
];

/**
 * 常見問題
 *   a：回答（純文字，\n 換行）；go：回答下面的按鈕（畫面那邊對應到要做的事，沒權限的不顯示）
 *   go 用 @ 開頭的是「接著聊」：@track 我的單、@todo 待辦、@apply 可以申請的、@human 找真人
 */
export const HELP_FAQ = [
  // 📝 申請
  { id: 'how_apply', topic: 'apply', q: '怎麼送申請？', keys: ['送申請', '填單', '送單', '申請流程', '第一次申請', '申請步驟'],
    a: '按「📝 申請」（手機在下方、電腦在上方），選要申請的業務 → 填表 → 送出。\n之後每一關處理好都會通知你，在「🔎 我的單到哪了」也看得到現在等誰。', go: ['@apply'] },
  { id: 'draft', topic: 'apply', q: '填到一半可以先存起來嗎？', keys: ['草稿', '存起來', '填到一半', '沒填完', '暫存', '先存', '存檔'],
    a: '可以，填到一半會自動存草稿，換電腦、手機也接得上。\n再打開同一個業務就會帶回來；草稿也列在「📝 申請」頁上面。', go: ['drafts'] },
  { id: 'again', topic: 'apply', q: '要再申請一樣的東西？', keys: ['再申請', '一樣的', '同樣的', '上次那張', '照上次', '重新申請', '再領一次'],
    a: '打開以前那張單，最下面按「📝 照這張再申請」，內容會先帶好，改一改就能送出。\n📋 紀錄每一列旁邊也有這個按鈕。', go: ['history-mine'] },
  { id: 'quota', topic: 'apply', q: '超過單位上限還能申請嗎？', keys: ['上限', '超量', '超過', '額度', '領太多', '不夠用'],
    a: '可以。超過上限時要寫為什麼需要這麼多，送出後先給單位主管審核；核准或駁回都會留紀錄。' },
  { id: 'stock', topic: 'apply', q: '庫存還有多少？沒有了怎麼辦？', keys: ['庫存', '還有多少', '剩多少', '剩餘', '沒貨', '缺貨', '沒有了', '補貨'],
    a: '填領貨申請時，每個品項旁邊會寫「剩餘可領」。\n沒有了的品項，可以在申請表上按通知補貨，倉庫管理人員會收到通知。', go: ['inventory'] },
  { id: 'behalf', topic: 'apply', q: '可以幫別人申請嗎？', keys: ['幫別人', '代別人', '代填', '代為申請', '幫同事', '替別人', '代申請'],
    a: '要有「幫別人填單」的權限（預設只有系統管理員，可以下放）。有權限的人填單時，最上面多一欄「代誰申請」。\n沒有的話可以請系統管理員開。', go: ['@human'] },
  // 🔎 進度、撤回、補正
  { id: 'where', topic: 'track', q: '我的單到哪了？', keys: [], go: ['@track'] },
  { id: 'withdraw', topic: 'track', q: '送出後可以撤回或修改嗎？', keys: ['撤回', '取消', '不要了', '改單', '修改', '送錯', '填錯', '改內容', '抽回'],
    a: '還沒辦完、東西還沒出庫之前，打開那張單按「↩ 撤回」就可以。\n撤回後按「📝 再申請一次」，原本填的會先帶入，改好再送。', go: ['@track'] },
  { id: 'returned', topic: 'track', q: '被退回了怎麼辦？', keys: ['退回', '補正', '被退', '退件', '退給我'],
    a: '首頁最上面會有「↩ 待你補正」。按「✏️ 修改後重新送出」，看一下退回原因、改好送出，就會從第 1 關重新審。', go: ['@track'] },
  { id: 'rejected', topic: 'track', q: '被駁回了怎麼辦？', keys: ['駁回', '不准', '沒過', '被拒', '不通過', '沒核准'],
    a: '打開那張單可以看到駁回的原因。要再申請的話，按「📝 照這張再申請」，改一改再送。', go: ['history-mine'] },
  { id: 'slow', topic: 'track', q: '等很久都沒人處理？', keys: ['很久', '沒人處理', '沒人理', '沒動', '卡住', '卡很久', '催', '太慢'],
    a: '「🔎 我的單到哪了」會寫現在等誰、等了多久，可以直接聯絡那一位。\n流程有設處理期限的，到期系統會自動提醒或轉給別人。', go: ['@track', '@human'] },
  { id: 'old', topic: 'track', q: '以前的單在哪裡看？', keys: ['以前', '舊的', '歷史', '紀錄', '查單', '找單', '歸檔', '去年', '上個月'],
    a: '「📋 紀錄」可以搜尋你看得到的所有單；最上面切到「🙋 我申請的」就只看自己的。\n已經歸檔的也可以到「🗄️ 歸檔查詢」找。', go: ['history-mine', 'history'] },
  // ✅ 審核、處理
  { id: 'mytodo', topic: 'review', q: '有什麼要我處理？', keys: [], go: ['@todo'] },
  { id: 'batch', topic: 'review', q: '怎麼一次核准好幾張？', keys: ['一次核准', '好幾張', '全部核准', '批次', '一起核准', '多張', '大量'],
    a: '首頁「📥 我承辦的」勾卡片右上角（Shift＋點＝選一段，手機長按卡片），再按下面的「✔ 一起核准」。\n要另外填欄位、定期限的審核，要一張一張點進去。', go: ['@todo'] },
  { id: 'undo', topic: 'review', q: '核准按錯了怎麼辦？', keys: ['按錯', '誤按', '不小心', '收回', '復原', '反悔', '點錯'],
    a: '按了核准之後跳出來的訊息上有「↩ 復原」，按了就收回（10 分鐘內、後面還沒有人處理才可以）。\n訊息不見了的話，請下一關的人用「↩ 退回」退給你重新審。' },
  { id: 'return', topic: 'review', q: '怎麼退回給申請人或前一關？', keys: ['退回給', '退給', '要他改', '補資料', '資料不全', '退件給'],
    a: '打開那張單按「↩ 退回」，可以退給申請人修改，或退到前面做過的某一步重新處理；要寫原因。' },
  { id: 'leave', topic: 'review', q: '請假、出差時誰幫我審？', keys: ['出差', '不在', '職務代理', '代理人', '休假', '請假時', '找人代'],
    a: '右上角頭像 →「👤 我的帳號」→「🧑‍🤝‍🧑 職務代理」→「＋ 設定職務代理人」，選誰、從哪天到哪天。\n那段期間輪到你的單，代理人也能處理。', go: ['delegate'] },
  // 👤 帳號、通知
  { id: 'password', topic: 'account', q: '怎麼改密碼？', keys: ['改密碼', '換密碼', '密碼', '改帳號'],
    a: '右上角頭像 →「👤 我的帳號」就可以改密碼。', go: ['account'] },
  { id: 'forgot', topic: 'account', q: '忘記密碼怎麼辦？', keys: ['忘記密碼', '忘了密碼', '登不進去', '登入不了', '進不去', '鎖住'],
    a: '登入畫面按「忘記密碼？」寫下帳號送出。系統管理員跟你確認後，會給一組暫時密碼，登入後改成自己的。' },
  { id: 'notify', topic: 'account', q: '收不到通知？', keys: ['通知', '提醒', '沒收到', '聲音', '跳出來', '響'],
    a: '右上角 🔔 看得到所有通知。\n開啟「系統通知」之後，視窗縮小、切到別的程式也會跳出提醒；在首頁上面或「👤 我的帳號」都可以開。', go: ['notify', 'account'] },
  { id: 'theme', topic: 'account', q: '畫面太亮或太暗？', keys: ['深色', '淺色', '太亮', '太暗', '夜間', '顏色', '暗色'],
    a: '右上角的 🌙／☀️ 可以切換深色、淺色。', go: ['theme'] },
  { id: 'rights', topic: 'account', q: '為什麼我看不到某個功能？', keys: ['看不到', '沒有權限', '權限', '不能用', '沒有按鈕', '找不到按鈕', '不能申請'],
    a: '每個人看到的功能依權限不同。「👤 我的帳號」→「🎖️ 我的職權」看得到你能做什麼；需要的話可以請系統管理員開。', go: ['account', '@human'] },
  // 🧭 其他
  { id: 'ann', topic: 'other', q: '公告在哪裡看？', keys: ['公告', '通告', '消息', '最新消息'],
    a: '在首頁。看過的公告會收成一行，點一下看全文；新的公告會寫「N 則新的」。', go: ['ann'] },
  { id: 'find', topic: 'other', q: '某個功能在哪一頁？', keys: ['在哪一頁', '哪一頁', '找功能', '找不到', '功能在哪'],
    a: '直接打字問我，或按上方的 🔍 找功能（鍵盤按 /），打幾個字就找得到頁面、設定、要做的事。', go: ['finder'] },
  { id: 'phone', topic: 'other', q: '各單位的電話、在哪裡？', keys: ['各單位', '單位電話', '分機表', '電話表'], go: ['@units'] },
  { id: 'mobile', topic: 'other', q: '手機可以用嗎？', keys: ['手機', '平板', 'ipad', 'iphone', '安卓'],
    a: '可以，用手機瀏覽器開同一個網址就好。下方有 🏠 首頁、📝 申請、📋 紀錄、☰ 更多；首頁的卡片長按可以多選。' },
  { id: 'import_stock', topic: 'other', q: '怎麼從 Excel 匯入庫存（倉庫、品項、數量）？', keys: ['匯入', 'excel', '匯入庫存', '匯入庫存表', '匯入盤存表', '匯入盤點表', '庫存匯入', '匯入品項', '品項匯入', '盤存表', '試算表', 'xlsx', '沒有庫存', '建庫存', '建立品項', '一次建好'],
    a: '📦 庫存 →「📥 從 Excel 匯入」（還沒有倉庫時，庫存頁中間就有這個按鈕；有倉庫時在倉庫卡片的「📋 盤存表修改／匯出／匯入」）。\n原本的盤存表、自己的 Excel 清單都可以：要有「名稱」（或品名）和「數量」（或本月餘存）欄；一張工作表＝一個倉庫，還沒有的倉庫會一起建立。\n沒有檔案可以先「⬇ 下載空白範本」。先看比對結果，按「確定匯入」才寫入。', go: ['stock-import', 'stock-template'] },
  { id: 'import_users', topic: 'other', q: '怎麼從 Excel 匯入人員？', keys: ['匯入', 'excel', '匯入人員', '人員匯入', '匯入名單', '人員名單', '員工名單', '匯入帳號', '大量建立', '一次建很多人'],
    a: '👥 人員清單 →「📥 從 Excel 匯入人員」：下載範本（姓名、單位、職稱、分機）→ 填好選檔案 → 👀 預覽 → 匯入。\n每個人會拿到暫時帳號＋暫時密碼，清單只出現一次，記得下載 Excel 或列印。', go: ['user-import'] },
  { id: 'edit_stocktake', topic: 'other', q: '盤存表的數量可以直接改嗎？', keys: ['盤存表', '盤點表', '庫存表', '直接改', '可以直接改', '改盤存表', '修改盤存表', '盤存表改', '盤存表修改', '改盤點表', '修改盤點表', '改庫存表', '修改庫存表',
      '直接改數量', '改庫存數量', '改數量', '修改數量', '數量不對', '數量錯', '更正數量', '改庫存', '修改庫存', '庫存不對', '餘存', '餘存不對', '盤存不對', '改餘存', '改盤存', '改盤點', '盤點調整', '改單位', '改備考'],
    a: '可以：📦 庫存 → 倉庫卡片的「📋 盤存表修改／匯出／匯入」，本月的盤存、餘存、單位、備考直接點格子改，改完按「💾 儲存」（可以 ↩ 復原）。\n數量不一樣的記成盤點調整，記下誰改的；以前的月份不能改。\n誰可以改：跟匯入盤存表一樣，要能管理那個倉庫（「管理庫存」權限，或倉庫的管理人員）。', go: ['stocktake-edit'] },
  { id: 'edit_register', topic: 'other', q: '登記表登記錯了，怎麼直接改？誰可以改？', keys: ['登記表', '可以直接改', '改登記表', '修改登記表', '登記表改', '登記表修改', '登記錯', '登記錯了', '改登記', '修改登記', '編輯登記', '直接改', '點格子',
      '登記填錯', '登記打錯', '登記寫錯', '改資料', '修改資料', '登記簿', '誰可以改', '誰能改', '不能改', '改不了', '自己登記的', '登記後不能改'],
    a: '📒 登記表 → 打開那個登記表，點格子就能直接改（Enter 存、Esc 不改，改完可以 ↩ 復原）；附件要按那一列的 ✏️。\n誰可以改：登記的人可以改自己登記的（管理的人可以關掉），「誰可以修改全部的列」裡的人和管理的人可以改每一列。\n要設定：⚙️ 設定欄位 →「👥 誰可以用」。', go: ['registers'] },
  { id: 'notify_vars', topic: 'other', q: '通知可以寫領物時間（例如下週三）嗎？倉庫可以回填可以領的時間嗎？', keys: ['通知內容', '通知文字', '自訂通知', '改通知', '通知時間', '領物時間', '領取時間', '領貨時間', '什麼時候領', '幾點領', '下週', '下禮拜', '下個禮拜', '下星期', '星期幾', '禮拜幾', '週幾', '日期', '變數', '固定時間',
      '加日期', '放日期', '寫日期', '通知要加', '通知加', '通知要寫', '通知寫', '加上申請人', '寫申請人', '可提供時間', '可領取時間', '回填', '回覆時間', '填時間', '倉庫填', '倉庫回覆', '備貨', '通知倉庫', '通知申請人', '申請物', '領什麼', '品項', '通知裡'],
    a: '可以：⚙️ 流程設定 → 點步驟 →「通知內容」可以放變數，送出通知時換成真的值：\n📅 {明天}、{3天後}、{下週三}、{最近的週三}…（以送出那天算，顯示成 12/23（三））；固定時間直接打，例「請於{最近的週三} 下午 2 點到倉庫領取」。\n👤 {申請人}、{單位}、{單號}，或欄位名稱（例 {領取品項}，全部列出）。輸入框下面有「＋ 插入變數」和預覽。\n要倉庫回填時間：點「通知倉庫備貨」→「📝 通知完要對方回填？」→「改成要回填的步驟」：倉庫按「已回覆」時填「可提供時間」，通知申請人的步驟移到後面、帶上這個時間。\n給經手的人（例如倉庫）的通知會自動附上申請人、單位和全部品項。', go: ['workflows'] },
  { id: 'power', topic: 'other', q: '系統怎麼關掉、重新啟動？開機會自己開嗎？', keys: ['關掉系統', '關閉系統', '系統關掉', '重新啟動', '重開系統', '開機', '自動開啟', '黑色視窗', '視窗關掉', '停掉系統', '連不上', '更新系統', '更新程式', 'git pull', '新版'],
    a: '系統在架系統的電腦「背景執行」：關掉黑色視窗不會停。\n開機自動開啟預設是開著的（登入那台電腦後自己開）。\n要關閉、重新啟動或不要開機自動開：系統管理員到右上角「🛠️ 系統管理」→「🖥️ 系統開關」。\n更新程式（git pull）後：到架系統的電腦雙擊 start，或在「🖥️ 系統開關」按「🔄 重新啟動」，就會換成新版。', go: ['server'] },
];

/**
 * 打的字對到哪些問題（分數高的在前面）
 * @returns {{ kind: 'ask'|'faq', item: object, score: number }[]}
 */
export function helpMatch(text, { asks = HELP_ASKS, faq = HELP_FAQ } = {}) {
  const t = normalizeAsk(text);
  if (!t) return [];
  const how = HOW.test(String(text || ''));
  const scoreOf = (keys) => keys.reduce((s, k) => {
    const n = normalizeAsk(k);
    return n.length >= 2 && t.includes(n) ? s + n.length : s;
  }, 0);
  const out = [];
  asks.forEach((item) => { const s = scoreOf(item.keys); if (s) out.push({ kind: 'ask', item, score: s + (how ? 0 : 1) }); });
  faq.forEach((item) => {
    const s = scoreOf([...item.keys, item.q]);
    if (s) out.push({ kind: 'faq', item, score: s + (how ? 2 : 0) });
  });
  return out.sort((a, b) => b.score - a.score);
}

/** 業務名稱裡太常見、不能拿來比的字 */
const WF_GENERIC = /申請|業務|表單|單$/g;
/** 動詞對到業務：「水龍頭壞了」→ 名稱有「修」的業務 */
const WF_HINTS = [
  [/壞|故障|漏水|漏|不亮|不動|堵|修|跳電|沒電/, /修/],
  [/請假|休假|病假|事假|特休|公假/, /假/],
  [/派車|用車|車子|公務車/, /車/],
  [/會議室|場地|教室|借用/, /場地|會議|借/],
];

/**
 * 打的字對到哪些可以申請的業務
 * @param {{ id, name, description?, category?, inventory? }[]} workflows 可以申請的
 */
export function matchWorkflows(text, workflows) {
  const t = normalizeAsk(text);
  if (!t) return [];
  return workflows.map((w) => {
    const core = normalizeAsk(String(w.name || '').replace(WF_GENERIC, ''));
    let score = core.length >= 2 ? commonRun(t, core) : (core && t.includes(core) ? 2 : 0);
    if (score < 2) score = 0;
    WF_HINTS.forEach(([ask, name]) => { if (ask.test(t) && name.test(w.name || '')) score = Math.max(score, 3); });
    return { w, score };
  }).filter((x) => x.score).sort((a, b) => b.score - a.score).map((x) => x.w);
}

/**
 * 打的字對到哪些品項（名稱裡連續 2 個字以上一樣；「(箱)」這種單位不算）
 * @param {{ name, warehouseId }[]} items
 */
export function matchItems(text, items, limit = 5) {
  const t = normalizeAsk(text);
  if (t.length < 2) return [];
  return items.map((i) => {
    const n = normalizeAsk(String(i.name || '').replace(/\(.*?\)|（.*?）/g, ''));
    const run = commonRun(t, n);
    return { i, score: run >= 2 ? run + (run === n.length ? 1 : 0) : 0 };
  }).filter((x) => x.score).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.i);
}

/** 打的字裡有完整的單位名稱（「人事的電話」→ 人事） */
export function matchUnits(text, units) {
  const t = normalizeAsk(text);
  return units.filter((u) => {
    const n = normalizeAsk(u.name);
    return n.length >= 2 && t.includes(n);
  });
}

/** 🔍 找功能的項目：名稱、說明、關鍵字裡連續一樣的字最多的幾個（找不到別的答案時用） */
export function matchEntries(text, entries, limit = 4) {
  const t = normalizeAsk(text);
  if (t.length < 2) return [];
  return entries.map((e, i) => {
    const label = normalizeAsk(String(e.label || '').replace(/[^\p{L}\p{N}]/gu, ''));
    const run = Math.max(commonRun(t, label), commonRun(t, normalizeAsk(e.keys || '')) - 1);
    return { e, i, score: run >= 2 ? run : 0 };
  }).filter((x) => x.score).sort((a, b) => b.score - a.score).slice(0, limit);
}
