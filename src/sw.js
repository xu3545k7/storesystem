/**
 * Service worker：只用來「跳出系統通知」（手機的 Chrome 不能直接 new Notification，要透過這裡）
 *   - 不快取任何檔案（不做離線），所以改了程式重新整理就是新的
 *   - 點通知：回到已經開著的視窗並打開那則通知；沒有開著的就開一個新的
 *   - 需要安全連線（https，或在這台電腦用 http://127.0.0.1）才會註冊
 * 之後要做「關掉網頁也收得到」（Web Push）時，在這裡加 push 事件
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const n = event.notification.data || {};
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((w) => 'focus' in w);
    if (win) {
      await win.focus();
      win.postMessage({ type: 'open-notification', n });
      return;
    }
    const q = new URLSearchParams({ n: n.id || '', r: n.recordId || '', v: n.view || '', w: n.warehouseId || '' });
    await self.clients.openWindow(`/#${q}`);
  })());
});
