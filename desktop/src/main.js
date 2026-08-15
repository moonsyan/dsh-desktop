// src/main.js — DeepSeek Harness 桌面端主进程
//
// 生命周期：
//   单实例锁 → 启动 dsh web（随机端口）→ 主窗口加载官方 UI → 托盘驻留
//   退出：托盘「退出」→ 树杀 dsh → app.exit
//   意外：dsh 崩溃 → 弹窗提示（不自动拉起）
//
// 额外参数：
//   --cwd <dir>            工作区目录（默认用户主目录）
//   --user-data-dir <dir>  Electron 状态目录（CI/冒烟隔离用）
//   --smoke                冒烟模式：不建窗口，验证全链路后退出
//   --smoke-result <path>  冒烟结果写入文件（OK/FAIL），供外部校验
import { app, dialog, BrowserWindow, ipcMain, Menu } from "electron";
import { existsSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startDshServer } from "./server.js";
import { createMainWindow } from "./window.js";
import { loadAppIcon } from "./icon.js";
import { ensureDesktopExt } from "./ensure-ext.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

const SMOKE = process.argv.includes("--smoke");

// 主进程未捕获异常：记录并干净退出。
// （Electron 默认会弹一个阻塞式 "Error" 模态框把整个进程卡死，这里主动接管。）
process.on("uncaughtException", (err) => {
  console.error(`[desktop] 主进程未捕获异常: ${err?.stack ?? err}`);
  if (!quitting) {
    dialog.showErrorBox("内部错误", `主进程遇到未捕获异常:\n${err?.message ?? err}\n\n应用将退出。`);
  }
  quitting = true;
  app.quit();
});

// 未处理的 Promise 拒绝：仅记录（多为可忽略的异步杂音），不中断服务
process.on("unhandledRejection", (reason) => {
  console.error(
    `[desktop] 未处理的 Promise 拒绝: ${reason instanceof Error ? reason.stack : String(reason)}`
  );
});

/** 取 `--name <value>` 或 `--name=<value>` 形式的参数值。 */
function argValue(name) {
  const eq = `${name}=`;
  const hit = process.argv.find((a) => a.startsWith(eq));
  if (hit) return hit.slice(eq.length);
  const idx = process.argv.indexOf(name);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : null;
}

// --user-data-dir：把 Electron 状态（缓存/日志）重定向到指定目录，
// 便于 CI / 冒烟测试隔离，避免污染真实用户数据。必须在单实例锁之前设置。
const userDataDir = argValue("--user-data-dir");
if (userDataDir) {
  const resolved = resolve(userDataDir);
  try {
    if (existsSync(resolved) && !statSync(resolved).isDirectory()) {
      dialog.showErrorBox("启动失败", `--user-data-dir 指向的不是目录:\n${resolved}`);
      app.exit(1);
    }
  } catch {
    /* 无权限 stat 等：交给 Electron/Chromium 报错 */
  }
  app.setPath("userData", resolved);
}

// Windows：任务栏分组与通知归属
app.setAppUserModelId("com.dshclient.desktop");

// 无系统菜单栏（菜单已并入扩展注入的顶栏）；快捷键由窗口 before-input-event 接管
Menu.setApplicationMenu(null);

// 窗口控制桥（preload → desktopShell）
ipcMain.handle("shell:window-control", (event, action) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return null;
  switch (action) {
    case "minimize":
      win.minimize();
      break;
    case "toggle-maximize":
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
      break;
    case "close":
      win.close(); // close-to-hide：托盘驻留
      break;
    case "reload":
      win.webContents.reload();
      break;
    case "toggle-devtools":
      win.webContents.toggleDevTools();
      break;
    case "quit":
      app.quit();
      break;
    case "is-maximized":
      return win.isMaximized();
    default:
      return null;
  }
  return null;
});

let server = null;
let ui = null; // createMainWindow 返回值（持有 win 与 tray 引用，防 GC 吞托盘）
let quitting = false;

function parseCwd() {
  const v = argValue("--cwd");
  if (v) return v;
  return app.getPath("home"); // 官方语义：调用目录为默认工作区；桌面壳默认用户目录
}

/** 校验工作区目录存在且为目录。 */
function validateCwd(cwd) {
  try {
    return statSync(cwd).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 冒烟结果写入指定文件（GUI 进程无控制台，结果必须落盘才能被外部校验）。
 * @returns {boolean} 是否成功写入（未指定 --smoke-result 视为成功）
 */
function writeSmokeResult(text) {
  const p = argValue("--smoke-result");
  if (!p) return true;
  try {
    writeFileSync(p, text, "utf8");
    return true;
  } catch (err) {
    console.error(`[smoke] 写入结果文件失败: ${err.message}`);
    return false;
  }
}

// 冒烟模式：只验证「dsh web 启动 → 就绪行 → HTTP 探针 → 树杀退出」全链路，
// 不创建窗口，供 CI / 升级后自动化验证。
async function runSmoke(cwd) {
  const logFile = join(app.getPath("userData"), "dsh-web-smoke.log");
  try {
    server = await startDshServer({ cwd, logFile });
    console.log(`[smoke] OK url=${server.url} source=${server.source}`);
    const wrote = writeSmokeResult(`OK ${server.url} ${server.source}`);
    await server.stop();
    app.exit(wrote ? 0 : 1); // 结果文件写失败 = 冒烟失败（CI 以文件为准）
  } catch (err) {
    console.error(`[smoke] FAIL: ${err.message}`);
    writeSmokeResult(`FAIL ${err.message}`);
    app.exit(1);
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  // 已有实例在运行：直接退出（由首个实例的 second-instance 聚焦窗口）。
  // 冒烟模式拿不到锁 = 冒烟根本没有执行，必须报失败，否则 CI 是假阳性。
  if (SMOKE) app.exit(1);
  else app.quit();
} else {
  app.on("second-instance", () => ui?.show());

  // macOS：点击 Dock 图标时重新显示窗口
  app.on("activate", () => ui?.show());

  // 托盘驻留：关闭所有窗口不退出（托盘「退出」才走 will-quit 清理）
  app.on("window-all-closed", () => {});

  app.whenReady().then(async () => {
    // 确保桌面扩展（外观/技能/插件市场）已装入 web profile（幂等；失败不阻塞）
    ensureDesktopExt();

    if (SMOKE) {
      await runSmoke(parseCwd());
      return;
    }

    const cwd = parseCwd();
    if (!validateCwd(cwd)) {
      dialog.showErrorBox("启动失败", `工作区目录不存在或不可访问:\n${cwd}`);
      app.quit();
      return;
    }

    const logFile = join(app.getPath("userData"), "dsh-web.log");

    try {
      server = await startDshServer({ cwd, logFile });
      console.log(`[desktop] dsh web 就绪: ${server.url} (source: ${server.source})`);
      console.log(`[desktop] 工作区: ${cwd}`);
      console.log(`[desktop] 日志: ${logFile}`);

      // 应用图标（dsdark.svg → PNG，失败回退程序化图标）
      const icon = await loadAppIcon(join(__dirname, "..", "src", "icon", "dsdark.svg"));
      if (icon) console.log("[desktop] 应用图标已加载（dsdark.svg）");

      ui = createMainWindow({
        url: server.url,
        cwd,
        icon,
        onQuit: () => {
          quitting = true;
          app.quit();
        },
      });

      // 调试钩子（DSH_DESKTOP_DEBUG=1）：把主进程日志、页面加载事件与
      // 运行态写入 userData/debug-state.txt，供无控制台的 GUI 进程排查问题。
      if (process.env.DSH_DESKTOP_DEBUG) {
        const diagFile = join(app.getPath("userData"), "debug-state.txt");
        const dbg = (s) => {
          try {
            appendFileSync(diagFile, `[${new Date().toISOString()}] ${s}\n`);
          } catch {
            /* 调试日志失败不影响主流程 */
          }
        };
        dbg("debug-hook attached");
        dbg(`target-url ${server.url}`);
        const origLog = console.log;
        console.log = (...a) => {
          origLog(...a);
          dbg(`main ${a.join(" ")}`);
        };
        const wc = ui.win.webContents;
        wc.on("did-finish-load", () => dbg(`did-finish-load ${wc.getURL()}`));
        wc.on("did-start-loading", () => dbg(`did-start-loading`));
        wc.on("did-stop-loading", () => dbg(`did-stop-loading url=${wc.getURL()}`));
        wc.on("did-start-navigation", (_e, navUrl, isInPlace, isMainFrame) =>
          dbg(`did-start-navigation main=${isMainFrame} url=${navUrl}`)
        );
        wc.on("did-redirect-navigation", (_e, navUrl) => dbg(`did-redirect-navigation url=${navUrl}`));
        wc.on("did-fail-load", (_e, code, desc, failedUrl, isMainFrame) =>
          dbg(`did-fail-load code=${code} desc=${desc} main=${isMainFrame} url=${failedUrl}`)
        );
        ui.win.on("page-title-updated", (_e, title, explicitSet) =>
          dbg(`page-title-updated title=${title} explicit=${explicitSet} url=${wc.getURL()}`)
        );
        ui.win.on("ready-to-show", () => dbg("ready-to-show"));
        wc.on("console-message", (_e, level, message) => dbg(`console[${level}] ${message}`));
        // 探针：渲染器是否响应、页面正文是否真实渲染、能否加载 data: URL
        setTimeout(() => {
          wc.executeJavaScript("({t: document.title, u: location.href, b: document.body ? document.body.innerText.slice(0, 300) : null})")
            .then((r) => dbg(`probe-state ${JSON.stringify(r)}`))
            .catch((e) => dbg(`probe-eval-fail ${e.message}`));
        }, 4000);
        // 链路探针：页面上下文内实测官方实时通道（WebSocket 升级，/api/events.mux）
        setTimeout(() => {
          wc.executeJavaScript(`(async () => {
            const out = {};
            try {
              const r = await fetch('/api/events.mux');
              out.httpStatus = r.status;
            } catch (e) { out.fetchErr = String(e); }
            try {
              const ws = new WebSocket('ws://' + location.host + '/api/events.mux');
              out.ws = await new Promise((res) => {
                const t = setTimeout(() => { ws.close(); res('timeout'); }, 4000);
                ws.onopen = () => { clearTimeout(t); out.wsState = ws.readyState; res('open'); };
                ws.onerror = () => { clearTimeout(t); ws.close(); res('error'); };
                ws.onclose = (e) => { if (!out.wsState) res('closed ' + e.code + ' ' + e.reason); };
              });
              if (ws.readyState === WebSocket.OPEN) {
                ws.close();
              }
            } catch (e) { out.wsErr = String(e); }
            return JSON.stringify(out);
          })()`)
            .then((r) => dbg(`apiprobe ${r}`))
            .catch((e) => dbg(`apiprobe-fail ${e.message}`));
        }, 6000);
        // 布局探针（一次性）：定位顶部功能栏与 locale，供扩展注入菜单/留位
        setTimeout(() => {
          wc.executeJavaScript(`(async () => {
            const out = {};
            out.lang = document.documentElement.lang;
            // 找侧边栏：宽 < 320 的左列
            const all = [...document.querySelectorAll('body *')];
            const side = all.filter((el) => {
              const r = el.getBoundingClientRect();
              return r.left >= 0 && r.left < 120 && r.width > 40 && r.width < 300 && r.height > 200 && el.offsetHeight > 0;
            }).slice(0, 6).map((el) => ({ tag: el.tagName, cls: String(el.className || '').slice(0, 70), left: Math.round(el.getBoundingClientRect().left), w: Math.round(el.getBoundingClientRect().width), top: Math.round(el.getBoundingClientRect().top) }));
            out.sidebarCandidates = side;
            // 侧边栏底部 60px 内的按钮（设置触发）
            const bottomBtns = all.filter((el) => {
              if (el.tagName !== 'BUTTON' && el.tagName !== 'A') return false;
              const r = el.getBoundingClientRect();
              return r.left < 260 && r.bottom > window.innerHeight - 80;
            }).slice(0, 8).map((el) => ({ tag: el.tagName, txt: el.textContent.trim().slice(0, 20), cls: String(el.className || '').slice(0, 50), left: Math.round(el.getBoundingClientRect().left), top: Math.round(el.getBoundingClientRect().top) }));
            out.sidebarBottom = bottomBtns;
            // 窗口左上角 80x80 内的元素（图标候选）
            const topLeft = all.filter((el) => {
              const r = el.getBoundingClientRect();
              return r.left >= 0 && r.left < 120 && r.top >= 0 && r.top < 90 && r.width > 12 && r.height > 12 && el.offsetHeight > 0;
            }).slice(0, 10).map((el) => ({ tag: el.tagName, cls: String(el.className || '').slice(0, 60), left: Math.round(el.getBoundingClientRect().left), top: Math.round(el.getBoundingClientRect().top), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height), txt: (el.textContent || '').trim().slice(0, 14) }));
            out.topLeft = topLeft;
            // 设置触发按钮位置
            const st = document.querySelector('button[aria-haspopup="dialog"]');
            if (st) { const r = st.getBoundingClientRect(); out.settingsTrigger = { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), txt: st.textContent.trim().slice(0, 20) }; }
            return JSON.stringify(out);
          })()`)
            .then((r) => dbg(`layout-probe ${r}`))
            .catch((e) => dbg(`layout-probe-fail ${e.message}`));
        }, 8000);
        const mediaProbe = () => {
          wc.executeJavaScript(`(async () => {
            const stage = Number(sessionStorage.getItem('dde-probe-stage') || 0);
            const out = { stage };
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            if (stage === 0) {
              const clickByText = async (label) => {
                const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === label);
                if (!b) return 'missing:' + label;
                b.click();
                await sleep(450);
                return null;
              };
              out.titlebar = !!document.querySelector('.dde-titlebar');
              out.sidebarVar = document.documentElement.style.getPropertyValue('--dde-sidebar-w').trim();
              out.frameProbe = (() => {
                const divs = [...document.body.children].filter((el) => el.tagName === 'DIV');
                return divs.map((d) => {
                  const kids = [...d.children].filter((el) => el.offsetHeight > 80);
                  const hasSide = kids.some((el) => {
                    const r = el.getBoundingClientRect();
                    return r.left < 140 && r.width < 420;
                  });
                  return String(d.className || d.tagName).slice(0, 28) + ' k=' + kids.length + ' s=' + hasSide;
                }).join(' | ');
              })();
              const tb = document.querySelector('.dde-titlebar');
              if (tb) {
                const tr = tb.getBoundingClientRect();
                out.titlebarRect = { left: Math.round(tr.left), right: Math.round(tr.right), w: Math.round(tr.width) };
                const lg = tb.querySelector('.dde-titlebar-logo');
                if (lg) { const lr = lg.getBoundingClientRect(); out.logoRect = { left: Math.round(lr.left), top: Math.round(lr.top) }; }
              }
              out.titlebarHasText = (document.querySelector('.dde-titlebar') || {}).textContent ? (document.querySelector('.dde-titlebar').textContent.length > 2) : false;
              out.titlebarLogo = !!document.querySelector('.dde-titlebar-logo svg');
              out.shellApi = typeof window.desktopShell;
              out.lang = document.documentElement.lang;
              out.surface0 = document.documentElement.dataset.ddeSurface;
              out.bgClass0 = (document.querySelector('.dde-bg') || {}).className || '';
              out.dim0 = document.documentElement.style.getPropertyValue('--dde-dim').trim();
              // 侧边栏 logo 行（左上角图标）应保持官方原样位置（未被顶栏推下）
              const brand = [...document.querySelectorAll('button')].find((b) => {
                const r = b.getBoundingClientRect();
                return r.left < 140 && r.top >= 0 && r.top < 100 && r.width > 100;
              });
              out.brandTop = brand ? Math.round(brand.getBoundingClientRect().top) : -1;
              out.brandLeft = brand ? Math.round(brand.getBoundingClientRect().left) : -1;
              // 左下角官方设置触发按钮原位
              const st = document.querySelector('button[aria-haspopup="dialog"]');
              if (st) {
                const r = st.getBoundingClientRect();
                out.settingsTrigger = { left: Math.round(r.left), top: Math.round(r.top), bottom: Math.round(r.bottom) };
              }
              // 窗口控制按钮：右上角应有 3 个（最小化/最大化/关闭）
              const winBtns = [...document.querySelectorAll('.dde-winbtn')];
              out.winBtnCount = winBtns.length;
              out.winBtnLabels = winBtns.map((b) => b.getAttribute('aria-label'));
              if (winBtns.length) {
                const r = winBtns[winBtns.length - 1].getBoundingClientRect();
                out.winBtnsRightGap = Math.round(window.innerWidth - r.right);
              }
              out.noMenuBtn = !document.querySelector('.dde-titlebar-menu');
              out.innerWidth = window.innerWidth;
              const tbCs = document.querySelector('.dde-titlebar') ? getComputedStyle(document.querySelector('.dde-titlebar')) : null;
              if (tbCs) { out.tbDisplay = tbCs.display; out.tbPaddingRight = tbCs.paddingRight; }
              const t0 = document.querySelector('button[aria-haspopup="dialog"]');
              if (t0) { t0.click(); await sleep(800); }
              out.appearance = await clickByText('外观');
              if (out.appearance === null) {
                const bgCards = [...document.querySelectorAll('button.dde-card')].map((b) => b.textContent.trim()).slice(0, 12);
                out.bgCards = bgCards;
                out.surface = document.documentElement.dataset.ddeSurface;
                out.bgClass = (document.querySelector('.dde-bg') || {}).className || '';
                out.sheen = !!document.querySelector('.dde-sheen');
                out.texture = !!document.querySelector('.dde-texture');
                out.dim = document.documentElement.style.getPropertyValue('--dde-dim').trim();
                const skeuo = [...document.querySelectorAll('button.dde-card')].find((b) => b.textContent.includes('拟物'));
                if (skeuo) { skeuo.click(); await sleep(700); }
                out.surfaceAfter = document.documentElement.dataset.ddeSurface;
                out.token = getComputedStyle(document.body).getPropertyValue('--dsw-alias-bg-layer-1').trim().slice(0, 40);
              }
              out.skills = await clickByText('技能');
              if (out.skills === null) { out.skillsOk = document.body.innerText.includes('已安装技能'); }
              out.market = await clickByText('插件市场');
              if (out.market === null) { out.marketOk = document.body.innerText.includes('手动安装'); }
              // 可读性检查：浅色背景 + 透明形态下，面板应为深色半透明、按钮文字可读
              const layer1 = getComputedStyle(document.body).getPropertyValue('--dsw-alias-bg-layer-1').trim();
              out.layer1 = layer1.slice(0, 40);
              const newBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '新会话');
              if (newBtn) {
                const cs = getComputedStyle(newBtn);
                out.newBtnBg = cs.backgroundColor;
                out.newBtnColor = cs.color;
              }
              const nextCfg = {
                surface: 'transparent',
                background: { kind: 'preset', preset: 'light', source: null, dim: 0.5, motion: true },
                effects: { sheen: true, glassIntensity: 0.7 }
              };
              localStorage.setItem('dsh-desktop-ext.config', JSON.stringify(nextCfg));
              await fetch('/desktop-ext/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(nextCfg) });
              sessionStorage.setItem('dde-probe-stage', '1');
              location.reload();
            } else if (stage === 1) {
              // stage 0 注入的 transparent + light 背景已生效：检查可读性
              out.stage1Surface = document.documentElement.dataset.ddeSurface;
              out.stage1Layer1 = getComputedStyle(document.body).getPropertyValue('--dsw-alias-bg-layer-1').trim().slice(0, 40);
              const nb = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '新会话');
              if (nb) {
                const s = getComputedStyle(nb);
                out.stage1BtnBg = s.backgroundColor;
                out.stage1BtnColor = s.color;
              }
              const img = document.querySelector('.dde-bg-img');
              out.imgDisplay = img ? img.style.display : 'none';
              out.imgSrc = img ? img.src.slice(-28) : '';
              out.imgLoaded = img ? img.naturalWidth > 0 : false;
              out.surface = document.documentElement.dataset.ddeSurface;
              out.bgClass = (document.querySelector('.dde-bg') || {}).className || '';
              const nextCfg = {
                surface: 'glass',
                background: { kind: 'video', source: '/desktop-ext/media?name=test-bg.png', dim: 0.45, motion: true },
                effects: { sheen: true, glassIntensity: 0.7 }
              };
              localStorage.setItem('dsh-desktop-ext.config', JSON.stringify(nextCfg));
              await fetch('/desktop-ext/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(nextCfg) });
              sessionStorage.setItem('dde-probe-stage', '2');
              location.reload();
            } else {
              const v = document.querySelector('.dde-bg-video');
              out.videoDisplay = v ? v.style.display : 'none';
              out.videoSrc = v ? v.src.slice(-28) : '';
              out.surface2 = document.documentElement.dataset.ddeSurface;
              out.dim2 = document.documentElement.style.getPropertyValue('--dde-dim').trim();
              // 窗口控制 IPC 验证：最小化
              if (window.desktopShell) {
                try { await window.desktopShell.minimize(); } catch (e) { out.minErr = String(e); }
              }
            }
            return JSON.stringify(out);
          })()`)
            .then((r) => dbg(`media-probe ${r}`))
            .catch((e) => dbg(`media-probe-fail ${e.message}`));
          // 窗口状态核验：最小化后主进程侧确认并还原
          setTimeout(() => {
            try {
              dbg(`win-state minimized=${ui.win.isMinimized()} maximized=${ui.win.isMaximized()}`);
              if (ui.win.isMinimized()) ui.win.restore();
            } catch {
              /* 忽略 */
            }
          }, 1500);
        };
        const mediaTimer = setInterval(mediaProbe, 12_000);
        const stopMediaProbe = () => clearInterval(mediaTimer);
        void stopMediaProbe;
      }

      // dsh 意外退出：弹窗提示后退出（会话以 JSONL 持久化，不自动拉起）
      void server.exited.then((code) => {
        if (quitting || code === 0) return;
        dialog.showErrorBox(
          "DeepSeek Harness 已停止",
          `dsh 进程意外退出（码 ${code}）。\n日志: ${logFile}`
        );
        quitting = true;
        app.quit();
      });
    } catch (err) {
      dialog.showErrorBox("启动失败", `${err.message}`);
      app.quit();
    }
  });

  app.on("before-quit", () => {
    quitting = true;
  });

  // 退出前树杀 dsh，确保不留孤儿；stop 异常也不阻塞退出
  app.on("will-quit", async (event) => {
    if (!server) return;
    event.preventDefault();
    try {
      await server.stop();
    } catch (err) {
      console.error(`[desktop] 停止 dsh 失败: ${err.message}`);
    } finally {
      server = null;
      app.exit(0);
    }
  });
}
