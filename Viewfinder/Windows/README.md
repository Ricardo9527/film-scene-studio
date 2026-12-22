# Film Scene Studio · Windows x64

Windows 外壳使用 Electron，与 Mac 共用工作区。先在仓库根目录按 [构建说明](../../README.md) 安装共享依赖。如需示例，请在构建前运行示例准备脚本。

在此目录使用 Node.js 24 或更新版本。

```sh
npm ci
npm run build
npm test
npm run windows
```

`npm run build` 将工作区和 MCP 放入 `dist`。`npm run windows` 生成并校验 `release` 下的安装程序及便携 ZIP。

`npm run test:ui` 需要 Playwright Chromium。`npm run test:electron` 会启动桌面实例，建议在独立测试环境运行。
