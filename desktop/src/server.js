// src/server.js — 管理官方 dsh web 宿主进程
//
// 职责：
//   - spawn `dsh web --host 127.0.0.1 --port 0`（OS 随机端口，永不冲突）
//   - 监听官方就绪行 `dsh web: http://127.0.0.1:<port>` 解析实际 URL
//   - HTTP 探针双保险（就绪行异常/缓冲时兜底）
//   - stop() 树杀（Windows taskkill /T，POSIX 进程组），幂等、可等待
//   - 意外退出通知（不自动拉起，避免会话状态不一致）
import { spawnDsh, killTree } from "../shared/spawn-dsh.mjs";
import { waitForHttp } from "../shared/health.mjs";

const READY_LINE = /dsh web: (https?:\/\/[^\s]+)/;
const READY_TIMEOUT_MS = 120_000;
// npx 兜底首次需要下载并安装官方包，冷启动可能远超常规就绪时间
const NPX_READY_TIMEOUT_MS = 600_000;
const PROBE_TIMEOUT_MS = 30_000;

/**
 * 启动 dsh web 并等待就绪。
 * @param {{cwd?: string, logFile?: string, onLog?: (line: string) => void, args?: string[], readyTimeoutMs?: number, probeTimeoutMs?: number}} opts
 *   args 仅供测试注入（默认 `--profile web --host 127.0.0.1 --port 0`）；
 *   readyTimeoutMs / probeTimeoutMs 仅供测试缩短时限。
 * @returns {Promise<{url: string, source: string, stop: () => Promise<void>, exited: Promise<number>}>}
 */
export function startDshServer({
  cwd = process.cwd(),
  logFile,
  onLog,
  args,
  readyTimeoutMs = READY_TIMEOUT_MS,
  probeTimeoutMs = PROBE_TIMEOUT_MS,
} = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let stopPromise = null;
    let probing = false; // 就绪行已出现、HTTP 探针仍在进行
    const probeAc = new AbortController();

    const { child, source, waitExit } = spawnDsh({
      args: args ?? ["--profile", "web", "--host", "127.0.0.1", "--port", "0"],
      cwd,
      logFile,
      windowsHide: true,
      onReadyLine: (line) => {
        onLog?.(line);
        const m = READY_LINE.exec(line);
        if (m) onReady(m[1]);
      },
    });

    // 进程退出 Promise：只创建一次，供 exited 与 stop() 共享
    const exited = waitExit();

    const succeed = (url) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      probeAc.abort(); // 成功即停止其余在途探针（重复就绪行的极端场景）
      resolve({
        url,
        source,
        exited,
        stop: () => {
          // 幂等：多次调用共享同一次树杀
          if (!stopPromise) {
            stopPromise = (async () => {
              await killTree(child);
              // 防御：极端情况下（如 taskkill 失败）子进程不退，
              // 也不允许阻塞应用/冒烟退出——最多等 10s 后放行。
              // 胜出后必须 clearTimeout，否则定时器会挂住事件循环。
              let killTimer = null;
              const guarantee = new Promise((r) => {
                killTimer = setTimeout(r, 10_000);
              });
              await Promise.race([exited, guarantee]);
              clearTimeout(killTimer);
            })();
          }
          return stopPromise;
        },
      });
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      probeAc.abort();
      // 启动失败时子进程可能仍在运行（超时/探针失败等场景）：
      // 立即树杀，防止调用方退出后留下孤儿 dsh
      void killTree(child).then(() => exited);
      reject(err);
    };

    // 就绪超时。若探针仍在进行（就绪行刚出现、页面首个响应较慢），
    // 交给探针的独立时限（probeTimeoutMs）决定成败，避免两者互相误杀。
    // npx 兜底首次需下载安装官方包，给足冷启动时间。
    const timer = setTimeout(() => {
      if (probing) return;
      fail(
        new Error(
          `等待 dsh web 就绪超时（${source === "npx" ? NPX_READY_TIMEOUT_MS / 1000 : readyTimeoutMs / 1000}s）。日志: ${logFile ?? "(无)"}`
        )
      );
    }, source === "npx" ? Math.max(readyTimeoutMs, NPX_READY_TIMEOUT_MS) : readyTimeoutMs);

    // 就绪行出现后再用 HTTP 探针确认页面可服务（双保险）
    const onReady = (url) => {
      probing = true;
      void waitForHttp(url, {
        timeoutMs: probeTimeoutMs,
        intervalMs: 300,
        signal: probeAc.signal,
      }).then((ok) => {
        probing = false;
        if (ok) succeed(url);
        else fail(new Error(`dsh 已打印就绪行但 HTTP 探测失败: ${url}`));
      });
    };

    child.on("error", (err) => {
      // npx 兜底依赖系统 Node：缺失时给出可操作提示
      const hint =
        source === "npx"
          ? "\n（npx 兜底不可用：请确认系统已安装 Node.js 且 npx 在 PATH 上，或设置 DSH_BIN 指向 dsh 入口）"
          : "";
      fail(new Error(`启动 dsh 失败: ${err.message}${hint}`));
    });

    child.on("exit", (code) => {
      onLog?.(`[dsh] 进程退出，码 ${code}`);
      if (!settled) {
        fail(new Error(`dsh 在就绪前退出（码 ${code}）。日志: ${logFile ?? "(无)"}`));
      }
    });
  });
}
