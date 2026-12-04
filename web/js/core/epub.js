/**
 * epub.js — EPUB 读取与导出（零第三方依赖）
 *
 * 移植思路来自 legado：
 *   app/src/main/java/io/legado/app/model/localBook/EpubFile.kt
 *   modules/book/src/main/java/me/ag2s/epublib/epub/EpubWriter.java
 *
 * 来源：https://github.com/LegadoTeam/legado
 * 许可：本文件的移植部分遵循上游 GPL-3.0（详见仓库根目录 NOTICE.md）
 *
 * EPUB 本质就是 ZIP。本模块自带最小 ZIP 读写实现：
 *   - 读：解析中央目录 + DecompressionStream('deflate-raw')（Node 用 zlib.inflateRawSync）
 *   - 写：STORE 模式 + CRC32，首项固定 mimetype（不压缩），与 legado/EpubWriter 的顺序一致
 *
 * 结构：mimetype → META-INF/container.xml → OEBPS/content.opf → OEBPS/toc.ncx → 章节 xhtml
 *
 * 纯函数/异步，浏览器与 Node 均可使用。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    var zlib = null;
    try { zlib = require('node:zlib'); } catch (e) {}
    module.exports = factory(zlib);
  } else {
    root.RBEpub = factory(null);
  }
})(typeof self !== 'undefined' ? self : this, function (zlib) {
  'use strict';

  var ENC = new TextEncoder();
  var DEC = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;

  function str(bytes) {
    if (DEC) return DEC.decode(bytes);
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }
  function u8(s) { return ENC.encode(String(s == null ? '' : s)); }

  // ---------------------------------------------------------------- CRC32
  var CRC_TABLE = null;
  function crcTable() {
    if (CRC_TABLE) return CRC_TABLE;
    CRC_TABLE = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      CRC_TABLE[n] = c >>> 0;
    }
    return CRC_TABLE;
  }
  function crc32(bytes) {
    var t = crcTable(), c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  // ---------------------------------------------------------------- ZIP 读
  function le16(v, o) { return v[o] | (v[o + 1] << 8); }
  function le32(v, o) { return (v[o] | (v[o + 1] << 8) | (v[o + 2] << 16) | (v[o + 3] << 24)) >>> 0; }

  function findEocd(data) {
    var start = Math.max(0, data.length - 65557);
    for (var i = data.length - 22; i >= start; i--) {
      if (data[i] === 0x50 && data[i + 1] === 0x4b && data[i + 2] === 0x05 && data[i + 3] === 0x06) return i;
    }
    return -1;
  }

  async function inflateMethod(method, data) {
    if (method === 0) return data;
    if (method === 8) {
      if (zlib && zlib.inflateRawSync) return new Uint8Array(zlib.inflateRawSync(data));
      if (typeof DecompressionStream !== 'undefined') {
        var stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
      }
      throw new Error('当前环境不支持 deflate 解压');
    }
    throw new Error('不支持的 ZIP 压缩方式: ' + method);
  }

  /**
   * 建立 ZIP 中央目录索引。read(name) 按需解压并缓存：
   * 大 EPUB 里往往有上百张图片，打开时把它们全解压出来既慢又占内存，
   * 这是「打开某些 EPUB 卡死」的主要原因之一。
   */
  function createArchive(input) {
    var data = input instanceof Uint8Array ? input : new Uint8Array(input);
    var eocd = findEocd(data);
    if (eocd < 0) throw new Error('不是有效的 EPUB/ZIP 文件（找不到 EOCD）');
    var count = le16(data, eocd + 10);
    var cdOffset = le32(data, eocd + 16);
    var entries = {}, order = [];
    var p = cdOffset;
    for (var i = 0; i < count; i++) {
      if (le32(data, p) !== 0x02014b50) break;
      var method = le16(data, p + 10);
      var compSize = le32(data, p + 20);
      var fnLen = le16(data, p + 28);
      var exLen = le16(data, p + 30);
      var cmLen = le16(data, p + 32);
      var localOff = le32(data, p + 42);
      var name = str(data.subarray(p + 46, p + 46 + fnLen));
      if (le32(data, localOff) === 0x04034b50) {
        var lFnLen = le16(data, localOff + 26);
        var lExLen = le16(data, localOff + 28);
        entries[name] = {
          method: method, start: localOff + 30 + lFnLen + lExLen, size: compSize, cache: null
        };
        order.push(name);
      }
      p += 46 + fnLen + exLen + cmLen;
    }
    async function read(name) {
      var e = entries[name];
      if (!e) return null;
      if (e.cache) return e.cache;
      e.cache = await inflateMethod(e.method, data.subarray(e.start, e.start + e.size));
      return e.cache;
    }
    return {
      names: function () { return order.slice(); },
      has: function (name) { return !!entries[name]; },
      read: read,
      text: async function (name) { var b = await read(name); return b ? str(b) : ''; }
    };
  }

  /** @returns {Promise<Object<string,Uint8Array>>} 一次性解压全部条目（单测用） */
  async function unzip(input) {
    var archive = createArchive(input), out = {};
    for (var names = archive.names(), i = 0; i < names.length; i++) {
      out[names[i]] = await archive.read(names[i]);
    }
    return out;
  }

  // ---------------------------------------------------------------- ZIP 写
  function put16(arr, v) { arr.push(v & 0xff, (v >> 8) & 0xff); }
  function put32(arr, v) { arr.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff); }

  /** entries: [{name, data:Uint8Array|string}]；按给定顺序写入，mimetype 必须第一个。 */
  function zip(entries) {
    var locals = [], centrals = [], offset = 0;
    var dosTime = 0, dosDate = 0x21; // 固定时间戳，保证可复现
    entries.forEach(function (e) {
      var nameBytes = u8(e.name);
      var payload = typeof e.data === 'string' ? u8(e.data) : (e.data instanceof Uint8Array ? e.data : new Uint8Array(e.data));
      var crc = crc32(payload);
      var lh = [];
      put32(lh, 0x04034b50); put16(lh, 20); put16(lh, 0); put16(lh, 0);
      put16(lh, dosTime); put16(lh, dosDate); put32(lh, crc);
      put32(lh, payload.length); put32(lh, payload.length);
      put16(lh, nameBytes.length); put16(lh, 0);
      locals.push({ head: new Uint8Array(lh), name: nameBytes, data: payload });

      var ch = [];
      put32(ch, 0x02014b50); put16(ch, 20); put16(ch, 20); put16(ch, 0); put16(ch, 0);
      put16(ch, dosTime); put16(ch, dosDate); put32(ch, crc);
      put32(ch, payload.length); put32(ch, payload.length);
      put16(ch, nameBytes.length); put16(ch, 0); put16(ch, 0);
      put16(ch, 0); put16(ch, 0); put32(ch, 0); put32(ch, offset);
      centrals.push({ head: new Uint8Array(ch), name: nameBytes });
      offset += lh.length + nameBytes.length + payload.length;
    });
    var cdSize = centrals.reduce(function (n, c) { return n + c.head.length + c.name.length; }, 0);
    var total = offset + cdSize + 22;
    var out = new Uint8Array(total), pos = 0;
    locals.forEach(function (e) {
      out.set(e.head, pos); pos += e.head.length;
      out.set(e.name, pos); pos += e.name.length;
      out.set(e.data, pos); pos += e.data.length;
    });
    centrals.forEach(function (e) {
      out.set(e.head, pos); pos += e.head.length;
      out.set(e.name, pos); pos += e.name.length;
    });
    var end = [];
    put32(end, 0x06054b50); put16(end, 0); put16(end, 0);
    put16(end, entries.length); put16(end, entries.length);
    put32(end, cdSize); put32(end, offset); put16(end, 0);
    out.set(new Uint8Array(end), pos);
    return out;
  }

  // ---------------------------------------------------------------- XML 小工具
  function unescapeXml(s) {
    return String(s || '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(Number(d)); })
      .replace(/&amp;/g, '&');
  }
  function escapeXml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }
  function attrsOf(tag) {
    var out = {};
    var re = /([\w:.-]+)\s*=\s*(["'])([\s\S]*?)\2/g, m;
    while ((m = re.exec(tag))) out[m[1]] = unescapeXml(m[3]);
    return out;
  }
  /** 深度感知的标签扫描：能正确处理 <navPoint> 嵌套，且不依赖 DOMParser。 */
  function tagAll(xml, name) {
    var s = String(xml || '');
    var openRe = new RegExp('<' + name + '(?=[\\s/>])', 'gi');
    var closeRe = new RegExp('<\\/' + name + '\\s*>', 'gi');
    var out = [], m, guard = 0;
    while ((m = openRe.exec(s)) !== null && guard++ < 10000) {
      var start = m.index;
      var gt = s.indexOf('>', start);
      if (gt < 0) break;
      var head = s.slice(start, gt + 1);
      var selfClose = /\/\s*>$/.test(head);
      var end, inner;
      if (selfClose) {
        end = gt + 1; inner = '';
      } else {
        var depth = 1, pos = gt + 1;
        var nested = new RegExp('<' + name + '(?=[\\s/>])', 'gi');
        nested.lastIndex = pos;
        closeRe.lastIndex = pos;
        var nm, cm;
        while (depth > 0) {
          nm = nested.exec(s); cm = closeRe.exec(s);
          if (!cm) { end = s.length; inner = s.slice(gt + 1); break; }
          if (nm && nm.index < cm.index) { depth++; nested.lastIndex = nm.index + name.length + 1; }
          else { depth--; if (depth === 0) { end = closeRe.lastIndex; inner = s.slice(gt + 1, cm.index); } }
        }
      }
      var attrText = head.slice(name.length + 1, head.length - 1).replace(/\/$/, '');
      out.push({ attrs: attrsOf(attrText), text: unescapeXml(inner.replace(/<[^>]*>/g, '')), raw: s.slice(start, end) });
      openRe.lastIndex = end;
    }
    return out;
  }
  function firstTag(xml, name) { var a = tagAll(xml, name); return a.length ? a[0] : null; }
  function tagText(xml, name) { var t = firstTag(xml, name); return t ? t.text.trim() : ''; }

  /**
   * 递归收集同名嵌套节点。NCX 的 <navPoint> 会按「卷 → 章」嵌套，
   * tagAll() 只返回最外层（遇到子节点会整体跳过），这里把子节点也展开。
   */
  function tagAllNested(xml, name) {
    var out = [];
    function walk(s) {
      tagAll(s, name).forEach(function (node) {
        out.push(node);
        var inner = node.raw.replace(new RegExp('</' + name + '\\s*>$', 'i'), '');
        var gt = inner.indexOf('>');
        if (gt >= 0) walk(inner.slice(gt + 1));
      });
    }
    walk(String(xml || ''));
    return out;
  }

  function dirname(path) {
    var i = String(path).lastIndexOf('/');
    return i < 0 ? '' : String(path).slice(0, i);
  }
  function resolvePath(base, rel) {
    if (!rel) return '';
    if (/^[a-z]+:/i.test(rel)) return rel;
    var parts = (dirname(base) + '/' + rel).split('/');
    var out = [];
    parts.forEach(function (p) {
      if (!p || p === '.') return;
      if (p === '..') out.pop(); else out.push(p);
    });
    return out.join('/');
  }

  /** XHTML → 纯文本：去 script/style/head，块级标签转换行，实体解码。 */
  function htmlToText(html) {
    var s = String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<head[\s\S]*?<\/head>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|blockquote|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(Number(d)); });
    return s.split(/\r\n|\r|\n/).map(function (l) { return l.replace(/[\t\u3000 ]+$/, '').replace(/^[\t\u3000 ]+/, ''); })
      .filter(function (l, i, arr) { return l || (i && arr[i - 1]); }).join('\n').replace(/\n+$/, '');
  }

  /* 图片占位符：用私有区字符编码图片 id，排版规则不会把它当空白删掉。
   * 占位符本身只占 1 个字符，所以章节偏移、查找高亮、阅读比例都不会错位。 */
  var IMG_START = '\uE000', IMG_END = '\uE001', IMG_DIGIT = 0xE110;
  var LINK_START = '\uE002', LINK_END = '\uE003', LINK_DIGIT = 0xE120;
  function privateMarker(id, start, end, digit) {
    var s = String(id), out = start;
    for (var i = 0; i < s.length; i++) out += String.fromCharCode(digit + Number(s.charAt(i)));
    return out + end;
  }
  function privateIds(text, start, end, digit) {
    var re = new RegExp(start + '([' + String.fromCharCode(digit) + '-' +
      String.fromCharCode(digit + 9) + ']+)' + end, 'g'), out = [], m;
    while ((m = re.exec(String(text || ''))) !== null) {
      var digits = '', v = m[1];
      for (var i = 0; i < v.length; i++) digits += String(v.charCodeAt(i) - digit);
      if (out.indexOf(digits) < 0) out.push(digits);
    }
    return out;
  }
  function imageMarker(id) { return privateMarker(id, IMG_START, IMG_END, IMG_DIGIT); }
  function imageIds(text) { return privateIds(text, IMG_START, IMG_END, IMG_DIGIT); }
  function linkMarker(id) { return privateMarker(id, LINK_START, LINK_END, LINK_DIGIT); }
  function linkIndex(marker) {
    var ids = privateIds(marker, LINK_START, LINK_END, LINK_DIGIT);
    return ids.length ? Number(ids[0]) : -1;
  }
  function stripImageMarkers(text) {
    return String(text || '')
      .replace(/\uE000[\uE110-\uE119]+\uE001/g, '')
      .replace(/\uE002[\uE120-\uE129]+\uE003/g, '');
  }

  /** XHTML → 带图片占位符的文本。图片按需解压：这里只记录路径与 mime。 */
  function htmlToRichText(html, basePath, ctx) {
    var s = String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<head[\s\S]*?<\/head>/gi, '');
    s = s.replace(/<(?:[\w:-]+:)?(?:img|image)\b([^>]*)>/gi, function (_, attrText) {
      var a = attrsOf(attrText);
      var src = a['xlink:href'] || a.href || a.src || '';
      if (!src || /^data:/i.test(src)) return '';
      var path = resolvePath(basePath, String(src).split('#')[0]);
      if (!ctx.archive.has(path)) return '';
      var ref = ctx.byPath[path];
      if (!ref) {
        // 本模块导出的插图文件名带原始 id（ch2_7.png），读回时沿用，便于再次导出
        var hint = /_(\d+)\.[^.]+$/.exec(path);
        var id = hint ? Number(hint[1]) : ctx.images.length;
        ref = { id: id, path: path, mime: a['media-type'] || guessMime(path), href: src };
        ctx.byPath[path] = ref;
        ctx.images.push(ref);
      }
      return '\n' + imageMarker(ref.id) + '\n';
    });
    return htmlToText(s);
  }

  function guessMime(path) {
    var ext = String(path || '').split('.').pop().toLowerCase();
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'png') return 'image/png';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'svg') return 'image/svg+xml';
    return 'application/octet-stream';
  }

  /**
   * 封面探测：兼容 EPUB3 properties="cover-image"、EPUB2 <meta name="cover">、
   * <guide><reference type="cover"> 指向的封面页里的 <img>/<image>，以及常见文件名。
   * @returns {{path, href, mime, bytes}|null}
   */
  async function detectCover(archive, opfPath, opf, manifest, spine) {
    var refs = [];
    Object.keys(manifest).forEach(function (id) {
      if (/\bcover-image\b/.test(manifest[id].properties || '')) refs.push(id);
    });
    tagAll(opf, 'meta').forEach(function (m) {
      if (String(m.attrs.name || '').toLowerCase() === 'cover' && m.attrs.content) refs.push(m.attrs.content);
    });
    Object.keys(manifest).forEach(function (id) {
      var it = manifest[id];
      if (/^image\//i.test(it['media-type'] || '') && /cover/i.test(it.href || '')) refs.push(id);
    });

    function itemFor(ref) {
      if (manifest[ref]) return manifest[ref];
      var keys = Object.keys(manifest), tail = String(ref).split('/').pop();
      for (var i = 0; i < keys.length; i++) {
        var it = manifest[keys[i]];
        if (it.href === ref || (it.href && it.href.split('/').pop() === tail)) return it;
      }
      return null;
    }
    async function pack(item, page) {
      var path = resolvePath(opfPath, item.href || '');
      if (!archive.has(path)) return null;
      return {
        path: path, page: page || null, href: item.href,
        mime: item['media-type'] || guessMime(path), bytes: await archive.read(path)
      };
    }
    for (var i = 0; i < refs.length; i++) {
      var item = itemFor(refs[i]);
      if (item && /^image\//i.test(item['media-type'] || guessMime(item.href))) {
        var found = await pack(item);
        if (found) return found;
      }
    }
    // 封面页：guide / 书首文档里的第一张图片
    var pages = [];
    tagAll(opf, 'reference').forEach(function (r) {
      if (String(r.attrs.type || '').toLowerCase() === 'cover' && r.attrs.href) {
        pages.push(resolvePath(opfPath, r.attrs.href));
      }
    });
    (spine || []).slice(0, 3).forEach(function (id) {
      var it = manifest[id];
      if (it && /\.x?html?$/i.test(it.href || '')) pages.push(resolvePath(opfPath, it.href));
    });
    for (var p = 0; p < pages.length; p++) {
      if (!archive.has(pages[p])) continue;
      var html = await archive.text(pages[p]);
      var imgs = tagAll(html, 'image').concat(tagAll(html, 'img'));
      for (var j = 0; j < imgs.length; j++) {
        var src = imgs[j].attrs['xlink:href'] || imgs[j].attrs.src || imgs[j].attrs.href;
        if (!src || /^data:/i.test(src)) continue;
        var path = resolvePath(pages[p], String(src).split('#')[0]);
        if (!archive.has(path)) continue;
        return { path: path, page: pages[p], href: path.replace(/^OEBPS\//, ''), mime: guessMime(path), bytes: await archive.read(path) };
      }
    }
    return null;
  }

  /** 正文首行的标题可能被拆成「第8章」+「翻篇」两行，按目录标题合并后去掉。 */
  function stripLeadingTitle(lines, title) {
    var want = String(title || '').replace(/[\s\u3000]+/g, '');
    if (!want) return lines;
    var acc = '';
    for (var i = 0; i < Math.min(lines.length, 5); i++) {
      acc += String(lines[i]).replace(/[\s\u3000]+/g, '');
      if (acc === want) return lines.slice(i + 1);
      if (want.indexOf(acc) !== 0) break;
    }
    return lines;
  }

  function isCoverTitle(title) {
    return /^(封面|cover|titlepage|start|版权|扉页|简介)$/i.test(String(title || '').trim());
  }

  /** 按 NCX/nav 的 #锚点把同一个 xhtml 切成多章。 */
  function splitHtmlByAnchors(html, anchors) {
    var points = [];
    for (var i = 0; i < anchors.length; i++) {
      var a = String(anchors[i] || '').replace(/^#/, '');
      // calibre 常把第一个 navPoint 写成不带锚点的整页地址，视为从文件开头开始
      if (!a) { points.push({ index: 0, order: i }); continue; }
      var re = new RegExp('\\b(?:id|name)\\s*=\\s*(["\'])' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\1', 'i');
      var m = re.exec(html);
      if (!m) return null;
      var tagStart = html.lastIndexOf('<', m.index);
      points.push({ index: tagStart < 0 ? m.index : tagStart, order: i });
    }
    points.sort(function (a, b) { return a.index - b.index; });
    var out = [];
    for (var k = 0; k < points.length; k++) {
      var end = k + 1 < points.length ? points[k + 1].index : html.length;
      if (points[k].index < 0 || end <= points[k].index) return null;
      out[points[k].order] = html.slice(points[k].index, end);
    }
    return out;
  }

  /** 没有锚点时，按 <h1>~<h6> 或常见章节标题行切分。 */
  function splitHtmlByHeadings(html) {
    var re = /<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, heads = [], m;
    while ((m = re.exec(html)) !== null) {
      var title = htmlToText(m[2]).trim();
      if (title) heads.push({ index: m.index, title: title, length: m[0].length });
    }
    if (heads.length >= 2) {
      var parts = [], prefix = html.slice(0, heads[0].index);
      heads.forEach(function (h, i) {
        var end = i + 1 < heads.length ? heads[i + 1].index : html.length;
        parts.push({ title: h.title, html: (i === 0 ? prefix : '') + html.slice(h.index, end) });
      });
      return parts;
    }
    // 纯文本里寻找「第N章 / Chapter N」开头的行
    var lines = html.split(/\r\n|\r|\n/), marks = [];
    lines.forEach(function (line, i) {
      var t = htmlToText(line).trim();
      if (t && /^(第\s*[0-9０-９一二三四五六七八九十百千]+\s*[章节回部篇卷集折出幕]|Chapter\s+[0-9IVXLC]+)/i.test(t)) {
        marks.push({ i: i, title: t });
      }
    });
    if (marks.length < 2) return null;
    return marks.map(function (h, i) {
      return { title: h.title, html: lines.slice(h.i, i + 1 < marks.length ? marks[i + 1].i : lines.length).join('\n') };
    });
  }

  // ---------------------------------------------------------------- EPUB 读
  /**
   * @param {Uint8Array|ArrayBuffer} bytes
   * @returns {Promise<{meta,chapters,text}>}
   */
  async function read(input, opts) {
    var archive = (input && typeof input.read === 'function' && typeof input.has === 'function')
      ? input : createArchive(input);
    var o = opts || {};
    var cache = {};
    async function textOf(path) {
      if (!(path in cache)) cache[path] = await archive.text(path);
      return cache[path];
    }

    var container = await textOf('META-INF/container.xml');
    var opfPath = (firstTag(container, 'rootfile') || {}).attrs['full-path'] || 'OEBPS/content.opf';
    var opf = await textOf(opfPath);
    if (!opf) throw new Error('EPUB 缺少 OPF 文件: ' + opfPath);

    var meta = {
      title: tagText(opf, 'dc:title') || tagText(opf, 'title'),
      author: tagText(opf, 'dc:creator') || tagText(opf, 'creator'),
      description: htmlToText(tagText(opf, 'dc:description')).trim(),
      language: tagText(opf, 'dc:language'),
      opfPath: opfPath,
      cover: null
    };

    var manifest = {};
    tagAll(opf, 'item').forEach(function (it) { if (it.attrs.id) manifest[it.attrs.id] = it.attrs; });
    var spine = tagAll(opf, 'itemref').filter(function (r) {
      return String(r.attrs.linear || 'yes').toLowerCase() !== 'no';
    }).map(function (r) { return r.attrs.idref; }).filter(function (id) {
      return manifest[id] && /\.x?html?$/i.test(manifest[id].href || '');
    });

    meta.cover = await detectCover(archive, opfPath, opf, manifest, spine);
    var coverPath = meta.cover && (meta.cover.path || meta.cover.page);
    var guideCovers = tagAll(opf, 'reference').filter(function (r) {
      return String(r.attrs.type || '').toLowerCase() === 'cover' && r.attrs.href;
    }).map(function (r) { return resolvePath(opfPath, r.attrs.href); });
    function isCoverPath(p) {
      return p === coverPath || guideCovers.indexOf(p) >= 0 ||
        /(^|\/)(titlepage|cover|封面)[^/]*\.[^/]+$/i.test(String(p || ''));
    }

    // 目录：优先 EPUB3 nav，其次 NCX；两者都只有封面页时回退 spine
    var tocItems = [];
    var navPath = null;
    Object.keys(manifest).forEach(function (id) {
      if ((manifest[id].properties || '').indexOf('nav') >= 0) navPath = resolvePath(opfPath, manifest[id].href);
    });
    if (navPath && archive.has(navPath)) {
      var nav = await textOf(navPath);
      tagAll(nav, 'a').forEach(function (a) {
        var href = a.attrs.href || '';
        if (/^#/.test(href)) return;
        tocItems.push({ title: a.text || '章节', href: href });
      });
    }
    if (!tocItems.length) {
      var ncxId = (firstTag(opf, 'spine') || {}).attrs.toc;
      var ncxHref = (manifest[ncxId] || {}).href || 'toc.ncx';
      var ncxPath = resolvePath(opfPath, ncxHref);
      if (archive.has(ncxPath)) {
        var ncx = await textOf(ncxPath);
        tagAllNested(ncx, 'navPoint').forEach(function (np) {
          var label = tagText(np.raw, 'text') || '章节';
          var content = firstTag(np.raw, 'content') || {};
          if (content.attrs.src) tocItems.push({ title: label, href: content.attrs.src });
        });
      }
    }

    var imageRefs = [], imageByPath = {};
    function registerImage(path, mime) {
      if (imageByPath[path]) return imageByPath[path];
      var ref = { id: imageRefs.length, path: path, mime: mime || guessMime(path), href: path };
      imageByPath[path] = ref;
      imageRefs.push(ref);
      return ref;
    }
    var rich = function (html, path) {
      return htmlToRichText(html, path, { archive: archive, images: imageRefs, byPath: imageByPath });
    };
    var chapters = [];
    function push(title, html, path, href) {
      var lines = rich(html, path).split('\n');
      lines = stripLeadingTitle(lines, title);
      var text = lines.join('\n').trim();
      if (!text && !String(title || '').trim()) return;
      chapters.push({
        title: String(title || '').trim() || ('第 ' + (chapters.length + 1) + ' 节'),
        text: text, href: href || path, index: chapters.length, path: path
      });
    }

    // 按 path 分组：calibre 常把 84 个章节塞进同一个 xhtml，靠 #2/#3 锚点区分
    var groups = {};
    tocItems.forEach(function (item) {
      var href = String(item.href || ''), hash = href.indexOf('#');
      var path = resolvePath(opfPath, hash < 0 ? href : href.slice(0, hash));
      if (!archive.has(path) || !/\.x?html?$/i.test(path)) return;
      (groups[path] || (groups[path] = [])).push({
        title: item.title, anchor: hash < 0 ? '' : href.slice(hash + 1), href: href
      });
    });
    for (var path in groups) {
      if (!Object.prototype.hasOwnProperty.call(groups, path)) continue;
      var group = groups[path];
      var html = await textOf(path);
      if (group.length > 1) {
        var anchors = group.map(function (g) { return g.anchor; });
        var parts = splitHtmlByAnchors(html, anchors);
        if (parts && parts.length === group.length) {
          group.forEach(function (g, i) { push(g.title, parts[i], path, g.href); });
          continue;
        }
      }
      push(group[0].title, html, path, group[0].href);
    }

    // 目录没覆盖到 spine（或只指向封面页）：按阅读顺序 + <h1>~<h6> 标题补齐。
    // 不能按「正文字符数」判断：短小 EPUB 会被误判为解析失败而重复生成章节。
    var spinePaths = spine.map(function (id) { return resolvePath(opfPath, manifest[id].href); });

    // 封面页：以前被 isCoverPath 过滤掉了，现在作为第一页保留（含插图占位符）。
    var coverPagePath = meta.cover && meta.cover.page;
    if (!coverPagePath) {
      for (var ci = 0; ci < Math.min(spinePaths.length, 3); ci++) {
        if (isCoverPath(spinePaths[ci]) && /\.x?html?$/i.test(spinePaths[ci])) {
          coverPagePath = spinePaths[ci]; break;
        }
      }
    }
    if (coverPagePath && archive.has(coverPagePath) &&
        !chapters.some(function (c) { return c.path === coverPagePath; })) {
      var coverHtml = await textOf(coverPagePath);
      var coverText = rich(coverHtml, coverPagePath).trim();
      if (!coverText && meta.cover && meta.cover.path && archive.has(meta.cover.path)) {
        coverText = imageMarker(registerImage(meta.cover.path, meta.cover.mime).id);
      }
      chapters.unshift({
        title: '封面', text: coverText, href: coverPagePath, path: coverPagePath, kind: 'cover'
      });
    } else if (!coverPagePath && meta.cover && meta.cover.path && archive.has(meta.cover.path)) {
      // 只有裸封面图片、没有封面 XHTML 的书，也合成一页
      chapters.unshift({
        title: '封面', text: imageMarker(registerImage(meta.cover.path, meta.cover.mime).id),
        href: meta.cover.href || meta.cover.path, path: meta.cover.path, kind: 'cover'
      });
    }

    var missing = spinePaths.filter(function (p) {
      return !isCoverPath(p) && !Object.prototype.hasOwnProperty.call(groups, p);
    });
    if (!chapters.length || missing.length > spinePaths.length / 2) {
      if (!chapters.length) chapters = [];
      for (var s = 0; s < spine.length; s++) {
        var spath = spinePaths[s];
        if (!archive.has(spath)) continue;
        if (chapters.some(function (c) { return c.path === spath; })) continue;
        var shtml = await textOf(spath);
        var segs = splitHtmlByHeadings(shtml);
        if (segs && segs.length) {
          segs.forEach(function (seg) { push(seg.title, seg.html, spath, manifest[spine[s]].href); });
        } else {
          var title = tagText(shtml, 'h1') || tagText(shtml, 'h2') || tagText(shtml, 'title') || meta.title;
          push(title, shtml, spath, manifest[spine[s]].href);
        }
      }
    }

    // 目录页：很多 EPUB 没有独立 nav/toc 文档，这里按最终章节表合成一页。
    var tocEntries = chapters.map(function (c, i) { return linkMarker(i) + (i + 1) + '. ' + c.title; });
    var tocAt = chapters.length && (chapters[0].kind === 'cover' || isCoverTitle(chapters[0].title)) ? 1 : 0;
    chapters.splice(tocAt, 0, {
      title: '目录', text: tocEntries.join('\n'), href: '', path: '', kind: 'toc', synthetic: true
    });

    var text = chapters.map(function (c) { return c.title + '\n' + c.text; }).join('\n\n');
    return {
      meta: meta, chapters: chapters, text: text, archive: archive, imageRefs: imageRefs,
      imageData: async function (id) {
        var ref = null;
        for (var i = 0; i < imageRefs.length; i++) {
          if (String(imageRefs[i].id) === String(id)) { ref = imageRefs[i]; break; }
        }
        if (!ref || !archive.has(ref.path)) return null;
        return { bytes: await archive.read(ref.path), mime: ref.mime, path: ref.path };
      }
    };
  }

  // ---------------------------------------------------------------- EPUB 写
  var CHAPTER_TPL = '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml">\n<head>\n' +
    '<title>{title}</title>\n<link href="../Styles/main.css" type="text/css" rel="stylesheet"/>\n' +
    '</head>\n<body>\n<h2 class="head">{title}</h2>\n{content}\n</body>\n</html>\n';

  function htmlFromText(text, imageWriter) {
    return String(text || '').split(/\r\n|\r|\n/).map(function (line) {
      var s = line.replace(/^[\s　]+|[\s　]+$/g, '');
      if (!s) return '';
      if (/^\uE000[\uE110-\uE119]+\uE001$/.test(s)) {
        return imageWriter ? imageWriter(s) : '';
      }
      return '<p>' + escapeXml(s) + '</p>';
    }).filter(Boolean).join('\n');
  }

  /**
   * @param {{title:string, author?:string, description?:string,
   *          cover?:{data:Uint8Array, mime:string}, chapters:Array<{title,text}>}} book
   * @returns {Uint8Array} epub 字节
   */
  function write(book) {
    var b = book || {};
    var title = b.title || '未命名';
    var author = b.author || '';
    var description = b.description || '';
    var cover = b.cover && (b.cover.data || b.cover.bytes) ? b.cover : null;
    var chapters = (b.chapters || []).filter(function (c) { return c && (c.text || c.title); });
    if (!chapters.length) {
      chapters = [{ title: '正文', text: String(b.text || '') }];
    }
    var entries = [];
    // ① mimetype 必须第一项且不压缩（EPUB 规范 / legado EpubWriter 一致）
    entries.push({ name: 'mimetype', data: 'application/epub+zip' });
    entries.push({ name: 'META-INF/container.xml', data:
      '<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n' +
      '\t<rootfiles>\n\t\t<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>\n' +
      '\t</rootfiles>\n</container>' });
    entries.push({ name: 'OEBPS/Styles/main.css', data:
      'body{font-family:serif;line-height:1.75;margin:2em}h2.head{text-align:center;margin:2em 0 1em}' +
      'p{text-indent:2em;margin:0 0 .5em}p.rb-illustration{text-align:center;text-indent:0;margin:1em 0}' +
      'p.rb-illustration img{max-width:100%;height:auto}' });

    var coverName = '';
    if (cover) {
      var mime = String(cover.mime || '').toLowerCase();
      var ext = /png/.test(mime) ? 'png' : /gif/.test(mime) ? 'gif' : /webp/.test(mime) ? 'webp' : /svg/.test(mime) ? 'svg' : 'jpg';
      coverName = 'Images/cover.' + ext;
      entries.push({ name: 'OEBPS/' + coverName, data: cover.data || cover.bytes });
      entries.push({ name: 'OEBPS/Text/cover.xhtml', data:
        '<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>封面</title></head>' +
        '<body><div style="text-align:center"><img src="../' + coverName + '" alt="封面"/></div></body></html>' });
    }

    var manifest = [], spine = [], navMap = [], navLi = [];
    manifest.push('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>');
    manifest.push('<item id="css" href="Styles/main.css" media-type="text/css"/>');
    manifest.push('<item id="nav" href="Text/nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>');
    if (cover) {
      manifest.push('<item id="cover-image" href="' + coverName + '" media-type="' + escapeXml(cover.mime || guessMime(coverName)) +
        '" properties="cover-image"/>');
      manifest.push('<item id="cover-page" href="Text/cover.xhtml" media-type="application/xhtml+xml"/>');
    }
    chapters.forEach(function (c, i) {
      var name = 'Text/chapter_' + (i + 1) + '.xhtml';
      var tpl = CHAPTER_TPL.replace(/\{title\}/g, escapeXml(c.title || ('第 ' + (i + 1) + ' 节')));
      var imageWriter = function (marker) {
        var ids = imageIds(marker);
        var id = ids[0];
        var img = c.images && (c.images[id] || c.images[Number(id)]);
        if (!img) return '';
        var data = img.data || img.bytes;
        if (!data) return '';
        var imime = img.mime || guessMime(img.path || '');
        var iext = /png/.test(imime) ? 'png' : /gif/.test(imime) ? 'gif' : /webp/.test(imime) ? 'webp' : /svg/.test(imime) ? 'svg' : 'jpg';
        var imageName = 'Images/ch' + (i + 1) + '_' + id + '.' + iext;
        entries.push({ name: 'OEBPS/' + imageName, data: data });
        manifest.push('<item id="ch' + i + 'img' + id + '" href="' + imageName + '" media-type="' + escapeXml(imime) + '"/>');
        return '<p class="rb-illustration"><img src="../' + imageName + '" alt="插图"/></p>';
      };
      entries.push({ name: 'OEBPS/' + name, data: tpl.replace('{content}', htmlFromText(c.text, imageWriter)) });
      manifest.push('<item id="ch' + i + '" href="' + name + '" media-type="application/xhtml+xml"/>');
      spine.push('<itemref idref="ch' + i + '"/>');
      var chTitle = escapeXml(c.title || ('第 ' + (i + 1) + ' 节'));
      navMap.push('<navPoint id="navPoint-' + (i + 1) + '" playOrder="' + (i + 1) + '">' +
        '<navLabel><text>' + chTitle + '</text></navLabel>' +
        '<content src="' + name + '"/></navPoint>');
      navLi.push('<li><a href="' + name + '">' + chTitle + '</a></li>');
    });

    var ncx = '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">\n<head>' +
      '<meta name="dtb:uid" content="duokan-book-id"/></head>\n' +
      '<docTitle><text>' + escapeXml(title) + '</text></docTitle>\n<navMap>\n' +
      navMap.join('\n') + '\n</navMap>\n</ncx>\n';
    entries.push({ name: 'OEBPS/toc.ncx', data: ncx });
    entries.push({ name: 'OEBPS/Text/nav.xhtml', data:
      '<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" ' +
      'xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目录</title></head><body>' +
      '<nav epub:type="toc"><h1>目录</h1><ol>' + navLi.join('\n') + '</ol></nav></body></html>' });

    var modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    var opf = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="duokan-book-id" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
      '<metadata>\n' +
      '<dc:title>' + escapeXml(title) + '</dc:title>\n' +
      '<dc:creator>' + escapeXml(author) + '</dc:creator>\n' +
      '<dc:description>' + escapeXml(description) + '</dc:description>\n' +
      '<dc:language>zh</dc:language>\n' +
      '<dc:identifier id="duokan-book-id">urn:uuid:readbook-modern-' + Date.now() + '</dc:identifier>\n' +
      '<dc:publisher>ReadBook Modern</dc:publisher>\n' +
      '<meta property="dcterms:modified">' + modified + '</meta>\n' +
      (cover ? '<meta name="cover" content="cover-image"/>\n<link rel="cover" href="cover-image"/>\n' : '') +
      '</metadata>\n<manifest>\n' + manifest.join('\n') + '\n</manifest>\n' +
      '<spine toc="ncx">\n' + spine.join('\n') + '\n</spine>\n' +
      (cover ? '<guide><reference type="cover" title="封面" href="Text/cover.xhtml"/></guide>\n' : '') +
      '</package>\n';
    entries.push({ name: 'OEBPS/content.opf', data: opf });

    return zip(entries);
  }

  return {
    unzip: unzip,
    zip: zip,
    createArchive: createArchive,
    read: read,
    write: write,
    crc32: crc32,
    htmlToText: htmlToText,
    htmlToRichText: htmlToRichText,
    imageMarker: imageMarker,
    imageIds: imageIds,
    linkMarker: linkMarker,
    linkIndex: linkIndex,
    splitHtmlByAnchors: splitHtmlByAnchors,
    tagAllNested: tagAllNested,
    stripImageMarkers: stripImageMarkers,
    escapeXml: escapeXml,
    unescapeXml: unescapeXml
  };
});
