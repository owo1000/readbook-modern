/**
 * typography.js — legado 排版矫正
 *
 * 本模块现在只负责「不改变段落划分」的文本整理：
 *   1. 段首空格 / 缩进：正文段落统一成 0 / 1 / 2 个全角空格（保留的原版功能）；
 *      标题与空行保持原样。
 *   2. 数字页码删除：仅含数字/空白的独立行（页眉页脚）。
 *   3. 自定义正则重排：用户给的查找 / 替换 / 标志，全局替换。
 *   4. 智能排版规则：有序替换规则集，由 typoRulesEnabled 单独开关。
 *
 * 「智能分段」（重分段、硬换行合并、汉字结尾合并）已移到 resegment.js；
 * 「标题识别 / 章节目录」已移到 chapters.js。两者可独立开关。
 *
 * 纯函数、无 DOM 依赖，可在 Node 中单测。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RBTypography = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var IDEOGRAPHIC_SPACE = '\u3000';

  function isBlank(line) { return !line || /^[\s\u3000]*$/.test(line); }

  /** 内置章节标题判定（原「章节前缀」自定义项已取消，只保留legado通用识别）。 */
  function isChapter(line) {
    var s = String(line || '').replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
    if (!s) return false;
    if (/^第\s*[0-9零一二三四五六七八九十百千万两]+\s*[章节回部篇卷集折出幕]/.test(s)) return true;
    if (/^(Chapter|CHAPTER|Part|PART|Section|SECTION)\s+[0-9IVXLC]+/i.test(s)) return true;
    return /^[【［《〈（(]/.test(s) && s.length <= 40;
  }

  /** 纯数字页码行：允许两侧空格、全角空格、连字符与「第 N 页」。 */
  function isPageNumber(line) {
    var s = String(line || '').replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
    if (!s) return false;
    if (/^[0-9\-—–.．]+$/.test(s)) return true;
    if (/^第\s*[0-9一二三四五六七八九十]+\s*页$/.test(s)) return true;
    return false;
  }

  function safeRegExp(pattern, flags) {
    var f = String(flags || 'g');
    f = f.split('').filter(function (c) { return /[gimsuy]/.test(c); }).join('');
    if (!f) f = 'g';
    try { return new RegExp(pattern, f); }
    catch (e) { return null; }
  }

  /**
   * @param {string} text 原始文本
   * @param {object} cfg 见 store.js 的 typo* 配置项
   * @returns {{text:string, info:object}}
   */
  function apply(text, cfg) {
    var c = cfg || {};
    var info = { indented: 0, chapters: 0, dropped: 0, regex: 0, rules: 0 };
    var lines = String(text == null ? '' : text).split(/\r\n|\r|\n/);

    // 删除数字页码段（避免它们被合并进正文）
    if (c.typoDropNumericEnding) {
      lines = lines.filter(function (line) {
        if (isPageNumber(line)) { info.dropped++; return false; }
        return true;
      });
    }

    // 段首缩进：章节标题与空行保持原样
    var indent = Math.max(0, Math.min(2, Number(c.typoIndent) || 0));
    if (indent > 0) {
      lines = lines.map(function (line) {
        if (isBlank(line) || isChapter(line)) return line;
        var body = line.replace(/^[\s\u3000]+/, '');
        if (!body) return line;
        var want = new Array(indent + 1).join(IDEOGRAPHIC_SPACE);
        info.indented++;
        return want + body;
      });
    }
    lines.forEach(function (line) { if (isChapter(line)) info.chapters++; });

    var out = lines.join('\n');

    // 自定义正则重排
    if (c.typoRegex) {
      var re = safeRegExp(c.typoRegex, c.typoRegexFlags || 'g');
      if (re) {
        out = out.replace(re, c.typoRegexReplace || '');
        info.regex = 1;
      }
    }

    // 智能排版规则：有序替换，由单独开关控制
    if (c.typoRulesEnabled && c.typoRules && c.typoRules.length) {
      c.typoRules.forEach(function (rule) {
        if (!rule || rule.enabled === false || !rule.pattern) return;
        var r = safeRegExp(rule.pattern, rule.flags || 'g');
        if (!r) return;
        var before = out;
        out = out.replace(r, rule.replacement || '');
        if (out !== before) info.rules++;
      });
    }
    return { text: out, info: info };
  }

  return {
    apply: apply,
    isChapter: isChapter,
    isPageNumber: isPageNumber,
    safeRegExp: safeRegExp
  };
});
