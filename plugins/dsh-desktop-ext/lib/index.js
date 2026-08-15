// dsh-desktop-ext 宿主侧插件
//
// 数据通道说明：api 网关的 settings 域有命名空间白名单（WEB_SETTINGS_NAMESPACES），
// 插件自注册的命名空间对 Web 客户端不可见（settings-not-exposed）。因此本插件
// 改用 webServer 路由提供状态、安装动作与背景媒体托管（同源回环）：
//   GET  /desktop-ext/status               -> JSON { skills, plugins, install, media }
//   POST /desktop-ext/install              -> body { spec }，异步执行 dsh plugin add
//   POST /desktop-ext/media?name=<file>    -> 上传背景图片/视频（原始字节）
//   GET  /desktop-ext/media?name=<file>    -> 流式返回（支持 Range，视频可拖动）
//   POST /desktop-ext/media/delete?name=   -> 删除已上传媒体
//   GET  /desktop-ext/config               -> 外观配置（背景/形态/效果，跨重启持久）
//   POST /desktop-ext/config               -> 保存外观配置
// 媒体存于 $DSH_HOME/desktop-ext-media/；配置存 desktop-ext-config.json。
// 说明：随机端口使浏览器 localStorage 随 origin 变化而丢失，故配置必须宿主持久化。
import { spawn } from "node:child_process";
import {
  createReadStream,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PROFILE = "web";
const POLL_INTERVAL_MS = 3000;
const SKILLS_CACHE_MS = 10_000;

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), ".dsh");
}

// ---- 技能扫描 ----
function readSkillMeta(dir) {
  const fallback = {
    name: dir.split(/[\\/]/).pop(),
    description: "",
    path: dir,
  };
  for (const file of ["SKILL.md", "skill.md", "SKILL.MD"]) {
    const p = join(dir, file);
    if (!existsSync(p)) continue;
    try {
      const text = readFileSync(p, "utf8").slice(0, 4096);
      const front = /^---\s*\n([\s\S]*?)\n---/.exec(text);
      const meta = {};
      if (front) {
        for (const line of front[1].split("\n")) {
          const kv = /^([a-zA-Z-]+):\s*(.*)$/.exec(line.trim());
          if (kv && (kv[1] === "name" || kv[1] === "description")) {
            meta[kv[1]] = kv[2].replace(/^["']|["']$/g, "");
          }
        }
      }
      return {
        name: meta.name || fallback.name,
        description: meta.description || "",
        path: dir,
      };
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function scanSkills() {
  const roots = [
    join(homedir(), ".agents", "skills"), // 标准技能目录
    join(dshHome(), ".agent-presets"), // 用户自建 preset 根（下一层是 preset id）
  ];
  const out = [];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    let entries;
    try {
      entries = readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dir = join(root, entry.name);
      const presetSkills = join(dir, "skills");
      if (existsSync(presetSkills)) {
        for (const skill of readdirSync(presetSkills, { withFileTypes: true })) {
          if (skill.isDirectory()) out.push(readSkillMeta(join(presetSkills, skill.name)));
        }
      } else {
        out.push(readSkillMeta(dir));
      }
    }
  }
  return out;
}

// ---- 已装 bundle 清单 ----
function installedPlugins() {
  const manifestPath = join(dshHome(), "profiles", PROFILE, "package.json");
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const bundles = manifest.dsh?.profile?.bundles ?? [];
    return bundles.map((name) => ({
      name,
      version: manifest.dependencies?.[name] ?? "",
    }));
  } catch {
    return [];
  }
}

// ---- 插件安装执行（异步，不阻塞宿主） ----
function runDshPluginAdd(spec, onDone) {
  const bin = process.env.DSH_BIN || (process.platform === "win32" ? "dsh.cmd" : "dsh");
  let settled = false;
  const finish = (result) => {
    if (settled) return;
    settled = true;
    onDone(result);
  };
  let child;
  try {
    child = spawn(bin, ["plugin", "--profile", PROFILE, "add", spec], {
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
      windowsHide: true,
    });
  } catch (err) {
    finish({ ok: false, message: String(err.message) });
    return;
  }
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  child.stderr.on("data", (chunk) => (out += chunk));
  child.on("error", (err) => finish({ ok: false, message: `启动 dsh 失败: ${err.message}` }));
  child.on("close", (code) => {
    const message = (out.trim() || `退出码 ${code}`).slice(0, 900);
    finish({ ok: code === 0, message });
  });
}

// ---- 背景媒体托管 ----
const MEDIA_NAME_PATTERN = /^[\w.-]+$/;

const MEDIA_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".m4v": "video/mp4",
};

function mediaDir() {
  return join(dshHome(), "desktop-ext-media");
}

function mediaList() {
  const dir = mediaDir();
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir)
      .filter((name) => MEDIA_NAME_PATTERN.test(name))
      .map((name) => ({ name, url: `/desktop-ext/media?name=${encodeURIComponent(name)}` }));
  } catch {
    return [];
  }
}

function handleMediaGet(req, res) {
  const url = new URL(req.url ?? "/", "http://x");
  const name = url.searchParams.get("name") ?? "";
  if (!MEDIA_NAME_PATTERN.test(name)) {
    res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    res.end("bad name");
    return;
  }
  const file = join(mediaDir(), name);
  let stat;
  try {
    stat = statSync(file);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("not found");
    return;
  }
  const type = MEDIA_TYPES[join("", name.slice(name.lastIndexOf(".")).toLowerCase())] || "application/octet-stream";
  const total = stat.size;
  const range = req.headers.range;
  const headers = {
    "content-type": type,
    "accept-ranges": "bytes",
    "cache-control": "private, max-age=3600",
  };
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m) {
      res.writeHead(416, { "content-range": `bytes */${total}` });
      res.end();
      return;
    }
    let start = m[1] ? Number(m[1]) : 0;
    let end = m[2] ? Number(m[2]) : total - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
      res.writeHead(416, { "content-range": `bytes */${total}` });
      res.end();
      return;
    }
    end = Math.min(end, total - 1);
    res.writeHead(206, {
      ...headers,
      "content-range": `bytes ${start}-${end}/${total}`,
      "content-length": end - start + 1,
    });
    createReadStream(file, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { ...headers, "content-length": total });
    createReadStream(file).pipe(res);
  }
}

function handleMediaUpload(req, res, onDone) {
  const url = new URL(req.url ?? "/", "http://x");
  const name = url.searchParams.get("name") ?? "";
  if (!MEDIA_NAME_PATTERN.test(name)) {
    res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, message: "非法文件名" }));
    return;
  }
  const dir = mediaDir();
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    /* 下面统一报错 */
  }
  const chunks = [];
  let size = 0;
  const MAX = 300 * 1024 * 1024; // 300MB 上限
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > MAX) {
      res.writeHead(413, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, message: "文件过大（上限 300MB）" }));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on("end", () => {
    try {
      writeFileSync(join(dir, name), Buffer.concat(chunks));
      onDone(true, name);
    } catch (err) {
      onDone(false, String(err.message));
    }
  });
  req.on("error", () => {
    onDone(false, "上传中断");
  });
}

// ---- 外观配置持久化（跨重启；localStorage 因随机端口不可靠） ----
const CONFIG_FILE = () => join(dshHome(), "desktop-ext-config.json");

function readAppConfig() {
  try {
    const raw = readFileSync(CONFIG_FILE(), "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAppConfig(value) {
  try {
    mkdirSync(dshHome(), { recursive: true });
    writeFileSync(CONFIG_FILE(), JSON.stringify(value ?? {}, null, 2), "utf8");
    return true;
  } catch {
    return false;
  }
}

// ---- 主插件 ----
export const inject = ["webServer"];

export function apply(ctx) {
  ctx.inject(["webServer"], (httpCtx) => {
    const statusFile = join(dshHome(), "desktop-ext-status.json");
    let installState = { request: "", state: "idle", message: "" };
    let installing = false;
    let lastSkillsScan = 0;
    let skillsCache = [];

    const statusSnapshot = () => ({
      skills: skillsCache,
      plugins: installedPlugins(),
      install: installState,
      media: mediaList(),
    });

    const persist = () => {
      try {
        mkdirSync(dshHome(), { recursive: true });
        writeFileSync(statusFile, JSON.stringify(statusSnapshot(), null, 2), "utf8");
      } catch {
        /* 落盘失败不影响运行 */
      }
    };

    const refreshSkills = (force = false) => {
      const now = Date.now();
      if (force || now - lastSkillsScan > SKILLS_CACHE_MS) {
        lastSkillsScan = now;
        skillsCache = scanSkills();
        persist();
      }
    };

    const startInstall = (spec) => {
      if (installing || !spec) return false;
      installing = true;
      installState = { request: spec, state: "running", message: "正在安装，请稍候…" };
      persist();
      runDshPluginAdd(spec, (result) => {
        installing = false;
        installState = {
          request: spec,
          state: result.ok ? "done" : "failed",
          message: result.ok
            ? `安装成功：${spec}（重启后生效）`
            : `安装失败：${result.message}`,
        };
        persist();
      });
      return true;
    };

    const sendJson = (res, status, body) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(body));
    };

    httpCtx.effect(() => {
      refreshSkills(true);
      const disposers = [
        httpCtx.webServer.register({
          kind: "exact",
          path: "/desktop-ext/status",
          handler: (_req, res) => {
            refreshSkills();
            sendJson(res, 200, statusSnapshot());
          },
        }),
        httpCtx.webServer.register({
          kind: "exact",
          path: "/desktop-ext/install",
          handler: (req, res) => {
            let body = "";
            req.on("data", (chunk) => (body += chunk));
            req.on("end", () => {
              let spec = "";
              try {
                spec = String(JSON.parse(body || "{}").spec ?? "").trim();
              } catch {
                spec = "";
              }
              if (!spec) {
                sendJson(res, 400, { ok: false, message: "缺少 spec（npm 包名 / github: / 路径）" });
                return;
              }
              const started = startInstall(spec);
              sendJson(res, started ? 202 : 409, statusSnapshot().install);
            });
            req.on("error", () => {
              sendJson(res, 400, { ok: false, message: "请求体读取失败" });
            });
          },
        }),
        httpCtx.webServer.register({
          kind: "exact",
          path: "/desktop-ext/media",
          handler: (req, res) => {
            if (req.method === "GET" || req.method === "HEAD") {
              handleMediaGet(req, res);
              return;
            }
            if (req.method === "POST") {
              handleMediaUpload(req, res, (ok, message) => {
                // 超限/中断路径已 writeHead+end 过（如 413 后 destroy 触发 error），
                // 再次写响应会抛 ERR_HTTP_HEADERS_SENT；已结束则直接忽略
                if (res.writableEnded) return;
                if (ok) {
                  sendJson(res, 200, { ok: true, name: message, url: `/desktop-ext/media?name=${encodeURIComponent(message)}` });
                  persist();
                } else {
                  sendJson(res, 500, { ok: false, message });
                }
              });
              return;
            }
            sendJson(res, 405, { ok: false, message: "method not allowed" });
          },
        }),
        httpCtx.webServer.register({
          kind: "exact",
          path: "/desktop-ext/config",
          handler: (req, res) => {
            if (req.method === "GET") {
              sendJson(res, 200, readAppConfig());
              return;
            }
            if (req.method === "POST") {
              let body = "";
              req.on("data", (chunk) => (body += chunk));
              req.on("end", () => {
                let value = null;
                try {
                  value = JSON.parse(body || "{}");
                } catch {
                  value = null;
                }
                if (value === null || typeof value !== "object" || Array.isArray(value)) {
                  sendJson(res, 400, { ok: false, message: "配置必须是 JSON 对象" });
                  return;
                }
                const ok = writeAppConfig(value);
                sendJson(res, ok ? 200 : 500, { ok });
              });
              req.on("error", () => {
                sendJson(res, 400, { ok: false, message: "请求体读取失败" });
              });
              return;
            }
            sendJson(res, 405, { ok: false, message: "method not allowed" });
          },
        }),
        httpCtx.webServer.register({
          kind: "exact",
          path: "/desktop-ext/media/delete",
          handler: (req, res) => {
            const url = new URL(req.url ?? "/", "http://x");
            const name = url.searchParams.get("name") ?? "";
            if (!MEDIA_NAME_PATTERN.test(name)) {
              sendJson(res, 400, { ok: false, message: "非法文件名" });
              return;
            }
            try {
              rmSync(join(mediaDir(), name), { force: true });
              persist();
              sendJson(res, 200, { ok: true });
            } catch (err) {
              sendJson(res, 500, { ok: false, message: String(err.message) });
            }
          },
        }),
      ];
      const timer = setInterval(() => refreshSkills(), POLL_INTERVAL_MS);
      return () => {
        clearInterval(timer);
        for (const dispose of disposers) dispose();
      };
    });
  });
}
