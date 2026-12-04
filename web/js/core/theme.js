/**
 * theme.js — 阅读方案（主题）
 *
 * 与原版 ReadBook 的方案格式完全互通：
 *   Project<N> = 方案名 字体名 <38 个整数>
 *   38 个整数 = 文字色、背景色、水线色 + 5 档字号 × 6 项 + 尾部 5 项
 *   颜色为 Win32 COLORREF（0x00BBGGRR，即 BGR 顺序）。
 *
 * 字段语义依据：
 *   · 前 3 项：与 21 套出厂方案的颜色分布一致（黑/白/灰为最常见组合），并在
 *     配置对话框（资源 133）中对应「色 / 背景色 / 水线色」三个色钮。
 *   · 5 档字号：每档第 2 项为负值，等于 GDI CreateFont 的 lfHeight（像素高），
 *     与菜单「最大/较大/中/较小/最小」5 档对应（资源菜单 167/171）。
 *   · 其余项（第 3~6 项及尾部 5 项）语义未能确证，**原样保留**，导出时可无损回写。
 *
 * 详细取证见 docs/03-config-and-theme-format.md。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RBTheme = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var NUM_COUNT = 38;
  var LEVELS = 5;
  var LEVEL_FIELDS = 6;

  function bgrToCss(v) {
    var n = (v | 0) & 0xffffff;
    return '#' + [(n & 0xff), ((n >> 8) & 0xff), ((n >> 16) & 0xff)]
      .map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }

  function cssToBgr(hex) {
    var h = String(hex || '#000').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16) || 0;
    var g = parseInt(h.slice(2, 4), 16) || 0;
    var b = parseInt(h.slice(4, 6), 16) || 0;
    return (b << 16) | (g << 8) | r;
  }

  /**
   * 解析一个 Project 方案串。
   * @param {string} line 形如 `飞扬 宋体 65535 8388608 ...`
   * @param {string} [id]
   */
  function parse(line, id) {
    var tokens = String(line || '').trim().split(/\s+/).filter(Boolean);
    if (tokens.length < 2 + 3) return null;
    var name = tokens[0];
    var font = tokens[1];
    var nums = tokens.slice(2).map(Number);
    if (nums.length < NUM_COUNT) {
      while (nums.length < NUM_COUNT) nums.push(0);
    }
    nums = nums.slice(0, NUM_COUNT);
    var levels = [];
    for (var i = 0; i < LEVELS; i++) {
      var o = 3 + i * LEVEL_FIELDS;
      levels.push({
        bold: nums[o],
        size: Math.abs(nums[o + 1]) || 16,   // GDI 负高度 = 像素高
        a: nums[o + 2],
        b: nums[o + 3],
        c: nums[o + 4],
        d: nums[o + 5]
      });
    }
    var theme = {
      id: id || null,
      name: name,
      font: font,
      text: bgrToCss(nums[0]),
      background: bgrToCss(nums[1]),
      rule: bgrToCss(nums[2]),
      levels: levels,
      tail: nums.slice(3 + LEVELS * LEVEL_FIELDS, NUM_COUNT),
      rawNums: nums,
      raw: String(line).trim(),
      source: 'readbook'
    };
    theme.tail = nums.slice(3 + LEVELS * LEVEL_FIELDS, NUM_COUNT);
    return theme;
  }

  /** 序列化回 ReadBook Project 串（rawNums 优先，保证无损）。 */
  function serialize(theme) {
    var nums;
    if (theme.rawNums && theme.rawNums.length === NUM_COUNT && theme.dirtyNums !== true) {
      nums = theme.rawNums.slice();
    } else {
      nums = [];
      nums.push(cssToBgr(theme.text));
      nums.push(cssToBgr(theme.background));
      nums.push(cssToBgr(theme.rule));
      (theme.levels || []).forEach(function (lv) {
        nums.push(lv.bold | 0, -(Math.abs(lv.size) | 0), lv.a | 0, lv.b | 0, lv.c | 0, lv.d | 0);
      });
      while (nums.length < NUM_COUNT) nums.push(0);
      nums = nums.slice(0, NUM_COUNT);
    }
    return [theme.name, theme.font].concat(nums.map(function (n) { return n | 0; })).join(' ');
  }

  /**
   * 把方案套用为 CSS 变量值。
   * @param {object} theme
   * @param {number} sizeIndex 0..4 字号档
   */
  function cssVars(theme, sizeIndex, settings) {
    var lv = theme.levels[Math.max(0, Math.min(LEVELS - 1, sizeIndex | 0))] || theme.levels[0];
    var s = settings || {};
    var fontPx = lv ? lv.size : 16;
    var lineHeight = s.lineHeight || 1.75;
    return {
      '--rb-font-family': '"' + (theme.font || '宋体') + '", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif',
      '--rb-font-size': fontPx + 'px',
      '--rb-line-height': String(lineHeight),
      '--rb-text': theme.text,
      '--rb-bg': theme.background,
      '--rb-rule': theme.rule,
      '--rb-bold': lv && lv.bold ? '600' : '400'
    };
  }

  function makeModernTheme(o) {
    var sizes = o.sizes || [15, 17, 19, 22, 26];
    return {
      id: o.id,
      name: o.name,
      font: o.font || '宋体',
      text: o.text,
      background: o.background,
      rule: o.rule,
      levels: sizes.map(function (s, i) { return { bold: i === 0 ? 0 : 1, size: s, a: 0, b: 0, c: 0, d: 0 }; }),
      tail: [0, 0, 0, 0, 0],
      rawNums: null,
      raw: null,
      source: 'modern'
    };
  }

  /** 现代补充方案：与原版 21 套并列，默认推荐。 */
  var MODERN = [
    makeModernTheme({ id: 'modern-paper', name: '现代·纸页', font: '思源宋体', text: '#2b2b2b', background: '#f6f1e7', rule: '#d9d0bd', sizes: [15, 17, 19, 22, 27] }),
    makeModernTheme({ id: 'modern-night', name: '现代·夜读', font: '思源宋体', text: '#c9c9c9', background: '#15171a', rule: '#2c3036', sizes: [15, 17, 19, 22, 27] }),
    makeModernTheme({ id: 'modern-eye', name: '现代·护眼', font: '思源宋体', text: '#26302b', background: '#cfe3d4', rule: '#a9c6b3', sizes: [15, 17, 19, 22, 27] }),
    makeModernTheme({ id: 'modern-mono', name: '现代·极简', font: '思源黑体', text: '#111111', background: '#ffffff', rule: '#eeeeee', sizes: [15, 17, 19, 22, 27] })
  ];

  /**
   * 合并出厂方案（recovered 串）与现代方案。
   * @param {string[]} recoveredStrings
   */
  function catalogue(recoveredStrings) {
    var out = [];
    (recoveredStrings || []).forEach(function (line, i) {
      var t = parse(line, 'rb-' + i);
      if (t) out.push(t);
    });
    return MODERN.concat(out);
  }

  // ---------------------------------------------------------------- 自定义方案（ini 持久化）
  function safeColor(v, fallback) {
    var s = String(v || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s : fallback;
  }

  /** 新建自定义的阅读颜色方案。 */
  function makeCustom(o) {
    var c = o || {};
    var sizes = c.sizes && c.sizes.length === 5 ? c.sizes : [15, 17, 19, 22, 27];
    var t = makeModernTheme({
      id: 'custom',
      name: c.name || '自定义',
      font: c.font || '宋体',
      text: safeColor(c.text, '#2b2b2b'),
      background: safeColor(c.background, '#f6f1e7'),
      rule: safeColor(c.rule, '#d9d0bd'),
      sizes: sizes
    });
    t.source = 'custom';
    t.rawNums = null;
    t.raw = null;
    return t;
  }

  /** 自定义方案 → ini 文本（[CustomTheme] 段，CRLF 行尾）。 */
  function customToIni(theme) {
    var t = theme || makeCustom();
    var levels = t.levels || [];
    return [
      '[CustomTheme]',
      'Name=' + (t.name || '自定义'),
      'Font=' + (t.font || '宋体'),
      'Text=' + safeColor(t.text, '#2b2b2b'),
      'Background=' + safeColor(t.background, '#f6f1e7'),
      'Rule=' + safeColor(t.rule, '#d9d0bd'),
      'Sizes=' + levels.map(function (l) { return l.size; }).join(','),
      ''
    ].join('\r\n');
  }

  /** ini 文本 → 自定义方案；缺项用默认值补齐。 */
  function customFromIni(text) {
    var o = {};
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var l = line.trim();
      if (!l || l.charAt(0) === ';' || /^\[.*\]$/.test(l)) return;
      var i = l.indexOf('=');
      if (i < 0) return;
      o[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim();
    });
    var sizes = String(o.sizes || '').split(',').map(Number).filter(function (n) {
      return n >= 8 && n <= 72;
    });
    return makeCustom({
      name: o.name, font: o.font,
      text: o.text, background: o.background, rule: o.rule,
      sizes: sizes.length === 5 ? sizes : null
    });
  }

  return {
    NUM_COUNT: NUM_COUNT,
    LEVELS: LEVELS,
    parse: parse,
    serialize: serialize,
    cssVars: cssVars,
    bgrToCss: bgrToCss,
    cssToBgr: cssToBgr,
    catalogue: catalogue,
    makeCustom: makeCustom,
    customToIni: customToIni,
    customFromIni: customFromIni,
    MODERN: MODERN
  };
});
