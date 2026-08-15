// test/health.test.mjs — 健康探针与端口工具
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { waitForHttp, isPortTaken, findFreePort } from "../shared/health.mjs";

function listen(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(handler);
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}

test("waitForHttp: 服务响应后解析为 true", async () => {
  const srv = await listen((_q, res) => {
    res.writeHead(200);
    res.end("ok");
  });
  try {
    const { port } = srv.address();
    const ok = await waitForHttp(`http://127.0.0.1:${port}`, { timeoutMs: 5000, intervalMs: 50 });
    assert.equal(ok, true);
  } finally {
    srv.close();
  }
});

test("waitForHttp: 无服务时超时解析为 false", async () => {
  // 127.0.0.1:1 几乎必然拒绝连接，快速走完轮询
  const ok = await waitForHttp("http://127.0.0.1:1", { timeoutMs: 400, intervalMs: 50 });
  assert.equal(ok, false);
});

test("waitForHttp: onTick 回调被调用", async () => {
  let ticks = 0;
  await waitForHttp("http://127.0.0.1:1", {
    timeoutMs: 300,
    intervalMs: 50,
    onTick: () => {
      ticks++;
    },
  });
  assert.ok(ticks > 0);
});

test("isPortTaken / findFreePort: 占用检测与向上扫描", async () => {
  const srv = await listen((_q, res) => {
    res.writeHead(200);
    res.end();
  });
  try {
    const { port } = srv.address();
    assert.equal(await isPortTaken(port), true);
    const free = await findFreePort(port, 5);
    assert.notEqual(free, port);
    assert.equal(await isPortTaken(free), false);
  } finally {
    srv.close();
  }
});
