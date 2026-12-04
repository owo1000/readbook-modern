'use strict';
/**
 * store.test.js — INI 解析、旧版配置导入、书架/位置/书签/统计持久化
 * 用内存后端跑，避免污染真实 localStorage。
 */
const test = require('node:test');
const assert = require('node:assert');
const StoreApi = require('../js/core/store.js');
const fs = require('node:fs');
const path = require('node:path');

function mem() {
  const m = {};
  return {
    getItem: (k) => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: (k) => { delete m[k]; }
  };
}

const recoveredDir = path.join(__dirname, '..', '..', 'recovered');
const rbIni = fs.readFileSync(path.join(recoveredDir, 'specimen-ReadBook.ini'), 'utf8');
const favIni = fs.readFileSync(path.join(recoveredDir, 'specimen-Favorites.ini'), 'utf8');

test('parseIni 容忍空行与多余空格，区分大小写不敏感取值', () => {
  const ini = StoreApi.parseIni('[File]\r\nA=1\r\n\r\n  B = 2 \r\n[Other]\r\nC=3');
  assert.strictEqual(ini.File.A, '1');
  assert.strictEqual(ini.File.B, '2');
  assert.strictEqual(ini.Other.C, '3');
});

test('设置默认值完整', () => {
  const s = StoreApi.createStore(mem()).settings();
  assert.strictEqual(s.viewMode, 'scroll');
  assert.strictEqual(s.sizeIndex, 2);
  assert.ok(s.lineHeight > 1);
  assert.ok(s.restReminderMin >= 1);
});

test('导入 ReadBook.ini：读取速度/识别误差/方案串', () => {
  const st = StoreApi.createStore(mem());
  const res = st.importReadBookIni(rbIni);
  assert.ok(res.themes.length >= 20, '应读到 20+ 套方案，实际 ' + res.themes.length);
  assert.strictEqual(res.themes[0].index, 0);
  assert.match(res.themes[0].value, /宋体/);
  assert.ok(res.settings.autoSpeed >= 1 && res.settings.autoSpeed <= 9);
  assert.strictEqual(res.settings.tolerance, 6);       // DelEnterSize=6
  assert.strictEqual(res.settings.restReminderMin, 4); // AutoInsTime=4
});

test('导入 Favorites.ini：历史文件与阅读位置', () => {
  const st = StoreApi.createStore(mem());
  const res = st.importFavoritesIni(favIni);
  assert.strictEqual(res.recent.length, 3);
  assert.ok(res.recent[0].indexOf('示例书籍') >= 0);
  assert.strictEqual(res.positions.length, 3);
  const withAddr = res.positions.filter((p) => p.address > 0);
  assert.strictEqual(withAddr.length, 2);
  assert.strictEqual(res.positions[0].path.split(/[\\/]/).pop(), '示例书籍.txt');
  assert.strictEqual(res.defaultPath.length > 0, true);
});

test('书架增删与正文缓存', () => {
  const st = StoreApi.createStore(mem());
  st.addBook({ id: 'book:a', name: 'a.txt', size: 10, lines: 1, chars: 5, at: Date.now() });
  st.addBook({ id: 'book:b', name: 'b.txt', size: 20, lines: 2, chars: 9, at: Date.now() });
  assert.strictEqual(st.library().length, 2);
  st.saveBookContent('book:a', 'hello');
  assert.strictEqual(st.bookContent('book:a'), 'hello');
  st.removeBook('book:a');
  assert.strictEqual(st.library().length, 1);
  assert.strictEqual(st.bookContent('book:a'), null);
});

test('阅读位置可保存并读回（含裁剪到 200 条）', () => {
  const st = StoreApi.createStore(mem());
  st.savePosition('k1', { ratio: 0.25, at: 1 });
  assert.strictEqual(st.position('k1').ratio, 0.25);
  for (let i = 0; i < 260; i++) st.savePosition('bulk' + i, { ratio: i / 260, at: i });
  assert.ok(Object.keys(st.positions()).length <= 200);
});

test('书签按位置排序并可删除', () => {
  const st = StoreApi.createStore(mem());
  st.addBookmark('k', { ratio: 0.8, desc: '后', at: 1 });
  st.addBookmark('k', { ratio: 0.2, desc: '前', at: 2 });
  const list = st.bookmarksOf('k');
  assert.deepStrictEqual(list.map((b) => b.desc), ['前', '后']);
  st.removeBookmark('k', 0);
  assert.strictEqual(st.bookmarksOf('k').length, 1);
});

test('阅读统计按天累加', () => {
  const st = StoreApi.createStore(mem());
  const when = new Date(2024, 4, 20, 10, 0, 0).getTime();
  st.addReadingTime(60000, when);
  st.addReadingTime(30000, when);
  const s = st.stats();
  assert.strictEqual(s.days['2024-05-20'], 90000);
  assert.strictEqual(s.totalMs, 90000);
});

test('serializeIni 能写回可再解析的内容', () => {
  const obj = { File: { A: '1', B: 'x y' }, S: { C: 3 } };
  const text = StoreApi.serializeIni(obj);
  const back = StoreApi.parseIni(text);
  assert.deepStrictEqual(back, { File: { A: '1', B: 'x y' }, S: { C: '3' } });
});

test('旧配置迁移：segmentEnabled/typoReSegment 拆成两个独立开关', () => {
  const backend = mem();
  backend.setItem(StoreApi.PREFIX + 'settings', JSON.stringify({ segmentEnabled: true, typoReSegment: true }));
  const s = StoreApi.createStore(backend).settings();
  assert.strictEqual(s.titleDetectEnabled, true);
  assert.strictEqual(s.smartSegmentEnabled, true);
  assert.strictEqual(s.typographyEnabled, false);
});

test('新默认值：标题识别、智能分段、智能排版规则各自独立且默认关闭', () => {
  const s = StoreApi.createStore(mem()).settings();
  assert.strictEqual(s.titleDetectEnabled, false);
  assert.strictEqual(s.smartSegmentEnabled, false);
  assert.strictEqual(s.typoRulesEnabled, false);
  assert.strictEqual(s.typoIndent, 2);
  assert.equal('typoChapterPrefixes' in s, false);
  assert.equal('typoMergeHanEnding' in s, false);
});
