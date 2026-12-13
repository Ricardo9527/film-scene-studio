# 用 Codex 操作 Film Scene Viewfinder

## 安装应用和 MCP

先下载或克隆 [公开仓库](https://github.com/Ricardo9527/film-scene-viewfinder)，在根目录执行对应命令。脚本使用 0.2.5 正式发布的 ZIP 和仓库内 SHA-256。Windows 自动安装采用便携目录，如需系统安装和文件关联可使用 Setup 后按下一节注册。

**Apple Silicon Mac**

```bash
bash scripts/install-mac.sh
```

安装位置为 `~/Applications/Film Scene Viewfinder 0.2.5.app`。

**Windows x64 原生 PowerShell**

```powershell
.\scripts\install-windows.ps1
```

安装位置为 `%LOCALAPPDATA%\Programs\Film Scene Viewfinder 0.2.5`。如 PowerShell 策略阻止执行，可手动安装后注册。不要关闭系统防护。

使用已下载 ZIP 时分别加 `--archive /绝对路径/文件.zip` 或 `-Archive 'C:\下载\文件.zip'`。同版本目录有不同内容时停止，避免覆盖。脚本先与随包服务适配器握手，再登记用户级 MCP。默认使用 `~/.codex/config.toml`，设置了 CODEX_HOME 时以其为准。修改已有配置前在同目录保留备份。命令执行完成后，应用与适配器不依赖仓库路径。

## 已有安装

如果已安装应用，或想单独检查、注册、移除 MCP，在仓库根目录运行下列命令。将路径改成实际位置。只想验证时在 setup.cjs 后加 `--check`，要移除脚本登记的条目时加 `--remove`。请在删除应用之前移除条目。移除不会删除工程、设置和历史。

Mac 示例

```bash
ELECTRON_RUN_AS_NODE=1 "/Applications/Film Scene Viewfinder.app/Contents/MacOS/Film Scene Viewfinder" "$PWD/scripts/setup.cjs"
```

Windows 示例

```powershell
$exe = 'C:\你的安装目录\Film Scene Viewfinder.exe'
$old = $env:ELECTRON_RUN_AS_NODE
try {
    $env:ELECTRON_RUN_AS_NODE = '1'
    & $exe "$PWD\scripts\setup.cjs" | Out-Host
} finally { $env:ELECTRON_RUN_AS_NODE = $old }
```

也可以用外部 Node.js 24 运行 `node scripts/setup.cjs --exe "应用可执行文件的绝对路径"`。安装时会保留已有配置。若已存在同名手动条目，请检查它后自行决定保留还是更换。

**手动登记**。在 Codex 的 MCP 设置中添加 STDIO 服务 `film_scene_viewfinder`，命令填 App 的可执行文件绝对路径，参数为包内 server.mjs 的绝对路径，环境变量设为 `ELECTRON_RUN_AS_NODE=1`。也可以将命令换成 Node.js 24 的 node，此时不设该变量。不要在全局环境中设置它。

| 系统 | 相对于安装目录的程序 | 适配器 |
|---|---|---|
| Windows | Film Scene Viewfinder.exe | resources/MCP/server.mjs |
| Mac | Film Scene Viewfinder.app/Contents/MacOS/Film Scene Viewfinder | Film Scene Viewfinder.app/Contents/Resources/MCP/server.mjs |

包内还带有 inspect.cjs、seed.cjs 和 skills。源码构建时由 `npm run build` 生成完整目录。保持这些文件一起使用。Codex 配置参考 [OpenAI MCP 文档](https://developers.openai.com/codex/mcp/)。

## 验证并开始使用

安装脚本显示 `MCP OK: 15 tools` 表示适配器可用。`Desktop: offline` 表示桌面应用还没启动。按需重启 Codex，打开新会话，发送下列指令。

> 使用 film_scene_viewfinder 检查连接。应用没开就启动它，读回版本和状态，不提交任何生成任务。

> 读取当前工程、相机和覆盖率。把我带到第一张参考照片的机位，等镜头停稳后截一张图。

> 在不改变原工程的情况下，查看这个 .filmscene 文件有哪些会话和参考图。不要上传内容。

0.2.5 跨平台客户端在 Mac 和 Windows 均返回 `variant: windows`。实时操作要确认 `running: true` 及版本。打开工程后读取 `ready` 与最新 `revision`。用户移动镜头、切换会话或改动工程后，重新读取再执行编辑。出现 STALE_REVISION 时先确认当前目标。

## 15 个工具

| 工具 | 用途 |
|---|---|
| get_film_scene_service_status | 检查桌面服务与版本 |
| open_film_scene | 启动或聚焦应用，可指定工程 |
| get_film_scene_project | 读取当前状态和报价，或用绝对路径离线读取 |
| open_film_scene_session | 切换会话或返回首页 |
| capture_film_scene_view | 截取当前构图，返回相机和覆盖率 |
| move_film_scene_camera | 平滑回到机位、指定观察目标或显示全部 |
| edit_film_scene_frames | 显隐、位姿、撤销重做及确认删除 |
| import_film_scene_zip | 追加空间参考包 |
| set_film_scene_settings | 修改提示词、增强与种子设置 |
| get_film_scene_edit_source | 获取绑定原卡的完整原图和修改说明 |
| return_film_scene_edit | 用户确认后接收修改草稿和可选选区 |
| generate_film_scene_caption | 付费生成场景描述 |
| render_film_scene_view | 付费生成当前构图 |
| add_film_scene_photo | 付费追加并定位照片 |
| control_film_scene_job | 移除目标、放弃描述或恢复任务，恢复可能涉及费用 |

## 操作边界

MCP 只在本机通过进程标准输入输出和桌面回环服务通信。适配器可读取当前用户有权访问的工程及照片。请只在可信的本机客户端配置它，不要分享 service.json、API Key 或个人配置。工具返回给 Codex 的图片和数据可能由所选 AI 服务处理。AI 改图需使用者自行具备相应服务和能力。

付费调用前向用户展示素材、目标数量和估算费用，确认后才可传 confirmPaid。删除需 confirmDelete，回传改图需 confirmed。任务回执不明时先查询已有任务，避免重复扣费。安装和连接验证不调用付费生成。
