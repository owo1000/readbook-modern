#!/usr/bin/env node
'use strict';
/**
 * probe-exe.js — 验收打包后的 ReadBookModern.exe（真启动、真 WebView2、真 localStorage）
 *
 * 做法：让 exe 用 --remote-debugging-port 透传参数给 WebView2，
 *      再用 CDP 连进去检查：源是不是 https://readbook.local、localStorage 能不能写、
 *      界面能否拖放打开文件，并截一张图；最后重启一次验证数据确实落盘。
 *
 * 用法：node native/probe-exe.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const exe = path.join(root, 'dist', 'ReadBookModern.exe');
const PORT = 9223 + Math.floor(Math.random() * 200);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!fs.existsSync(exe)) {
  console.error('找不到 ' + exe + '，先跑 native\\build.ps1');
  process.exit(1);
}

async function waitTarget(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch (e) { /* 还没起来 */ }
    await sleep(250);
  }
  return null;
}

function cdpClient(ws) {
  let seq = 0;
  return (method, params) => new Promise((resolve, reject) => {
    const id = ++seq;
    const on = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.id === id) {
        ws.removeEventListener('message', on);
        m.error ? reject(new Error(method + ': ' + m.error.message)) : resolve(m.result);
      }
    };
    ws.addEventListener('message', on);
    ws.send(JSON.stringify({ id, method, params: params || {} }));
    setTimeout(() => reject(new Error('timeout ' + method)), 20000);
  });
}

async function launch() {
  const proc = spawn(exe, ['--remote-debugging-port=' + PORT], { stdio: 'ignore' });
  const target = await waitTarget(30000);
  if (!target) {
    try { proc.kill(); } catch (e) { /* ignore */ }
    throw new Error('30s 内没等到 WebView2 调试端口（窗口没起来 / WebView2 环境创建失败？）');
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  return { proc, ws, send: cdpClient(ws) };
}

async function evalIn(send, expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' :: ' + expr);
  return r.result.value;
}

async function shutdown(proc, ws) {
  try { if (ws) ws.close(); } catch (e) { /* ignore */ }
  try { if (proc) proc.kill(); } catch (e) { /* ignore */ }
  spawnSync('taskkill', ['/IM', 'ReadBookModern.exe', '/F'], { stdio: 'ignore' });
  await sleep(1200);
}

const results = [];
const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });

async function main() {
  // ---------- 第一次启动 ----------
  const first = await launch();
  await sleep(1500);

  const href = await evalIn(first.send, 'location.href');
  check('页面以 https 虚拟源加载（localStorage 才有正常出处）',
    /^https:\/\/readbook\.local\//.test(href), href);

  const api = await evalIn(first.send, `(() => ({
    paper: !!document.getElementById('paper'),
    store: !!(window.RBStore && window.RBTheme && window.RBEncoding),
    themeCount: (window.RBThemeData || []).length,
    title: document.title
  }))()`);
  check('前端模块就位（store / theme / encoding）', api.store, JSON.stringify(api));
  check('原版方案随包带出', api.themeCount >= 20, api.themeCount + ' 套');

  const ls = await evalIn(first.send, `(() => {
    try {
      localStorage.setItem('probe-exe', 'kept');
      return { ok: true, val: localStorage.getItem('probe-exe') };
    } catch (e) { return { ok: false, error: String(e) }; }
  })()`);
  check('localStorage 可写（书架/位置/统计依赖它）', ls.ok, JSON.stringify(ls));

  // 拖放一本书进来，跑通"打开→渲染→记录位置"
  const flow = await evalIn(first.send, `(async () => {
    const text = '第一回 桌面版自检\\n\\n　　这是通过 exe 打开的自检文本，用来验证渲染与位置记忆。\\n';
    const file = new File([new TextEncoder().encode(text)], 'probe.txt', { type: 'text/plain' });
    const dt = new DataTransfer();
    dt.items.add(file);
    document.getElementById('reader').dispatchEvent(
      new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 1000));
    // 再触发一次滚动，让"阅读位置"真的落盘（位置只在 scroll 事件里保存）
    document.getElementById('reader').dispatchEvent(new Event('scroll'));
    await new Promise(r => setTimeout(r, 500));
    return {
      file: document.getElementById('stFile').textContent,
      len: document.getElementById('paper').textContent.length,
      pos: document.getElementById('stPos').textContent,
      books: JSON.parse(localStorage.getItem('rbmod:library') || '[]').length,
      positions: Object.keys(JSON.parse(localStorage.getItem('rbmod:positions') || '{}')).length
    };
  })()`);
  check('拖放打开文件并渲染', flow.len > 30 && flow.file === 'probe.txt', JSON.stringify(flow));
  check('打开后写入了书架', flow.books >= 1, 'books=' + flow.books);

  try {
    const shot = await first.send('Page.captureScreenshot', { format: 'png' });
    const out = path.join(root, 'docs', 'screenshot-exe.png');
    fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
    const kb = Math.round(fs.statSync(out).size / 1024);
    check('界面截图已保存', kb > 5, out + ' ' + kb + 'KB');
  } catch (e) {
    check('界面截图已保存', false, e.message);
  }

  await shutdown(first.proc, first.ws);

  // ---------- 第二次启动：验证落盘 ----------
  const second = await launch();
  await sleep(1200);
  const persisted = await evalIn(second.send, `(() => ({
    probe: localStorage.getItem('probe-exe'),
    books: JSON.parse(localStorage.getItem('rbmod:library') || '[]').length,
    positions: Object.keys(JSON.parse(localStorage.getItem('rbmod:positions') || '{}')).length
  }))()`);
  check('重启后 localStorage 仍在（记录落盘）', !!persisted.probe, JSON.stringify(persisted));
  check('书架与阅读位置已持久化', persisted.books >= 1 && persisted.positions >= 1, JSON.stringify(persisted));

  const rect = await evalIn(second.send, `(() => {
    const r = document.getElementById('reader').getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
  check('阅读区尺寸正常（窗口/DPI 正确）', rect.w > 600 && rect.h > 400, JSON.stringify(rect));

  await shutdown(second.proc, second.ws);

  const appDir = path.join(process.env.LOCALAPPDATA || '', 'ReadBookModern');
  check('前端资源已解包到 %LOCALAPPDATA%\\ReadBookModern\\app',
    fs.existsSync(path.join(appDir, 'app', 'index.html')), path.join(appDir, 'app'));
  check('WebView2 用户数据目录存在（卸载删它即可清空记录）',
    fs.existsSync(path.join(appDir, 'profile')), path.join(appDir, 'profile'));

  const bad = results.filter((r) => !r.ok);
  console.log('\n打包版验收结果：');
  results.forEach((r) => console.log((r.ok ? '  ✔ ' : '  ✖ ') + r.name + (r.detail ? '  [' + r.detail + ']' : '')));
  console.log('\n' + (results.length - bad.length) + '/' + results.length + ' 通过');
  if (bad.length) process.exitCode = 1;
}

main().catch(async (e) => {
  console.error('probe-exe 失败：', e.message);
  spawnSync('taskkill', ['/IM', 'ReadBookModern.exe', '/F'], { stdio: 'ignore' });
  process.exitCode = 1;
});
