# Film Scene Viewfinder

在照片里找机位，沿相机路径预演，保存镜头和三维场景。支持 Apple Silicon Mac 和 Windows x64，也可以让 Codex 通过本机 MCP 控制取景器。

**[下载 0.2.5](https://github.com/Ricardo9527/film-scene-viewfinder/releases/tag/v0.2.5)** · [MCP 使用说明](MCP.md) · [操作与构建](Viewfinder/Windows/README.md) · [MIT](LICENSE)

## 让 Codex 帮你安装

在要使用软件的电脑上打开能运行本地命令的 Codex，把下面这段话发给它。

> 请从 https://github.com/Ricardo9527/film-scene-viewfinder 安装 Film Scene Viewfinder 和 MCP。先读 README.md、AGENTS.md 和 MCP.md，识别我的系统并检查已有安装。按仓库脚本校验并安装，保留现有 Codex 配置。启动应用，验证 15 个工具和服务版本。只做本地验证，不要读取我的密钥、上传素材或发起付费任务。

脚本下载当前版本，检查 SHA-256，安装到当前用户目录，验证 MCP，然后将 `film_scene_viewfinder` 加入用户级 Codex 配置。首次注册后，如果这条对话还没加载工具，请重启 Codex 或新开会话。下载、运行程序或修改配置时，系统可能需要你确认。云端沙盒无法替你操作本机桌面。

## 手动下载

| 平台 | 文件 | 打开方式 |
|---|---|---|
| Windows 11 x64 | [安装程序](https://github.com/Ricardo9527/film-scene-viewfinder/releases/download/v0.2.5/Film-Scene-Viewfinder-0.2.5-Setup-x64.exe) | 运行 Setup，按提示安装 |
| Windows 11 x64 | [便携 ZIP](https://github.com/Ricardo9527/film-scene-viewfinder/releases/download/v0.2.5/Film-Scene-Viewfinder-0.2.5-win-x64.zip) | 解压整个目录，运行 Film Scene Viewfinder.exe |
| Mac · Apple Silicon | [Mac ZIP](https://github.com/Ricardo9527/film-scene-viewfinder/releases/download/v0.2.5/Film-Scene-Viewfinder-0.2.5-mac-arm64.zip) | 解压后将 App 放到应用程序目录 |

[核对 SHA-256](SHA256SUMS.txt)。试用包未做 Windows 商业签名或 Apple 公证。Mac 使用本地签名。请核对来源，按系统安全提示操作。如设备策略阻止运行，请联系管理员。安装程序只安装应用；需要 Codex 时按 [已有安装](MCP.md#已有安装) 注册即可。

## 第一次使用

1. 已有 `.filmscene` 工程可离线打开。也可以从空间参考 ZIP 或 SPZ 新建，先试本地取景。三维预览需要可用的 WebGL 2。
2. 在「机位」查看覆盖率，按 K 暂存构图。在「视频」建立路径，按 C 记录关键帧，空格预演。默认只读打开外部工程，编辑前可另存工作副本。
3. 需要云端生成时，在「Atlas 设置」中填写你自己的项目 Key。单图、多图、文字起图、Render、局部替换预览、视频和高斯重建会调用外部服务。确认前检查上传素材和费用。只在本地预演、查看或导出已有结果不会提交生成任务。

软件内置运行时，日常使用无需编译、安装 Node.js 或 Blender。本仓库提供独立的跨平台 Viewfinder，不含 Chisel 工作区。源码历史沿用的 `Viewfinder/Windows` 目录同时构建两端。

## 数据与费用

工程和本地记录保存在你的设备上。生成时客户端直接向 World Labs 及其指定的素材端点发送本次输入，费用由你的服务账户承担。专用 Key 使用系统加密存储。未设置时，应用可读取本机 `~/.codex/secrets/atlas.env` 的 `WLT_API_KEY`。不要把 Key 写进聊天、Git 或问题报告。MCP 可以读取当前工程、返回截图及原图，使用前请确认连接的客户端可信。

## 从源码构建

使用 Node.js 24 和 npm。在仓库根目录运行以下命令。

```sh
cd Viewfinder/Windows
npm ci
npm test
node --test ../Tests/camera.test.mjs ../Tests/video.test.mjs
npm run test:electron
npm start
```

Mac arm64 打包使用 `npm run mac`，Windows x64 打包使用 `npm run windows`。成品输出到 `Viewfinder/Windows/release`。界面测试使用本地模拟服务，个人样例可选。测试不会要求提交 API Key。

## 许可与第三方服务

本项目原创代码按 [MIT](LICENSE) 许可，允许使用、修改、分发和商用，分发时须保留许可声明。第三方依赖分别遵循[各自的许可](THIRD_PARTY_NOTICES.txt)，另见[视频编码说明](Viewfinder/Windows/Codec-notices.md)。

这是独立开发的第三方客户端，与 World Labs 没有隶属、赞助或官方认证关系。MIT 许可仅涉及有权授权的软件，不授予第三方 API、模型、商标或生成内容的权利。使用 Atlas 前请阅读并遵守 [World Labs 服务条款](https://docs.atlas.worldlabs.ai/terms-of-service)、适用的使用政策和账户限制。仅处理你有权使用和上传的素材，保留要求保留的来源信息。生成内容能否商用取决于你的账户、服务条款与相关权利。
