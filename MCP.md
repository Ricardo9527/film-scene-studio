# Film Scene Studio · MCP

MCP 是可选功能。使用 Node.js 24 或更新版本，在本仓库根目录执行命令。将路径指向实际安装位置，使用随应用提供的 `MCP/server.mjs`。

## macOS

```sh
server="/Applications/Film Scene Studio.app/Contents/Resources/MCP/server.mjs"
node scripts/setup.cjs --server "$server" --check
node scripts/setup.cjs --server "$server" --register
```

## Windows PowerShell

将第一行改为完整解压或安装后的目录。

```powershell
$app = "$env:LOCALAPPDATA\Programs\Film Scene Studio 0.3.13"
$server = Join-Path $app 'resources\MCP\server.mjs'
node scripts/setup.cjs --server "$server" --check
node scripts/setup.cjs --server "$server" --register
```

## 检查连接

- `--check` 只验证适配器及工具列表。应用关闭时可显示 `43 tools` 和 `offline`。
- `--register` 将 `film_scene` 注册到 Codex 的 `config.toml`，已有配置会先备份。遇到同名冲突时脚本停止。
- 重新加载 Codex，打开 Studio 和工程。依次调用 `get_film_scene_service_status` 和 `get_film_scene_project`，确认工作区、活动场景和工程版本。
- 移除时，在相同路径下把 `--register` 改为 `--remove`。脚本只移除自己管理的配置。

请在操作前确认工程和修改范围。云端生成会消耗积分，须单独确认。
