/**
 * search.js — 查找 / 继续查找
 *
 * 原版「查找」对话框（资源 146）含「(?统配)」复选框，即通配符匹配；
 * 现代版扩展为：通配符 / 区分大小写 / 正则 三种模式，并支持整篇高亮与计数。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RBSearch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /** 通配符 → 正则：* 任意多字符，? 单字符。 */
  function wildcardToRegExp(pattern) {
    var out = '';
    for (var i = 0; i < pattern.length; i++) {
      var ch = pattern.charAt(i);
      if (ch === '*') out += '[\\s\\S]*';
      else if (ch === '?') out += '[\\s\\S]';
      else out += escapeRegExp(ch);
    }
    return out;
  }

  /**
   * @param {string} needle
   * @param {{wildcard?:boolean, regex?:boolean, caseSensitive?:boolean}} opts
   * @returns {RegExp}
   */
  function build(needle, opts) {
    var o = opts || {};
    var body = o.regex ? String(needle) : (o.wildcard ? wildcardToRegExp(String(needle)) : escapeRegExp(String(needle)));
    var flags = 'g' + (o.caseSensitive ? '' : 'i') + 'u';
    try {
      return new RegExp(body, flags);
    } catch (e) {
      try { return new RegExp(body, 'g' + (o.caseSensitive ? '' : 'i')); }
      catch (e2) { return null; }
    }
  }

  /**
   * 找出全部匹配（最多 limit 个，避免超大文件卡死）。
   * @returns {{matches:Array<{index:number,length:number}>, truncated:boolean}}
   */
  function findAll(text, re, limit) {
    var max = limit || 20000;
    var matches = [];
    if (!re) return { matches: matches, truncated: false };
    re.lastIndex = 0;
    var m;
    var guard = 0;
    while ((m = re.exec(text)) !== null) {
      matches.push({ index: m.index, length: m[0].length || 0 });
      if (m[0].length === 0) re.lastIndex++;
      if (matches.length >= max) return { matches: matches, truncated: true };
      if (++guard > max * 4) break;
    }
    return { matches: matches, truncated: false };
  }

  /** 从当前位置向后（或向前）找下一个匹配。 */
  function nextIndex(matches, fromIndex, forward) {
    if (!matches.length) return -1;
    if (forward !== false) {
      for (var i = 0; i < matches.length; i++) if (matches[i].index > fromIndex) return i;
      return 0;
    }
    for (var j = matches.length - 1; j >= 0; j--) if (matches[j].index < fromIndex) return j;
    return matches.length - 1;
  }

  return { build: build, findAll: findAll, nextIndex: nextIndex, escapeRegExp: escapeRegExp, wildcardToRegExp: wildcardToRegExp };
});
