/**
 * resegment.js — 智能重分段（移植 legado ContentHelp.reSegment）
 *
 * 来源：app/src/main/java/io/legado/app/help/book/ContentHelp.kt
 * 用途：网络小说常把对话/旁白错误地挤在一段或切碎，本模块按引号状态、
 *       句末标点与「问说喊唱叫骂道着答」提示语重新切分段落。
 *
 * 保留 legado 的全部预处理/后处理正则原文；findNewLines 的核心状态机做了
 * 等价的紧凑实现（引号配对 + 列举合并 + 对话切分 + 概率补切）。
 *
 * 来源：https://github.com/LegadoTeam/legado
 * 许可：本文件的移植部分遵循上游 GPL-3.0（详见仓库根目录 NOTICE.md）
 *
 * 纯函数、无 DOM 依赖。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RBResegment = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // legado 字符字典（原文）
  var MARK_SENTENCES_END = '？。！?!~';
  var MARK_SENTENCES_END_P = '.？。！?!~';
  var MARK_SENTENCES_MID = '.，、,—…';
  var MARK_SENTENCES_SAY = '问说喊唱叫骂道着答';
  var MARK_QUOTATION = '"“”';
  var MARK_QUOTATION_RIGHT = '"”';
  var MARK_QUOTATION_BEFORE = '，：,:';
  var WORD_MAX_LENGTH = 16;

  function has(set, c) { return !!c && set.indexOf(c) >= 0; }

  /** 生成「引号内重复出现且不含标点的词」词典，避免把这类词误判为句号边界。 */
  function makeDict(content) {
    var dict = [];
    var segs = String(content || '').split(/[“”"]/);
    for (var s = 0; s < segs.length; s++) {
      var seg = segs[s];
      var words = seg.split(/[\s，。！？,.!?、；;：:…—]/);
      for (var i = 0; i < words.length; i++) {
        var w = words[i];
        if (w.length >= 2 && w.length <= WORD_MAX_LENGTH && seg.indexOf(w) !== seg.lastIndexOf(w)) {
          if (dict.indexOf(w) < 0) dict.push(w);
        }
      }
    }
    return dict;
  }

  function seekLast(str, set, from, to) {
    for (var i = Math.min(from, str.length - 1); i >= to; i--) if (has(set, str.charAt(i))) return i;
    return -1;
  }

  /**
   * 概率补切：引号内 min=2/gain=4/trigger=4，引号外 min=0/gain=2/trigger=2。
   * 与 legado forceSplit 的阈值/期望保持一致（Math.random()*gain < 0.8 + k/2.5）。
   */
  function forceSplit(str, offset, min, gain, trigger, inQuote, dict) {
    var res = [];
    var ends = [], mids = [];
    for (var i = 0; i < str.length - 1; i++) {
      var c = str.charAt(i);
      if (has(MARK_SENTENCES_END_P, c)) ends.push(i);
      if (has(MARK_SENTENCES_MID, c)) mids.push(i);
    }
    if (ends.length < trigger && mids.length < trigger * 3) return res;
    var j = 0;
    for (var n = min; n < ends.length; n++) {
      var k = 0;
      while (j < mids.length && mids[j] < ends[n]) { k++; j++; }
      var word = str.slice(n ? ends[n - 1] + 1 : 0, ends[n]);
      var isDict = dict.some(function (w) { return word.indexOf(w) >= 0; });
      if (!isDict && Math.random() * gain < 0.8 + k / 2.5) res.push(ends[n] + 1 + offset);
    }
    return res;
  }

  /** 紧凑版 findNewLines：按引号状态决定切分策略，再合并列举引号。 */
  function findNewLines(str, dict) {
    // legado：把「锅」、「碗」视为「锅、碗」，避免引号状态误判
    var s = String(str || '').replace(/“([^”]{1,30})”[、,，]“/g, '“$1、');
    if (!s) return '';
    var cuts = [];
    var quoteStack = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (has(MARK_QUOTATION, c)) {
        var prev = i > 0 ? s.charAt(i - 1) : '';
        if (has(MARK_QUOTATION_BEFORE, prev)) {
          // xxx：“xxx” —— 提示语后强制在引号前切段
          if (i > 1 && cuts.indexOf(i) < 0) cuts.push(i);
        }
        if (quoteStack.length && quoteStack[quoteStack.length - 1] === c) quoteStack.pop();
        else quoteStack.push(c);
      }
      // 「问/说/喊…」后跟句点 → 提示语结束，切段
      if (has(MARK_SENTENCES_SAY, c) && i + 1 < s.length && /[.。]/.test(s.charAt(i + 1))) {
        if (cuts.indexOf(i + 2) < 0) cuts.push(i + 2);
      }
    }
    // 句末补切（引号内与引号外分别处理）
    var inQuote = false, segStart = 0;
    for (var q = 0; q < s.length; q++) {
      if (has(MARK_QUOTATION, s.charAt(q))) {
        var seg = s.slice(segStart, q);
        if (seg) cuts = cuts.concat(forceSplit(seg, segStart, inQuote ? 2 : 0, inQuote ? 4 : 2, inQuote ? 4 : 2, inQuote, dict));
        inQuote = !inQuote; segStart = q + 1;
      }
    }
    var tail = s.slice(segStart);
    if (tail) cuts = cuts.concat(forceSplit(tail, segStart, inQuote ? 2 : 0, inQuote ? 4 : 2, inQuote ? 4 : 2, inQuote, dict));

    cuts = cuts.filter(function (p) { return p > 0 && p < s.length; })
      .sort(function (a, b) { return a - b; });
    var out = [], last = 0;
    cuts.forEach(function (p) {
      if (p - last < 2) return;
      out.push(s.slice(last, p)); last = p;
    });
    out.push(s.slice(last));
    return out.join('\n');
  }

  /** legado reduceLength 的紧凑版：连续对话段后强制切未闭合引号。 */
  function reduceLength(text) {
    var lines = String(text || '').split('\n');
    var isDialog = lines.map(function (l) { return /^["“”][^"“”]+["“”]$/.test(l); });
    var run = 0;
    for (var i = 0; i < lines.length; i++) {
      if (isDialog[i]) { run = run < 0 ? 1 : Math.min(2, run + 1); }
      else if (run > 1) {
        lines[i] = splitQuote(lines[i]); run--;
      } else if (run > 0 && i < lines.length - 2 && isDialog[i + 1]) {
        lines[i] = splitQuote(lines[i]);
      }
    }
    return lines.join('\n');
  }

  function splitQuote(str) {
    var len = str.length;
    if (len < 3) return str;
    if (has(MARK_QUOTATION, str.charAt(0))) {
      for (var i = 1; i <= len - 2; i++) {
        if (has(MARK_QUOTATION, str.charAt(i)) && !has(MARK_QUOTATION_BEFORE, str.charAt(i - 1))) {
          return str.slice(0, i + 1) + '\n' + str.slice(i + 1);
        }
      }
    } else if (has(MARK_QUOTATION, str.charAt(len - 1))) {
      for (var j = len - 2; j >= 1; j--) {
        if (has(MARK_QUOTATION, str.charAt(j)) && !has(MARK_QUOTATION_BEFORE, str.charAt(j - 1))) {
          return str.slice(0, j) + '\n' + str.slice(j);
        }
      }
    }
    return str;
  }

  /**
   * 主入口：整篇正文的智能重分段。
   * @param {string} content 正文（通常不含章节标题）
   * @param {string} chapterName 章节标题（用于略过首行）
   */
  function reSegment(content, chapterName) {
    var dict = makeDict(content);
    var p = String(content || '')
      .replace(/&quot;/g, '“')
      .replace(/[:：]['"‘”“]+/g, '：“')
      .replace(/["”“]+\s*["”“][\s"”“]*/g, '”\n“')
      .split(/\n(\s*)/);

    var buf = '  ';
    var first = (p[0] || '').trim();
    if (!chapterName || String(chapterName).trim() !== first) {
      buf += (p[0] || '').replace(/[\u3000\s]+/g, '');
    }
    for (var i = 1; i < p.length; i++) {
      var last = buf.charAt(buf.length - 1);
      var prev = buf.charAt(buf.length - 2);
      if (has(MARK_SENTENCES_END, last) || (has(MARK_QUOTATION_RIGHT, last) && has(MARK_SENTENCES_END, prev))) {
        buf += '\n';
      }
      buf += p[i].replace(/[\u3000\s]/g, '');
    }

    p = buf
      .replace(/["”“]+\s*["”“]+/g, '”\n“')
      .replace(/["”“]+([？。！?!~])["”“]+/g, '”$1\n“')
      .replace(/["”“]+([？。！?!~])([^"”“])/g, '”$1\n$2')
      .replace(/([问说喊唱叫骂道着答])[\.。]/g, '$1。\n')
      .split('\n');

    buf = '';
    for (var k = 0; k < p.length; k++) buf += '\n' + findNewLines(p[k], dict);
    return reduceLength(buf)
      .replace(/^\s+/, '')
      .replace(/\s*["”“]+\s*["”“][\s"”“]*/g, '”\n“')
      .replace(/[:：][”“"\s]+/g, '：“')
      .replace(/\n["“”]([^\n"“”]+)([,:，：]["”“])([^\n"“”]+)/g, '\n$1：“$3')
      .replace(/\n(\s*)/g, '\n');
  }

  // ---------------------------------------------------------------- 智能分段入口
  var SENTENCE_END = /[。！？…；：，、）》」』”’!?;:,.)\]}>~\-—]$/;

  function medianLineLength(lines) {
    var lens = [];
    for (var i = 0; i < lines.length; i++) {
      var n = String(lines[i] || '').trim().length;
      if (n > 0) lens.push(n);
    }
    if (!lens.length) return 0;
    lens.sort(function (a, b) { return a - b; });
    return lens[Math.floor(lens.length / 2)];
  }

  /**
   * 原 readbook「智能去硬回车」规则：按行宽中位数把被硬换行截断的段落接回去。
   * 现已合并进 legado 智能分段，不再作为独立开关。
   */
  function joinHardWrapped(lines, tolerance) {
    var tol = tolerance >= 0 ? tolerance : 6;
    var width = medianLineLength(lines);
    if (width < 20) return { lines: lines.slice(), merged: 0 };
    var out = [], merged = 0;
    for (var i = 0; i < lines.length; i++) {
      var cur = lines[i];
      var next = i + 1 < lines.length ? lines[i + 1] : null;
      var trimmed = String(cur).trim();
      if (next !== null && trimmed.length >= width - tol &&
          !SENTENCE_END.test(trimmed) && String(next).trim().length > 0 &&
          !/^[\s　]/.test(next) &&
          !/^[0-9０-９]+[.、)）]/.test(String(next).trim()) &&
          !/^第[0-9０-９一二三四五六七八九十百千]+[章节回幕]/.test(String(next).trim())) {
        out.push(cur + String(next).replace(/^\s+/, ''));
        merged++; i++;
      } else {
        out.push(cur);
      }
    }
    return { lines: out, merged: merged };
  }

  /**
   * 智能分段总入口：先合并硬换行与汉字结尾段落，再按 legado 规则重分段。
   * @param {string} content
   * @param {object} [opts] {tolerance:number, mergeHardWrapped:boolean, chapterName:string, dropNumericEnding:boolean}
   * @returns {{text:string, info:object}}
   */
  function smartSegment(content, opts) {
    var o = opts || {};
    var s = String(content == null ? '' : content);
    var info = { hardJoined: 0, resegmented: 0, dropped: 0 };
    if (!s) return { text: s, info: info };

    var lines = s.split(/\r\n|\r|\n/);
    if (o.mergeHardWrapped !== false) {
      var joined = joinHardWrapped(lines, o.tolerance == null ? 6 : o.tolerance);
      lines = joined.lines;
      info.hardJoined = joined.merged;
    }
    var pre = lines.join('\n');

    if (o.dropNumericEnding) {
      var before = pre;
      pre = pre.split('\n').filter(function (l) {
        var t = String(l).replace(/^[\s　]+|[\s　]+$/g, '');
        return !(t && (/^[0-9\-—–.．]+$/.test(t) || /^第\s*[0-9一二三四五六七八九十]+\s*页$/.test(t)));
      }).join('\n');
      if (pre !== before) info.dropped = 1;
    }

    var out = reSegment(pre, o.chapterName || '');
    if (out !== pre) info.resegmented = 1;
    return { text: out, info: info };
  }

  /** 独立规则：把连续空行折叠成单个分段换行，兼容 \n / \r / \r\n / \n\r。 */
  function dropEmptyLines(text) {
    return String(text == null ? '' : text).replace(/(?:\r\n|\n\r|\r|\n){2,}/g, '\n');
  }

  return {
    reSegment: reSegment,
    smartSegment: smartSegment,
    dropEmptyLines: dropEmptyLines,
    joinHardWrapped: joinHardWrapped,
    medianLineLength: medianLineLength,
    findNewLines: findNewLines,
    makeDict: makeDict,
    splitQuote: splitQuote,
    reduceLength: reduceLength
  };
});
