/* store.js —— 全部留在本机：设置、清单、预设、审计记录。无网络、无账号。 */
(function (root) {
  'use strict';
  const RND = root.RND = root.RND || {};
  const KEY = 'suijiqi.pro.v1';
  const MAX_HISTORY = 500;

  function seedList(name, items) {
    return {
      id: 'tpl-' + name,
      name: name,
      builtin: true,
      createdAt: Date.now(),
      drawn: [],
      items: items.map(function (text, i) {
        return { id: 'i-' + i + '-' + Math.random().toString(36).slice(2, 7), text: text, weight: 1, enabled: true };
      })
    };
  }
  const TEMPLATES = [
    seedList('午餐吃啥', ['楼下那家面', '公司食堂', '便利店饭团', '回家吃', '隔壁麻辣烫', '外卖轻食', '食堂二楼的窗口']),
    seedList('今晚做什么', ['把那本书读完', '整理抽屉', '去走三公里', '给家里打个电话', '早睡', '看一集纪录片']),
    seedList('值班轮流', ['小林', '阿哲', '老周', '我', '圆圆', '大坤']),
    seedList('周末去哪', ['河边步道', '旧书店', '城郊水库', '菜市场', '博物馆', '哪儿也不去']),
    seedList('真心话', ['最近一次哭是什么时候', '最想撤回的一条消息', '上一次认真夸人说了什么', '手机里最旧的照片是哪张', '最近一次说谎是为了谁']),
    seedList('任务分派', ['写周报', '整理数据', '对接设计', '跑一遍回归', '订会议室', '更新文档'])
  ];

  const DEFAULT_SETTINGS = {
    theme: 'light',            // light | dark | system
    accent: 'teal',            // teal | ochre | pine
    reducedMotion: false,
    sound: false,
    haptic: true,
    thousand: true,
    defaultMode: 'hold',       // hold | tap | stroke | fling
    minEvents: 1,
    lastTab: 'generate'
  };

  function fresh() {
    return {
      version: 1,
      settings: Object.assign({}, DEFAULT_SETTINGS),
      lists: TEMPLATES.map(function (l) { return JSON.parse(JSON.stringify(l)); }),
      activeListId: TEMPLATES[0].id,
      presets: [],
      history: [],
      poolHex: ''
    };
  }

  let memoryOnly = false;
  let state = fresh();

  function load() {
    try {
      const raw = root.localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.version === 1) {
          state = Object.assign(fresh(), parsed);
          state.settings = Object.assign({}, DEFAULT_SETTINGS, parsed.settings || {});
          if (!Array.isArray(state.lists) || !state.lists.length) state.lists = fresh().lists;
          if (!Array.isArray(state.history)) state.history = [];
          if (!Array.isArray(state.presets)) state.presets = [];
        }
      }
    } catch (e) { memoryOnly = true; }
    return state;
  }

  function save() {
    try { root.localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { memoryOnly = true; }
    return !memoryOnly;
  }

  const S = {
    get state() { return state; },
    get settings() { return state.settings; },
    get isMemoryOnly() { return memoryOnly; },
    load: load,
    save: save,
    fresh: fresh,

    patchSettings(patch) {
      Object.assign(state.settings, patch);
      save();
      return state.settings;
    },

    activeList() {
      return state.lists.find(function (l) { return l.id === state.activeListId; }) || state.lists[0];
    },
    setActiveList(id) { state.activeListId = id; save(); return S.activeList(); },
    addList(name) {
      const l = { id: 'usr-' + RND.prng.uid(), name: name || '新清单', builtin: false, createdAt: Date.now(), drawn: [], items: [] };
      state.lists.push(l); state.activeListId = l.id; save(); return l;
    },
    removeList(id) {
      state.lists = state.lists.filter(function (l) { return l.id !== id; });
      if (!state.lists.length) state.lists = fresh().lists;
      if (state.activeListId === id) state.activeListId = state.lists[0].id;
      save();
    },
    renameList(id, name) {
      const l = state.lists.find(function (x) { return x.id === id; });
      if (l) { l.name = name; save(); }
    },
    saveList(list) { save(); return list; },
    applyTemplate(name) {
      const t = TEMPLATES.find(function (x) { return x.name === name; });
      if (!t) return null;
      const copy = JSON.parse(JSON.stringify(t));
      copy.id = 'usr-' + RND.prng.uid(); copy.builtin = false; copy.createdAt = Date.now();
      state.lists.push(copy); state.activeListId = copy.id; save(); return copy;
    },

    addHistory(rec) {
      rec.id = rec.id || RND.prng.uid();
      rec.ts = rec.ts || Date.now();
      state.history.unshift(rec);
      if (state.history.length > MAX_HISTORY) state.history.length = MAX_HISTORY;
      state.poolHex = RND.Entropy.snapshot();
      save();
      return rec;
    },
    patchHistory(id, patch) {
      const rec = state.history.find(function (r) { return r.id === id; });
      if (rec) { Object.assign(rec, patch); save(); }
      return rec;
    },
    removeHistory(ids) {
      const set = new Set(ids);
      state.history = state.history.filter(function (r) { return !set.has(r.id); });
      save();
    },
    history: function () { return state.history; },

    addPreset(preset) {
      preset.id = RND.prng.uid(); preset.createdAt = Date.now();
      state.presets.unshift(preset); save(); return preset;
    },
    presets: function () { return state.presets; },
    removePreset(id) { state.presets = state.presets.filter(function (p) { return p.id !== id; }); save(); },

    exportJSON() {
      return JSON.stringify({ app: '随机器专业版', version: 1, exportedAt: new Date().toISOString(),
        settings: state.settings, lists: state.lists, presets: state.presets, history: state.history }, null, 2);
    },
    importJSON(text) {
      const data = JSON.parse(text);
      if (!data || typeof data !== 'object') throw new Error('不是可识别的 JSON 文件');
      if (Array.isArray(data.lists) && data.lists.length) {
        data.lists.forEach(function (l) {
          if (l && Array.isArray(l.items) && !state.lists.some(function (x) { return x.id === l.id; })) state.lists.push(l);
        });
      }
      if (Array.isArray(data.presets)) data.presets.forEach(function (p) { if (p && p.id) state.presets.push(p); });
      if (data.settings) state.settings = Object.assign({}, DEFAULT_SETTINGS, data.settings);
      save();
      return true;
    },
    clearAll() {
      state = fresh();
      try { root.localStorage.removeItem(KEY); } catch (e) { /* 内存态已重置 */ }
      save();
      return state;
    },
    templates: function () { return TEMPLATES; }
  };

  RND.Store = S;
})(window);
