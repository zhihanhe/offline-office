# Offline Office

一个 HTML 文件，打开就能写文档、做表格、放映幻灯片和批注 PDF。无需安装、账号、服务器或 CDN。**断网即可编辑和保存**。只有在 S3 面板主动浏览、上传、导入或下载时，应用才会访问配置的对象存储。

[下载 offline-office.html](https://raw.githubusercontent.com/zhihanhe/offline-office/main/offline-office.html) · [S3 配置与排错](docs/s3.md) · [MIT 许可证](LICENSE)

![Offline Office 工作区](docs/screenshots/home.png)

## 开始使用

1. 下载仓库根目录的 `offline-office.html`。如果浏览器显示源代码，使用「另存为」保留 `.html` 后缀。
2. 双击文件，推荐使用新版桌面版 Chrome 或 Edge。可以先断网，再打开文件试用。示例文档可编辑、复制或删除。
3. 新建文件，或拖入现有文件。点击顶部的「保存」或按 Ctrl+S，Mac 使用 ⌘S。首次保存请选好目标位置。未提供本地写入接口的浏览器会下载一个新副本。
4. 下次打开**刚保存的 HTML**。分享单份文件请使用「导出」，整个 HTML 内含应用、所有文档及历史版本。

浏览器会尝试将改动备份到 localStorage。浏览器的容量、隐私模式及本地文件隔离设置会影响恢复，重要内容请保存到磁盘。通过「工具 → 保存版本快照」保留可回退的版本，最多 20 个，受容量限制。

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

- 导入 Office 文件时会重建文档结构。复杂排版、SmartArt、数据透视表、原生图表和动画等可能有差异，建议保留原件。旧版二进制 DOC、XLS 和 PPT 请先转换为 OOXML。
- PDF 编辑以批注和页面操作为主。扫描件没有 OCR。特殊字体、复杂图形和加密文档可能显示不完整。重新生成的批注 PDF 不保留原密码保护。文档导出 PDF 使用简化排版，会跳过文档内嵌图片。中文等非 ASCII 字符依赖本机字体渲染，嵌入位图字形和 Unicode 映射。
- 大文件的导入、导出和 S3 传输需要在内存中完成，不提供分片上传或断点续传。工作区 JSON 和 HTML 是明文，请只打开可信文件，使用私有桶和最小权限凭据。

## 构建与测试

使用预制 HTML 无需安装任何软件。修改源代码后，在 macOS、Linux 或 WSL 中用 POSIX shell 和 Node.js 22+ 构建。构建会校验脚本语法、生成内容安全策略的脚本哈希并嵌入许可证。

```sh
./build.sh
node tests/test-s3.mjs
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
# 另需 Python 3 生成外部 XLSX 样例，并指定本机 Chrome 或 Chromium 的可执行路径
CHROME=/usr/bin/chromium node tests/test-import-xlsx.mjs
```

程序按功能分布在 `src/`，构建顺序见 `build.sh`。S3 签名和传输逻辑在 `src/91-s3.js`，面板在 `src/92-s3-dialog.js`。请修改源码后重新构建，直接修改生成文件的脚本会使 CSP 哈希失效。

## 来源

本项目基于 Marc Sigmund 的 [ZenOffice](https://github.com/marcsigmund/zenoffice/tree/ea53ee3b25df26d2a31cda7af73dd5df92d3231e)，保留了上游 MIT 许可证、编辑器及文件格式。此版本加入中文工作区与模板、手动 S3、离线协作、中文 PDF 字形和断网测试。
