// src/preload.js — 最小权限窗口控制桥（contextIsolation 下仅暴露本桥）
//
// 无标题栏窗口需要页面侧触发窗口动作。只暴露 7 个窗口操作，无文件/网络能力；
// 渲染进程仍保持 sandbox + contextIsolation，无 Node 能力。
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopShell", {
  minimize: () => ipcRenderer.invoke("shell:window-control", "minimize"),
  toggleMaximize: () => ipcRenderer.invoke("shell:window-control", "toggle-maximize"),
  close: () => ipcRenderer.invoke("shell:window-control", "close"),
  reload: () => ipcRenderer.invoke("shell:window-control", "reload"),
  toggleDevTools: () => ipcRenderer.invoke("shell:window-control", "toggle-devtools"),
  quit: () => ipcRenderer.invoke("shell:window-control", "quit"),
  isMaximized: () => ipcRenderer.invoke("shell:window-control", "is-maximized"),
});
