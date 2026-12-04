# 更新记录

## 1.0.6 — 超大 TXT 按需加载 + 修复窗口图标

- 新增 `web/js/core/lazybook.js`：移植 legado 的「512 KB 流式目录扫描 + 章节字节偏移 + 随机读取 + 3 章窗口」方案。超过 4 MB 的 TXT 不再整本解码/排版/塞进 DOM，只排版当前章；14 MB 样章打开耗时由约 67 秒降到约 0.3 秒。
- 目录按「文件名 + 大小 + 修改时间」缓存在 localStorage（与 legado 的 `isLocalModified` 同语义），未开标题识别时按 1 MB 完整行分块。
- 阅读位置 / 书签 / 目录 / 百分比跳转统一按全书比例；滚动到底自动载入下一章；查找逐章异步扫描并可取消；另存为在按需模式下导出当前章。
- 修复桌面版标题栏/任务栏显示系统默认图标的问题：窗口类与 `WM_SETICON` 现在都使用资源里的多尺寸 `app.ico`（`native/main.cpp`）。需重新构建 exe 后生效。
- 测试：新增 5 项 `lazybook` 单测 + 3 项浏览器大文件验收（秒开、翻章、逐章搜索）；合计 94 单元 + 29 浏览器用例。

## 1.0.5 — 原生 Linux 版（deb 包）

- 新增 `linux/` 构建目录：`make_deb.py`（Python 标准库直接构造 deb 的 ar 归档，无需 `dpkg-deb`）+ `build-deb.sh` 入口。
- deb 包用系统 WebKitGTK（PyGObject）渲染同一份零依赖前端，不依赖 Chrome/Chromium；程序装 `/opt/readbook-modern/`，desktop/图标按 FHS 放 `/usr/share/`。
- `Depends: python3, python3-gi, gir1.2-webkit2-4.1 | gir1.2-webkit2-4.0`；包内不含 maintainer script，避免升级时旧脚本中断安装。
- 启动器用 `127.0.0.1:8765` 本地静态服务保证 localStorage origin 稳定，可用 `READBOOK_PORT` 改端口。
- README 已标注支持 Linux 平台并给出构建/安装步骤。

## 1.0.4 — 即时改字、按编码另存、默认 UTF-8

- 正文里鼠标选中文字即浮出编辑框，保存后立刻替换；`Ctrl+E` 的长文本局部编辑也走同一套修正记录。
- 修正记录按「原文 + 第几次出现 + 替换文」保存，重做排版矫正 / 切换设置后仍会叠加，不会丢改动。
- `Ctrl+S` / 顶栏「另存为」打开保存对话框：可选 UTF-8（有/无 BOM）、GB18030、Big5、UTF-16 LE/BE，以及「当前正文 / 原始正文」。
- 桌面版新增 `GetSaveFileNameW` + `WideCharToMultiByte` 原生写文件桥；正文以 UTF-8 base64 过消息桥，避免中文转义问题。
- 编码模块新增 `encode()`：GB18030 / Big5 在运行时用一次批量解码建立反查表，无需内置码表；无法表示的字符退化为 `?`。
- 打开 txt 默认按 UTF-8 解码，设置里可切回自动判断；书架批量导入也跟随该默认。
- 测试增至 68 单元 + 34 浏览器用例。

## 1.0.3 — 排版矫正

- 顶栏新增「矫正排版」一键开关；「设置 → 排版矫正」可逐条开关规则。
- 规则 1：删除段落首尾空格，段首可选择补 0 / 1 / 2 个全角空格。
- 规则 2：普通段落以汉字结尾时删除段落符并与下一段合并。
- 规则 3：以「第」、数字或自定义前缀开头的段落视为章节标题，保留段落符且不参与合并。
- 规则 4：整段数字或段尾独立数字（页码残留）按错误段落删除。
- 规则 5：支持自定义正则查找/替换，最先执行；非法正则会提示而不中断加载。
- 新增纯函数模块 `web/js/core/typography.js` 与 7 项单测；矫正前文本保留在 `sourceText`，切换设置可无损重做。
- 测试增至 62 单元 + 28 浏览器用例。

## 1.0.2 — 双平台构建脚本

- 新增 `build-windows.ps1`（Windows/MSVC 入口）与 `build-linux.sh`（Debian 系 MinGW-w64 交叉编译入口），产物同为 `dist/ReadBookModern.exe`。
- `main.cpp` 增加 `RB_USE_WEBVIEW2_LOADER_DLL` 分支：Linux 构建内嵌并动态加载 `WebView2Loader.dll`，不依赖 MSVC 静态库，仍保持单文件 exe。
- 新增 `native/wrl_compat.h`，为 MinGW 补齐 WRL `Callback` / `Make`；替换 MSVC 专有 CRT 调用，兼容 GCC。

## 1.0.1 — 字体选择与鼠标控制滚屏

- 桌面版新增 Win32 `ChooseFontW` 原生字体对话框（字体 / 字形 / 字号），经 WebView2 消息桥回传并即时应用；浏览器回退为带实时预览的字体列表。
- 新增鼠标位置滚屏：窗口上/下区域按指针纵向位置连续调速，中间 36% 死区；`Ctrl+Shift+M` 开关，页模式按整页翻动，兼容旧版 `MouseCon` 配置键。
- 设置面板可配置字体覆盖、字号覆盖、粗斜体、鼠标开关与最高速度档；状态栏与右侧指示条显示当前滚屏状态。
- 测试增至 55 单元 + 27 浏览器用例。

## 1.0.0 — 首个可交付版本

**反编译 / 逆向**

- 识别 `ReadBook.exe` 为 MFC 静态链接 + **Petite 2.x** 加壳；用"进程内解压后整镜像转储"取回未加壳镜像
- 清点插件架构（`.4RB` 实为 DLL）与其 ABI：`Detect / GetTitle / GetVer / Copyright / Run` + 可选 `Setup / AutoExec`
- 用 User32 实例化模板的办法取出**界面真值**：43 个对话框资源、42 个成功实例化 / 327 个控件、10 棵菜单树 / 331 个菜单项、108 条字符串、86 条加速键
- Ghidra 定点反编译，解出外观方案串的读写函数（`%s %s` + 38 个 `%ld`）与 `ReadBook.ini` 键表
- 记录自校验机制（`RBBackup.DAT`）与样本本身 5 字节的 DOS 存根差异

**重写（Web）**

- 零依赖、无构建的原生 JS 阅读器：行模式 / 页模式 / 双页模式，自动滚屏 + 1~9 调速
- 编码自动识别 GB18030 / Big5 / UTF-8 / UTF-16（含无 BOM），并支持手动切换
- **21 套原版外观方案完整还原**，方案串可导入导出、与 1.5 的 `Project<N>` 无损互通
- 书架、阅读位置、书签、阅读统计（含 45 分钟休息提醒）
- 查找（`?`/`*` 通配）、百分比跳转、局部编辑、打印、全屏
- 沿用原版快捷键表，并补齐现代补充键

**桌面版**

- `native/`：Win32 + WebView2 单文件套壳，产物 `dist/ReadBookModern.exe`（366 KB，前端全内嵌）
- 页面映射到 `https://readbook.local` 虚拟源，保证 localStorage 持久化
- 图标、版本信息、DPI 清单全部内嵌；支持 `--devtools` 与 `--remote-debugging-port`

**验证**

- 单元测试 46/46（真 GBK / Big5 字节流、方案串往返、行索引、去硬回车、通配查找、INI 导入）
- 浏览器验收 23/23（含页/双页模式整页对齐、滚轮翻页、窄窗口退化）
- 打包版验收 12/12（真启动 exe、拖放打开、重启后记录仍在）

**已知限制**

- `ReadTime.4RB`(UPX) / `SetupWizard.4rb`(Petite) 的资源未解包，对应面板按 ini 键重建
- 方案串尾部 9 个整数语义未确证，按不透明字段原样保留
- 桌面版未签名；无文件关联/安装包；仅 Windows
