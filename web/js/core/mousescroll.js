/**
 * mousescroll.js — 鼠标位置控制滚屏（原版 ReadBook「鼠标控制」的现代化）
 *
 * 规则：窗口上 1/3 区域向上滚，下 1/3 向下滚，中间 36% 为死区不滚。
 * 离窗口中心越远速度越快，速度按二次曲线增长（手放边缘时最快）。
 * 纯函数实现，便于在 Node 里单测；不依赖 DOM。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RBMouseScroll = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEAD_ZONE = 0.36;   // 中心死区占「半屏」的比例（0.36 → 窗口中间 36% 高度）

  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  /** 1~9 档对应的最高速度（px/s）。 */
  function maxSpeed(level) {
    var n = clamp(Number(level) || 5, 1, 9);
    return 120 + (n - 1) * 100;      // 1→120, 5→520, 9→920 px/s
  }

  /**
   * 根据鼠标纵坐标算滚动速度。
   * @returns {number} 正数为向下、负数为向上、0 为死区；单位为 px/s
   */
  function velocity(y, height, level) {
    if (!(height > 0) || !isFinite(y)) return 0;
    var center = height / 2;
    var norm = clamp((y - center) / center, -1, 1);
    var d = Math.abs(norm);
    if (d <= DEAD_ZONE) return 0;
    var t = (d - DEAD_ZONE) / (1 - DEAD_ZONE);
    var px = 20 + (maxSpeed(level) - 20) * t * t;
    return (norm < 0 ? -1 : 1) * Math.round(px);
  }

  /** 给状态提示用的完整信息。 */
  function info(y, height, level) {
    var v = velocity(y, height, level);
    return {
      velocity: v,
      direction: v > 0 ? 1 : (v < 0 ? -1 : 0),
      deadZone: DEAD_ZONE,
      percent: height > 0 ? clamp(y / height, 0, 1) : 0.5
    };
  }

  /**
   * 页模式下把 px/s 积分成整页翻动：返回本次应翻的页数（0/±1/±2…）。
   * acc 为上一帧剩余的像素，返回新的剩余像素（通过 out.acc 带出）。
   */
  function pageStep(velocityPx, dt, pageWidthPx, acc) {
    var moved = (acc || 0) + velocityPx * (dt || 0);
    var step = Math.max(1, pageWidthPx || 600);
    var pages = Math.trunc(moved / step);
    return { pages: pages, acc: moved - pages * step };
  }

  return {
    DEAD_ZONE: DEAD_ZONE,
    maxSpeed: maxSpeed,
    velocity: velocity,
    info: info,
    pageStep: pageStep
  };
});
