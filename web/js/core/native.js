/**
 * native.js — 桌面版 WebView2 ↔ 前端的轻量消息桥
 *
 * 目前承载两种原生能力：
 *   - chooseFont：Windows 原生字体对话框（ChooseFontW）
 *   - saveFile：Windows 另存为对话框（GetSaveFileNameW）+ 按编码写文件
 *
 * 普通浏览器里 isNative() 返回 false，调用方自动回退到网页实现：
 * 字体用内置列表，另存为用 Blob 下载。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RBNative = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var seq = 0;
  var pending = {};
  var hasBridge = false;

  if (typeof window !== 'undefined' && window.chrome && window.chrome.webview) {
    hasBridge = !!window.__RB_HAS_NATIVE__ && typeof window.chrome.webview.postMessage === 'function';
    window.chrome.webview.addEventListener('message', function (e) {
      var d = e && e.data;
      if (!d || d.__rbNativeResult !== 1) return;
      var done = pending[d.id];
      if (!done) return;
      delete pending[d.id];

      if (d.kind === 'saveFile') {
        done(d.ok ? { ok: true, path: d.path || '' } : { ok: false, error: d.error || '保存失败' });
        return;
      }
      if (d.kind === 'readConfigIni') {
        done(d.ok ? { ok: true, data: d.data || '' } : { ok: false, data: '' });
        return;
      }
      if (d.kind === 'writeConfigIni') {
        done({ ok: !!d.ok });
        return;
      }
      done(d.ok ? {
        face: d.face || '',
        sizePx: Number(d.sizePx) || 0,
        point: Number(d.point) || 0,
        bold: !!d.bold,
        italic: !!d.italic
      } : null);
    });
  }

  function isNative() { return hasBridge; }

  function request(msg, timeoutMs, mapResult) {
    if (!hasBridge) return Promise.resolve(null);
    var id = msg.kind + '-' + (++seq);
    return new Promise(function (resolve) {
      pending[id] = function (r) { resolve(mapResult ? mapResult(r) : r); };
      msg.id = id;
      window.chrome.webview.postMessage(msg);
      setTimeout(function () {
        if (pending[id]) {
          delete pending[id];
          resolve(mapResult ? mapResult({ ok: false, error: '宿主无响应' }) : null);
        }
      }, timeoutMs || 60000);
    });
  }

  /** @returns {Promise<object|null>} 取消时返回 null */
  function chooseFont(opt) {
    var o = opt || {};
    return request({
      __rbNative: 1,
      kind: 'chooseFont',
      face: String(o.face || ''),
      point: Number(o.point) || 12,
      bold: !!o.bold,
      italic: !!o.italic
    }, 60000);
  }

  /** UTF-8 字节 → base64（避免 JSON 对中文/代理对的转义差异） */
  function utf8ToBase64(text) {
    var bytes = new TextEncoder().encode(String(text == null ? '' : text));
    var bin = '', step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  /**
   * 原生「另存为」：正文以 UTF-8 base64 传给宿主，
   * 宿主解码后用 WideCharToMultiByte 按指定编码写出。
   * @returns {Promise<{ok:boolean,path?:string,error?:string}|null>}
   */
  function saveFile(opt) {
    var o = opt || {};
    return request({
      __rbNative: 1,
      kind: 'saveFile',
      name: String(o.name || 'readbook.txt'),
      encoding: String(o.encoding || 'utf-8'),
      bom: !!o.bom,
      data: utf8ToBase64(o.text)
    }, 120000, function (r) { return r || { ok: false, error: '宿主无响应' }; });
  }

  /** 读取 %LOCALAPPDATA%\ReadBookModern\<name>（原生版配置持久化）。 */
  function readConfigIni(name) {
    return request({
      __rbNative: 1, kind: 'readConfigIni', name: String(name || 'theme.ini')
    }, 10000, function (r) { return r && r.ok ? r.data : null; });
  }

  /** 写入同名配置文件；浏览器版返回 null，由调用方回退到 localStorage。 */
  function writeConfigIni(name, text) {
    return request({
      __rbNative: 1, kind: 'writeConfigIni', name: String(name || 'theme.ini'),
      data: utf8ToBase64(text)
    }, 10000, function (r) { return !!(r && r.ok); });
  }

  return {
    isNative: isNative, chooseFont: chooseFont, saveFile: saveFile,
    readConfigIni: readConfigIni, writeConfigIni: writeConfigIni
  };
});
