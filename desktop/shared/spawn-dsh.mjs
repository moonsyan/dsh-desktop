// shared/spawn-dsh.mjs
// 启动 dsh 子进程：日志双写（控制台 + 文件）、就绪行监听、进程树清理
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { findDsh } from "./find-dsh.mjs";

/**
 * 启动 dsh。
 * @param {{args: string[], cwd?: string, env?: Record<string,string>, logFile?: string, onReadyLine?: (line:string)=>void, windowsHide?: boolean}} opts
 * @returns {{ child, source, waitExit: () => Promise<number> }}
 */
export function spawnDsh({ args, cwd = process.cwd(), env = {}, logFile, onReadyLine, windowsHide = false }) {
  const { cmd, args: baseArgs, source } = findDsh();
  const log = logFile ? createWriteStream(logFile, { flags: "a" }) : null;
  let logEnded = false; // 进程退出后停止写日志，避免 write-after-end
  // 日志只是调试辅助：任何写失败（磁盘满/权限/目录不存在）都只吞掉，绝不拖垮主流程
  log?.on("error", () => {});
  const write = (line) => {
    if (log && !logEnded) log.write(line + "\n");
  };

  const child = spawn(cmd, [...baseArgs, ...args], {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["inherit", "pipe", "pipe"],
    windowsHide,
  });

  const pump = (stream) => {
    let buf = "";
    stream.setEncoding("utf8");
    // 强杀子进程时管道可能报错（EPIPE 等）：忽略，避免未捕获异常
    stream.on("error", () => {});
    const emit = (line) => {
      console.log(line);
      write(line);
      // 回调异常隔离：调用方处理就绪行时抛错不得中断流解析
      try {
        onReadyLine?.(line);
      } catch {
        /* 忽略 */
      }
    };
    stream.on("data", (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).replace(/\r$/, "");
        buf = buf.slice(idx + 1);
        emit(line);
      }
    });
    stream.on("end", () => {
      if (buf.trim()) emit(buf);
    });
  };
  pump(child.stdout);
  pump(child.stderr);

  child.on("error", (err) => {
    console.error(`[dsh] 启动失败: ${err.message}`);
  });

  const waitExit = () =>
    new Promise((resolve) => {
      // 子进程可能先于本监听注册就已退出（exit 事件只触发一次）：
      // 已退出则直接收敛，并补齐日志收尾，避免 write-after-end / 永不 resolve
      const done = (code) => {
        if (!logEnded) {
          logEnded = true;
          if (log) log.end();
        }
        resolve(code ?? -1);
      };
      if (child.exitCode !== null) return done(child.exitCode);
      child.once("exit", done);
    });

  return { child, source, waitExit };
}

/**
 * 终止 dsh 进程树（Windows 用 taskkill /T 防孤儿，其他平台 SIGTERM→5s→SIGKILL）。
 * @param {import("node:child_process").ChildProcess} child
 */
export async function killTree(child) {
  if (!child || child.exitCode !== null) return;
  const pid = child.pid;
  if (process.platform === "win32") {
    const { spawnSync } = await import("node:child_process");
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    // SIGTERM 后等待 exit 事件收敛（最多 5s），而非固定睡眠：
    // 固定睡眠会让 exit 事件在无人监听时触发并丢失，后续 waitExit() 永不 resolve
    child.kill("SIGTERM");
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 5000);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}
