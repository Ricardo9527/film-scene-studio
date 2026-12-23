# Film Scene Studio

## 帮用户安装

用户说「帮我安装」并提供本仓库链接时，默认安装 Film Scene Studio 并为当前用户的 Codex 配置内置的 `film_scene` MCP。开始前简要说明会安装应用并更新 Codex 配置。用户只要软件时，省略 MCP 参数和相关步骤。仅询问用法或浏览链接时无需安装。

1. 确认能操作用户的目标电脑，检查系统、架构、已有 Studio 和 MCP 配置。使用 [README](README.md) 指定的 **0.3.13 预发布版**。按版本下载，避免 GitHub 的 Latest 指向旧版 Viewfinder。
2. 配置 MCP 需要 Node.js 24 或更高版本。先检查 `node --version`，缺少时用目标电脑的常规安装方式补齐，保留其他项目的 Node 环境。只装应用无需 Node.js。
3. 若只有链接，将本仓库的 `main` 分支下载到临时目录。已有同版 Studio 时跳到「已有安装」。首次安装时，在仓库根目录执行下方对应命令。脚本会选择 ZIP、核对 [SHA-256](SHA256SUMS.txt)、安装应用并注册 MCP。无需安装源码依赖或编译。

| 目标电脑 | 新装命令 | 默认安装位置 |
| --- | --- | --- |
| Apple 芯片，macOS 14 及以上 | `bash scripts/install-mac.sh --with-mcp` | `~/Applications/Film Scene Studio.app` |
| Windows x64，PowerShell | `& .\scripts\install-windows.ps1 -WithMCP` | `%LOCALAPPDATA%\Programs\Film Scene Studio 0.3.13` |

Mac 脚本会区分 macOS 14–26 和 27 及以上。Windows 脚本使用便携版。仅安装软件时去掉 `--with-mcp` 或 `-WithMCP`。

**已有安装**　找到同版 Studio 后，跳过下载安装。按 [MCP.md](MCP.md) 使用应用内 `server.mjs` 的实际绝对路径运行 `--check`，需要注册时运行 `--register`。Mac 同时检查 `/Applications` 和 `~/Applications`。遇到版本或配置冲突时保留原有安装、工程和设置，说明冲突再处理。

## 验证连接

- 分别报告应用版本及位置、MCP 注册状态和实际连接状态。检查返回 `43 tools` 和 `offline` 仅表示适配器可用。
- 若当前会话尚未载入工具，提示用户重新加载 Codex。打开 Studio 和工程后，先调用 `get_film_scene_service_status`，就绪后再调用 `get_film_scene_project`，用当前场景名确认连接。验证时保持工程不变，无需 Atlas Key，云端生成需单独确认。

## 开发

- macOS 和 Windows 共用 `统一工作区`。改动共享交互时检查两端，保留存档兼容性。先运行后台测试，避免打断用户。
- 不提交个人工程、密钥、服务描述文件、依赖目录和构建产物。
