'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Epub = require('../js/core/epub.js');

test('CRC32 已知向量', () => {
  assert.equal(Epub.crc32(Buffer.from('123456789')), 0xCBF43926);
});

test('ZIP 往返：store 模式读写一致', async () => {
  const entries = [
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'a.txt', data: 'hello 世界' },
    { name: 'dir/b.txt', data: 'second file' }
  ];
  const zipped = Epub.zip(entries);
  const out = await Epub.unzip(zipped);
  assert.deepEqual(Object.keys(out).sort(), ['a.txt', 'dir/b.txt', 'mimetype']);
  assert.equal(new TextDecoder().decode(out['a.txt']), 'hello 世界');
  assert.equal(new TextDecoder().decode(out['dir/b.txt']), 'second file');
});

test('EPUB 写出首项是 mimetype 且不压缩', () => {
  const bytes = Epub.write({
    title: '测试书', author: '作者',
    chapters: [{ title: '第一章', text: '正文内容一段。\n第二段内容。' }]
  });
  const dec = new TextDecoder();
  assert.equal(dec.decode(bytes.subarray(38, 58)), 'application/epub+zip');
  assert.equal(bytes[8], 0); // 压缩方法 = 0 (STORE)
  const s = dec.decode(bytes);
  assert.ok(s.includes('OEBPS/content.opf'));
  assert.ok(s.includes('OEBPS/toc.ncx'));
  assert.ok(s.includes('<dc:title>测试书</dc:title>'));
});

test('EPUB 往返：读回标题、作者、章节正文', async () => {
  const book = {
    title: '往返测试', author: '张三',
    chapters: [
      { title: '第一章 开始', text: '这是第一段的正文。\n这是第二段的正文。' },
      { title: '第二章 结束', text: '尾章内容。' }
    ]
  };
  const bytes = Epub.write(book);
  const parsed = await Epub.read(bytes);
  assert.equal(parsed.meta.title, '往返测试');
  assert.equal(parsed.meta.author, '张三');
  assert.equal(parsed.chapters.length, 2);
  assert.ok(parsed.chapters[0].title.includes('第一章'));
  assert.ok(parsed.chapters[0].text.includes('这是第一段的正文'));
  assert.ok(parsed.chapters[1].text.includes('尾章内容'));
  assert.ok(parsed.text.includes('第一章 开始'));
});

test('htmlToText 去除标签、实体解码、按段落换行', () => {
  const html = '<html><head><title>x</title></head><body><h1>标题</h1><p>第一段&nbsp;内容</p><p>第二段 &amp; 更多</p></body></html>';
  const text = Epub.htmlToText(html);
  assert.ok(text.includes('标题'));
  assert.ok(text.includes('第一段 内容'));
  assert.ok(text.includes('第二段 & 更多'));
  assert.ok(!text.includes('<p>'));
});

test('XML 转义/反转义', () => {
  assert.equal(Epub.escapeXml('a&b<c>"d"'), 'a&amp;b&lt;c&gt;&quot;d&quot;');
  assert.equal(Epub.unescapeXml('a&amp;b&lt;c&gt;&quot;d&quot;'), 'a&b<c>"d"');
});

test('非 ZIP 数据抛出可读错误', async () => {
  await assert.rejects(() => Epub.read(new Uint8Array([1, 2, 3, 4])), /EOCD/);
});

test('EPUB 写出/读回封面、作者与简介', async () => {
  const cover = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const bytes = Epub.write({
    title: '封面测试', author: '某作者', description: '这是简介。',
    cover: { data: cover, mime: 'image/jpeg' },
    chapters: [{ title: '第一章', text: '正文。' }]
  });
  const book = await Epub.read(bytes);
  assert.equal(book.meta.title, '封面测试');
  assert.equal(book.meta.author, '某作者');
  assert.equal(book.meta.description, '这是简介。');
  assert.ok(book.meta.cover);
  assert.equal(book.meta.cover.mime, 'image/jpeg');
  assert.deepEqual(Array.from(book.meta.cover.bytes), Array.from(cover));
  assert.equal(book.chapters.length, 1); // 封面页不进正文
});

test('NCX 嵌套 navPoint（卷 → 章）全部解析，EPUB2 meta cover 可识别', async () => {
  const opf = `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>嵌套目录</dc:title><dc:identifier id="uid">id</dc:identifier>
  <meta name="cover" content="cover.jpg"/>
</metadata>
<manifest>
  <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
  <item id="cover.jpg" href="Images/cover.jpg" media-type="image/jpeg"/>
  <item id="c1" href="Text/c1.xhtml" media-type="application/xhtml+xml"/>
  <item id="c2" href="Text/c2.xhtml" media-type="application/xhtml+xml"/>
</manifest>
<spine toc="ncx"><itemref idref="c1"/><itemref idref="c2"/></spine></package>`;
  const ncx = `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>
  <navPoint id="v" playOrder="1"><navLabel><text>第一卷</text></navLabel><content src="Text/c1.xhtml"/>
    <navPoint id="n1" playOrder="2"><navLabel><text>第1章 甲</text></navLabel><content src="Text/c1.xhtml"/></navPoint>
  </navPoint>
  <navPoint id="n2" playOrder="3"><navLabel><text>第2章 乙</text></navLabel><content src="Text/c2.xhtml"/></navPoint>
</navMap></ncx>`;
  const entries = [
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>' },
    { name: 'OEBPS/content.opf', data: opf },
    { name: 'OEBPS/toc.ncx', data: ncx },
    { name: 'OEBPS/Images/cover.jpg', data: new Uint8Array([1, 2, 3]) },
    { name: 'OEBPS/Text/c1.xhtml', data: '<html><body><h2>第1章 甲</h2><p>甲正文。</p></body></html>' },
    { name: 'OEBPS/Text/c2.xhtml', data: '<html><body><h2>第2章 乙</h2><p>乙正文。</p></body></html>' }
  ];
  const book = await Epub.read(Epub.zip(entries));
  assert.ok(book.meta.cover, '应识别 meta name=cover');
  assert.equal(book.meta.cover.bytes.length, 3);
  assert.equal(book.chapters.length, 2);
  assert.deepEqual(book.chapters.map(c => c.title), ['第一卷', '第2章 乙']);
  assert.ok(book.chapters[0].text.includes('甲正文'));
  assert.ok(!book.chapters[1].text.includes('第2章'), '目录标题应从正文首行移除');
});

test('图片占位符：编码/解析/去除保持字符偏移稳定', () => {
  const m = Epub.imageMarker(12);
  assert.equal(m.length, 4);
  assert.deepEqual(Epub.imageIds('前' + m + '后' + Epub.imageMarker(3)), ['12', '3']);
  assert.equal(Epub.stripImageMarkers('前' + m + '后'), '前后');
});

test('章节 XHTML 中的 img 转为图片索引与占位符', () => {
  const archive = Epub.createArchive(Epub.zip([
    { name: 'OEBPS/Images/pic.png', data: new Uint8Array([1, 2, 3]) }
  ]));
  const ctx = { archive, images: [], byPath: {} };
  const text = Epub.htmlToRichText('<p>正文</p><p><img src="../Images/pic.png"/></p><p>结束</p>', 'OEBPS/Text/c1.xhtml', ctx);
  assert.equal(ctx.images.length, 1);
  assert.equal(ctx.images[0].path, 'OEBPS/Images/pic.png');
  assert.deepEqual(Epub.imageIds(text), ['0']);
  assert.ok(text.includes('正文') && text.includes('结束'));
});

test('导出 EPUB：每章独立 xhtml、nav.xhtml 与章节内插图', async () => {
  const bytes = Epub.write({
    title: '分章测试', author: '',
    chapters: [
      { title: '第一章', text: '甲正文。', images: {} },
      {
        title: '第二章', text: '乙正文。\n' + Epub.imageMarker(7) + '\n图后。',
        images: { 7: { data: new Uint8Array([9, 8, 7]), mime: 'image/png' } }
      }
    ]
  });
  const archive = Epub.createArchive(bytes);
  const names = archive.names();
  assert.ok(names.includes('OEBPS/Text/chapter_1.xhtml'));
  assert.ok(names.includes('OEBPS/Text/chapter_2.xhtml'));
  assert.ok(names.includes('OEBPS/Text/nav.xhtml'));
  assert.ok(names.includes('OEBPS/Images/ch2_7.png'));
  const opf = await archive.text('OEBPS/content.opf');
  assert.ok(opf.includes('version="3.0"'));
  assert.ok(opf.includes('properties="nav"'));
  const nav = await archive.text('OEBPS/Text/nav.xhtml');
  assert.ok(nav.includes('第一章') && nav.includes('第二章'));
  const ch2 = await archive.text('OEBPS/Text/chapter_2.xhtml');
  assert.ok(ch2.includes('<img src="../Images/ch2_7.png"'));
  assert.ok(!ch2.includes(Epub.imageMarker(7)));
  const parsed = await Epub.read(bytes);
  assert.equal(parsed.chapters.length, 2);
  assert.deepEqual(parsed.imageRefs.map((r) => r.path), ['OEBPS/Images/ch2_7.png']);
  assert.deepEqual(Array.from((await parsed.imageData('7')).bytes), [9, 8, 7]);
});

test('同一 xhtml 内多个 #锚点目录项切成多个章节', async () => {
  const body = '<html><body>' +
    '<h2 id="1">第1章</h2><p>甲。</p>' +
    '<h2 id="2">第2章</h2><p>乙。</p>' +
    '<h2 id="3">第3章</h2><p>丙。</p></body></html>';
  const xml = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="u">' +
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>锚点</dc:title><dc:identifier id="u">u</dc:identifier></metadata>' +
    '<manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' +
    '<item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest>' +
    '<spine toc="ncx"><itemref idref="c"/></spine></package>';
  const ncx = '<?xml version="1.0"?><ncx><navMap>' +
    [1, 2, 3].map((n) => '<navPoint id="n' + n + '"><navLabel><text>第' + n + '章</text></navLabel>' +
      '<content src="c.xhtml' + (n === 1 ? '' : '#' + n) + '"/></navPoint>').join('') +
    '</navMap></ncx>';
  const book = await Epub.read(Epub.zip([
    { name: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>' },
    { name: 'content.opf', data: xml }, { name: 'toc.ncx', data: ncx }, { name: 'c.xhtml', data: body }
  ]));
  assert.equal(book.chapters.length, 3);
  assert.deepEqual(book.chapters.map((c) => c.title), ['第1章', '第2章', '第3章']);
  assert.ok(book.chapters[1].text.includes('乙'));
  assert.ok(!book.chapters[1].text.includes('甲'));
});
