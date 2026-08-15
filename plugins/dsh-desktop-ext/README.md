# dsh-desktop-ext

DeepSeek Harness 桌面端扩展：**外观系统**（背景 × 形态 × 动态效果）、**技能管理**、
**插件市场**。以官方 dsh 插件形态（bundle + `dsh.client` + Slot 注入）实现，
注入官方 Web UI，零前端分叉。

## 功能

- **外观**（设置 → 外观）
  - 背景层：6 个内置渐变预设（星际深空/极光流/熔岩暗夜/水墨/深空黑/浅色），
    或**自定义图片 / 视频背景**（本机上传，存 `$DSH_HOME/desktop-ext-media`，
    离线可用；支持网络 URL）；背景压暗与动效可调
  - 形态层：液态玻璃（半透明折射 + 光斑跟随）/ 拟物（材质颗粒 + 暖调面板）/
    实物（背景主导 + 深色遮罩）/ 透明（极简透亮）——注册进官方主题系统，
    「常规设置 → 外观」官方选择器同步列出
  - 效果层：玻璃光斑、折射强度、背景压暗、背景动效（尊重系统减弱动态设置）
- **技能**（设置 → 技能）：展示 `~/.agents/skills` 与 `$DSH_HOME/.agent-presets`
  下的已装技能 + 添加指引（SKILL.md 目录结构）
- **插件市场**（设置 → 插件市场）：精选与手动安装（npm / github: / 路径），
  经官方 `dsh plugin` 机制写入 profile，安装后重启生效
- 配置由宿主持久化（`$DSH_HOME/desktop-ext-config.json`），跨重启、跨随机端口恢复

## 安装

### 从 npm（发布后）

```sh
dsh plugin --profile web add dsh-desktop-ext
```

### 从 GitHub（发布后）

```sh
dsh plugin --profile web add github:<你的用户名>/dsh-desktop-ext
```

### 本地目录 / tarball（无需发布）

```sh
# 本地目录（link）
dsh plugin --profile web add D:/project/harness/plugins/dsh-desktop-ext

# 或先打包成 tarball（自包含，拷贝到其他机器也能装）
cd D:/project/harness/plugins/dsh-desktop-ext
npm pack
dsh plugin --profile web add ./dsh-desktop-ext-0.1.0.tgz
```

安装后**重启 dsh web / 桌面应用**生效（bundle 在启动时加载）。
移除：`dsh plugin --profile web remove dsh-desktop-ext`。

> 桌面壳（dsh-desktop）启动时会自动幂等安装本插件（开发形态直接 link 仓库目录，
> 打包形态从应用 resources 复制到 userData），无需手动安装。

## 目录结构

```
dsh-desktop-ext/
├── package.json        # dsh.bundle.patch + dsh.client 声明 + exports ./client
├── cordis.patch.yml    # loader 行注入
└── lib/
    ├── index.js        # 宿主侧：媒体托管（上传/Range/删除）、技能扫描、插件安装、配置持久化
    └── client.js       # 浏览器侧：设置区块注入、形态注册、背景/顶栏/窗口控制
```

## 开发

```sh
# 修改后无需重装（link 安装实时生效），重启应用即可
npm start   # 或在 dsh-desktop 仓库中
```

## 发布（维护者）

### npm

```sh
cd D:/project/harness/plugins/dsh-desktop-ext
npm publish          # 需要 npm 账号；包名 dsh-desktop-ext 当前未被占用
# 发布后：dsh plugin --profile web add dsh-desktop-ext
```

### GitHub（免 npm）

```sh
# 推到 GitHub 后：
dsh plugin --profile web add github:<你的用户名>/dsh-desktop-ext
```

发布前建议：版本号 + 变更记录随 `npm version patch` 管理；`npm pack --dry-run`
检查发布内容（仅 lib/ + cordis.patch.yml + README.md）。

## 已知边界

- 宿主侧依赖（`@deepseek-ai/dsh-settings` / `@deepseek-ai/schemastery`）通过
  createRequire 从 profile 的 node_modules 解析——安装后 profile 需包含这些
  传递依赖（web profile 自带，无需额外安装）
- 形态为深色基调：任何背景亮度下面板深底白字，保证可读性
- 安装新插件后需重启应用生效（与官方 plugin 机制一致）

## License

MIT
