// test/server.test.mjs — startDshServer 生命周期（用 node -e 脚本扮演 dsh）
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { startDshServer } from "../src/server.js";

const prev = process.env.DSH_BIN;
process.env.DSH_BIN = process.execPath; // 直接可 spawn；args 注入 -e 脚本

// 扮演「正常 dsh」：起 HTTP 服务后打印官方格式就绪行并驻留
const FAKE_OK = `
  const http = require('http');
  const srv = http.createServer((q, r) => { r.writeHead(200); r.end('ok'); });
  srv.listen(0, '127.0.0.1', () => { console.log('dsh web: http://127.0.0.1:' + srv.address().port); });
`;

test("startDshServer: 就绪行+HTTP 探针成功；stop 幂等且等待退出", async () => {
  const srv = await startDshServer({ args: ["-e", FAKE_OK], probeTimeoutMs: 3000 });
  assert.match(srv.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(srv.source, "DSH_BIN");

  const stop1 = srv.stop();
  const stop2 = srv.stop();
  assert.equal(stop1, stop2, "stop() 应幂等返回同一 Promise");
  await stop1;
  const code = await srv.exited;
  assert.equal(typeof code, "number");
});

test("startDshServer: 就绪前退出 → 拒绝并提示", async () => {
  await assert.rejects(
    startDshServer({
      args: ["-e", "console.log('boom'); process.exit(3);"],
      probeTimeoutMs: 3000,
    }),
    /就绪前退出/
  );
});

test("startDshServer: 就绪行但 HTTP 探测失败 → 拒绝", async () => {
  // 就绪行指向必然拒连的端口，探针快速失败（probeTimeoutMs 缩短）
  await assert.rejects(
    startDshServer({
      args: ["-e", "console.log('dsh web: http://127.0.0.1:1'); setInterval(() => {}, 1000);"],
      probeTimeoutMs: 1500,
    }),
    /HTTP 探测失败/
  );
});

test("waitForHttp: signal 中止立即解析 false", async () => {
  const { waitForHttp } = await import("../shared/health.mjs");
  const ac = new AbortController();
  const p = waitForHttp("http://127.0.0.1:1", { timeoutMs: 60_000, signal: ac.signal });
  ac.abort();
  assert.equal(await p, false);
});

after(() => {
  if (prev === undefined) delete process.env.DSH_BIN;
  else process.env.DSH_BIN = prev;
});
