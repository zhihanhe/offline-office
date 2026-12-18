# 小木箱 · 本地浏览器版

**[下载本地版精简包](https://raw.githubusercontent.com/zhihanhe/offline-office/local-browser/downloads/xiaomuxiang-local-browser.zip)** · [使用说明和权限设置](local-browser/README.md) · [校验值](downloads/xiaomuxiang-local-browser.sha256) · [返回主分支](https://github.com/zhihanhe/offline-office)

此分支可直接从浏览器迁移笔记，无需安装扩展。精简包需 Node.js 22 或更新版本，解压后 Mac 双击「启动小木箱.command」，Windows 双击 start.cmd，Linux 运行 ./start.sh。资料自动保存到当前用户主目录的 .xiaomuxiang/workspace.json，公开站点和扩展收件箱保持独立。

在 Mac 上可选择已登录的 Chrome、Edge 或 Safari 标签页，也可以用独立 Chrome 或 Edge 窗口登录。支持有道个人文件夹批量迁移，Evernote 和 Notion 可多选已加载页面。独立窗口已在 Chromium 和 Edge 的本地模拟页面测试，Mac 原生自动化和真实账号仍需验证。

![本地版迁移面板](docs/screenshots/local-browser.png)

## 原有离线版和公开站点

把散落各处的资料收在一起，装进一个能随身带走的 HTML 文件。

**[直接打开小木箱](https://xiaomuxiang.zhihanhe007.chatgpt.site/)** · [安装浏览器扩展](https://xiaomuxiang.zhihanhe007.chatgpt.site/?extensions=1) · [下载离线版](https://xiaomuxiang.zhihanhe007.chatgpt.site/download) · [备用下载 ZIP](https://raw.githubusercontent.com/zhihanhe/offline-office/main/downloads/xiaomuxiang-offline.zip) · [从旧版升级](#从旧版升级) · [批量迁移](#从本地迁移资料) · [迁移笔记](#迁移笔记) · [迁移 Notion](#迁移-notion) · [配置 S3](docs/s3.md) · [MIT 许可证](LICENSE)

![小木箱的三栏工作区和使用指南](docs/screenshots/home.png)

可以导入文档、表格、演示、PDF 和[核验过的笔记文件](docs/import-checks.md)。断网时也能导入、查找、编辑和保存。无需安装或注册，图标、插画和编辑器都放在文件里。下载的 HTML 不检查更新，只有在 S3 面板手动浏览或传输时才会连接指定的对象存储。

<details>
<summary>查看深色模式</summary>

![小木箱深色工作区](docs/screenshots/dark.png)

</details>

## 开始使用

**站点打不开时**，可从 [GitHub 下载离线版 ZIP](https://raw.githubusercontent.com/zhihanhe/offline-office/main/downloads/xiaomuxiang-offline.zip)，解压后双击「小木箱.html」。下载包只带应用和示例。要继续处理之前保存的资料，直接打开自己保存的 HTML。扩展收件箱也能独立使用，在普通网页点击工具栏里的小木箱即可打开。请先备份资料，避免清除网站数据或卸载扩展。

1. [打开公开站点](https://xiaomuxiang.zhihanhe007.chatgpt.site/) 即可使用。要断网使用，可以点左侧的「下载离线版」，或在 GitHub 的 [offline-office.html](offline-office.html) 文件页点「Download raw file」。
2. 离线版双击文件即可打开，推荐使用新版桌面版 Chrome 或 Edge。可以先断网，再打开文件试用。示例文档可编辑、复制或删除。
3. 选择左侧的「批量迁移」或「新建」。点击顶部的「保存」或按 Ctrl+S，Mac 使用 ⌘S。首次保存请选好目标位置。未提供本地写入接口的浏览器会下载一个新副本。
4. 下次打开**刚保存的 HTML**。分享单份文件请使用「导出」，整个 HTML 内含应用、所有文档及历史版本。

浏览器会尝试将改动备份到 localStorage。浏览器的容量、隐私模式及本地文件隔离设置会影响恢复，重要内容请保存到磁盘。通过「工具 → 保存版本快照」保留可回退的版本，最多 20 个，受容量限制。

### 在手机上使用

用手机[打开小木箱](https://xiaomuxiang.zhihanhe007.chatgpt.site/)。底部可以切换文件列表、最近打开和收藏，也可以新建或导入资料。左上角的木箱打开文件夹、笔记本和标签。用搜索框可以在本机找文件名、路径、笔记正文、表格单元格、幻灯片文字和附件名。

<img src="docs/screenshots/mobile-library.png" width="29%" alt="手机上的文件列表和底部导航"> <img src="docs/screenshots/mobile-slides.png" width="29%" alt="演示文稿的手机阅读界面"> <img src="docs/screenshots/mobile-pdf.png" width="29%" alt="适合屏幕宽度的 PDF">

| 打开后 | 常用手势和入口 |
| --- | --- |
| 文档和笔记 | 直接翻看、查找或跳到大纲中的标题。点「编辑」后再输入，底部工具可以横向滑动。 |
| 表格 | 滑动浏览，点单元格再点「编辑」输入数值或公式。编辑时点「选区」，再点另一个格子即可框选。 |
| 演示 | 左右滑动页面翻页。竖屏下可以阅读每张的文字和演讲备注。点「编辑」后可逐段改字。 |
| PDF | 默认按屏幕宽度显示。点页码跳页，点「批注」添加标记。长文件会按需绘制附近页面。 |
| 白板 | 点「编辑白板」，双指缩放和平移。选中文字或绑定了文字的图形后点「改文字」。仅图片快照无法逐个修改图形。 |

「完成」回到阅读模式。点右上角「保存」将整个工作区保存到本机，单个文件请点「… → 导出文件」。从列表进入文件后，左上角返回和浏览器返回都能回到列表继续浏览。

手机和电脑的浏览器各自保存本地数据。换设备可将保存的 HTML 传到目标设备，在「导入 → 从本机选择文件」中选它，也可以手动通过 S3 传输。网页笔记采集仍需电脑端扩展。功能在 Chromium、Edge 和 WebKit 的触控模拟环境中测试，手机系统的文件预览、下载和软键盘行为可能有差异。

### 在线预览和本地版

在带「预览」标记的专用站点上，打开页面时会读取 GitHub 主分支上的应用文件。页面可见时约每 20 秒向本站检查一次应用版本。尚未操作的页面会自动刷新，已操作的页面会提示另开新版。版本检查不会上传工作区。网络或代码仓库不可用时，站点可能显示上次可用的版本或内置备用版。

应用更新与个人文件同步相互独立。「下载离线版」只含应用和示例。编辑后请点「保存」保留自己的工作区。保存的 HTML 不带预览标记，双击后无需联网，也不再检查版本。要发布代码改动，请先运行 `./build.sh`，发布下载包时运行 `python3 extension/build.py`，将更新后的 `offline-office.html`、下载包和校验值一起提交到主分支。

## 从旧版升级

以前保存的 Offline Office 文件依然可以直接打开。要把其中的资料带进新版，先保留好旧文件，再打开刚下载的小木箱。

1. 在新版中点「工具 → 导入文件」，单独选择旧版保存的 HTML 或导出的工作区 JSON。小木箱只提取 HTML 内嵌的工作区数据。
2. 希望保留原来的收藏、标题和历史版本，可以在刚下载的新版中选择「替换工作区」并确认。当前工作区内容会被替换，请先保存已有改动。只想把旧文档加进来，选择「追加文档」，旧文件里的历史版本不会随文档一起追加。
3. 核对内容后，点「保存」，将文件另存为 `小木箱.html`。旧版使用指南等示例也属于文档，可以按需保留或删除。

## 从本地迁移资料

先从原应用导出文件，或把云盘内要迁移的目录完整下载到本地。Office 文件优先使用 DOCX、XLSX、PPTX。旧版 DOC、XLS 和 PPT 请先另存为新版格式。保留原件，便于核对排版和数据。

1. 打开「批量迁移」，选择文件或文件夹，也可以把多份文件或文件夹拖进窗口。浏览器需要支持目录选择或拖放目录才能保留相对路径。只选单个文件时也可以使用迁移面板进行预检。直接拖入一个文件或用 Ctrl+O 选一份文件会走快速导入。Evernote ENEX、有道 .note 和 Notion ZIP 文件会先打开迁移清单。
2. 在预检清单中筛出「需核对」「重复内容」或「读取失败」。同名但内容不同的文件自动编号，已有资料保持原样。相同类型、来源文件字节完全相同的项目默认只选一份，勾选重复项即可保留副本。损坏、空白或不支持的文件会单列原因。确认前关闭窗口不写入工作区。
3. 点击「迁移」追加选中内容。下载 JSON 报告可查看每份文件的来源、大小、结果、目标名称、可用的 SHA-256 指纹和已知转换差异。即使没有提示，也建议对照复杂表格、图表、批注与版式。关闭面板后可点顶部「撤销」一次撤回刚迁入的整批资料。
4. 左栏可按类型、收藏、已导入或来源文件夹筛选。中栏按文件名和路径搜索。右栏直接编辑，点左上角的「专注编辑」展开。窄屏下用左上角按钮在导航、列表和正文间切换。
5. 选择「保存工作区」，把更新后的 HTML 写入磁盘。单份文档可以独立导出。源目录不会被改动，后续编辑也不会回写到原件。

![迁移清单中的同名、重复、格式差异和失败提示](docs/screenshots/migration.png)

来源文件夹是保存下来的相对路径，按完整目录分组。工作区会记录来源文件名和可用的指纹，普通文件按原始字节的 SHA-256 查重，笔记则按每篇的标题、正文、元数据和附件计算指纹。编辑导入结果不会改变这个指纹。浏览器没有 Web Crypto 时请手动核对。报告和工作区可能透露文件名与目录结构，请谨慎分享。

迁移时只读入选中的本地文件，不连接原平台账号。批量迁移会跳过完整的 HTML 和 JSON 工作区，需要按上面的升级步骤单独导入。建议把大批含图片或 PDF 的资料分成几批处理并及时保存。

## 从网页迁移（试用）

[安装或更新小木箱搬家助手](https://xiaomuxiang.zhihanhe007.chatgpt.site/?extensions=1)。要把笔记放到已打开的工作区，请先在**目标小木箱页面**上点工具栏里的扩展图标，核对地址。点「导入收件箱已有笔记」即可把之前迁入的笔记和附件追加到此页。也可以选择「接收下一篇笔记」，再到笔记页面点扩展图标。[查看目标页说明](docs/extensions.md#选定接收笔记的小木箱)。

[打开有道迁移入口](https://xiaomuxiang.zhihanhe007.chatgpt.site/?extensions=youdao#d=d-guide)，也可以点小木箱左侧的「从网页迁移」。有道个人库迁移只需要一个已登录的有道网页。在同一窗口回到小木箱页面，点扩展图标，核对目标后选择「一键迁移有道全库」。授权后按目录读取笔记和可下载的附件，在本机保留文件夹层级。单个文件上限 24 MiB。扩展 1.4.0 会先清点目录，再逐篇读取。可展开「查看逐篇结果」检查漏项。请查看[整库迁移范围与限制](docs/extensions.md#有道个人库迁移)。

单篇迁移请在笔记正文显示后点工具栏的小木箱。有道白板优先迁移图形数据。若只有 PNG 快照，需从源白板重新迁移才能编辑图形。已用有道两版公开编辑器测试普通笔记。Evernote 和 Notion 使用模拟网页测试。有道整库迁移使用模拟接口和公开样本测试。三个平台均未用真实登录账号验证。

**有道白板**　已迁入的 `.excalidraw` 附件可直接打开。点击「编辑白板」移动图形、双击改字，再点「保存白板」。下方保留原始附件，另可导出修改后的 `.excalidraw`。[查看编辑界面和限制](docs/extensions.md#有道白板)。

**重要资料请点「保存」备份 HTML。** 工作区收到笔记后，网页在本机浏览器保存一份副本，刷新原地址可继续使用。扩展收件箱独立保留原件。清除网站数据或卸载扩展会丢失对应的本机资料。退出 Safari 或满 24 小时后临时扩展会移除。详见[下载、安装和隐私说明](docs/extensions.md)。

## 迁移笔记

打开「批量迁移」，选择来源。下表只列出用公开文件核对过的内容。详见[样本、测试结果和已知限制](docs/import-checks.md)。

| 来源 | 选择的文件 | 实测范围 |
| --- | --- | --- |
| Evernote | 桌面端导出的 ENEX | 笔记标题、正文、标签和内嵌资源。导出时勾选标签。缺少笔记本名时按文件名归类。 |
| 有道云笔记 | XML 1.0.3 版的 `.note` 和 `.excalidraw` 白板 | 已核对笔记样本正文和部分格式，用有道公开版白板编辑器测试了图形编辑和重新打开。未验证笔记本、标签或附件的完整迁移。 |
| Notion | 原始导出 ZIP 或其解压目录 | Markdown 或 HTML 页面、目录层级、CSV 表格和部分本地附件。 |

已有独立 HTML 或 Markdown 文档时，选择「本地文件」。通用文档导入不会恢复笔记应用的元数据。不要通过更改扩展名转换文件。

确认迁移前请核对「需核对」「重复内容」和「读取失败」。在线图片不会自动下载。用「保存」保留整个工作区和附件。迁移报告包含笔记标题和路径，请谨慎分享。

![迁移的笔记及其笔记本、标签和附件](docs/screenshots/notes.png)

## 迁移 Notion

1. 在 Notion 打开要搬走的页面或工作区并选择导出。推荐「Markdown 和 CSV」，也支持 HTML。勾选「包含子页面」，选择导出所有文件和图片。可选时保留子页面文件夹，并导出数据库的全部内容。
2. 在小木箱点击「批量迁移 → Notion」，选择整个 ZIP，或选中解压后的完整文件夹。保留原文件名和目录，便于关联页面与附件。
3. 核对页面、数据库、记录和附件的数量。展开「需核对」查看缺失文件或失效链接。可以逐项勾选，确认前关闭窗口不会写入工作区。
4. 在左侧展开 Notion 目录，点页面名查看它和下级页面。正文链接、顶部路径和表格里的箭头都能跳转到已迁入的页面。搜索框能查找页面正文、数据库内容和附件名。点附件文件名或表格里的下载图标取回原文件。
5. 点击「保存」保留整个工作区。下次打开保存的 HTML 就能离线浏览和编辑，导入的个人资料不会随网站更新而发布。

![Notion 多级页面、可点击的内部链接和数据库入口](docs/screenshots/notion.png)

**数据库保留导出时的内容。** 已在 CSV 导出样本中验证表格数据。同一数据库的 `_all.csv` 和同名 CSV 分别放在「全部记录」和「导出视图」工作表，统计以完整表为准。请检查记录详情页的匹配结果。导出中的公式、关联和汇总按可读值保留，原有的自动计算、动态视图、权限及历史记录不会重建。

**先保留原件再核对。** 页面层级依赖导出的目录、页面 ID 和链接。只导出了部分页面时，缺失的正文和附件无法还原。仅有在线地址的图片不会自动下载。ZIP 解压上限为 128 MiB 和 10,000 个条目，大型工作区建议分批导出。单独导出 Word 或 Excel 不能代替保存整个工作区。

## 编辑和交换文件

| 功能 | 支持内容 |
| --- | --- |
| 文档 | 标题、富文本、列表、表格、图片、代码块、目录、批注、大纲、字数统计 |
| 表格 | 多工作表、跨表引用、约 150 个函数、图表、条件格式、筛选排序、冻结、填充 |
| 演示 | 多选、对齐、形状、图表、主题、版式、渐变、动画、备注、演讲者视图 |
| PDF | 阅读、文字提取、高亮、便笺、手绘、文本框、页面排序、旋转、删除与合并，支持常见密码保护格式 |
| 导入 | DOCX、XLSX、PPTX、PDF、CSV、TSV、Markdown、TXT、HTML、JSON、图片、ENEX、Notion 导出包、有道 .note（XML 1.0.3）、Excalidraw 白板 |
| 导出 | DOCX、XLSX、PPTX、PDF、Markdown、CSV、工作区 JSON 和完整 HTML |

- **Ctrl+K** 打开命令面板，**Ctrl+F** 查找和替换，**Ctrl+O** 导入，**Ctrl+Z** 撤销。
- 「工具 → 本机协作」通过 BroadcastChannel 交换 CRDT 操作。仅限支持同源通信的同一浏览器配置文件和本机窗口。创建会话后，把邀请码填入另一个窗口。加入会替换该窗口的文档列表。不会建立跨设备 WebRTC 连接。
- 「工具 → 本地 AI」使用浏览器已安装且可用的 Prompt API 模型，不触发模型下载。没有模型时，可手动复制提示词给外部本机模型，再将 JSON 粘贴回来预览。复制前注意提示词含全部当前文档。没有云模型 API。
- 如使用本机脚本修改 HTML 内的 JSON，按 Ctrl+K 搜索「检查本地 HTML」或「监听本地文件」，手动选择文件。持续监听需要 File System Access API。

## S3 手动传输

点击右上角 **S3**，填写 API 地址、区域、桶名称、寻址方式和凭据。支持 AWS Signature V4、临时会话令牌、路径式和虚拟主机式寻址。可以使用 Amazon S3、MinIO、Cloudflare R2 等兼容服务。浏览器直连需要桶允许跨域请求，详见 [配置示例](docs/s3.md)。

- **上传至 S3** 可选完整工作区 JSON（含历史版本）或单份文件的导出格式。默认附带 `If-None-Match: *`，在支持条件写入的服务上防止覆盖同名对象。
- **从 S3 导入** 支持按前缀浏览、输入完整对象键、原件下载和直接导入。打开工作区 JSON 后可追加文档，或确认后替换本地工作区。
- 关闭面板清除凭据。应用不将密钥写入 HTML、工作区、URL、localStorage 或日志。没有后台同步、远端删除或自动上传。保存和撤销只影响本机。

![S3 手动传输窗口](docs/screenshots/s3.png)

## 兼容范围

- 导入 Office 文件时会重建文档结构。复杂排版、SmartArt、数据透视表、原生图表和动画等可能有差异，建议保留原件。超链接和外部图片可能被忽略。
- PDF 编辑以批注和页面操作为主。扫描件没有 OCR。特殊字体、复杂图形和加密文档可能显示不完整。重新生成的批注 PDF 不保留原密码保护。文档导出 PDF 使用简化排版，会跳过文档内嵌图片。中文等非 ASCII 字符依赖本机字体渲染，嵌入位图字形和 Unicode 映射。
- 大文件的导入、导出和 S3 传输需要在内存中完成，不提供分片上传或断点续传。工作区 JSON 和 HTML 是明文，请只打开可信文件，使用私有桶和最小权限凭据。

## 构建与测试

使用预制 HTML 无需安装任何软件。修改源代码后，在 macOS、Linux 或 WSL 中用 POSIX shell 和 Node.js 22+ 构建。构建会校验脚本语法、生成内容安全策略的脚本哈希并嵌入许可证。

```sh
./build.sh
node tests/test-s3.mjs
node tests/test-site-preview.mjs
node tests/test-logic.mjs
node tests/test-sheet-funcs.mjs
node tests/test-crdt.mjs
node tests/test-export.mjs
```

浏览器测试需要 Playwright 和 Chromium，仅用于开发。测试会在本机打开构建产物，先断网执行编辑和保存，再用拦截的模拟 S3 请求测试传输，不需要云账号。

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/test-offline.cjs
node tests/test-mobile.cjs
# 可另装 WebKit 引擎复测触屏布局
npx playwright install webkit
node tests/test-mobile.cjs --webkit
# 批量迁移测试使用 Python 3 独立生成 DOCX、XLSX、PPTX 及冲突样例
python3 -m pip install python-docx openpyxl python-pptx
node tests/test-migration.cjs
# 笔记测试用 Python 3 标准库生成本地导出包和附件
node tests/test-notes.cjs
node tests/test-notion.cjs
# 构建两套浏览器扩展，再在 Chrome for Testing 中验证工具栏
python3 extension/build.py
node tests/test-extension.cjs
node tests/test-extension.cjs --batch
# 以下两项显式下载并校验公开样本，在浏览器断网模式下执行导入
node tests/test-public-imports.cjs --fetch
node tests/test-extension.cjs --board --fetch
# 另需 Python 3 生成外部 XLSX 样例，并指定本机 Chrome 或 Chromium 的可执行路径
CHROME=/usr/bin/chromium node tests/test-import-xlsx.mjs
```

为兼容已有下载链接，构建产物仍命名为 `offline-office.html`。应用内保存的默认文件名为 `小木箱.html`。

程序按功能分布在 `src/`，构建顺序见 `build.sh`。新来源可以向 `src/27-migration.js` 提供文件与相对路径，复用解析、查重和提交逻辑。预检与下载报告在 `src/28-migrate-ui.js`，资料库界面在 `src/30-home.js`。笔记的解析、附件关联和展示见 `src/31-notes.js` 到 `src/35-note-view.js`。Notion 的文件索引、页面与表格转换、目录导航见 `src/36-notion.js` 到 `src/38-notion-view.js`。S3 签名和传输逻辑在 `src/91-s3.js`，面板在 `src/92-s3-dialog.js`。请修改源码后重新构建，直接修改生成文件的脚本会使 CSP 哈希失效。

## 来源

本项目基于 Marc Sigmund 的 [ZenOffice](https://github.com/marcsigmund/zenoffice/tree/ea53ee3b25df26d2a31cda7af73dd5df92d3231e)，保留了上游 MIT 许可证、编辑器及文件格式。小木箱加入本地批量迁移、Evernote、Notion 和有道云笔记导入、三栏资料库、中文工作区与模板、手动 S3、离线协作、中文 PDF 字形和断网测试。木箱图标和使用指南插画的源文件分别为 [woodbox.svg](src/woodbox.svg) 和 [guide-cover.svg](src/guide-cover.svg)。

手机交互参考了 [GenOffice](https://github.com/genspark-ai/genoffice) 中本地搜索、快速切换文件和按编辑对象显示工具的设计思路。小木箱在现有离线编辑器内实现了触屏操作。

白板使用 [Rough.js 4.6.6](vendor/roughjs/README.md) 在本机绘制手绘风格的几何图形。[MIT 许可证](vendor/roughjs/LICENSE)随应用内嵌。
