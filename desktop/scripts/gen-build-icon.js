// scripts/gen-build-icon.js — 生成 electron-builder 打包图标 build/icon.png
//
// 用法：npx electron scripts/gen-build-icon.js
//
// 设计：品牌蓝圆底 + 白色 DeepSeek logo（与运行时托盘图标同款视觉），
// 浅色/深色桌面均可见。electron-builder 会据此自动生成
// Windows .ico / macOS .icns / Linux 多尺寸 png。
import { app, BrowserWindow } from "electron";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const SIZE = 1024;
const BLUE = "#4D6BFE"; // DeepSeek 品牌蓝

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  try {
    const logo = readFileSync(join(root, "src", "icon", "dsdark.svg"), "utf8").replace(
      /\sfill="currentColor"/g,
      ' fill="#ffffff"'
    );
    // 只提取 path 元素，包进圆底画布
    const paths = [...logo.matchAll(/<path[\s\S]*?<\/path>|<path[\s\S]*?\/>/g)].map((m) => m[0]).join("");
    if (!paths) throw new Error("svg 中未找到 path 元素");
    const scale = 25; // 24 viewBox → 600px logo
    const off = (SIZE - 24 * scale) / 2;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">` +
      `<circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${SIZE / 2}" fill="${BLUE}"/>` +
      `<g transform="translate(${off} ${off}) scale(${scale})" fill="#ffffff">${paths}</g></svg>`;
    const encoded = Buffer.from(svg, "utf8").toString("base64");
    const html =
      '<!doctype html><meta charset="utf-8">' +
      '<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}</style>' +
      `<img src="data:image/svg+xml;base64,${encoded}" width="${SIZE}" height="${SIZE}" style="display:block">`;
    const win = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      width: SIZE,
      height: SIZE,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
    // 等图片 decode 完成再截图，避免 capturePage 拿到空白帧（UnknownVizError）
    await win.webContents.executeJavaScript(
      `new Promise((r) => { const img = document.querySelector('img'); if (img.complete) r(); else img.onload = () => r(); })`
    );
    await new Promise((r) => setTimeout(r, 200));
    const png = (await win.webContents.capturePage()).toPNG();
    win.destroy();
    const outDir = join(root, "build");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "icon.png"), png);
    console.log(`[gen-icon] wrote build/icon.png (${png.length} bytes, ${SIZE}x${SIZE})`);
    app.exit(0);
  } catch (err) {
    console.error(`[gen-icon] FAIL: ${err.message}`);
    app.exit(1);
  }
});
