/**
 * doc.js — 文档模型
 *
 * 对应原版 ReadBook 的核心数据结构：把文件解码为「行数组」，阅读位置、书签、
 * 历史记录都以行/字节偏移为基准（原版 Favorites.ini 中 Address= 即为字节偏移，
 * 我们用 byteToChar() 把它换算成字符偏移，从而可导入旧书签）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./encoding.js'), require('./typography.js'), require('./resegment.js'), require('./chapters.js'));
  } else {
    root.RBDoc = factory(root.RBEncoding, root.RBTypography, root.RBResegment, root.RBChapters);
  }
})(typeof self !== 'undefined' ? self : this, function (Enc, Typography, Resegment, Chapters) {
  'use strict';

  var SENTENCE_END = /[。！？…；：，、）》」』”’!?;:,.)\]}>~\-—]$/;

  /** 规范化：统一换行、去 BOM、Tab 展开、NBSP 归一。 */
  function normalize(text, opts) {
    var o = opts || {};
    var s = String(text || '');
    if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
    s = s.replace(/\r\n?/g, '\n');
    s = s.replace(/\u00a0/g, ' ');
    if (o.expandTabs !== false) s = s.replace(/\t/g, '    ');
    return s;
  }

  /**
   * 应用用户手动修正。每条记录保存「原文 + 第几次出现 + 替换文」，
   * 于是重新排版 / 切换设置时用原文重做后，修正仍可无损叠加上去。
   */
  function applyEdits(text, edits) {
    if (!edits || !edits.length) return text;
    var out = text;
    for (var i = 0; i < edits.length; i++) {
      var e = edits[i];
      if (!e || !e.from) continue;
      var start = 0, idx = -1;
      var nth = Math.max(0, e.nth | 0);
      for (var k = 0; k <= nth; k++) {
        idx = out.indexOf(e.from, start);
        if (idx < 0) break;
        start = idx + e.from.length;
      }
      if (idx >= 0) out = out.slice(0, idx) + (e.to || '') + out.slice(idx + e.from.length);
    }
    return out;
  }

  function splitLines(text) {
    var lines = text.split('\n');
    var starts = new Array(lines.length);
    var pos = 0;
    for (var i = 0; i < lines.length; i++) {
      starts[i] = pos;
      pos += lines[i].length + 1;
    }
    return { lines: lines, starts: starts, totalChars: text.length };
  }

  /** 行长中位数（用于判断「定宽硬换行」）。 */
  function medianLineLength(lines) {
    var lens = [];
    for (var i = 0; i < lines.length; i++) {
      var n = lines[i].trim().length;
      if (n > 0) lens.push(n);
    }
    if (!lens.length) return 0;
    lens.sort(function (a, b) { return a - b; });
    return lens[Math.floor(lens.length / 2)];
  }

  /**
   * 智能去硬回车（原版配置项「智能去硬回车」+「识别误差」）。
   * 判据：上一行接近定宽（与中位行长差 ≤ tolerance）、不以标点结尾；
   *       下一行不以缩进开头、非空 → 认为是被硬换行截断的同一段，合并。
   * @param {string[]} lines
   * @param {{tolerance:number}} [opts]
   */
  function smartJoin(lines, opts) {
    var tol = (opts && opts.tolerance) >= 0 ? opts.tolerance : 6;
    var width = medianLineLength(lines);
    if (width < 20) return lines.slice();      // 行长过短，多半不是定宽文本，不做处理
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var cur = lines[i];
      var next = i + 1 < lines.length ? lines[i + 1] : null;
      var trimmed = cur.trim();
      if (
        next !== null &&
        trimmed.length >= width - tol &&
        !SENTENCE_END.test(trimmed) &&
        next.trim().length > 0 &&
        !/^[\s　]/.test(next) &&
        !/^[0-9０-９]+[.、)）]/.test(next.trim()) &&
        !/^第[0-9０-９一二三四五六七八九十百千]+[章节回幕]/.test(next.trim())
      ) {
        out.push(cur + next.replace(/^\s+/, ''));
        i++;
      } else {
        out.push(cur);
      }
    }
    return out;
  }

  /**
   * 构造文档。
   * @param {{bytes?:Uint8Array, text?:string, encoding?:string, smartSegment?:object,
   *          typography?:object, titleDetect?:object, edits?:Array}} input
   */
  function create(input) {
    var encInfo = null;
    var text = input.text;
    if (text == null) {
      var dec = Enc.decode(input.bytes, input.encoding || 'auto');
      text = dec.text;
      encInfo = { encoding: dec.encoding, detected: dec.detected };
    }
    var normalized = normalize(text, input);
    var sourceText = normalized;          // 矫正前的文本，设置变更时用它重做

    // 1. 智能排版矫正：规则链从上到下依次执行（含智能分段，标题行受保护）
    var typoInfo = null;
    if (input.typography && input.typography.enabled && Typography) {
      var typoCfg = Object.assign({}, input.typography, {
        Chapters: Chapters,
        titleDetect: input.titleDetect
      });
      typoInfo = Typography.apply(normalized, typoCfg);
      normalized = typoInfo.text;
    }
    if (input.edits && input.edits.length) normalized = applyEdits(normalized, input.edits);

    // 2. 先识别标题（独立开关），拿到标题的字符区间；同时执行 legado「移除重复标题」
    var titleSpans = [];
    if (input.titleDetect && input.titleDetect.enabled && Chapters && normalized) {
      try {
        var probe = Chapters.split(normalized, input.titleDetect);
        if (probe.text && probe.text !== normalized) normalized = probe.text;
        titleSpans = probe.segments.filter(function (s) { return !s.isPreamble; })
          .map(function (s) { return { start: s.start, end: s.end }; });
      } catch (e) { titleSpans = []; }
    }

    // 3. 智能分段：新规则链已在第 1 步执行；这里只兼容旧的独立开关调用方式
    var segInfo = (typoInfo && typoInfo.info && typoInfo.info.smartSegment) ? typoInfo.info : null;
    var useLegacySegment = !(input.typography && input.typography.rules && input.typography.rules.length);
    if (useLegacySegment && input.smartSegment && input.smartSegment.enabled && Resegment && normalized) {
      try {
        var out = '', cursor = 0;
        var mergedInfo = { hardJoined: 0, resegmented: 0, dropped: 0 };
        function addSegment(text) {
          if (!text) return;
          var r = Resegment.smartSegment(text, input.smartSegment);
          out += r.text;
          ['hardJoined', 'resegmented', 'dropped'].forEach(function (k) {
            mergedInfo[k] += (r.info && r.info[k]) || 0;
          });
        }
        titleSpans.forEach(function (span) {
          var gap = normalized.slice(cursor, span.start);
          var needBreak = /\n$/.test(gap);
          addSegment(gap);
          if (needBreak && out && !/\n$/.test(out)) out += '\n';
          out += normalized.slice(span.start, span.end);   // 标题行原样保留
          cursor = span.end;
          if (cursor < normalized.length) out += '\n';     // 标题与正文之间保留分段
        });
        addSegment(normalized.slice(cursor));
        normalized = out;
        segInfo = mergedInfo;
      } catch (e) { segInfo = null; }
    }

    // 4. 基于最终正文重新生成目录偏移，保证与渲染文本一致
    var segmentation = null;
    if (input.titleDetect && input.titleDetect.enabled && Chapters && normalized) {
      try {
        segmentation = Chapters.split(normalized, input.titleDetect);
      } catch (e) { segmentation = null; }
    }

    var originalLines = splitLines(normalized);
    var lines = originalLines.lines;

    var model = {
      bytes: input.bytes || null,
      encoding: encInfo ? encInfo.encoding : (input.encoding || 'utf-8'),
      detection: encInfo ? encInfo.detected : null,
      text: normalized,
      sourceText: sourceText,
      lines: lines,
      rawLineCount: originalLines.lines.length,
      totalChars: normalized.length,
      size: input.bytes ? input.bytes.length : sourceText.length,
      smartSegmentation: segInfo,
      typography: typoInfo,
      segmentation: segmentation,
      chapters: segmentation ? Chapters.toc(segmentation.segments, normalized.length) : []
    };
    rebuildIndex(model);
    return model;
  }

  function rebuildIndex(model) {
    var lines = model.lines;
    var starts = new Array(lines.length);
    var pos = 0;
    for (var i = 0; i < lines.length; i++) {
      starts[i] = pos;
      pos += lines[i].length + 1;
    }
    model.lineStarts = starts;
    model.charCount = pos;
  }

  /** 字符偏移 → 行号（二分）。 */
  function lineAtChar(model, charOffset) {
    var starts = model.lineStarts;
    var lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= charOffset) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  function ratioAtChar(model, charOffset) {
    if (!model.charCount) return 0;
    return Math.max(0, Math.min(1, charOffset / model.charCount));
  }

  function charAtRatio(model, ratio) {
    return Math.max(0, Math.min(model.charCount, Math.round(ratio * model.charCount)));
  }

  /** 原版 Favorites.ini 的 Address= 是字节偏移，这里换算成字符偏移。 */
  function byteToChar(model, byteOffset) {
    if (!model.bytes || !byteOffset) return 0;
    var end = Math.min(model.bytes.length, Math.max(0, byteOffset | 0));
    var partial = Enc.decode(model.bytes.subarray(0, end), model.encoding);
    return Math.min(model.totalChars, partial.text.length);
  }

  function charToByte(model, charOffset) {
    if (!model.bytes) return 0;
    var prefix = model.text.slice(0, Math.max(0, charOffset | 0));
    if (model.encoding === 'utf-8') {
      // 逐字符累加，避免整段重新编码
      var n = 0;
      for (var i = 0; i < prefix.length; i++) {
        var c = prefix.charCodeAt(i);
        n += c < 0x80 ? 1 : c < 0x800 ? 2 : (c >= 0xd800 && c <= 0xdbff) ? 4 : 3;
      }
      return n;
    }
    if (model.encoding === 'utf-16le' || model.encoding === 'utf-16be') return prefix.length * 2;
    // GB18030 / Big5：无法精确估算，用整体比例近似
    return Math.round(model.bytes.length * (charOffset / (model.totalChars || 1)));
  }

  /** 取某行附近的上下文，用于书签/标题。 */
  function contextOf(model, lineIndex, maxLen) {
    var n = maxLen || 40;
    for (var i = Math.max(0, lineIndex); i < Math.min(model.lines.length, lineIndex + 6); i++) {
      var t = (model.lines[i] || '').trim();
      if (t) return t.length > n ? t.slice(0, n) + '…' : t;
    }
    return '';
  }

  function stats(model) {
    var chars = 0;
    for (var i = 0; i < model.lines.length; i++) chars += model.lines[i].trim().length;
    return {
      lines: model.lines.length,
      chars: chars,
      bytes: model.size,
      encoding: model.encoding
    };
  }

  return {
    normalize: normalize,
    applyEdits: applyEdits,
    splitLines: splitLines,
    smartJoin: smartJoin,
    medianLineLength: medianLineLength,
    create: create,
    rebuildIndex: rebuildIndex,
    lineAtChar: lineAtChar,
    ratioAtChar: ratioAtChar,
    charAtRatio: charAtRatio,
    byteToChar: byteToChar,
    charToByte: charToByte,
    contextOf: contextOf,
    stats: stats
  };
});
