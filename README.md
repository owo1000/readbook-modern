# ReadBook 现代版

> 把 1998–2003 年的 Windows 中文阅读器 **ReadBook 1.5** 反编译还原，再用纯前端重写成现代阅读器。
> 零依赖网页版 + 一个 366 KB 的单文件 Windows 桌面版 + 一个 Linux deb 包（系统 WebKitGTK）。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20%7C%20Linux%20deb-blue.svg)](#快速开始)
[![Web](https://img.shields.io/badge/web-zero%20dependency-success.svg)](#快速开始)
[![Tests](https://img.shields.io/badge/tests-89%20unit%20%2B%2026%20browser%20%2B%2012%20exe-brightgreen.svg)](#验证)

<p align="center">
  <img src="docs/screenshot.png" width="49%" alt="行模式">
  <img src="docs/screenshot-page.png" width="49%" alt="页模式">
</p>
<p align="center">
  <img src="docs/screenshot-double.png" width="49%" alt="双页模式">
  <img src="docs/screenshot-exe.png" width="49%" alt="桌面版">
</p>

---

## 这是什么

原版是余民（YuMin）在 1998–2003 年写的共享软件：解决"从网上下载的 GBK 大 .txt 看着累"这件事——
自动识别简繁编码、记住每本书读到哪、能调字体配色、能用键盘一行行/一页页往下刷、能就地改错别字。

这个项目做了两件事：

1. **反编译还原**：解壳、拆资源、取界面真值、定点反编译，把它的数据结构、配置格式、
   外观方案格式、快捷键全搞清（`docs/01`–`docs/03`）。
2. **重写**：用原生 JS 重写一个现代阅读器，**老配置能直接搬过来**（21 套外观方案、位置记忆、
   历史文件），再用 Win32 + WebView2 套成单文件 exe（`docs/06`）。

原程序不在这仓库里，也不需要它才能跑。

## 快速开始

### 网页版（零依赖，无需构建）

```bash
git clone <this-repo> && cd readbook-modern
# 直接双击 web/index.html 也行；起本地服务则：
cd web && npm run serve      # → http://localhost:5173/
```

> 想完整使用（书架/位置记忆）建议用本地服务或桌面版：部分浏览器会限制 `file://` 下的 `localStorage`。

### 桌面版（单文件，双击即用）

直接运行 `dist/ReadBookModern.exe`。

自己重新打包（改了前端之后）：

```powershell
powershell -ExecutionPolicy Bypass -File build-windows.ps1              # Windows 入口（推荐）
# 等价于：powershell -ExecutionPolicy Bypass -File native\build.ps1
node native\probe-exe.js                                                # 打包版验收
```

没有 Windows/VS2022 也可以用 Debian 系 Linux 交叉编译，产物同样是单文件 exe：

```bash
sudo apt install -y g++-mingw-w64-x86-64-posix binutils-mingw-w64-x86-64 \
                    mingw-w64-x86-64-dev curl unzip ca-certificates   # 约 450 MB
bash build-linux.sh              # 产物 dist/ReadBookModern.exe
bash build-linux.sh --clean      # 顺手清理临时目录
```

Linux 版通过 MinGW-w64 编译，运行时不链接 MSVC 的 `WebView2LoaderStatic.lib`，
而是把 `WebView2Loader.dll` 作为资源内嵌、首次运行时解包并动态加载，因此仍是一个 exe。
`native/wrl_compat.h` 提供了 MinGW 缺失的 WRL `Callback` / `Make` 最小实现。

运行期数据在 `%LOCALAPPDATA%\ReadBookModern\`：`profile\`（书架/位置/书签/统计）、
`app\`（解包出的前端）、`window.ini`（窗口尺寸）。删掉整个目录 = 彻底卸载干净。

### Linux 版（deb 包，系统 WebKitGTK）

Linux 版不依赖 Chrome/Chromium，直接用系统自带的 **WebKitGTK** 渲染同一份零依赖前端；
程序装在 `/opt/readbook-modern/`，`.desktop` 与图标按 FHS 放 `/usr/share/`。

**直接安装现成 deb：**

```bash
sudo apt install ./dist/readbook-modern_1.0.4_all.deb
# 若提示缺依赖：
sudo apt install python3-gi gir1.2-webkit2-4.1     # Debian 12 / Ubuntu 22.04+
sudo apt install python3-gi gir1.2-webkit2-4.0     # Debian 11 / Ubuntu 20.04
readbook-modern                                    # 或应用菜单里启动
```

**从源码构建 deb**（无需 `dpkg-deb`，纯 Python 标准库，Windows 上也能生成）：

```bash
sh linux/build-deb.sh
# 产物：dist/readbook-modern_1.0.4_all.deb
```

`linux/make_deb.py` 用 Python 标准库直接构造 deb 的 ar 归档（`debian-binary` +
`control.tar.gz` + `data.tar.gz`），包内不含任何 maintainer script；前端与图标从
`web/` 和 `native/app.ico` 读取。调试时可用 `dpkg-deb -x` 查看解包结果：

```bash
dpkg-deb -x dist/readbook-modern_1.0.4_all.deb /tmp/rbcheck
find /tmp/rbcheck -type f | sort
```

> 启动器用 `127.0.0.1:8765` 的本地静态服务加载前端，保证 `localStorage` 的 origin 稳定；
> 端口被占用时可设 `READBOOK_PORT=9000`。Linux 下字体选择走网页版列表、另存为走浏览器下载
> （Windows 原生对话框只在 Windows 桌面版可用）。

## 特性

| | |
|---|---|
| **三种阅读模式** | 行模式（滚屏）/ 页模式（翻页）/ 双页模式；页模式是 CSS 多栏排版，翻页**整页对齐**，不会露半列、切字 |
| **编码** | 自动识别 GB18030(GBK/GB2312) / Big5 / UTF-8 / UTF-16（含无 BOM），可手动覆盖重解码 |
| **超大 TXT** | 超过 4 MB 自动进入「按需加载」：只流式扫描目录（字节偏移 + 缓存），正文只排版当前章、内存里最多 3 章；14 MB 中文 TXT 从约 67 秒卡死降到约 0.3 秒打开。目录/书签/查找/翻章仍按全书比例工作；书中改排版或标题规则会立即重做，规则变化也会触发目录重建 |
| **外观方案** | 4 套现代方案 + **21 套原版出厂方案完整还原**；方案串与 `ReadBook.ini` 的 `Project<N>` 无损互转 |
| **自动滚屏** | 速度 1–9，`←`/`→`、`+`/`-` 微调，`Esc` 停止；页模式下按整页定时翻 |
| **鼠标控制滚屏** | 鼠标在窗口上方/下方自动滚动，越靠边缘越快；中间 36% 为死区。`Ctrl+Shift+M` 开关，兼容原版 `MouseCon` |
| **字体选择** | 桌面版调用 Windows 原生字体对话框（字体/字形/字号，Word 风格）；浏览器版提供带实时预览的字体列表。`Ctrl+Alt+F` 打开 |
| **位置与书架** | 自动记住每本书读到哪；书架缓存正文，换设备只需带 exe |
| **检索** | `Ctrl+F` 查找，支持 `?`/`*` 通配与区分大小写，全篇高亮 + 结果计数 |
| **书签** | `Ctrl+Q` 加书签（自动带上下文），`Ctrl+B` 列表跳转 |
| **智能分段** | 按行宽中位数合并被硬换行截断的段落，并按引号 / 句末标点重新切段；作为规则并入「智能排版矫正」，可与标题识别独立开关；重分段后会补回段首空格，不吞掉段落标记 |
| **智能标题识别** | 从 legado 移植 25 条目录正则与自动择优，支持自定义规则集 / 单套 / 合并模式、移除重复标题；可选「章节标题居中显示」，只改显示不改正文与阅读位置 |
| **智能排版矫正** | 顶栏「矫正排版」一键总开关；设置里是一张从上到下依次执行的有序规则表（每条可单独启停）：清理行首尾空白、段首空格（1/2/无）、删数字页码、删零宽字符 / 字数统计 / 作者署名 / `&lt;usehtml&gt;` 块、引号规整、自定义正则替换、智能分段 |
| **即时改错字** | 鼠标选中正文即浮出编辑框，所见即所改；`Ctrl+E` 可打开长文本局部编辑。修改与排版矫正分开记录，重排/切设置不会丢失 |
| **另存为 TXT** | `Ctrl+S` / 顶栏「另存为」：可选 UTF-8（有/无 BOM）、GB18030、Big5、UTF-16 LE/BE；可选保存「当前正文」或「原始正文」。大文件模式会逐章重排版全书后再写出，不只是当前章；桌面版用系统保存对话框，浏览器版直接下载 |
| **EPUB 读写** | 直接打开 `.epub`：递归解析 NCX 嵌套目录与同页 `#锚点` 分章、封面识别与预览、**正文插图显示**；按需解压 + 逐章渲染，大 EPUB 秒开。另存为 EPUB 每章独立 xhtml（同时生成 NCX 与 EPUB3 nav），可选题图、手填作者与简介（留空则导出为空）。零第三方依赖，自带 ZIP 读写 |
| **默认 UTF-8** | 打开 txt 默认按 UTF-8 解码，避免中文 txt 被误判为 GBK；可在设置里改回自动判断，或临时用顶栏编码下拉切换 |
| **阅读统计** | 每日/累计时长 + 45 分钟休息提醒（原版 `ReadTime.4RB` 插件的现代化） |
| **原版兼容** | 可导入旧 `ReadBook.ini`（方案 + 阅读参数）与 `Favorites.ini`（历史文件 + 位置，字节偏移自动换算） |
| **键盘** | 沿用原版快捷键：空格翻页、`Insert` 高速翻页、`1`–`9` 调速、`` ` `` 书架、`Alt+1..5` 字号 |

## 技术实现

```
web/      原生 JS（无框架、无打包器）—— 逻辑拆成 encoding / theme / doc / lazybook / search / store / shortcuts
          + 一个 DOM 渲染层；用 node --test 直接跑逻辑测试
native/   Win32 + WebView2（430 行 C++）：窗口 / 资源解包 / 虚源映射 / 外链隔离
linux/    Debian 包构建：make_deb.py（Python 标准库直接构造 ar 归档）+ build-deb.sh 入口
```

几个关键决定：

- **不引入框架**：阅读器的状态很朴素（当前书 + 位置 + 设置），引入 React/Vue 只会让"零构建、双击即用"失效。
- **页面映射成 `https://readbook.local`**：`ICoreWebView2_3::SetVirtualHostNameToFolderMapping` 让页面有正常 origin，
  `localStorage` 才能持久化；老运行时自动退回 `file://`。
- **前端编进 exe 资源**：`build.ps1` 把 html/css/js 变成 `RCDATA` + 一份路径清单 + 前端哈希，
  启动时哈希不一致就整目录重解——所以改前端只需重新编译，不用带一堆文件。
- **原生能力按需桥接**：页面 `chrome.webview.postMessage` → C++ `ChooseFontW` → `PostWebMessageAsJson`
  回传字体、字号与字形；普通浏览器检测不到桥接时自动走内置字体列表，不引入任何依赖。
- **测试分三层**：逻辑用 node 单测；交互用 headless Chrome + CDP 在真页面里断言；打包后再用 CDP 在**真窗口**里验一遍（含重启验落盘）。

## 目录结构

```
readbook-modern/
├── dist/ReadBookModern.exe         单文件 Windows 桌面版（366 KB，前端全内嵌）
├── dist/readbook-modern_1.0.4_all.deb  Linux deb 包（系统 WebKitGTK）
├── web/                            网页版
│   ├── index.html  css/app.css
│   ├── js/core/                     encoding / theme / doc / search / store / chapters / resegment / typography / epub / shortcuts（UMD，可在 Node 里测）
│   ├── js/ui/app.js                 界面与交互
│   ├── js/data/themes.js            21 套原版外观方案
│   ├── tests/                       68 项单测
│   └── tools/                       serve.js（本地服务）、ui-smoke.js（浏览器验收）
├── native/                         Windows 桌面版套壳与构建/验收脚本
├── linux/                          deb 构建：make_deb.py + build-deb.sh
├── docs/                           逆向报告、界面还原、配置格式、功能对照、验证记录、桌面版说明
├── recovered/                 反编译取证产物（对话框真值、菜单树、字符串表、方案 ini、Ghidra 输出）
└── tools/re/                  可复现的逆向流水线（解壳 / 资源解析 / UI 真值 / Ghidra）
```

## 验证

| 层 | 命令 | 结果 |
|---|---|---|
| 单元测试 | `cd web && npm test` | **89 / 89** |
| 浏览器验收 | `cd web && node tools/ui-smoke.js` | **26 / 26** |
| 打包版验收 | `node native/probe-exe.js` | **12 / 12** |

细节（含失败过的坑与修法）见 [`docs/05-验证记录.md`](docs/05-验证记录.md)。

## 文档

| 文档 | 内容 |
|---|---|
| [`docs/01-逆向报告.md`](docs/01-逆向报告.md) | 样本清点、加壳判定与解壳、插件 ABI、资源清点、自校验、Ghidra 反编译结论 |
| [`docs/02-界面还原.md`](docs/02-界面还原.md) | 43 个对话框、10 棵菜单树、86 条加速键的真值（含关键面板原文） |
| [`docs/03-配置与方案格式.md`](docs/03-配置与方案格式.md) | `ReadBook.ini` 键表、`Favorites.ini`、`Project<N>` 外观方案的 40 token 布局与证据强度 |
| [`docs/04-功能对照表.md`](docs/04-功能对照表.md) | 原版功能 → 现代版逐条对照：已实现 / 适配 / 未实现及原因 |
| [`docs/05-验证记录.md`](docs/05-验证记录.md) | 三层验证的复现步骤、输出，以及踩过的坑 |
| [`docs/06-桌面版-打包.md`](docs/06-桌面版-打包.md) | 套壳架构、数据落点、构建与两个 `rc.exe` 的坑 |

## 已知限制

- Windows 桌面版仅 Windows 10 1809+ / 11（依赖系统自带 WebView2 Runtime）；**未签名**，首次运行可能弹 SmartScreen。
- Linux deb 包依赖 `python3-gi` + `gir1.2-webkit2-4.0/4.1`（系统自带 WebKitGTK），不依赖 Chrome；字体选择/另存为走网页版回退方案，没有 Windows 原生对话框。
- 无文件关联 / 右键菜单（需要安装器，与"轻量单文件"目标冲突）；Linux 版以 deb 形式安装。
- `ReadTime.4RB`(UPX) 与 `SetupWizard.4rb`(Petite) 的资源未解包，对应面板按 ini 键重建。
- 外观方案串尾部 9 个整数语义未确证，按不透明字段原样保留（保证无损回写）。
- 浏览器排版与原版 GDI 逐行绘制不可能逐像素一致：改字号/字体后分页点会变。

## 代码引用与致谢（Grateful）

本项目的「智能标题识别 / 智能排版矫正 / 智能分段 / EPUB 读写」四项能力移植自
**[legado（阅读 3.0）](https://github.com/LegadoTeam/legado)**。这些规则和算法是中文网络小说阅读领域多年沉淀的结果，
在此向 legado 团队及全体贡献者致以衷心感谢。

| 本项目文件 | legado 上游来源 | 引用内容 |
|---|---|---|
| [`web/js/core/typography.js`](web/js/core/typography.js) | [`ContentProcessor.kt`](https://github.com/LegadoTeam/legado/blob/master/app/src/main/java/io/legado/app/help/book/ContentProcessor.kt)、[`AppPattern.kt`](https://github.com/LegadoTeam/legado/blob/master/app/src/main/java/io/legado/app/constant/AppPattern.kt)、[`ContentHelp.kt`](https://github.com/LegadoTeam/legado/blob/master/app/src/main/java/io/legado/app/help/book/ContentHelp.kt) | 段落首尾空白清理（`processBookParagraphs`）、零宽字符 / 字数统计 / 作者署名 / `<usehtml>` 块的清洗正则（`noWordCountRegex`、`wordCountRegex`、`nameRegex`/`authorRegex`、`useHtmlRegex`）、引号与 `&quot;` 预处理规则 |
| [`web/js/core/chapters.js`](web/js/core/chapters.js) | [`txtTocRule.json`](https://github.com/LegadoTeam/legado/blob/master/app/src/main/assets/defaultData/txtTocRule.json)、[`TextFile.kt`](https://github.com/LegadoTeam/legado/blob/master/app/src/main/java/io/legado/app/model/localBook/TextFile.kt)、[`ContentProcessor.kt`](https://github.com/LegadoTeam/legado/blob/master/app/src/main/java/io/legado/app/help/book/ContentProcessor.kt) | 25 条默认章节标题正则（逐字保留）、`getTocRule()` 自动择优算法、`sameTitleLineMatcher` 的「移除重复标题」规则 |
| [`web/js/core/lazybook.js`](web/js/core/lazybook.js) | [`TextFile.kt`](https://github.com/LegadoTeam/legado/blob/master/app/src/main/java/io/legado/app/model/localBook/TextFile.kt)、[`ReadBook.kt`](https://github.com/LegadoTeam/legado/blob/master/app/src/main/java/io/legado/app/model/ReadBook.kt)、[`BookExtensions.kt`](https://github.com/LegadoTeam/legado/blob/master/app/src/main/java/io/legado/app/help/book/BookExtensions.kt) | 512 KB 流式分块建目录 + 章节字节偏移、按偏移随机读取正文、只保留前后各一章的 3 章窗口、文件指纹变化才重扫索引 |
| [`web/js/core/resegment.js`](web/js/core/resegment.js) | [`ContentHelp.kt`](https://github.com/LegadoTeam/legado/blob/master/app/src/main/java/io/legado/app/help/book/ContentHelp.kt) | `reSegment` / `findNewLines` 的预处理与后处理正则链、引号状态机与对话切分逻辑 |
| [`web/js/core/epub.js`](web/js/core/epub.js) | [`EpubFile.kt`](https://github.com/LegadoTeam/legado/blob/master/app/src/main/java/io/legado/app/model/localBook/EpubFile.kt)、[`EpubToc.kt`](https://github.com/LegadoTeam/legado/blob/master/app/src/main/java/io/legado/app/model/localBook/EpubToc.kt)、[`EpubWriter.java`](https://github.com/LegadoTeam/legado/blob/master/modules/book/src/main/java/me/ag2s/epublib/epub/EpubWriter.java)、[`EpubReader.java`](https://github.com/LegadoTeam/legado/blob/master/modules/book/src/main/java/me/ag2s/epublib/epub/EpubReader.java) | EPUB 容器读写流程与 OPF / NCX 生成结构（`mimetype` 必须为首项且不压缩等约定）；上游使用的 `com.positiondev.epublib:epublib-core` 未被引入，本项目为零依赖自行实现 |

移植时做了必要的 JS 适配：把上游的变长后行断言 `(?<=[\s　]{0,4})` 改写为捕获组；
把字节偏移换成字符偏移以对接本文档模型；把多套规则切换/合并扩展为本项目的设置项。
核心正则原文、判定条件与执行顺序保持与上游一致。

**许可说明**：legado 以 [GPL-3.0](https://github.com/LegadoTeam/legado/blob/master/LICENSE) 发布。
上述移植代码遵循上游 GPL-3.0 许可；本仓库的 MIT 许可仅覆盖自己编写的代码与文档，不覆盖这部分引用。
源码文件头部也保留了对应的来源与许可标注。详见 [NOTICE.md](NOTICE.md)。

## 许可与声明

- 本仓库**自己写的代码与文档**：[MIT](LICENSE)。
- **不含**原程序二进制；`ReadBook` 名称与相关权利归原作者余民所有，这里仅用于说明兼容对象。
- `recovered/` 是对原程序资源的取证产物，**公开发布前请先看 [NOTICE.md](NOTICE.md)**
  （其中含逐字文本与真实配置样本，建议脱敏或移出公开仓库）。
- 桌面版依赖 Microsoft Edge WebView2 Runtime；构建时下载的 WebView2 SDK 不随仓库分发。
