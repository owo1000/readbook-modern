#!/usr/bin/env node
'use strict';
/**
 * ui-smoke.js — 浏览器端验收（无需任何 npm 依赖）
 *
 * 做法：起一个本地静态服务 + headless Chrome(CDP)，在真实页面里跑一组断言：
 *   1. 打开 demo 文档，正文渲染完成
 *   2. 查找高亮数量正确、能跳到匹配处
 *   3. 行模式 ↔ 页模式 ↔ 双页 切换后产生横向分页（scrollWidth > clientWidth）
 *   4. 方案（主题）切换后 CSS 变量发生变化
 *   5. 编码切换不报错
 *   6. 过程中没有 JS 异常
 *
 * 用法：node tools/ui-smoke.js [--keep]
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const PORT = 5300 + Math.floor(Math.random() * 400);   // 随机端口，避免上一次运行的残留实例
const DBG_PORT = 9300 + Math.floor(Math.random() * 400);
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
].filter(Boolean);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const p = decodeURIComponent(req.url.split('?')[0]);
      const file = path.join(root, p === '/' ? 'index.html' : p);
      fs.readFile(file, (err, buf) => {
        if (err) return res.writeHead(404).end('nope');
        res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
        res.end(buf);
      });
    });
    server = srv;
    srv.listen(PORT, () => resolve(srv));
  });
}
let server = null;

function findChrome() {
  for (const c of CHROME_CANDIDATES) if (fs.existsSync(c)) return c;
  throw new Error('找不到 Chrome/Edge，可设置 CHROME_PATH');
}

async function cdp(ws, method, params) {
  const id = ++cdp.seq;
  return new Promise((resolve, reject) => {
    const onMsg = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.id === id) {
        ws.removeEventListener('message', onMsg);
        msg.error ? reject(new Error(method + ': ' + msg.error.message)) : resolve(msg.result);
      }
    };
    ws.addEventListener('message', onMsg);
    ws.send(JSON.stringify({ id, method, params: params || {} }));
    setTimeout(() => reject(new Error('timeout ' + method)), 20000);
  });
}
cdp.seq = 0;

async function main() {
  await serve();
  const chrome = findChrome();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-smoke-'));
  const args = [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + DBG_PORT, '--user-data-dir=' + userData,
    '--window-size=1280,900', 'about:blank'
  ];
  const proc = spawn(chrome, args, { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    await new Promise((r) => setTimeout(r, 250));
    try {
      const list = await (await fetch('http://127.0.0.1:' + DBG_PORT + '/json/list')).json();
      target = list.find((t) => t.type === 'page');
    } catch (e) { /* 还没起来 */ }
  }
  if (!target) throw new Error('CDP 未就绪');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });

  const errors = [];
  ws.addEventListener('message', (ev) => {
    let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.text + ' ' +
        (msg.params.exceptionDetails.exception && msg.params.exceptionDetails.exception.description || ''));
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push('console.error: ' + msg.params.args.map((a) => a.value || a.description || '').join(' '));
    }
  });
  await cdp(ws, 'Runtime.enable');
  await cdp(ws, 'Page.enable');
  await cdp(ws, 'Page.navigate', { url: 'http://localhost:' + PORT + '/?demo=80' });
  // 等页面真正就绪：正文非空（固定 sleep 会偶发抢跑，曾出现 length=0 的假失败）
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) {
    await new Promise((r) => setTimeout(r, 100));
    try {
      ready = await (async () => {
        const r = await cdp(ws, 'Runtime.evaluate', {
          expression: "(function(){var p=document.getElementById('paper');" +
            "return !!(p && p.textContent && p.textContent.length > 100);})()",
          returnByValue: true
        });
        return !!r.result.value;
      })();
    } catch (e) { ready = false; }
  }
  if (!ready) console.warn('页面在 10s 内没渲染出正文，后续用例可能失败');

  const evaluate = async (expr) => {
    const r = await cdp(ws, 'Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' :: ' + expr);
    return r.result.value;
  };

  const results = [];
  const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail: detail === undefined ? '' : detail });

  // 1. 渲染
  const textLen = await evaluate("document.getElementById('paper').textContent.length");
  check('demo 正文渲染', textLen > 2000, 'length=' + textLen);
  check('状态栏显示文件名', (await evaluate("document.getElementById('stFile').textContent")) === 'demo.txt');
  check('编码识别显示中文编码名', /UTF-8/.test(await evaluate("document.getElementById('stEncoding').textContent")));
  check('首页说明包含 EPUB 支持', /\.epub/i.test(await evaluate("document.getElementById('empty').textContent")),
    await evaluate("document.getElementById('empty').textContent.slice(0, 80)"));

  // 1b. GBK 文件端到端：抓 fixture → 在页面里走同一套 detect/decode
  const gbk = await evaluate(`(async () => {
    const buf = await (await fetch('tests/fixtures/gbk-sample.txt')).arrayBuffer();
    const bytes = new Uint8Array(buf);
    const det = window.RBEncoding.detect(bytes);
    const dec = window.RBEncoding.decode(bytes, 'auto');
    return { enc: det.encoding, head: dec.text.slice(0, 10), len: dec.text.length };
  })()`);
  check('GBK 文件端到端识别（真 GBK 字节 → 正确中文）', gbk.enc === 'gb18030' && gbk.head.indexOf('第一回') === 0, JSON.stringify(gbk));

  // 2. 查找
  await evaluate(`(() => {
    const bar = document.getElementById('findbar'); bar.hidden = false;
    const inp = document.getElementById('findInput'); inp.value = '翻页';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 300));
  const marks = await evaluate("document.querySelectorAll('#paper mark').length");
  check('查找高亮生成 mark', marks >= 1, 'marks=' + marks);
  const countText = await evaluate("document.getElementById('findCount').textContent");
  check('查找结果计数显示', countText.indexOf('处') >= 0 || countText.indexOf('/') >= 0, countText);
  await evaluate("document.getElementById('findClose').click()");

  // 3. 模式切换 → 横向分页
  const setMode = async (mode) => {
    await evaluate(`(() => { const s = document.getElementById('selMode'); s.value = '${mode}';
      s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await new Promise((r) => setTimeout(r, 500));
  };
  await setMode('page');
  const pageInfo = await evaluate(`(() => { const r = document.getElementById('reader');
    return { sw: r.scrollWidth, cw: r.clientWidth, mode: document.getElementById('app').dataset.mode }; })()`);
  check('页模式产生横向分页', pageInfo.sw > pageInfo.cw && pageInfo.mode === 'page', JSON.stringify(pageInfo));

  if (process.env.RB_DEBUG) {
    const dbg = await evaluate(`(() => {
      const p = document.getElementById('paper'), r = document.getElementById('reader');
      const cs = getComputedStyle(p), rs = getComputedStyle(r);
      return {
        mode: document.getElementById('app').dataset.mode,
        paperInline: p.style.columnWidth, paperColumnCount: cs.columnCount,
        paperColumnFill: cs.columnFill, paperHeight: cs.height, paperOverflow: cs.overflow,
        paperRect: p.getBoundingClientRect().toJSON(), paperScrollW: p.scrollWidth, paperClientW: p.clientWidth,
        readerHeight: rs.height, readerOverflowX: rs.overflowX, readerScrollW: r.scrollWidth, readerClientW: r.clientWidth,
        readerRect: r.getBoundingClientRect().toJSON()
      };
    })()`);
    console.log('\n[debug]', JSON.stringify(dbg, null, 1));
  }
  await setMode('double');
  const doubleInfo = await evaluate(`(() => { const r = document.getElementById('reader');
    return { sw: r.scrollWidth, cw: r.clientWidth, mode: document.getElementById('app').dataset.mode }; })()`);
  check('双页模式生效', doubleInfo.mode === 'double' && doubleInfo.sw > doubleInfo.cw, JSON.stringify(doubleInfo));

  /* ---- 页模式整页对齐与翻页（这是历史 bug 的核心：翻页步长必须等于列宽+列间距） ---- */
  const metrics = () => evaluate(`(() => {
    const r = document.getElementById('reader'), p = document.getElementById('paper');
    const cs = getComputedStyle(p);
    const pad = parseFloat(cs.paddingLeft) || 0;
    const gap = parseFloat(cs.columnGap) || 0;
    const cw = parseFloat(cs.columnWidth) || 0;
    const mode = document.getElementById('app').dataset.mode;
    const per = mode === 'double' ? (r.clientWidth >= 760 ? 2 : 1) : 1;
    const step = per * (cw + gap);
    const rr = r.getBoundingClientRect(), pr = p.getBoundingClientRect();
    return { mode, per, pad, gap, cw, step,
             left: Math.round(r.scrollLeft), maxScroll: Math.round(r.scrollWidth - r.clientWidth),
             clientW: r.clientWidth, clientH: r.clientHeight, scrollH: r.scrollHeight,
             overBottom: Math.round(pr.bottom - rr.bottom) };
  })()`);

  /* 等滚动稳定下来再读数值：平滑滚动 + 整页对齐(180ms) 都有延迟，
     用固定 sleep 会偶发读到中间值（曾出现一次假失败）。 */
  const settle = async () => {
    let prev = -1, stable = 0;
    for (let i = 0; i < 40; i++) {
      await new Promise((res) => setTimeout(res, 80));
      const left = await evaluate("Math.round(document.getElementById('reader').scrollLeft)");
      if (left === prev) { if (++stable >= 2) return left; } else { stable = 0; prev = left; }
    }
    return prev;
  };

  const pressPage = async (n) => {
    for (let i = 0; i < n; i++) {
      await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); true");
      await settle();
    }
  };

  await setMode('page');
  await evaluate("document.getElementById('reader').scrollLeft = 0; true");
  await new Promise((r) => setTimeout(r, 200));
  const m0 = await metrics();
  await pressPage(3);
  const m3 = await metrics();
  const aligned3 = Math.abs(m3.left - Math.min(m3.maxScroll, 3 * m3.step)) <= 2;
  check('页模式连翻 3 页后严格整列对齐', aligned3,
    JSON.stringify({ left: m3.left, expect: Math.min(m3.maxScroll, 3 * m3.step), step: Math.round(m3.step) }));
  check('页模式每页宽度 = 视口（不露出半列）',
    Math.abs((m0.clientW - 2 * m0.pad) - m0.cw) <= 2 || m0.per === 2,
    JSON.stringify({ clientW: m0.clientW, pad: m0.pad, cw: Math.round(m0.cw), per: m0.per }));
  check('页模式无竖向裁切（文字不出视口）',
    m0.scrollH <= m0.clientH + 1 && m0.overBottom <= 1,
    JSON.stringify({ clientH: m0.clientH, scrollH: m0.scrollH, overBottom: m0.overBottom }));

  // 滚轮翻页（浏览器在横向分栏里默认不响应竖向滚轮）
  const beforeWheel = (await metrics()).left;
  await evaluate(`(() => {
    const r = document.getElementById('reader');
    r.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
    return true;
  })()`);
  await settle();
  const afterWheel = (await metrics()).left;
  check('页模式滚轮可翻页', afterWheel > beforeWheel, beforeWheel + ' -> ' + afterWheel);

  // End 键到最后一页，且最后一页不越界
  await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); true");
  await settle();
  const mEnd = await metrics();
  check('页模式 End 到最后一页且不越界',
    Math.abs(mEnd.left - mEnd.maxScroll) <= 2, JSON.stringify({ left: mEnd.left, maxScroll: mEnd.maxScroll }));

  // 双页模式：一屏两列，翻页同样整页对齐
  await setMode('double');
  await evaluate("document.getElementById('reader').scrollLeft = 0; true");
  await new Promise((r) => setTimeout(r, 250));
  const d0 = await metrics();
  await pressPage(2);
  const d2 = await metrics();
  check('双页模式一屏两列', d0.per === 2 && Math.abs((d0.clientW - 2 * d0.pad - d0.gap) / 2 - d0.cw) <= 2,
    JSON.stringify({ per: d0.per, cw: Math.round(d0.cw), clientW: d0.clientW }));
  check('双页模式翻 2 页后整列对齐',
    Math.abs(d2.left - Math.min(d2.maxScroll, 2 * d2.step)) <= 2,
    JSON.stringify({ left: d2.left, expect: Math.min(d2.maxScroll, 2 * d2.step), step: Math.round(d2.step) }));

  // 页模式下改字号：页数会变，但仍须落在整页边界上
  await evaluate("(() => { const s = document.getElementById('selSize'); s.value = '4';" +
    " s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
  await settle();
  const big = await metrics();
  const alignedBig = Math.abs(big.left - Math.round(big.left / big.step) * big.step) <= 2;
  check('页模式下改字号后仍整页对齐', alignedBig,
    JSON.stringify({ left: big.left, step: Math.round(big.step), cw: Math.round(big.cw) }));
  await evaluate("(() => { const s = document.getElementById('selSize'); s.value = '2';" +
    " s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
  await settle();

  // 窄窗口（700px）下双页自动退化为单页，且仍然整页对齐
  await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 700, height: 800, deviceScaleFactor: 1, mobile: false });
  await new Promise((r) => setTimeout(r, 500));
  await settle();
  const narrow = await metrics();
  const alignedNarrow = Math.abs(narrow.left - Math.round(narrow.left / narrow.step) * narrow.step) <= 2;
  check('窄窗口下双页退化为单页（仍整页对齐）', narrow.per === 1 && alignedNarrow,
    JSON.stringify({ per: narrow.per, clientW: narrow.clientW, cw: Math.round(narrow.cw), left: narrow.left }));
  await cdp(ws, 'Emulation.clearDeviceMetricsOverride');
  await new Promise((r) => setTimeout(r, 400));
  await settle();
  await setMode('scroll');

  // 4. 主题切换
  const before = await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--rb-bg').trim()");
  await evaluate(`(() => { const s = document.getElementById('selTheme'); s.value = '10';
    s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const after = await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--rb-bg').trim()");
  check('主题切换改变背景 CSS 变量', before !== after, before + ' -> ' + after);

  // 5. 字号档
  const fs0 = await evaluate("getComputedStyle(document.getElementById('paper')).fontSize");
  await evaluate(`(() => { const s = document.getElementById('selSize'); s.value = '4';
    s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const fs1 = await evaluate("getComputedStyle(document.getElementById('paper')).fontSize");
  check('字号档切换改变字号', fs0 !== fs1, fs0 + ' -> ' + fs1);

  // 6. 快捷键：空格翻页（滚动模式位移）
  const y0 = await evaluate("document.getElementById('reader').scrollTop");
  await evaluate(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); return true; })()`);
  await new Promise((r) => setTimeout(r, 250));
  const y1 = await evaluate("document.getElementById('reader').scrollTop");
  check('空格键翻页（行模式位移）', y1 > y0, y0 + ' -> ' + y1);

  // 7. 保存位置 / 书架
  const libCount = await evaluate("JSON.parse(localStorage.getItem('rbmod:library') || '[]').length");
  check('书架写入 localStorage', libCount >= 1, 'books=' + libCount);
  const pos = await evaluate("Object.keys(JSON.parse(localStorage.getItem('rbmod:positions') || '{}')).length");
  check('阅读位置被记录', pos >= 1, 'positions=' + pos);

  // 8. 新增模块：标题规则识别 + EPUB 往返（均在真实浏览器内执行）
  const seg = await evaluate(`(() => {
    const C = window.RBChapters;
    const LONG = '　　'.repeat(1) + '这是一段很长的正文内容，人物登场情节展开，每一句话都在推进叙事，直到这一章结束。读者会在这里停留很久，章节间隔远超一千字。';
    const text = ['　第一章 楔子', LONG + LONG, '　第二章 启程', LONG + LONG, '　第三章 归途', LONG + LONG].join('\\n');
    const r = C.split(text, {});
    return { count: C.toc(r.segments, text.length).length, titles: C.toc(r.segments, text.length).map(x => x.title) };
  })()`);
  check('智能分段：浏览器内识别章节标题', seg.count >= 3 && seg.titles.some(t => t.indexOf('第二章') >= 0), JSON.stringify(seg));

  const epub = await evaluate(`(async () => {
    const E = window.RBEpub;
    const bytes = E.write({ title: '浏览器测试', author: 'A', chapters: [{ title: '第一章', text: '正文内容。' }] });
    const book = await E.read(bytes);
    return { size: bytes.length, title: book.meta.title, chapter: book.chapters[0] && book.chapters[0].title };
  })()`);
  check('EPUB：浏览器内写出并读回', epub.size > 200 && epub.title === '浏览器测试' && /第一章/.test(epub.chapter || ''), JSON.stringify(epub));

  // 9a. EPUB 正文插图 + 每章独立网页
  const epubImage = await evaluate(`(async () => {
    const E = window.RBEpub;
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
    const bytes = E.write({ title: '图片书', author: '', chapters: [
      { title: '第一章', text: '正文内容。\\n' + E.imageMarker(5) + '\\n图后正文。', images: { 5: { data: png, mime: 'image/png' } } },
      { title: '第二章', text: '第二章正文。' }
    ] });
    const names = E.createArchive(bytes).names();
    const file = new File([bytes], 'image-book.epub', { type: 'application/epub+zip' });
    const input = document.getElementById('fileInput');
    const dt = new DataTransfer(); dt.items.add(file); input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 100; i++) {
      await new Promise(r => setTimeout(r, 50));
      const p = document.getElementById('paper');
      if (p.textContent.indexOf('图后正文') >= 0 && p.querySelector('img.rb-inline-image')) {
        return {
          img: p.querySelectorAll('img.rb-inline-image').length,
          blobSrc: p.querySelector('img.rb-inline-image').src.indexOf('blob:') === 0,
          homeHidden: document.getElementById('empty').hidden,
          chapters: document.getElementById('stLines').textContent,
          separate: names.includes('OEBPS/Text/chapter_1.xhtml') && names.includes('OEBPS/Text/chapter_2.xhtml'),
          nav: names.includes('OEBPS/Text/nav.xhtml')
        };
      }
    }
    return { img: 0, st: document.getElementById('stLines').textContent,
      homeHidden: document.getElementById('empty').hidden };
  })()`);
  check('EPUB：正文插图显示且每章独立 xhtml/nav，首页提示不再遮挡',
    epubImage.img === 1 && epubImage.blobSrc && epubImage.homeHidden === true &&
    /2 章/.test(epubImage.chapters || '') && epubImage.separate && epubImage.nav, JSON.stringify(epubImage));

  // 9. 设置面板：统一「智能排版矫正」规则链 + 自定义配色 ini
  const ui = await evaluate(`(() => {
    document.getElementById('btnSettings').click();
    const b = document.getElementById('modalBody');
    const need = ['setTypoOn','typoRuleList','btnTypoAddRule','btnTypoResetRules','setSegOn','customThemeBox','btnExportThemeIni','tocRailTrigger','tocRail','tocRailList'];
    const missing = need.filter(id => !document.getElementById(id) && !b.querySelector('#' + id));
    const gone = ['setTypoIndent','setTypoRulesOn','setSmartSegOn','setTol','setTypoRe','setTypoDrop'].filter(id => b.querySelector('#' + id));
    const rows = [...b.querySelectorAll('#typoRuleList .trule')];
    const kinds = rows.map(r => {
      const v = r.querySelector('.trule-value');
      return r.querySelector('.trule-name').value;
    });
    const T = window.RBTheme;
    const c = T.customFromIni(T.customToIni(T.makeCustom({ text:'#112233', background:'#445566', rule:'#778899' })));
    const iniOk = c.text === '#112233' && c.background === '#445566' && c.rule === '#778899';
    const trig = document.getElementById('tocRailTrigger');
    const rail = document.getElementById('tocRail');
    const before = rail.classList.contains('open');
    trig.dispatchEvent(new MouseEvent('mouseenter'));
    const after = rail.classList.contains('open');
    trig.dispatchEvent(new MouseEvent('mouseleave'));
    document.getElementById('modalRoot').hidden = true;
    return { missing, gone, count: rows.length, kinds, iniOk, before, after };
  })()`);
  check('设置面板：智能排版矫正统一规则链、左侧章节跳转可用',
    ui.missing.length === 0 && ui.gone.length === 0 && ui.count >= 11 &&
    /段首空格/.test(ui.kinds.join('|')) && /智能分段/.test(ui.kinds.join('|')) &&
    ui.iniOk && ui.before === false && ui.after === true, JSON.stringify(ui));

  // 10. 大文件按需加载：legado 式字节偏移目录 + 当前章渲染
  const largeDoc = await evaluate(`(async () => {
    const parts = [];
    for (let i = 1; i <= 20; i++) {
      parts.push('第' + i + '章 压力测试');
      parts.push('TOKEN_' + i + ' ' + '这是一段用于验证大文件按需加载的中文正文，包含标点：，。！？；'.repeat(3500));
    }
    const s = parts.join('\\n');
    const file = new File([s], 'big-smoke.txt', { type: 'text/plain' });
    const input = document.getElementById('fileInput');
    const dt = new DataTransfer(); dt.items.add(file); input.files = dt.files;
    const t0 = performance.now();
    input.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 300; i++) {
      await new Promise(r => setTimeout(r, 50));
      const st = document.getElementById('stLines').textContent;
      if (st.indexOf('章 ·') >= 0 && document.getElementById('paper').textContent.length > 100) {
        return {
          ms: Math.round(performance.now() - t0), size: file.size,
          chapters: parseInt(st, 10), paperLen: document.getElementById('paper').textContent.length,
          textLen: s.length, st, pos: document.getElementById('stPos').textContent
        };
      }
    }
    return { timeout: true, size: file.size, st: document.getElementById('stLines').textContent };
  })()`);
  check('大文件秒开：只渲染当前章而非全文',
    !largeDoc.timeout && largeDoc.size > 4 * 1024 * 1024 && largeDoc.chapters >= 6 &&
    largeDoc.paperLen < largeDoc.textLen / 5 && largeDoc.ms < 8000, JSON.stringify(largeDoc));

  await evaluate(`(() => {
    const r = document.getElementById('reader');
    r.scrollTop = r.scrollHeight;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 600));
  const nextChapter = await evaluate("document.getElementById('stPos').textContent");
  check('大文件滚动到底自动进入下一章', /第 2 章/.test(nextChapter), nextChapter);

  await evaluate(`(() => {
    const bar = document.getElementById('findbar'); bar.hidden = false;
    const inp = document.getElementById('findInput'); inp.value = 'TOKEN_17';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  let findState = { pos: '', hit: false, marks: 0 };
  for (let i = 0; i < 100 && !findState.hit; i++) {
    await new Promise((r) => setTimeout(r, 80));
    findState = await evaluate(`(() => ({
      pos: document.getElementById('stPos').textContent,
      hit: document.getElementById('paper').textContent.indexOf('TOKEN_17') >= 0,
      marks: document.querySelectorAll('#paper mark').length
    }))()`);
  }
  check('大文件逐章搜索并跳到命中章节', findState.hit && findState.marks > 0, JSON.stringify(findState));
  await evaluate("document.getElementById('findClose').click()");

  // 10b. 大文件已打开后再改设置：旧章节缓存必须失效，标题规则要重建目录
  await evaluate(`(() => {
    document.getElementById('btnSettings').click();
    document.getElementById('setTypoOn').checked = true;
    document.getElementById('setSegOn').checked = true;
    document.getElementById('setCenterTitles').checked = true;
    document.getElementById('btnSaveSettings').click();
    return true;
  })()`);
  let afterSettings = { pos: '', indented: false, toc: true };
  for (let i = 0; i < 100 && !/压力测试/.test(afterSettings.pos); i++) {
    await new Promise((r) => setTimeout(r, 80));
    afterSettings = await evaluate(`(() => ({
      pos: document.getElementById('stPos').textContent,
      indented: document.getElementById('paper').textContent.indexOf('\\u3000') >= 0,
      toc: document.getElementById('btnToc').hidden,
      centered: document.querySelectorAll('#paper .rb-chapter-title').length,
      align: (function () { var e = document.querySelector('#paper .rb-chapter-title');
        return e ? getComputedStyle(e).textAlign : ''; })()
    }))()`);
  }
  check('大文件打开后改设置：排版与标题目录即时重建',
    /压力测试/.test(afterSettings.pos) && afterSettings.indented && !afterSettings.toc &&
    afterSettings.centered > 0 && afterSettings.align === 'center', JSON.stringify(afterSettings));

  // 11. 大文件全书重排版导出：另存 TXT 不再是「只导当前章」
  await evaluate(`(() => {
    window.__blobs = [];
    const orig = URL.createObjectURL.bind(URL);
    URL.createObjectURL = function (b) { window.__blobs.push(b); return orig(b); };
    document.getElementById('btnSaveAs').click();
    document.getElementById('btnSaveConfirm').click();
    return true;
  })()`);
  let exported = null;
  for (let i = 0; i < 300 && !exported; i++) {
    await new Promise((r) => setTimeout(r, 100));
    exported = await evaluate(`(async () => {
      if (!window.__blobs.length || window.__exportStats) return window.__exportStats || null;
      const t = await window.__blobs[window.__blobs.length - 1].text();
      window.__exportStats = {
        len: t.length,
        titles: (t.match(/第\\d+章 压力测试/g) || []).length,
        indented: t.indexOf('\\u3000') >= 0,
        lastToken: t.indexOf('TOKEN_20') >= 0
      };
      return window.__exportStats;
    })()`);
  }
  check('大文件另存 TXT：全书逐章重排版后导出',
    !!exported && exported.len > largeDoc.textLen && exported.titles >= 18 &&
    exported.indented && exported.lastToken, JSON.stringify(exported));

  // 12. EPUB 封面解析 + 另存表单：手填作者/简介，留空则为空
  await evaluate(`(async () => {
    const E = window.RBEpub;
    const cover = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const bytes = E.write({ title: '封面书', author: '原作者', description: '原简介',
      cover: { data: cover, mime: 'image/jpeg' },
      chapters: [{ title: '第一章', text: '正文内容。' }, { title: '第二章', text: '后续内容。' }] });
    const file = new File([bytes], 'cover-book.epub', { type: 'application/epub+zip' });
    const input = document.getElementById('fileInput');
    const dt = new DataTransfer(); dt.items.add(file); input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  let epubOpened = false;
  for (let i = 0; i < 100 && !epubOpened; i++) {
    await new Promise((r) => setTimeout(r, 80));
    epubOpened = await evaluate("!document.getElementById('btnCover').hidden && document.getElementById('stFile').textContent.indexOf('cover-book') >= 0");
  }
  check('EPUB 封面被解析并显示封面按钮', epubOpened, String(epubOpened));
  await evaluate("document.getElementById('btnCover').click()");
  const coverShown = await evaluate("!!document.querySelector('.cover-view img')");
  check('EPUB 封面预览可打开', coverShown, String(coverShown));
  await evaluate("document.getElementById('modalRoot').hidden = true");

  const form = await evaluate(`(() => {
    document.getElementById('btnSaveAs').click();
    const f = document.getElementById('saveFormat');
    f.value = 'epub'; f.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      visible: !document.getElementById('saveEpubFields').hidden,
      author: document.getElementById('saveAuthor').value,
      description: document.getElementById('saveDescription').value,
      thumb: !document.getElementById('saveCoverThumb').hidden
    };
  })()`);
  check('另存 EPUB：封面/作者/简介表单可用并回填元数据',
    form.visible && form.author === '原作者' && form.description === '原简介' && form.thumb, JSON.stringify(form));

  // 留空 + 不使用封面：保存后也必须为空
  await evaluate(`(() => {
    window.__blobs = [];
    document.getElementById('saveAuthor').value = '';
    document.getElementById('saveDescription').value = '';
    document.getElementById('btnSaveCoverClear').click();
    document.getElementById('btnSaveConfirm').click();
    return true;
  })()`);
  let blankMeta = null;
  for (let i = 0; i < 100 && !blankMeta; i++) {
    await new Promise((r) => setTimeout(r, 80));
    blankMeta = await evaluate(`(async () => {
      if (!window.__blobs.length) return null;
      const buf = await window.__blobs[window.__blobs.length - 1].arrayBuffer();
      const b = await window.RBEpub.read(new Uint8Array(buf));
      return { author: b.meta.author, description: b.meta.description, cover: !!b.meta.cover };
    })()`);
  }
  check('另存 EPUB：作者/简介留空且不使用封面时导出为空',
    !!blankMeta && blankMeta.author === '' && blankMeta.description === '' && !blankMeta.cover,
    JSON.stringify(blankMeta));

  // 手填作者/简介也要写进导出文件
  await evaluate(`(() => {
    window.__blobs = [];
    document.getElementById('btnSaveAs').click();
    const f = document.getElementById('saveFormat');
    f.value = 'epub'; f.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('saveAuthor').value = '测试作者';
    document.getElementById('saveDescription').value = '测试简介';
    document.getElementById('btnSaveConfirm').click();
    return true;
  })()`);
  let filledMeta = null;
  for (let i = 0; i < 100 && !filledMeta; i++) {
    await new Promise((r) => setTimeout(r, 80));
    filledMeta = await evaluate(`(async () => {
      if (!window.__blobs.length) return null;
      const buf = await window.__blobs[window.__blobs.length - 1].arrayBuffer();
      const b = await window.RBEpub.read(new Uint8Array(buf));
      return { author: b.meta.author, description: b.meta.description };
    })()`);
  }
  check('另存 EPUB：手填作者/简介写入成功',
    !!filledMeta && filledMeta.author === '测试作者' && filledMeta.description === '测试简介',
    JSON.stringify(filledMeta));

  check('页面无 JS 异常', errors.length === 0, errors.slice(0, 3).join(' | '));

  try { await cdp(ws, 'Browser.close'); } catch (e) { /* ignore */ }
  ws.close();
  proc.kill();
  server.close();

  const bad = results.filter((r) => !r.ok);
  console.log('\n浏览器验收结果：');
  results.forEach((r) => console.log((r.ok ? '  ✔ ' : '  ✖ ') + r.name + (r.detail ? '  [' + r.detail + ']' : '')));
  console.log('\n' + (results.length - bad.length) + '/' + results.length + ' 通过');
  if (bad.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error('smoke 失败：', e.message);
  if (server) server.close();
  process.exitCode = 1;
});
