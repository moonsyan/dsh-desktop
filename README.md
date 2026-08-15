# dsh-desktop — DeepSeek Harness 桌面端

![CI](https://github.com/moonsyan/dsh-desktop/actions/workflows/build.yml/badge.svg)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**零前端分叉**的 [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh) 桌面客户端：
原生 Electron 窗口壳直接托管**官方 `dsh web` UI**，不复制、不改写任何官方前端代码，
界面与能力与对应版本的官方 dsh 完全一致，兼容性由构造保证。

配套一个以官方 dsh 插件形态实现的扩展（外观系统 / 技能管理 / 插件市场），
同样零分叉——所有新界面都是注入官方 Web UI 的插件区块。

```
┌─────────────────────────────────────────────┐
│  dsh-desktop（Electron 壳）                  │
│  · spawn dsh web --port 0（OS 随机端口）     │
│  · 监听官方就绪行 → 加载官方 Web UI          │
│  · 托盘驻留 / 单实例 / 退出树杀 dsh           │
│  · 无边框窗口 + 自绘窗口控制                 │
├─────────────────────────────────────────────┤
│  dsh-desktop-ext（官方 dsh 插件）            │
│  · 外观：背景 × 形态 × 动态效果              │
│  · 技能管理 / 插件市场                       │
└─────────────────────────────────────────────┘
```

## 特性

- **官方页面，零前端分叉**：窗口加载的就是官方 `dsh web` 本体，壳只做启动编排与窗口
- **无缝衔接原生 DSH**：共用 `$DSH_HOME`（默认 `~/.dsh`），设置、凭据、会话、profiles、
  已装插件与原生 CLI 互通；与浏览器中的 dsh 实例可并存运行
- **原生桌面体验**：托盘驻留（关窗隐藏，托盘「退出」才停止服务）、单实例
  （重复启动聚焦已有窗口）、随机回环端口永不冲突
- **无边框窗口**：无系统标题栏与菜单；顶栏由扩展注入（自绘窗口控制按钮），
  外观材质随形态同步（玻璃 / 拟物 / 实物 / 透明）
- **配置持久化**：外观配置由宿主持久化（`$DSH_HOME/desktop-ext-config.json`），
  跨重启、跨随机端口恢复
- **干净的生命周期**：退出时树杀 dsh 进程（Windows `taskkill /T /F`），不留孤儿；
  dsh 意外崩溃弹窗提示（不自动拉起，会话以 JSONL 持久化）
- **安全基线**：`sandbox: true` / `contextIsolation: true` / `nodeIntegration: false`；
  仅一个最小 preload 窗口控制桥（无文件与网络能力）；新窗口与外链一律交给系统浏览器
- **三平台构建**：GitHub Actions 矩阵打包 Windows（NSIS + portable）/ macOS（dmg + zip）/
  Linux（AppImage + deb），构建产物即下即用

## 快速开始

```sh
# 依赖：Node.js ≥ 20；dsh 按 DSH_BIN → 本地依赖 → PATH → npx 顺序解析

cd desktop
npm install
npm start                  # 启动桌面端（npm run dev 等价）
npm start -- --cwd D:\work # 指定工作区目录（默认用户主目录）
```

首次启动会自动把 `dsh-desktop-ext` 插件幂等装入 web profile——无需手动安装。

## 测试与冒烟

```sh
npm test                  # 单元测试（node:test，纯 Node 运行，无需 Electron）
npm run smoke             # 冒烟：dsh web 启动 → 就绪行 → HTTP 探针 → 树杀退出
```

CI 中三平台先跑完整测试，全绿后再打包；产物上传到
[Actions 运行页的 Artifacts](https://github.com/moonsyan/dsh-desktop/actions)。

## 打包（本地）

```sh
npm run dist:win          # Windows：NSIS 安装包 + portable 便携版
npm run dist:mac          # macOS：dmg + zip
npm run dist:linux        # Linux：AppImage + deb
```

打包默认不签名（本地自用可忽略 SmartScreen 提示；分发需要签名时配置证书即可）。

## 扩展插件：dsh-desktop-ext

以官方 dsh 插件形态（bundle + `dsh.client` + Slot 注入）实现，独立目录、可独立发布：

- **外观**（设置 → 外观）：6 个内置渐变预设 / 自定义图片、视频背景（本机上传或网络
  URL）；液态玻璃 / 拟物 / 实物 / 透明四种形态（注册进官方主题系统）；玻璃光斑、
  折射强度、背景压暗与动效可调
- **技能**（设置 → 技能）：展示 `~/.agents/skills` 与 `$DSH_HOME/.agent-presets`
  下的已装技能 + 添加指引
- **插件市场**（设置 → 插件市场）：精选与手动安装（npm / github: / 路径），
  经官方 `dsh plugin` 机制写入 profile，安装后重启生效

桌面壳启动时自动装载该插件（开发形态直接 link 仓库目录，打包形态从应用 resources
复制到 userData）。也可独立安装：

```sh
dsh plugin --profile web add dsh-desktop-ext                 # npm 发布后
dsh plugin --profile web add github:moonsyan/dsh-desktop-ext # GitHub 发布后
dsh plugin --profile web add D:/project/harness/plugins/dsh-desktop-ext  # 本地目录
```

详见 [`plugins/dsh-desktop-ext/README.md`](plugins/dsh-desktop-ext/README.md)。

## 仓库结构

```
desktop/                 Electron 桌面壳（主项目）
  src/main.js            主进程：单实例锁、生命周期、冒烟模式、异常接管
  src/server.js          dsh web 宿主进程管理：spawn、就绪行解析、HTTP 探针、树杀
  src/window.js          主窗口 + 托盘：安全基线、外链拦截、关闭即隐藏、无边框窗口
  src/preload.js         最小权限窗口控制桥（contextBridge）
  src/icon.js            应用图标：SVG → PNG 光栅化
  src/ensure-ext.js      扩展装载：web profile 幂等安装 dsh-desktop-ext
  shared/                通用模块（find-dsh / health / spawn-dsh）
  test/                  单元测试（node:test）
plugins/dsh-desktop-ext/ 官方 dsh 插件（外观/技能/插件市场，可单独发布）
.github/workflows/       三平台 CI（测试 + 打包 + 上传产物）
方案.md                  架构调研与兼容策略
LICENSE                  MIT
```

## 文档

| 文档 | 说明 |
|---|---|
| [`desktop/README.md`](desktop/README.md) | 桌面壳完整文档：工作原理、命令行参数、调试、兼容性实测、已知边界 |
| [`plugins/dsh-desktop-ext/README.md`](plugins/dsh-desktop-ext/README.md) | 插件文档：功能、独立安装方式、目录结构 |
| [`方案.md`](方案.md) | 架构调研与兼容策略 |

## 与官方更新的兼容

- 官方所有能力随 npm rc 线发布；升级 = 升级 `@deepseek-ai/dsh`，壳无需改动
- 桌面壳只依赖 `dsh web --host/--port` 参数与就绪行这两个稳定接缝，
  `npm run smoke` 可自动化验证；接缝若变，CI 会立刻暴露

## 许可

[MIT](LICENSE) © ming
