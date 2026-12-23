# Film Scene Studio

在三维场景中布景、取景和设计运镜。macOS 与 Windows 共用工作区，可以打开同一份 `.filmscene` 工程。

[0.3.13 预发布版](https://github.com/Ricardo9527/film-scene-studio/releases/tag/v0.3.13) · [SHA-256 校验值](SHA256SUMS.txt) · [MCP 接入](MCP.md) · [MIT](LICENSE)

## 让 Codex 帮你安装

把下面这一行发给能操作你电脑的 Codex 即可。

```text
帮我安装 https://github.com/Ricardo9527/film-scene-studio
```

**默认一起配置 MCP**，让 Codex 可以连接 Studio，帮你布景、调整机位和编辑运镜。只想自己用软件时，补一句「只装软件，不配 MCP」。

**给 Codex**　收到安装请求后，请先读 [AGENTS.md](AGENTS.md) 的安装步骤。按平台下载并校验本页的 **0.3.13 预发布版**，使用仓库脚本安装并注册内置的 `film_scene` MCP。已有同版应用时直接[配置连接](MCP.md)，无需重复安装或从源码编译。

首次连接可能需要重新加载 Codex。打开 Studio 和一个工程后，可以问 Codex「我现在打开的是哪个场景？」来确认连接。

## 手动下载安装

| 平台 | 下载 | 安装方法 |
| --- | --- | --- |
| Apple 芯片 · macOS 27 及以上 | [Mac ZIP](https://github.com/Ricardo9527/film-scene-studio/releases/download/v0.3.13/Film-Scene-Studio-0.3.13-mac-arm64.zip) | 解压后将 Film Scene Studio 拖到「应用程序」 |
| Apple 芯片 · macOS 14 至 26 | [Mac ZIP · 系统 WebKit](https://github.com/Ricardo9527/film-scene-studio/releases/download/v0.3.13/Film-Scene-Studio-0.3.13-mac-system-arm64.zip) | 解压后将 Film Scene Studio 拖到「应用程序」 |
| Windows x64 | [安装包](https://github.com/Ricardo9527/film-scene-studio/releases/download/v0.3.13/Film-Scene-Studio-0.3.13-Setup-x64.exe) | 运行安装程序 |
| Windows x64 | [便携版 ZIP](https://github.com/Ricardo9527/film-scene-studio/releases/download/v0.3.13/Film-Scene-Studio-0.3.13-win-x64.zip) | 完整解压后运行 `Film Scene Studio.exe`，保留旁边的资源文件 |

Mac 版为本地签名，尚未经过 Apple 公证。Windows 版未签名。首次打开时系统可能显示安全提示。使用预发布版前，请备份重要工程，跨平台试用时先打开副本。

## 试拍一段运镜

1. 打开「竹林茶楼」示例。拖动视口、调整焦距，按 **K** 记录机位。
2. 切换到「时间线」，点击右侧的「＋ 新建路径」，选择运镜方式。
3. 调整路径和时长，点击播放预览。保存工程后，可以在另一台电脑继续编辑。

本地编辑和预览无需 API Key。云端生成需要在设置中配置自己的 Atlas Key，提交前请确认积分消耗。

## 从源码构建

使用 Node.js 24 或更新版本。在仓库根目录安装共享依赖。

```sh
npm ci --prefix 统一工作区
```

构建默认可以不带示例。要使用示例或运行完整工作区测试，请先用 Python 3 从上表任意一个 ZIP 中提取示例，把命令中的文件路径换成本地路径。

```sh
python3 scripts/prepare-example.py /path/to/Film-Scene-Studio-0.3.13-win-x64.zip
```

### macOS

安装 Xcode 命令行工具后运行以下命令。产物位于 `Viewfinder/Build`，使用系统 WebKit 时可指定 `FILM_SCENE_WEBKIT=system`。

```sh
bash Viewfinder/build.sh
```

### Windows x64

```sh
npm ci --prefix Viewfinder/Windows
npm --prefix Viewfinder/Windows run windows
```

产物位于 `Viewfinder/Windows/release`。详见 [Windows 构建和测试](Viewfinder/Windows/README.md)。

### 本地测试

在装有 Bash、FFmpeg 和 ffprobe 的环境中运行以下命令。

```sh
node --test Viewfinder/Tests/*.test.mjs
npm --prefix 统一工作区 test
```

[历史版本 · Viewfinder 0.2.5](https://github.com/Ricardo9527/film-scene-studio/releases/tag/v0.2.5)
