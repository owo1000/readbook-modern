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
