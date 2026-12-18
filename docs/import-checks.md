# 笔记迁移的实测范围

[打开小木箱](https://xiaomuxiang.zhihanhe007.chatgpt.site/) · [更新浏览器扩展](https://xiaomuxiang.zhihanhe007.chatgpt.site/?extensions=1)

下表记录小木箱在公开样本上核对过的内容。样本来自第三方开源项目，不能代表所有客户端版本。每组测试都经过文件选择、迁移预检、确认写入、保存 HTML 和断网重开。对照原文件检查时，还应留意预检清单里的「需核对」。

| 入口 | 公开样本 | 已检查的内容 | 限制 |
| --- | --- | --- | --- |
| Evernote | [Joplin](https://github.com/laurent22/joplin/tree/fa452cfadd7e7a9cc287aaf1afc88e4fc11f0e3e/packages/app-cli/tests/enex_to_md) 和 [Yarle](https://github.com/akosbalasko/yarle/tree/1ab3ef4a71ad337b13f366473fbc8376c86757ee/test/data) 的 5 个 ENEX 文件 | 11 篇笔记。默认识别出 1 篇重复。选择保留副本后核对标题、标签、部分正文和 3 个内嵌资源的字节。 | 样本有内部链接和空正文提示。文件内没有笔记本名时改用文件名。|
| 有道云笔记 | [youdaonote-pull 的 test.note](https://github.com/DeppWang/youdaonote-pull/blob/795375b0b0df7c341a5c74b8842b2d0572bd290b/test/test.note) | 1 篇 XML 1.0.3 笔记，核对了标题层级、列表文字和粗体。 | 样本中的远程图片未下载。未验证整库、标签和附件还原，也没有依据说明当前客户端一定能直接导出此文件。 |
| Notion 的 Markdown 和 CSV | [Obsidian Importer 导出包](https://github.com/obsidianmd/obsidian-importer/blob/fa9444a188459f227b07ec121ad03d26bd6b301a/tests/notion/Notion.Test.Export.zip) | 278 个 Markdown 页面和 1 个数据库。逐格对照全部记录与导出视图两份 CSV，全部记录有 269 行、5 列。 | 表格保留导出时的值，不重建公式、动态视图、权限或关联逻辑。 |
| Notion 的层级 | [AppFlowy 的导入样本](https://github.com/AppFlowy-IO/AppFlowy-Collab/tree/be5aa89b4aeafd4e7159e92b86784c02caaa85ce/collab/tests/importer/asset) | 一份单页样本和另一份含 79 页、12 个数据库的导出包。检查了多级父路径。 | 部分链接目标或附件没有包含在导出包中，请检查提示。 |
| Notion 的 HTML | [Obsidian Importer HTML 包](https://github.com/obsidianmd/obsidian-importer/blob/fa9444a188459f227b07ec121ad03d26bd6b301a/tests/notion/notion-testspace.zip) | 4 个页面，核对了 3 个子页面的归属和 5 个本地 JPG 文件的文件名与字节。 | 原页面中的文件链接保留为附件。在线图片不会自动下载。 |

## 官方导出说明

- [Evernote 桌面端导出](https://help.evernote.com/hc/en-us/articles/209005557-Export-Notes-and-Notebooks-as-ENEX-or-HTML)列出 ENEX 和 HTML。小木箱的 Evernote 入口只接收经样本验证的 ENEX。
- [Notion 导出说明](https://www.notion.com/zh-cn/help/export-your-content)列出不同导出方式。请保留 ZIP 或解压后的目录结构、原文件名和页面 ID。小木箱会跳过已识别的工作区索引，避免重复计入页面数。
- [有道 Windows 更新日志](https://note.youdao.com/help-center/changelog_windows.html)提到导出功能，没有给出本项目可依赖的完整备份格式规范。普通笔记仅读取已核对的有道 XML 1.0.3 结构。另支持有道白板编辑器导出的 Excalidraw 场景。普通 HTML、Markdown 文档请在「本地文件」中导入。

ZIP 是容器。任意压缩包不会直接作为某个平台的备份导入。只有识别到相应的页面或数据库标识，才会按 Notion 导出包处理。

## 网页与白板

Evernote 和 Notion 网页笔记使用模拟页面测试。三个平台均未使用真实登录账号验证。文件样本测试只覆盖文件入口。

有道普通笔记测试加载公开的 [Bulb 编辑器](https://note.youdao.com/newEditor/bulb.html)和 [Bulb V1 编辑器](https://note.youdao.com/newEditorV1/bulb.html)。测试使用本地构造的有道外层页面，在同一标签页中交替显示这两版编辑器。测试脚本通过键盘写入两篇样本，保留旧编辑器内容，并在外层放置无关的列表和 Markdown 编辑区。所有浏览器网络请求均由测试环境本地处理或拦截。

Chrome for Testing 和 Edge 的工具栏测试核对了中文标题、分段、加粗、原文链接、空正文提示、延迟加载、切换笔记、重复点击和离线 HTML 重开。批量测试在临时副本中预授有道网站权限。WebKit 使用模拟扩展接口、中文标题和英文正文。未核验私人笔记、整本迁移、长文未加载部分及有道附件的完整性。

![两篇自建样本迁入本机收件箱后的标题和可编辑正文](screenshots/youdao-note.png)

白板单独使用[有道公开的 Excalidraw 编辑器](https://note.youdao.com/excalidraw/index.html?readonly=false&platform=web)测试。测试把经过校验的编辑器放入本地构造的同源页面，在无账号、断网的浏览器中绘制矩形、文字和椭圆。Chrome for Testing 和 Edge 触发工具栏动作，WebKit 使用模拟扩展接口。测试核对了画布像素、标题、原文链接、空白画布拦截、去重和离线重开。尚未验证 Safari 原生安装或有道私人账号页面。

[白板实测](../tests/youdao-board.cjs)逐字节比对有道公开版编辑器导出的原件。迁入后检查三个元素对应区域的像素，双击改字、移动椭圆、撤销和重做，再添加箭头。将小木箱的编辑版导回该编辑器，确认修改后的文字、椭圆位置和新增箭头。关闭编辑器的导出接口后，另测 PNG 快照是否与原画布像素一致。详见[扩展说明](extensions.md#有道白板)。

[旧数据测试](../tests/test-youdao-library.cjs)的 `CASE=upgrade` 使用 1.2.1 安装包和当时的应用 HTML 迁入模拟全库。保留浏览器原资料库，只更换网页代码，验证旧附件自动显示、负坐标、隐藏已删除图形、文字与矩形绑定、修改保存、刷新重开以及窄屏操作。Chrome 与 Edge 均通过，升级后未再次请求模拟有道接口。

[离线导入](../tests/test-notes.cjs)用自建白板核对本地图片、拒绝加载远程图片、保留未知元素、撤销和丢弃修改、原附件字节不变及拒绝伪装成白板的网页。

## 有道个人库迁移

扩展使用有道网页的只读操作。对照了[有道网页版](https://note.youdao.com/web/)使用的目录分页、文件元数据和资源路径，以及第三方工具 [youdaonote-pull 的读取流程](https://github.com/DeppWang/youdaonote-pull/blob/795375b0b0df7c341a5c74b8842b2d0572bd290b/core/api.py)。这些网页接口可能变化。没有验证个人账号当前能否得到相同响应，也没有使用用户的登录资料或笔记链接。

[自动测试](../tests/test-youdao-library.cjs)对 [XML 文件](https://github.com/DeppWang/youdaonote-pull/blob/795375b0b0df7c341a5c74b8842b2d0572bd290b/test/test.note)和[压缩字段的 JSON 笔记样本](https://github.com/DeppWang/youdaonote-pull/blob/795375b0b0df7c341a5c74b8842b2d0572bd290b/test/test.json)核对 SHA-256，再把它们与自建笔记放入本地模拟的分页目录。浏览器不访问真实有道账号或服务器。JSON 样本只用来验证整库读取时的正文转换，本地文件入口仍只接收已核验的 XML 1.0.3 笔记。

Chrome for Testing 和 Edge 使用打包脚本，在隔离副本预授有道网站权限。WebKit 模拟扩展接口，未验证 Mac 上 Safari 的安装和授权。结果如下。

- 一个有道标签页，4 个文件夹（含根目录和空目录），排除已删除条目后发现 9 个文件。新增 7 份，1 份已加密被跳过，1 份模拟无权限读取失败。3 份因第三方图片或附件缺失标记需核对。
- 逐字节核对 6 个本地附件，包括元数据中单独列出的附件。断言没有向外部图片站点发请求，也没有把模拟校验值写入文档和报告。
- 验证未登录、登录失效、分页、同名文档、层级筛选、停止后重开、重复迁移保留本地编辑，以及保存 HTML 后离线重开。未验证大规模账号容量、全部特殊内容或真实服务的下载限制。

### 两篇文档与一张白板

用上述两份公开样本和自建的 Excalidraw 文件模拟同一文件夹中的三份资料。通过 Chromium 的工具栏操作选中带有迁移向导的目标页，再用原地址重新打开，核对文档数、正文和白板原件字节。以下结果来自隔离测试，无法确定真实账号的响应类型。

- 将有效内容的响应类型设为 `text/html`。1.2.0 在第一篇提示登录，显示发现 1、失败 0。1.2.1 识别内容后新增 3 份，重试识别出 3 份重复。两个公开样本有无法在模拟环境取得的资源，均提示需核对。
- 分页接口只列 1 份、目录元数据显示 3 份时，复核同一文件夹，补齐另外两份。另测具名字段的自建 JSON 文档。
- 单个文件返回 HTTP 401 或登录页时，原账号仍有效就只报该文件失败，其余两份送达目标页。登录真正失效或根目录已变化时停止，报告显示失败 1、未处理 2。
- 模拟第一次只迁入一张白板，两篇文档恢复可读后重试，收件箱和目标页各新增 2 份、识别 1 份重复。

## 传给指定的小木箱页面

[目标页测试](../tests/extension-target.cjs)在 Chrome for Testing 和 Edge 中用真实工具栏动作选择工作区，网页响应和有道目录用本机样本模拟。WebKit 使用 Safari 包内代码和模拟扩展接口。未在原生 Safari 或真实私人账号上测试。

- 39 篇笔记分批追加到选定的标签页，包含空目录和一个 5 MiB 测试附件。核对原文档、附件内容、当前指南定位、重新打开和重复导入后的本地修改。
- 切换到另一个地址重新读取 7 篇有道笔记，确认只发送本次涉及的笔记。目标刷新或切换工作区时中止。Chrome 和 Edge 另测了同址旧标签页拒绝覆盖、接收下一篇和三平台混合收件箱。
- Chrome 和 Edge 的[原目录升级测试](../tests/test-extension-upgrade.cjs)先把一篇模拟有道笔记写入 1.2.1，再将 1.3.0 解到同一目录。在相同浏览器配置中核对扩展 ID、收件箱旧笔记和目标页刷新后的正文。

## 复核方法

[文件样本清单](../tests/import-samples.json)固定了上游仓库、提交、路径和 SHA-256。[有道普通笔记资源清单](../tests/youdao-note-assets.json)和[白板资源清单](../tests/youdao-board-assets.json)记录公开编辑器文件的 SHA-256。仓库不附带这些第三方文件。以下测试仅在开发者主动传入 `--fetch` 时下载文件，校验失败即停止。导入阶段保持离线。

```sh
python3 extension/build.py
node tests/test-public-imports.cjs --fetch
node tests/test-extension-upgrade.cjs
for scenario in normal short denied html timeout switched retry upgrade
do
  CASE=$scenario node tests/test-youdao-library.cjs --three --fetch
done
node tests/test-youdao-library.cjs --target --fetch
EXT_BROWSER=/path/to/msedge node tests/test-youdao-library.cjs --target --fetch
node tests/test-youdao-library.cjs --webkit --target --fetch
node tests/test-extension.cjs --youdao --fetch
node tests/test-extension.cjs --youdao --batch --fetch
EXT_BROWSER=/path/to/msedge node tests/test-extension.cjs --youdao --fetch
node tests/test-extension.cjs --webkit --youdao --fetch
node tests/test-extension.cjs --board --fetch
EXT_BROWSER=/path/to/msedge node tests/test-extension.cjs --board --fetch
node tests/test-extension.cjs --webkit --board --fetch
```

也可使用 `SAMPLE_DIR`、`WHOLE_DIR`、`YOUDAO_DIR` 或 `BOARD_DIR` 分别指定文件导入、整库迁移、普通编辑器或白板的校验样本，省略 `--fetch`。自制文件只用于验证程序行为，不作为平台格式的证明。
