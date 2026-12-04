/**
 * chapters.js — 智能分段：标题识别 + 按章节切分
 *
 * 移植自 legado（阅读 3.0）的 txtTocRule 机制：
 *   - app/src/main/assets/defaultData/txtTocRule.json  的 25 条默认规则
 *   - app/src/main/java/io/legado/app/model/localBook/TextFile.kt
 *       的 getTocRule() 自动择优算法 + analyze() 分段模型
 *   - app/src/main/java/io/legado/app/help/book/ContentProcessor.kt
 *       的 sameTitleLineMatcher「移除重复标题」规则
 *
 * 来源：https://github.com/LegadoTeam/legado
 * 许可：本文件的移植部分遵循上游 GPL-3.0（详见仓库根目录 NOTICE.md）
 *
 * 与 legado 的差异（JS 适配）：
 *   - JS 不支持变长后行断言 (?<=...{0,4})，相关规则改写为捕获组方案；
 *   - 用字符偏移而非字节偏移，天然兼容 Doc 的 lineAtChar/ratioAtChar；
 *   - 支持多套规则「切换」与「合并」，这是原项目没有的增强。
 *
 * 纯函数、无 DOM 依赖，可在 Node 中单测。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RBChapters = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- 默认规则
  // 逐字抄自 legado txtTocRule.json；enable=false 的保留并标注，供「合并」档使用。
  // pattern 已改为 JS 可执行：变长 lookbehind 用捕获组替代，末尾 $ 配合 m 标志。
  var BUILTIN = [
    { id: -1,  name: '目录(去空白)',        enable: true,  pattern: '(?:^|[　\\s])((?:序章|楔子|正文(?!完|结)|终章|后记|尾声|番外|第\\s{0,4}[\\d〇零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]+?\\s{0,4}(?:章|节(?!课)|卷|集(?![合和]))).{0,30})$', group: 1 },
    { id: -2,  name: '目录',                enable: true,  pattern: '^[ 　\\t]{0,4}(?:序章|楔子|正文(?!完|结)|终章|后记|尾声|番外|第\\s{0,4}[\\d〇零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]+?\\s{0,4}(?:章|节(?!课)|卷|集(?![合和])|部(?![分赛游])|篇(?!张))).{0,30}$' },
    { id: -3,  name: '目录(匹配简介)',      enable: false, pattern: '(?:^|[　\\s])((?:(?:内容|文章)?简介|文案|前言|序章|楔子|正文(?!完|结)|终章|后记|尾声|番外|第\\s{0,4}[\\d〇零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]+?\\s{0,4}(?:章|节(?!课)|卷|集(?![合和])|部(?![分赛游])|回(?![合来事去])|场(?![和合比电是])|篇(?!张))).{0,30})$', group: 1 },
    { id: -4,  name: '目录(古典轻小说)',    enable: false, pattern: '^[ 　\\t]{0,4}(?:序章|楔子|正文(?!完|结)|终章|后记|尾声|番外|第\\s{0,4}[\\d〇零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]+?\\s{0,4}(?:章|节(?!课)|卷|集(?![合和])|部(?![分赛游])|回(?![合来事去])|场(?![和合比电是])|话|篇(?!张))).{0,30}$' },
    { id: -5,  name: '纯数字标题',          enable: false, pattern: '(?:^|[　\\s])(\\d+\\.?[ 　\\t]{0,4})$', group: 1 },
    { id: -6,  name: '大写数字标题',        enable: false, pattern: '(?:^|[　\\s])([零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]{1,12}[ 　\\t]{0,4})$', group: 1 },
    { id: -7,  name: '数字混合标题',        enable: false, pattern: '(?:^|[　\\s])([零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟\\d]{1,12}[ 　\\t]{0,4})$', group: 1 },
    { id: -8,  name: '数字+分隔符',         enable: true,  pattern: '^[ 　\\t]{0,4}\\d{1,5}[:：,.， 、_—\\-].{1,30}$' },
    { id: -9,  name: '大写数字+分隔符',     enable: true,  pattern: '^[ 　\\t]{0,4}(?:序章|楔子|正文(?!完|结)|终章|后记|尾声|番外|[零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]{1,8}章?)[ 、_—\\-].{1,30}$' },
    { id: -10, name: '数字混合+分隔符',     enable: false, pattern: '^[ 　\\t]{0,4}(?:序章|楔子|正文(?!完|结)|终章|后记|尾声|番外|[零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]{1,8}章?[ 、_—\\-]|\\d{1,5}章?[:：,.， 、_—\\-]).{0,30}$' },
    { id: -11, name: '正文标题/序号',       enable: true,  pattern: '^[ 　\\t]{0,4}正文[ 　]{1,4}.{0,20}$' },
    { id: -12, name: 'Chapter/Section/Part',enable: true,  pattern: '^[ 　\\t]{0,4}(?:[Cc]hapter|[Ss]ection|[Pp]art|ＰＡＲＴ|[Nn][oO][.、]|[Ee]pisode|(?:内容|文章)?简介|文案|前言|序章|楔子|正文(?!完|结)|终章|后记|尾声|番外)\\s{0,4}\\d{1,4}.{0,30}$' },
    { id: -13, name: 'Chapter(去简介)',     enable: false, pattern: '^[ 　\\t]{0,4}(?:[Cc]hapter|[Ss]ection|[Pp]art|ＰＡＲＴ|[Nn][Oo]\\.|[Ee]pisode)\\s{0,4}\\d{1,4}.{0,30}$' },
    { id: -14, name: '特殊符号+序号',       enable: true,  pattern: '(?:^|[\\s　])([【〔〖「『〈［\\[](?:第|[Cc]hapter)[\\d零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]{1,10}[章节].{0,20})$', group: 1 },
    { id: -15, name: '特殊符号标题(成对)',  enable: false, pattern: '^[\\s　]{0,4}(?:[\\[〈「『〖〔《（【\\(].{1,30}[\\)】）》〕〗』」〉\\]]?|(?:内容|文章)?简介|文案|前言|序章|楔子|正文(?!完|结)|终章|后记|尾声|番外)[ 　]{0,4}$' },
    { id: -16, name: '特殊符号标题(单个)',  enable: true,  pattern: '^[\\s　]{0,4}(?:[☆★✦✧].{1,30}|(?:内容|文章)?简介|文案|前言|序章|楔子|正文(?!完|结)|终章|后记|尾声|番外)[ 　]{0,4}$' },
    { id: -17, name: '章/卷+序号',          enable: true,  pattern: '^[ \\t　]{0,4}(?:(?:内容|文章)?简介|文案|前言|序章|楔子|正文(?!完|结)|终章|后记|尾声|番外|[卷章][\\d零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]{1,8})[ 　]{0,4}.{0,30}$' },
    { id: -18, name: '顶格短标题',          enable: false, pattern: '^\\S.{1,20}$' },
    { id: -19, name: '双标题(前向)',        enable: false, pattern: '^[ \\t　]{0,4}(第[\\d〇零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]{1,8}章.{0,30})$(?=[\\s　]{0,8}第[\\d〇零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]{1,8}章)', group: 1 },
    { id: -20, name: '双标题(后向)',        enable: false, pattern: '^[ \\t　]{0,4}(第[\\d〇零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]{1,8}章.{0,30})$', group: 1 },
    { id: -21, name: '书名+括号序号',       enable: true,  pattern: '^[一-龥]{1,20}[ 　\\t]{0,4}[(（][\\d〇零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]{1,8}[)）][ 　\\t]{0,4}$' },
    { id: -22, name: '书名+序号',           enable: true,  pattern: '^[一-龥]{1,20}[ 　\\t]{0,4}[\\d〇零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]{1,8}[ 　\\t]{0,4}$' },
    { id: -23, name: '等号包围标题',        enable: false, pattern: '(?:\\={3,6})(.{1,40}?)(?=\\=)', group: 1 },
    { id: -24, name: '分节阅读',            enable: true,  pattern: '^[ 　\\t]{0,4}((?:.{0,15}分[页节章段]阅读[-_ ]|第\\s{0,4}[\\d零一二两三四五六七八九十百千万]{1,6}\\s{0,4}[页节]).{0,30})$', group: 1 },
    { id: -25, name: '通用规则(激进)',      enable: false, pattern: '^.{0,6}(?:[引楔]子|正文(?!完|结)|[引序前]言|[序终]章|扉页|[上中下][部篇卷]|卷首语|后记|尾声|番外|={2,4}|第\\s{0,4}[\\d〇零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]+?\\s{0,4}(?:章|节(?!课)|卷|页[、 　]|集(?![合和])|部(?![分是门落])|篇(?!张))).{0,40}$|^.{0,6}[\\d〇零一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟a-z]{1,8}[、. 　].{0,20}$' },
    // 来自 legado ContentProcessor.kt 的 sameTitleLineMatcher：不是标题匹配规则，
    // 而是「章节正文开头重复出现书名/章节标题时删掉那一行」的处理规则。
    { id: -26, name: '移除重复标题（legado）', kind: 'removeDuplicateTitle', enable: true,
      pattern: '^(?:\\s|\\p{P}|书名)*标题[\\t\\x0B\\f\\p{Zs}]*(?:(?:\\r\\n|\\r|\\n)\\s*|$)',
      note: '对应 legado: ^(\\s|\\p{P}|$namePattern)*$titlePattern[\\t\\x0B\\f\\p{Zs}]*(?:(?:\\r\\n|\\r|\\n)\\s*|$)' }
  ];

  var DEFAULT_RULESETS = [
    { id: 'legado-default', name: 'legado 默认（推荐）', mode: 'enabled', rules: BUILTIN.filter(function (r) { return r.enable; }) },
    { id: 'legado-all',     name: 'legado 全部（含激进规则）', mode: 'all', rules: BUILTIN.slice() }
  ];

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /** 安全编译正则；非法规则返回 null，不中断整体流程。 */
  function compile(rule) {
    if (!rule) return null;
    var p = typeof rule === 'string' ? rule : rule.pattern;
    var flags = typeof rule === 'string' ? 'gm' : (rule.flags || 'gm');
    if (flags.indexOf('m') < 0) flags += 'm';
    if (flags.indexOf('g') < 0) flags += 'g';
    try { return new RegExp(p, flags); } catch (e) { return null; }
  }

  /** 从正则匹配结果中取标题文本与起点偏移。 */
  function matchedTitle(m, rule) {
    var g = rule && rule.group;
    var raw = (g && m[g] != null) ? m[g] : m[0];
    var title = String(raw).replace(/^[\s　]+|[\s　]+$/g, '');
    if (!title) return null;
    // 变长 lookbehind 改写后 m[0] 可能含前置空白；用 title 在 m[0] 中定位真实起点
    var at = 0;
    if (g && m[0] !== raw) {
      var i = m[0].lastIndexOf(raw);
      if (i >= 0) at = i;
    }
    return { title: title, start: m.index + at, end: m.index + m[0].length };
  }

  /**
   * legado getTocRule() 的 JS 版：逐条试匹配，挑出「有效标题最多、误判最少」的一条。
   * 判据：csNum >= numE*3 且 csNum > maxNum+2；>70 提前结束。
   */
  function detectRule(text, rules) {
    var maxNum = -1, best = null, bestHits = null;
    var fallbackNum = -1, fallbackRule = null, fallbackHits = null;
    var sample = String(text || '').slice(0, 512 * 1024);
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (rule.kind && rule.kind !== 'title') continue;   // 处理规则不参与标题择优
      var re = compile(rule);
      if (!re) continue;
      var start = 0, csNum = 0, numE = 0, lastTitle = null;
      var hits = [];
      var m, guard = 0;
      re.lastIndex = 0;
      while ((m = re.exec(sample)) !== null) {
        if (++guard > 20000) break;
        if (m[0].length === 0) { re.lastIndex++; continue; }
        var t = matchedTitle(m, rule);
        var contentLength = t.start - start;
        if (start === 0 || contentLength > 1000) {
          if (t.title) {
            lastTitle = t.title; csNum++; start = t.end; hits.push(t);
          }
        } else if (contentLength < 100) {
          numE++;   // legado：不足 100 字的间隔通常是误判（卷/对话）
        }
      }
      // 记录「命中最多」的规则作为兜底：短文本可能所有规则的间隔都 <1000 字，
      // 此时 legado 的阈值判定会全部落空，但我们仍需给出合理的分段结果。
      if (csNum > fallbackNum) { fallbackNum = csNum; fallbackRule = rule; fallbackHits = hits; }
      if (csNum >= numE * 3 && csNum > maxNum + 2) {
        maxNum = csNum; best = rule; bestHits = hits;
        if (maxNum > 70) break;
      }
    }
    if (!best && fallbackRule) {
      // 短文本兜底：用该规则的全部命中（不再按 1000 字间隔过滤）
      return { rule: fallbackRule, count: fallbackNum, hits: collect(sample, fallbackRule), fallback: true };
    }
    return { rule: best, count: maxNum < 0 ? 0 : maxNum, hits: bestHits };
  }

  /**
   * 解析规则集配置，得到实际参与分段的规则数组。
   * cfg:
   *   sets        [{id,name,rules:[{id,name,pattern,flags,group,enable}]}]
   *   activeSet   当前规则集 id（切换）
   *   mode        'set' | 'merge' | 'auto'  —— 单套 / 合并所有启用套 / 自动择优
   *   customRules 用户当前编辑的临时规则（追加）
   */
  function resolveRules(cfg) {
    var c = cfg || {};
    var sets = c.sets && c.sets.length ? c.sets : DEFAULT_RULESETS;
    var active = c.activeSet || sets[0].id;
    var out = [];
    var seen = {};
    function add(r) {
      if (!r || !r.pattern) return;
      var key = (r.kind || 'title') + '|' + String(r.pattern) + '|' + (r.flags || 'gm');
      if (seen[key]) return;
      seen[key] = 1;
      out.push(clone(r));
    }
    if (c.mode === 'merge') {
      sets.forEach(function (s) {
        if (s && s.enabled !== false) (s.rules || []).forEach(add);
      });
    } else {
      var found = sets.filter(function (s) { return s.id === active; })[0] || sets[0];
      if (found && found.mode === 'all') {
        (found.rules || []).forEach(add);
      } else if (found && found.mode === 'enabled') {
        (found.rules || []).forEach(function (r) { if (r.enable !== false) add(r); });
      } else {
        (found && found.rules || []).forEach(add);
      }
    }
    (c.customRules || []).forEach(add);
    return out;
  }

  /**
   * 按标题规则切分文本。
   * @param {string} text
   * @param {object} cfg 见 resolveRules；另有 manualRule（直接指定一条规则，跳过择优）
   * @returns {{segments:Array, rule:object, ruleName:string, counts:object}}
   */
  function escapeRegex(s) { return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /**
   * legado sameTitleLineMatcher 的 JS 版：
   *   ^(\s|\p{P}|$namePattern)*$titlePattern[\t\x0B\f\p{Zs}]*(?:(?:\r\n|\r|\n)\s*|$)
   * 在每个标题之后检查正文开头是否重复了书名/标题行，命中则删除该行。
   */
  function sameTitleRegExp(title, bookName) {
    var t = escapeRegex(title).replace(/[ \u3000]+/g, '\\s*');
    var name = bookName ? '(?:' + escapeRegex(bookName).replace(/[ \u3000]+/g, '\\s*') + '|)' : '';
    try {
      // 与 legado 一致：^ 锚定「下一行行首」，前缀只吃该行的空白/标点/书名。
      // m 让 ^ 匹配行首，y 保证只测试 lastIndex 处这一行。
      return new RegExp('^(?:[ \\t\\u3000\\p{P}]|' + name + ')*' + t +
        '[\\t\\x0B\\f\\p{Zs}]*(?:(?:\\r\\n|\\r|\\n)\\s*|$)', 'muy');
    } catch (e) { return null; }
  }

  /** 返回剔除重复标题后的文本与同步偏移后的命中列表。 */
  function removeDuplicateTitles(text, hits, cfg) {
    var edits = [];
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i];
      if (!h.title || h.end > text.length) continue;
      var re = sameTitleRegExp(h.title, cfg && cfg.bookName);
      if (!re) continue;
      var nl = text.indexOf('\n', h.end);
      if (nl < 0) continue;
      var start = nl + 1;                 // 只检查标题之后的下一行
      re.lastIndex = start;
      var m = re.exec(text);
      if (!m || m.index !== start || re.lastIndex <= m.index) continue;
      // 不能吞掉「另一个不同的标题」；同名标题本身就是重复项，允许删除
      var swallows = false;
      for (var j = 0; j < hits.length; j++) {
        var x = hits[j];
        if (x !== h && x.title !== h.title && x.start >= m.index && x.start < re.lastIndex) { swallows = true; break; }
      }
      if (swallows) continue;
      edits.push({ start: m.index, end: re.lastIndex });
    }
    if (!edits.length) return { text: text, hits: hits, removed: 0 };

    edits.sort(function (a, b) { return a.start - b.start; });
    var merged = [];
    edits.forEach(function (e) {
      var last = merged[merged.length - 1];
      if (last && e.start < last.end) last.end = Math.max(last.end, e.end);
      else merged.push({ start: e.start, end: e.end });
    });
    edits = merged;

    function shift(pos) {
      var d = 0;
      for (var i = 0; i < edits.length; i++) {
        if (edits[i].end <= pos) d += edits[i].end - edits[i].start;
        else break;
      }
      return d;
    }
    function isDuplicateHit(h) {
      for (var i = 0; i < edits.length; i++) {
        if (h.start >= edits[i].start && h.start < edits[i].end) return true;
      }
      return false;
    }
    var adjusted = hits.filter(function (h) { return !isDuplicateHit(h); }).map(function (h) {
      var o = {
        title: h.title, start: h.start - shift(h.start), end: h.end - shift(h.end),
        level: h.level, isPreamble: h.isPreamble
      };
      if (h.titleEnd != null) o.titleEnd = h.titleEnd - shift(h.titleEnd);
      return o;
    });
    var out = text;
    for (var k = edits.length - 1; k >= 0; k--) {
      out = out.slice(0, edits[k].start) + out.slice(edits[k].end);
    }
    return { text: out, hits: adjusted, removed: edits.length };
  }

  function split(text, cfg) {
    var c = cfg || {};
    var rules = resolveRules(c);
    var titleRules = rules.filter(function (r) { return !r.kind || r.kind === 'title'; });
    var s = String(text == null ? '' : text);
    var result;
    if (c.manualRule && c.manualRule.pattern) {
      result = { rule: c.manualRule, count: 0, hits: collect(s, c.manualRule) };
    } else if (c.mode === 'auto' || !c.mode) {
      result = detectRule(s, titleRules);
      if (!result.rule && titleRules.length) result = { rule: titleRules[0], count: 0, hits: collect(s, titleRules[0]) };
    } else {
      var all = [];
      titleRules.forEach(function (r) { collect(s, r).forEach(function (h) { all.push(h); }); });
      all.sort(function (a, b) { return a.start - b.start || b.end - a.end; });
      result = { rule: null, count: all.length, hits: dedupeHits(all) };
    }
    var hits = result.hits || [];
    // legado「移除重复标题」：章节正文开头若重复书名/标题行则删除
    var dupRule = rules.filter(function (r) { return r.kind === 'removeDuplicateTitle' && r.enable !== false; })[0];
    var dupInfo = { removed: 0 };
    if (dupRule && hits.length) {
      var d = removeDuplicateTitles(s, hits, c);
      hits = d.hits;
      s = d.text;
      dupInfo.removed = d.removed;
    }
    var segments = [];
    var cursor = 0;
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i];
      if (h.start < cursor) continue;
      if (h.start > cursor) {
        segments.push({ title: segments.length === 0 ? '前言' : '（节选）', start: cursor, end: h.start, level: 1, isPreamble: true });
      }
      segments.push({ title: h.title, start: h.start, end: h.end, level: h.level || 1, isPreamble: false, titleEnd: h.end });
      cursor = h.end;
    }
    if (cursor < s.length) {
      segments.push({ title: segments.length === 0 ? '正文' : '（节选）', start: cursor, end: s.length, level: 1, isPreamble: true });
    }
    // 补上每段的正文起点（标题行之后）与下一章边界
    segments.forEach(function (seg, i) {
      seg.contentStart = seg.titleEnd != null ? seg.titleEnd : seg.start;
      seg.next = i + 1 < segments.length ? segments[i + 1].start : s.length;
    });
    return {
      text: s,
      segments: segments,
      rule: result.rule,
      ruleName: result.rule ? (result.rule.name || result.rule.pattern) : '多规则合并',
      removedDuplicateTitles: dupInfo.removed,
      counts: { titles: segments.filter(function (x) { return !x.isPreamble; }).length, segments: segments.length, candidates: result.count }
    };
  }

  function collect(text, rule) {
    if (rule && rule.kind && rule.kind !== 'title') return [];
    var re = compile(rule), out = [], m, guard = 0;
    if (!re) return out;
    while ((m = re.exec(text)) !== null) {
      if (++guard > 20000) break;
      if (m[0].length === 0) { re.lastIndex++; continue; }
      var t = matchedTitle(m, rule);
      if (t) out.push(t);
    }
    return dedupeHits(out);
  }

  function dedupeHits(hits) {
    var out = [];
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i];
      if (h.start < 0 || h.end > (hits.__len || Infinity)) { /* noop */ }
      if (out.length && h.start < out[out.length - 1].end) {
        if (h.end > out[out.length - 1].end) out[out.length - 1].end = h.end;
        continue;
      }
      out.push(h);
    }
    return out;
  }

  /** 章节目录：只保留真正的标题段，附阅读比例（直接喂给 Doc.ratioAtChar 的语义）。 */
  function toc(segments, totalChars) {
    var n = totalChars || 1;
    return segments.filter(function (s) { return !s.isPreamble; }).map(function (s) {
      return { title: s.title, start: s.start, ratio: Math.max(0, Math.min(1, s.start / n)), level: s.level || 1 };
    });
  }

  return {
    BUILTIN: BUILTIN,
    DEFAULT_RULESETS: DEFAULT_RULESETS,
    compile: compile,
    detectRule: detectRule,
    resolveRules: resolveRules,
    split: split,
    collect: collect,
    toc: toc,
    removeDuplicateTitles: removeDuplicateTitles,
    sameTitleRegExp: sameTitleRegExp
  };
});
