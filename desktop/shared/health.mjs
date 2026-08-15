// shared/health.mjs
// HTTP 健康探针 + 端口占用检测（零依赖，node:http）
import http from "node:http";
import net from "node:net";

/**
 * 轮询探测 URL，直到返回 2xx/3xx、超时或 signal 中止。
 * @param {string} url
 * @param {{timeoutMs?: number, intervalMs?: number, onTick?: (attempt:number)=>void, signal?: AbortSignal}} [opts]
 * @returns {Promise<boolean>}
 */
export function waitForHttp(url, { timeoutMs = 120_000, intervalMs = 500, onTick, signal } = {}) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    let timer = null;
    let finished = false;
    const done = (value) => {
      if (finished) return; // 幂等：防止被中止后仍在 await 的轮询复活
      finished = true;
      signal?.removeEventListener("abort", onAbort);
      clearTimeout(timer);
      resolve(value);
    };
    const onAbort = () => done(false);
    if (signal) {
      if (signal.aborted) return done(false);
      signal.addEventListener("abort", onAbort, { once: true });
    }
    const attempt = async () => {
      if (finished || signal?.aborted) return;
      try {
        const ok = await probeHttp(url, 2000);
        if (ok) return done(true);
      } catch {
        /* 未就绪，继续 */
      }
      if (finished || signal?.aborted) return; // 探测期间可能已被 done() 终结
      if (Date.now() >= deadline) return done(false);
      onTick?.(Math.ceil((Date.now() - (deadline - timeoutMs)) / intervalMs));
      timer = setTimeout(attempt, intervalMs);
    };
    attempt();
  });
}

/** 单次 HTTP GET，2xx/3xx 视为存活；异常抛给调用方。 */
export function probeHttp(url, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 400);
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
  });
}

/**
 * 检测端口是否已被占用（尝试 TCP 绑定）。
 * @param {number} port
 * @param {string} host
 * @returns {Promise<boolean>} true = 被占用
 */
export function isPortTaken(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", (err) => {
      resolve(err.code === "EADDRINUSE");
    });
    srv.once("listening", () => {
      srv.close(() => resolve(false));
    });
    srv.listen(port, host);
  });
}

/**
 * 首选端口被占用时，向上扫描空闲端口。
 * @param {number} preferred
 * @param {number} maxAttempts
 * @returns {Promise<number>} 找到的空闲端口；都占用则抛错
 */
export async function findFreePort(preferred, maxAttempts = 50) {
  for (let p = preferred; p < preferred + maxAttempts; p++) {
    if (!(await isPortTaken(p))) return p;
  }
  throw new Error(`端口 ${preferred}~${preferred + maxAttempts - 1} 均被占用`);
}
