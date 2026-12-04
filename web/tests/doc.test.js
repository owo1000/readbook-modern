'use strict';
/**
 * doc.test.js — 文档模型、行索引、智能去硬回车、字节偏移换算
 */
const test = require('node:test');
const assert = require('node:assert');
const Doc = require('../js/core/doc.js');
const Chapters = require('../js/core/chapters.js');
const fx = require('./fixtures.json');

test('normalize：统一换行、去 BOM、Tab 展开', () => {
  assert.strictEqual(Doc.normalize('a\r\nb\rc'), 'a\nb\nc');
  assert.strictEqual(Doc.normalize('\ufeffabc'), 'abc');
  assert.strictEqual(Doc.normalize('a\tb'), 'a    b');
});

test('splitLines：行首偏移正确（含空行）', () => {
  const r = Doc.splitLines('ab\n\ncde');
  assert.deepStrictEqual(r.lines, ['ab', '', 'cde']);
  assert.deepStrictEqual(r.starts, [0, 3, 4]);
});

test('lineAtChar 二分定位行号', () => {
  const model = Doc.create({ text: 'line1\nline2\nline3' });
  assert.strictEqual(Doc.lineAtChar(model, 0), 0);
  assert.strictEqual(Doc.lineAtChar(model, 5), 0);
  assert.strictEqual(Doc.lineAtChar(model, 6), 1);
  assert.strictEqual(Doc.lineAtChar(model, 12), 2);
});

test('ratioAtChar / charAtRatio 互为逆（近似）', () => {
  const model = Doc.create({ text: 'x'.repeat(100) });
  const c = Doc.charAtRatio(model, 0.42);
  assert.ok(Math.abs(Doc.ratioAtChar(model, c) - 0.42) < 0.01);
});

test('智能去硬回车：定宽硬换行的段落被合并，句末标点不合并', () => {
  const lines = [
    '这是第一段的内容它从行首开始一直写到接近右侧还没有结束',
    '这一行是上一行的延续内容。',
    '　　这是新段落有缩进所以不应该被合并到上一行去。',
    '这是第三段的内容同样写满了整行还需要继续写一点点',
    '这里是它的延续。'
  ];
  const merged = Doc.smartJoin(lines, { tolerance: 8 });
  assert.strictEqual(merged.length, lines.length - 2, '应合并 2 处，实际 ' + JSON.stringify(merged));
  assert.strictEqual(merged[0], lines[0] + lines[1]);
  assert.strictEqual(merged[2], lines[3] + lines[4]);
  assert.strictEqual(merged[1], lines[2], '缩进且句号结尾的段落保持原样');
});

test('智能去硬回车：行长过短时整体不处理（避免破坏正常排版）', () => {
  const lines = ['第一行', '第二行', '第三行'];
  assert.deepStrictEqual(Doc.smartJoin(lines, { tolerance: 6 }), lines);
});

test('contextOf 取非空行作为上下文', () => {
  const model = Doc.create({ text: '\n\n　　' + '标题行内容'.repeat(6) + '\n正文' });
  const ctx = Doc.contextOf(model, 0, 8);
  assert.strictEqual(ctx.length, 9); // 8 字 + 省略号
  assert.ok(ctx.endsWith('…'));
});

test('GBK 字节模型：byteToChar 把旧版 Address 偏移换算成字符偏移', () => {
  const model = Doc.create({ bytes: Uint8Array.from(fx.gbk_bytes), encoding: 'auto' });
  assert.strictEqual(model.encoding, 'gb18030');
  const half = Doc.byteToChar(model, 50);
  assert.ok(half > 20 && half < 60, '字符偏移应在 20..60 之间，实际 ' + half);
  assert.strictEqual(Doc.byteToChar(model, 0), 0);
});

test('GBK 字节模型：charToByte 反算（近似）', () => {
  const model = Doc.create({ bytes: Uint8Array.from(fx.gbk_bytes), encoding: 'auto' });
  const byte = Doc.charToByte(model, Math.floor(model.totalChars / 2));
  assert.ok(byte > 0 && byte <= fx.gbk_bytes.length);
});

test('stats 统计行数与字数', () => {
  const model = Doc.create({ text: 'ab\ncd\n\n ef ' });
  const st = Doc.stats(model);
  assert.strictEqual(st.lines, 4);
  assert.strictEqual(st.chars, 2 + 2 + 0 + 2);
});

const SEG_SAMPLE = [
  '　　第一章 楔子',
  '　　这是一段被定宽硬换行切断的正文内容前半句还没有结束所以到了这里',
  '下一行继续把这句话讲完并且以句号作为收尾标点结束段落吧啊',
  '　　第二章 启程',
  '　　第二章的正文内容独立成段并且以句号结束。'
].join('\n');

test('智能标题识别可单独开启：有目录但不改正文', () => {
  const m = Doc.create({
    text: SEG_SAMPLE, encoding: 'utf-8',
    smartSegment: { enabled: false },
    titleDetect: { enabled: true, mode: 'auto', sets: Chapters.DEFAULT_RULESETS }
  });
  assert.ok(m.chapters.length >= 1, JSON.stringify(m.chapters));
  assert.strictEqual(m.text, SEG_SAMPLE);
  assert.strictEqual(m.smartSegmentation, null);
});

test('智能分段可单独开启：正文被重排但没有章节目录', () => {
  const m = Doc.create({
    text: SEG_SAMPLE, encoding: 'utf-8',
    smartSegment: { enabled: true, tolerance: 8 },
    titleDetect: { enabled: false }
  });
  assert.ok(m.smartSegmentation && m.smartSegmentation.resegmented);
  assert.notStrictEqual(m.text, SEG_SAMPLE);
  assert.deepStrictEqual(m.chapters, []);
});

test('两个开关都关闭时正文保持原样', () => {
  const m = Doc.create({ text: SEG_SAMPLE, encoding: 'utf-8' });
  assert.strictEqual(m.text, SEG_SAMPLE);
  assert.deepStrictEqual(m.chapters, []);
});

test('标题识别与智能分段同时开启时标题行不被切碎', () => {
  const m = Doc.create({
    text: SEG_SAMPLE, encoding: 'utf-8',
    smartSegment: { enabled: true, tolerance: 8 },
    titleDetect: { enabled: true, mode: 'auto', sets: Chapters.DEFAULT_RULESETS }
  });
  assert.ok(m.chapters.length >= 2, JSON.stringify(m.chapters));
  assert.ok(m.chapters.some(c => c.title.includes('第一章')));
  assert.ok(m.chapters.some(c => c.title.includes('第二章')));
  m.chapters.forEach(c => {
    assert.ok(c.ratio >= 0 && c.ratio <= 1);
    assert.ok(c.start <= m.text.length);
  });
});
