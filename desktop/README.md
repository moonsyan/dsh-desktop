# dsh-desktop — DeepSeek Harness 桌面端（Electron 壳）

原生窗口壳：`spawn dsh web --host 127.0.0.1 --port 0`（OS 随机端口，永不冲突）→
监听官方就绪行 `dsh web: http://127.0.0.1:<port>` → 原生窗口加载**官方 Web UI**。
零前端分叉，兼容性由构造保证：界面与能力与对应版本的官方 dsh 完全一致。

> 技术选型依据与社区先例见 `../docs/research-and-plan.md`。

## 特性

- **官方页面，零前端分叉**：窗口加载的就是官方 `dsh web` 本体，壳只做启动编排与窗口
- **无缝衔接原生 DSH**：共用 `$DSH_HOME`（默认 `~/.dsh`），设置、凭据、会话、
  profiles、已装插件与原生 CLI 互通
- **原生桌面体验**：托盘驻留（关窗隐藏，托盘「退出」才停止服务）、单实例
  （重复启动聚焦已有窗口）、随机回环端口永不冲突
- **无边框窗口**：无系统标题栏与系统菜单；顶栏由扩展注入——**从侧边栏右侧开始**
  （侧边栏及其 logo、左下角设置按钮完全保持官方原样），左侧为应用图标，
  右侧为自绘窗口控制按钮（最小化/最大化/关闭，经最小权限 preload 桥）；
  顶栏材质随外观形态同步（玻璃/拟物/实物/透明）；设置入口为官方左下角按钮，
  刷新/开发者工具快捷键 Ctrl+R / F12 / Ctrl+Shift+I，退出走托盘
- **配置持久化**：外观配置（背景/形态/效果）由宿主持久化
  （`$DSH_HOME/desktop-ext-config.json`），跨重启、跨随机端口恢复（浏览器
  localStorage 因端口变化不可靠，仅作缓存）
- **干净的生命周期**：退出时树杀 dsh 进程（Windows `taskkill /T /F`），不留孤儿；
  dsh 意外崩溃弹窗提示（不自动拉起，会话以 JSONL 持久化）；启动失败也会清理
  已派生的子进程
- **安全基线**：`sandbox: true` / `contextIsolation: true` / `nodeIntegration: false`；
  仅有一个最小 preload（`src/preload.js`，contextBridge 暴露 5 个窗口操作：
  最小化/最大化/关闭/刷新/开发者工具/退出，无文件与网络能力）；新窗口与外链
  一律交给系统浏览器；`will-navigate` 阻止离开宿主 origin；畸形 URL 一律拒绝
- **容错**：未捕获异常/拒绝不会让应用卡死在模态框里（主动接管并干净退出）；
  日志、管道、回调异常全部隔离，不拖垮主流程

## 工作原理

```
启动 ──► 解析 dsh（DSH_BIN → 本地依赖 → PATH → npx）
   │
   ├─► spawn `dsh --profile web --host 127.0.0.1 --port 0`（OS 分配随机端口）
   │
   ├─► 监听官方就绪行 `dsh web: http://127.0.0.1:<port>`，解析实际 URL
   │      └─ 就绪行出现后再做 HTTP 探针双保险（探针有自己的时限，两者不互相误杀）
   │
   ├─► 创建主窗口（安全基线 webPreferences），加载官方 UI
   │      └─ 就绪后再显示，避免白屏闪烁
   │
   ├─► 托盘驻留：关窗 = 隐藏；托盘「退出」= 树杀 dsh → 退出
   │
   └─► 意外退出（dsh 崩溃）：弹窗提示后退出，不自动拉起
```

就绪超时：常规 120s；npx 兜底首次需下载安装官方包，自动放宽到 600s。

## 环境要求

- Windows 10/11（macOS/Linux 代码路径存在但未做目标平台验证）
- Node.js ≥ 20（打包形态需要 PATH 上有 Node 供 npx 兜底，或设置 `DSH_BIN`）
- dsh：`@deepseek-ai/dsh`（见下方解析顺序）

## 安装与运行

```sh
npm install
npm start                    # 开发运行（npm run dev 等价）
npm start -- --cwd D:\work   # 指定工作区目录（默认用户目录）
```

### 命令行参数

| 参数 | 说明 |
|---|---|
| `--cwd <dir>`（或 `--cwd=<dir>`） | 工作区目录（dsh 的调用目录，默认用户主目录） |
| `--user-data-dir <dir>`（或 `=`） | Electron 状态目录（缓存/日志），CI 与冒烟隔离用 |
| `--smoke` | 冒烟模式：不建窗口，验证全链路后退出（见「测试与冒烟」） |
| `--smoke-result <path>` | 冒烟结果写入文件（`OK …` / `FAIL …`），供 CI 校验 |
| 环境变量 `DSH_BIN` | 显式指定 dsh 可执行文件（.cmd/.exe 或 POSIX 路径） |
| 环境变量 `DSH_DESKTOP_DEBUG` | 调试钩子（见「调试」） |

## dsh 解析顺序（shared/find-dsh.mjs）

1. **`DSH_BIN`** 环境变量（显式指定，不存在/不可执行会报错）
2. **项目本地依赖** `node_modules/@deepseek-ai/dsh`（npm install 锁定的版本）
3. **PATH 上的 `dsh`**（Windows 自动处理 `.cmd`/`.ps1` shim，跳过不可执行的 bash shim）
4. **npx 兜底**（锁版本 `@deepseek-ai/dsh@0.1.0-rc.6`；Windows 经 `cmd /c` 解析）

## 测试与冒烟

```sh
npm test                  # 单元测试（node:test，纯 Node 运行，无需 Electron）
npm run smoke             # 冒烟：dsh web 启动→就绪行→HTTP 探针→树杀退出，不建窗口
```

冒烟/测试建议隔离 DSH_HOME 与用户数据，避免碰真实 `~/.dsh` 与正在运行的实例：

```sh
$env:DSH_HOME = ".runtime\smoke-home"          # dsh 侧状态落在工作区内
npm run smoke -- --user-data-dir .runtime\ud   # Electron 侧状态同样隔离
```

CI 用法（结果落盘，退出码即结果）：

```sh
$env:DSH_HOME = ".runtime\smoke-home"
npm run smoke -- --user-data-dir .runtime\ud --smoke-result .runtime\smoke.txt
# 退出码 0 且文件内容以 OK 开头 = 通过；结果文件写失败本身也会导致非零退出
```

## 调试

GUI 进程无控制台，排查问题用调试钩子（主进程日志、页面加载事件、运行态、以及
窗口内对官方 `/api` 与 WebSocket 通道的实测探针写入 `userData/debug-state.txt`）：

```sh
$env:DSH_DESKTOP_DEBUG = "1"
npm start -- --user-data-dir .runtime\ud
```

## 打包

```sh
npm run dist:dir   # 免安装解包目录（快速冒烟）
npm run dist       # NSIS 安装包 + portable 便携版（输出到 dist/）
```

打包默认**不签名**（`signAndEditExecutable: false`，跳过 winCodeSign 下载，避免
受限网络下打包失败；Windows SmartScreen 会提示未知发布者，自用可忽略）。
分发需要签名时删掉该配置并准备证书即可。

## 与官方功能的兼容性（实测）

- **零前端分叉**：窗口加载官方 `dsh web` 本体，官方 UI 全部功能（设置/凭据/会话/
  插件/模型路由）按构造一致。实测：官方 React 应用完整渲染（侧边栏/主区/设置/
  内测声明），窗口内 WebSocket 升级 `/api/events.mux` 成功（信任围栏回环同源通过）
- **与浏览器实例并存**：官方 dsh 无实例锁，桌面端与浏览器 3080 实例可同时运行、
  共用 `$DSH_HOME`（已实测互不干扰）。会话按 JSONL 追加写入安全；settings/storage
  为 JSON 覆盖写，两个实例同时改同一项配置时后写胜出（官方行为）——重要配置
  改动建议错开进行
- **弹窗策略**：官方 UI 不使用 `window.open`（已核对前端产物），仅少量
  `target="_blank"` 文档外链，壳一律交给系统浏览器打开，不影响任何官方流程
- **实时通道**：官方实时通道为 WebSocket 升级（`/api/events.mux`、`/api/events.host`，
  普通 GET 返回 426 属官方预期），页面同源回环，壳不干预

## 扩展体系（外观 / 技能 / 插件市场）

以官方 dsh 插件形态（bundle + `dsh.client` + Slot 注入）实现，**零前端分叉**：
所有新界面都是注入官方 Web UI 的插件区块，数据走官方通道。

- **外观**（设置 → 外观）：
  - **背景层**：6 个内置渐变预设（星际深空 / 极光流 / 熔岩暗夜 / 水墨 / 深空黑 /
    浅色），或**自定义图片 / 视频背景**（本机选择上传，存于
    `$DSH_HOME/desktop-ext-media`，离线可用；支持网络 URL）；背景压暗与
    动效可调
  - **形态层**：液态玻璃（半透明折射 + 光斑跟随）/ 拟物（材质颗粒 + 暖调面板）/
    实物（背景主导 + 深色遮罩）/ 透明（极简透亮）——注册进官方主题系统，
    「常规设置 → 外观」选择器同步列出
  - **效果层**：玻璃光斑、折射强度、背景压暗、背景动效（尊重系统减弱动态设置）
- **技能**（设置 → 技能）：展示 `~/.agents/skills` 与 `$DSH_HOME/.agent-presets`
  下的已装技能 + 添加指引（SKILL.md 目录结构）
- **插件市场**（设置 → 插件市场）：精选与手动安装（npm / github: / 路径），
  经官方 `dsh plugin` 机制写入 profile，安装后重启生效

实现位置：**独立插件仓库** `../plugins/dsh-desktop-ext/`（与桌面壳同仓库、可独立发布）。
宿主侧 `lib/index.js` 提供 `/desktop-ext/status`、`/desktop-ext/install`、媒体托管
（上传 / Range 流式 / 删除）与配置持久化路由；浏览器侧 `lib/client.js` 注入
设置区块、注册形态主题、管理背景层与顶栏窗口控制。启动时由 `src/ensure-ext.js`
幂等装入 web profile：开发形态直接 link 仓库目录，打包形态从应用 resources
（extraResources）复制到 userData（版本变化时更新）。

插件也可独立安装（发布后）：

```sh
dsh plugin --profile web add dsh-desktop-ext          # npm 发布后
dsh plugin --profile web add github:<user>/dsh-desktop-ext  # GitHub 发布后
# 未发布时用本地目录或 tarball：
dsh plugin --profile web add D:/project/harness/plugins/dsh-desktop-ext
```

## 已知边界

- **强制杀死桌面进程**（任务管理器结束进程 / `taskkill /F` 主进程）时，dsh 子进程
  无法收到清理信号可能残留，需手动 `taskkill /PID <pid> /T /F`
- **官方 developer preview**：官方明示会有破坏性变更。壳只依赖两个稳定接缝
  （`--host/--port` 参数与就绪行），官方升级 = 升级用户侧 dsh，壳无需改动；
  接缝若变，`npm run smoke` 会立刻暴露
- 应用图标为品牌蓝圆底 + 白色 DeepSeek logo：打包图标（`build/icon.png`，由
  `scripts/gen-build-icon.js` 生成，electron-builder 自动转 .ico/.icns/Linux png）
  与运行时窗口/托盘图标（`src/icon/*.svg` 光栅化）同款视觉

## 项目结构

```
src/main.js       主进程：单实例锁、生命周期、冒烟模式、调试钩子、异常接管
src/server.js     dsh web 宿主进程管理：spawn、就绪行解析、HTTP 探针、树杀
src/window.js     主窗口 + 托盘：安全基线、外链拦截、关闭即隐藏、无边框窗口
src/preload.js    最小权限窗口控制桥（contextBridge，5 个窗口操作）
src/icon.js       应用图标：dsdark.svg → PNG 光栅化（隐藏窗口 capturePage）
src/ensure-ext.js 扩展装载：web profile 幂等安装 dsh-desktop-ext（仓库级插件）
shared/           通用模块（find-dsh / health / spawn-dsh）
test/             单元测试（node:test，15 用例：Windows 上 14 通过 + 1 POSIX 跳过）
../plugins/dsh-desktop-ext/   独立插件（外观/技能/插件市场，可单独发布）
```

## 升级与维护

- 官方 dsh 升级：升级用户侧的 `@deepseek-ai/dsh`（或等待 PATH/本地依赖更新），
  壳无需改动；升级后跑一次 `npm run smoke` 确认接缝未变
- 壳自身修改后：`npm test` + `npm run smoke` + 一次真实启动（确认官方 UI 标题
  与托盘行为），三者全绿即可放心使用
