/**
 * lazybook.js — 超大 TXT 的「字节偏移目录 + 按需章节」阅读模型
 *
 * 思路移植自 legado（阅读 3.0）：
 *   - app/src/main/java/io/legado/app/model/localBook/TextFile.kt
 *       analyze()：按 512 KB 块流式扫描，目录只存章节的字节偏移；
 *       getContent()：按章节 start/end 随机读取，正文不整本进内存。
 *   - app/src/main/java/io/legado/app/model/ReadBook.kt
 *       prevTextChapter / curTextChapter / nextTextChapter：阅读器只保留前后各一章。
 *   - app/src/main/java/io/legado/app/help/book/BookExtensions.kt
 *       isLocalModified()：文件指纹变化才重扫目录，否则读缓存。
 *
 * 来源：https://github.com/LegadoTeam/legado
 * 许可：移植部分遵循上游 GPL-3.0（详见仓库根目录 NOTICE.md）。
 *
 * 与 legado 的差异：JS 侧拿不到本地完整路径，直接使用 File 对象的 slice()
 * 做随机读取；目录缓存在 localStorage；章节正文交给现有 Doc.create() 排版。
 * 纯逻辑、无 DOM 依赖，Node 中可用 Blob 模拟 File 单测。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./encoding.js'), require('./doc.js'), require('./chapters.js'));
  } else {
    root.RBLazyBook = factory(root.RBEncoding, root.RBDoc, root.RBChapters);
  }
})(typeof self !== 'undefined' ? self : this, function (Enc, Doc, Chapters) {
  'use strict';

  var CHUNK_BYTES = 512 * 1024;       // legado TextFile.analyze() 的块大小
  var FALLBACK_BYTES = 1024 * 1024;   // 未开标题识别时的定长分块
  var HEAD_BYTES = 512 * 1024;        // legado 只用前 512 KB 做规则择优 / 编码识别
  var CACHE_PREFIX = 'rbmod:lazyidx:';
  var CACHE_VERSION = 3;
  var MAX_CACHE_CHAPTERS = 3;         // legado 的 3 章滑动窗口
  // 标题规则误命中（例如只识别到书名）时会把整本当一章：渲染超大章会卡死。
  // 目录建好后统一按扫描时的完整行边界把超长章切成 1MB 以内的阅读单元。
  var MAX_CHAPTER_BYTES = FALLBACK_BYTES;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function bomLength(bytes, enc) {
    if (enc === 'utf-8' && bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 3;
    if (enc === 'utf-16le' && bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return 2;
    if (enc === 'utf-16be' && bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return 2;
    return 0;
  }

  function newlinePattern(enc) {
    if (enc === 'utf-16le') return [0x0a, 0x00];
    if (enc === 'utf-16be') return [0x00, 0x0a];
    return [0x0a];
  }

  /** 从后往前找最后一个完整换行；返回换行首字节位置，找不到返回 -1。 */
  function lastNewline(bytes, pat) {
    for (var i = bytes.length - pat.length; i >= 0; i--) {
      var ok = true;
      for (var j = 0; j < pat.length; j++) {
        if (bytes[i + j] !== pat[j]) { ok = false; break; }
      }
      if (ok) return i;
    }
    return -1;
  }

  function joinBytes(a, b) {
    if (!a || !a.length) return b;
    var out = new Uint8Array(a.length + b.length);
    out.set(a, 0); out.set(b, a.length);
    return out;
  }

  /** 字符偏移 → 行号（在已排序的行起点数组中二分）。 */
  function lineIndexOf(starts, pos) {
    var lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= pos) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  /**
   * 给一块「以完整行结尾」的字节/文本建立 字符偏移 → 字节偏移 的行映射。
   * 只数换行符，不做逐字符编码：UTF-8/GB18030/Big5 的双字节区都不含 0x0A，
   * UTF-16 按固定 2 字节处理，因此两表的行数严格相等。
   */
  function lineMaps(bytes, text, enc, bom) {
    var charStarts = [0], byteStarts = [bom];
    var pat = newlinePattern(enc), i;
    if (pat.length === 1) {
      for (i = 0; i < bytes.length; i++) if (bytes[i] === 0x0a) byteStarts.push(i + 1);
    } else {
      for (i = 0; i + 1 < bytes.length; i++) {
        if (bytes[i] === pat[0] && bytes[i + 1] === pat[1]) { byteStarts.push(i + 2); i++; }
      }
    }
    for (i = 0; i < text.length; i++) if (text.charAt(i) === '\n') charStarts.push(i + 1);
    if (charStarts.length !== byteStarts.length) return null;  // 异常字节：调用方回退到逐段编码
    return { chars: charStarts, bytes: byteStarts };
  }

  function cacheKey(file, sig) {
    return CACHE_PREFIX + [file.name || '', file.size || 0, file.lastModified || 0, sig].join(':');
  }

  /**
   * 目录缓存指纹。必须覆盖「实际参与分段的所有规则」：
   * 用户编辑当前规则集里的正则时（模式不变），旧指纹会导致一直读到旧目录。
   */
  function configSig(opts) {
    var t = opts.titleDetect || {};
    var rules = [];
    try {
      rules = Chapters.resolveRules(t).map(function (r) {
        return [r.kind || 'title', r.pattern, r.flags || 'gm', r.group || 0, r.enable !== false ? 1 : 0];
      });
    } catch (e) {
      rules = (t.customRules || []).map(function (r) { return r && r.pattern; });
    }
    return CACHE_VERSION + '|' + JSON.stringify({
      enabled: !!t.enabled,
      mode: t.mode || 'auto',
      activeSet: t.activeSet || '',
      encoding: opts.encoding || 'auto',
      rules: rules
    });
  }

  function readCache(file, sig) {
    try {
      if (typeof localStorage === 'undefined') return null;
      var raw = localStorage.getItem(cacheKey(file, sig));
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || d.version !== CACHE_VERSION || !Array.isArray(d.chapters) || d.chapters.length < 1) return null;
      return d;
    } catch (e) { return null; }
  }

  function writeCache(file, sig, data) {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(cacheKey(file, sig), JSON.stringify(data));
    } catch (e) { /* 配额不足时忽略：索引仍可用，只是下次要重扫 */ }
  }

  /**
   * 补齐 end/index；同时把超过 MAX_CHAPTER_BYTES 的章按扫描时的完整行边界切开。
   * splits 来自 scanChunks 的 c.base，全部落在完整行首，切分不会截半个字符。
   */
  function finishChapters(chapters, size, splits) {
    var marks = (splits || []).slice().sort(function (a, b) { return a - b; });
    // 扫描阶段每条 title 的 end 都是文件末尾；必须先用「下一条 start」定好真实边界，
    // 否则每个原始章都会被同一组 splits 重复切开，导致 start 乱序、locate 全错。
    var normalized = (chapters || []).map(function (raw) {
      return { title: raw.title, start: raw.start, end: raw.end == null ? size : raw.end };
    }).sort(function (a, b) { return a.start - b.start; });
    for (var n = 0; n < normalized.length; n++) {
      normalized[n].end = n + 1 < normalized.length ? normalized[n + 1].start : size;
    }

    var out = [];
    normalized.forEach(function (ch) {
      var start = ch.start, part = 0;
      for (var i = 0; i < marks.length; i++) {
        var p = marks[i];
        if (p <= start || p >= ch.end) continue;
        if (p - start < MAX_CHAPTER_BYTES) continue;
        out.push({ title: part === 0 ? ch.title : ch.title + '（续' + (part + 1) + '）',
          start: start, end: p });
        start = p; part++;
      }
      out.push({ title: part === 0 ? ch.title : ch.title + '（续' + (part + 1) + '）',
        start: start, end: ch.end });
    });
    for (var i = 0; i < out.length; i++) {
      out[i].index = i;
      out[i].end = i + 1 < out.length ? out[i + 1].start : size;
    }
    return out;
  }

  /**
   * 流式扫描全文，逐块回调。
   * @param {File|Blob} file
   * @param {string} encoding
   * @param {object} opts {chunkBytes, onChunk}
   */
  async function scanChunks(file, encoding, opts) {
    var o = opts || {};
    var step = o.chunkBytes || CHUNK_BYTES;
    var pat = newlinePattern(encoding);
    var dataStart = 0;                  // 本块（含上一块余下的半行）在文件中的绝对起点
    var readPos = 0;                    // 下一次要从 File 读取的字节位置
    var carry = new Uint8Array(0), first = true;
    var total = file.size || 0;
    var index = 0;
    while (readPos < total || carry.length) {
      var stop = Math.min(total, readPos + step);
      var ab = await file.slice(readPos, stop).arrayBuffer();
      readPos = stop;
      var all = joinBytes(carry, new Uint8Array(ab));
      var base = dataStart;
      var cut = all.length;
      if (stop < total) {
        var nl = lastNewline(all, pat);
        // 行长超过块大小时留 4 字节给下一块，避免把一个多字节字符切两半
        if (nl >= 0) cut = nl + pat.length;
        else if (all.length > 4) cut = all.length - 4;
      }
      var data = all.subarray(0, cut);
      carry = all.subarray(cut);
      dataStart = base + cut;
      if (data.length) {
        var text = Enc.decode(data, encoding).text;
        var bom = first ? bomLength(data, encoding) : 0;
        if (o.onChunk) o.onChunk({ text: text, bytes: data, base: base, bom: bom, maps: lineMaps(data, text, encoding, bom), first: first, index: index });
        first = false;
      }
      index++;
      if (index % 2 === 0) await new Promise(function (r) { setTimeout(r, 0); });  // 让出主线程
    }
  }

  /** 规则择优只在开头 512 KB 上做（legado getTocRule）。 */
  function pickRule(sample, titleDetect) {
    var t = titleDetect || {};
    var rules = Chapters.resolveRules(t);
    var titleRules = rules.filter(function (r) { return !r.kind || r.kind === 'title'; });
    if (!titleRules.length) return null;
    if (t.mode === 'auto' || !t.mode) {
      var best = Chapters.detectRule(sample, titleRules);
      return best && best.rule ? best.rule : null;
    }
    return titleRules[0];
  }

  /**
   * 打开文件：识别编码 → 选规则 → 建立章节字节索引。
   * @returns {Promise<object>} book
   */
  async function open(file, opts) {
    if (!file || typeof file.slice !== 'function') throw new Error('需要 File/Blob 对象');
    var o = opts || {};
    var size = file.size || 0;

    var headBytes = new Uint8Array(await file.slice(0, Math.min(size, HEAD_BYTES)).arrayBuffer());
    var det = Enc.detect(headBytes);
    var encoding = (o.encoding && o.encoding !== 'auto') ? o.encoding : det.encoding;
    // 指纹用「解析后的编码」：'auto' 打开后侧栏已切到实际编码，设置变更时不会误判为规则变化
    var sig = configSig(Object.assign({}, o, { encoding: encoding }));
    // 手动切换编码时必须真正重扫：即使命中同指纹的旧缓存，也要按新编码重新识别标题
    var cached = o.force ? null : readCache(file, sig);
    if (cached && (!cached.encoding || cached.encoding === encoding)) {
      return {
        file: file, name: file.name || '未命名', size: size, lastModified: file.lastModified || 0,
        encoding: encoding, detection: det,
        chapters: finishChapters(cached.chapters, size, cached.splits),
        ruleName: cached.ruleName || '缓存目录', fromCache: true, cache: new Map(), pending: new Map(),
        titleDetectConfig: JSON.parse(JSON.stringify(o.titleDetect || null)),
        configSignature: sig, generation: 0
      };
    }

    var sample = Enc.decode(headBytes, encoding).text;
    var detectEnabled = !!(o.titleDetect && o.titleDetect.enabled);
    var rule = detectEnabled ? pickRule(sample, o.titleDetect) : null;
    var chapters = [{ title: (file.name || '正文').replace(/\.[^.]+$/, ''), start: 0, end: size }];
    var found = 0;
    var step = o.chunkBytes || (rule ? CHUNK_BYTES : FALLBACK_BYTES);
    var chunkBases = [];

    await scanChunks(file, encoding, {
      chunkBytes: step,
      onChunk: function (c) {
        if (c.base > 0) chunkBases.push(c.base);
        var bases = [];
        if (rule) {
          var hits = Chapters.collect(c.text, rule);
          for (var i = 0; i < hits.length; i++) {
            var h = hits[i];
            var line = c.maps ? lineIndexOf(c.maps.chars, h.start) : -1;
            var at;
            if (line >= 0) at = c.base + c.maps.bytes[line];
            else at = c.base + Enc.encode(c.text.slice(0, h.start), encoding).length;
            if (at < 0 || at >= size) continue;
            bases.push({ title: h.title, start: at });
          }
        } else if (c.base > 0) {
          bases.push({ title: '第 ' + (chapters.length + 1) + ' 节', start: c.base });
        }
        bases.forEach(function (b) {
          if (b.start === 0 && chapters.length === 1 && chapters[0].start === 0) {
            // 第一个标题就在文件开头：直接复用第 0 章，不重复插一条
            chapters[0].title = detectEnabled && b.title ? b.title : '第 1 节';
            return;
          }
          if (chapters.some(function (x) { return Math.abs(x.start - b.start) < 2; })) return;
          chapters.push({ title: b.title, start: b.start, end: size });
          found++;
        });
        if (o.onProgress) o.onProgress({ scanned: Math.min(size, c.base + c.bytes.length), total: size, chapters: found });
      }
    });

    chapters.sort(function (a, b) { return a.start - b.start; });
    if (!detectEnabled && chapters.length) chapters[0].title = '第 1 节';
    var unique = [];
    chapters.forEach(function (c) {
      if (!unique.length || c.start - unique[unique.length - 1].start >= 2) unique.push(c);
    });
    var finalChapters = finishChapters(unique, size, chunkBases);
    writeCache(file, sig, {
      version: CACHE_VERSION, encoding: encoding, ruleName: rule ? (rule.name || rule.pattern) : '定长分块',
      chapters: finalChapters, splits: chunkBases
    });
    return {
      file: file, name: file.name || '未命名', size: size, lastModified: file.lastModified || 0,
      encoding: encoding, detection: det, chapters: finalChapters,
      ruleName: rule ? (rule.name || rule.pattern) : '定长分块', fromCache: false,
      cache: new Map(), pending: new Map(),
      titleDetectConfig: JSON.parse(JSON.stringify(o.titleDetect || null)),
      configSignature: sig, generation: 0
    };
  }

  /** 读取一章并用现有 Doc 管线排版；最多缓存 MAX_CACHE_CHAPTERS 章。 */
  async function load(book, index, opts) {
    var o = opts || {};
    index = clamp(index | 0, 0, book.chapters.length - 1);
    if (book.cache.has(index)) return book.cache.get(index);
    if (book.pending.has(index)) return book.pending.get(index);
    var generation = book.generation || 0;
    var p = (async function () {
      var ch = book.chapters[index];
      var bytes = new Uint8Array(await book.file.slice(ch.start, ch.end).arrayBuffer());
      var text = Enc.decode(bytes, book.encoding).text;
      // 目录已在扫描阶段建好；章内默认不再跑标题规则，但调用方可传入只保护本章标题的
      // manualRule，避免「段落重拍」把标题和第一段合并。
      var td = (o.docOptions && o.docOptions.titleDetect) || { enabled: false };
      var cfg = Object.assign({}, o.docOptions || {}, {
        text: text,
        encoding: book.encoding,
        bytes: null,
        titleDetect: td
      });
      var doc = Doc.create(cfg);
      doc.lazy = { book: book, index: index, start: ch.start, end: ch.end, title: ch.title };
      // 全书导出时会逐章调用 load()：复制整本目录纯属浪费，light 模式跳过。
      if (!o.light) {
        doc.chapters = book.chapters.map(function (c) {
          return { title: c.title, start: c.start, ratio: c.start / (book.size || 1), level: 1 };
        });
      }
      // 设置变更会 invalidate()：旧异步结果不能再回到缓存里
      if (generation === (book.generation || 0)) {
        book.cache.set(index, doc);
        while (book.cache.size > MAX_CACHE_CHAPTERS) {
          var evict = null;
          book.cache.forEach(function (_v, k) { if (evict === null && k !== index) evict = k; });
          if (evict === null) break;
          book.cache.delete(evict);
        }
      }
      return doc;
    })();
    book.pending.set(index, p);
    try { return await p; } finally {
      if (book.pending.get(index) === p) book.pending.delete(index);
    }
  }

  /** 设置变更后丢弃已排版的章节缓存（目录索引仍保留）。 */
  function invalidate(book) {
    if (!book) return;
    book.generation = (book.generation || 0) + 1;
    book.cache.clear();
    book.pending.clear();
  }

  /** 全局阅读比例 → {index, ratio(章内)} */
  function locate(book, globalRatio) {
    var r = clamp(globalRatio || 0, 0, 1);
    var bytes = r * (book.size || 1);
    var list = book.chapters;
    // 目录跳转传进来的 ratio 通常是 start/size，乘回去会有浮点误差，
    // 不加容差时会落到上一章，表现为「目录点击后跳错章」。
    var eps = Math.max(0.5, (book.size || 1) * 1e-9);
    var lo = 0, hi = list.length - 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (list[mid].start <= bytes + eps) lo = mid; else hi = mid - 1;
    }
    var ch = list[lo];
    var span = Math.max(1, ch.end - ch.start);
    return { index: lo, ratio: clamp((bytes - ch.start) / span, 0, 1) };
  }

  /** 章内比例 → 全书比例（书签、目录百分比统一用这个口径）。 */
  function globalRatio(book, index, localRatio) {
    var ch = book.chapters[clamp(index | 0, 0, book.chapters.length - 1)];
    var span = Math.max(1, ch.end - ch.start);
    return clamp((ch.start + span * clamp(localRatio || 0, 0, 1)) / (book.size || 1), 0, 1);
  }

  function close(book) {
    if (book) { book.cache.clear(); book.pending.clear(); }
  }

  return {
    THRESHOLD: 4 * 1024 * 1024,
    CHUNK_BYTES: CHUNK_BYTES,
    FALLBACK_BYTES: FALLBACK_BYTES,
    open: open,
    load: load,
    invalidate: invalidate,
    locate: locate,
    globalRatio: globalRatio,
    close: close,
    lineMaps: lineMaps,
    lastNewline: lastNewline,
    configSig: configSig
  };
});
