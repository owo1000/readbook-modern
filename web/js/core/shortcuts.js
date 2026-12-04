/**
 * shortcuts.js — 快捷键表（还原原版 ReadBook）
 *
 * 来源：
 *   1. 内置帮助文本（资源 T7936 / IDR_HELP_TXT）第 2 节「使用快捷键」逐条照录；
 *   2. 加速键表 RT_ACCELERATOR 128（Ctrl+O / Ctrl+V / Alt+1..5 等）；
 *   3. 菜单文本中标注的组合键（资源菜单 128/168/186/241）。
 * 少数在浏览器中冲突或不可用的按键给出等价替代，并在 note 中说明。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RBKeys = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TABLE = [
    { combo: 'ArrowDown', action: 'scroll-line-down', name: '屏幕滚动（下一行）', origin: 'help' },
    { combo: 'ArrowUp', action: 'scroll-line-up', name: '向上一行', origin: 'help' },
    { combo: 'Ctrl+ArrowUp', action: 'scroll-line-up', name: '向上一行', origin: 'help' },
    { combo: 'Ctrl+ArrowDown', action: 'scroll-line-down', name: '向下一行', origin: 'help' },
    { combo: 'ArrowLeft', action: 'speed-down', name: '减速', origin: 'help' },
    { combo: 'ArrowRight', action: 'speed-up', name: '加速', origin: 'help' },
    { combo: 'Space', action: 'page-down', name: '翻页', origin: 'help' },
    { combo: 'Shift+Space', action: 'page-up', name: '向上翻页', origin: 'adapted' },
    { combo: 'Insert', action: 'page-down-fast', name: '高速翻页', origin: 'help' },
    { combo: 'PageDown', action: 'page-down', name: '向下翻页', origin: 'help' },
    { combo: 'PageUp', action: 'page-up', name: '向上翻页', origin: 'help' },
    { combo: 'Home', action: 'doc-start', name: '到文章首', origin: 'help' },
    { combo: 'End', action: 'doc-end', name: '到文章尾', origin: 'help' },
    { combo: 'Escape', action: 'stop-auto', name: '自动隐含 / 停止滚屏', origin: 'help' },
    { combo: '`', action: 'toggle-filebar', name: '文件框架（书架）', origin: 'help' },
    { combo: '1', action: 'speed-1', name: '速度 1', origin: 'help' },
    { combo: '2', action: 'speed-2', name: '速度 2', origin: 'help' },
    { combo: '3', action: 'speed-3', name: '速度 3', origin: 'help' },
    { combo: '4', action: 'speed-4', name: '速度 4', origin: 'help' },
    { combo: '5', action: 'speed-5', name: '速度 5', origin: 'help' },
    { combo: '6', action: 'speed-6', name: '速度 6', origin: 'help' },
    { combo: '7', action: 'speed-7', name: '速度 7', origin: 'help' },
    { combo: '8', action: 'speed-8', name: '速度 8', origin: 'help' },
    { combo: '9', action: 'speed-9', name: '速度 9', origin: 'help' },
    { combo: 'Alt+1', action: 'size-4', name: '最大字号', origin: 'accel' },
    { combo: 'Alt+2', action: 'size-3', name: '较大字号', origin: 'accel' },
    { combo: 'Alt+3', action: 'size-2', name: '中号字', origin: 'accel' },
    { combo: 'Alt+4', action: 'size-1', name: '较小字号', origin: 'accel' },
    { combo: 'Alt+5', action: 'size-0', name: '最小字号', origin: 'accel' },
    { combo: 'Ctrl+O', action: 'open', name: '打开文件', origin: 'menu' },
    { combo: 'Ctrl+L', action: 'list-file', name: '文件列表', origin: 'accel' },
    { combo: 'Ctrl+V', action: 'open-clipboard', name: '打开剪贴板', origin: 'menu' },
    { combo: 'Ctrl+X', action: 'close-file', name: '关闭文件', origin: 'menu' },
    { combo: 'Ctrl+S', action: 'save-as', name: '另存为', origin: 'menu' },
    { combo: 'Ctrl+F', action: 'find', name: '查找', origin: 'accel' },
    { combo: 'F3', action: 'find-next', name: '继续查找', origin: 'adapted' },
    { combo: 'Shift+F3', action: 'find-prev', name: '向前查找', origin: 'adapted' },
    { combo: 'Ctrl+Q', action: 'add-bookmark', name: '增加书签', origin: 'menu' },
    { combo: 'Ctrl+B', action: 'toggle-bookmarks', name: '书签列表', origin: 'adapted' },
    { combo: 'Ctrl+G', action: 'goto', name: '跳到百分比', origin: 'adapted' },
    { combo: 'Ctrl+P', action: 'print', name: '打印', origin: 'accel' },
    { combo: 'Ctrl+E', action: 'toggle-edit', name: '局部编辑（现代版：选中区编辑）', origin: 'menu' },
    { combo: 'Ctrl+M', action: 'toggle-mode', name: '切换行/页/双页模式', origin: 'adapted' },
    { combo: 'Ctrl+Shift+M', action: 'toggle-mouse-scroll', name: '鼠标控制滚屏（上下位置调速）', origin: 'adapted' },
    { combo: 'Ctrl+Alt+F', action: 'choose-font', name: '选择字体（桌面版为系统字体对话框）', origin: 'adapted' },
    { combo: 'Ctrl+T', action: 'cycle-theme', name: '下一个阅读方案', origin: 'adapted' },
    { combo: 'Ctrl+Z', action: 'toggle-fullscreen', name: '最大化（原版 Ctrl+Z）', origin: 'help', note: '浏览器中另可用 F11' },
    { combo: 'F11', action: 'toggle-fullscreen', name: '全屏', origin: 'adapted' },
    { combo: 'Ctrl+Alt+D', action: 'delete-file', name: '删除当前文件', origin: 'help', note: '浏览器沙箱内无文件删除权限，仅从书架移除' },
    { combo: 'Alt+C', action: 'open-recent-first', name: '打开历史菜单第一个文件', origin: 'help' },
    { combo: 'Ctrl+Alt+S', action: 'toggle-settings', name: '设置', origin: 'adapted' },
    { combo: 'Ctrl+Alt+R', action: 'toggle-stats', name: '阅读统计', origin: 'adapted' }
  ];

  /** 归一化按键事件为 "Ctrl+Alt+Shift+Key" 形式。 */
  function comboOf(ev) {
    var parts = [];
    if (ev.ctrlKey) parts.push('Ctrl');
    if (ev.altKey) parts.push('Alt');
    if (ev.shiftKey) parts.push('Shift');
    var k = ev.key;
    if (k === ' ') k = 'Space';
    else if (k === 'Esc') k = 'Escape';
    else if (k === ' ') k = 'Space';
    else if (k.length === 1) k = k.toUpperCase() === k ? k : k.toUpperCase();
    else if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'ArrowLeft' || k === 'ArrowRight') { /* keep */ }
    else if (!k) k = '';
    parts.push(k);
    return parts.join('+');
  }

  var INDEX = {};
  TABLE.forEach(function (item) {
    INDEX[item.combo.toLowerCase()] = item;
  });

  function find(combo) {
    return INDEX[String(combo).toLowerCase()] || null;
  }

  /** 按键事件 → 命中项（不改写原生行为时返回 null）。 */
  function match(ev) {
    var c = comboOf(ev);
    return find(c);
  }

  function groups() {
    var g = { 阅读: [], 速度: [], 字号: [], 文件: [], 检索书签: [], 界面: [] };
    TABLE.forEach(function (item) {
      var a = item.action;
      if (/^scroll|^page|^doc-|^stop-auto/.test(a)) g['阅读'].push(item);
      else if (/^speed/.test(a)) g['速度'].push(item);
      else if (/^size/.test(a)) g['字号'].push(item);
      else if (/open|close-file|save-as|print|delete-file|list-file/.test(a)) g['文件'].push(item);
      else if (/find|bookmark|goto/.test(a)) g['检索书签'].push(item);
      else g['界面'].push(item);
    });
    return g;
  }

  return { TABLE: TABLE, find: find, match: match, comboOf: comboOf, groups: groups };
});
