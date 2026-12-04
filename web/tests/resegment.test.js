'use strict';
const test = require('node:test');
const assert = require('node:assert');
const RS = require('../js/core/resegment.js');

test('问说提示语后切段', () => {
  const out = RS.reSegment('他问道。你怎么看？我答道。还行吧。', '');
  assert.ok(out.includes('\n'), JSON.stringify(out));
});

test('引号内列举合并： “锅”、“碗” → “锅、碗”', () => {
  const out = RS.reSegment('他买了“锅”、“碗”和“盆”。', '');
  assert.ok(out.includes('“锅、碗”'), JSON.stringify(out));
});

test('引号与句末标点间补换行', () => {
  const out = RS.reSegment('他说“你好”。然后走了。', '');
  assert.ok(out.includes('”。\n'), JSON.stringify(out));
});

test('去段落内空格、空行规整', () => {
  const out = RS.reSegment('  第一段  文字  　内容 \n\n 第二段 文字 ', '');
  assert.ok(!/\u3000/.test(out), JSON.stringify(out));
  assert.ok(out.includes('第一段文字内容'), JSON.stringify(out));
});

test('保留显式分段边界', () => {
  const out = RS.reSegment('第一段有句号。\n第二段有句号。', '');
  const lines = out.split('\n').filter(Boolean);
  assert.ok(lines.length >= 2, JSON.stringify(out));
});

test('makeDict 找出引号内重复词', () => {
  const dict = RS.makeDict('他说“锅和碗”，又说“锅和瓢”。');
  assert.ok(Array.isArray(dict));
});

test('空文本安全', () => {
  assert.equal(RS.reSegment('', ''), '');
});

test('smartSegment 把硬换行规则合并进 legado 智能分段', () => {
  const line = '　　这是一段被定宽硬换行切断的正文内容前半句还没有结束所以到了这里';
  const text = [line, '下一行继续把这句话讲完并且以句号作为收尾标点结束段落吧啊', '', '　　下一段是另一个完整的段落。'].join('\n');
  const out = RS.smartSegment(text, { tolerance: 8 });
  assert.ok(out.info.hardJoined >= 1, JSON.stringify(out.info));
  assert.ok(out.text.includes('下一行继续把这句话讲完'));
  assert.ok(out.text.length > 0);
});

test('smartSegment 可关闭硬换行合并', () => {
  const line = '　　这是一段被定宽硬换行切断的正文内容前半句还没有结束所以到了这里';
  const text = [line, '下一行继续把这句话讲完并且以句号作为收尾标点结束段落吧啊'].join('\n');
  const out = RS.smartSegment(text, { tolerance: 8, mergeHardWrapped: false });
  assert.equal(out.info.hardJoined, 0);
});
