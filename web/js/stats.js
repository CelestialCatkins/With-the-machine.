/* stats.js —— 直方图（Canvas 自绘，单系列、条形从 0、无渐变/3D/双 Y）与均匀性检验 */
(function (root) {
  'use strict';
  const RND = root.RND = root.RND || {};
  const P = RND.prng;

  function cssVar(name, fallback) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback || 'currentColor';
  }
  function canvasFont() {
    const cs = getComputedStyle(document.documentElement);
    const rem = parseFloat(cs.getPropertyValue('--text-xs')) || .75;
    return Math.round(rem * 16) + 'px ' + (cs.getPropertyValue('--font-sans').trim() || 'sans-serif');
  }

  function histogram(records, buckets) {
    const n = buckets || 8;
    const bins = new Array(n).fill(0);
    let used = 0;
    for (const rec of records) {
      if (rec.kind !== 'number') continue;
      const min = rec.params && Number(rec.params.min);
      const max = rec.params && Number(rec.params.max);
      const v = rec.result && rec.result.values && Number(rec.result.values[0]);
      if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(v) || max <= min) continue;
      const t = (v - min) / (max - min);
      const i = Math.max(0, Math.min(n - 1, Math.floor(t * n)));
      bins[i] += 1; used += 1;
    }
    return { bins: bins, total: used };
  }

  function drawChart(canvas, data) {
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(2, root.devicePixelRatio || 1);
    const w = canvas.clientWidth || 320, h = canvas.clientHeight || 168;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const axis = cssVar('--color-border-control', 'rgb(138 144 153)');
    const bar = cssVar('--color-primary');
    const label = cssVar('--color-text-3', 'rgb(138 144 153)');
    const font = canvasFont();
    const left = 28, right = 8, top = 12, bottom = 26;
    const plotW = w - left - right, plotH = h - top - bottom;

    ctx.strokeStyle = axis; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(left, top + plotH + .5); ctx.lineTo(left + plotW, top + plotH + .5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(left + .5, top); ctx.lineTo(left + .5, top + plotH); ctx.stroke();

    if (!data || !data.total) {
      ctx.fillStyle = label; ctx.font = font;
      ctx.fillText('暂无足够数据', left + 8, top + plotH / 2);
      return;
    }
    const max = Math.max.apply(null, data.bins) || 1;
    const n = data.bins.length;
    const gap = 6, bw = (plotW - gap * (n - 1)) / n;
    ctx.fillStyle = bar;
    for (let i = 0; i < n; i++) {
      const bh = (data.bins[i] / max) * (plotH - 4);   /* 条形从 0 起 */
      const x = left + i * (bw + gap), y = top + plotH - bh;
      ctx.fillRect(x, y, Math.max(2, bw), Math.max(bh, data.bins[i] ? 2 : 0));
    }
    ctx.fillStyle = label; ctx.font = font;
    ctx.fillText(String(max), 2, top + 10);
    ctx.fillText('0', 14, top + plotH + 2);
    ctx.fillText('区间由小到大 →', left, h - 6);
    ctx.fillText('共 ' + data.total + ' 次', left + plotW - 56, h - 6);
  }

  /* 用当前引擎跑 10,000 次六面抽样，和用户的历史记录分开，不写进记录 */
  function chiSquare(iterations) {
    const N = iterations || 10000, faces = 6;
    const seed = RND.Entropy.finalize();
    const rng = P.fromSeed(seed);
    const obs = new Array(faces).fill(0);
    for (let i = 0; i < N; i++) obs[rng.int(faces)] += 1;
    const exp = N / faces;
    let chi = 0;
    for (const o of obs) chi += Math.pow(o - exp, 2) / exp;
    const critical = 11.070; /* df = 5, α = 0.05 */
    return { chi: chi, critical: critical, df: faces - 1, iterations: N, obs: obs, expected: exp,
      pass: chi <= critical, seedFingerprint: P.bytesToHex(seed).slice(0, 8) };
  }

  function metrics(records) {
    const now = Date.now(), week = 7 * 24 * 3600 * 1000;
    let humanBits = 0, weekCount = 0;
    const kinds = {};
    for (const r of records) {
      humanBits += Number(r.humanBits) || 0;
      if (now - r.ts < week) weekCount += 1;
      kinds[r.kind] = (kinds[r.kind] || 0) + 1;
    }
    return { total: records.length, week: weekCount, humanBits: humanBits, kinds: kinds };
  }

  RND.Stats = { histogram: histogram, drawChart: drawChart, chiSquare: chiSquare, metrics: metrics };
})(window);
