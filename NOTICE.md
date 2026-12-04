# 声明与第三方说明

本仓库是对 1998–2003 年 Windows 中文阅读器 **ReadBook 1.5**（作者：余民 / YuMin，
共享软件，站点 `readbook.com.cn`）的**独立重写与兼容性研究**。

## 1. 不含原程序二进制

仓库里**没有** `ReadBook.exe`、`.4RB` 插件、`READBOOK.HLP` 等原程序的任何二进制文件，
也没有原程序的注册/授权相关内容。构建与运行本仓库产物**不需要**原程序。

## 2. `recovered/` 的定位

`recovered/` 是逆向取证的产物，用途是**互操作性说明**（让重写版能读老配置、老外观方案，
让使用者能理解字段含义）。其中包含：

- 资源层面的**事实性描述**（对话框有哪些控件、菜单命令 ID、加速键表、配置键名与取值）；
- 由资源导出的部分**逐字文本**（内置帮助全文、对话框文案、20 套出厂外观方案串、配置样本）。

后者属于对原作品的引用。若你打算**公开发布**本仓库，建议二选一：

1. 把 `recovered/` 从公开仓库中移除（`.gitignore` 里加一行 `recovered/`），只保留
   `docs/` 里的规格性描述；
2. 或保留但在 LICENSE/NOTICE 中明确"仅用于兼容性研究与个人使用，版权归原作者"。

**不建议**把原程序二进制、注册机、补丁、破解产物放进任何仓库。

## 3. 数据来源说明

`recovered/specimen-*.ini` 来自一台机器上的真实配置（含文件路径与用户名），
公开前请自行脱敏或删除。

## 4. 商标与运行时

- "ReadBook" 名称及相关标识归原作者所有；本项目使用该名称仅为说明**兼容对象**。
- 桌面版依赖 **Microsoft Edge WebView2 Runtime**（微软，随 Windows 分发）。
  构建时自动下载的 WebView2 SDK（NuGet 包 `Microsoft.Web.WebView2`）遵循其自身许可，
  **不随本仓库分发**。
- 其余依赖：无。Web 版零依赖，构建脚本只用 Windows 自带的 PowerShell 与 VS2022 工具链。

## 5. 来自 legado 的代码引用

本项目的以下文件移植自 **[legado（阅读 3.0）](https://github.com/LegadoTeam/legado)**，
版权归 legado 团队及贡献者所有，感谢他们公开这些沉淀多年的中文阅读规则：

| 本项目文件 | 上游来源 | 引用内容 |
|---|---|---|
| `web/js/core/typography.js` | `app/src/main/java/io/legado/app/help/book/ContentProcessor.kt`、`app/src/main/java/io/legado/app/constant/AppPattern.kt`、`app/src/main/java/io/legado/app/help/book/ContentHelp.kt` | 段落首尾空白清理、零宽字符 / 字数统计 / 作者署名 / `<usehtml>` 块清洗正则、引号预处理规则 |
| `web/js/core/chapters.js` | `app/src/main/assets/defaultData/txtTocRule.json`、`app/src/main/java/io/legado/app/model/localBook/TextFile.kt`、`app/src/main/java/io/legado/app/help/book/ContentProcessor.kt` | 25 条默认章节标题正则、自动择优算法、`sameTitleLineMatcher` 去重标题规则 |
| `web/js/core/lazybook.js` | `app/src/main/java/io/legado/app/model/localBook/TextFile.kt`、`app/src/main/java/io/legado/app/model/ReadBook.kt`、`app/src/main/java/io/legado/app/help/book/BookExtensions.kt` | 512 KB 流式目录扫描、章节字节偏移与随机读取、3 章滑动窗口、按文件指纹失效的目录缓存 |
| `web/js/core/resegment.js` | `app/src/main/java/io/legado/app/help/book/ContentHelp.kt` | `reSegment` / `findNewLines` 正则链与引号状态切分逻辑 |
| `web/js/core/epub.js` | `app/src/main/java/io/legado/app/model/localBook/EpubFile.kt`、`EpubToc.kt`、`modules/book/src/main/java/me/ag2s/epublib/epub/EpubWriter.java`、`EpubReader.java` | EPUB 读写流程与 OPF / NCX 结构约定 |

上游项目采用 **GPL-3.0**（见 <https://github.com/LegadoTeam/legado/blob/master/LICENSE>）。
上述移植部分及其衍生改动遵循 GPL-3.0；本仓库的 MIT 许可只覆盖其余自行编写的代码与文档。
再分发或改变整体许可前，请自行评估 GPL-3.0 的义务。README 中亦有同样说明。

## 6. 免责

本项目按"现状"提供，不提供任何担保。使用者需自行确认在其所在司法辖区内的合法性，
并对使用后果负责。作者不对因使用本软件造成的任何损失承担责任。
