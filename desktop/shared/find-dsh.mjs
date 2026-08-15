// shared/find-dsh.mjs
// 解析 dsh 可执行文件：DSH_BIN → 项目本地依赖 → PATH → npx（兜底）
// 返回可直接 spawn 的 { cmd, args, source }
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, "..");

export const LOCKED_VERSION = "0.1.0-rc.6";

/**
 * 把可执行路径转成可直接 spawn 的 { cmd, args }。
 * Windows 上：.cmd/.bat 经 `cmd /c`；.ps1 经 powershell -File；
 * .exe 直接执行；无扩展名 shim（npm 生成的 bash 脚本）不可执行，返回 null。
 * POSIX 上：任何路径都按可执行文件处理。
 * @param {string} path
 * @returns {{cmd: string, args: string[]} | null}
 */
export function resolveEntry(path) {
  if (process.platform !== "win32") return { cmd: path, args: [] };
  if (/\.(cmd|bat)$/i.test(path)) return { cmd: "cmd", args: ["/c", path] };
  if (/\.ps1$/i.test(path)) {
    return { cmd: "powershell", args: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path] };
  }
  if (/\.exe$/i.test(path)) return { cmd: path, args: [] };
  return null;
}

/**
 * 解析 dsh 的启动方式，返回 { cmd, args, source }。
 * 顺序：DSH_BIN 环境变量 → 项目本地依赖 → PATH 上的 dsh → npx（锁版本兜底）。
 */
export function findDsh() {
  // 1. DSH_BIN 环境变量优先（用户/上层壳显式指定）
  if (process.env.DSH_BIN) {
    if (!existsSync(process.env.DSH_BIN)) {
      throw new Error(`DSH_BIN 指向的文件不存在: ${process.env.DSH_BIN}`);
    }
    const entry = resolveEntry(process.env.DSH_BIN);
    if (!entry) {
      throw new Error(
        `DSH_BIN 在 Windows 上不可直接执行（请指向 .cmd/.exe 或去掉扩展名 shim）: ${process.env.DSH_BIN}`
      );
    }
    return { ...entry, source: "DSH_BIN" };
  }

  // 2. 项目本地依赖（npm install 锁定的版本，首选）
  //    注意：解释器必须是系统 node——Electron 主进程的 process.execPath 是
  //    electron.exe，用它跑 CLI 入口会启动一个完整的 Electron 实例。
  const nodeBin =
    process.env.npm_node_execpath ||
    (process.platform === "win32" ? "node.exe" : "node");
  const pkgDir = join(projectRoot, "node_modules", "@deepseek-ai", "dsh");
  const pkgJsonPath = join(pkgDir, "package.json");
  if (existsSync(pkgJsonPath)) {
    const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
    const bin = pkg.bin;
    const binEntry = typeof bin === "string" ? bin : bin?.dsh;
    if (binEntry) {
      const entry = join(pkgDir, binEntry);
      if (existsSync(entry)) {
        return { cmd: nodeBin, args: [entry], source: `local@${pkg.version ?? "?"}` };
      }
    }
    return { cmd: nodeBin, args: [pkgDir], source: `local@${pkg.version ?? "?"}` };
  }

  // 3. PATH 上的全局 dsh（Windows 上 .cmd/.ps1 shim 需经 shell 执行）
  const which = process.platform === "win32" ? "where" : "which";
  const res = spawnSync(which, ["dsh"], { encoding: "utf8" });
  if (res.status === 0 && res.stdout?.trim()) {
    const candidates = res.stdout.trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    for (const path of candidates) {
      const entry = resolveEntry(path);
      if (entry) return { ...entry, source: "PATH" };
    }
  }

  // 4. npx 兜底（锁版本，仅在本地依赖缺失时使用）
  //    Windows 上 spawn('npx') 不解析 npx.cmd（CreateProcess 只补 .exe），
  //    必须经 cmd /c 由 PATHEXT 解析；POSIX 直接执行。
  if (process.platform === "win32") {
    return { cmd: "cmd", args: ["/c", "npx", "--yes", `@deepseek-ai/dsh@${LOCKED_VERSION}`], source: "npx" };
  }
  return { cmd: "npx", args: ["--yes", `@deepseek-ai/dsh@${LOCKED_VERSION}`], source: "npx" };
}
