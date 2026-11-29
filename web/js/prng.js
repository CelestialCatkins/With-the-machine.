/* prng.js —— 确定性内核：哈希、种子、无偏抽样、常见分布。
   所有函数都是纯函数；给定同一份 256 位种子，输出可逐位复现。 */
(function (root) {
  'use strict';
  const RND = root.RND = root.RND || {};

  /* ---------- 32 位字符串哈希（FNV-1a + 雪崩） ---------- */
  function hashString(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
    return (h ^ (h >>> 16)) >>> 0;
  }

  /* ---------- 同步 SHA-256：不依赖 secure context，file:// 与 WebView 都能跑 ---------- */
  const K = new Uint32Array([
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ]);
  function sha256(bytes) {
    const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
    const len = bytes.length;
    const bitLenHi = Math.floor(len * 8 / 0x100000000), bitLenLo = (len * 8) >>> 0;
    const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
    padded.set(bytes); padded[len] = 0x80;
    const n = padded.length;
    padded[n-8] = (bitLenHi >>> 24) & 255; padded[n-7] = (bitLenHi >>> 16) & 255;
    padded[n-6] = (bitLenHi >>> 8) & 255;  padded[n-5] = bitLenHi & 255;
    padded[n-4] = (bitLenLo >>> 24) & 255; padded[n-3] = (bitLenLo >>> 16) & 255;
    padded[n-2] = (bitLenLo >>> 8) & 255;  padded[n-1] = bitLenLo & 255;
    const w = new Uint32Array(64);
    const dv = new DataView(padded.buffer);
    for (let off = 0; off < n; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i-15],7) ^ rotr(w[i-15],18) ^ (w[i-15] >>> 3);
        const s1 = rotr(w[i-2],17) ^ rotr(w[i-2],19) ^ (w[i-2] >>> 10);
        w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
      }
      let a=H[0],b=H[1],c=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e,6) ^ rotr(e,11) ^ rotr(e,25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = rotr(a,2) ^ rotr(a,13) ^ rotr(a,22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0;
      }
      H[0]=(H[0]+a)>>>0; H[1]=(H[1]+b)>>>0; H[2]=(H[2]+c)>>>0; H[3]=(H[3]+d)>>>0;
      H[4]=(H[4]+e)>>>0; H[5]=(H[5]+f)>>>0; H[6]=(H[6]+g)>>>0; H[7]=(H[7]+h)>>>0;
    }
    const out = new Uint8Array(32), ov = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) ov.setUint32(i*4, H[i], false);
    return out;
  }
  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

  function bytesToHex(b) {
    let s = ''; for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0');
    return s;
  }
  function hexToBytes(hex) {
    const out = new Uint8Array(Math.floor(hex.length / 2));
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i*2, 2), 16);
    return out;
  }
  function utf8(str) { return new TextEncoder().encode(str); }
  function hashUtf8(str) { return sha256(utf8(str)); }

  /* ---------- sfc32：由 256 位种子派生的确定性发生器 ---------- */
  function fromSeed(seedBytes) {
    const dv = new DataView(seedBytes.buffer, seedBytes.byteOffset, seedBytes.byteLength);
    let a = dv.getUint32(0, false) >>> 0, b = dv.getUint32(4, false) >>> 0,
        c = dv.getUint32(8, false) >>> 0, d = dv.getUint32(12, false) >>> 0;
    function uint32() {
      const t = (a + b + d) >>> 0; d = (d + 1) >>> 0;
      a = b ^ (b >>> 9); b = (c + (c << 3)) >>> 0;
      c = ((c << 21) | (c >>> 11)); c = (c + t) >>> 0;
      return t >>> 0;
    }
    /* 拒绝采样：消除取模偏差 */
    function int(n) {
      if (!(n > 0) || n > 4294967296) throw new Error('范围不合法');
      const limit = Math.floor(4294967296 / n) * n;
      let x; do { x = uint32(); } while (x >= limit);
      return x % n;
    }
    function uniform() { return uint32() / 4294967296; }
    function range(lo, hi) { return lo + (hi - lo) * uniform(); }
    function normal(mu, sigma) {
      let u = uniform(); if (u < 1e-12) u = 1e-12;
      const v = uniform();
      return mu + sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }
    function exponential(lambda) {
      let u = uniform(); if (u < 1e-12) u = 1e-12;
      return -Math.log(u) / lambda;
    }
    function shuffle(arr) {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = int(i + 1); const t = a[i]; a[i] = a[j]; a[j] = t;
      }
      return a;
    }
    function weighted(items, weightOf) {
      let total = 0; for (const it of items) total += Math.max(0, Number(weightOf(it)) || 0);
      if (total <= 0) throw new Error('权重之和要大于 0');
      let r = uniform() * total;
      for (const it of items) { r -= Math.max(0, Number(weightOf(it)) || 0); if (r < 0) return it; }
      return items[items.length - 1];
    }
    function sample(arr, k, replace) {
      if (replace) { const out = []; for (let i=0;i<k;i++) out.push(arr[int(arr.length)]); return out; }
      if (k > arr.length) throw new Error('不放回抽取的数量不能超过可用项目');
      return shuffle(arr).slice(0, k);
    }
    function bytes(n) { const o = new Uint8Array(n); for (let i=0;i<n;i++) o[i] = int(256); return o; }
    return { uint32, int, uniform, range, normal, exponential, shuffle, weighted, sample, bytes };
  }

  /* ---------- 格式化 ---------- */
  function formatNumber(v, decimals, thousand) {
    if (!Number.isFinite(v)) return '—';
    const d = Math.max(0, Math.min(8, decimals | 0));
    let s = v.toFixed(d);
    if (thousand) {
      const parts = s.split('.');
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      s = parts.join('.');
    }
    return s;
  }
  function uid() {
    return Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36);
  }

  RND.prng = { hashString, sha256, bytesToHex, hexToBytes, utf8, hashUtf8, fromSeed, formatNumber, uid };
})(window);
