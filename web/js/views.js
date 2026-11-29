/* views.js —— 可复现配方集、参与区、四个页面、工具浮层。
   每条历史记录只存「配方名 + 参数 + 种子」，因此任何一次结果都能逐位复现。 */
(function (root) {
  'use strict';
  const RND = root.RND = root.RND || {};
  const U = RND.UI, S = RND.Store, E = RND.Entropy, P = RND.prng;
  const $ = U.$, $$ = U.$$, esc = U.esc, icon = U.icon;

  /* ============================================================
     1. 配方集：纯函数 (rng, params) → {values, display, sentence, numeric, meta}
     ============================================================ */
  const Recipes = {};
  const KINDS = {
    number: '随机数', decide: '是或否', itemsDraw: '抽项目', itemsGroup: '随机分组',
    itemsOrder: '随机排序', dice: '骰子', coin: '硬币', wheel: '转盘', password: '口令',
    color: '颜色', date: '日期', time: '时间', combo: '号码组合', string: '字符串',
    uuid: '标识符', percent: '百分比'
  };

  function grid(v, lo, step, dec) {
    const g = lo + Math.round((v - lo) / step) * step;
    return Number(Math.max(lo, Math.min(v, g)).toFixed(dec));
  }
  function parseList(str) {
    return String(str || '').split(/[,，\s、;；]+/).map(function (x) { return x.trim(); }).filter(Boolean);
  }

  Recipes.number = function (rng, p) {
    const lo = Number(p.min), hi = Number(p.max), step = Number(p.step) || 1;
    const dec = Math.max(0, Math.min(8, Number(p.decimals) | 0));
    const count = Math.max(1, Math.min(100, Number(p.count) | 0));
    const slots = Math.max(1, Math.floor((hi - lo) / step + 1e-9) + 1);
    const excluded = new Set(parseList(p.exclude).map(function (x) { return Number(x).toFixed(dec); }));
    const repeat = !!p.repeat;
    if (!repeat && count > slots - excluded.size) throw new Error('不放回时最多只能取 ' + (slots - excluded.size) + ' 个不同的值');
    const weights = Array.isArray(p.weights) && p.weights.length === slots ? p.weights : null;
    const out = [], used = new Set();
    let guard = 0;
    while (out.length < count && guard++ < 20000) {
      let v;
      if (p.dist === 'normal') v = rng.normal((lo + hi) / 2, (hi - lo) / 6 || 1);
      else if (p.dist === 'exponential') v = lo + rng.exponential(4 / (hi - lo || 1));
      else if (p.dist === 'bernoulli') v = rng.uniform() < (Number(p.prob) || .5) ? hi : lo;
      else if (p.dist === 'weighted' && weights) {
        const idx = rng.weighted(weights.map(function (w, i) { return i; }), function (i) { return weights[i]; });
        v = lo + idx * step;
      } else v = lo + rng.int(slots) * step;
      const g = grid(v, lo, step, dec);
      const key = g.toFixed(dec);
      if (excluded.has(key)) continue;
      if (!repeat && used.has(key)) continue;
      used.add(key); out.push(P.formatNumber(g, dec, false));
    }
    if (out.length < count) throw new Error('排除项太多，凑不出这么多个值，减少排除项或打开允许重复');
    return { values: out, display: out.length === 1 ? P.formatNumber(Number(out[0]), dec, !!p.thousand) : out.length + ' 个数',
      numeric: Number(out[0]), sentence: p.dist === 'uniform' ? '每个位置的机会一样。' : '按你选的分布落点。' };
  };

  Recipes.decide = function (rng, p) {
    const maybe = !!p.maybe, yes = Math.max(0, Math.min(100, Number(p.yesWeight)));
    const maybeShare = maybe ? 10 : 0, rest = 100 - maybeShare;
    const r = rng.uniform() * 100;
    let v;
    if (r < maybeShare) v = '再想想';
    else if (r < maybeShare + rest * yes / 100) v = '是';
    else v = '否';
    const lines = { '是': '就这样吧，照着做。', '否': '先按下不表。', '再想想': '今天不定也没关系。' };
    return { values: [v], display: v, sentence: lines[v], meta: { yesWeight: yes, maybe: maybe } };
  };

  function usable(items, drawn, localUsed) {
    return items.filter(function (it, i) {
      return it.enabled !== false && drawn.indexOf(it.id) < 0 && localUsed.indexOf(it.id) < 0;
    });
  }
  Recipes.itemsDraw = function (rng, p) {
    const items = p.items || [], k = Math.max(1, Number(p.k) | 0);
    const drawn = p.drawn || [], localUsed = [];
    const out = [], ids = [];
    for (let i = 0; i < k; i++) {
      const pool = usable(items, drawn, localUsed);
      if (!pool.length) throw new Error('第 ' + (i+1) + ' 次时已经没有可抽的项目，重置这一轮再试');
      const hit = rng.weighted(pool, function (it) { return Math.max(0, Number(it.weight) || 0); });
      localUsed.push(hit.id); ids.push(hit.id); out.push(hit.text);
    }
    return { values: out, display: out.length === 1 ? out[0] : '抽中 ' + out.length + ' 项',
      sentence: p.noReplace ? '这些先记下，重置这一轮才会回到池里。' : '抽完就放回去了。', meta: { ids: ids } };
  };
  Recipes.itemsGroup = function (rng, p) {
    const items = (p.items || []).filter(function (it) { return it.enabled !== false; });
    const m = Math.max(2, Math.min(20, Number(p.groups) | 0));
    if (!items.length) throw new Error('清单是空的，先添几项再分组');
    const shuffled = rng.shuffle(items);
    const groups = Array.from({ length: m }, function () { return []; });
    shuffled.forEach(function (it, i) { groups[i % m].push(it.text); });
    return { values: groups.map(function (g, i) { return '第 ' + (i+1) + ' 组：' + (g.join('、') || '（空）'); }),
      display: '分成 ' + m + ' 组', sentence: '按顺序轮流发牌，谁也不会落单。' };
  };
  Recipes.itemsOrder = function (rng, p) {
    const items = (p.items || []).filter(function (it) { return it.enabled !== false; });
    if (items.length < 2) throw new Error('至少要有两项才能打乱顺序');
    const out = rng.shuffle(items).map(function (it, i) { return (i+1) + '. ' + it.text; });
    return { values: out, display: '顺序已打乱', sentence: '按这个次序来就行。' };
  };
  Recipes.dice = function (rng, p) {
    const sides = Math.max(2, Math.min(1000, Number(p.sides) | 0));
    const n = Math.max(1, Math.min(50, Number(p.count) | 0));
    const mod = Number(p.modifier) | 0;
    const rolls = []; for (let i = 0; i < n; i++) rolls.push(rng.int(sides) + 1);
    const total = rolls.reduce(function (a, b) { return a + b; }, 0) + mod;
    return { values: rolls.map(String), display: String(total), numeric: total,
      sentence: n + ' 个 d' + sides + (mod ? '，修正 ' + (mod > 0 ? '+' : '') + mod : '') + '。' };
  };
  Recipes.coin = function (rng, p) {
    const n = Math.max(1, Math.min(50, Number(p.count) | 0));
    const out = []; for (let i = 0; i < n; i++) out.push(rng.int(2) ? '正' : '反');
    const h = out.filter(function (x) { return x === '正'; }).length;
    return { values: out, display: '正 ' + h + ' · 反 ' + (n - h), numeric: h, sentence: '每一面都是一半一半。' };
  };
  Recipes.wheel = function (rng, p) {
    const labels = parseList(p.labels);
    if (!labels.length) throw new Error('转盘还没有扇区，先写几项');
    const idx = rng.int(labels.length);
    return { values: [labels[idx]], display: labels[idx], sentence: '停在 ' + labels[idx] + '。',
      meta: { index: idx, turns: Number(p.spin) || 3 } };
  };
  Recipes.password = function (rng, p) {
    let set = '';
    if (p.lower !== false) set += 'abcdefghijkmnopqrstuvwxyz';
    if (p.upper !== false) set += 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    if (p.digits !== false) set += '23456789';
    if (p.symbols) set += '!@#%+-_=?' ;
    if (!set) throw new Error('四种字符都关了，挑不出字符，至少留一种');
    const n = Math.max(4, Math.min(128, Number(p.length) | 0));
    let out = ''; for (let i = 0; i < n; i++) out += set[rng.int(set.length)];
    return { values: [out], display: out, sentence: '约 ' + Math.round(n * Math.log2(set.length)) + ' 位强度，已避开容易看错的字符。' };
  };
  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const k = function (n) { return (n + h / 30) % 12; };
    const a = s * Math.min(l, 1 - l);
    const f = function (n) { return Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))); };
    return '#' + [f(0), f(8), f(4)].map(function (x) { return x.toString(16).padStart(2, '0'); }).join('').toUpperCase();
  }
  Recipes.color = function (rng, p) {
    const lo = Number(p.hueMin) || 0, hi = Number(p.hueMax) || 360;
    const h = lo + rng.int(Math.max(1, hi - lo + 1));
    const s = 28 + rng.int(45), l = 32 + rng.int(38);
    const hex = hslToHex(h, s, l);
    return { values: [hex], display: hex, sentence: '色相 ' + h + '°，饱和 ' + s + '%，明度 ' + l + '%。',
      meta: { h: h, s: s, l: l } };
  };
  Recipes.date = function (rng, p) {
    const a = new Date(p.from + 'T00:00:00'), b = new Date(p.to + 'T00:00:00');
    if (isNaN(a) || isNaN(b) || b < a) throw new Error('日期区间不对，结束日要晚于开始日');
    const days = Math.round((b - a) / 86400000);
    const d = new Date(a.getTime() + rng.int(days + 1) * 86400000);
    const s = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    return { values: [s], display: s, sentence: '落在 ' + p.from + ' 到 ' + p.to + ' 之间。' };
  };
  Recipes.time = function (rng, p) {
    const toMin = function (s) { const q = String(s).split(':'); return Number(q[0]) * 60 + Number(q[1]); };
    const a = toMin(p.from), b = toMin(p.to);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) throw new Error('时间区间不对，结束时间要晚于开始时间');
    const m = a + rng.int(b - a + 1);
    const s = String(Math.floor(m/60)).padStart(2,'0') + ':' + String(m%60).padStart(2,'0');
    return { values: [s], display: s, sentence: '从 ' + p.from + ' 到 ' + p.to + ' 里挑了一个时刻。' };
  };
  Recipes.combo = function (rng, p) {
    const N = Math.max(2, Math.min(999, Number(p.pool) | 0)), K = Math.max(1, Math.min(N, Number(p.pick) | 0));
    const all = Array.from({ length: N }, function (_, i) { return i + 1; });
    const out = rng.sample(all, K, false).sort(function (a, b) { return a - b; });
    return { values: out.map(String), display: out.map(function (x) { return String(x).padStart(2,'0'); }).join('  '),
      sentence: '从 1–' + N + ' 里取 ' + K + ' 个，不放回。' };
  };
  Recipes.string = function (rng, p) {
    const set = String(p.charset || 'abcdefghijklmnopqrstuvwxyz0123456789');
    if (!set.length) throw new Error('字符集是空的，先写几个字符');
    const n = Math.max(1, Math.min(256, Number(p.length) | 0));
    let out = ''; for (let i = 0; i < n; i++) out += set[rng.int(set.length)];
    return { values: [out], display: out, sentence: '共 ' + n + ' 个字符。' };
  };
  Recipes.uuid = function (rng, p) {
    const b = rng.bytes(16); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = P.bytesToHex(b);
    const s = h.slice(0,8) + '-' + h.slice(8,12) + '-' + h.slice(12,16) + '-' + h.slice(16,20) + '-' + h.slice(20);
    return { values: [s], display: s, sentence: '版本 4 格式，本机生成。' };
  };
  Recipes.percent = function (rng, p) {
    const dec = Math.max(0, Math.min(4, Number(p.decimals) | 0));
    const v = (rng.uniform() * 100).toFixed(dec) + '%';
    return { values: [v], display: v, numeric: parseFloat(v), sentence: '0% 到 100% 之间。' };
  };

  RND.Recipes = Recipes;
  RND.KINDS = KINDS;

  /* ============================================================
     2. 参与区 Pad：四种「决定 + 操作」
     ============================================================ */
  const MODES = [
    { id: 'hold', name: '蓄力', icon: 'target', hint: '按住圆环，松手那一下会被记下来。' },
    { id: 'tap', name: '节奏', icon: 'timer', hint: '连点三下，间隔会混进去。' },
    { id: 'stroke', name: '划一道', icon: 'pen', hint: '在框里划一笔，坐标和速度都算。' },
    { id: 'fling', name: '甩一下', icon: 'waves', hint: '快速划一下；有陀螺仪时甩手机也行。' }
  ];
  const pads = [];
  let padSeq = 0;

  function padMarkup(compact, seq) {
    const group = 'pad-mode-' + seq;
    const radios = MODES.map(function (m) {
      return '<button type="button" class="segmented__item" role="radio" data-mode="' + m.id + '" aria-checked="false">' +
        icon(m.icon, 16) + '<span>' + m.name + '</span></button>';
    }).join('');
    return '<div class="stack">' +
      (compact ? '' : '<div class="segmented segmented--pad" role="radiogroup" aria-label="参与方式">' + radios + '</div>') +
      '<p class="pad__intro" data-pad-hint></p>' +
      '<div class="pad__stage" data-pad-stage></div>' +
      '<div class="pad__meter"><i data-pad-meter></i></div>' +
      '<div class="pad__stats"><span>人类参与 <strong data-pad-events>0</strong> 次</span><span>估计 <strong data-pad-bits>0</strong> bit</span><span>系统熵 256 位</span></div>' +
      '<p class="pad__note">操作已混进 256 位熵池；出结果后归零，下一次要重新来。估计值只表示参与程度，不是密码学熵的证明。</p>' +
      '<button type="button" class="btn btn--ghost btn--reset" data-pad-reset>' + icon('rotate', 16) + ' 重置本次参与</button>' +
      '</div>';
  }

  function stageHold(stage, state, done) {
    stage.innerHTML = '<div class="ring" data-ring role="button" tabindex="0" aria-label="按住蓄力至少 300 毫秒，松手注入">' +
      '<div class="ring__fill" data-ring-fill></div><div class="ring__label">按住<br>再松手</div></div>';
    const ring = $('[data-ring]', stage), fill = $('[data-ring-fill]', stage);
    let t0 = 0, raf = 0;
    const tick = function () {
      const t = Math.min(1, (performance.now() - t0) / 1200);
      fill.style.background = 'conic-gradient(var(--color-primary) ' + t + 'turn, transparent ' + t + 'turn)';
      if (t >= 1) ring.classList.add('is-ready');
      raf = requestAnimationFrame(tick);
    };
    const start = function (e) {
      if (e && e.pointerId != null && ring.setPointerCapture) {
        try { ring.setPointerCapture(e.pointerId); } catch (err) { /* 捕获失败不影响计时 */ }
      }
      if (t0) return;
      if (ring.classList.contains('is-ready') && fill.style.background) { t0 = performance.now(); ring.classList.add('is-holding'); return; }
      t0 = performance.now(); ring.classList.add('is-holding');
      const rp = document.createElement('span'); rp.className = 'ring__ripple'; ring.insertBefore(rp, ring.firstChild);
      setTimeout(function () { rp.remove(); }, 700);
      tick();
    };
    const end = function (e) {
      if (!t0) return;
      cancelAnimationFrame(raf);
      const ms = Math.round(performance.now() - t0); t0 = 0;
      ring.classList.remove('is-holding');
      if (ms < 300) { U.toast('按得太短了，至少 300 毫秒'); fill.style.background = ''; ring.classList.remove('is-ready'); return; }
      const x = e && e.clientX != null ? Math.round(e.clientX) : 0, y = e && e.clientY != null ? Math.round(e.clientY) : 0;
      E.absorb('hold', { ms: ms, x: x, y: y });
      U.haptic(18); U.sound('tap');
      const st = stage.closest ? stage.closest('[data-pad-stage]') : null;
      if (st) { st.classList.remove('is-flash'); void st.offsetWidth; st.classList.add('is-flash'); }
      U.toast('记下了 ' + ms + ' 毫秒'); done();
    };
    ring.addEventListener('pointerdown', start);
    ring.addEventListener('pointerup', end);
    ring.addEventListener('pointercancel', end);
    ring.addEventListener('keydown', function (e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); start(); } });
    ring.addEventListener('keyup', function (e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); end(); } });
  }

  function stageTap(stage, state, done) {
    stage.innerHTML = '<div class="pad__hit" data-pad-hit><div class="tap-dots" data-dots>' +
      Array.from({length:5}, function () { return '<span class="tap-dots__dot"></span>'; }).join('') +
      '</div><span class="micro">点这个区域三下</span></div>';
    const dots = $$('[data-dots] .tap-dots__dot', stage), hit = $('[data-pad-hit]', stage);
    let times = [];
    hit.addEventListener('pointerdown', function (e) {
      const now = performance.now();
      const last = times.length ? now - times[times.length-1] : 0;
      times.push(now);
      if (times.length <= 5) dots[times.length-1].classList.add('is-on');
      E.absorb('tap', { i: times.length, gap: Number(last.toFixed(3)), x: Math.round(e.clientX), y: Math.round(e.clientY) });
      U.haptic(8);
      if (times.length === 3) { U.toast('三次间隔已记下'); state.tapDone = true; done(); }
      if (times.length >= 5) { times = []; dots.forEach(function (d) { d.classList.remove('is-on'); }); }
    });
  }

  function stageStroke(stage, state, done) {
    stage.innerHTML = '<canvas class="pad__canvas" data-canvas aria-label="在这里划一笔"></canvas>';
    const cv = $('[data-canvas]', stage), ctx = cv.getContext('2d');
    const dpr = Math.min(2, root.devicePixelRatio || 1);
    const resize = function () {
      const w = stage.clientWidth, h = stage.clientHeight;
      cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim();
      ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    };
    resize();
    let pts = [], drawing = false;
    const pos = function (e) { const r = cv.getBoundingClientRect(); return [Math.round(e.clientX - r.left), Math.round(e.clientY - r.top), Math.round(performance.now())]; };
    cv.addEventListener('pointerdown', function (e) {
      drawing = true; pts = [pos(e)]; ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      if (cv.setPointerCapture) { try { cv.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ } }
    });
    cv.addEventListener('pointermove', function (e) {
      if (!drawing) return;
      const p = pos(e); pts.push(p); ctx.lineTo(p[0], p[1]); ctx.stroke();
    });
    const finish = function () {
      if (!drawing) return; drawing = false;
      if (pts.length < 4) { U.toast('太短了，多划几下'); return; }
      let length = 0; for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0]-pts[i-1][0], pts[i][1]-pts[i-1][1]);
      E.absorb('stroke', { n: pts.length, length: Math.round(length), ms: pts[pts.length-1][2] - pts[0][2],
        first: pts[0], last: pts[pts.length-1], sample: pts.filter(function (_, i) { return i % 3 === 0; }).slice(0, 24) });
      U.haptic(14); U.toast('这一笔已经混进去了'); done();
      setTimeout(function () { ctx.clearRect(0, 0, cv.width, cv.height); }, 900);
    };
    cv.addEventListener('pointerup', finish); cv.addEventListener('pointercancel', finish);
  }

  function stageFling(stage, state, done) {
    stage.innerHTML = '<div class="pad__hit" data-pad-hit><div class="stack" style="align-items:center;gap:var(--space-2)">' +
      icon('waves', 24) + '<span class="muted">快速划一下，或者甩一下手机</span>' +
      '<span class="micro" data-fling-val>峰值 0</span></div></div>';
    const out = $('[data-fling-val]', stage), hit = $('[data-pad-hit]', stage);
    let last = null, peak = 0, samples = 0;
    const motion = function (e) {
      const a = e.accelerationIncludingGravity || e.acceleration;
      if (!a) return;
      const v = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
      peak = Math.max(peak, v); samples++;
      out.textContent = '峰值 ' + peak.toFixed(1);
      if (v > 16 && !state.flingDone) {
        state.flingDone = true;
        E.absorb('fling', { source: 'motion', peak: Number(v.toFixed(2)), samples: samples });
        U.haptic(20); U.toast('甩动已记下'); done();
      }
    };
    if ('DeviceMotionEvent' in root) root.addEventListener('devicemotion', motion, { passive: true });
    state._cleanup = function () { root.removeEventListener('devicemotion', motion); state._flingMotion = null; };
    state._flingMotion = motion;
    hit.addEventListener('pointerdown', function (e) { last = [e.clientX, e.clientY, performance.now()]; peak = 0; });
    hit.addEventListener('pointermove', function (e) {
      if (!last) return;
      const now = performance.now(), dt = Math.max(1, now - last[2]);
      const v = Math.hypot(e.clientX - last[0], e.clientY - last[1]) / dt * 1000;
      peak = Math.max(peak, v); samples++;
      out.textContent = '峰值 ' + Math.round(peak);
      last = [e.clientX, e.clientY, now];
    });
    hit.addEventListener('pointerup', function () {
      if (!last) return; last = null;
      if (peak < 350) { U.toast('再快一点，或者甩一下手机'); return; }
      E.absorb('fling', { source: 'drag', peak: Math.round(peak), samples: samples });
      U.haptic(20); U.toast('这一下已经混进去了'); done();
    });
  }

  function renderPad(container, opts) {
    opts = opts || {};
    destroyPad(container);
    const compact = !!opts.compact;
    const state = { mode: opts.mode || S.settings.defaultMode, compact: compact, tapDone: false, flingDone: false };
    const seq = ++padSeq;
    container.innerHTML = padMarkup(compact, seq);
    const hint = $('[data-pad-hint]', container), stage = $('[data-pad-stage]', container);
    const radios = $$('.segmented__item', container);
    if (!compact) {
      const selectMode = function (btn) {
        radios.forEach(function (b) { b.setAttribute('aria-checked', String(b === btn)); });
        state.mode = btn.dataset.mode; E.absorbChoice(state.mode); renderStage(); refreshOne();
      };
      radios.forEach(function (btn) {
        btn.addEventListener('click', function () { selectMode(btn); });
        btn.addEventListener('keydown', function (e) {
          const i = radios.indexOf(btn); let j = -1;
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % radios.length;
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + radios.length) % radios.length;
          else return;
          e.preventDefault(); radios[j].focus(); selectMode(radios[j]);
        });
      });
      const initial = radios.find(function (b) { return b.dataset.mode === state.mode; }) || radios[0];
      initial.setAttribute('aria-checked', 'true');
    } else {
      hint.textContent = '用默认方式「' + MODES.find(function (m) { return m.id === state.mode; }).name + '」参与即可。';
    }
    function renderStage() {
      const m = MODES.find(function (x) { return x.id === state.mode; });
      if (!compact) hint.textContent = m.hint;
      if (state._cleanup) { state._cleanup(); state._cleanup = null; }
      stage.innerHTML = '';
      if (state.mode === 'hold') stageHold(stage, state, refreshOne);
      else if (state.mode === 'tap') stageTap(stage, state, refreshOne);
      else if (state.mode === 'stroke') stageStroke(stage, state, refreshOne);
      else stageFling(stage, state, refreshOne);
    }
    function refreshOne() {
      const s = E.summary();
      const setNum = function (sel, v) {
        const el = $(sel, container); if (!el) return;
        if (el.textContent === String(v)) return;
        el.textContent = v; el.classList.remove('is-bump'); void el.offsetWidth; el.classList.add('is-bump');
      };
      setNum('[data-pad-events]', s.events);
      setNum('[data-pad-bits]', s.bits);
      const meter = $('[data-pad-meter]', container);
      if (meter) {
        meter.style.transform = 'scaleX(' + s.level + ')';
        meter.classList.toggle('is-live', s.events > 0);
      }
    }
    renderStage();
    const resetBtn = $('[data-pad-reset]', container);
    let confirmTimer = 0;
    const clearConfirm = function () { resetBtn.classList.remove('is-confirm'); resetBtn.textContent = '重置本次参与'; };
    resetBtn.addEventListener('click', function () {
      if (!resetBtn.classList.contains('is-confirm')) {
        resetBtn.classList.add('is-confirm');
        resetBtn.textContent = '再点一次确认清空';
        clearTimeout(confirmTimer);
        confirmTimer = setTimeout(clearConfirm, 4000);
        return;
      }
      clearTimeout(confirmTimer); clearConfirm();
      E.resetParticipation(); U.toast('本次参与已清空'); refreshOne();
    });
    const entry = { container: container, state: state, refresh: refreshOne, destroy: function () {
      if (state._cleanup) { state._cleanup(); state._cleanup = null; }
    } };
    pads.push(entry); refreshOne();
    return entry;
  }
  function destroyPad(container) {
    for (let i = pads.length - 1; i >= 0; i--) {
      if (pads[i].container === container) { pads[i].destroy(); pads.splice(i, 1); }
    }
  }
  function refreshPads() { pads.forEach(function (p) { p.refresh(); }); }

  /* ============================================================
     3. 结果卡与通用渲染
     ============================================================ */
  function resultCard(rec, opts) {
    opts = opts || {};
    const r = rec.result || {}, vals = r.values || [];
    const many = vals.length > 1;
    const d = U.fmtDate(rec.ts);
    const actions = '<div class="result__actions">' +
      '<button type="button" class="btn btn--secondary" data-result="copy">' + icon('copy', 16) + ' 复制结果</button>' +
      '<button type="button" class="btn btn--secondary" data-result="again">' + icon('refresh', 16) + ' 再来一次</button>' +
      (opts.preset !== false ? '<button type="button" class="btn btn--secondary" data-result="preset">' + icon('save', 16) + ' 存为预设</button>' : '') +
      '<button type="button" class="btn btn--ghost" data-result="audit">' + icon('shield', 16) + ' 看这次审计</button>' +
      '</div>';
    return '<div class="card card--pad4 result-card reveal">' +
      '<div class="result-card__label">' + esc(rec.label || KINDS[rec.kind] || '结果') + ' · <span title="' + esc(d.full) + '">' + esc(d.label) + '</span></div>' +
      '<div class="result-number' + (vals.length === 1 ? ' result-number--accent' : '') + '">' + esc(r.display || '') + '</div>' +
      (many ? '<div class="result-list">' + vals.map(function (v, i) {
        return '<span class="result-list__item' + (i === 0 ? ' result-list__item--accent' : '') + '">' + esc(v) + '</span>';
      }).join('') + '</div>' : '') +
      (r.sentence ? '<p class="result__sentence">' + esc(r.sentence) + '</p>' : '') +
      actions +
      '<p class="micro" style="margin-top:var(--space-3)">种子指纹 ' + esc(rec.fingerprint || '') + ' · 参与 ' + (rec.humanEvents || 0) + ' 次 · ' + esc(rec.algo || '') + '</p>' +
      '</div>';
  }
  function bindResultActions(container, rec) {
    $$('[data-result]', container).forEach(function (b) {
      b.addEventListener('click', function () {
        const k = b.getAttribute('data-result');
        if (k === 'copy') U.copy((rec.result.values || []).join('\t'));
        else if (k === 'again') RND.Engine.repeatLast();
        else if (k === 'preset') savePreset(rec);
        else if (k === 'audit') openAudit(rec);
      });
    });
  }
  function savePreset(rec) {
    S.addPreset({ label: rec.label || KINDS[rec.kind], recipe: rec.recipe, params: rec.params });
    U.toast('已存为预设，在「更多工具」里能调出来');
  }
  function openAudit(rec) {
    const src = rec.sources || {};
    U.Sheet.open('这次是怎么来的', '<div class="stack">' +
      '<p class="muted">' + esc(rec.label || KINDS[rec.kind]) + ' · ' + esc(U.fmtDate(rec.ts).full) + '</p>' +
      '<div class="card card--pad4 stack">' +
      '<div class="row row--between"><span class="muted">种子指纹</span><span class="num">' + esc(rec.fingerprint) + '</span></div>' +
      '<div class="row row--between"><span class="muted">参与次数</span><span class="num">' + (rec.humanEvents || 0) + '</span></div>' +
      '<div class="row row--between"><span class="muted">参与熵（估计）</span><span class="num">' + (rec.humanBits || 0) + ' bit</span></div>' +
      '<div class="row row--between"><span class="muted">来源</span><span class="num">触摸 ' + (src.touch||0) + ' · 时序 ' + (src.timing||0) + ' · 运动 ' + (src.motion||0) + '</span></div>' +
      '<div class="row row--between"><span class="muted">配方</span><span class="num">' + esc(rec.recipe) + '</span></div>' +
      '<div class="row row--between"><span class="muted">算法</span><span class="num">' + esc(rec.algo) + '</span></div>' +
      '<div class="divider"></div>' +
      '<div><p class="micro">池快照（前 24 位）</p><p class="num" style="overflow-wrap:anywhere">' + esc(String(rec.poolHex || '').slice(0,24)) + '</p></div>' +
      '<div><p class="micro">本次种子</p><p class="num" style="overflow-wrap:anywhere;font-size:var(--text-xs)">' + esc(rec.seedHex || '') + '</p></div>' +
      '</div>' +
      '<p class="micro">种子由 256 位池、算法盐与计数器做 SHA-256 得到；给定同一份种子与同一份参数，结果可以逐位复现。用户的操作只增加不可预测性，不偏向任何候选。</p>' +
      '<button type="button" class="btn btn--secondary btn--block" id="audit-replay">' + icon('rotate', 16) + ' 复现并核对</button>' +
      '</div>', function (body) {
        $('#audit-replay', body).addEventListener('click', function () { U.Sheet.close(); RND.App.replayRecord(rec); });
      });
  }

  function recentList(container, filter, opt) {
    const recs = S.history().filter(filter || function () { return true; }).slice(0, opt && opt.limit || 5);
    if (!recs.length) {
      U.stateEmpty(container, {
        title: opt && opt.emptyTitle || '这里还是空的',
        body: opt && opt.emptyBody || '做完一次操作，结果会写进本机记录；最长文案、空列表、断网都不会让它破版。',
        actionLabel: opt && opt.actionLabel, onAction: opt && opt.onAction
      });
      return;
    }
    container.innerHTML = recs.map(function (r) {
      const d = U.fmtDate(r.ts);
      return '<div class="list-row"><div class="list-row__main">' +
        '<div class="list-row__title">' + esc((r.result.values || []).slice(0,3).join('、') || r.result.display || '') + '</div>' +
        '<div class="list-row__meta">' + esc(r.label || KINDS[r.kind]) + ' · <span title="' + esc(d.full) + '">' + esc(d.label) + '</span> · ' + esc(r.fingerprint) + '</div>' +
        '</div><div class="list-row__side"><button type="button" class="btn--icon" data-open-rec="' + esc(r.id) + '" aria-label="查看这条的审计">' + icon('eye', 16) + '</button></div></div>';
    }).join('');
    $$('[data-open-rec]', container).forEach(function (b) {
      b.addEventListener('click', function () {
        const rec = S.history().find(function (x) { return x.id === b.getAttribute('data-open-rec'); });
        if (rec) openAudit(rec);
      });
    });
  }

  /* ============================================================
     4. 生成页
     ============================================================ */
  function readGenParams() {
    return {
      min: $('#gen-min').value, max: $('#gen-max').value, step: $('#gen-step').value,
      decimals: $('#gen-decimals').value, count: $('#gen-count').value,
      dist: $('#gen-dist').value, exclude: $('#gen-exclude').value,
      repeat: $('#gen-repeat').checked, thousand: S.settings.thousand,
      mu: $('#gen-mu') ? $('#gen-mu').value : '', sigma: $('#gen-sigma') ? $('#gen-sigma').value : '',
      lambda: $('#gen-lambda') ? $('#gen-lambda').value : '', prob: $('#gen-prob') ? $('#gen-prob').value : '',
      weights: $('#gen-weights') ? parseList($('#gen-weights').value).map(Number) : null
    };
  }
  function validateGen() {
    const p = readGenParams(), lo = Number(p.min), hi = Number(p.max), step = Number(p.step);
    const dec = Number(p.decimals) | 0, count = Number(p.count) | 0;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { input: $('#gen-min'), msg: '最小或最大值不是数字。范围需要两个能算的数。填成 1 和 100 这样的数字。' };
    if (lo >= hi) return { input: $('#gen-max'), msg: '最小值比最大值还大。范围必须从小到大。把左边调小，或者把右边调大。' };
    if (!Number.isFinite(step) || step <= 0) return { input: $('#gen-step'), msg: '步进不能是 0 或负数。它决定相邻两个落点隔多远。填一个大于 0 的数，例如 1。' };
    if (!Number.isFinite(dec) || dec < 0 || dec > 8) return { input: $('#gen-decimals'), msg: '小数位超出范围。最多保留 8 位。填 0 到 8 之间的整数。' };
    if (!Number.isFinite(count) || count < 1 || count > 100) return { input: $('#gen-count'), msg: '一次生成的数量不在 1 到 100 之间。批量太大容易看不过来。填 1 到 100。' };
    const slots = Math.floor((hi - lo) / step + 1e-9) + 1;
    if (!p.repeat && count > slots) return { input: $('#gen-count'), msg: '关掉「允许重复」后，最多只能取 ' + slots + ' 个不同的值。把数量调小，或者重新打开允许重复。' };
    if (p.dist === 'weighted') {
      const w = p.weights || [];
      if (w.length !== slots) return { input: $('#gen-weights'), msg: '权重个数和落点个数对不上。一共有 ' + slots + ' 个落点。写 ' + slots + ' 个用逗号分开的数。' };
      if (w.reduce(function (a, b) { return a + (Number(b) || 0); }, 0) <= 0) return { input: $('#gen-weights'), msg: '权重之和是 0，没有可用的落点。至少给一个位置填上大于 0 的数。' };
    }
    return null;
  }
  function renderDistExtra() {
    const v = $('#gen-dist').value, box = $('#gen-dist-extra');
    const p = readGenParams();
    let html = '';
    if (v === 'normal') html = '<div class="field-pair"><label class="field"><span class="field__label">均值 μ</span><input class="input" id="gen-mu" type="number" inputmode="decimal" value="' + (p.mu || ((Number(p.min)+Number(p.max))/2)) + '"></label><label class="field"><span class="field__label">标准差 σ</span><input class="input" id="gen-sigma" type="number" inputmode="decimal" value="' + (p.sigma || 1) + '" min="0.0001"></label></div>';
    else if (v === 'exponential') html = '<label class="field"><span class="field__label">率参数 λ</span><input class="input" id="gen-lambda" type="number" inputmode="decimal" value="' + (p.lambda || 1) + '" min="0.0001"></label>';
    else if (v === 'bernoulli') html = '<label class="field"><span class="field__label">取最大值的概率</span><input class="input" id="gen-prob" type="number" inputmode="decimal" value="' + (p.prob || .5) + '" min="0" max="1" step="0.05"></label>';
    else if (v === 'weighted') {
      const slots = Math.floor((Number(p.max) - Number(p.min)) / (Number(p.step) || 1) + 1e-9) + 1;
      html = '<label class="field"><span class="field__label">每个落点的权重（' + slots + ' 个，逗号分开）</span><input class="input" id="gen-weights" type="text" inputmode="text" placeholder="1, 1, 2, 1"><span class="field__hint">留空则等权；写满 ' + slots + ' 个数才生效。</span></label>';
    }
    box.innerHTML = html ? '<div class="stack">' + html + '</div>' : '';
    $$('#gen-dist-extra input').forEach(function (i) {
      i.addEventListener('input', onGenParamsChange);
      i.addEventListener('change', onGenParamsChange);
    });
  }
  function refreshGenButton() {
    const btn = $('#gen-run'), reason = $('#gen-disabled-reason');
    const err = validateGen();
    const ready = E.ready() && !err;
    btn.disabled = !ready;
    const c = Number($('#gen-count').value) || 1;
    $('.btn__label', btn).textContent = '生成 ' + c + ' 个数';
    reason.textContent = err ? err.msg : (E.ready() ? '参与已完成，可以出数了。' : '先在上面完成一次操作，结果才会生成。');
  }
  function onGenParamsChange() {
    const err = validateGen();
    const inputs = $$('#page-generate .input, #page-generate .select');
    inputs.forEach(function (i) { i.removeAttribute('aria-invalid'); i.removeAttribute('aria-describedby'); });
    if (err) U.fieldError($('#gen-error'), err.input, err.msg);
    else U.clearError($('#gen-error'));
    refreshGenButton();
  }
  function runGenerate() {
    const err = validateGen();
    if (err) { U.fieldError($('#gen-error'), err.input, err.msg); return; }
    const p = readGenParams();
    if (p.dist === 'normal' && $('#gen-mu')) { /* μ/σ 已由范围缩放；这里只把用户值写进审计 */ p.mu = $('#gen-mu').value; p.sigma = $('#gen-sigma').value; }
    const rec = RND.Engine.generate({ kind: 'number', label: '随机数 ' + p.min + '–' + p.max, recipe: 'number', params: p });
    if (rec) {
      const slot = $('#gen-result-slot');
      slot.innerHTML = resultCard(rec);
      bindResultActions(slot, rec);
      slot.scrollIntoView({ behavior: S.settings.reducedMotion ? 'auto' : 'smooth', block: 'nearest' });
    }
  }

  /* ============================================================
     5. 决策页
     ============================================================ */
  function refreshDecButton() {
    const btn = $('#yn-run');
    btn.disabled = !E.ready();
    $('#yn-disabled-reason').textContent = E.ready() ? '参与已完成，可以定了。' : '先在上面拍一下，决定才会生成。';
  }
  function runDecide() {
    const p = {
      yesWeight: Number($('#yn-weight').value), maybe: $('#yn-maybe').checked,
      question: $('#yn-question').value.trim()
    };
    const rec = RND.Engine.generate({ kind: 'decide', label: p.question ? '决定：' + p.question : '是或否',
      recipe: 'decide', params: p, question: p.question });
    if (!rec) return;
    const slot = $('#yn-result-slot');
    slot.innerHTML = resultCard(rec, { preset: false }) +
      '<div class="card card--pad4" style="margin-top:var(--space-2)"><p class="card__title">后来我选了</p>' +
      '<div class="radio-group" style="margin-top:var(--space-2)" role="radiogroup" aria-label="事后复盘">' +
      ['是','否','再想想','还没定'].map(function (x, i) {
        return '<label class="radio-card"><input type="radio" name="yn-actual" value="' + x + '"' + (i === 3 ? ' checked' : '') + '><span>' + x + '</span></label>';
      }).join('') + '</div><p class="micro" style="margin-top:var(--space-2)">只在记录里补一笔，不影响已经出的结果。</p></div>';
    bindResultActions(slot, rec);
    $$('input[name="yn-actual"]', slot).forEach(function (r) {
      r.addEventListener('change', function () {
        S.patchHistory(rec.id, { actual: r.value });
        U.toast('记下了：' + r.value);
      });
    });
  }

  /* ============================================================
     6. 清单页
     ============================================================ */
  function currentMode() {
    const b = $('#list-mode [aria-checked="true"]');
    return b ? b.getAttribute('data-mode') : 'draw';
  }
  function renderListItems() {
    const list = S.activeList(), box = $('#list-items');
    $('#list-count').textContent = list.items.filter(function (i) { return i.enabled !== false; }).length + ' / ' + list.items.length + ' 项可用';
    $('#current-list-name').textContent = list.name;
    if (!list.items.length) {
      U.stateEmpty(box, {
        title: '这张清单还没有项目',
        body: '一次抽签需要至少一项。把几行字粘到上面，或者挑一个现成模板起手。',
        actionLabel: '用「午餐吃啥」模板', onAction: function () { S.applyTemplate('午餐吃啥'); renderListItems(); U.toast('已经放进一张新清单'); }
      });
      return;
    }
    box.innerHTML = '<div class="mt-2">' + list.items.map(function (it, i) {
      const drawn = list.drawn.indexOf(it.id) >= 0;
      return '<div class="list-row" data-item="' + esc(it.id) + '">' +
        '<span class="list-row__index num">' + (i+1) + '</span>' +
        '<div class="list-row__main">' +
        '<div class="list-row__title">' + esc(it.text) + '</div>' +
        '<div class="list-row__meta">' + (drawn ? '本轮已抽中 · ' : '') +
        (it.enabled === false ? '已停用 · ' : '') + '权重 ' + (it.weight || 1) + '</div></div>' +
        '<div class="list-row__side"><button type="button" class="btn--icon" data-item-edit="' + esc(it.id) + '" aria-label="编辑第 ' + (i+1) + ' 项">' + icon('edit', 16) + '</button></div>' +
        '</div>';
    }).join('') + '</div>';
    $$('[data-item-edit]', box).forEach(function (b) {
      b.addEventListener('click', function () { openItemEditor(list, b.getAttribute('data-item-edit')); });
    });
  }
  function openItemEditor(list, id) {
    const item = list.items.find(function (x) { return x.id === id; });
    if (!item) return;
    const index = list.items.findIndex(function (x) { return x.id === id; });
    const html = '<div class="stack">' +
      '<label class="field"><span class="field__label">内容</span><input class="input" id="ie-text" type="text" value="' + esc(item.text) + '" autocomplete="off"></label>' +
      '<label class="field"><span class="field__label">权重</span><input class="input" id="ie-weight" type="number" inputmode="numeric" min="0" max="999" value="' + (item.weight || 1) + '"><span class="field__hint">0 表示不会被抽中；改动即时生效。</span></label>' +
      '<label class="switch-row"><span class="switch-row__text"><span class="switch-row__title">启用这一项</span><span class="switch-row__hint">拨动即生效，不进保存流程。</span></span>' +
      '<input type="checkbox" role="switch" id="ie-enabled"' + (item.enabled !== false ? ' checked' : '') + '><span class="switch"><span class="switch__knob"></span></span></label>' +
      '<div class="row"><button type="button" class="btn btn--secondary" id="ie-up">' + icon('up', 16) + ' 上移</button>' +
      '<button type="button" class="btn btn--secondary" id="ie-down">' + icon('down', 16) + ' 下移</button></div>' +
      '<button type="button" class="btn btn--danger btn--block" id="ie-del">' + icon('trash', 16) + ' 删除这一项</button>' +
      '<p class="micro">第 ' + (index + 1) + ' 项，共 ' + list.items.length + ' 项。删除会复述对象并二次确认。</p>' +
      '</div>';
    U.Sheet.open('编辑项目', html, function (body) {
      const persist = function () { S.saveList(list); renderListItems(); refreshListButton(); };
      $('#ie-text', body).addEventListener('change', function (e) {
        item.text = e.target.value.trim() || item.text; persist(); U.toast('内容已改');
      });
      $('#ie-weight', body).addEventListener('change', function (e) {
        item.weight = Math.max(0, Math.min(999, Number(e.target.value) || 0)); persist(); U.toast('权重已改，即时生效');
      });
      $('#ie-enabled', body).addEventListener('change', function (e) {
        item.enabled = e.target.checked; persist(); U.toast(e.target.checked ? '已启用，即时生效' : '已停用，即时生效');
      });
      const move = function (d) {
        const j = index + d;
        if (j < 0 || j >= list.items.length) { U.toast('已经到头了'); return; }
        const t = list.items[index]; list.items[index] = list.items[j]; list.items[j] = t;
        persist(); U.Sheet.close(); U.toast('顺序已调整');
      };
      $('#ie-up', body).addEventListener('click', function () { move(-1); });
      $('#ie-down', body).addEventListener('click', function () { move(1); });
      $('#ie-del', body).addEventListener('click', function () {
        U.Sheet.close();
        U.confirmDanger({
          title: '删除这一项', body: '删除后会立刻从这张清单里消失。',
          objectLabel: '「' + item.text + '」', confirmLabel: '删除这项',
          onConfirm: function () {
            list.items = list.items.filter(function (x) { return x.id !== id; });
            S.saveList(list); renderListItems(); refreshListButton(); U.toast('已删除');
          }
        });
      });
    });
  }
  function refreshListButton() {
    const mode = currentMode(), btn = $('#list-run'), list = S.activeList();
    const n = Math.max(1, Number($('#list-draw-n').value) | 0);
    const g = Math.max(2, Number($('#list-group-n').value) | 0);
    const label = mode === 'draw' ? '抽 ' + n + ' 项' : mode === 'group' ? '分成 ' + g + ' 组' : '打乱顺序';
    $('.btn__label', btn).textContent = label;
    const usableCount = list.items.filter(function (i) { return i.enabled !== false && list.drawn.indexOf(i.id) < 0; }).length;
    const ok = E.ready() && (mode !== 'draw' ? list.items.length > (mode === 'order' ? 1 : 0) : usableCount >= 1);
    btn.disabled = !ok;
    $('#list-disabled-reason').textContent = !E.ready() ? '先动手混一下，才能抽。'
      : mode === 'draw' && usableCount < 1 ? '这一轮的项目都抽过了。点「重置这一轮」再抽。'
      : '参与已完成，可以开始了。';
  }
  function runList() {
    const mode = currentMode(), list = S.activeList();
    const items = list.items.map(function (i) { return { id: i.id, text: i.text, weight: i.weight, enabled: i.enabled }; });
    let recipe, params, label;
    if (mode === 'draw') {
      recipe = 'itemsDraw'; label = '抽项目 · ' + list.name;
      params = { items: items, k: Math.max(1, Number($('#list-draw-n').value) | 0),
        drawn: list.drawn.slice(), noReplace: $('#list-no-replace').checked };
    } else if (mode === 'group') {
      recipe = 'itemsGroup'; label = '分组 · ' + list.name;
      params = { items: items, groups: Math.max(2, Number($('#list-group-n').value) | 0) };
    } else {
      recipe = 'itemsOrder'; label = '排序 · ' + list.name; params = { items: items };
    }
    const rec = RND.Engine.generate({ kind: mode === 'draw' ? 'itemsDraw' : mode === 'group' ? 'itemsGroup' : 'itemsOrder',
      label: label, recipe: recipe, params: params });
    if (!rec) return;
    if (mode === 'draw' && $('#list-no-replace').checked && rec.result.meta && rec.result.meta.ids) {
      rec.result.meta.ids.forEach(function (id) { if (list.drawn.indexOf(id) < 0) list.drawn.push(id); });
      S.saveList(list);
      renderListItems(); refreshListButton();
    }
    const slot = $('#list-result-slot');
    slot.innerHTML = resultCard(rec, { preset: false });
    bindResultActions(slot, rec);
  }

  /* ============================================================
     7. 我的页：指标 / 直方图 / 审计 / 设置
     ============================================================ */
  function renderMetrics() {
    const m = RND.Stats.metrics(S.history());
    $('#metrics').innerHTML =
      '<div class="metric"><div class="metric__value num">' + m.total + '</div><div class="metric__label">累计次数</div></div>' +
      '<div class="metric"><div class="metric__value num">' + m.week + '</div><div class="metric__label">近 7 天</div></div>' +
      '<div class="metric"><div class="metric__value num">' + m.humanBits + '</div><div class="metric__label">参与熵·估计 bit</div></div>';
  }
  function renderChart() {
    const data = RND.Stats.histogram(S.history(), 8);
    RND.Stats.drawChart($('#histogram'), data);
    $('#chart-legend').textContent = data.total
      ? '把最近的数字结果按区间分成 8 桶，共 ' + data.total + ' 次。条形都从 0 起，看的是长期形状。'
      : '还没有足够的数字结果。先在生成页出几次数。';
  }
  let selectedIds = new Set();
  function renderHistory() {
    const q = ($('#history-search').value || '').trim().toLowerCase();
    const recs = S.history().filter(function (r) {
      if (!q) return true;
      const hay = [r.label, r.recipe, r.fingerprint, r.question, (r.result.values||[]).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    const box = $('#history-list');
    if (!recs.length) {
      U.stateError(box, {
        title: q ? '没有匹配的记录' : '还没有记录',
        body: q ? '这个关键词没有命中任何一次结果。换个词，或者清空搜索框看全部。' : '记录会在第一次生成后出现，包含参数、种子指纹与参与来源。',
        actionLabel: q ? '清空搜索' : null,
        onAction: q ? function () { $('#history-search').value = ''; renderHistory(); } : null
      });
      return;
    }
    box.innerHTML = recs.slice(0, 60).map(function (r) {
      const d = U.fmtDate(r.ts);
      return '<label class="check-row" style="border-bottom:1px solid var(--color-border)">' +
        '<input type="checkbox" data-hist-check value="' + esc(r.id) + '"' + (selectedIds.has(r.id) ? ' checked' : '') + '>' +
        '<span class="check-row__text" style="flex:1;min-width:0">' +
        '<span class="list-row__title" style="display:block">' + esc((r.result.values||[]).slice(0,3).join('、') || r.result.display) + '</span>' +
        '<span class="list-row__meta">' + esc(r.label || KINDS[r.kind]) + ' · <span title="' + esc(d.full) + '">' + esc(d.label) + '</span> · ' + esc(r.fingerprint) +
        (r.actual ? ' · 后来选了' + esc(r.actual) : '') + '</span></span>' +
        '<button type="button" class="btn--icon" data-hist-open="' + esc(r.id) + '" aria-label="查看审计">' + icon('eye', 16) + '</button>' +
        '</label>';
    }).join('') + (recs.length > 60 ? '<p class="micro" style="margin-top:var(--space-2)">只显示最近 60 条，导出可以拿到全部。</p>' : '');
    $$('[data-hist-check]', box).forEach(function (c) {
      c.addEventListener('change', function () {
        if (c.checked) selectedIds.add(c.value); else selectedIds.delete(c.value);
      });
    });
    $$('[data-hist-open]', box).forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.preventDefault();
        const r = S.history().find(function (x) { return x.id === b.getAttribute('data-hist-open'); });
        if (r) openAudit(r);
      });
    });
  }
  function renderSettings() {
    const s = S.settings, box = $('#settings-block');
    const radios = function (name, label, opts, value) {
      return '<div class="field"><span class="field__label">' + esc(label) + '</span><div class="radio-group" role="radiogroup" aria-label="' + esc(label) + '">' +
        opts.map(function (o) {
          return '<label class="radio-card"><input type="radio" name="' + name + '" value="' + o[0] + '"' + (o[0] === value ? ' checked' : '') + '><span>' + esc(o[1]) + '</span></label>';
        }).join('') + '</div></div>';
    };
    const sw = function (id, title, hint, on) {
      return '<label class="switch-row"><span class="switch-row__text"><span class="switch-row__title">' + esc(title) + '</span><span class="switch-row__hint">' + esc(hint) + '</span></span>' +
        '<input type="checkbox" role="switch" id="' + id + '"' + (on ? ' checked' : '') + '><span class="switch"><span class="switch__knob"></span></span></label>';
    };
    box.innerHTML = radios('set-theme', '外观', [['light','浅色'],['dark','深色'],['system','跟随系统']], s.theme) +
      radios('set-accent', '强调色', [['teal','墨青'],['ochre','赭石'],['pine','松绿']], s.accent) +
      radios('set-min', '每次至少参与', [['1','1 次'],['2','2 次'],['3','3 次']], String(s.minEvents)) +
      radios('set-mode', '默认参与方式', MODES.map(function (m) { return [m.id, m.name]; }), s.defaultMode) +
      '<div class="divider"></div>' +
      sw('set-reduced', '减少动效', '拨动即生效，内容始终可见。', s.reducedMotion) +
      sw('set-sound', '提示音', '很轻的一声，拨动即生效。', s.sound) +
      sw('set-haptic', '触感反馈', '完成一次操作时短振一下。', s.haptic) +
      sw('set-thousand', '数字千分位', '只改显示，不改数值。', s.thousand);
    const patch = function (p, msg) {
      S.patchSettings(p); RND.App.applySettings(); U.toast(msg || '已即时生效');
    };
    $$('input[name="set-theme"]', box).forEach(function (r) { r.addEventListener('change', function () { patch({ theme: r.value }, '外观已切换'); }); });
    $$('input[name="set-accent"]', box).forEach(function (r) { r.addEventListener('change', function () { patch({ accent: r.value }, '强调色已换'); }); });
    $$('input[name="set-min"]', box).forEach(function (r) { r.addEventListener('change', function () { patch({ minEvents: Number(r.value) }, '参与门槛已改'); }); });
    $$('input[name="set-mode"]', box).forEach(function (r) { r.addEventListener('change', function () { patch({ defaultMode: r.value }, '默认方式已改'); }); });
    [['set-reduced','reducedMotion'],['set-sound','sound'],['set-haptic','haptic'],['set-thousand','thousand']].forEach(function (pair) {
      $('#' + pair[0], box).addEventListener('change', function (e) {
        const o = {}; o[pair[1]] = e.target.checked; patch(o);
      });
    });
  }
  function renderMe() {
    renderMetrics(); renderChart(); renderHistory(); renderSettings();
  }

  /* ============================================================
     8. 浮层：工具 / 模板 / 清单 / 预设 / 熵池说明 / 导入导出
     ============================================================ */
  const TOOLS = [
    { key: 'dice', name: '骰子', icon: 'dice', desc: '多个骰面，可加修正值' },
    { key: 'coin', name: '硬币', icon: 'coin', desc: '连抛几次，看正反分布' },
    { key: 'wheel', name: '转盘', icon: 'target', desc: '自定义扇区，停在哪算哪' },
    { key: 'password', name: '口令', icon: 'key', desc: '避开易混字符，显示强度' },
    { key: 'color', name: '颜色', icon: 'palette', desc: '限定色相范围，给 hex' },
    { key: 'date', name: '日期', icon: 'calendar', desc: '在一段日子里挑一天' },
    { key: 'time', name: '时刻', icon: 'clock', desc: '在两个时刻之间挑一分钟' },
    { key: 'combo', name: '号码组合', icon: 'grid', desc: '从 N 里取 K 个，不放回' },
    { key: 'string', name: '字符串', icon: 'type', desc: '自定义字符集与长度' },
    { key: 'uuid', name: '标识符', icon: 'lock', desc: '版本 4 格式，本机生成' },
    { key: 'percent', name: '百分比', icon: 'percent', desc: '0% 到 100%，可留小数' }
  ];
  function field(label, id, type, value, extra) {
    return '<label class="field"><span class="field__label">' + esc(label) + '</span>' +
      '<input class="input" id="' + id + '" type="' + (type || 'text') + '" value="' + esc(value == null ? '' : value) + '" ' + (extra || '') + '></label>';
  }
  function toolParams(key) {
    switch (key) {
      case 'dice': return '<div class="field-pair">' + field('骰面数','t-sides','number','6','min="2" max="1000"') + field('掷几个','t-count','number','2','min="1" max="50"') + '</div>' + field('修正值','t-mod','number','0');
      case 'coin': return field('抛几次','t-count','number','5','min="1" max="50"');
      case 'wheel': return field('扇区（逗号分开）','t-labels','text','A, B, C, D, E, F');
      case 'password': return field('长度','t-len','number','16','min="4" max="128"') +
        '<label class="check-row"><input type="checkbox" id="t-symbols"><span class="check-row__text">加入符号</span></label>' +
        '<p class="micro">默认已去掉 0/O、1/l/I 这类容易看错的字符。</p>';
      case 'color': return '<div class="field-pair">' + field('色相起','t-hmin','number','150','min="0" max="360"') + field('色相止','t-hmax','number','260','min="0" max="360"') + '</div>';
      case 'date': return '<div class="field-pair">' + field('从','t-from','date','2026-01-01') + field('到','t-to','date','2026-12-31') + '</div>';
      case 'time': return '<div class="field-pair">' + field('从','t-from','time','09:00') + field('到','t-to','time','18:00') + '</div>';
      case 'combo': return '<div class="field-pair">' + field('号码池 1–N','t-pool','number','33','min="2" max="999"') + field('取几个','t-pick','number','6','min="1"') + '</div>';
      case 'string': return field('字符集','t-charset','text','abcdefghijklmnopqrstuvwxyz0123456789') + field('长度','t-len','number','12','min="1" max="256"');
      case 'percent': return field('小数位','t-dec','number','0','min="0" max="4"');
      default: return '<p class="muted">这个工具不需要额外参数，动手就能出结果。</p>';
    }
  }
  function readToolParams(key) {
    const v = function (id) { const e = $('#' + id); return e ? e.value : ''; };
    const c = function (id) { const e = $('#' + id); return e ? e.checked : false; };
    switch (key) {
      case 'dice': return { sides: v('t-sides'), count: v('t-count'), modifier: v('t-mod') };
      case 'coin': return { count: v('t-count') };
      case 'wheel': return { labels: v('t-labels'), spin: 3 };
      case 'password': return { length: v('t-len'), symbols: c('t-symbols') };
      case 'color': return { hueMin: v('t-hmin'), hueMax: v('t-hmax') };
      case 'date': case 'time': return { from: v('t-from'), to: v('t-to') };
      case 'combo': return { pool: v('t-pool'), pick: v('t-pick') };
      case 'string': return { charset: v('t-charset'), length: v('t-len') };
      case 'percent': return { decimals: v('t-dec') };
      default: return {};
    }
  }
  function openTools() {
    const presets = S.presets();
    const html = '<div class="stack">' +
      '<p class="muted">这些工具都走同一个参与式引擎：先动手，再出结果。</p>' +
      (presets.length ? '<div class="field"><span class="field__label">我的预设</span><div class="stack">' +
        presets.slice(0,6).map(function (p) { return '<button type="button" class="btn btn--secondary btn--block" data-preset="' + esc(p.id) + '">' + icon('save',16) + ' ' + esc(p.label) + '</button>'; }).join('') +
        '</div></div>' : '') +
      '<div class="field"><span class="field__label">全部工具</span><div class="stack">' +
      TOOLS.map(function (t) {
        return '<button type="button" class="btn btn--secondary btn--block" style="justify-content:flex-start" data-tool="' + t.key + '">' +
          icon(t.icon, 20) + '<span style="flex:1;text-align:left">' + esc(t.name) + '<span class="tag" style="display:block"> ' + esc(t.desc) + '</span></span>' + icon('down', 16) + '</button>';
      }).join('') + '</div></div></div>';
    U.Sheet.open('更多工具', html, function (body) {
      $$('[data-tool]', body).forEach(function (b) {
        b.addEventListener('click', function () { openToolConfig(b.getAttribute('data-tool')); });
      });
      $$('[data-preset]', body).forEach(function (b) {
        b.addEventListener('click', function () {
          const p = S.presets().find(function (x) { return x.id === b.getAttribute('data-preset'); });
          if (!p) return;
          U.Sheet.close();
          RND.Engine.generate({ kind: 'tool', label: p.label, recipe: p.recipe, params: p.params });
          U.toast('已按预设出了一次，结果在生成页');
        });
      });
    });
  }
  function openToolConfig(key) {
    const t = TOOLS.find(function (x) { return x.key === key; }) || { name: key, key: key };
    const html = '<div class="stack">' + toolParams(key) +
      '<div class="divider"></div>' +
      '<div class="entropy-pad card" id="pad-tool"></div>' +
      '<button type="button" class="btn btn--primary btn--block" id="tool-run" disabled><span class="btn__label">生成 ' + esc(t.name) + '</span><span class="btn__spinner" aria-hidden="true"></span></button>' +
      '<p class="micro" id="tool-reason">先在上面完成一次操作。</p>' +
      '<div id="tool-error" role="alert"></div>' +
      '</div>';
    let sheetCleanup = null;
    U.Sheet.open(t.name, html, function (body) {
      renderPad($('#pad-tool', body), { compact: true });
      const btn = $('#tool-run', body);
      const refresh = function () {
        btn.disabled = !E.ready();
        const reason = $('#tool-reason', body);
        if (reason) reason.textContent = E.ready() ? '参与已完成，可以出结果了。' : '先在上面完成一次操作。';
      };
      const unsub = E.onChange(refresh); refresh();
      btn.addEventListener('click', function () {
        const params = readToolParams(key);
        U.clearError($('#tool-error', body));
        let rec;
        try {
          rec = RND.Engine.generate({ kind: 'tool', label: t.name, recipe: key, params: params });
        } catch (err) {
          U.fieldError($('#tool-error', body), null, err.message + '。参数没对上。按提示改一下再试。');
          return;
        }
        if (!rec) return;
        U.Sheet.close();
        const slot = $('#gen-result-slot');
        slot.innerHTML = resultCard(rec);
        bindResultActions(slot, rec);
        RND.App.switchTab('generate');
        setTimeout(function () { slot.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 60);
      });
      sheetCleanup = function () { unsub(); destroyPad($('#pad-tool', body)); };
    }, function () { if (sheetCleanup) { sheetCleanup(); sheetCleanup = null; } });
  }
  function openTemplates() {
    const list = S.templates();
    U.Sheet.open('用模板起手', '<div class="stack"><p class="muted">模板会复制成一张新清单，不影响原来的。</p>' +
      '<div class="radio-group" role="radiogroup" aria-label="选一个模板" style="flex-direction:column;align-items:stretch">' +
      list.map(function (t, i) {
        return '<label class="radio-card" style="justify-content:flex-start"><input type="radio" name="tpl" value="' + esc(t.name) + '"' + (i === 0 ? ' checked' : '') + '><span>' + esc(t.name) + ' <span class="tag">· ' + t.items.length + ' 项</span></span></label>';
      }).join('') + '</div>' +
      '<button type="button" class="btn btn--primary btn--block" id="tpl-apply">用这个模板</button></div>', function (body) {
        $('#tpl-apply', body).addEventListener('click', function () {
          const name = $('input[name="tpl"]:checked', body).value;
          S.applyTemplate(name); U.Sheet.close(); renderListItems(); refreshListButton();
          U.toast('已复制「' + name + '」');
        });
      });
  }
  function openListPicker() {
    const lists = S.state.lists;
    U.Sheet.open('切换清单', '<div class="stack">' +
      '<div class="radio-group" role="radiogroup" aria-label="清单" style="flex-direction:column;align-items:stretch">' +
      lists.map(function (l) {
        return '<label class="radio-card" style="justify-content:space-between"><span><input type="radio" name="lp" value="' + esc(l.id) + '"' + (l.id === S.state.activeListId ? ' checked' : '') + '> ' + esc(l.name) + '</span><span class="tag">' + l.items.length + ' 项</span></label>';
      }).join('') + '</div>' +
      '<div class="row"><button type="button" class="btn btn--secondary" id="lp-rename">' + icon('edit',16) + ' 改名</button>' +
      '<button type="button" class="btn btn--danger" id="lp-delete">' + icon('trash',16) + ' 删除这张</button></div>' +
      '<button type="button" class="btn btn--primary btn--block" id="lp-ok">切到这张</button></div>', function (body) {
        $('#lp-ok', body).addEventListener('click', function () {
          const id = $('input[name="lp"]:checked', body).value;
          S.setActiveList(id); U.Sheet.close(); renderListItems(); refreshListButton(); U.toast('已切换');
        });
        $('#lp-rename', body).addEventListener('click', function () {
          const id = $('input[name="lp"]:checked', body).value;
          const l = S.state.lists.find(function (x) { return x.id === id; });
          const name = root.prompt('给这张清单起个名字', l ? l.name : '');
          if (name && name.trim()) { S.renameList(id, name.trim()); U.Sheet.close(); renderListItems(); U.toast('已改名'); }
        });
        $('#lp-delete', body).addEventListener('click', function () {
          const id = $('input[name="lp"]:checked', body).value;
          const l = S.state.lists.find(function (x) { return x.id === id; });
          if (S.state.lists.length <= 1) { U.toast('至少留一张清单'); return; }
          U.Sheet.close();
          U.confirmDanger({ title: '删除整张清单', body: '这张清单里的项目会一起消失。',
            objectLabel: '「' + (l ? l.name : '') + '」共 ' + (l ? l.items.length : 0) + ' 项', confirmLabel: '删除这张清单',
            onConfirm: function () { S.removeList(id); renderListItems(); refreshListButton(); U.toast('已删除'); } });
        });
      });
  }
  function openEntropyInfo() {
    const s = E.summary();
    U.Sheet.open('熵池说明', '<div class="stack">' +
      '<p class="muted">结果不是凭空来的：你先选参与方式，再做完一次操作，池子被搅动之后才出数。</p>' +
      '<div class="card card--pad4 stack">' +
      '<div class="row row--between"><span class="muted">池长度</span><span class="num">256 位</span></div>' +
      '<div class="row row--between"><span class="muted">本次参与</span><span class="num">' + s.events + ' 次 / 估计 ' + s.bits + ' bit</span></div>' +
      '<div class="row row--between"><span class="muted">来源</span><span class="num">触摸 ' + s.sources.touch + ' · 时序 ' + s.sources.timing + ' · 运动 ' + s.sources.motion + '</span></div>' +
      '<div class="row row--between"><span class="muted">计数器</span><span class="num">' + E.counter + '</span></div>' +
      '<div><p class="micro">当前快照（前 32 位）</p><p class="num" style="overflow-wrap:anywhere">' + esc(E.snapshot().slice(0,32)) + '</p></div>' +
      '</div>' +
      '<div class="banner banner--info">' + icon('info',16) + '<span>公平性边界：操作只增加不可预测性，不参与候选偏向；抽取走拒绝采样，避免取模偏差。</span></div>' +
      '<p class="micro">「估计 bit」只用来提示参与程度，不是密码学熵的证明。种子 = SHA-256(池 ‖ 算法盐 ‖ 计数器)，发生器为 sfc32；结果出来后再把结果搅回池里，所以同样的输入不会重放。</p>' +
      '<button type="button" class="btn btn--secondary btn--block" id="ei-reset">' + icon('refresh',16) + ' 重置整个熵池</button>' +
      '</div>', function (body) {
        $('#ei-reset', body).addEventListener('click', function () {
          E.resetAll(); S.patchSettings({}); U.Sheet.close(); refreshPads(); U.toast('熵池已重新装填');
        });
      });
  }
  function openAboutAlgo() {
    U.Sheet.open('算法与参与原理', '<div class="stack">' +
      '<div class="card card--pad4 stack">' +
      '<p class="card__title">一、先把决定记下来</p><p class="muted">四种参与方式互斥且默认选中一项；切换方式这个「决定」本身会先搅一次池。</p>' +
      '<div class="divider"></div>' +
      '<p class="card__title">二、再把操作逐条吸收</p><p class="muted">按住时长、连点间隔、划线坐标与速度、甩动峰值，连同高精度时间戳，逐条混入 256 位池。</p>' +
      '<div class="divider"></div>' +
      '<p class="card__title">三、出种子，再出结果</p><p class="muted">池 ‖ 算法盐 ‖ 计数器 → SHA-256 → sfc32。整数用拒绝采样，洗牌用 Fisher–Yates，加权用累计权重。</p>' +
      '<div class="divider"></div>' +
      '<p class="card__title">四、结果回灌</p><p class="muted">结果本身再搅回池里，参与计数归零，下一次必须重新动手。</p>' +
      '</div>' +
      '<div class="banner">' + icon('shield',16) + '<span>无网络请求、无账号、无第三方库。记录只留在这台设备；清除后本机不留副本。</span></div>' +
      '<p class="micro">可复现 ≠ 可预测：复现需要记录里的完整种子，而种子在下一次参与后就会改变。这个方法不用于加密密钥生成。</p>' +
      '</div>');
  }
  function openExport() {
    U.Sheet.open('导出', '<div class="stack">' +
      '<p class="muted">导出的是本机文件，不经过任何服务器。至少选一项才能导出。</p>' +
      '<label class="check-row"><input type="checkbox" id="ex-history" checked><span class="check-row__text">审计记录（含种子与参数）</span></label>' +
      '<label class="check-row"><input type="checkbox" id="ex-lists" checked><span class="check-row__text">清单与预设</span></label>' +
      '<label class="check-row"><input type="checkbox" id="ex-pool"><span class="check-row__text">当前熵池快照（含内部状态）</span></label>' +
      '<p class="micro" id="ex-why">未勾选时不能导出：没有内容可写。至少留一项。</p>' +
      '<button type="button" class="btn btn--primary btn--block" id="ex-json">导出 JSON</button>' +
      '<button type="button" class="btn btn--secondary btn--block" id="ex-csv">导出记录 CSV</button>' +
      '</div>', function (body) {
        const boxes = $$('input[type="checkbox"]', body).filter(function (c) { return c.id.indexOf('ex-') === 0; });
        const btnJ = $('#ex-json', body), btnC = $('#ex-csv', body);
        const refresh = function () {
          const any = boxes.some(function (c) { return c.checked; });
          btnJ.disabled = !any; btnC.disabled = !$('#ex-history', body).checked;
          $('#ex-why', body).textContent = any ? '已选好，可以导出。' : '未勾选时不能导出：没有内容可写。至少留一项。';
        };
        boxes.forEach(function (c) { c.addEventListener('change', refresh); }); refresh();
        btnJ.addEventListener('click', function () {
          const d = { app: '随机器专业版', version: 1, exportedAt: new Date().toISOString() };
          if ($('#ex-history', body).checked) d.history = S.history();
          if ($('#ex-lists', body).checked) { d.lists = S.state.lists; d.presets = S.state.presets; }
          if ($('#ex-pool', body).checked) d.poolHex = E.snapshot();
          U.download('随机器_导出.json', JSON.stringify(d, null, 2), 'application/json');
        });
        btnC.addEventListener('click', function () {
          const rows = [['时间','类型','配方','参数','结果','种子指纹','参与次数','参与熵','后来选了']];
          S.history().forEach(function (r) {
            rows.push([new Date(r.ts).toISOString(), KINDS[r.kind] || r.kind, r.recipe,
              JSON.stringify(r.params), (r.result.values||[]).join(' | '), r.fingerprint,
              r.humanEvents, r.humanBits, r.actual || '']);
          });
          const csv = rows.map(function (row) { return row.map(function (c) { return '"' + String(c).replace(/"/g,'""') + '"'; }).join(','); }).join('\r\n');
          U.download('随机器_记录.csv', '\ufeff' + csv, 'text/csv');
        });
      });
  }
  function importFile() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json,application/json,text/plain';
    input.addEventListener('change', function () {
      const f = input.files && input.files[0]; if (!f) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const d = JSON.parse(String(reader.result));
          if (Array.isArray(d.lists)) {
            d.lists.forEach(function (l) {
              if (l && Array.isArray(l.items) && !S.state.lists.some(function (x) { return x.id === l.id; })) S.state.lists.push(l);
            });
            S.save();
          } else S.importJSON(String(reader.result));
          renderListItems(); refreshListButton(); U.toast('导入完成');
        } catch (e) { U.toast('文件读不出来：不是本机能识别的 JSON'); }
      };
      reader.readAsText(f, 'utf-8');
    });
    input.click();
  }

  /* ============================================================
     9. 绑定与初始化
     ============================================================ */
  function bind() {
    $('#gen-run').addEventListener('click', runGenerate);
    $('#yn-run').addEventListener('click', runDecide);
    $('#list-run').addEventListener('click', runList);
    $$('#page-generate .input, #page-generate .select').forEach(function (i) {
      i.addEventListener('input', onGenParamsChange);
      i.addEventListener('change', onGenParamsChange);
    });
    $('#gen-dist').addEventListener('change', function () { renderDistExtra(); onGenParamsChange(); });
    $('#gen-repeat').addEventListener('change', function (e) {
      U.toast(e.target.checked ? '允许重复，已即时生效' : '不重复，已即时生效'); onGenParamsChange();
    });
    $('#yn-weight').addEventListener('input', function (e) { $('#yn-weight-label').textContent = e.target.value + '%'; });
    $('#yn-maybe').addEventListener('change', function (e) { U.toast(e.target.checked ? '多了一个「再想想」，已即时生效' : '回到是或否，已即时生效'); });
    $('#btn-add-items').addEventListener('click', function () {
      const lines = $('#list-bulk').value.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
      if (!lines.length) { U.fieldError($('#list-error'), $('#list-bulk'), '没有可添加的内容。上面还是空的。一行写一项，再点一次解析并添加。'); return; }
      U.clearError($('#list-error'), $('#list-bulk'));
      const list = S.activeList();
      lines.forEach(function (t) { list.items.push({ id: 'i-' + P.uid(), text: t, weight: 1, enabled: true }); });
      S.saveList(list); $('#list-bulk').value = '';
      renderListItems(); refreshListButton(); U.toast('添了 ' + lines.length + ' 项');
    });
    $('#btn-pick-list').addEventListener('click', openListPicker);
    $('#btn-reset-pool').addEventListener('click', function () {
      const l = S.activeList(); l.drawn = []; S.saveList(l); renderListItems(); refreshListButton(); U.toast('这一轮已重置');
    });
    $$('#list-mode .segmented__item').forEach(function (b) {
      b.addEventListener('click', function () {
        $$('#list-mode .segmented__item').forEach(function (x) { x.setAttribute('aria-checked', 'false'); });
        b.setAttribute('aria-checked', 'true');
        const m = b.getAttribute('data-mode');
        $('#list-draw-n').disabled = m !== 'draw';
        $('#list-group-n').disabled = m !== 'group';
        $('#list-no-replace').disabled = m === 'group' || m === 'order';
        refreshListButton();
      });
    });
    $('#list-no-replace').addEventListener('change', function (e) {
      U.toast(e.target.checked ? '抽过的不放回，已即时生效' : '抽完放回，已即时生效');
    });
    ['#list-draw-n','#list-group-n'].forEach(function (s) { $(s).addEventListener('input', refreshListButton); });
    $('#history-search').addEventListener('input', renderHistory);
    $('#btn-chi').addEventListener('click', function () {
      const btn = this;
      U.setLoading(btn, true);
      setTimeout(function () {
        const r = RND.Stats.chiSquare(10000);
        $('#chi-result').textContent = 'χ² = ' + r.chi.toFixed(2) + '，自由度 ' + r.df + '，5% 临界值 ' + r.critical + '。' +
          (r.pass ? '未超出，这一万次没看出偏斜。' : '超出临界值，值得再看一眼。') + '种子指纹 ' + r.seedFingerprint + '，未写进记录。';
        U.setLoading(btn, false); U.toast('检验跑完了');
      }, 0);
    });
    $('#btn-replay').addEventListener('click', function () {
      const id = Array.from(selectedIds)[0];
      if (!id) { U.toast('先在上面勾一条记录'); return; }
      const r = S.history().find(function (x) { return x.id === id; });
      if (r) RND.App.replayRecord(r);
    });
    $('#btn-delete-selected').addEventListener('click', function () {
      const ids = Array.from(selectedIds);
      if (!ids.length) { U.toast('先在上面勾几条记录'); return; }
      U.confirmDanger({ title: '删除记录', body: '选中的记录会立刻从本机消失。',
        objectLabel: ids.length + ' 条审计记录', confirmLabel: '删除 ' + ids.length + ' 条',
        onConfirm: function () {
          S.removeHistory(ids); selectedIds.clear(); renderMe(); refreshPads(); U.toast('已删除 ' + ids.length + ' 条');
        } });
    });
    document.addEventListener('click', function (e) {
      const b = e.target.closest('[data-action]'); if (!b) return;
      const a = b.getAttribute('data-action');
      if (a === 'open-tools') openTools();
      else if (a === 'open-templates') openTemplates();
      else if (a === 'entropy-help' || a === 'entropy-info') openEntropyInfo();
      else if (a === 'about-algo') openAboutAlgo();
      else if (a === 'export-history') openExport();
      else if (a === 'export-list') openExport();
      else if (a === 'import-list') importFile();
      else if (a === 'new-list') {
        const name = root.prompt('新清单叫什么', '新清单');
        if (name && name.trim()) { S.addList(name.trim()); renderListItems(); refreshListButton(); U.toast('已新建'); }
      } else if (a === 'go-me') RND.App.switchTab('me');
      else if (a === 'clear-all') {
        U.confirmDanger({ title: '清除全部本机数据', body: '记录、清单、预设、设置和熵池会回到初始状态。',
          objectLabel: '这台设备上的全部随机器数据', confirmLabel: '全部清除',
          onConfirm: function () {
            S.clearAll(); E.resetAll(); RND.App.applySettings(); renderAll(); U.toast('已回到初始状态');
          } });
      }
    });
  }

  function refreshRecents() {
    recentList($('#gen-recent'), null, { limit: 5, actionLabel: '去出一次数', onAction: function () { $('#scroll-area').scrollTop = 0; } });
    recentList($('#yn-recent'), function (r) { return r.kind === 'decide'; },
      { limit: 5, emptyTitle: '还没替你定过', emptyBody: '写下纠结的事，拍一下，就会留一条可以回头复盘的记录。' });
  }
  function renderAll() {
    renderPad($('#pad-generate'), {});
    renderPad($('#pad-decide'), {});
    renderPad($('#pad-list'), {});
    renderDistExtra();
    renderListItems();
    renderMe();
    refreshRecents();
    refreshGenButton(); refreshDecButton(); refreshListButton();
    refreshPads();
  }

  RND.Views = {
    bind: bind, renderAll: renderAll, renderMe: renderMe, renderChart: renderChart,
    renderHistory: renderHistory, renderMetrics: renderMetrics, renderListItems: renderListItems,
    recentList: recentList, refreshPads: refreshPads, refreshRecents: refreshRecents,
    refreshButtons: function () { refreshGenButton(); refreshDecButton(); refreshListButton(); refreshPads(); },
    resultCard: resultCard, bindResultActions: bindResultActions,
    openEntropyInfo: openEntropyInfo, openTools: openTools, openExport: openExport,
    KINDS: KINDS, TOOLS: TOOLS
  };
})(window);
