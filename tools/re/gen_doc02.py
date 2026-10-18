# -*- coding: utf-8 -*-
"""生成 docs/02-界面还原.md（数据来自 recovered/ui-truth，保证与取证一致）"""
import io, sys, json, os
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
d = json.load(open(os.path.join(ROOT, "recovered", "ui-truth", "dialogs.json"), encoding='utf-8'))
m = json.load(open(os.path.join(ROOT, "recovered", "ui-truth", "menus.json"), encoding='utf-8'))
acc = json.load(open(os.path.join(ROOT, "recovered", "accels.json"), encoding='utf-8'))

HEAD = """# 02 · 界面还原：对话框、菜单、快捷键

> 数据来源：`recovered/ui-truth/*.json`（User32 亲自实例化后读出的真值）。
> 本文件由 `tools/re/gen_doc02.py` 自动生成，改数据即可重新生成，不会与取证脱节。

原版界面是典型的 MFC「属性表 + 工具条 + 自绘文本区」结构：
主窗口只有一条工具条和一块文本区，所有配置项藏在 `配置`(133) 属性表的六个分页里
（`外观`188 / `屏幕`189 / `其他`190 / `扩展名`191 / `控制`192 / `插件`195）——
这解释了为什么这些"对话框"的样式是 `WS_CHILD`：它们本来就是属性页。

---

## 1. 对话框清单
"""


def esc(s):
    return (s or '').replace('|', '\\|').replace('\n', '<br>')


def dialog_table(rid, mod="ReadBook", limit=None):
    v = d[mod][rid]
    if 'items' not in v:
        return "（该模板未能实例化：%s）\n" % v.get('error')
    rows = ["| 控件 ID | 类型 | 文本 | 样式 |", "|---:|---|---|---|"]
    items = v['items'] if limit is None else v['items'][:limit]
    for it in items:
        rows.append("| %s | %s | %s | `%s` |" % (it['id'], it['class'], esc(it['text']) or '—', it['style']))
    if limit is not None and len(v['items']) > limit:
        rows.append("| … | … | 其余 %d 个控件见 JSON | … |" % (len(v['items']) - limit))
    return "\n".join(rows) + "\n"


out = [HEAD]
out.append("| 资源 ID | 标题 | 控件数 | 说明 |")
out.append("|---:|---|---:|---|")
NOTES = {
    '100': '关于 + 注册入口（"如何注册？"）',
    '133': '配置属性表（六个分页的容器）',
    '137': '文件信息（长度/行数/书签数）',
    '145': '选择显示模式（自定义分辨率）',
    '146': '查找（含「(?统配)」通配开关）',
    '147': '历史文件（最近打开列表）',
    '149': '增加书签（行号 + 描述）',
    '153': '显示模式确认（15 秒不确认则回滚——原版防"黑屏"设计）',
    '158': '帮助（内嵌 IDR_HELP_TXT 全文）',
    '165': '安装 ReadBOOK（快捷方式/右键菜单/注册表项）',
    '166': '文件列表（多选文件打开，带预览）',
    '169': '方案另存为',
    '176': '偷窥天书（内置查看器）',
    '177': 'ZIP 压缩包浏览（原版可直接读 .zip）',
    '178': '索易共享软件联盟推广窗',
    '179': '怎么注册呢（汇款/费用/注意事项）',
    '180': '注册（姓名 + 注册码）',
    '182': '局部编辑（含"删除半个汉字"）',
    '185': '书中的书签（跳转列表）',
    '188': '配置分页：外观（字体/颜色/方案）',
    '189': '配置分页：屏幕',
    '190': '配置分页：其他',
    '191': '配置分页：扩展名（文件类型对话框）',
    '192': '配置分页：控制（模式/编码/速度/校验）',
    '193': '配置分页：提示',
    '194': 'Windows 格式化对话框（系统资源，被一并打包）',
    '195': '配置分页：插件（启用/禁用 .4RB 模块）',
    '196': '我的书房（书架，树形 + 列表）',
    '200': '废纸篓（书架删除项恢复）',
    '201': '添加到收藏书架',
    '207': '清理信息库进度',
    '211': '卸载 ReadBOOK',
    '242': '文件顺序（多文件阅读顺序）',
    '243': '等待外部编辑器（调用 DreamEdit/UEdit 等）',
    '248': '关于（另一版关于框）',
    '249': '未能实例化（模板引用未注册的自定义窗口类）',
    '30721': '通用输入框模板（New/OK/Cancel）',
}
for rid in sorted(d['ReadBook'], key=lambda x: int(x)):
    v = d['ReadBook'][rid]
    n = len(v['items']) if 'items' in v else 0
    title = v.get('title') or ('（无标题）')
    out.append("| %s | %s | %d | %s |" % (rid, esc(title), n, NOTES.get(rid, '')))

out.append("""
> `PlayMidi.4rb` 另有 1 个对话框：`MIDI播放配置`（资源 102，3 个控件）。

---

## 2. 关键面板原文

下面这些面板决定了现代版的设置项，因此逐条照录（其余见 `recovered/ui-truth/dialogs.md`）。

### 2.1 配置属性表分页「控制」(192)

现代版的「模式 / 编码 / 速度」三项几乎全部来自这里：
""")
out.append(dialog_table('192'))
out.append("""
### 2.2 配置属性表分页「外观」(188)
""")
out.append(dialog_table('188'))
out.append("""
### 2.3 配置主面板 (133)
""")
out.append(dialog_table('133'))
out.append("""
### 2.4 查找 (146) 与 增加书签 (149)
""")
out.append(dialog_table('146'))
out.append("")
out.append(dialog_table('149'))
out.append("""
### 2.5 书架：我的书房 (196) / 废纸篓 (200) / 添加到收藏书架 (201)
""")
out.append(dialog_table('196'))
out.append("")
out.append(dialog_table('200'))
out.append("""
### 2.6 文件列表 (166) 与 历史文件 (147)
""")
out.append(dialog_table('166'))
out.append("")
out.append(dialog_table('147'))
out.append("""
---

## 3. 菜单树与命令 ID

9 棵菜单（中文/英文两套主菜单 + 右键 + 字号 + 托盘）。完整树见 `recovered/ui-truth/menus.md`，
这里只摘主菜单（资源 128）与右键菜单（资源 186）：
""")
out.append("| 命令 ID | 菜单项 |")
out.append("|---:|---|")


def walk(items, depth=0, limit_depth=2):
    for it in items:
        txt = it.get('text') or '（分隔线）'
        if depth <= limit_depth:
            out.append("| %s | %s%s |" % (it.get('id') if it.get('id') is not None else '', '&nbsp;&nbsp;' * depth, esc(txt)))
        if it.get('sub'):
            walk(it['sub'], depth + 1, limit_depth)


walk(m['ReadBook']['128'])
out.append("")
out.append("右键菜单（186）——现代版的「书签 / 复制 / 局部编辑」即来自这里：")
out.append("")
out.append("| 命令 ID | 菜单项 |")
out.append("|---:|---|")
walk(m['ReadBook']['186'])

out.append("""
---

## 4. 快捷键（86 条加速键 + 内置帮助的按键表）

原版把快捷键分成两处：

1. `RT_ACCELERATOR 128`（86 条）：`Ctrl+字母` / `Alt+字母` / 单键（`1`~`9`、`` ` ``、`Insert`…）；
2. 内置帮助 `IDR_HELP_TXT` 第 2 节的手写表（下面照录，含没有写进菜单的按键）。

内置帮助原文（`recovered/help-inapp.txt`）：

```
\t\t↓(向下键)                 屏幕滚动
\t\t↑(向上键)或者Ctrl + ↑    向上一行
\t\tCtrl + ↓                  向下一行
\t\t← (向左键)                加    速
\t\t→ (向右键)                减    速
\t\tSpace (空格)               翻    页
\t\tInsert                     高速翻页
\t\t1 ~ 9                      速度 1~9
\t\t`                          文件框架
\t\tESC                        自动隐含
\t\tHOME                       到文章首
\t\tEND                        到文章尾
\t\tPageUp                     向上翻页
\t\tPageDn                     向下翻页
\t\tCtrl + Z                   最 大 化
\t\tAlt  + Z                   最 小 化
\t\t鼠标拖动                   定 义 块
\t\t鼠标左键双击               局部编辑
\t\tCtrl + Alt + D         删除当前文件
\t\tAlt  + C 打开历史菜单中的第一个文件
```

加速键表（前 30 条，完整见 `recovered/accels.json`）：

| 修饰键 | 键 | 命令 ID |
|---|---|---|
""")
MOD = {0x01: 'VIRTKEY', 0x02: 'NOINVERT', 0x04: 'SHIFT', 0x08: 'CTRL', 0x10: 'ALT'}
for a in acc['128'][:30]:
    mods = [MOD[b] for b in MOD if a['virt'] & b]
    out.append("| %s | `%s` | %s |" % ('+'.join(mods), a['keyname'], a['cmd']))

out.append("""
---

## 5. 现代版如何映射

| 原版界面 | 现代版位置 |
|---|---|
| 工具条（文件/视图/配置…） | 顶栏按钮 + 下拉（打开/书架/编码/模式/字号/方案/自动滚屏/查找/统计/设置） |
| 配置属性表 六分页 | 设置对话框（版式 / 文本处理 / 阅读时间 / 阅读方案 / 与原版互通） |
| 控制分页的「行/页/双页」 | 顶栏「模式」下拉 + `Ctrl+M` |
| 控制分页的「BIG5码自动识别」 | 顶栏「编码」下拉（自动判断 / 手动指定，比原版更强） |
| 外观分页的方案下拉 | 顶栏「方案」下拉（4 套现代 + 21 套原版） |
| 查找 / 继续查找 | 底部查找条（支持 `?` `*` 通配、区分大小写、结果计数） |
| 增加书签 / 书中的书签 | `Ctrl+Q` 加书签、`Ctrl+B` 书签列表 |
| 我的书房 / 废纸篓 | 书架抽屉（` `` ` 或「书架」按钮），支持移除与筛选 |
| 文件列表 / 历史文件 | 书架 + 多选打开（一次选多个文件全部入架） |
| 阅读时间插件（ReadTime.4RB） | 状态栏「本次时长」+ 「统计」面板（14 天柱状） |
| 局部编辑（双击） | 选中文本 + `Ctrl+E`（仅内存，另存为落盘） |
| 注册提醒 / 索易推广 / 安装向导 | 不移植 |
""")

path = os.path.join(ROOT, "docs", "02-界面还原.md")
open(path, 'w', encoding='utf-8', newline='\n').write("\n".join(out) + "\n")
print("wrote", path, len("\n".join(out)), "chars")
