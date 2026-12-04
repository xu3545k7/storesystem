/**
 * 進入點：依設定建立資料來源，組裝並啟動 App
 */
import { CONFIG } from './config.js';
import { createDataSource } from './data/index.js';
import { createApp } from './ui/app.js';
import { UI } from './ui/components.js';
import { createTouchDrag } from './ui/touch-drag.js';
import { createDragPreview } from './ui/drag-preview.js';
import { createMarquee } from './ui/marquee.js';
import { createFlowWrap } from './ui/flow-wrap.js';
import { createWheelX } from './ui/wheel-x.js';

window.__APP_BOOTED__ = true;

const dataSource = createDataSource(CONFIG);
const App = createApp(dataSource, CONFIG);

// 畫面 HTML 中的 onclick="App.xxx()" / "UI.xxx()" 透過全域名稱呼叫
window.App = App;
window.UI = UI;

// 手機：按住再拖曳（把觸控轉成畫面上已經寫好的拖曳事件）
// 流程方塊按住不動再放開＝多選（選好的可以一起拖）
App.touchDrag = createTouchDrag(document, window, { onHold: (el) => App.wfLongPress(el) });
// 拖曳時的半透明預覽：跟著游標的方塊＋放開後會在哪裡（滑鼠、手機共用）
App.dragPreview = createDragPreview(document, window);
// 框選：流程方塊的空白處用滑鼠拖出框框，選好幾個步驟、欄位（一起拖曳、存成模板）
createMarquee(document, window, {
  onSelect: (picked, opts) => {
    if (opts.zone === 'wh') return App.locSelBox(picked, opts);
    if (opts.zone === 'arc' || (opts.key && App.state.view === 'archive-setup')) return App.asSelBox(picked, opts);
    return App.wfSelBox(picked, opts);
  },
});
// 流程圖自動換行：放不下就接到下一排（不用左右捲動），換行的地方畫線接到下一排的第一個
createFlowWrap(document, window);
// 很寬的 🗺️ 組織圖：滑鼠在圖上滾輪＝左右移動，移到外面恢復上下捲動
createWheelX(document);

App.init();
