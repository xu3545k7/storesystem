/**
 * 密碼雜湊：PBKDF2-HMAC-SHA256（純 JavaScript，不依賴瀏覽器或 Node 的 crypto，後端引擎也能用）
 *
 * 存成：pbkdf2-sha256$<次數>$<鹽 hex>$<雜湊 hex>
 *   - 鹽（salt）每個密碼各自隨機 16 bytes，由呼叫端提供安全的亂數（後端由作業系統亂數產生）
 *   - 比對用固定時間比較，避免從回應時間猜出密碼
 *
 * 原型（瀏覽器 local 模式）沒有用到這裡：假資料的密碼是明碼，方便測試。
 * 正式後端也可以改用 argon2id / bcrypt（見 docs/security.md）。
 */

/* ---------- SHA-256 ---------- */
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const H0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const W = new Uint32Array(64);

/** 處理一個 64 bytes 的區塊（words：16 個 32 位元整數），更新 state */
function compress(state, words) {
  for (let i = 0; i < 16; i++) W[i] = words[i];
  for (let i = 16; i < 64; i++) {
    const a = W[i - 15], b = W[i - 2];
    const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
    const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
    W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
  }
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = 0; i < 64; i++) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const ch = (e & f) ^ (~e & g);
    const t1 = (h + S1 + ch + K[i] + W[i]) | 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const t2 = (S0 + maj) | 0;
    h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
  }
  state[0] = (state[0] + a) | 0; state[1] = (state[1] + b) | 0; state[2] = (state[2] + c) | 0; state[3] = (state[3] + d) | 0;
  state[4] = (state[4] + e) | 0; state[5] = (state[5] + f) | 0; state[6] = (state[6] + g) | 0; state[7] = (state[7] + h) | 0;
}

const toWords = (bytes, offset) => {
  const w = new Array(16);
  for (let i = 0; i < 16; i++) {
    const j = offset + i * 4;
    w[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
  }
  return w;
};

/** SHA-256（bytes → 8 個 32 位元整數） */
function sha256Words(bytes, initState = H0, prefixLen = 0) {
  const state = initState.slice();
  const total = bytes.length + prefixLen;
  const padLen = ((bytes.length + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(padLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const bits = total * 8;
  buf[padLen - 4] = (bits >>> 24) & 0xff; buf[padLen - 3] = (bits >>> 16) & 0xff;
  buf[padLen - 2] = (bits >>> 8) & 0xff; buf[padLen - 1] = bits & 0xff;
  buf[padLen - 5] = Math.floor(bits / 2 ** 32) & 0xff;
  for (let off = 0; off < padLen; off += 64) compress(state, toWords(buf, off));
  return state;
}

const wordsToBytes = (words) => {
  const out = new Uint8Array(words.length * 4);
  words.forEach((w, i) => { out[i * 4] = (w >>> 24) & 0xff; out[i * 4 + 1] = (w >>> 16) & 0xff; out[i * 4 + 2] = (w >>> 8) & 0xff; out[i * 4 + 3] = w & 0xff; });
  return out;
};

export const sha256 = (bytes) => wordsToBytes(sha256Words(bytes));

/** 文字 → UTF-8 bytes */
export function utf8(str) {
  const out = [];
  for (const ch of String(str)) {
    let c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else { c -= 0; out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
  }
  return new Uint8Array(out);
}

export const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
export const fromHex = (hex) => new Uint8Array((String(hex).match(/../g) || []).map((h) => parseInt(h, 16)));

/**
 * PBKDF2-HMAC-SHA256（每一輪只需要 2 次壓縮：ipad / opad 的狀態先算好）
 * @returns {Uint8Array} 32 bytes
 */
export function pbkdf2Sha256(passwordBytes, saltBytes, iterations) {
  let key = passwordBytes;
  if (key.length > 64) key = sha256(key);
  const block = new Uint8Array(64);
  block.set(key);
  const ipad = block.map((b) => b ^ 0x36);
  const opad = block.map((b) => b ^ 0x5c);
  const innerState = H0.slice(); compress(innerState, toWords(ipad, 0));
  const outerState = H0.slice(); compress(outerState, toWords(opad, 0));
  // HMAC(message)：接在 ipad/opad 已處理的區塊後面
  const hmac = (msg) => {
    const inner = sha256Words(msg, innerState, 64);
    return sha256Words(wordsToBytes(inner), outerState, 64);
  };
  // 只產生 32 bytes（一個區塊）
  const first = new Uint8Array(saltBytes.length + 4);
  first.set(saltBytes);
  first[saltBytes.length + 3] = 1;
  let u = hmac(first);
  const t = u.slice();
  // 後面的輪次：訊息固定 32 bytes，直接組好填充後的區塊，省掉配置記憶體
  const pad = new Array(16).fill(0);
  pad[8] = 0x80000000; pad[15] = (64 + 32) * 8;
  for (let i = 1; i < iterations; i++) {
    const s1 = innerState.slice();
    for (let j = 0; j < 8; j++) pad[j] = u[j];
    compress(s1, pad);
    const s2 = outerState.slice();
    for (let j = 0; j < 8; j++) pad[j] = s1[j];
    compress(s2, pad);
    u = s2;
    for (let j = 0; j < 8; j++) t[j] ^= u[j];
  }
  return wordsToBytes(t);
}

/** 固定時間比較（不因為前面幾個字對了就比較快回應） */
export function safeEqual(a, b) {
  const x = String(a), y = String(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return diff === 0;
}

export const PREFIX = 'pbkdf2-sha256$';
export const isHashed = (stored) => String(stored ?? '').startsWith(PREFIX);

/**
 * @param {{ randomBytes: (n: number) => Uint8Array, iterations?: number }} opts
 * @returns {{ hash(pw): string, verify(pw, stored): boolean }}
 */
export function createPasswordHasher({ randomBytes, iterations = 100000 }) {
  let dummy = null;
  return {
    /** 帳號不存在時也算一次，讓「帳號不存在」和「密碼錯」花一樣久（不能從時間猜出有哪些帳號） */
    burn(pw) {
      if (!dummy) dummy = this.hash('not-a-real-password');
      this.verify(String(pw ?? ''), dummy);
      return false;
    },
    hash(pw) {
      const salt = randomBytes(16);
      return `${PREFIX}${iterations}$${toHex(salt)}$${toHex(pbkdf2Sha256(utf8(pw), salt, iterations))}`;
    },
    verify(pw, stored) {
      if (!isHashed(stored)) return false; // 後端一律只接受雜湊過的密碼
      const [, iter, saltHex, hashHex] = String(stored).split('$');
      const n = Number(iter);
      if (!Number.isInteger(n) || n < 1 || n > 10000000) return false;
      return safeEqual(toHex(pbkdf2Sha256(utf8(pw), fromHex(saltHex), n)), hashHex);
    },
  };
}

/** 原型（瀏覽器 local 模式）：明碼比對，方便用假資料測試 */
export const plainPasswords = { hash: (pw) => String(pw), verify: (pw, stored) => safeEqual(String(pw), String(stored ?? '')), burn: () => false };
