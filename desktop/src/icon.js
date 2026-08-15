// src/icon.js — 应用图标加载
//
// 用户图标是 SVG（src/icon/dsdark.svg）。Electron 的 nativeImage 不支持 SVG，
// 这里用隐藏窗口把 SVG 光栅化为 PNG（无新增依赖），并缓存到 userData，
// 后续启动直接读缓存。
import { app, BrowserWindow, nativeImage } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CACHE_NAME = "app-icon.png";

/**
 * 加载应用图标（窗口 + 托盘共用）。
 * @param {string} svgPath 用户提供的 SVG 路径
 * @param {number} size 光栅化尺寸
 * @returns {Promise<Electron.NativeImage | null>} 失败返回 null（调用方回退程序化图标）
 */
export async function loadAppIcon(svgPath, size = 256) {
  // 1. 缓存命中
  try {
    const cachePath = join(app.getPath("userData"), CACHE_NAME);
    if (existsSync(cachePath)) {
      const cached = nativeImage.createFromPath(cachePath);
      if (!cached.isEmpty()) return cached;
    }
  } catch {
    /* 缓存不可用则重新光栅化 */
  }

  // 2. 光栅化：隐藏窗口加载内联 SVG（currentColor → 白色，适配深色任务栏/托盘）
  let win = null;
  try {
    let svg = readFileSync(svgPath, "utf8");
    svg = svg.replace(/\sfill="currentColor"/g, ' fill="#ffffff"');
    const encoded = Buffer.from(svg, "utf8").toString("base64");
    const html =
      '<!doctype html><meta charset="utf-8">' +
      '<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}</style>' +
      `<img src="data:image/svg+xml;base64,${encoded}" width="${size}" height="${size}" style="display:block">`;
    win = new BrowserWindow({
      show: false,
      transparent: true,
      frame: false,
      width: size,
      height: size,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
    const image = await win.webContents.capturePage();
    const png = image.toPNG();
    const native = nativeImage.createFromBuffer(png);
    if (!native.isEmpty()) {
      try {
        writeFileSync(join(app.getPath("userData"), CACHE_NAME), png);
      } catch {
        /* 缓存写失败不影响本次使用 */
      }
      return native;
    }
  } catch (err) {
    console.error(`[desktop] 图标光栅化失败: ${err.message}`);
  } finally {
    if (win) win.destroy();
  }
  return null;
}
