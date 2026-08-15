// test/find-dsh.test.mjs — find-dsh 解析逻辑
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findDsh, resolveEntry, LOCKED_VERSION } from "../shared/find-dsh.mjs";

test("LOCKED_VERSION 已锁定", () => {
  assert.match(LOCKED_VERSION, /^\d+\.\d+\.\d+/);
});

test("resolveEntry: Windows shim 与可执行文件", { skip: process.platform !== "win32" }, () => {
  assert.deepEqual(resolveEntry("C:/tools/dsh.cmd"), { cmd: "cmd", args: ["/c", "C:/tools/dsh.cmd"] });
  assert.deepEqual(resolveEntry("C:/tools/dsh.bat"), { cmd: "cmd", args: ["/c", "C:/tools/dsh.bat"] });
  assert.deepEqual(resolveEntry("C:/tools/dsh.ps1"), {
    cmd: "powershell",
    args: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "C:/tools/dsh.ps1"],
  });
  assert.deepEqual(resolveEntry("C:/tools/dsh.exe"), { cmd: "C:/tools/dsh.exe", args: [] });
  // npm 生成的无扩展名 bash shim 在 Windows 上不可直接执行
  assert.equal(resolveEntry("C:/tools/dsh"), null);
});

test("resolveEntry: POSIX 任何路径直接执行", { skip: process.platform === "win32" }, () => {
  assert.deepEqual(resolveEntry("/usr/local/bin/dsh"), { cmd: "/usr/local/bin/dsh", args: [] });
});

test("findDsh: DSH_BIN 优先且生效", () => {
  const prev = process.env.DSH_BIN;
  const dir = mkdtempSync(join(tmpdir(), "dsh-test-"));
  const fake = join(dir, process.platform === "win32" ? "dsh.cmd" : "dsh");
  writeFileSync(fake, process.platform === "win32" ? "@echo off\r\n" : "#!/bin/sh\n");
  process.env.DSH_BIN = fake;
  try {
    const r = findDsh();
    assert.equal(r.source, "DSH_BIN");
    if (process.platform === "win32") {
      assert.equal(r.cmd, "cmd");
      assert.deepEqual(r.args, ["/c", fake]);
    } else {
      assert.equal(r.cmd, fake);
      assert.deepEqual(r.args, []);
    }
  } finally {
    if (prev === undefined) delete process.env.DSH_BIN;
    else process.env.DSH_BIN = prev;
  }
});

test("findDsh: DSH_BIN 指向缺失文件时抛错", () => {
  const prev = process.env.DSH_BIN;
  process.env.DSH_BIN = "C:/definitely/not/here/dsh.cmd";
  try {
    assert.throws(() => findDsh(), /不存在/);
  } finally {
    if (prev === undefined) delete process.env.DSH_BIN;
    else process.env.DSH_BIN = prev;
  }
});

test("findDsh: 无 DSH_BIN 时总能返回可 spawn 结果", () => {
  const prev = process.env.DSH_BIN;
  delete process.env.DSH_BIN;
  try {
    const r = findDsh();
    assert.equal(typeof r.cmd, "string");
    assert.ok(r.cmd.length > 0);
    assert.ok(Array.isArray(r.args));
    assert.ok(["DSH_BIN", "PATH", "local@", "npx"].some((s) => r.source.startsWith(s)));
  } finally {
    if (prev !== undefined) process.env.DSH_BIN = prev;
  }
});
