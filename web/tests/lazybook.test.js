'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const LazyBook = require('../js/core/lazybook.js');
const Chapters = require('../js/core/chapters.js');
const Enc = require('../js/core/encoding.js');

function fakeFile(text, name, encoding) {
  const payload = typeof text === 'string' ? Enc.encode(text, encoding || 'utf-8') : text;
  const blob = new Blob([payload]);
  blob.name = name || 'sample.txt';
  blob.lastModified = 12345;
  return blob;
}

function chapterText(n, lines) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    out.push('第' + i + '章 测试标题');
    for (let j = 0; j < lines; j++) out.push('　　这是第' + i + '章第' + j + '段正文。');
  }
  return out.join('\n');
}

test('规则模式：按字节偏移建目录，首章标题与章数正确', async () => {
  const f = fakeFile(chapterText(12, 8), 'novel.txt');
  const book = await LazyBook.open(f, {
    encoding: 'utf-8', chunkBytes: 300,
    titleDetect: { enabled: true, mode: 'auto', sets: Chapters.DEFAULT_RULESETS, activeSet: 'legado-default' }
  });
  assert.equal(book.chapters.length, 12);
  assert.equal(book.chapters[0].title, '第1章 测试标题');
  assert.equal(book.chapters[0].start, 0);
  assert.ok(book.chapters.every((c, i) => c.index === i && c.end === (book.chapters[i + 1] || { start: f.size }).start));
  for (let i = 1; i < book.chapters.length; i++) assert.ok(book.chapters[i].start > book.chapters[i - 1].start);
});

test('定长模式：未开标题识别时按完整行分块，不切在汉字中间', async () => {
  const f = fakeFile(chapterText(6, 40), 'plain.txt');
  const book = await LazyBook.open(f, { encoding: 'utf-8', chunkBytes: 700, titleDetect: { enabled: false } });
  assert.ok(book.chapters.length >= 5);
  assert.equal(book.chapters[0].title, '第 1 节');
  for (const c of book.chapters.slice(1)) {
    const bytes = new Uint8Array(await f.slice(c.start, c.start + 6).arrayBuffer());
    assert.notEqual(new TextDecoder('utf-8').decode(bytes)[0], '\ufffd');
  }
});

test('按需读章：只读目标字节区间，缓存窗口不超过 3 章', async () => {
  const f = fakeFile(chapterText(12, 12), 'cache.txt');
  const book = await LazyBook.open(f, {
    encoding: 'utf-8', chunkBytes: 400,
    titleDetect: { enabled: true, mode: 'auto', sets: Chapters.DEFAULT_RULESETS, activeSet: 'legado-default' }
  });
  const ranges = [];
  const originalSlice = f.slice.bind(f);
  f.slice = (a, b) => { ranges.push([a, b]); return originalSlice(a, b); };
  const d = await LazyBook.load(book, 5, { docOptions: { typography: { enabled: false } } });
  assert.ok(d.text.startsWith('第6章 测试标题'));
  assert.ok(ranges.length >= 1 && ranges[0][0] === book.chapters[5].start && ranges[0][1] === book.chapters[5].end);
  const same = await LazyBook.load(book, 5, {});
  assert.equal(same, d);
  for (let i = 0; i < 6; i++) await LazyBook.load(book, i, { docOptions: { typography: { enabled: false } } });
  assert.ok(book.cache.size <= 3);
});

test('locate / globalRatio 与章节字节区间一致', async () => {
  const f = fakeFile(chapterText(10, 10), 'seek.txt');
  const book = await LazyBook.open(f, { encoding: 'utf-8', chunkBytes: 600, titleDetect: { enabled: false } });
  const mid = (book.chapters[3].start + book.chapters[3].end) / 2;
  const loc = LazyBook.locate(book, mid / f.size);
  assert.equal(loc.index, 3);
  assert.ok(Math.abs(loc.ratio - 0.5) < 0.05);
  assert.ok(Math.abs(LazyBook.globalRatio(book, loc.index, loc.ratio) - mid / f.size) < 0.01);
});

test('行映射支持 UTF-8 / GB18030 / UTF-16LE，字节偏移落在行首', () => {
  const text = '第一章 开头\n正文内容\n\n第二章 后续\n';
  for (const enc of ['utf-8', 'gb18030', 'utf-16le']) {
    const bytes = Enc.encode(text, enc);
    const maps = LazyBook.lineMaps(bytes, text, enc, 0);
    assert.ok(maps, 'lineMaps ' + enc);
    assert.equal(maps.chars.length, maps.bytes.length);
    for (let i = 0; i < maps.chars.length; i++) {
      const decoded = Enc.decode(bytes.subarray(maps.bytes[i]), enc).text;
      assert.equal(decoded.slice(0, text.slice(maps.chars[i]).length), text.slice(maps.chars[i]), enc + ' line ' + i);
    }
  }
});
