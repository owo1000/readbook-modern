/**
 * encoding.js — 文本编码识别与解码
 *
 * 对应原版 ReadBook 的「自动判断编码 / BIG5(&B) / 简体」能力：
 *   - 原版仅区分 GB2312 与 BIG5（配置项 NotAutoBig5），并支持 UTF-8/Unicode。
 *   - 现代版扩展到 GB18030（GB2312/GBK 的超集）、Big5、UTF-8、UTF-16LE/BE、
 *     并提供无 BOM 的 UTF-16 启发式识别。
 *
 * 设计原则：可离线、无依赖、可在 Node 中单测（TextDecoder 在 Node 18+ 全局可用）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RBEncoding = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var COMMON_CN =
    '的一是了我不人在他有这个上们来到时大地为子中你说生国年着就那和要她出也得里后自以会家可下而过天去能对小多然于心学么之都好看起发当没成只如事把还用第样道想作种开美总从无情己面最女但现前些所同日手又行意动方期它头经长儿回位分爱老因很给名法间斯知世什两次使身者被高已亲其进此话常与活正感' +
    '见明问力理尔点文几定本公特做外孩相西果走将月十实向声车全信重三机工物气每并别真打太新比才便夫再书部水像眼等体却加电主界门利海受听表德少克代员许稜先口由死安写性马光白或住难望教命花结乐色更拉东神记处让母父应直字场平报友关放至张认接告入笑内英军候民岁往何度山觉路带万男边风解叫任金快原吃妈变通师立象数四失满战远格士音轻目条呢病始达深完今提求清王化空业思切怎非找片罗钱紶吗语元喜曾离飞科言干流欢约各即指合反题必该论交终林请医晚制球决窢传画保读运及则房早院量苦火布品近坐产答星精视五连司巴';

  var COMMON = Object.create(null);
  for (var i = 0; i < COMMON_CN.length; i++) COMMON[COMMON_CN.charAt(i)] = true;

  var LABELS = {
    'utf-8': 'UTF-8',
    'gb18030': 'GB18030 / GBK / GB2312',
    'big5': 'Big5',
    'utf-16le': 'UTF-16 LE',
    'utf-16be': 'UTF-16 BE'
  };

  function label(enc) { return LABELS[enc] || enc; }

  function toBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (typeof data === 'string') {
      var out = new Uint8Array(data.length);
      for (var i = 0; i < data.length; i++) out[i] = data.charCodeAt(i) & 0xff;
      return out;
    }
    if (data && data.buffer instanceof ArrayBuffer) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    return new Uint8Array(0);
  }

  function tryDecode(bytes, enc, fatal) {
    // TextDecoder('utf-16be') 在部分老引擎不支持，做兜底交换字节
    try {
      return new TextDecoder(enc, { fatal: !!fatal }).decode(bytes);
    } catch (e) {
      if (enc === 'utf-16be') {
        var swapped = new Uint8Array(bytes.length);
        for (var i = 0; i + 1 < bytes.length; i += 2) {
          swapped[i] = bytes[i + 1];
          swapped[i + 1] = bytes[i];
        }
        try {
          return new TextDecoder('utf-16le', { fatal: !!fatal }).decode(swapped);
        } catch (e2) { return null; }
      }
      return null;
    }
  }

  /** 给一段已解码文本打分：常用汉字越多、替换符越少，分越高。 */
  function scoreText(text) {
    var score = 0, n = Math.min(text.length, 200000);
    for (var i = 0; i < n; i++) {
      var c = text.charCodeAt(i);
      if (c === 0xfffd) { score -= 25; continue; }
      if (c < 0x80) {
        if (c === 9 || c === 10 || c === 13) score += 1;
        else if (c >= 0x20) score += 1;
        else score -= 5;                 // 控制字符：几乎必然是错编码
        continue;
      }
      if (c >= 0x4e00 && c <= 0x9fff) { score += COMMON[text.charAt(i)] ? 6 : 3; continue; }
      if (c >= 0x3000 && c <= 0x303f) { score += 4; continue; }   // 中文标点
      if (c >= 0xff00 && c <= 0xffef) { score += 3; continue; }   // 全角
      if (c >= 0x3400 && c <= 0x4dbf) { score -= 4; continue; }   // 扩展 A：多半是误判
      if (c >= 0xe000 && c <= 0xf8ff) { score -= 15; continue; }  // 私用区：几乎必然误判
      if (c >= 0x2000 && c <= 0x206f) { score += 2; continue; }   // 通用标点
      if (c >= 0x2500 && c <= 0x257f) { score -= 2; continue; }   // 制表符
      if (c >= 0xac00 && c <= 0xd7af) { score += 1; continue; }   // 韩文（GB18030 可含）
      if (c >= 0x3040 && c <= 0x30ff) { score += 1; continue; }   // 日文假名
      score += 1;
    }
    return score;
  }

  function looksLikeUtf16NoBom(bytes) {
    var n = Math.min(bytes.length, 8192), evenZero = 0, oddZero = 0;
    for (var i = 0; i + 1 < n; i += 2) {
      if (bytes[i] === 0) evenZero++;
      if (bytes[i + 1] === 0) oddZero++;
    }
    var pairs = Math.floor(n / 2) || 1;
    if (oddZero / pairs > 0.3 && evenZero / pairs < 0.05) return 'utf-16le';
    if (evenZero / pairs > 0.3 && oddZero / pairs < 0.05) return 'utf-16be';
    return null;
  }

  /**
   * 识别编码（返回的 scores 便于在「编码信息」面板中解释判断依据）。
   * @param {Uint8Array|ArrayBuffer|Buffer} data
   * @returns {{encoding:string, confidence:number, scores:Object, bom:boolean}}
   */
  function detect(data) {
    var bytes = toBytes(data);
    if (!bytes.length) return { encoding: 'utf-8', confidence: 0, scores: {}, bom: false };

    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
      return { encoding: 'utf-8', confidence: 1, scores: {}, bom: true };
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe)
      return { encoding: 'utf-16le', confidence: 1, scores: {}, bom: true };
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff)
      return { encoding: 'utf-16be', confidence: 1, scores: {}, bom: true };

    var sample = bytes.subarray(0, 262144);

    var ascii = true;
    for (var i = 0; i < Math.min(sample.length, 65536); i++) {
      if (sample[i] > 0x7f) { ascii = false; break; }
    }
    if (ascii) return { encoding: 'utf-8', confidence: 0.9, scores: { ascii: 1 }, bom: false, ascii: true };

    var u16 = looksLikeUtf16NoBom(sample);
    if (u16) {
      var t16 = tryDecode(sample, u16, false);
      if (t16 && scoreText(t16) > 0) return { encoding: u16, confidence: 0.75, scores: { utf16: scoreText(t16) }, bom: false };
    }

    var utf8 = tryDecode(sample, 'utf-8', true);
    if (utf8 !== null) return { encoding: 'utf-8', confidence: 0.95, scores: { utf8: 'valid' }, bom: false };

    var scores = {};
    var best = null;
    ['gb18030', 'big5'].forEach(function (enc) {
      var txt = tryDecode(sample, enc, false);
      if (txt === null) return;
      var s = scoreText(txt);
      scores[enc] = s;
      if (!best || s > best.score) best = { encoding: enc, score: s };
    });

    if (!best) return { encoding: 'gb18030', confidence: 0.2, scores: scores, bom: false };
    var other = Object.keys(scores).filter(function (k) { return k !== best.encoding; })[0];
    var gap = other ? best.score - scores[other] : best.score;
    var denom = Math.abs(best.score) + 1;
    var confidence = Math.max(0.35, Math.min(0.99, 0.5 + (gap / denom) * 0.5));
    return { encoding: best.encoding, confidence: confidence, scores: scores, bom: false };
  }

  /** 按指定编码解码；encoding 为 'auto' 时先识别。 */
  function decode(data, encoding) {
    var bytes = toBytes(data);
    var info = { detected: null };
    if (!encoding || encoding === 'auto') {
      info.detected = detect(bytes);
      encoding = info.detected.encoding;
    }
    var start = 0;
    if (encoding === 'utf-8' && bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
    else if (encoding === 'utf-16le' && bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) start = 2;
    else if (encoding === 'utf-16be' && bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) start = 2;
    var text = tryDecode(bytes.subarray(start), encoding, false);
    if (text === null) text = tryDecode(bytes.subarray(start), 'utf-8', false) || '';
    return { text: text, encoding: encoding, detected: info.detected };
  }

  /* ------------------------------------------------------------------ 编码写出 */

  var REVERSE_CACHE = Object.create(null);

  /**
   * 运行时反查 GB18030 / Big5 的双字节码表。
   * 做法：把所有合法双字节序列顺序拼成一个字节流，整段交给 TextDecoder 解码。
   * 由于 GBK 区间的每个双字节序列都恰好对应一个码元，解码结果的第 i 个字符
   * 就对应第 i 个字节对 —— 一次解码即可建表，无需内置几十 KB 的映射表。
   * 注意第二字节避开 0x30~0x39（GB18030 四字节序列的标志），保证对齐。
   */
  function reverseTable(encoding) {
    if (REVERSE_CACHE[encoding]) return REVERSE_CACHE[encoding];
    var ranges = encoding === 'gb18030'
      ? [[0x81, 0xfe, 0x40, 0xfe]]
      : [[0x81, 0xfe, 0x40, 0x7e], [0xa1, 0xfe, 0xa1, 0xfe]];
    var chunks = [], total = 0, r, a, b;
    for (var k = 0; k < ranges.length; k++) {
      r = ranges[k];
      var arr = [];
      for (a = r[0]; a <= r[1]; a++) {
        for (b = r[2]; b <= r[3]; b++) {
          if (b === 0x7f) continue;
          arr.push(a, b);
        }
      }
      chunks.push(Uint8Array.from(arr));
      total += arr.length;
    }
    var stream = new Uint8Array(total), pos = 0;
    for (var j = 0; j < chunks.length; j++) { stream.set(chunks[j], pos); pos += chunks[j].length; }
    var decoded = new TextDecoder(encoding, { fatal: false }).decode(stream);
    var map = Object.create(null);
    pos = 0;
    for (var m = 0; m < ranges.length; m++) {
      r = ranges[m];
      for (a = r[0]; a <= r[1]; a++) {
        for (b = r[2]; b <= r[3]; b++) {
          if (b === 0x7f) continue;
          var code = decoded.charCodeAt(pos++);
          if (code && code !== 0xfffd && map[code] === undefined) map[code] = [a, b];
        }
      }
    }
    REVERSE_CACHE[encoding] = map;
    return map;
  }

  var BOMS = {
    'utf-8': [0xef, 0xbb, 0xbf],
    'utf-16le': [0xff, 0xfe],
    'utf-16be': [0xfe, 0xff]
  };

  /** 另存对话框中可选的目标编码。 */
  var SAVE_ENCODINGS = [
    { value: 'utf-8', label: 'UTF-8（无 BOM）', encoding: 'utf-8', bom: false },
    { value: 'utf-8-bom', label: 'UTF-8（带 BOM）', encoding: 'utf-8', bom: true },
    { value: 'gb18030', label: 'GB18030 / GBK / GB2312', encoding: 'gb18030', bom: false },
    { value: 'big5', label: 'Big5（繁体）', encoding: 'big5', bom: false },
    { value: 'utf-16le', label: 'UTF-16 LE（带 BOM）', encoding: 'utf-16le', bom: true },
    { value: 'utf-16be', label: 'UTF-16 BE（带 BOM）', encoding: 'utf-16be', bom: true }
  ];

  function saveEncoding(value) {
    for (var i = 0; i < SAVE_ENCODINGS.length; i++) {
      if (SAVE_ENCODINGS[i].value === value) return SAVE_ENCODINGS[i];
    }
    return SAVE_ENCODINGS[0];
  }

  /** 把文本编码为字节；encoding 为 'auto' 时按 UTF-8 处理。 */
  function encode(text, encoding, withBom) {
    var s = String(text == null ? '' : text);
    var enc = encoding || 'utf-8';
    if (enc === 'auto') enc = 'utf-8';
    var head = (withBom && BOMS[enc]) ? BOMS[enc] : null;
    var prefixLen = head ? head.length : 0;
    var out, i, c;

    if (enc === 'utf-8') {
      var bytes = typeof TextEncoder !== 'undefined'
        ? new TextEncoder().encode(s)
        : Uint8Array.from(unescape(encodeURIComponent(s)), function (x) { return x.charCodeAt(0); });
      out = new Uint8Array(prefixLen + bytes.length);
      if (head) out.set(head, 0);
      out.set(bytes, prefixLen);
      return out;
    }

    if (enc === 'utf-16le' || enc === 'utf-16be') {
      out = new Uint8Array(prefixLen + s.length * 2);
      if (head) out.set(head, 0);
      for (i = 0; i < s.length; i++) {
        c = s.charCodeAt(i);
        out[prefixLen + i * 2] = enc === 'utf-16le' ? (c & 0xff) : (c >> 8);
        out[prefixLen + i * 2 + 1] = enc === 'utf-16le' ? (c >> 8) : (c & 0xff);
      }
      return out;
    }

    if (enc === 'gb18030' || enc === 'big5') {
      var map = reverseTable(enc);
      var guess = s.length * 2 + prefixLen;
      out = new Uint8Array(guess);
      var n = prefixLen;
      if (head) out.set(head, 0);
      for (i = 0; i < s.length; i++) {
        c = s.charCodeAt(i);
        if (c < 0x80) {
          out[n++] = c;
        } else if (map[c]) {
          out[n++] = map[c][0];
          out[n++] = map[c][1];
        } else {
          out[n++] = 0x3f;   // 目标编码无法表示，退化为半角问号
        }
      }
      return out.subarray(0, n);
    }

    throw new Error('不支持的编码: ' + enc);
  }

  return {
    detect: detect,
    decode: decode,
    encode: encode,
    label: label,
    scoreText: scoreText,
    saveEncoding: saveEncoding,
    SAVE_ENCODINGS: SAVE_ENCODINGS,
    list: ['auto', 'utf-8', 'gb18030', 'big5', 'utf-16le', 'utf-16be']
  };
});
