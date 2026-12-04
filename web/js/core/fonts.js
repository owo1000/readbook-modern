/**
 * fonts.js — 字体选择辅助（浏览器回退方案）
 *
 * 桌面版会调用 Win32 ChooseFontW 打开真正的 Windows 字体对话框；
 * 普通浏览器没有这个能力，这里提供常见 Windows 中文字体清单、筛选、
 * 实时预览与 pt/px 换算，让网页版也能“看得见地选字体”。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RBFonts = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Windows 10/11 常见中文字体 + 西文字体 + 原版方案里出现过的字体名
  var CANDIDATES = [
    '宋体', '新宋体', '黑体', '楷体', '仿宋', '微软雅黑', '等线', '等线 Light',
    'Microsoft YaHei', 'Microsoft YaHei UI', 'SimSun', 'SimSun-ExtB', 'SimHei',
    'KaiTi', 'FangSong', 'DengXian', 'Microsoft JhengHei', 'PMingLiU', 'MingLiU',
    '华文中宋', '华文宋体', '华文黑体', '华文楷体', '华文行楷', '华文新魏', '华文细黑',
    '隶书', '幼圆', '方正舒体', '方正姚体',
    '思源宋体', '思源黑体', 'Source Han Serif SC', 'Source Han Sans SC',
    'Noto Serif CJK SC', 'Noto Sans CJK SC', '霞鹜文楷', 'HarmonyOS Sans SC',
    'Arial', 'Arial Black', 'Times New Roman', 'Georgia', 'Verdana', 'Tahoma',
    'Segoe UI', 'Consolas', 'Courier New', 'Cambria', 'Calibri', 'Comic Sans MS',
    'Impact', 'Symbol', 'Wingdings'
  ];

  function candidates() { return CANDIDATES.slice(); }

  function filter(query) {
    var q = String(query || '').trim().toLowerCase();
    if (!q) return CANDIDATES.slice();
    return CANDIDATES.filter(function (f) { return f.toLowerCase().indexOf(q) >= 0; });
  }

  /** CSS font-family 值，安全转义引号与反斜杠。 */
  function cssFamily(name) {
    return '"' + String(name || '').replace(/[\\"]/g, '\\$&') + '"';
  }

  function pxToPoint(px, dpi) {
    var p = (Number(px) || 16) * 72 / (Number(dpi) || 96);
    return Math.max(1, Math.min(1638, Math.round(p * 2) / 2)); // 半点精度
  }

  function pointToPx(point, dpi) {
    var p = (Number(point) || 12) * (Number(dpi) || 96) / 72;
    return Math.max(1, Math.min(2184, Math.round(p * 10) / 10));
  }

  /**
   * 尽力探测字体是否已安装。部分浏览器对系统字体总返回 true/false，
   * 所以只用于排序，不作为“能否使用”的硬性判断。
   */
  function isAvailable(name) {
    if (typeof document === 'undefined' || !document.fonts || !document.fonts.check) return true;
    try { return !!document.fonts.check('16px ' + cssFamily(name)); }
    catch (e) { return true; }
  }

  return {
    CANDIDATES: CANDIDATES,
    candidates: candidates,
    filter: filter,
    cssFamily: cssFamily,
    pxToPoint: pxToPoint,
    pointToPx: pointToPx,
    isAvailable: isAvailable
  };
});
