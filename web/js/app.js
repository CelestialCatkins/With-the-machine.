/* app.js —— 生成编排、复现校验、主题、路由、启动。
   Engine 是唯一出结果的入口：任何页面、任何工具都必须经过「先参与、再出数」。 */
(function (root) {
  'use strict';
  const RND = root.RND = root.RND || {};
  const U = RND.UI, S = RND.Store, E = RND.Entropy, P = RND.prng, V = RND.Views;
  const $ = U.$, $$ = U.$$;

  const TABS = ['generate', 'decide', 'list', 'me'];
  let currentTab = 'generate';
  const scrollPos = {};
  let lastRecord = null;

  /* ============================================================
     1. 唯一出结果入口
     ============================================================ */
  const Engine = {
    generate: function (o) {
      if (!E.ready()) {
        U.toast('先完成一次参与操作，结果才会生成');
        return null;
      }
      const recipe = RND.Recipes[o.recipe];
      if (!recipe) { U.toast('找不到这个配方，换一个工具试试'); return null; }
      const seed = E.finalize();
      let result;
      try { result = recipe(P.fromSeed(seed), o.params || {}); }
      catch (err) {
        U.toast(err.message + '。参数没对上，改一下再试。');
        return null;
      }
      const seedHex = P.bytesToHex(seed);
      const sum = E.summary();
      const rec = {
        kind: o.kind || 'tool',
        label: o.label || RND.KINDS[o.kind] || o.recipe,
        question: o.question || '',
        recipe: o.recipe,
        params: o.params || {},
        result: result,
        seedHex: seedHex,
        poolHex: E.snapshot(),
        fingerprint: seedHex.slice(0, 8),
        humanEvents: sum.events,
        humanBits: sum.bits,
        sources: sum.sources,
        algo: 'SHA-256 → sfc32 v1'
      };
      S.addHistory(rec);
      E.commit(JSON.stringify(result.values));
      lastRecord = rec;
      U.sound('result');
      U.haptic(24);
      U.announce('结果是 ' + (result.display || ''));
      if (V) {
        V.refreshRecents(); V.renderMetrics(); V.renderChart();
        V.renderHistory(); V.refreshButtons();
      }
      return rec;
    },
    repeatLast: function () {
      if (!lastRecord) { U.toast('还没有可以重来的结果'); return null; }
      return Engine.generate({
        kind: lastRecord.kind, label: lastRecord.label, recipe: lastRecord.recipe,
        params: lastRecord.params, question: lastRecord.question
      });
    }
  };
  RND.Engine = Engine;

  /* ============================================================
     2. 复现：同一份种子 + 同一份参数，应当逐位一致
     ============================================================ */
  function replayRecord(rec) {
    const fn = RND.Recipes[rec.recipe];
    const note = $('#replay-note');
    if (!fn || !rec.seedHex) { U.toast('这条记录缺配方或种子，没法复现'); return; }
    let out;
    try { out = fn(P.fromSeed(P.hexToBytes(rec.seedHex)), rec.params || {}); }
    catch (err) { U.toast('复现失败：' + err.message); return; }
    const same = JSON.stringify(out.values) === JSON.stringify(rec.result.values);
    const text = same
      ? '复现一致：' + rec.fingerprint + ' 用同一份种子算出了同样的结果（' + out.values.slice(0, 3).join('、') + '）。'
      : '复现不一致：这条记录的参数或算法版本对不上，结果不同。';
    if (note) note.textContent = text;
    U.toast(same ? '复现一致' : '复现不一致');
    U.announce(text);
  }

  /* ============================================================
     3. 外观：浅色 / 深色 / 跟随系统 + 三套强调色
     ============================================================ */
  function resolvedTheme() {
    const t = S.settings.theme;
    if (t === 'system') return root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    return t === 'dark' ? 'dark' : 'light';
  }
  function applySettings() {
    const html = document.documentElement;
    const theme = resolvedTheme();
    html.setAttribute('data-theme', theme);
    html.setAttribute('data-accent', S.settings.accent);
    html.setAttribute('data-reduced-motion', S.settings.reducedMotion ? 'true' : 'false');
    const use = $('#theme-icon use');
    if (use) use.setAttribute('href', theme === 'dark' ? '#i-sun' : '#i-moon');
    E.setMinEvents(S.settings.minEvents);
    const selected = {
      'set-theme': S.settings.theme,
      'set-accent': S.settings.accent,
      'set-min': String(S.settings.minEvents),
      'set-mode': S.settings.defaultMode
    };
    Object.keys(selected).forEach(function (name) {
      $$('input[name="' + name + '"]').forEach(function (r) { r.checked = r.value === selected[name]; });
    });
    if (V && V.renderChart) V.renderChart();
    if (V && V.refreshButtons) V.refreshButtons();
    if (root.AndroidBridge && root.AndroidBridge.onThemeChanged) {
      const topbar = document.querySelector('.topbar');
      const rgb = topbar ? getComputedStyle(topbar).backgroundColor : '';
      const parts = (rgb.match(/\d+/g) || []).slice(0, 3);
      const surface = parts.length === 3
        ? '#' + parts.map(function (n) { return Number(n).toString(16).padStart(2, '0'); }).join('')
        : '';
      try { root.AndroidBridge.onThemeChanged(theme, surface); } catch (e) { /* 原生侧可选 */ }
    }
  }

  /* ============================================================
     4. 路由：四个 tab 各保留自己的滚动位置
     ============================================================ */
  function switchTab(id) {
    if (TABS.indexOf(id) < 0) return;
    scrollPos[currentTab] = $('#scroll-area').scrollTop;
    TABS.forEach(function (t) {
      $('#page-' + t).hidden = t !== id;
      const tab = $('#tab-' + t);
      if (t === id) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    currentTab = id;
    $('#scroll-area').scrollTop = scrollPos[id] || 0;
    // 页面刚显示，重新分发一次 insets，滚动区高度按新内容校正
    if (root.AndroidBridge && root.AndroidBridge.applyInsets) { try { root.AndroidBridge.applyInsets(); } catch (e) { /* 原生侧可选 */ } }
    else root.dispatchEvent(new Event('insetsapplied'));
    S.patchSettings({ lastTab: id });
    if (id === 'me' && V) { V.renderMetrics(); V.renderChart(); V.renderHistory(); }
    U.announce('已切到' + ({ generate: '生成', decide: '决策', list: '清单', me: '我的' })[id]);
  }

  /* ============================================================
     5. 全局事件
     ============================================================ */
  function bindGlobal() {
    TABS.forEach(function (t) {
      $('#tab-' + t).addEventListener('click', function () { switchTab(t); });
    });
    $('#btn-theme').addEventListener('click', function () {
      S.patchSettings({ theme: resolvedTheme() === 'dark' ? 'light' : 'dark' });
      applySettings(); U.toast(resolvedTheme() === 'dark' ? '已切到深色' : '已切到浅色');
    });
    $('#btn-entropy-info').addEventListener('click', function () { V.openEntropyInfo(); });
    $('#sheet-close').addEventListener('click', function () { U.Sheet.close(); });
    $('#scrim').addEventListener('click', function () { U.Sheet.close(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && U.Sheet.isOpen) { e.preventDefault(); U.Sheet.close(); return; }
      U.Sheet.trap(e);
      if (U.Sheet.isOpen) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const n = Number(e.key);
      if (n >= 1 && n <= 4) switchTab(TABS[n - 1]);
    });
    if (root.matchMedia) {
      const mq = root.matchMedia('(prefers-color-scheme: dark)');
      const onChange = function () { if (S.settings.theme === 'system') applySettings(); };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
      else if (mq.addListener) mq.addListener(onChange);
    }
    const offline = function () {
      $('#offline-banner').hidden = !navigator.onLine;
      if (navigator.onLine && V) { V.renderMetrics(); V.renderChart(); U.toast('已恢复连接，统计刷新了'); }
    };
    root.addEventListener('offline', offline);
    root.addEventListener('online', offline);
    $('#offline-banner').hidden = navigator.onLine !== false;
    root.addEventListener('resize', function () { if (V) V.renderChart(); });
    /* 熵池条与按钮状态：一处订阅，全部页面同步 */
    E.onChange(function () {
      const s = E.summary();
      const fill = $('#entropy-strip-fill');
      if (fill) fill.style.transform = 'scaleX(' + s.level + ')';
      if (V) V.refreshButtons();
    });
  }

  function init() {
    S.load();
    applySettings();
    E.init(S.state.poolHex, S.settings.minEvents);
    V.bind();
    V.renderAll();
    bindGlobal();
    switchTab(S.settings.lastTab || 'generate');
    applySettings();
    if (S.isMemoryOnly) {
      U.toast('本机存储不可用，这次的记录只保留到退出前');
    }
  }

  RND.App = { init: init, applySettings: applySettings, switchTab: switchTab, replayRecord: replayRecord,
    resolvedTheme: resolvedTheme, currentTab: function () { return currentTab; } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
