# 小木箱搬家助手

[打开站点安装向导](https://xiaomuxiang.zhihanhe007.chatgpt.site/?extensions=1) · [Chrome 和 Edge 下载 ZIP](https://raw.githubusercontent.com/zhihanhe/offline-office/main/downloads/xiaomuxiang-chromium-1.0.2.zip) · [Mac 上的 Safari 下载 ZIP](https://raw.githubusercontent.com/zhihanhe/offline-office/main/downloads/xiaomuxiang-safari-1.0.2.zip) · [SHA-256 校验值](../downloads/SHA256SUMS)

## 从旧版更新

在 Chrome 或 Edge 中，先在扩展收件箱点「保存」备份 HTML，关闭收件箱。将新版解压到原来的扩展目录，覆盖同名文件。打开 `chrome://extensions` 或 `edge://extensions`，点小木箱的「重新加载」，确认版本为 1.0.2。刷新笔记网页。不要先卸载，卸载可能会清空收件箱。Safari 请先保存收件箱，再按下方步骤加载新版。

## 第一次使用

网页迁移仍在试用。有道普通笔记使用两版公开编辑器测试，Evernote 和 Notion 使用模拟网页。三个平台均未使用个人账号测试。

1. 在自己的浏览器里登录 Evernote、Notion 或有道云笔记，打开一篇有权限查看和保存的笔记。展开折叠内容，等图片和正文加载完成。
2. 点击浏览器工具栏的小木箱图标。首次使用时，按浏览器提示允许访问当前网页。小木箱会打开本机收件箱，可以直接编辑、搜索或撤销迁移。
3. 核对正文、图片和笔记上方的资源提醒。按「保存」导出整个收件箱，得到可以离线打开的 HTML。这个文件包含所有文档和附件，请妥善保管。

**一次搬多篇**　先在同一个浏览器窗口中分别打开笔记。在扩展收件箱点「从网页迁移」，选择平台，按提示允许访问它的网站。也可在普通网页点击扩展图标打开这个面板。扩展会按顺序处理当前窗口中该平台的标签页，列出新增、重复、未迁入和待核对项。关闭面板即可停止后续处理，已完成的笔记会保留。

**合并到另一个工作区**　公开站点、离线 HTML、不同浏览器的扩展收件箱各自保存。先在收件箱点「保存」，再到原工作区点「导入文件」，选择刚保存的 HTML 和「追加文档」。追加工作区会带入全部文档，请避免反复追加同一份备份。

## 安装

### 桌面版 Chrome 和 Edge

1. 下载共用的 ZIP 并解压到一个准备长期保留的目录。
2. 在 Chrome 地址栏打开 `chrome://extensions`，或在 Edge 打开 `edge://extensions`。
3. 开启「开发者模式」，点「加载已解压的扩展程序」，选择直接包含 `manifest.json` 的文件夹。
4. 将小木箱固定到工具栏。升级时先保存 HTML，再把新版解压到原目录并点扩展的「重新加载」。移动目录、更换浏览器配置或卸载可能使原来的收件箱不可用。

安装包未上架商店。公司管理的浏览器可能限制本地安装，请遵循管理员的配置。参见 [Chrome 安装说明](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) 和 [Edge 安装说明](https://learn.microsoft.com/microsoft-edge/extensions/getting-started/extension-sideloading)。

### macOS Safari 临时安装

1. 使用有「添加临时扩展」功能的新版 Safari。在「Safari → 设置 → 高级」中勾选「显示网页开发者功能」。
2. 到「开发者」标签页选择「添加临时扩展」（Add Temporary Extension…），选择 Safari ZIP 或解压后的文件夹，按提示完成认证。
3. 在「扩展」标签页启用小木箱并显示工具栏按钮。

**退出 Safari 或满 24 小时后，Safari 会移除临时扩展。请在此之前保存 HTML。** 如需恢复，用重新安装后的收件箱导入之前保存的 HTML。详见 [Apple 临时安装文档](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension)。

### Apple 签名安装

长期分发、iPhone 和 iPad 需要签名的包含应用，无法用此 ZIP 在 iOS 直接安装。目前没有 App Store 版本。在已安装 Xcode 的 Mac 上，从仓库根目录执行以下命令可以生成 macOS 和 iOS 工程。请把示例标识改成自己可签名的标识。

```sh
BUNDLE_ID=com.example.woodbox ./extension/package-safari.sh
```

脚本会核对 ZIP 的 SHA-256，调用 Apple 的打包工具，在独立目录中生成工程。在 Xcode 里选择目标、团队和签名后构建。发布还需要相应的开发者证书和分发流程。参见 [Apple 打包文档](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari)。

## 有道普通笔记

在有道网页打开一篇笔记，等右侧显示正文后，直接点浏览器工具栏的小木箱。单篇无需再选平台。收件箱会打开迁入的可编辑文档。扩展只读取当前页面已加载的内容，左侧列表中其他笔记不会一起迁入。

如果旧版显示「新增 0 篇」，先按上方步骤更新到 1.0.2 并刷新有道网页。新版会短暂等待正文加载。如果提示找不到编辑器，请确认当前标签页显示的是普通笔记。如果提示没有可读取的正文，请先确认笔记已解锁并显示内容。重试时可以直接回到有道网页点小木箱。如果提示重复，收件箱会打开原文档。

## 有道白板

在有道网页版打开白板，缩放和移动画布，让要保存的图形全部出现在画布内。选中图形时可先按 Esc 取消选择。点击扩展图标，收件箱里的「有道白板快照」应包含一张 PNG 图片，可在附件区下载。

只保留当前画面。屏幕外的内容不会自动拼接，图片也无法还原成可编辑的图形。画布尚未加载、没有可见图形或浏览器不允许读取像素时，扩展会提示重试。代码不会截取整个标签页。请保留源白板。

![公开版编辑器绘制的测试白板导入到本机收件箱](screenshots/whiteboard.png)

## 迁移范围

网页迁移只尝试读取已加载的当前笔记。未使用真实账号核验 Evernote、Notion 和有道的普通网页笔记。需要从文件迁移时，请查看[各平台实测格式与样本](import-checks.md)。

- 网页方式按页面上已加载的内容迁移。无法自动遍历账户、未展开的子页面或整个数据库。虚拟滚动、网页改版、跨域编辑框和受保护的附件都可能造成遗漏。无法识别正文时，可选中要保留的文字再点击图标，或使用「批量迁移」导入导出包。
- 仅保存可读取的嵌入图片、浏览器允许复制的已解码像素，以及可读取的内嵌数据和同源 Blob 附件。像素副本转成 PNG，动图可能仅保留一帧。每页资源的编码后总量限 12 MiB，画布转换限单张 1200 万像素。普通下载链接保留安全地址或说明，不自动下载远程文件。请核对附件提醒，保留原件。
- 根据来源网址、标题、正文、笔记属性和资源计算指纹。原内容相同会打开已迁入的文档，保留本地编辑。来源内容变化时会新建文档，遇到同名自动编号。

## 权限与本机数据

- 单篇迁移通过 `activeTab` 和 `scripting` 在点击时运行。没有常驻网页脚本、全网访问权、账户密码输入框、Cookie 权限或遥测。只在 Evernote、Notion 和有道云笔记的 [HTTPS 域名](../extension/sources.json) 上识别正文。不会调用平台的私有接口。
- 批量迁移时按所选平台请求可选网站权限。完成或取消时尝试收回本次新增权限。如果浏览器中途关闭，请自行在扩展设置中核对权限。
- 扩展不会把笔记发往小木箱站点。收件箱使用本机 IndexedDB，保存的 HTML 是明文文件。点击外部链接或手动使用 S3 时才连接对应服务。保留的网页链接会移除查询参数和大部分片段，部分原文链接可能只能打开平台首页。
- 仅迁移你有权保存的内容。原平台的访问规则仍然适用。小木箱为独立工具，与上述平台没有隶属关系。

## 开发及验证

在仓库根目录使用 Node.js 22+、Python 3、unzip 和 Playwright。构建使用 Python 标准库，输出两个包含完整本地编辑器的 ZIP 和校验值。扩展页面仅加载安装包中的脚本。普通 HTML 仍使用带哈希的单文件脚本。

```sh
python3 extension/build.py
npx playwright install chromium webkit
node tests/test-extension.cjs
node tests/test-extension.cjs --batch
EXT_BROWSER=/path/to/msedge node tests/test-extension.cjs
EXT_BROWSER=/path/to/msedge node tests/test-extension.cjs --batch
node tests/test-extension.cjs --webkit
node tests/test-extension.cjs --youdao --fetch
node tests/test-extension.cjs --youdao --batch --fetch
node tests/test-extension.cjs --board --fetch
```

Chrome for Testing 和 Edge 测试在隔离配置中触发真实工具栏动作。批量测试在临时副本中预授对应平台权限。WebKit 测试模拟扩展接口，加载 Safari 包内脚本。有道普通笔记和白板测试用隔离的本地外层页面加载经校验的公开版编辑器，未使用真实用户账号。发布签名版前还需在 Apple 设备验证安装、授权、重启和卸载行为。
