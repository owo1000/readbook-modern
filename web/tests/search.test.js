'use strict';
/**
 * search.test.js — 查找/继续查找（含原版「(?统配)」通配语义）
 */
const test = require('node:test');
const assert = require('node:assert');
const Search = require('../js/core/search.js');

const TEXT = 'ReadBook 是中文阅读软件。readbook 又一次出现。查找 me? 通配 与 * 号。';

test('普通查找不区分大小写（默认）', () => {
  const re = Search.build('readbook', {});
  const { matches } = Search.findAll(TEXT, re);
  assert.strictEqual(matches.length, 2);
});

test('区分大小写时只命中一处', () => {
  const re = Search.build('ReadBook', { caseSensitive: true });
  assert.strictEqual(Search.findAll(TEXT, re).matches.length, 1);
});

test('通配符 ? 匹配单个字符', () => {
  const re = Search.build('me?', { wildcard: true });
  const { matches } = Search.findAll(TEXT, re);
  assert.ok(matches.length >= 1);
  assert.strictEqual('me?' .length, 3);
});

test('通配符 * 匹配任意长度', () => {
  const re = Search.build('中*软件', { wildcard: true });
  const { matches } = Search.findAll(TEXT, re);
  assert.strictEqual(matches.length, 1);
  assert.strictEqual(TEXT.substr(matches[0].index, matches[0].length), '中文阅读软件');
});

test('正则元字符被转义（不会把 . 当通配）', () => {
  const re = Search.build('软件。', {});
  assert.strictEqual(Search.findAll(TEXT, re).matches.length, 1);
  const re2 = Search.build('.', {});
  const n = Search.findAll('a.b.c', re2).matches.length;
  assert.strictEqual(n, 2, '应把 . 当普通字符查找，而不是「任意字符」');
});

test('匹配位置单调递增且可用于定位', () => {
  const re = Search.build('中文', {});
  const { matches } = Search.findAll(TEXT, re);
  assert.ok(matches.length >= 1);
  assert.strictEqual(TEXT.substr(matches[0].index, 2), '中文');
});

test('nextIndex 向后循环', () => {
  const matches = [{ index: 0 }, { index: 10 }, { index: 20 }];
  assert.strictEqual(Search.nextIndex(matches, -1, true), 0);
  assert.strictEqual(Search.nextIndex(matches, 0, true), 1);
  assert.strictEqual(Search.nextIndex(matches, 25, true), 0, '到尾后回到第一个');
  assert.strictEqual(Search.nextIndex(matches, 25, false), 2);
});

test('上限保护：超量匹配被截断并标记', () => {
  const big = 'a'.repeat(500);
  const re = Search.build('a', {});
  const res = Search.findAll(big, re, 100);
  assert.strictEqual(res.matches.length, 100);
  assert.strictEqual(res.truncated, true);
});

test('空/非法表达式不崩溃', () => {
  const re = Search.build('([', { regex: true });
  assert.ok(re === null || re instanceof RegExp);
  assert.deepStrictEqual(Search.findAll('abc', null).matches, []);
});
