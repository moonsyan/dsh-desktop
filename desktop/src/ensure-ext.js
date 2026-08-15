// src/ensure-ext.js — 把 dsh-desktop-ext 扩展装入 web profile（幂等）
//
// 以官方 `dsh plugin --profile web add <dir>` 机制安装扩展 bundle：
//   - 已装入（bundles 清单含 dsh-desktop-ext）则跳过
//   - 开发形态：直接指向项目内 plugins/dsh-desktop-ext
//   - 打包形态：首次从 asar 复制到 userData/plugins（版本变化时更新）
// 安装失败不阻塞启动（官方 UI 可用，只是没有扩展区块）。
import { app } from "electron";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join, dirname, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { findDsh } from "../shared/find-dsh.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const EXT_NAME = "dsh-desktop-ext";

function dshHome() {
  return process.env.DSH_HOME || join(app.getPath("home"), ".dsh");
}

function copyDir(src, dest) {
  if (!existsSync(src)) return false;
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const s = join(src, entry.name);
    const d = join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else copyFileSync(s, d);
  }
  return true;
}

/** 解析扩展源目录（开发/打包两形态）。 */
function extensionSourceDir() {
  // 打包形态：插件随 extraResources 复制到 resources/plugins（electron-builder
  // 配置的 from: ../plugins/dsh-desktop-ext），再从那里复制到 userData
  //（版本变化时更新；userData 可写，resources 只读）。
  if (app.isPackaged) {
    const bundled = join(process.resourcesPath, "plugins", EXT_NAME);
    const target = join(app.getPath("userData"), "plugins", EXT_NAME);
    try {
      const bundledPkg = JSON.parse(readFileSync(join(bundled, "package.json"), "utf8"));
      let current = null;
      try {
        current = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
      } catch {
        /* 目标缺失 */
      }
      if (!current || current.version !== bundledPkg.version) {
        if (existsSync(target)) rmSync(target, { recursive: true, force: true });
        if (!copyDir(bundled, target)) return null;
      }
      return target;
    } catch (err) {
      console.error(`[desktop] 扩展复制失败: ${err.message}`);
      return null;
    }
  }
  // 开发形态：插件独立存放于仓库级目录 D:\project\harness\plugins\dsh-desktop-ext
  const devDir = join(__dirname, "..", "..", "plugins", EXT_NAME);
  if (existsSync(devDir)) return devDir;
  // 兜底：项目内旧位置
  const legacyDir = join(__dirname, "..", "plugins", EXT_NAME);
  if (existsSync(legacyDir)) return legacyDir;
  return null;
}

/** 把 findDsh 结果转成可 spawn 的形态（npx 兜底在 Windows 需经 cmd /c）。 */
function dshSpawn() {
  const { cmd, args } = findDsh();
  if (process.platform === "win32" && cmd === "npx") {
    return { cmd: "cmd", args: ["/c", "npx", ...args] };
  }
  return { cmd, args };
}

/**
 * 确保扩展已装入 web profile。返回 true 表示就绪（或无需扩展），
 * false 表示装载失败（调用方记录日志即可，不阻塞启动）。
 */
export function ensureDesktopExt() {
  const manifestPath = () => join(dshHome(), "profiles", "web", "package.json");
  const isListed = () => {
    try {
      const manifest = JSON.parse(readFileSync(manifestPath(), "utf8"));
      if (!(manifest.dsh?.profile?.bundles ?? []).includes(EXT_NAME)) return false;
      // 校验依赖记录的 link 目标真实存在：插件目录被移动/删除后（死链接）
      // dsh 启动会解析 bundle 失败而崩溃，这里必须检出并触发重装自愈
      const dep = manifest.dependencies?.[EXT_NAME];
      if (typeof dep === "string" && dep.startsWith("link:")) {
        const target = dep.slice("link:".length);
        const abs = isAbsolute(target) ? target : join(dirname(manifestPath()), target);
        return existsSync(join(abs, "package.json"));
      }
      return true; // 非 link 形态（npm 包等）无法就地校验，信任 bundles 清单
    } catch {
      return false;
    }
  };
  const installOnce = (srcDir) => {
    const { cmd, args } = dshSpawn();
    // npm 会把 npm_config_* 注入子进程环境，pnpm 会把它当配置项读取，
    // 可能改变安装行为；清洗后再交给 pnpm。
    const env = { ...process.env };
    for (const key of Object.keys(env)) {
      if (key.toLowerCase().startsWith("npm_config_")) delete env[key];
    }
    const res = spawnSync(cmd, [...args, "plugin", "--profile", "web", "add", srcDir], {
      encoding: "utf8",
      timeout: 300_000,
      windowsHide: true,
      env,
    });
    return { ok: res.status === 0, detail: (res.stderr || res.stdout || `exit ${res.status}`).toString().slice(0, 400) };
  };
  try {
    const srcDir = extensionSourceDir();
    if (!srcDir) return false;
    if (isListed()) return true;
    // 首次安装；结果核验 + 一次重试（覆盖 pnpm 状态残留的边缘情况）
    let result = installOnce(srcDir);
    if (!result.ok || !isListed()) {
      result = installOnce(srcDir);
    }
    if (result.ok && isListed()) {
      console.log(`[desktop] 桌面扩展已装入 web profile（${srcDir}）`);
      return true;
    }
    console.error(
      `[desktop] 桌面扩展安装未生效（${result.detail}）。可稍后重试，或在设置 → 插件市场中重新安装。`
    );
    return false;
  } catch (err) {
    console.error(`[desktop] 扩展装载跳过: ${err.message}`);
    return false;
  }
}
