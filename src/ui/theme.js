/**
 * 🎨 外觀：淺色／深色模式
 *
 * 一般的 <script>（不是模組），放在 <head> 裡、Tailwind CDN 的後面：畫面出現前就套好顏色，不會先閃一下白色。
 *
 * 做法：畫面上的顏色全部是 Tailwind 的 class（bg-white、text-slate-600、border-blue-300…）。
 * 這裡把這些 class 的顏色改成 CSS 變數，深色模式只換變數的值，各畫面的程式不用一個一個改：
 *   - 背景 --b-*：白色＝卡片；淡色底（50–300）變成深色、帶一點原本的色調；
 *                 實心色（400 以上）保持鮮明，但會壓到「白字看得清楚」的深度（對比 ≥ 4.5:1）
 *   - 文字 --t-*：深色字（400 以上）變成淺色字；本來就放在深色底上的淺色字（50–300）不變
 *   - 框線 --l-*、外框光暈 --r-*：淡框線變暗、強調框線（500 以上）變亮
 * text-white 永遠是白色（實心按鈕上的字）。
 * 新畫面照常寫 Tailwind 的淺色 class 就好，深色模式自動對應；需要「不跟著變」的顏色用 bg-knob 這類自訂色。
 *
 * 模式記在這台裝置（localStorage 'wf.theme'）：'light' 淺色／'dark' 深色／'system' 跟著系統（預設）
 * 程式用 window.Theme：get()、set(mode)、toggle()、isDark()
 * 列印一律用淺色（深色的變數只在 @media screen 裡）
 */
(function () {
  'use strict';

  /* ---------- Tailwind 3.4 預設色盤（淺色模式就是原本的顏色） ---------- */
  const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
  const RAW = {
    slate: 'f8fafc f1f5f9 e2e8f0 cbd5e1 94a3b8 64748b 475569 334155 1e293b 0f172a 020617',
    gray: 'f9fafb f3f4f6 e5e7eb d1d5db 9ca3af 6b7280 4b5563 374151 1f2937 111827 030712',
    zinc: 'fafafa f4f4f5 e4e4e7 d4d4d8 a1a1aa 71717a 52525b 3f3f46 27272a 18181b 09090b',
    neutral: 'fafafa f5f5f5 e5e5e5 d4d4d4 a3a3a3 737373 525252 404040 262626 171717 0a0a0a',
    stone: 'fafaf9 f5f5f4 e7e5e4 d6d3d1 a8a29e 78716c 57534e 44403c 292524 1c1917 0c0a09',
    red: 'fef2f2 fee2e2 fecaca fca5a5 f87171 ef4444 dc2626 b91c1c 991b1b 7f1d1d 450a0a',
    orange: 'fff7ed ffedd5 fed7aa fdba74 fb923c f97316 ea580c c2410c 9a3412 7c2d12 431407',
    amber: 'fffbeb fef3c7 fde68a fcd34d fbbf24 f59e0b d97706 b45309 92400e 78350f 451a03',
    yellow: 'fefce8 fef9c3 fef08a fde047 facc15 eab308 ca8a04 a16207 854d0e 713f12 422006',
    lime: 'f7fee7 ecfccb d9f99d bef264 a3e635 84cc16 65a30d 4d7c0f 3f6212 365314 1a2e05',
    green: 'f0fdf4 dcfce7 bbf7d0 86efac 4ade80 22c55e 16a34a 15803d 166534 14532d 052e16',
    emerald: 'ecfdf5 d1fae5 a7f3d0 6ee7b7 34d399 10b981 059669 047857 065f46 064e3b 022c22',
    teal: 'f0fdfa ccfbf1 99f6e4 5eead4 2dd4bf 14b8a6 0d9488 0f766e 115e59 134e4a 042f2e',
    cyan: 'ecfeff cffafe a5f3fc 67e8f9 22d3ee 06b6d4 0891b2 0e7490 155e75 164e63 083344',
    sky: 'f0f9ff e0f2fe bae6fd 7dd3fc 38bdf8 0ea5e9 0284c7 0369a1 075985 0c4a6e 082f49',
    blue: 'eff6ff dbeafe bfdbfe 93c5fd 60a5fa 3b82f6 2563eb 1d4ed8 1e40af 1e3a8a 172554',
    indigo: 'eef2ff e0e7ff c7d2fe a5b4fc 818cf8 6366f1 4f46e5 4338ca 3730a3 312e81 1e1b4b',
    violet: 'f5f3ff ede9fe ddd6fe c4b5fd a78bfa 8b5cf6 7c3aed 6d28d9 5b21b6 4c1d95 2e1065',
    purple: 'faf5ff f3e8ff e9d5ff d8b4fe c084fc a855f7 9333ea 7e22ce 6b21a8 581c87 3b0764',
    fuchsia: 'fdf4ff fae8ff f5d0fe f0abfc e879f9 d946ef c026d3 a21caf 86198f 701a75 4a044e',
    pink: 'fdf2f8 fce7f3 fbcfe8 f9a8d4 f472b6 ec4899 db2777 be185d 9d174d 831843 500724',
    rose: 'fff1f2 ffe4e6 fecdd3 fda4af fb7185 f43f5e e11d48 be123c 9f1239 881337 4c0519',
  };
  const NEUTRALS = ['slate', 'gray', 'zinc', 'neutral', 'stone'];
  const HUES = Object.keys(RAW);

  /* ---------- 顏色計算（OKLab：調亮暗時色相不會跑掉） ---------- */
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.replace('#', '').padStart(7, '#').slice(i, i + 2), 16));
  const toLin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const fromLin = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255;
  const toLab = (rgb) => {
    const [r, g, b] = rgb.map(toLin);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const labToLin = ([L, a, b]) => {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  };
  /** OKLab → sRGB；超出色域就降低彩度（保留明度與色相） */
  const fromLab = ([L, a, b]) => {
    let k = 1;
    for (let i = 0; i < 24; i++) {
      const lin = labToLin([L, a * k, b * k]);
      if (lin.every((c) => c >= -0.0005 && c <= 1.0005)) return lin.map((c) => Math.round(Math.min(255, Math.max(0, fromLin(Math.min(1, Math.max(0, c)))))));
      k *= 0.9;
    }
    return labToLin([L, 0, 0]).map((c) => Math.round(Math.min(255, Math.max(0, fromLin(Math.min(1, Math.max(0, c)))))));
  };
  const mix = (a, b, t) => fromLab(toLab(a).map((v, i) => v + (toLab(b)[i] - v) * t)); // t=0 → a，t=1 → b
  /**
   * 深色底上的「淡色」：明度從卡片色往 color 走 t，色相用 color 自己的、彩度照比例
   * （直接混色的話，藍灰的卡片色會把黃、橘抵銷成灰褐色）
   */
  const tint = (base, color, t, k = 1.15) => {
    const [Lb] = toLab(base); const [L, a, b] = toLab(color);
    return fromLab([Lb + (L - Lb) * t, a * t * k, b * t * k]);
  };
  const lum = (rgb) => { const [r, g, b] = rgb.map(toLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (x, y) => { const [h, l] = [lum(x), lum(y)].sort((p, q) => q - p); return (h + 0.05) / (l + 0.05); };
  /** 壓暗到「上面的淺色字」對比至少 ratio（實心色底：深色模式的字都是淺色的） */
  const deepen = (rgb, against, ratio) => {
    let lab = toLab(rgb); let out = rgb;
    for (let i = 0; i < 60 && contrast(out, against) < ratio; i++) { lab = [lab[0] - 0.01, lab[1] * 0.995, lab[2] * 0.995]; out = fromLab(lab); }
    return out;
  };

  /* ---------- 深色模式：中性色（slate、gray…）手動挑的 ---------- */
  const DARK = {
    page: '#0c1322', // 頁面底色
    surface: '#151e2e', // 卡片（bg-white）
  };
  const N_BG = { white: DARK.surface, 50: '#1a2435', 100: '#1f2a3d', 200: '#283447', 300: '#344157', 400: '#485670', 500: '#5a6982', 600: '#55647d', 700: '#4e5d76', 800: '#46556e', 900: '#3c4a61', 950: DARK.page };
  const N_TEXT = { 50: '#f8fafc', 100: '#f1f5f9', 200: '#e2e8f0', 300: '#cbd5e1', 400: '#7b8aa1', 500: '#94a2b6', 600: '#aab6c7', 700: '#c2ccd9', 800: '#d7dee8', 900: '#e9eef5', 950: '#f8fafc' };
  const N_LINE = { white: DARK.surface, 50: '#1c2638', 100: '#222d40', 200: '#2b384c', 300: '#3a485f', 400: '#5a6981', 500: '#6c7b93', 600: '#8392a9', 700: '#98a6bb', 800: '#b3bfcf', 900: '#cfd8e3', 950: '#e2e8f0' };
  const N_RING = { ...N_LINE, 100: '#2b384c', 200: '#3a485f', 300: '#4b5a72' };

  const LIGHT_TEXT = hex('#f1f5f9'); // 深色模式一般文字顏色：實心色底要讓它看得清楚
  const SURF = hex(DARK.surface);

  /** 一個色系在深色模式的四種用法 */
  function darkHue(P) {
    const p = (s) => P[s];
    const bg = {}; const text = {}; const line = {}; const ring = {};
    // 背景：淡色底 → 深色帶色調；實心 → 保持鮮明、白字清楚
    bg[50] = tint(SURF, p(500), 0.13);
    bg[100] = tint(SURF, p(500), 0.2);
    bg[200] = tint(SURF, p(500), 0.28);
    bg[300] = tint(SURF, p(500), 0.38);
    bg[400] = deepen(p(500), LIGHT_TEXT, 4.6);
    bg[500] = deepen(p(600), LIGHT_TEXT, 4.6);
    bg[600] = deepen(p(600), LIGHT_TEXT, 4.6);
    bg[700] = deepen(p(700), LIGHT_TEXT, 4.8);
    bg[800] = deepen(p(800), LIGHT_TEXT, 5);
    bg[900] = deepen(p(900), LIGHT_TEXT, 5);
    bg[950] = tint(SURF, p(900), 0.55);
    // 文字：淺色字（放在深色底上的）不變；深色字 → 亮一點的同色系
    [50, 100, 200, 300].forEach((s) => { text[s] = p(s); });
    text[400] = mix(p(500), p(400), 0.5);
    text[500] = p(400);
    text[600] = p(400);
    text[700] = mix(p(400), p(300), 0.5);
    text[800] = p(300);
    text[900] = mix(p(300), p(200), 0.5);
    text[950] = p(200);
    // 框線：淡 → 暗；強調 → 亮
    line[50] = tint(SURF, p(500), 0.18);
    line[100] = tint(SURF, p(500), 0.25);
    line[200] = tint(SURF, p(500), 0.34);
    line[300] = tint(SURF, p(500), 0.46);
    line[400] = tint(SURF, p(500), 0.66);
    line[500] = p(500);
    line[600] = p(500);
    line[700] = mix(p(500), p(400), 0.5);
    line[800] = p(400);
    line[900] = mix(p(400), p(300), 0.5);
    line[950] = p(300);
    // 外框光暈（選取中的 ring-4 ring-amber-300 之類）：比框線亮一點，深色底上才看得出來
    Object.assign(ring, line, { 100: tint(SURF, p(500), 0.4), 200: tint(SURF, p(500), 0.5), 300: tint(SURF, p(500), 0.6), 400: tint(SURF, p(500), 0.75) });
    return { bg, text, line, ring };
  }

  /* ---------- 產生 CSS 變數 ---------- */
  const trip = (c) => (Array.isArray(c) ? c : hex(c)).join(' ');
  const lightVars = []; const darkVars = [];
  const put = (arr, name, c) => arr.push(`--${name}:${trip(c)}`);

  HUES.forEach((hue) => {
    const P = {}; RAW[hue].split(' ').forEach((h, i) => { P[SHADES[i]] = hex(h); });
    const D = NEUTRALS.includes(hue)
      ? { bg: N_BG, text: N_TEXT, line: N_LINE, ring: N_RING }
      : darkHue(P);
    SHADES.forEach((s) => {
      ['b', 't', 'l', 'r'].forEach((k) => put(lightVars, `${k}-${hue}-${s}`, P[s]));
      put(darkVars, `b-${hue}-${s}`, D.bg[s]);
      put(darkVars, `t-${hue}-${s}`, D.text[s]);
      put(darkVars, `l-${hue}-${s}`, D.line[s]);
      put(darkVars, `r-${hue}-${s}`, D.ring[s]);
    });
  });
  // 白色：背景＝卡片、框線＝卡片色（挖空效果）；文字的白色不變
  put(lightVars, 'b-white', '#ffffff'); put(darkVars, 'b-white', DARK.surface);
  put(lightVars, 'l-white', '#ffffff'); put(darkVars, 'l-white', DARK.surface);
  // 自訂色：頁面底色、開關的圓點、陰影
  put(lightVars, 'page', '#eef2f7'); put(darkVars, 'page', DARK.page);
  put(lightVars, 'knob', '#ffffff'); put(darkVars, 'knob', '#e2e8f0');
  put(lightVars, 'shadow', '#0f172a'); put(darkVars, 'shadow', '#000000');
  lightVars.push('--shadow-k:1'); darkVars.push('--shadow-k:2.6');

  const style = document.createElement('style');
  style.id = 'theme-vars';
  style.textContent = `:root{${lightVars.join(';')}}\n@media screen{html.dark{color-scheme:dark;${darkVars.join(';')}}}`;
  document.head.appendChild(style);

  /* ---------- Tailwind 設定：顏色 class 都改用上面的變數 ---------- */
  const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
  const scales = (k) => {
    const o = {};
    HUES.forEach((hue) => { o[hue] = {}; SHADES.forEach((s) => { o[hue][s] = v(`${k}-${hue}-${s}`); }); });
    return o;
  };
  const base = { inherit: 'inherit', current: 'currentColor', transparent: 'transparent', black: 'rgb(0 0 0 / <alpha-value>)' };
  const fixedWhite = 'rgb(255 255 255 / <alpha-value>)';
  const bgColors = { ...base, ...scales('b'), white: v('b-white'), page: v('page'), knob: v('knob') };
  const textColors = { ...base, ...scales('t'), white: fixedWhite };
  const lineColors = { ...base, ...scales('l'), white: v('l-white'), DEFAULT: v('l-slate-200') };
  const ringColors = { ...base, ...scales('r'), white: v('l-white'), DEFAULT: v('r-blue-500') };
  const sh = (a) => `rgb(var(--shadow) / calc(${a} * var(--shadow-k)))`;

  window.tailwind = window.tailwind || {};
  window.tailwind.config = {
    darkMode: 'class',
    theme: {
      backgroundColor: bgColors,
      gradientColorStops: bgColors,
      ringOffsetColor: bgColors,
      accentColor: { ...bgColors, auto: 'auto' },
      textColor: textColors,
      placeholderColor: textColors,
      caretColor: textColors,
      textDecorationColor: textColors,
      fill: { ...textColors, none: 'none' },
      stroke: { ...textColors, none: 'none' },
      borderColor: lineColors,
      divideColor: lineColors,
      outlineColor: lineColors,
      ringColor: ringColors,
      extend: {
        // 陰影：淺色模式柔和一點、分兩層；深色模式自動加深（--shadow-k）
        boxShadow: {
          sm: `0 1px 2px 0 ${sh(0.05)}, 0 1px 3px 0 ${sh(0.04)}`,
          DEFAULT: `0 1px 3px 0 ${sh(0.09)}, 0 1px 2px -1px ${sh(0.08)}`,
          md: `0 4px 10px -2px ${sh(0.09)}, 0 2px 4px -2px ${sh(0.06)}`,
          lg: `0 12px 24px -6px ${sh(0.12)}, 0 4px 8px -4px ${sh(0.06)}`,
          xl: `0 20px 32px -8px ${sh(0.14)}, 0 8px 12px -6px ${sh(0.08)}`,
          '2xl': `0 28px 56px -12px ${sh(0.28)}`,
        },
      },
    },
  };

  /* ---------- 切換 ---------- */
  const KEY = 'wf.theme';
  const MODES = ['light', 'dark', 'system'];
  const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const read = () => { try { const m = localStorage.getItem(KEY); return MODES.includes(m) ? m : 'system'; } catch { return 'system'; } };
  let mode = read();
  const listeners = [];

  const isDark = () => mode === 'dark' || (mode === 'system' && !!media?.matches);
  function apply() {
    const dark = isDark();
    const root = document.documentElement;
    // 切換的那一下不要漸變（不然按鈕慢慢變色、其他地方一下就變，看起來不一致）
    const switching = root.classList.contains('dark') !== dark;
    if (switching) root.classList.add('theme-switching');
    root.classList.toggle('dark', dark);
    if (switching) {
      void window.getComputedStyle(root).color; // 先算好新顏色，再拿掉「不要漸變」
      setTimeout(() => root.classList.remove('theme-switching'), 60);
    }
    root.dataset.theme = mode;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0f1a33' : '#1e3a8a');
    // 頁首的切換按鈕（圖示用 CSS 切換，這裡只更新給螢幕閱讀器的狀態）
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
      b.setAttribute('aria-checked', String(dark));
      b.setAttribute('title', dark ? '現在是深色模式，按一下換成淺色' : '現在是淺色模式，按一下換成深色');
    });
    listeners.forEach((fn) => { try { fn(dark, mode); } catch { /* 單一畫面出錯不影響切換 */ } });
  }
  media?.addEventListener?.('change', () => { if (mode === 'system') apply(); });
  // 其他分頁改了也跟著換
  window.addEventListener('storage', (e) => { if (e.key === KEY) { mode = read(); apply(); } });

  window.Theme = {
    MODES,
    get: () => mode,
    isDark,
    set(next) {
      mode = MODES.includes(next) ? next : 'system';
      try { localStorage.setItem(KEY, mode); } catch { /* 無法儲存就只在這次有效 */ }
      apply();
    },
    /** 頁首的 🌙／☀️：在淺色、深色之間切換（不管現在是不是跟著系統） */
    toggle() { this.set(isDark() ? 'light' : 'dark'); },
    onChange(fn) { listeners.push(fn); },
  };
  apply();
  // 頁首是之後才畫出來的：畫好再同步一次按鈕狀態
  document.addEventListener('DOMContentLoaded', apply);
}());
