/**
 * 即時通知提醒
 *
 * 每次拿到最新的通知清單就呼叫 process()，和上次比對出「新通知」後：
 *   1. 畫面右下跳出提示（附「查看」按鈕）
 *   2. 播放提示音（可在「我的帳號」關閉）
 *   3. 視窗不在前景時，跳出系統通知（需使用者同意；手機要透過 service worker src/sw.js，而且要安全連線 https）
 *   4. 分頁標題顯示未讀數，例如「(2) 行政管理系統」
 */
import { UI } from './components.js';

const PREFS_KEY = 'wfproto.notifyPrefs';
const MAX_TOASTS = 3;

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;

/**
 * 能不能開系統通知：
 *   'insecure'    不是安全連線（例如手機用 http://192.168.x.x 連）：瀏覽器一律不給通知 → 要 https
 *   'ios-install' iPhone／iPad 的 Safari：要先「加入主畫面」，從主畫面打開才有通知（iOS 16.4 以上）
 *   'unsupported' 這個瀏覽器沒有通知
 *   'default'（還沒問）| 'granted' | 'denied'
 */
export function notifyStatus() {
  if (!window.isSecureContext) return 'insecure';
  if (!('Notification' in window)) return isIOS() && !isStandalone() ? 'ios-install' : 'unsupported';
  return Notification.permission;
}

/** service worker 準備好了沒（最多等 3 秒；沒有就用一般的 new Notification） */
async function swRegistration() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return null;
  try {
    return await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 3000))]);
  } catch { return null; }
}

const readPrefs = () => {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; }
};

/**
 * @param {{ onOpenRecord: (n: object) => void, onOpenList: () => void }} handlers
 */
export function createNotifier({ onOpenRecord, onOpenList }) {
  const baseTitle = document.title;
  const prefs = { sound: true, bannerDismissed: false, ...readPrefs() };
  let seen = null; // 已看過的通知 id；null = 尚未初始化（登入後第一次載入不提醒舊通知）
  let audioCtx = null;

  // 瀏覽器規定要先有使用者操作才能發出聲音：第一次點擊或按鍵時解鎖
  const unlockAudio = () => {
    try {
      audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch { /* 不支援時略過 */ }
  };
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);

  function chime() {
    if (!prefs.sound || !audioCtx || audioCtx.state !== 'running') return;
    const t = audioCtx.currentTime;
    [880, 1320].forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const start = t + i * 0.16;
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + 0.4);
    });
  }

  async function desktop(n) {
    if (notifyStatus() !== 'granted') return;
    if (document.visibilityState === 'visible' && document.hasFocus()) return; // 畫面上已有提示
    const opts = {
      body: n.text, tag: n.id, icon: 'src/ui/icons/icon-192.png',
      data: { id: n.id, recordId: n.recordId || '', view: n.link?.view || '', warehouseId: n.link?.warehouseId || '' },
    };
    // 手機（Android Chrome）不能 new Notification，要透過 service worker；點了由 sw.js 叫回這個視窗
    const reg = await swRegistration();
    if (reg) {
      try { await reg.showNotification('行政管理系統', opts); return; } catch { /* 改用下面的 */ }
    }
    try {
      const dn = new Notification('行政管理系統', opts);
      dn.onclick = () => { window.focus(); onOpenRecord(n); dn.close(); };
    } catch { /* 不支援時略過（畫面上的提示照常） */ }
  }

  const savePrefs = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

  return {
    get prefs() { return { ...prefs }; },

    setPref(key, value) { prefs[key] = value; savePrefs(); },

    /** 見 notifyStatus() */
    desktopStatus() {
      return notifyStatus();
    },

    async requestDesktop() {
      const st = notifyStatus();
      if (!['default', 'denied', 'granted'].includes(st)) return st;
      return Notification.requestPermission();
    },

    /** 試發一則（設定頁的「試試看」）：視窗在前景也跳 */
    async test() {
      if (notifyStatus() !== 'granted') return false;
      const opts = { body: '這是測試通知：有新的待辦、審核結果時會像這樣跳出來', tag: 'test', icon: 'src/ui/icons/icon-192.png', data: {} };
      const reg = await swRegistration();
      try {
        if (reg) await reg.showNotification('行政管理系統', opts);
        else new Notification('行政管理系統', opts); // eslint-disable-line no-new
        return true;
      } catch { return false; }
    },

    /** 登出或換人時呼叫 */
    reset() {
      seen = null;
      document.title = baseTitle;
    },

    /**
     * @param {object[]} list 目前使用者的全部通知（新到舊）
     * @returns {object[]} 這次新出現的未讀通知
     */
    process(list) {
      const unread = list.filter((n) => !n.read);
      document.title = unread.length ? `(${unread.length}) ${baseTitle}` : baseTitle;

      if (seen === null) {
        seen = new Set(list.map((n) => n.id));
        return [];
      }
      const fresh = unread.filter((n) => !seen.has(n.id));
      list.forEach((n) => seen.add(n.id));
      if (!fresh.length) return fresh;

      chime();
      if (fresh.length <= MAX_TOASTS) {
        fresh.forEach((n) => UI.toast(`🔔 ${n.text}`, 'notify', {
          duration: 8000, action: { label: '查看', onClick: () => onOpenRecord(n) },
        }));
      } else {
        UI.toast(`🔔 您有 ${fresh.length} 則新通知`, 'notify', {
          duration: 8000, action: { label: '查看', onClick: onOpenList },
        });
      }
      fresh.slice(0, MAX_TOASTS).forEach(desktop);
      return fresh;
    },
  };
}
