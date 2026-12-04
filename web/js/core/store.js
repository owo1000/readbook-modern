/**
 * store.js — 持久化：设置、书架、阅读位置、书签、阅读统计
 *
 * 与原版对应关系：
 *   ReadBook.ini   → settings（DefaultSpeed / OpenMode / DelEnterSize / Project / ProjectN ...）
 *   Favorites.ini  → recent（Recent0..Recent9）、positions（[文件路径] Address=OpenMode=Date=Time=）
 *   我的书房/书架   → library（书籍内容 + 位置）
 *   ReadTime.4RB 插件（阅读时间统计 / 45 分钟休息提醒） → stats
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RBStore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PREFIX = 'rbmod:';

  var DEFAULTS = {
    themeId: 'modern-paper',
    sizeIndex: 2,          // 0..4，对应原版 5 档字号
    lineHeight: 1.75,
    letterSpacing: 0,      // 字间距 px
    marginX: 0,            // 左右边距（%）
    viewMode: 'scroll',    // scroll | page | double
    autoSpeed: 3,          // 1..9，对应原版 DefaultSpeed(12) 的档位化
    lineSpacingRule: false,// 「水线」：行间细线
    defaultEncoding: 'utf-8', // 打开 txt 时默认按 UTF-8；可选 'auto' 自动判断
    smartJoin: false,      // 智能去硬回车
    tolerance: 6,          // 识别误差
    keepIndent: true,
    showStatus: true,
    showToc: false,
    autoHideToolbar: false,   // 鼠标离开顶部一段时间后自动隐藏工具栏（移到窗口顶部可唤回）
    restReminderMin: 45,   // ReadTime 插件默认 WarningSec=2700
    fontOverride: '',      // 字体名覆盖（原生字体对话框 / 网页版字体列表）
    fontSizePx: 0,         // 字号覆盖（px）；0 表示跟随阅读方案的 5 档字号
    fontBold: false,       // 字形：粗体 / 斜体
    fontItalic: false,
    mouseScroll: false,    // 鼠标上下位置控制滚屏（原版 MouseCon）
    mouseSpeed: 5,         // 鼠标滚屏最高速度档 1~9
    // ---- legado 排版矫正 ----
    typographyEnabled: false,   // 排版矫正总开关（段首空格 / 删页码 / 自定义正则）
    typoIndent: 2,              // 保留：段首缩进 0/1/2 个全角空格
    typoDropNumericEnding: false, // 删除纯数字页码行
    typoRegex: '',              // 自定义正则：查找
    typoRegexReplace: '',       // 自定义正则：替换
    typoRegexFlags: 'g',        // 自定义正则：标志
    typoRulesEnabled: false,    // 智能排版规则（有序替换规则集）单独开关
    typoRules: [],              // [{pattern,replacement,flags,enabled}]
    smartSegmentEnabled: false, // 智能分段：legado 重分段 + 硬换行/汉字结尾合并
    // ---- 智能标题识别（独立于智能分段）----
    titleDetectEnabled: false,  // 识别标题并形成章节目录
    centerChapterTitles: false, // 章节标题居中显示（渲染层，不改正文文本）
    segmentMode: 'auto',        // auto=自动择优 | set=当前规则集 | merge=多集合并
    segmentRuleSets: [],        // [{id,name,enabled,rules:[{id,name,pattern,flags,group,kind,enable}]}]
    segmentActiveSet: 'legado-default',
    segmentShowToc: true,       // 顶栏显示「目录」按钮
    // ---- 自定义阅读方案（ini 文件保留）----
    customThemeIni: ''          // [CustomTheme] 段；为空时使用内置默认
  };

  function createStore(backend) {
    var be = backend || (typeof localStorage !== 'undefined' ? localStorage : memoryBackend());

    function get(key, fallback) {
      try {
        var raw = be.getItem(PREFIX + key);
        if (raw == null) return fallback;
        return JSON.parse(raw);
      } catch (e) { return fallback; }
    }
    function set(key, value) {
      try { be.setItem(PREFIX + key, JSON.stringify(value)); return true; }
      catch (e) { return false; }
    }
    function del(key) { try { be.removeItem(PREFIX + key); } catch (e) {} }

    var api = {
      /* ---------- 设置 ---------- */
      settings: function () {
        var s = get('settings', null) || {};
        var out = {};
        for (var k in DEFAULTS) if (Object.prototype.hasOwnProperty.call(DEFAULTS, k)) out[k] = (k in s ? s[k] : DEFAULTS[k]);
        // 旧配置迁移：原先标题识别/智能分段共用一个开关
        if (!('titleDetectEnabled' in s) && 'segmentEnabled' in s) out.titleDetectEnabled = !!s.segmentEnabled;
        if (!('smartSegmentEnabled' in s) && 'typoReSegment' in s) out.smartSegmentEnabled = !!s.typoReSegment;
        return out;
      },
      saveSettings: function (s) { return set('settings', s); },
      defaults: function () { return JSON.parse(JSON.stringify(DEFAULTS)); },

      /* ---------- 书架 ---------- */
      library: function () { return get('library', []); },
      saveLibrary: function (list) { return set('library', list); },
      addBook: function (book) {
        var list = api.library().filter(function (b) { return b.id !== book.id; });
        list.unshift(book);
        return api.saveLibrary(list.slice(0, 60));
      },
      bookContent: function (id) { return get('book:' + id, null); },
      saveBookContent: function (id, content) { return set('book:' + id, content); },
      removeBook: function (id) {
        del('book:' + id);
        return api.saveLibrary(api.library().filter(function (b) { return b.id !== id; }));
      },

      /* ---------- 阅读位置 ---------- */
      positions: function () { return get('positions', {}); },
      position: function (key) { return api.positions()[key] || null; },
      savePosition: function (key, pos) {
        var all = api.positions();
        all[key] = pos;
        var keys = Object.keys(all);
        if (keys.length > 200) {
          keys.sort(function (a, b) { return (all[a].at || 0) - (all[b].at || 0); });
          for (var i = 0; i < keys.length - 200; i++) delete all[keys[i]];
        }
        return set('positions', all);
      },

      /* ---------- 书签 ---------- */
      bookmarks: function () { return get('bookmarks', {}); },
      bookmarksOf: function (key) { return api.bookmarks()[key] || []; },
      addBookmark: function (key, mark) {
        var all = api.bookmarks();
        var list = all[key] || [];
        list.push(mark);
        list.sort(function (a, b) { return a.ratio - b.ratio; });
        all[key] = list;
        return set('bookmarks', all);
      },
      removeBookmark: function (key, index) {
        var all = api.bookmarks();
        var list = all[key] || [];
        list.splice(index, 1);
        all[key] = list;
        return set('bookmarks', all);
      },

      /* ---------- 阅读统计（ReadTime 插件现代化） ---------- */
      stats: function () { return get('stats', { days: {}, totalMs: 0 }); },
      addReadingTime: function (ms, when) {
        var d = new Date(when || Date.now());
        var key = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
        var s = api.stats();
        s.days = s.days || {};
        s.days[key] = (s.days[key] || 0) + ms;
        s.totalMs = (s.totalMs || 0) + ms;
        set('stats', s);
        return s;
      },

      /* ---------- 原版配置导入 ---------- */
      importReadBookIni: function (text) {
        var ini = parseIni(text);
        var file = ini.File || {};
        var settings = api.settings();
        var themes = [];
        var map = {
          DefaultSpeed: 'autoSpeed',
          DelEnterSize: 'tolerance',
          AutoInsTime: 'restReminderMin',
          ViewToolBar: 'showStatus',
          MouseCon: 'mouseScroll'   // 原版「鼠标控制」= 鼠标位置滚屏
        };
        Object.keys(map).forEach(function (k) {
          if (file[k] == null) return;
          var v = Number(file[k]);
          if (isNaN(v)) return;
          if (k === 'DefaultSpeed') settings.autoSpeed = Math.max(1, Math.min(9, Math.round(v / 4) || 1));
          else if (k === 'DelEnterSize') settings.tolerance = Math.max(0, Math.min(20, v));
          else if (k === 'AutoInsTime') settings.restReminderMin = Math.max(1, v);
          else settings[map[k]] = v ? 1 : 0;
        });
        if (file.NotSmooth != null) settings.smooth = Number(file.NotSmooth) ? 0 : 1;
        if (file.Project != null) settings.projectIndex = Number(file.Project);

        [['0', 'scroll'], ['1', 'page'], ['2', 'double'], ['5', 'scroll']].forEach(function (pair) {
          if (file.OpenMode != null && String(file.OpenMode) === pair[0]) settings.viewMode = pair[1];
        });
        if (file.DefaultOpenMode != null) {
          var m = String(file.DefaultOpenMode);
          settings.viewMode = m === '1' ? 'page' : (m === '2' ? 'double' : 'scroll');
        }

        Object.keys(ini).forEach(function (sec) {
          Object.keys(ini[sec]).forEach(function (k) {
            var mm = /^Project(\d+)$/.exec(k);
            if (mm) themes.push({ index: Number(mm[1]), value: String(ini[sec][k]).trim() });
          });
        });
        themes.sort(function (a, b) { return a.index - b.index; });

        api.saveSettings(settings);
        return { settings: settings, themes: themes, raw: ini };
      },

      /** 导入旧版 Favorites.ini（最近文件 + 每本书的阅读位置）。 */
      importFavoritesIni: function (text) {
        var ini = parseIni(text);
        var file = ini.File || {};
        var recent = [];
        Object.keys(file).forEach(function (k) {
          var mm = /^Recent(\d+)$/.exec(k);
          if (mm) recent.push({ index: Number(mm[1]), path: String(file[k]) });
        });
        recent.sort(function (a, b) { return a.index - b.index; });
        var positions = [];
        Object.keys(ini).forEach(function (sec) {
          if (sec === 'File') return;
          if (!/[\\/]/.test(sec)) return;
          var v = ini[sec];
          positions.push({
            path: sec,
            address: Number(v.Address) || 0,
            openMode: v.OpenMode != null ? Number(v.OpenMode) : null,
            date: v.Date || null,
            time: v.Time || null
          });
        });
        return {
          recent: recent.map(function (r) { return r.path; }),
          positions: positions,
          defaultPath: file.DefaultPath || '',
          lastFile: file.DefaultFileName || ''
        };
      },

      clearAll: function () {
        ['settings', 'library', 'positions', 'bookmarks', 'stats'].forEach(del);
      }
    };
    return api;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function memoryBackend() {
    var m = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
      setItem: function (k, v) { m[k] = String(v); },
      removeItem: function (k) { delete m[k]; }
    };
  }

  /**
   * 解析 Win32 INI（GetPrivateProfileString 语义：大小写不敏感、忽略首尾空格）。
   * 原版 ReadBook.ini 的键之间有大量空行，这里一并容忍。
   */
  function parseIni(text) {
    var out = {};
    var section = out;
    var sectionName = '';
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var l = line.trim();
      if (!l || l.charAt(0) === ';') return;
      var m = /^\[(.*)\]$/.exec(l);
      if (m) {
        sectionName = m[1];
        if (!out[sectionName]) out[sectionName] = {};
        section = out[sectionName];
        return;
      }
      var i = l.indexOf('=');
      if (i < 0) return;
      var key = l.slice(0, i).trim();
      var val = l.slice(i + 1).trim();
      section[key] = val;
    });
    return out;
  }

  function serializeIni(obj) {
    var lines = [];
    Object.keys(obj).forEach(function (sec) {
      lines.push('[' + sec + ']');
      var body = obj[sec];
      Object.keys(body).forEach(function (k) { lines.push(k + '=' + body[k]); });
      lines.push('');
    });
    return lines.join('\r\n');
  }

  return {
    createStore: createStore,
    parseIni: parseIni,
    serializeIni: serializeIni,
    DEFAULTS: DEFAULTS,
    PREFIX: PREFIX
  };
});
