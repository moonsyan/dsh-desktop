# DeepSeek Harness 客户端（双形态）

本仓库包含 DeepSeek Harness 的两个官方兼容客户端形态，全部「薄层」叠加官方
`@deepseek-ai/dsh`，零 fork、零复制官方源码：

| 目录 | 形态 | 说明 |
|---|---|---|
| [`desktop/`](desktop/) | 桌面端（Electron 壳） | 原生窗口托管官方 Web UI：`spawn dsh web --port 0` → 就绪行 → 窗口。托盘、单实例、退出树杀 |
| [`tui/`](tui/) | CLI 交互式终端（TUI bundle） | 进程内叠加官方 `dsh-base` 的终端聊天 UI，`dsh plugin --profile tui add` 安装。移植自 @dsh-tui/dsh-tui（MIT，恢复自官方历史） |

架构调研与兼容策略见 [`docs/research-and-plan.md`](docs/research-and-plan.md)（在
原 deepseek-harness-client 仓库）。

## 快速开始

```sh
# 桌面端
cd desktop && npm install && npm start

# TUI（要求 PATH 上有 dsh 与 pnpm）
dsh plugin --profile tui add file:D:\project\harness\tui
dsh --profile tui
```

## 与官方更新的兼容

- 官方所有能力随 npm rc 线发布；升级 = 升级 `@deepseek-ai/dsh` + 三面冒烟
  （web / headless / tui）；
- 桌面壳只依赖 `dsh web --host/--port` 参数与就绪行，`npm run smoke` 可自动化验证；
- TUI bundle 只依赖官方 base bundle 的稳定服务与事件，peer 钉 rc 版本。
