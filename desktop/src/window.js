// src/window.js — 主窗口 + 托盘
//
// 安全基线：
//   - sandbox: true / contextIsolation: true / nodeIntegration: false
//   - 仅最小 preload（src/preload.js，contextBridge 窗口控制桥，无文件/网络能力）
//   - 新窗口与外链一律交给系统浏览器（仅 http/https）
//   - will-navigate 阻止导航离开宿主 origin
//   - 关闭窗口 = 隐藏（托盘驻留），托盘「退出」才真正退出
import { BrowserWindow, Tray, Menu, nativeImage, shell, dialog } from "electron";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const ACCENT = { r: 0x2b, g: 0x96, b: 0xf3 }; // DeepSeek 蓝

/** 程序化生成圆形图标（BGRA 位图，避免依赖资源文件）。 */
function makeIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const c = size / 2;
  const r = size * 0.42;
  const ring = Math.max(2, size * 0.07);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      const i = (y * size + x) * 4;
      let px = [0, 0, 0, 0];
      if (d <= r) px = [ACCENT.b, ACCENT.g, ACCENT.r, 255];
      if (d >= r - ring && d <= r) px = [0xff, 0xff, 0xff, 255]; // 白色描边
      buf[i] = px[0];
      buf[i + 1] = px[1];
      buf[i + 2] = px[2];
      buf[i + 3] = px[3];
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

/**
 * 创建主窗口与托盘。
 * @param {{url: string, cwd: string, icon?: Electron.NativeImage, onQuit: () => void}} opts
 *   icon 为光栅化后的应用图标（src/icon/dsdark.svg），缺失时回退程序化图标。
 * @returns {{win: BrowserWindow, tray: Tray, show: () => void, toggle: () => void, quit: () => void}}
 */
export function createMainWindow({ url, cwd, icon, onQuit }) {
  const origin = new URL(url).origin;
  let quitting = false;

  // 无系统标题栏：纯无边框窗口，窗口控制按钮由扩展顶栏自绘
  // （preload 桥提供 minimize/toggleMaximize/close，不依赖 WCO 的 env() 区域）。
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 900,
    minHeight: 600,
    title: "DeepSeek Harness",
    icon: icon ?? makeIcon(256),
    backgroundColor: "#0b0d10",
    show: false,
    frame: false,
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  // 无应用菜单（菜单已并入顶栏）；保留常用快捷键
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const key = input.key.toLowerCase();
    const mod = input.control || input.meta;
    if (mod && key === "r") {
      event.preventDefault();
      win.webContents.reload();
    } else if (mod && input.shift && key === "i") {
      event.preventDefault();
      win.webContents.toggleDevTools();
    } else if (input.key === "F12") {
      event.preventDefault();
      win.webContents.toggleDevTools();
    } else if (mod && key === "w") {
      event.preventDefault();
      win.close(); // close-to-hide
    } else if (mod && key === "q") {
      event.preventDefault();
      onQuit();
    }
  });

  // 就绪后再显示，避免白屏闪烁
  win.once("ready-to-show", () => win.show());
  win.webContents.on("did-finish-load", () => console.log("[desktop] 页面加载完成"));

  // 主框架加载失败：提示并退出（dsh 服务可能已不可用）。
  // 注意：必须用异步 showMessageBox——同步 showErrorBox 会阻塞主进程事件循环，
  // 导致后续 webContents 事件、退出流程全部停摆。
  win.webContents.on("did-fail-load", (_e, code, desc, _v, isMainFrame) => {
    if (!isMainFrame || code === -3 /* ERR_ABORTED（导航取消） */) return;
    quitting = true;
    void dialog
      .showMessageBox(win, {
        type: "error",
        title: "页面加载失败",
        message: `无法加载 ${url}（${code} ${desc}）。\ndsh 服务可能已不可用。`,
        buttons: ["退出"],
      })
      .finally(() => onQuit());
  });

  // 渲染进程崩溃：提示后退出（dsh 由退出流程清理回收）
  win.webContents.on("render-process-gone", (_e, details) => {
    quitting = true;
    void dialog
      .showMessageBox(win, {
        type: "error",
        title: "页面异常",
        message: `渲染进程已退出（${details.reason}）。应用将关闭。`,
        buttons: ["退出"],
      })
      .finally(() => onQuit());
  });

  // 官方 UI 是普通 Web 应用：新窗口一律交给系统浏览器
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    try {
      if (/^https?:$/.test(new URL(target).protocol)) shell.openExternal(target);
    } catch {
      /* 畸形 URL：直接拒绝，不抛异常 */
    }
    return { action: "deny" };
  });

  // 阻止导航离开宿主 origin（同源 SPA 导航不受影响）
  win.webContents.on("will-navigate", (event, target) => {
    try {
      const next = new URL(target);
      if (next.origin !== origin) {
        event.preventDefault();
        if (/^https?:$/.test(next.protocol)) shell.openExternal(target);
      }
    } catch {
      event.preventDefault(); // 畸形 URL：拒绝导航
    }
  });

  // 关闭 = 隐藏（托盘驻留）；Quit 才退出
  win.on("close", (event) => {
    if (!quitting) {
      event.preventDefault();
      win.hide();
    }
  });

  const show = () => {
    if (win.isDestroyed()) return; // 退出窗口期到达的 second-instance 等
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };
  const toggle = () => {
    if (win.isDestroyed()) return;
    if (win.isVisible()) win.hide();
    else show();
  };

  const tray = new Tray(icon ? icon.resize({ width: 20, height: 20 }) : makeIcon(32));
  tray.setToolTip("DeepSeek Harness");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "显示 / 隐藏", click: toggle },
      { label: "打开工作区目录", click: () => void shell.openPath(cwd) },
      { type: "separator" },
      {
        label: "退出",
        click: () => {
          quitting = true;
          onQuit();
        },
      },
    ])
  );
  tray.on("click", toggle);

  const quit = () => {
    quitting = true;
    onQuit();
  };

  void win.loadURL(url).catch((err) => {
    // did-fail-load 已处理主要失败路径；此处兜底网络层错误
    if (!quitting) {
      quitting = true;
      void dialog
        .showMessageBox(win, {
          type: "error",
          title: "页面加载失败",
          message: String(err),
          buttons: ["退出"],
        })
        .finally(() => onQuit());
    }
  });

  return { win, tray, show, toggle, quit };
}
