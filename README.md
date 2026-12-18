# 小木箱

把散落各处的资料收在一起，装进一个能随身带走的 HTML 文件。

**[直接打开小木箱](https://xiaomuxiang.zhihanhe007.chatgpt.site/)** · [下载离线版](https://xiaomuxiang.zhihanhe007.chatgpt.site/download) · [从旧版升级](#从旧版升级) · [批量迁移](#从本地迁移资料) · [配置 S3](docs/s3.md) · [MIT 许可证](LICENSE)

![小木箱的三栏工作区和使用指南](docs/screenshots/home.png)

文档、表格、演示和 PDF 可以一起搬进来。断网时也能导入、查找、编辑和保存。无需安装或注册，图标、插画和编辑器都放在文件里。下载的 HTML 不检查更新，只有在 S3 面板手动浏览或传输时才会连接指定的对象存储。

<details>
<summary>查看深色模式</summary>

![小木箱深色工作区](docs/screenshots/dark.png)

</details>

## 开始使用

1. [打开公开站点](https://xiaomuxiang.zhihanhe007.chatgpt.site/) 即可使用。要断网使用，可以点左侧的「下载离线版」，或在 GitHub 的 [offline-office.html](offline-office.html) 文件页点「Download raw file」。
2. 离线版双击文件即可打开，推荐使用新版桌面版 Chrome 或 Edge。可以先断网，再打开文件试用。示例文档可编辑、复制或删除。
3. 选择左侧的「批量迁移」或「新建」。点击顶部的「保存」或按 Ctrl+S，Mac 使用 ⌘S。首次保存请选好目标位置。未提供本地写入接口的浏览器会下载一个新副本。
4. 下次打开**刚保存的 HTML**。分享单份文件请使用「导出」，整个 HTML 内含应用、所有文档及历史版本。

浏览器会尝试将改动备份到 localStorage。浏览器的容量、隐私模式及本地文件隔离设置会影响恢复，重要内容请保存到磁盘。通过「工具 → 保存版本快照」保留可回退的版本，最多 20 个，受容量限制。

### 在线预览和本地版

在带「预览」标记的专用站点上，打开页面时会读取 GitHub 主分支上的应用文件。页面可见时约每 20 秒向本站检查一次应用版本。尚未操作的页面会自动刷新，已操作的页面会提示另开新版。版本检查不会上传工作区。网络或代码仓库不可用时，站点可能显示上次可用的版本或内置备用版。

应用更新与个人文件同步相互独立。「下载离线版」只含应用和示例。编辑后请点「保存」保留自己的工作区。保存的 HTML 不带预览标记，双击后无需联网，也不再检查版本。要发布代码改动，请先运行 `./build.sh`，再将更新后的 `offline-office.html` 一并提交到主分支。

## 从旧版升级

以前保存的 Offline Office 文件依然可以直接打开。要把其中的资料带进新版，先保留好旧文件，再打开刚下载的小木箱。

1. 在新版中点「工具 → 导入文件」，单独选择旧版保存的 HTML 或导出的工作区 JSON。小木箱只提取 HTML 内嵌的工作区数据。
2. 希望保留原来的收藏、标题和历史版本，可以在刚下载的新版中选择「替换工作区」并确认。当前工作区内容会被替换，请先保存已有改动。只想把旧文档加进来，选择「追加文档」，旧文件里的历史版本不会随文档一起追加。
3. 核对内容后，点「保存」，将文件另存为 `小木箱.html`。旧版使用指南等示例也属于文档，可以按需保留或删除。

## 从本地迁移资料

先从原应用导出文件，或把云盘内要迁移的目录完整下载到本地。Office 文件优先使用 DOCX、XLSX、PPTX。旧版 DOC、XLS 和 PPT 请先另存为新版格式。保留原件，便于核对排版和数据。

1. 打开「批量迁移」，选择文件或文件夹，也可以把多份文件或文件夹拖进窗口。浏览器需要支持目录选择或拖放目录才能保留相对路径。只选单个文件时也可以使用迁移面板进行预检。直接拖入一个文件或用 Ctrl+O 选一份文件会走快速导入。
2. 在预检清单中筛出「需核对」「重复内容」或「读取失败」。同名但内容不同的文件自动编号，已有资料保持原样。相同类型、来源文件字节完全相同的项目默认只选一份，勾选重复项即可保留副本。损坏、空白或不支持的文件会单列原因。确认前关闭窗口不写入工作区。
3. 点击「迁移」追加选中内容。下载 JSON 报告可查看每份文件的来源、大小、结果、目标名称、可用的 SHA-256 指纹和已知转换差异。即使没有提示，也建议对照复杂表格、图表、批注与版式。关闭面板后可点顶部「撤销」一次撤回刚迁入的整批资料。
4. 左栏可按类型、收藏、已导入或来源文件夹筛选。中栏按文件名和路径搜索。右栏直接编辑，点左上角的「专注编辑」展开。窄屏下用左上角按钮在导航、列表和正文间切换。
5. 选择「保存工作区」，把更新后的 HTML 写入磁盘。单份文档可以独立导出。源目录不会被改动，后续编辑也不会回写到原件。

![迁移清单中的同名、重复、格式差异和失败提示](docs/screenshots/migration.png)

来源文件夹是保存下来的相对路径，按完整目录分组。工作区会记录来源文件名和可用的指纹，去重依据是原文件的 SHA-256，编辑导入结果不会改变这个指纹。浏览器没有 Web Crypto 时请手动核对。报告和工作区可能透露文件名与目录结构，请谨慎分享。

迁移时只读入选中的本地文件，不连接原平台账号。目前不解析 ENEX，也不直接连接 Notion 或 Google Docs。批量迁移会跳过完整的 HTML 和 JSON 工作区，需要按上面的升级步骤单独导入。建议把大批含图片或 PDF 的资料分成几批处理并及时保存。

## 编辑和交换文件

| 功能 | 支持内容 |
| --- | --- |
| 文档 | 标题、富文本、列表、表格、图片、代码块、目录、批注、大纲、字数统计 |
| 表格 | 多工作表、跨表引用、约 150 个函数、图表、条件格式、筛选排序、冻结、填充 |
| 演示 | 多选、对齐、形状、图表、主题、版式、渐变、动画、备注、演讲者视图 |
| PDF | 阅读、文字提取、高亮、便笺、手绘、文本框、页面排序、旋转、删除与合并，支持常见密码保护格式 |
| 导入 | DOCX、XLSX、PPTX、PDF、CSV、TSV、Markdown、TXT、HTML、JSON、图片 |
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
# 批量迁移测试使用 Python 3 独立生成 DOCX、XLSX、PPTX 及冲突样例
python3 -m pip install python-docx openpyxl python-pptx
node tests/test-migration.cjs
# 另需 Python 3 生成外部 XLSX 样例，并指定本机 Chrome 或 Chromium 的可执行路径
CHROME=/usr/bin/chromium node tests/test-import-xlsx.mjs
```

为兼容已有下载链接，构建产物仍命名为 `offline-office.html`。应用内保存的默认文件名为 `小木箱.html`。

程序按功能分布在 `src/`，构建顺序见 `build.sh`。新来源可以向 `src/27-migration.js` 提供文件与相对路径，复用解析、查重和提交逻辑。预检与下载报告在 `src/28-migrate-ui.js`，资料库界面在 `src/30-home.js`。S3 签名和传输逻辑在 `src/91-s3.js`，面板在 `src/92-s3-dialog.js`。请修改源码后重新构建，直接修改生成文件的脚本会使 CSP 哈希失效。

## 来源

本项目基于 Marc Sigmund 的 [ZenOffice](https://github.com/marcsigmund/zenoffice/tree/ea53ee3b25df26d2a31cda7af73dd5df92d3231e)，保留了上游 MIT 许可证、编辑器及文件格式。小木箱加入本地批量迁移、三栏资料库、中文工作区与模板、手动 S3、离线协作、中文 PDF 字形和断网测试。木箱图标和使用指南插画的源文件分别为 [woodbox.svg](src/woodbox.svg) 和 [guide-cover.svg](src/guide-cover.svg)。
