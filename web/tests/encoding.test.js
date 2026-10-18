'use strict';
/**
 * encoding.test.js — 编码识别与解码
 * 样例字节由 Python 生成（tests/fixtures.json），因此这里是真·GBK / Big5 字节流。
 */
const test = require('node:test');
const assert = require('node:assert');
const Enc = require('../js/core/encoding.js');
const fx = require('./fixtures.json');

const u8 = (arr) => Uint8Array.from(arr);

test('GBK 文本被识别为 GB18030 并正确解码', () => {
  const bytes = u8(fx.gbk_bytes);
  const det = Enc.detect(bytes);
  assert.strictEqual(det.encoding, 'gb18030');
  assert.ok(det.confidence > 0.5, '置信度应大于 0.5，实际 ' + det.confidence);
  const dec = Enc.decode(bytes, 'auto');
  assert.strictEqual(dec.text, fx.gbk_text);
});

test('Big5 文本被识别为 Big5 并正确解码', () => {
  const bytes = u8(fx.big5_bytes);
  const det = Enc.detect(bytes);
  assert.strictEqual(det.encoding, 'big5');
  const dec = Enc.decode(bytes, 'auto');
  assert.strictEqual(dec.text, fx.big5_text);
});

test('UTF-8（无 BOM）被识别为 UTF-8', () => {
  const bytes = u8(fx.utf8_bytes);
  assert.strictEqual(Enc.detect(bytes).encoding, 'utf-8');
  assert.strictEqual(Enc.decode(bytes, 'auto').text, fx.utf8_text);
});

test('UTF-16 LE/BE（带 BOM）被识别并剥离 BOM', () => {
  const le = Enc.decode(u8(fx.utf16le_bytes), 'auto');
  assert.strictEqual(le.encoding, 'utf-16le');
  assert.strictEqual(le.text, fx.utf8_text);
  const be = Enc.decode(u8(fx.utf16be_bytes), 'auto');
  assert.strictEqual(be.encoding, 'utf-16be');
  assert.strictEqual(be.text, fx.utf8_text);
});

test('纯 ASCII 归为 UTF-8', () => {
  const det = Enc.detect(u8(fx.ascii_bytes));
  assert.strictEqual(det.encoding, 'utf-8');
  assert.ok(det.ascii);
});

test('强制按 GB18030 解码 Big5 字节会得到不同文本（说明识别不是摆设）', () => {
  const wrong = Enc.decode(u8(fx.big5_bytes), 'gb18030').text;
  assert.notStrictEqual(wrong, fx.big5_text);
});

test('空数据不崩溃', () => {
  const det = Enc.detect(new Uint8Array(0));
  assert.strictEqual(det.encoding, 'utf-8');
  assert.strictEqual(Enc.decode(new Uint8Array(0), 'auto').text, '');
});

test('label() 给出可读名称', () => {
  assert.strictEqual(Enc.label('gb18030'), 'GB18030 / GBK / GB2312');
  assert.strictEqual(Enc.label('big5'), 'Big5');
});
