/**
 * typography.js — 排版矫正（原版「整行文章重排」的现代化规则集）
 *
 * 逐条规则：
 *   1. 段首空格/缩进：把正文段落统一成 0/1/2 个全角空格；章节标题不缩进。
 *   2. 汉字结尾段落合并：上一行以汉字结尾（不是标点）时并入下一行。
 *   3. 章节标题保留：识别「第X章/第X回/第X节」、自定义前缀与 Chapter N，
 *      这些行不参与合并、不被缩进、不作为数字页码删除。
 *   4. 数字页码段落删除：仅含数字/空白的独立行（页眉页脚）。
 *   5. 自定义正则重排：按用户给的查找/替换/标志全局替换。
 *
 * 纯函数、无 DOM 依赖，可在 Node 中单测。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./resegment.js'));
  } else {
    root.RBTypography = factory(root.RBResegment);
  }
})(typeof self !== 'undefined' ? self : this, function (Resegment) {
  'use strict';

  var IDEOGRAPHIC_SPACE = '\u3000';
  var HAN = /[\u3400-\u9fff\uf900-\ufaff]/;
  // 句末标点：汉字后跟这些符号时不合并
  var END_PUNCT = /[。！？!?；;：:，,、.…"'”’）)】》〉]/;

  function isBlank(line) { return !line || /^[\s\u3000]*$/.test(line); }

  /** 章节标题判定。数字与「第」始终识别，前缀可自定义（逗号/空格分隔）。 */
  function isChapter(line, prefixes) {
    var s = String(line || '').replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
    if (!s) return false;
    if (/^第\s*[0-9零一二三四五六七八九十百千万两]+\s*[章节回部篇卷集折出幕]/.test(s)) return true;
    if (/^(Chapter|CHAPTER|Part|PART|Section|SECTION)\s+[0-9IVXLC]+/i.test(s)) return true;
    var list = String(prefixes || '').split(/[,，\s]+/).filter(Boolean);
    for (var i = 0; i < list.length; i++) {
      var p = list[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // 前缀后要跟「数字/汉字数字 + 章回卷篇」等标记，避免把「第二行」误判成标题
      if (new RegExp('^' + p + '[0-9零一二三四五六七八九十百千万两]*[章节回部篇卷集折出幕]').test(s)) return true;
    }
    // 「第一章 标题」「第1回」以外的短标题：全角方括号/书名号开头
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
    var info = { merged: 0, indented: 0, chapters: 0, dropped: 0, regex: 0, resegmented: 0, rules: 0 };
    var lines = String(text == null ? '' : text).split(/\r\n|\r|\n/);

    // 0. legado 智能重分段：引号/对话/句末标点重新切段
    if (c.typoReSegment && Resegment) {
      var rs = Resegment.reSegment(lines.join('\n'), '');
      if (rs && rs !== lines.join('\n')) {
        lines = rs.split(/\r\n|\r|\n/);
        info.resegmented = 1;
      }
    }

    // 4. 先删数字页码段（避免它们被合并进正文）
    if (c.typoDropNumericEnding) {
      lines = lines.filter(function (line) {
        if (isPageNumber(line)) { info.dropped++; return false; }
        return true;
      });
    }

    // 3 + 2. 章节标题识别 + 汉字结尾段落合并
    var prefix = c.typoChapterPrefixes || '';
    if (c.typoMergeHanEnding) {
      var merged = [];
      for (var i = 0; i < lines.length; i++) {
        var cur = lines[i];
        if (isChapter(cur, prefix)) info.chapters++;
        if (c.typoMergeHanEnding && i + 1 < lines.length && !isBlank(cur) && !isBlank(lines[i + 1])) {
          var last = cur.charAt(cur.length - 1);
          if (HAN.test(last) && !END_PUNCT.test(last) &&
              !isChapter(cur, prefix) && !isChapter(lines[i + 1], prefix)) {
            merged.push(cur.replace(/[\s\u3000]+$/, '') + lines[i + 1].replace(/^[\s\u3000]+/, ''));
            info.merged++;
            i++;
            continue;
          }
        }
        merged.push(cur);
      }
      lines = merged;
    } else if (prefix) {
      lines.forEach(function (line) { if (isChapter(line, prefix)) info.chapters++; });
    }

    // 1. 段首缩进：章节标题与空行保持原样
    var indent = Math.max(0, Math.min(2, Number(c.typoIndent) || 0));
    if (indent > 0) {
      lines = lines.map(function (line) {
        if (isBlank(line) || isChapter(line, prefix)) return line;
        var body = line.replace(/^[\s\u3000]+/, '');
        if (!body) return line;
        var want = new Array(indent + 1).join(IDEOGRAPHIC_SPACE);
        info.indented++;
        return want + body;
      });
    }

    var out = lines.join('\n');

    // 5. 自定义正则重排（放在最后，用户规则优先级最高）
    if (c.typoRegex) {
      var re = safeRegExp(c.typoRegex, c.typoRegexFlags || 'g');
      if (re) {
        out = out.replace(re, c.typoRegexReplace || '');
        info.regex = 1;
      }
    }

    // 6. legado 风格有序替换规则集：每条 {pattern, replacement, flags, enabled}
    if (c.typoRules && c.typoRules.length) {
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
