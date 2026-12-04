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

  /** @returns {Promise<Object<string,Uint8Array>>} */
  async function unzip(input) {
    var data = input instanceof Uint8Array ? input : new Uint8Array(input);
    var eocd = findEocd(data);
    if (eocd < 0) throw new Error('不是有效的 EPUB/ZIP 文件（找不到 EOCD）');
    var count = le16(data, eocd + 10);
    var cdOffset = le32(data, eocd + 16);
    var files = {};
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
      var lFnLen = le16(data, localOff + 26);
      var lExLen = le16(data, localOff + 28);
      var dataStart = localOff + 30 + lFnLen + lExLen;
      files[name] = await inflateMethod(method, data.subarray(dataStart, dataStart + compSize));
      p += 46 + fnLen + exLen + cmLen;
    }
    return files;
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

  // ---------------------------------------------------------------- EPUB 读
  /**
   * @param {Uint8Array|ArrayBuffer} bytes
   * @returns {Promise<{meta,chapters,text}>}
   */
  async function read(bytes) {
    var files = await unzip(bytes);
    var container = str(files['META-INF/container.xml'] || '');
    var opfPath = (firstTag(container, 'rootfile') || {}).attrs['full-path'] || 'OEBPS/content.opf';
    var opf = str(files[opfPath] || '');
    if (!opf) throw new Error('EPUB 缺少 OPF 文件: ' + opfPath);

    var meta = {
      title: tagText(opf, 'dc:title') || tagText(opf, 'title'),
      author: tagText(opf, 'dc:creator') || tagText(opf, 'creator'),
      language: tagText(opf, 'dc:language'),
      opfPath: opfPath
    };

    // manifest: id → {href, mediaType}
    var manifest = {};
    tagAll(opf, 'item').forEach(function (it) {
      if (it.attrs.id) manifest[it.attrs.id] = it.attrs;
    });
    // spine 阅读顺序
    var spine = tagAll(opf, 'itemref').map(function (r) { return r.attrs.idref; }).filter(Boolean);

    // 目录：优先 NCX / nav，失败回退 spine
    var tocItems = [];
    var ncxId = (firstTag(opf, 'spine') || {}).attrs.toc;
    var ncxHref = (manifest[ncxId] || {}).href || 'toc.ncx';
    var ncxPath = resolvePath(opfPath, ncxHref);
    var navPath = null;
    Object.keys(manifest).forEach(function (id) {
      if ((manifest[id].properties || '').indexOf('nav') >= 0) navPath = resolvePath(opfPath, manifest[id].href);
    });
    if (files[navPath]) {
      var nav = str(files[navPath]);
      tagAll(nav, 'a').forEach(function (a) {
        var href = a.attrs.href || '';
        if (/^#/.test(href)) return;
        tocItems.push({ title: a.text || '章节', href: href });
      });
    } else if (files[ncxPath]) {
      var ncx = str(files[ncxPath]);
      tagAll(ncx, 'navPoint').forEach(function (np) {
        var label = tagText(np.raw, 'text') || '章节';
        var content = firstTag(np.raw, 'content') || {};
        var href = content.attrs.src || '';
        if (href) tocItems.push({ title: label, href: href });
      });
    }
    if (!tocItems.length) {
      spine.forEach(function (id) {
        var href = (manifest[id] || {}).href;
        if (href && /\.x?html?$/i.test(href)) tocItems.push({ title: '', href: href });
      });
    }

    // 逐章读取正文
    var chapters = [];
    var used = {};
    tocItems.forEach(function (item, i) {
      var href = String(item.href || '').split('#')[0];
      var path = resolvePath(opfPath, href);
      if (!files[path] || used[path]) return;
      used[path] = 1;
      var html = str(files[path]);
      var title = item.title;
      if (!title) {
        var t = tagText(html, 'h1') || tagText(html, 'h2') || tagText(html, 'title');
        title = t || ('第 ' + (i + 1) + ' 节');
      }
      var text = htmlToText(html);
      // 若目录标题已在正文首行，去掉重复行
      var lines = text.split('\n');
      if (lines.length && lines[0].trim() === title.trim()) lines.shift();
      chapters.push({ title: title.trim(), text: lines.join('\n').trim(), href: href, index: i });
    });

    // 目录没覆盖到 spine 中的章节时补齐
    if (!chapters.length) {
      spine.forEach(function (id, i) {
        var item = manifest[id];
        if (!item || !/\.x?html?$/i.test(item.href || '')) return;
        var path = resolvePath(opfPath, item.href);
        if (!files[path]) return;
        var html = str(files[path]);
        var title = tagText(html, 'h1') || tagText(html, 'h2') || tagText(html, 'title') || ('第 ' + (i + 1) + ' 节');
        chapters.push({ title: title.trim(), text: htmlToText(html).trim(), href: item.href, index: i });
      });
    }

    var text = chapters.map(function (c) {
      return c.title + '\n' + c.text;
    }).join('\n\n');
    return { meta: meta, chapters: chapters, text: text };
  }

  // ---------------------------------------------------------------- EPUB 写
  var CHAPTER_TPL = '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml">\n<head>\n' +
    '<title>{title}</title>\n<link href="../Styles/main.css" type="text/css" rel="stylesheet"/>\n' +
    '</head>\n<body>\n<h2 class="head">{title}</h2>\n{content}\n</body>\n</html>\n';

  function htmlFromText(text) {
    return String(text || '').split(/\r\n|\r|\n/).map(function (line) {
      var s = line.replace(/^[\s　]+|[\s　]+$/g, '');
      if (!s) return '';
      return '<p>' + escapeXml(s) + '</p>';
    }).filter(Boolean).join('\n');
  }

  /**
   * @param {{title:string, author?:string, chapters:Array<{title,text}>}} book
   * @returns {Uint8Array} epub 字节
   */
  function write(book) {
    var b = book || {};
    var title = b.title || '未命名';
    var author = b.author || '';
    var chapters = (b.chapters || []).filter(function (c) { return c && (c.text || c.title); });
    if (!chapters.length) {
      chapters = [{ title: '正文', text: String(b.text || '') }];
    }
    var entries = [];
    // ① mimetype 必须第一项且不压缩（与 legado EpubWriter.writeMimeType 一致）
    entries.push({ name: 'mimetype', data: 'application/epub+zip' });
    entries.push({ name: 'META-INF/container.xml', data:
      '<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n' +
      '\t<rootfiles>\n\t\t<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>\n' +
      '\t</rootfiles>\n</container>' });
    entries.push({ name: 'OEBPS/Styles/main.css', data:
      'body{font-family:serif;line-height:1.75;margin:2em}h2.head{text-align:center;margin:2em 0 1em}p{text-indent:2em;margin:0 0 .5em}' });

    var manifest = [], spine = [], navMap = [];
    manifest.push('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>');
    manifest.push('<item id="css" href="Styles/main.css" media-type="text/css"/>');
    chapters.forEach(function (c, i) {
      var name = 'Text/chapter_' + (i + 1) + '.xhtml';
      var tpl = CHAPTER_TPL.replace(/\{title\}/g, escapeXml(c.title || ('第 ' + (i + 1) + ' 节')));
      entries.push({ name: 'OEBPS/' + name, data: tpl.replace('{content}', htmlFromText(c.text)) });
      manifest.push('<item id="ch' + i + '" href="' + name + '" media-type="application/xhtml+xml"/>');
      spine.push('<itemref idref="ch' + i + '"/>');
      navMap.push('<navPoint id="navPoint-' + (i + 1) + '" playOrder="' + (i + 1) + '">' +
        '<navLabel><text>' + escapeXml(c.title || ('第 ' + (i + 1) + ' 节')) + '</text></navLabel>' +
        '<content src="' + name + '"/></navPoint>');
    });

    var ncx = '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">\n<head>' +
      '<meta name="dtb:uid" content="duokan-book-id"/></head>\n' +
      '<docTitle><text>' + escapeXml(title) + '</text></docTitle>\n<navMap>\n' +
      navMap.join('\n') + '\n</navMap>\n</ncx>\n';
    entries.push({ name: 'OEBPS/toc.ncx', data: ncx });

    var opf = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="duokan-book-id">\n' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
      '<dc:title>' + escapeXml(title) + '</dc:title>\n' +
      '<dc:creator>' + escapeXml(author) + '</dc:creator>\n' +
      '<dc:language>zh</dc:language>\n' +
      '<dc:identifier id="duokan-book-id">urn:uuid:readbook-modern</dc:identifier>\n' +
      '<dc:publisher>ReadBook Modern</dc:publisher>\n' +
      '</metadata>\n<manifest>\n' + manifest.join('\n') + '\n</manifest>\n' +
      '<spine toc="ncx">\n' + spine.join('\n') + '\n</spine>\n</package>\n';
    entries.push({ name: 'OEBPS/content.opf', data: opf });

    return zip(entries);
  }

  return {
    unzip: unzip,
    zip: zip,
    read: read,
    write: write,
    crc32: crc32,
    htmlToText: htmlToText,
    escapeXml: escapeXml,
    unescapeXml: unescapeXml
  };
});
