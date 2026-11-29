/* ui.js —— 组件与全状态的公共实现：浮层、按钮 6 态、页面三态、就近错误、反馈 */
(function (root) {
  'use strict';
  const RND = root.RND = root.RND || {};
  const doc = document;

  const $ = function (sel, ctx) { return (ctx || doc).querySelector(sel); };
  const $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel)); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function icon(name, size) {
    return '<svg class="icon icon--' + (size || 20) + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }
  function announce(text) {
    const live = $('#live'); if (live) { live.textContent = ''; setTimeout(function () { live.textContent = text; }, 30); }
  }

  /* ---------- toast（带撤销） ---------- */
  let toastTimer = null;
  function toast(message, opts) {
    opts = opts || {};
    const box = $('#toast');
    box.className = 'toast';
    box.innerHTML = '<span>' + esc(message) + '</span>' +
      (opts.actionLabel ? '<button type="button" class="btn btn--ghost toast__action" id="toast-action">' + esc(opts.actionLabel) + '</button>' : '');
    box.classList.add('is-open');
    if (opts.actionLabel) {
      $('#toast-action').addEventListener('click', function () {
        hideToast(); if (typeof opts.onAction === 'function') opts.onAction();
      });
    }
    announce(message);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, opts.duration || (opts.actionLabel ? 6000 : 2600));
  }
  function hideToast() { const b = $('#toast'); if (b) b.classList.remove('is-open'); }

  /* ---------- bottom sheet：焦点约束 + 归还 + Esc + 背景关闭 ---------- */
  const Sheet = {
    lastFocus: null,
    onMount: null,
    onClose: null,
    closeTimer: null,
    isOpen: false,
    open(title, html, onMount, onClose) {
      const sheet = $('#sheet'), backdrop = $('#scrim'), shell = $('.app-shell');
      clearTimeout(this.closeTimer);
      this.lastFocus = doc.activeElement;
      this.onClose = typeof onClose === 'function' ? onClose : null;
      $('#sheet-title').textContent = title;
      $('#sheet-body').innerHTML = html;
      sheet.hidden = false; backdrop.hidden = false;
      if (shell) shell.inert = true;
      /* 强制回流后再加类，保证过渡生效 */
      void sheet.offsetWidth;
      sheet.classList.add('is-open'); backdrop.classList.add('is-open');
      this.isOpen = true; this.onMount = onMount || null;
      if (typeof onMount === 'function') onMount($('#sheet-body'));
      const focusable = $('#sheet-body button, #sheet-body input, #sheet-body select, #sheet-body textarea, #sheet-close');
      (focusable || $('#sheet-close')).focus();
    },
    close() {
      if (!this.isOpen) return;
      const sheet = $('#sheet'), backdrop = $('#scrim'), shell = $('.app-shell');
      sheet.classList.remove('is-open'); backdrop.classList.remove('is-open');
      this.isOpen = false;
      if (shell) shell.inert = false;
      if (this.onClose) { const cb = this.onClose; this.onClose = null; cb(); }
      this.closeTimer = setTimeout(function () { sheet.hidden = true; backdrop.hidden = true; }, 240);
      if (this.lastFocus && this.lastFocus.focus) this.lastFocus.focus();
    },
    trap(e) {
      if (!this.isOpen || e.key !== 'Tab') return;
      const nodes = $$('#sheet button:not(:disabled), #sheet input:not(:disabled), #sheet select:not(:disabled), #sheet textarea:not(:disabled), #sheet [tabindex="0"]')
        .filter(function (n) { return n.offsetParent !== null; });
      if (!nodes.length) return;
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };

  /* ---------- 按钮加载态：保宽 + 真锁 + 延迟出现 ---------- */
  function setLoading(btn, on) {
    if (!btn) return;
    btn.classList.toggle('is-loading', !!on);
    if (on) btn.setAttribute('aria-busy', 'true');
    else btn.removeAttribute('aria-busy');
    btn.disabled = !!on;
  }

  /* ---------- 就近错误：什么错 + 为什么 + 怎么改 ---------- */
  function fieldError(container, input, message) {
    if (container) container.innerHTML = '<div class="field__error" id="' + (input ? input.id + '-err' : 'err') + '">' +
      icon('alert', 16) + '<span>' + esc(message) + '</span></div>';
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      const id = container && container.firstElementChild ? container.firstElementChild.id : '';
      if (id) input.setAttribute('aria-describedby', id);
    }
  }
  function clearError(container, input) {
    if (container) container.innerHTML = '';
    if (input) { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); }
  }

  /* ---------- 页面三态 ---------- */
  function stateEmpty(container, o) {
    container.innerHTML = '<div class="state">' +
      '<div class="state__title">' + esc(o.title) + '</div>' +
      '<p class="state__body">' + esc(o.body) + '</p>' +
      (o.actionLabel ? '<div class="state__action"><button type="button" class="btn btn--secondary" id="state-action">' + esc(o.actionLabel) + '</button></div>' : '') +
      '</div>';
    if (o.actionLabel) $('#state-action', container).addEventListener('click', o.onAction);
  }
  function stateError(container, o) {
    container.innerHTML = '<div class="state state-error">' +
      '<div class="state__title">' + esc(o.title) + '</div>' +
      '<p class="state__body">' + esc(o.body) + '</p>' +
      (o.actionLabel ? '<div class="state__action"><button type="button" class="btn btn--secondary" id="state-action">' + esc(o.actionLabel) + '</button></div>' : '') +
      '</div>';
    if (o.actionLabel) $('#state-action', container).addEventListener('click', o.onAction);
  }
  function stateLoading(container) {
    container.innerHTML = '<div class="card card--pad4"><div class="skeleton skeleton--line" style="width:36%"></div>' +
      '<div class="skeleton skeleton--number"></div><div class="skeleton skeleton--line" style="width:70%;margin-top:12px"></div></div>';
  }

  /* ---------- 危险确认：复述对象 + 默认不勾 + 未勾置灰并说明 ---------- */
  function confirmDanger(o) {
    const html = '<div class="stack">' +
      '<p class="muted">' + esc(o.body) + '</p>' +
      '<div class="banner banner--warn">' + icon('alert', 16) + '<span>将删除：<strong>' + esc(o.objectLabel) + '</strong>。删除后可用导出的文件恢复，本机不留副本。</span></div>' +
      '<label class="check-row"><input type="checkbox" id="danger-check"><span class="check-row__text">我已经备份了需要的内容</span></label>' +
      '<p class="micro" id="danger-why">未勾选时不能清除：这一步不可撤销，先确认你已经留了后路。</p>' +
      '<button type="button" class="btn btn--danger btn--block" id="danger-confirm" disabled><span class="btn__label">' + esc(o.confirmLabel || '确认清除') + '</span><span class="btn__spinner" aria-hidden="true"></span></button>' +
      '</div>';
    Sheet.open(o.title, html, function (body) {
      const check = $('#danger-check', body), btn = $('#danger-confirm', body);
      check.addEventListener('change', function () {
        btn.disabled = !check.checked;
        $('#danger-why', body).textContent = check.checked
          ? '已确认，可以清除了。' : '未勾选时不能清除：这一步不可撤销，先确认你已经留了后路。';
      });
      btn.addEventListener('click', function () { Sheet.close(); o.onConfirm(); });
    });
  }

  /* ---------- 反馈：声音 / 触感 / 复制 / 下载 / 日期 ---------- */
  function sound(kind) {
    if (!RND.Store.settings.sound) return;
    try {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC(), osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = kind === 'result' ? 520 : 360;
      gain.gain.setValueAtTime(.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + .12);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + .13);
      osc.onended = function () { ctx.close(); };
    } catch (e) { /* 声音是可选反馈，失败不影响结果 */ }
  }
  function haptic(ms) {
    if (!RND.Store.settings.haptic) return;
    try {
      if (root.AndroidBridge && root.AndroidBridge.vibrate) root.AndroidBridge.vibrate(ms || 12);
      else if (navigator.vibrate) navigator.vibrate(ms || 12);
    } catch (e) { /* 忽略 */ }
  }
  function copy(text) {
    const s = String(text);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).then(function () { toast('已复制'); }, function () { fallbackCopy(s); });
    } else fallbackCopy(s);
  }
  function fallbackCopy(s) {
    const ta = doc.createElement('textarea');
    ta.value = s; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    doc.body.appendChild(ta); ta.select();
    try { doc.execCommand('copy'); toast('已复制'); } catch (e) { toast('复制失败，长按结果可手动选中'); }
    doc.body.removeChild(ta);
  }
  function download(filename, text, mime) {
    if (root.AndroidBridge && root.AndroidBridge.saveFile) {
      root.AndroidBridge.saveFile(filename, text); toast('已交给系统保存'); return;
    }
    try {
      const blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
      const url = URL.createObjectURL(blob), a = doc.createElement('a');
      a.href = url; a.download = filename; doc.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
      toast('已导出 ' + filename);
    } catch (e) { toast('导出失败，可试长按复制'); }
  }
  function fmtDate(ts) {
    const d = new Date(ts), now = new Date();
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.round((today - day) / 86400000);
    const full = d.getFullYear() + '年' + (d.getMonth()+1) + '月' + d.getDate() + '日 ' +
      String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
    let label;
    if (diff === 0) label = '今天 ' + String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
    else if (diff === 1) label = '昨天';
    else if (diff < 7) label = diff + ' 天前';
    else label = (d.getMonth()+1) + '月' + d.getDate() + '日';
    return { label: label, full: full };
  }

  RND.UI = { $, $$, esc, icon, announce, toast, hideToast, Sheet, setLoading,
    fieldError, clearError, stateEmpty, stateError, stateLoading, confirmDanger,
    sound, haptic, copy, download, fmtDate };
})(window);
