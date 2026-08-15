// test/spawn-dsh.test.mjs — 子进程启动/就绪行/树杀
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnDsh, killTree } from "../shared/spawn-dsh.mjs";

// 用 node 自身充当「dsh」：打印就绪行后保持存活，验证就绪行监听与树杀
const SCRIPT =
  "console.log('dsh web: http://127.0.0.1:9999'); setInterval(() => {}, 1000);";

test("spawnDsh: 转发就绪行，killTree 后 waitExit 收敛", async () => {
  const prev = process.env.DSH_BIN;
  process.env.DSH_BIN = process.execPath; // node(.exe) 直接可 spawn
  try {
    let readyLine = null;
    const { child, source, waitExit } = spawnDsh({
      args: ["-e", SCRIPT],
      cwd: process.cwd(),
      onReadyLine: (line) => {
        if (line.includes("dsh web:")) readyLine = line;
      },
    });
    // 尽早挂上 exit 监听：exit 事件只触发一次，晚注册（如 killTree 之后）
    // 在 POSIX 上会因事件已丢失而永不 resolve
    const exitPromise = waitExit();

    const deadline = Date.now() + 5000;
    while (!readyLine && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(readyLine, "应在 5s 内收到就绪行");
    assert.match(readyLine, /dsh web: http:\/\/127\.0\.0\.1:9999/);
    assert.ok(source);

    await killTree(child);
    const code = await exitPromise;
    assert.equal(typeof code, "number");
  } finally {
    if (prev === undefined) delete process.env.DSH_BIN;
    else process.env.DSH_BIN = prev;
  }
});
