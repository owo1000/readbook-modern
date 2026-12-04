'use strict';
/**
 * theme.test.js — 与原版 Project 方案串互通
 */
const test = require('node:test');
const assert = require('node:assert');
const Theme = require('../js/core/theme.js');
const recovered = require('../js/data/themes.js');

const FEIYANG = '飞扬 宋体 65535 8388608 16711680 1 -12 4 33 33 0 1 -16 5 33 33 0 1 -20 9 33 33 0 1 -29 12 28 28 0 1 -48 16 29 29 0 0 400 0 0 0';

test('recovered 出厂方案数量为 21（20 套内置 + 配置样本第 21 套）', () => {
  assert.strictEqual(recovered.length, 21);
});

test('解析 Project 串：名称、字体、三个颜色', () => {
  const t = Theme.parse(FEIYANG);
  assert.strictEqual(t.name, '飞扬');
  assert.strictEqual(t.font, '宋体');
  // COLORREF 是 BGR：65535=0x00FFFF → #ffff00；8388608=0x800000 → #000080；16711680=0xFF0000 → #0000ff
  assert.strictEqual(t.text, '#ffff00');
  assert.strictEqual(t.background, '#000080');
  assert.strictEqual(t.rule, '#0000ff');
});

test('解析出 5 档字号（GDI 负高度取绝对值）', () => {
  const t = Theme.parse(FEIYANG);
  assert.strictEqual(t.levels.length, 5);
  assert.deepStrictEqual(t.levels.map((l) => l.size), [12, 16, 20, 29, 48]);
  assert.deepStrictEqual(t.levels.map((l) => l.bold), [1, 1, 1, 1, 1]);
});

test('38 个整数被完整保留', () => {
  const t = Theme.parse(FEIYANG);
  assert.strictEqual(t.rawNums.length, 38);
  assert.deepStrictEqual(t.rawNums.slice(0, 3), [65535, 8388608, 16711680]);
});

test('序列化可无损回写为原串（导入→导出往返一致）', () => {
  const t = Theme.parse(FEIYANG);
  assert.strictEqual(Theme.serialize(t), FEIYANG);
});

test('全部 21 套出厂方案都能解析并无损回写', () => {
  recovered.forEach((line) => {
    const t = Theme.parse(line);
    assert.ok(t, '解析失败: ' + line);
    assert.strictEqual(Theme.serialize(t), line.trim(), '回写不一致: ' + t.name);
  });
});

test('BGR 与 CSS 颜色互转', () => {
  assert.strictEqual(Theme.bgrToCss(0xff0000), '#0000ff');
  assert.strictEqual(Theme.cssToBgr('#0000ff'), 0xff0000);
  assert.strictEqual(Theme.bgrToCss(Theme.cssToBgr('#12ab34')), '#12ab34');
});

test('cssVars 使用所选字号档', () => {
  const t = Theme.parse(FEIYANG);
  const a = Theme.cssVars(t, 0);
  const b = Theme.cssVars(t, 4);
  assert.strictEqual(a['--rb-font-size'], '12px');
  assert.strictEqual(b['--rb-font-size'], '48px');
  assert.match(a['--rb-font-family'], /宋体/);
});

test('catalogue 把现代方案排在前面，原版方案紧随其后', () => {
  const list = Theme.catalogue(recovered);
  assert.strictEqual(list.length, recovered.length + Theme.MODERN.length);
  assert.strictEqual(list[0].source, 'modern');
  assert.strictEqual(list[Theme.MODERN.length].source, 'readbook');
});

test('手工构造的方案也能序列化出 40 个 token（2 串 + 38 整数）', () => {
  const t = {
    name: '自定义', font: '黑体', text: '#333333', background: '#ffffff', rule: '#cccccc',
    levels: [1, 2, 3, 4, 5].map((s) => ({ bold: 1, size: 10 + s, a: 0, b: 0, c: 0, d: 0 })),
    rawNums: null
  };
  const out = Theme.serialize(t);
  assert.strictEqual(out.split(/\s+/).length, 40);
  const back = Theme.parse(out);
  assert.strictEqual(back.name, '自定义');
  assert.deepStrictEqual(back.levels.map((l) => l.size), [11, 12, 13, 14, 15]);
});

test('自定义方案 ini 往返保留颜色与字号档', () => {
  const t = Theme.makeCustom({ text: '#123456', background: '#abcdef', rule: '#999999', font: '黑体', sizes: [14, 16, 18, 21, 25] });
  const ini = Theme.customToIni(t);
  assert.match(ini, /^\[CustomTheme\]/);
  const back = Theme.customFromIni(ini);
  assert.strictEqual(back.id, 'custom');
  assert.strictEqual(back.source, 'custom');
  assert.strictEqual(back.text, '#123456');
  assert.strictEqual(back.background, '#abcdef');
  assert.strictEqual(back.rule, '#999999');
  assert.strictEqual(back.font, '黑体');
  assert.deepStrictEqual(back.levels.map((l) => l.size), [14, 16, 18, 21, 25]);
});

test('非法颜色值回退为默认，缺项也能构造自定义方案', () => {
  const t = Theme.customFromIni('[CustomTheme]\nText=not-a-color\nBackground=#010203');
  assert.strictEqual(t.text, '#2b2b2b');
  assert.strictEqual(t.background, '#010203');
  assert.strictEqual(t.levels.length, 5);
});
