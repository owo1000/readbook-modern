/**
 * app.js — ReadBook 现代版 界面与交互
 *
 * 结构：
 *   Boot          → 还原设置、构建方案列表
 *   Document      → 打开文件 / 编码识别 / 渲染
 *   Navigation    → 行/页/双页、自动滚屏、跳转
 *   Find          → 查找与高亮
 *   Shelf         → 书架（原版「我的书房 / 文件框架」）
 *   Dialogs       → 设置 / 统计 / 帮助 / 导入
 */
(function () {
  'use strict';

  var Enc = window.RBEncoding;
  var Theme = window.RBTheme;
  var Doc = window.RBDoc;
  var Search = window.RBSearch;
  var StoreApi = window.RBStore;
  var Keys = window.RBKeys;

  var store = StoreApi.createStore();

  var S = {
    settings: store.settings(),
    themes: [],
    themeIndex: 0,
    doc: null,
    bookId: null,
    fileName: '',
    encoding: 'auto',
    ratio: 0,
    find: { open: false, re: null, matches: [], idx: -1, query: '', truncated: false },
    auto: { on: false, raf: 0, acc: 0 },
    session: { start: Date.now(), lastActive: Date.now(), ms: 0 },
    lastTick: Date.now()
  };

  var $ = function (id) { return document.getElementById(id); };
  var el = {};
  ['app', 'reader', 'paper', 'empty', 'selEncoding', 'selMode', 'selSize', 'selTheme',
    'btnOpen', 'btnPaste', 'btnShelf', 'btnShelfClose', 'btnAuto', 'btnFind', 'btnStats', 'btnSettings',
    'btnHelp', 'shelf', 'shelfList', 'shelfFilter', 'shelfMeta', 'stFile', 'stEncoding', 'stLines',
    'stPos', 'stSpeed', 'stReading', 'findbar', 'findInput', 'findWild', 'findCase', 'findCount',
    'findPrev', 'findNext', 'findClose', 'modalRoot', 'modalTitle', 'modalBody', 'modalFoot',
    'toast', 'restTip', 'restOk', 'fileInput', 'importInput', 'statusbar'].forEach(function (id) {
    el[id] = $(id);
  });

  /* ==================================================================== 工具 */
  function toast(msg, ms) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    el.toast.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      el.toast.classList.remove('show');
      setTimeout(function () { el.toast.hidden = true; }, 200);
    }, ms || 1900);
  }

  function fmtSize(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }

  function fmtDuration(ms) {
    var m = Math.floor(ms / 60000);
    if (m < 60) return m + ' 分钟';
    return Math.floor(m / 60) + ' 小时 ' + (m % 60) + ' 分';
  }

  function todayKey(d) {
    d = d || new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ==================================================================== 主题 */
  function buildThemes(extra) {
    var list = Theme.catalogue(window.RBThemeData || []);
    if (extra && extra.length) {
      extra.forEach(function (t) { list.push(t); });
    }
    S.themes = list;
    var savedId = S.settings.themeId;
    var idx = list.findIndex(function (t) { return t.id === savedId; });
    S.themeIndex = idx >= 0 ? idx : 0;
    el.selTheme.innerHTML = list.map(function (t, i) {
      return '<option value="' + i + '">' + escapeHtml(t.name) + (t.source === 'modern' ? ' ※' : '') + '</option>';
    }).join('');
    el.selTheme.value = String(S.themeIndex);
  }

  function currentTheme() { return S.themes[S.themeIndex] || S.themes[0]; }

  function applyTheme() {
    var t = currentTheme();
    var vars = Theme.cssVars(t, S.settings.sizeIndex, S.settings);
    if (S.settings.fontOverride) {
      vars['--rb-font-family'] = '"' + S.settings.fontOverride + '", ' + vars['--rb-font-family'];
    }
    vars['--rb-letter-spacing'] = (S.settings.letterSpacing || 0) + 'px';
    Object.keys(vars).forEach(function (k) {
      document.documentElement.style.setProperty(k, vars[k]);
    });
    el.app.dataset.rule = S.settings.lineSpacingRule ? '1' : '0';
    el.app.dataset.mode = S.settings.viewMode;
    el.selMode.value = S.settings.viewMode;
    el.selSize.value = String(S.settings.sizeIndex);
    el.selTheme.value = String(S.themeIndex);
    S.settings.themeId = t.id;
    store.saveSettings(S.settings);
    updateStatus();
  }

  /* ==================================================================== 文档 */
  function applySettingsToDoc() {
    if (!S.doc || !S.doc.bytes) return;
    rebuildDoc(S.doc.bytes, S.encoding, { keepRatio: true });
  }

  function rebuildDoc(bytes, encoding, opts) {
    var keep = S.ratio;
    S.doc = Doc.create({
      bytes: bytes,
      encoding: encoding,
      smartJoin: S.settings.smartJoin,
      tolerance: S.settings.tolerance
    });
    S.encoding = encoding;
    el.selEncoding.value = encoding;
    render(keep || 0, opts && opts.keepRatio);
  }

  function openBytes(bytes, name, encoding) {
    var enc = encoding || S.encoding || 'auto';
    S.fileName = name || '未命名';
    S.bookId = 'book:' + S.fileName + ':' + bytes.length;
    S.doc = Doc.create({
      bytes: bytes,
      encoding: enc,
      smartJoin: S.settings.smartJoin,
      tolerance: S.settings.tolerance
    });
    S.encoding = enc;
    el.selEncoding.value = enc;
    el.empty.hidden = true;
    var st = Doc.stats(S.doc);
    var pos = store.position(S.bookId);
    S.ratio = pos ? pos.ratio : 0;
    render(S.ratio, true);
    if (st.chars > 0) {
      store.addBook({
        id: S.bookId,
        name: S.fileName,
        size: bytes.length,
        chars: st.chars,
        lines: st.lines,
        encoding: S.doc.encoding,
        at: Date.now()
      });
      if (bytes.length <= 3 * 1024 * 1024) store.saveBookContent(S.bookId, S.doc.text);
      renderShelf();
    }
    toast('已打开 ' + S.fileName + '（' + Enc.label(S.doc.encoding) + '，' + st.lines + ' 行）');
  }

  function openFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var bytes = new Uint8Array(reader.result);
      var det = Enc.detect(bytes);
      S.ratio = 0;
      openBytes(bytes, file.name, 'auto');
      if (det.encoding !== 'utf-8' || det.confidence > 0.9) {
        // 不打扰用户：识别结果已写入状态栏
      }
    };
    reader.onerror = function () { toast('读取文件失败'); };
    reader.readAsArrayBuffer(file);
  }

  function render(ratio, jump) {
    if (!S.doc) return;
    var text = S.doc.text;
    if (S.find.matches.length && text.length < 1500000) {
      renderWithMarks();
    } else {
      el.paper.textContent = text;
    }
    layoutPages();
    if (jump) requestAnimationFrame(function () { scrollToRatio(ratio); updateStatus(); });
    updateStatus();
  }

  function renderWithMarks() {
    var text = S.doc.text;
    var frag = document.createDocumentFragment();
    var pos = 0;
    S.find.matches.forEach(function (m, i) {
      if (m.index < pos) return;
      if (m.index > pos) frag.appendChild(document.createTextNode(text.slice(pos, m.index)));
      var mark = document.createElement('mark');
      mark.textContent = text.slice(m.index, m.index + (m.length || 1));
      if (i === S.find.idx) mark.className = 'current';
      frag.appendChild(mark);
      pos = m.index + (m.length || 1);
    });
    if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
    el.paper.textContent = '';
    el.paper.appendChild(frag);
  }

  /* ================= 分页几何（页模式 / 双页模式） =================
   * 这两个模式用 CSS 多栏排版：翻页必须落在「整列」上，否则会露出半列、
   * 甚至把字切在列边界上。列宽与列间距都由这里算出来并写进 inline style，
   * 于是步长 step = per × (cw + gap) 与浏览器实际布局严格一致。
   * 千万不能用 clientWidth 近似当步长：它和真实列距差 (gap − 2×padX)，
   * 每翻一页就偏一点，翻两三页就明显错位（这是旧实现的 bug 根因）。
   */
  var PAGE = { padX: 34, gap: 60, minColumn: 240 };

  function pagesPerView() {
    if (S.settings.viewMode !== 'double') return 1;
    return el.reader.clientWidth >= 760 ? 2 : 1;   // 窄窗口下双页退化为单页
  }

  function pageMetrics() {
    var w = el.reader.clientWidth || 1;
    var per = pagesPerView();
    var gap = PAGE.gap;
    var contentW = Math.max(PAGE.minColumn * per, w - PAGE.padX * 2);
    var cw = Math.max(PAGE.minColumn, (contentW - (per - 1) * gap) / per);
    var step = per * (cw + gap);
    var scrollW = el.reader.scrollWidth;
    // multicol 里 scrollWidth = padX + 列数×(cw+gap) − gap，反解列数
    var cols = Math.max(1, Math.round((scrollW - PAGE.padX + gap) / (cw + gap)));
    var pages = Math.max(1, Math.ceil(cols / per));
    var maxScroll = Math.max(0, scrollW - w);
    return { w: w, per: per, cw: cw, gap: gap, step: step, cols: cols, pages: pages, maxScroll: maxScroll };
  }

  function layoutPages() {
    var mode = S.settings.viewMode;
    if (mode === 'scroll') {
      el.paper.style.columnWidth = '';
      el.paper.style.columnGap = '';
      return;
    }
    var m = pageMetrics();
    el.paper.style.columnGap = PAGE.gap + 'px';
    el.paper.style.columnWidth = m.cw + 'px';
    // 列宽变了以后重新对齐到整页（字号/主题/窗口变化都会改变列数）
    requestAnimationFrame(function () {
      if (isPaged()) goToPage(S.pageIndex || 0, false);
    });
  }

  /* ==================================================================== 位置 */
  function isPaged() { return S.settings.viewMode !== 'scroll'; }

  function currentPage() {
    var m = pageMetrics();
    if (!m.step) return 0;
    return Math.max(0, Math.min(m.pages - 1, Math.round(el.reader.scrollLeft / m.step)));
  }

  function ratioOfPage(k, m) {
    m = m || pageMetrics();
    return m.pages > 1 ? Math.max(0, Math.min(1, k / (m.pages - 1))) : 0;
  }

  /** 翻到第 k 页（整页对齐）；返回实际页号。 */
  function goToPage(k, smooth) {
    var m = pageMetrics();
    k = Math.max(0, Math.min(m.pages - 1, k | 0));
    var left = Math.min(m.maxScroll, k * m.step);
    if (smooth && el.reader.scrollTo) el.reader.scrollTo({ left: left, behavior: 'smooth' });
    else el.reader.scrollLeft = left;
    S.pageIndex = k;
    S.ratio = ratioOfPage(k, m);
    updateStatus();
    return k;
  }

  function currentRatio() {
    if (!S.doc) return 0;
    if (isPaged()) return ratioOfPage(currentPage());
    var maxY = el.reader.scrollHeight - el.reader.clientHeight;
    return maxY > 0 ? Math.min(1, el.reader.scrollTop / maxY) : 0;
  }

  function scrollToRatio(r) {
    r = Math.max(0, Math.min(1, r || 0));
    if (isPaged()) {
      var m = pageMetrics();
      goToPage(m.pages > 1 ? Math.round(r * (m.pages - 1)) : 0, false);
      return;
    }
    var maxY = el.reader.scrollHeight - el.reader.clientHeight;
    el.reader.scrollTop = maxY * r;
    S.ratio = r;
  }

  /** 页模式下按整页翻；滚动模式按像素走。 */
  function flipPages(n, smooth) {
    if (!isPaged()) {
      el.reader.scrollTop = Math.max(0, el.reader.scrollTop + n * el.reader.clientHeight * 0.92);
      onScroll();
      return;
    }
    var target = currentPage() + n;
    var m = pageMetrics();
    goToPage(target, smooth !== false);
    if (target >= m.pages) { stopAuto(); toast('已到末尾'); }
    if (target <= 0 && n < 0) { /* 到开头 */ }
  }

  function scrollByPixels(dy, smooth) {
    if (isPaged()) {
      flipPages(dy > 0 ? 1 : -1, smooth);
      return;
    }
    el.reader.scrollTop = Math.max(0, el.reader.scrollTop + dy);
    onScroll();
  }

  function lineHeightPx() {
    var cs = getComputedStyle(el.paper);
    var lh = parseFloat(cs.lineHeight);
    if (isNaN(lh)) lh = parseFloat(cs.fontSize) * 1.75;
    return lh;
  }

  /** 一行一行走：滚动模式按行高像素滚，页模式等价于翻一页。 */
  function lineStep(n) {
    if (isPaged()) { flipPages(n, false); return; }
    el.reader.scrollTop = Math.max(0, el.reader.scrollTop + n * lineHeightPx() * 1.2);
    onScroll();
  }

  function onScroll() {
    if (!S.doc) return;
    var r = currentRatio();
    S.ratio = r;
    store.savePosition(S.bookId, { ratio: r, at: Date.now(), name: S.fileName });
    updateStatus();
  }

  /* ==================================================================== 状态栏 */
  function updateStatus() {
    if (!S.doc) {
      el.stFile.textContent = '未打开文件';
      el.stEncoding.textContent = '—';
      el.stLines.textContent = '—';
      el.stPos.textContent = '—';
      el.stSpeed.textContent = '速度 —';
      el.stReading.textContent = '—';
      return;
    }
    var st = Doc.stats(S.doc);
    var det = S.doc.detection;
    el.stFile.textContent = S.fileName;
    el.stEncoding.textContent = Enc.label(S.doc.encoding) +
      (det ? '（自动判断 ' + Math.round((det.confidence || 0) * 100) + '%）' : '');
    el.stLines.textContent = st.lines + ' 行 · ' + st.chars + ' 字 · ' + fmtSize(st.bytes);
    var pct = S.ratio * 100;
    var line = Doc.lineAtChar(S.doc, Doc.charAtRatio(S.doc, S.ratio)) + 1;
    var posText = pct.toFixed(1) + '% · 第 ' + line + ' 行';
    if (isPaged()) {
      var pm = pageMetrics();
      posText = '第 ' + (currentPage() + 1) + ' / ' + pm.pages + ' 页 · ' + posText;
    }
    el.stPos.textContent = posText;
    el.stSpeed.textContent = S.auto.on ? ('自动滚屏 速度 ' + S.settings.autoSpeed) : ('速度 ' + S.settings.autoSpeed);
    el.stReading.textContent = '本次 ' + fmtDuration(S.session.ms);
    el.btnAuto.classList.toggle('on', S.auto.on);
  }

  /* ==================================================================== 自动滚屏 */
  function autoStep() {
    if (!S.auto.on) return;
    var speed = S.settings.autoSpeed || 3;
    var now = Date.now();
    var dt = Math.min(0.1, (now - S.auto.last) / 1000) || 0.016;
    S.auto.last = now;

    if (isPaged()) {
      // 页模式：整页定时翻，速度 1→9 对应 12s → 1.3s 一页（不用逐像素滚，
      // 否则会停在半列上，把字切在列边界）
      S.auto.acc += dt * 1000;
      var interval = 12000 / speed;
      if (S.auto.acc >= interval) {
        S.auto.acc = 0;
        var m = pageMetrics();
        if (currentPage() >= m.pages - 1) { stopAuto(); toast('已到末尾'); return; }
        flipPages(1, true);
      }
    } else {
      var pxPerSec = speed * speed * 3.2;    // 1→3.2, 9→259 px/s
      S.auto.acc += pxPerSec * dt;
      if (S.auto.acc >= 1) {
        var step = Math.floor(S.auto.acc);
        S.auto.acc -= step;
        if (el.reader.scrollTop + step >= el.reader.scrollHeight - el.reader.clientHeight) {
          stopAuto(); toast('已到末尾'); return;
        }
        el.reader.scrollTop += step;
        S.ratio = currentRatio();
        updateStatus();
      }
    }
    S.auto.raf = requestAnimationFrame(autoStep);
  }

  function startAuto() {
    if (!S.doc) { toast('先打开一本书'); return; }
    if (S.auto.on) return;
    S.auto.on = true;
    S.auto.last = Date.now();
    S.auto.acc = 0;
    S.auto.raf = requestAnimationFrame(autoStep);
    updateStatus();
  }

  function stopAuto() {
    if (!S.auto.on) return;
    S.auto.on = false;
    cancelAnimationFrame(S.auto.raf);
    S.auto.raf = 0;
    updateStatus();
  }

  function toggleAuto() { S.auto.on ? stopAuto() : startAuto(); }

  function setSpeed(n) {
    n = Math.max(1, Math.min(9, n | 0));
    S.settings.autoSpeed = n;
    store.saveSettings(S.settings);
    updateStatus();
    toast('自动滚屏速度 ' + n);
  }

  /* ==================================================================== 查找 */
  function runFind(query, fromStart) {
    if (!S.doc) { toast('先打开一本书'); return; }
    S.find.query = query;
    if (!query) {
      S.find.matches = [];
      S.find.idx = -1;
      el.findCount.textContent = '—';
      render(S.ratio, false);
      return;
    }
    var re = Search.build(query, { wildcard: el.findWild.checked, caseSensitive: el.findCase.checked });
    if (!re) { toast('查找表达式无效'); return; }
    var res = Search.findAll(S.doc.text, re, 20000);
    S.find.re = re;
    S.find.matches = res.matches;
    S.find.truncated = res.truncated;
    el.findCount.textContent = res.matches.length
      ? (res.matches.length + ' 处' + (res.truncated ? '（已达上限）' : ''))
      : '无结果';
    if (!res.matches.length) { render(S.ratio, false); return; }
    var charAt = Doc.charAtRatio(S.doc, S.ratio);
    S.find.idx = fromStart ? 0 : Search.nextIndex(res.matches, charAt - 1, true);
    gotoMatch(S.find.idx);
  }

  function gotoMatch(i) {
    if (i < 0 || !S.find.matches.length) return;
    S.find.idx = i;
    var m = S.find.matches[i];
    var charOffset = m.index;
    var ratio = Doc.ratioAtChar(S.doc, charOffset);
    if (S.doc.text.length < 1500000) {
      renderWithMarks();
      layoutPages();
      requestAnimationFrame(function () {
        scrollToRatio(ratio);
        var cur = el.paper.querySelector('mark.current');
        if (cur && cur.scrollIntoView) {
          if (isPaged()) {
            var box = cur.getBoundingClientRect();
            var rbox = el.reader.getBoundingClientRect();
            if (box.left < rbox.left || box.right > rbox.right) cur.scrollIntoView({ inline: 'center', block: 'nearest' });
          } else {
            cur.scrollIntoView({ block: 'center' });
          }
        }
        onScroll();
      });
    } else {
      scrollToRatio(ratio);
    }
    el.findCount.textContent = (i + 1) + ' / ' + S.find.matches.length + (S.find.truncated ? '+' : '');
  }

  function findStep(dir) {
    if (!S.find.matches.length) { runFind(el.findInput.value, true); return; }
    var n = S.find.matches.length;
    S.find.idx = (S.find.idx + dir + n) % n;
    gotoMatch(S.find.idx);
  }

  function toggleFind(show) {
    var open = show == null ? el.findbar.hidden : show;
    el.findbar.hidden = !open;
    S.find.open = !!open;
    if (open) { el.findInput.focus(); el.findInput.select(); }
  }

  /* ==================================================================== 书架 */
  function renderShelf() {
    var list = store.library();
    var filter = (el.shelfFilter.value || '').toLowerCase();
    var show = list.filter(function (b) { return !filter || b.name.toLowerCase().indexOf(filter) >= 0; });
    el.shelfList.innerHTML = show.length ? show.map(function (b) {
      var pos = store.position(b.id);
      var pct = pos && pos.ratio ? (pos.ratio * 100).toFixed(1) + '%' : '未读';
      return '<li data-id="' + escapeHtml(b.id) + '"' + (b.id === S.bookId ? ' class="active"' : '') + '>' +
        '<div class="bk-name" title="' + escapeHtml(b.name) + '">' + escapeHtml(b.name) + '</div>' +
        '<div class="bk-meta"><span>' + pct + '</span><span>' + (b.lines || 0) + ' 行</span>' +
        '<span>' + fmtSize(b.size || 0) + '</span>' +
        '<button class="icon bk-del" data-del="' + escapeHtml(b.id) + '" title="从书架移除">×</button></div>' +
        '</li>';
    }).join('') : '<li class="muted small" style="padding:12px">书架是空的：打开的文件会自动记账。</li>';
    el.shelfMeta.textContent = list.length + ' 本 · 本地保存';
  }

  function openBook(id) {
    var content = store.bookContent(id);
    var meta = store.library().filter(function (b) { return b.id === id; })[0];
    if (!content) {
      toast('这本书记录里没有缓存正文，请重新打开文件');
      return;
    }
    S.ratio = (store.position(id) || {}).ratio || 0;
    S.doc = Doc.create({
      text: content,
      encoding: (meta && meta.encoding) || 'utf-8',
      smartJoin: S.settings.smartJoin,
      tolerance: S.settings.tolerance
    });
    S.bookId = id;
    S.fileName = (meta && meta.name) || '未命名';
    el.empty.hidden = true;
    el.selEncoding.value = S.encoding = S.doc.encoding;
    render(S.ratio, true);
    renderShelf();
  }

  function toggleShelf(show) {
    var open = show == null ? el.shelf.hidden : show;
    el.shelf.hidden = !open;
    if (open) renderShelf();
  }

  /* ==================================================================== 对话框 */
  function openModal(title, bodyHtml, footHtml, onMount) {
    el.modalTitle.textContent = title;
    el.modalBody.innerHTML = bodyHtml;
    el.modalFoot.innerHTML = footHtml || '<button class="btn" data-close="1">关闭</button>';
    el.modalRoot.hidden = false;
    if (onMount) onMount(el.modalBody, el.modalFoot);
  }

  function closeModal() { el.modalRoot.hidden = true; }

  el.modalRoot.addEventListener('click', function (e) {
    if (e.target.getAttribute('data-close')) closeModal();
  });

  function dialogSettings() {
    var s = S.settings;
    var html = '' +
      '<div class="grid2">' +
      '  <div>' +
      '    <h3>版式</h3>' +
      '    <label class="row"><span>行间距</span><input id="setLineHeight" type="number" step="0.05" min="1" max="3" value="' + s.lineHeight + '"></label>' +
      '    <label class="row"><span>字间距 (px)</span><input id="setLetter" type="number" step="0.5" min="0" max="8" value="' + s.letterSpacing + '"></label>' +
      '    <label class="row"><span>左右边距</span><input id="setMargin" type="number" step="1" min="0" max="30" value="' + (s.marginX || 0) + '"></label>' +
      '    <label class="row"><span>水线</span><input id="setRule" type="checkbox"' + (s.lineSpacingRule ? ' checked' : '') + '></label>' +
      '    <label class="row"><span>字体覆盖</span><input id="setFont" type="text" placeholder="留空则用方案字体" value="' + escapeHtml(s.fontOverride || '') + '"></label>' +
      '  </div>' +
      '  <div>' +
      '    <h3>文本处理</h3>' +
      '    <label class="row"><span>智能去硬回车</span><input id="setSmart" type="checkbox"' + (s.smartJoin ? ' checked' : '') + '></label>' +
      '    <label class="row"><span>识别误差</span><input id="setTol" type="number" min="0" max="20" value="' + s.tolerance + '"></label>' +
      '    <h3>阅读时间</h3>' +
      '    <label class="row"><span>休息提醒(分)</span><input id="setRest" type="number" min="1" max="240" value="' + s.restReminderMin + '"></label>' +
      '    <label class="row"><span>显示状态栏</span><input id="setStatus" type="checkbox"' + (s.showStatus ? ' checked' : '') + '></label>' +
      '  </div>' +
      '</div>' +
      '<h3>阅读方案</h3>' +
      '<div class="theme-grid">' +
      S.themes.map(function (t, i) {
        return '<div class="theme-card' + (i === S.themeIndex ? ' active' : '') + '" data-theme="' + i + '">' +
          '<div class="swatch" style="background:' + t.background + ';color:' + t.text + '">Aa 汉</div>' +
          '<div>' + escapeHtml(t.name) + (t.source === 'readbook' ? ' <span class="muted">原版</span>' : '') + '</div>' +
          '</div>';
      }).join('') +
      '</div>' +
      '<h3>与原版配置互通</h3>' +
      '<p class="hint">可从旧 ReadBook 目录导入 <code>ReadBook.ini</code>（外观方案 + 阅读参数）与 <code>Favorites.ini</code>（历史文件 + 阅读位置）。</p>' +
      '<div style="display:flex;gap:8px;margin-top:8px">' +
      '  <button class="btn" id="btnImportRbIni">导入 ReadBook.ini</button>' +
      '  <button class="btn" id="btnImportFav">导入 Favorites.ini</button>' +
      '  <button class="btn" id="btnExportTheme">导出当前方案（Project 串）</button>' +
      '</div>';

    openModal('设置', html, '<button class="btn" data-close="1">取消</button><button class="btn primary" id="btnSaveSettings">保存</button>', function (body, foot) {
      body.querySelectorAll('[data-theme]').forEach(function (card) {
        card.addEventListener('click', function () {
          S.themeIndex = Number(card.dataset.theme);
          applyTheme();
          body.querySelectorAll('[data-theme]').forEach(function (c) { c.classList.remove('active'); });
          card.classList.add('active');
        });
      });
      body.querySelector('#btnImportRbIni').addEventListener('click', function () {
        importDialog('readbook');
      });
      body.querySelector('#btnImportFav').addEventListener('click', function () {
        importDialog('favorites');
      });
      body.querySelector('#btnExportTheme').addEventListener('click', function () {
        var str = Theme.serialize(currentTheme());
        openModal('当前方案的 Project 串',
          '<p class="hint">把下面这行写进旧版 <code>ReadBook.ini</code> 的 <code>[File]</code> 段（<code>Project0=</code> 等），即可在 1.5 里使用：</p>' +
          '<textarea readonly style="min-height:120px">' + escapeHtml(str) + '</textarea>');
      });
      foot.querySelector('#btnSaveSettings').addEventListener('click', function () {
        var g = function (id) { return body.querySelector('#' + id); };
        s.lineHeight = Math.max(1, Math.min(3, parseFloat(g('setLineHeight').value) || 1.75));
        s.letterSpacing = Math.max(0, Math.min(8, parseFloat(g('setLetter').value) || 0));
        s.marginX = Math.max(0, Math.min(30, parseFloat(g('setMargin').value) || 0));
        s.lineSpacingRule = g('setRule').checked;
        s.fontOverride = g('setFont').value.trim();
        s.smartJoin = g('setSmart').checked;
        s.tolerance = Math.max(0, Math.min(20, parseInt(g('setTol').value, 10) || 0));
        s.restReminderMin = Math.max(1, parseInt(g('setRest').value, 10) || 45);
        s.showStatus = g('setStatus').checked;
        store.saveSettings(s);
        el.statusbar.style.display = s.showStatus ? '' : 'none';
        applyTheme();
        applySettingsToDoc();
        closeModal();
        toast('设置已保存');
      });
    });
  }

  function importDialog(kind) {
    var isRb = kind === 'readbook';
    openModal(isRb ? '导入 ReadBook.ini' : '导入 Favorites.ini',
      '<p class="hint">选择旧版 ReadBook 目录下的 <code>' + (isRb ? 'ReadBook.ini' : 'Favorites.ini') +
      '</code>，或把文件内容粘贴到下面（GBK 编码由浏览器按 UTF-8 处理，若出现乱码请选择文件导入）。</p>' +
      '<textarea id="importText" placeholder="（也可以直接粘贴 INI 内容）"></textarea>' +
      '<p class="hint">导入 ' + (isRb ? '会读取 DefaultSpeed / DelEnterSize / ProjectN 等键，并追加其中的外观方案。' : '会恢复历史文件列表与每本书的阅读位置（Address 为字节偏移，自动换算）。') + '</p>',
      '<button class="btn" data-close="1">取消</button><button class="btn" id="btnPickIni">选择文件…</button><button class="btn primary" id="btnDoImport">导入粘贴内容</button>',
      function (body, foot) {
        foot.querySelector('#btnPickIni').addEventListener('click', function () {
          el.importInput.onchange = function () {
            var f = el.importInput.files[0];
            if (!f) return;
            var r = new FileReader();
            r.onload = function () {
              var bytes = new Uint8Array(r.result);
              var dec = Enc.decode(bytes, 'auto');
              doImport(dec.text, kind);
            };
            r.readAsArrayBuffer(f);
            el.importInput.value = '';
          };
          el.importInput.click();
        });
        foot.querySelector('#btnDoImport').addEventListener('click', function () {
          doImport(body.querySelector('#importText').value, kind);
        });
      });
  }

  function doImport(text, kind) {
    if (!text.trim()) { toast('内容为空'); return; }
    if (kind === 'readbook') {
      var res = store.importReadBookIni(text);
      var extra = res.themes.map(function (t, i) { return Theme.parse(t.value, 'ini-' + t.index); }).filter(Boolean);
      buildThemes(extra);
      S.settings = store.settings();
      applyTheme();
      closeModal();
      toast('已导入 ' + extra.length + ' 套方案与阅读参数');
    } else {
      var fav = store.importFavoritesIni(text);
      var added = 0;
      fav.positions.forEach(function (p) {
        if (!p.path) return;
        var key = 'book:' + p.path.split(/[\\/]/).pop() + ':' + 0;
        store.savePosition(key, { ratio: 0, at: Date.now(), name: p.path, legacyAddress: p.address });
        added++;
      });
      closeModal();
      toast('已读取 ' + fav.recent.length + ' 条历史文件、' + added + ' 条阅读位置');
    }
  }

  function dialogStats() {
    var s = store.stats();
    var days = Object.keys(s.days || {}).sort().slice(-14);
    var rows = days.map(function (d) {
      var ms = s.days[d];
      var min = Math.round(ms / 60000);
      return '<tr><td>' + d + '</td><td>' + min + ' 分钟</td><td><div style="height:8px;border-radius:4px;background:var(--accent-soft)">' +
        '<div style="height:8px;border-radius:4px;background:var(--accent);width:' + Math.min(100, min / 120 * 100) + '%"></div></div></td></tr>';
    }).join('');
    var today = Math.round(((s.days || {})[todayKey()] || 0) / 60000);
    openModal('阅读统计',
      '<p>今天已读 <strong>' + today + ' 分钟</strong>，累计 <strong>' + fmtDuration(s.totalMs || 0) + '</strong>（原版由 ReadTime.4RB 插件记录，现代版改为本地统计）。</p>' +
      '<h3>最近 14 天</h3>' +
      '<table><thead><tr><th>日期</th><th>时长</th><th>进度</th></tr></thead><tbody>' + (rows || '<tr><td colspan="3" class="muted">还没有记录</td></tr>') + '</tbody></table>');
  }

  function dialogHelp() {
    var g = Keys.groups();
    var table = function (items) {
      return '<table><thead><tr><th style="width:9em">按键</th><th>功能</th><th style="width:6em">来源</th></tr></thead><tbody>' +
        items.map(function (i) {
          return '<tr><td><kbd>' + escapeHtml(i.combo) + '</kbd></td><td>' + escapeHtml(i.name) +
            (i.note ? '<div class="hint">' + escapeHtml(i.note) + '</div>' : '') + '</td><td class="muted">' +
            ({ help: '原版帮助', accel: '原版加速键', menu: '原版菜单', adapted: '现代补充' }[i.origin] || '') + '</td></tr>';
        }).join('') + '</tbody></table>';
    };
    var html = '<p>本程序是对 1998–2003 年中文阅读器 <strong>ReadBook 1.5</strong>（作者余民）的现代化重写：' +
      '界面、数据与快捷键均来自对原程序的逆向还原（详见项目 <code>docs/</code> 目录）。</p>' +
      '<p class="hint">最大区别：原版依赖 Win32 GDI 绘制与 DirectX 全屏；现代版用浏览器排版，' +
      '并补上了原版没有的：编码手动切换、书架缓存、阅读统计可视化、方案导入导出。</p>';
    Object.keys(g).forEach(function (k) {
      html += '<h3>' + k + '</h3>' + table(g[k]);
    });
    openModal('帮助与快捷键', html);
  }

  function dialogGoto() {
    openModal('跳到百分比',
      '<label class="row"><span>位置 (0-100)</span><input id="gotoVal" type="number" min="0" max="100" step="0.1" value="' + (S.ratio * 100).toFixed(1) + '"></label>',
      '<button class="btn" data-close="1">取消</button><button class="btn primary" id="btnGoto">跳转</button>',
      function (body, foot) {
        var input = body.querySelector('#gotoVal');
        input.focus(); input.select();
        foot.querySelector('#btnGoto').addEventListener('click', function () {
          var v = Math.max(0, Math.min(100, parseFloat(input.value) || 0)) / 100;
          scrollToRatio(v);
          onScroll();
          closeModal();
        });
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') foot.querySelector('#btnGoto').click(); });
      });
  }

  function dialogBookmarks() {
    var list = store.bookmarksOf(S.bookId);
    var html = '<h3>本书书签</h3>' + (list.length ? '<table><thead><tr><th>位置</th><th>描述</th><th>时间</th><th></th></tr></thead><tbody>' +
      list.map(function (m, i) {
        return '<tr><td>' + (m.ratio * 100).toFixed(1) + '%</td><td>' + escapeHtml(m.desc || '') + '</td>' +
          '<td class="muted">' + new Date(m.at).toLocaleString() + '</td>' +
          '<td><button class="btn small" data-jump="' + i + '">跳转</button> <button class="btn small" data-del="' + i + '">删除</button></td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">还没有书签。按 Ctrl+Q 在当前页加一个。</p>');
    openModal('书签', html, '<button class="btn" data-close="1">关闭</button>', function (body) {
      body.querySelectorAll('[data-jump]').forEach(function (b) {
        b.addEventListener('click', function () {
          scrollToRatio(store.bookmarksOf(S.bookId)[Number(b.dataset.jump)].ratio);
          onScroll(); closeModal();
        });
      });
      body.querySelectorAll('[data-del]').forEach(function (b) {
        b.addEventListener('click', function () {
          store.removeBookmark(S.bookId, Number(b.dataset.del));
          dialogBookmarks();
        });
      });
    });
  }

  function addBookmark() {
    if (!S.doc) { toast('先打开一本书'); return; }
    var desc = Doc.contextOf(S.doc, Doc.lineAtChar(S.doc, Doc.charAtRatio(S.doc, S.ratio)), 24);
    openModal('增加书签',
      '<label class="row"><span>位置</span><input type="text" value="' + (S.ratio * 100).toFixed(1) + '%" disabled></label>' +
      '<label class="row"><span>描述</span><input id="bmDesc" type="text" value="' + escapeHtml(desc) + '"></label>',
      '<button class="btn" data-close="1">取消</button><button class="btn primary" id="btnBm">增加书签</button>',
      function (body, foot) {
        var input = body.querySelector('#bmDesc');
        input.focus(); input.select();
        foot.querySelector('#btnBm').addEventListener('click', function () {
          store.addBookmark(S.bookId, { ratio: S.ratio, desc: input.value.trim() || desc, at: Date.now() });
          closeModal();
          toast('已加书签');
        });
      });
  }

  /* 局部编辑：选中文本 → 编辑 → 回写（原版「双击局部编辑」，一次最多 16000 字） */
  function localEdit() {
    if (!S.doc) return;
    var sel = window.getSelection();
    var selected = sel ? String(sel).slice(0, 16000) : '';
    openModal('局部编辑',
      '<p class="hint">选中文字后按 Ctrl+E，或直接在这里粘贴要替换的内容；替换会作用于当前书内容（不写回原文件）。</p>' +
      '<label class="row"><span>查找</span><input id="edFrom" type="text" value="' + escapeHtml(selected.slice(0, 120)) + '"></label>' +
      '<label class="row"><span>替换为</span><textarea id="edTo">' + escapeHtml(selected) + '</textarea></label>',
      '<button class="btn" data-close="1">取消</button><button class="btn primary" id="btnEdit">替换第一处</button>',
      function (body, foot) {
        foot.querySelector('#btnEdit').addEventListener('click', function () {
          var from = body.querySelector('#edFrom').value;
          var to = body.querySelector('#edTo').value;
          if (!from) { toast('查找内容为空'); return; }
          var idx = S.doc.text.indexOf(from);
          if (idx < 0) { toast('没找到这段文字'); return; }
          var newText = S.doc.text.slice(0, idx) + to + S.doc.text.slice(idx + from.length);
          var ratio = idx / (S.doc.text.length || 1);
          S.doc = Doc.create({ text: newText, encoding: S.doc.encoding, smartJoin: S.settings.smartJoin, tolerance: S.settings.tolerance });
          S.ratio = ratio;
          render(ratio, true);
          closeModal();
          toast('已替换（仅内存，可另存为保存）');
        });
      });
  }

  /* ==================================================================== 事件 */
  function bindEvents() {
    el.btnOpen.addEventListener('click', function () { el.fileInput.click(); });
    el.fileInput.addEventListener('change', function () {
      var files = Array.prototype.slice.call(el.fileInput.files || []);
      if (!files.length) return;
      files.slice(0, 20).forEach(function (f, i) {
        if (i === 0) openFile(f);
        else {
          var r = new FileReader();
          r.onload = function () {
            var bytes = new Uint8Array(r.result);
            var d = Doc.create({ bytes: bytes, encoding: 'auto' });
            var st = Doc.stats(d);
            var id = 'book:' + f.name + ':' + bytes.length;
            store.addBook({ id: id, name: f.name, size: bytes.length, chars: st.chars, lines: st.lines, encoding: d.encoding, at: Date.now() });
            if (bytes.length <= 3 * 1024 * 1024) store.saveBookContent(id, d.text);
            renderShelf();
          };
          r.readAsArrayBuffer(f);
        }
      });
      el.fileInput.value = '';
    });

    el.btnPaste.addEventListener('click', function () {
      if (!navigator.clipboard || !navigator.clipboard.readText) { toast('浏览器不支持读取剪贴板'); return; }
      navigator.clipboard.readText().then(function (t) {
        if (!t) { toast('剪贴板为空'); return; }
        var bytes = new TextEncoder().encode(t);
        S.ratio = 0;
        openBytes(bytes, '剪贴板内容.txt', 'utf-8');
      }).catch(function () { toast('读取剪贴板被拒绝'); });
    });

    el.btnShelf.addEventListener('click', function () { toggleShelf(); });
    el.btnShelfClose.addEventListener('click', function () { toggleShelf(false); });
    el.shelfFilter.addEventListener('input', renderShelf);
    el.shelfList.addEventListener('click', function (e) {
      var del = e.target.getAttribute('data-del');
      if (del) {
        store.removeBook(del);
        renderShelf();
        toast('已从书架移除');
        return;
      }
      var li = e.target.closest('li[data-id]');
      if (li) openBook(li.dataset.id);
    });

    el.selEncoding.addEventListener('change', function () {
      if (!S.doc || !S.doc.bytes) { toast('当前书没有原始字节，无法切换编码'); return; }
      rebuildDoc(S.doc.bytes, el.selEncoding.value, { keepRatio: true });
      toast('编码切换为 ' + Enc.label(el.selEncoding.value));
    });

    el.selMode.addEventListener('change', function () {
      S.settings.viewMode = el.selMode.value;
      store.saveSettings(S.settings);
      applyTheme();
      render(S.ratio, true);
    });

    el.selSize.addEventListener('change', function () {
      S.settings.sizeIndex = Number(el.selSize.value);
      applyTheme();
      render(S.ratio, true);
    });

    el.selTheme.addEventListener('change', function () {
      S.themeIndex = Number(el.selTheme.value);
      applyTheme();
    });

    el.btnAuto.addEventListener('click', toggleAuto);
    el.btnFind.addEventListener('click', function () { toggleFind(true); });
    el.findClose.addEventListener('click', function () { toggleFind(false); });
    el.findInput.addEventListener('input', function () { runFind(el.findInput.value, true); });
    el.findInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); }
      if (e.key === 'Escape') toggleFind(false);
    });
    el.findPrev.addEventListener('click', function () { findStep(-1); });
    el.findNext.addEventListener('click', function () { findStep(1); });
    el.findWild.addEventListener('change', function () { runFind(el.findInput.value, true); });
    el.findCase.addEventListener('change', function () { runFind(el.findInput.value, true); });

    el.btnStats.addEventListener('click', dialogStats);
    el.btnSettings.addEventListener('click', dialogSettings);
    el.btnHelp.addEventListener('click', dialogHelp);
    el.restOk.addEventListener('click', function () { el.restTip.hidden = true; });

    /* 滚动：滚动模式直接记录位置；页模式额外做「对齐到整页」+ 滚轮翻页优化 */
    var snapTimer = 0;
    el.reader.addEventListener('scroll', function () {
      onScroll();
      if (!isPaged()) return;
      clearTimeout(snapTimer);
      snapTimer = setTimeout(function () {
        if (!isPaged()) return;
        var m = pageMetrics();
        var k = Math.round(el.reader.scrollLeft / m.step);
        var target = Math.min(m.maxScroll, k * m.step);
        if (Math.abs(el.reader.scrollLeft - target) > 2) el.reader.scrollLeft = target;
        S.pageIndex = Math.max(0, Math.min(m.pages - 1, k));
        updateStatus();
      }, 180);
    }, { passive: true });

    /* 页模式下的滚轮：浏览器默认只做竖向滚动（页模式里等于没反应），
       所以自己把滚轮转成翻页，并加 260ms 锁避免一次手势翻好几页。 */
    var wheelAcc = 0, wheelLock = 0;
    el.reader.addEventListener('wheel', function (e) {
      if (!isPaged() || !S.doc) return;
      e.preventDefault();
      if (Date.now() < wheelLock) { wheelAcc = 0; return; }
      var d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      wheelAcc += d;
      if (Math.abs(wheelAcc) >= 40) {
        flipPages(wheelAcc > 0 ? 1 : -1, true);
        wheelAcc = 0;
        wheelLock = Date.now() + 260;
      }
    }, { passive: false });

    window.addEventListener('resize', function () {
      if (isPaged()) {
        var prev = S.pageIndex || 0;
        layoutPages();
        goToPage(prev, false);
      } else {
        var r = S.ratio;
        layoutPages();
        scrollToRatio(r);
      }
    });

    /* 拖放打开 */
    var dz = 0;
    window.addEventListener('dragenter', function (e) {
      if (!e.dataTransfer || !e.dataTransfer.types || e.dataTransfer.types.indexOf('Files') < 0) return;
      dz++;
      el.app.classList.add('dragging');
    });
    window.addEventListener('dragover', function (e) { e.preventDefault(); });
    window.addEventListener('dragleave', function () { if (--dz <= 0) el.app.classList.remove('dragging'); });
    window.addEventListener('drop', function (e) {
      e.preventDefault();
      el.app.classList.remove('dragging');
      dz = 0;
      var files = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []);
      if (files.length) openFile(files[0]);
    });

    /* 键盘 */
    window.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      var typing = tag === 'input' || tag === 'textarea' || tag === 'select';
      if (typing && e.key !== 'Escape') return;

      var hit = Keys.match(e);
      if (!hit) {
        if (e.key === '+' || e.key === '=') { setSpeed(S.settings.autoSpeed + 1); e.preventDefault(); }
        else if (e.key === '-' || e.key === '_') { setSpeed(S.settings.autoSpeed - 1); e.preventDefault(); }
        return;
      }
      if (typing && e.key === 'Escape') { toggleFind(false); return; }
      if (!performAction(hit.action)) return;
      e.preventDefault();
    });
  }

  /** 执行快捷键动作；返回 false 表示未处理（保留浏览器默认）。 */
  function performAction(action) {
    switch (action) {
      case 'scroll-line-down': lineStep(1); return true;
      case 'scroll-line-up': lineStep(-1); return true;
      case 'page-down': flipPages(1, true); return true;
      case 'page-up': flipPages(-1, true); return true;
      case 'page-down-fast': flipPages(2, true); return true;
      case 'doc-start': scrollToRatio(0); onScroll(); return true;
      case 'doc-end': scrollToRatio(1); onScroll(); return true;
      case 'stop-auto': stopAuto(); toggleFind(false); return true;
      case 'speed-up': setSpeed(S.settings.autoSpeed + 1); return true;
      case 'speed-down': setSpeed(S.settings.autoSpeed - 1); return true;
      case 'toggle-filebar': toggleShelf(); return true;
      case 'open': el.fileInput.click(); return true;
      case 'list-file': toggleShelf(true); return true;
      case 'open-clipboard': el.btnPaste.click(); return true;
      case 'close-file':
        S.doc = null; S.bookId = null; el.paper.textContent = '';
        el.empty.hidden = false; updateStatus(); return true;
      case 'save-as': {
        if (!S.doc) return true;
        var blob = new Blob([S.doc.text], { type: 'text/plain;charset=utf-8' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = (S.fileName || 'readbook') .replace(/\.[^.]+$/, '') + '.utf8.txt';
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        toast('已导出 UTF-8 副本');
        return true;
      }
      case 'find': toggleFind(true); return true;
      case 'find-next': toggleFind(true); findStep(1); return true;
      case 'find-prev': findStep(-1); return true;
      case 'add-bookmark': addBookmark(); return true;
      case 'toggle-bookmarks': dialogBookmarks(); return true;
      case 'goto': dialogGoto(); return true;
      case 'print': window.print(); return true;
      case 'toggle-edit': localEdit(); return true;
      case 'toggle-mode': {
        var order = ['scroll', 'page', 'double'];
        var i = order.indexOf(S.settings.viewMode);
        S.settings.viewMode = order[(i + 1) % order.length];
        store.saveSettings(S.settings);
        applyTheme(); render(S.ratio, true);
        toast('模式：' + ({ scroll: '行模式', page: '页模式', double: '双页模式' })[S.settings.viewMode]);
        return true;
      }
      case 'cycle-theme': {
        S.themeIndex = (S.themeIndex + 1) % S.themes.length;
        applyTheme();
        toast('方案：' + currentTheme().name);
        return true;
      }
      case 'toggle-fullscreen': {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
        return true;
      }
      case 'toggle-settings': dialogSettings(); return true;
      case 'toggle-stats': dialogStats(); return true;
      case 'open-recent-first': {
        var lib = store.library();
        if (lib.length) openBook(lib[0].id); else toast('书架为空');
        return true;
      }
      case 'delete-file': {
        if (S.bookId) { store.removeBook(S.bookId); renderShelf(); toast('已从书架移除（浏览器不能删本地文件）'); }
        return true;
      }
      default:
        if (/^speed-[1-9]$/.test(action)) { setSpeed(Number(action.slice(6))); return true; }
        if (/^size-[0-4]$/.test(action)) {
          S.settings.sizeIndex = Number(action.slice(5));
          applyTheme(); render(S.ratio, true);
          toast('字号档 ' + (S.settings.sizeIndex + 1));
          return true;
        }
        return false;
    }
  }

  /* ==================================================================== 计时 */
  function startClock() {
    setInterval(function () {
      var now = Date.now();
      var dt = now - S.lastTick;
      S.lastTick = now;
      if (document.hidden || !S.doc) return;
      if (now - S.session.lastActive > 120000) return;   // 2 分钟无操作视为离开
      S.session.ms += dt;
      store.addReadingTime(dt, now);
      updateStatus();
      var limit = (S.settings.restReminderMin || 45) * 60000;
      if (S.session.ms > limit && el.restTip.hidden) {
        el.restTip.hidden = false;
        el.restTip.querySelector('strong').textContent = '已经阅读 ' + Math.round(limit / 60000) + ' 分钟';
        S.session.ms = 0;
      }
    }, 5000);

    ['keydown', 'mousemove', 'wheel', 'touchstart', 'click'].forEach(function (ev) {
      window.addEventListener(ev, function () { S.session.lastActive = Date.now(); }, { passive: true });
    });
  }

  /* ==================================================================== 启动 */
  function boot() {
    buildThemes([]);
    el.selEncoding.innerHTML = Enc.list.map(function (e) {
      return '<option value="' + e + '">' + (e === 'auto' ? '自动判断' : Enc.label(e)) + '</option>';
    }).join('');
    el.selEncoding.value = 'auto';
    el.selSize.innerHTML = [0, 1, 2, 3, 4].map(function (i) {
      return '<option value="' + i + '">' + ['最小', '较小', '中', '较大', '最大'][i] + '</option>';
    }).join('');
    el.selSize.value = String(S.settings.sizeIndex);
    if (!S.settings.showStatus) el.statusbar.style.display = 'none';

    // 自检/截图用的 URL 开关：?mode=page|double|scroll&size=0..4&theme=<序号>
    var q = new URLSearchParams(location.search);
    if (/^(scroll|page|double)$/.test(q.get('mode') || '')) S.settings.viewMode = q.get('mode');
    if (q.get('size') != null && /^[0-4]$/.test(q.get('size'))) S.settings.sizeIndex = Number(q.get('size'));
    if (q.get('theme') != null && /^\d+$/.test(q.get('theme'))) {
      var ti = Number(q.get('theme'));
      if (ti >= 0 && ti < S.themes.length) S.themeIndex = ti;
    }

    applyTheme();
    bindEvents();
    startClock();
    renderShelf();
    updateStatus();


    // ?demo=1 打开自检样章；?demo=<段数> 生成指定长度的样章（用于分页/查找验收）
    if (q.get('demo')) {
      var paras = parseInt(q.get('demo'), 10) || 1;
      var lines = [
        '第一回 现代版自检',
        '',
        '　　这是一段用于自检的示例文本，用来验证排版、翻页、查找与编码处理是否正常。',
        '　　空格翻页，方向键上下移动，1~9 调整自动滚屏速度，Esc 停止自动滚屏。',
        '　　编码识别：把 GBK 文本拖进来，状态栏应当显示「GB18030 / GBK / GB2312」。',
        '　　方案切换：右上角「方案」下拉，前 4 套是现代方案，其余为 1999 年原版出厂方案。',
        ''
      ];
      for (var pi = 1; pi < paras; pi++) {
        lines.push('　　第 ' + (pi + 1) + ' 段自检文本：山间明月，江上清风，读书之乐乐何如，绿满窗前草不除。' +
          '这一段用于把文档撑到足够长，以便验证翻页、百分比定位与阅读位置记忆是否准确。');
        if (pi % 8 === 0) lines.push('');
      }
      openBytes(new TextEncoder().encode(lines.join('\n')), 'demo.txt', 'utf-8');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
