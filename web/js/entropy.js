/* entropy.js —— 参与式熵引擎（本作的核心创新）
 *
 * 传统做法：系统给熵，用户只看结果。
 * 这里：结果必须等用户做完一次「决定 + 操作」才能产生。
 *   1. 用户先选择参与方式（决定）；
 *   2. 长按的时长、连点的间隔、划线的坐标、甩动的峰值（操作）被逐条吸收进 256 位熵池；
 *   3. 池与系统熵、算法盐、计数器一起做 SHA-256，得到本次种子；
 *   4. 结果出来后，结果本身再被搅回池中，参与计数归零 —— 下一次仍需重新参与。
 *
 * 公平性边界：用户的操作只增加不可预测性，不用于偏向任何候选。
 * 候选的抽取全部走 prng.js 的拒绝采样；「人类熵」是参与程度的估计提示，
 * 不是密码学熵的证明，界面里也照这样说。
 */
(function (root) {
  'use strict';
  const RND = root.RND = root.RND || {};
  const P = RND.prng;

  const SIZE = 32;
  const SALT = 'suijiqi.pro/v1/participatory-entropy';
  const listeners = [];

  const E = {
    pool: new Uint8Array(SIZE),
    humanEvents: 0,
    humanBits: 0,
    counter: 0,
    minEvents: 1,
    sources: { touch: 0, timing: 0, motion: 0, system: 0 },
    lastDetail: '',
    supportedMotion: false,

    init(savedHex, minEvents) {
      this.systemFill();
      if (savedHex && /^[0-9a-f]{64}$/i.test(savedHex)) {
        this.pool = P.hexToBytes(savedHex);
      }
      if (minEvents) this.minEvents = minEvents;
      this.emit();
    },

    systemFill() {
      const fresh = new Uint8Array(SIZE);
      if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(fresh);
      else for (let i = 0; i < SIZE; i++) fresh[i] = Math.floor(Math.random() * 256);
      for (let i = 0; i < SIZE; i++) this.pool[i] ^= fresh[i];
      this.sources.system += 1;
    },

    /* 把一个 32 位字搅进池子：扩散到 4 个字节 × 8 轮，并整体循环一位 */
    stir(word) {
      let x = word >>> 0;
      for (let i = 0; i < 8; i++) {
        x = (x + 0x9e3779b9) >>> 0;
        x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
        x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0; x ^= x >>> 16;
        const j = (x + i * 5) & 31;
        this.pool[j] ^= x & 255;
        this.pool[(j + 1) & 31] ^= (x >>> 8) & 255;
        this.pool[(j + 2) & 31] ^= (x >>> 16) & 255;
        this.pool[(j + 3) & 31] ^= (x >>> 24) & 255;
      }
      const carry = this.pool[0] & 1;
      for (let i = 0; i < SIZE - 1; i++) this.pool[i] = ((this.pool[i] >>> 1) | ((this.pool[i+1] & 1) << 7)) & 255;
      this.pool[SIZE-1] = ((this.pool[SIZE-1] >>> 1) | (carry << 7)) & 255;
    },

    /* 吸收一次用户操作。kind: hold | tap | stroke | fling | choice */
    absorb(kind, detail) {
      const now = root.performance ? performance.now() : Date.now();
      const payload = JSON.stringify({
        k: kind,
        t: Number(now.toFixed(3)),
        d: detail || {}
      });
      this.lastDetail = payload;
      this.stir(P.hashString(payload));
      this.stir(P.hashString(payload.split('').reverse().join('')));
      this.humanEvents += 1;
      if (kind === 'fling') this.sources.motion += 1;
      else if (kind === 'tap' || kind === 'hold') this.sources.timing += 1;
      else this.sources.touch += 1;
      /* 参与熵估计：基础 3 bit + 时间抖动的可分辨位数，封顶 11 bit/次 */
      const jitter = Math.abs(now - Math.floor(now));
      const jitterBits = Math.min(8, Math.max(0, Math.round(-Math.log2(jitter + 1e-6))));
      this.humanBits += 3 + jitterBits;
      this.emit();
      return payload;
    },

    /* 用户在选择参与方式时，那个「决定」本身也算一次输入 */
    absorbChoice(mode) {
      this.stir(P.hashString('choice:' + mode + ':' + (root.performance ? performance.now() : Date.now())));
      this.sources.touch += 1;
      this.emit();
    },

    ready() { return this.humanEvents >= this.minEvents; },
    remaining() { return Math.max(0, this.minEvents - this.humanEvents); },

    snapshot() { return P.bytesToHex(this.pool); },

    setMinEvents(n) { this.minEvents = Math.max(1, Math.min(5, n | 0)); this.emit(); },

    /* 本次种子：池 || 算法盐 || 计数器 → SHA-256 */
    finalize() {
      const salt = P.utf8(SALT + '|' + this.counter.toString(36));
      const buf = new Uint8Array(SIZE + salt.length);
      buf.set(this.pool, 0); buf.set(salt, SIZE);
      return P.sha256(buf);
    },

    /* 结果落定：防重放 + 下一次必须重新参与 */
    commit(resultText) {
      this.stir(P.hashString('result:' + resultText));
      this.counter += 1;
      this.humanEvents = 0;
      this.humanBits = 0;
      this.sources = { touch: 0, timing: 0, motion: 0, system: this.sources.system };
      this.emit();
    },

    resetParticipation() {
      this.humanEvents = 0; this.humanBits = 0;
      this.sources = { touch: 0, timing: 0, motion: 0, system: this.sources.system };
      this.emit();
    },

    resetAll() {
      this.pool = new Uint8Array(SIZE);
      this.counter = 0;
      this.systemFill();
      this.resetParticipation();
    },

    onChange(fn) {
      listeners.push(fn);
      return function unsubscribe() {
        const i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    },
    emit() { for (const fn of listeners) { try { fn(this); } catch (e) { /* 单个订阅者出错不影响引擎 */ } } },

    summary() {
      return {
        events: this.humanEvents,
        bits: this.humanBits,
        min: this.minEvents,
        ready: this.ready(),
        sources: Object.assign({}, this.sources),
        level: Math.min(1, this.humanEvents / Math.max(1, this.minEvents)),
        last: this.lastDetail
      };
    }
  };

  /* 设备运动可用时才注册；不可用时界面会降级为拖动甩出，不会留死控件 */
  try {
    if ('DeviceMotionEvent' in root) {
      root.addEventListener('devicemotion', function probe() {
        E.supportedMotion = true;
        root.removeEventListener('devicemotion', probe);
      }, { once: true });
    }
  } catch (e) { /* 忽略：降级路径始终存在 */ }

  RND.Entropy = E;
})(window);
