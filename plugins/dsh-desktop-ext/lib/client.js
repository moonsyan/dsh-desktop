// dsh-desktop-ext 浏览器侧插件（外观系统 v2）
//
// 外观 = 背景层（内置渐变预设 / 自定义图片 / 自定义视频）× 形态层（液态玻璃 /
// 拟物 / 实物 / 透明）× 效果层（光斑 / 压暗 / 动效）。
//
// 通过官方 Slot 体系注入设置区块；主题偏好走 ctx.theme（官方选择器同步），
// 背景与效果偏好存 localStorage；背景媒体由宿主 /desktop-ext/media 托管。
// 技能与插件市场区块沿用 v1（fetch 轮询 + 安装 POST）。
window.__ModuleLoader__.load({
	id: "dsh-desktop-ext",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		const { jsx, jsxs, Fragment } = require("react/jsx-runtime");
		const { useState, useEffect, useRef } = require("react");
		const primitives = require("@deepseek-ai/dsh-client-ui-primitives");

		const CONFIG_KEY = "dsh-desktop-ext.config";
		const DEFAULT_CONFIG = {
			surface: "glass",
			background: { kind: "preset", preset: "space", source: null, dim: 0.5, motion: true },
			effects: { sheen: true, glassIntensity: 0.7 },
		};

		// ================= CSS =================
		const NOISE_SVG =
			"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E";
		const STARS_SVG =
			"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Ccircle cx='18' cy='42' r='1.1' fill='%23fff' opacity='.85'/%3E%3Ccircle cx='96' cy='14' r='.8' fill='%23fff' opacity='.6'/%3E%3Ccircle cx='172' cy='58' r='1.3' fill='%23bcd4ff' opacity='.9'/%3E%3Ccircle cx='206' cy='126' r='.7' fill='%23fff' opacity='.5'/%3E%3Ccircle cx='150' cy='190' r='1' fill='%23fff' opacity='.7'/%3E%3Ccircle cx='58' cy='170' r='.8' fill='%23fff' opacity='.55'/%3E%3Ccircle cx='34' cy='112' r='1.2' fill='%23cfe0ff' opacity='.8'/%3E%3Ccircle cx='124' cy='96' r='.6' fill='%23fff' opacity='.45'/%3E%3Ccircle cx='188' cy='206' r='.9' fill='%23fff' opacity='.65'/%3E%3Ccircle cx='78' cy='54' r='.7' fill='%23fff' opacity='.5'/%3E%3Ccircle cx='110' cy='198' r='1' fill='%23bcd4ff' opacity='.75'/%3E%3Ccircle cx='24' cy='198' r='.6' fill='%23fff' opacity='.4'/%3E%3C/svg%3E";

		const CSS = `
/* ===== dsh-desktop-ext 外观层 v2 ===== */
.dde-bg {
  position: fixed;
  inset: 0;
  z-index: -2;
  pointer-events: none;
  overflow: hidden;
  background-color: #070a12;
}
.dde-bg-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: none;
}
.dde-bg-video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: none;
}
.dde-bg-dim {
  position: absolute;
  inset: 0;
  background: rgba(4, 7, 12, var(--dde-dim, 0.5));
}
.dde-bg::after {
  content: "";
  position: absolute;
  inset: 0;
  background-image: url("${NOISE_SVG}");
  opacity: .035;
  pointer-events: none;
}

/* ---- 内置背景预设 ---- */
.dde-bg-p-space {
  background-color: #05070f;
  background-image:
    radial-gradient(1200px 800px at 78% -12%, rgba(43, 90, 180, .30), transparent 58%),
    radial-gradient(900px 700px at 8% 112%, rgba(20, 40, 110, .42), transparent 60%),
    radial-gradient(700px 500px at 50% 30%, rgba(10, 18, 44, .55), transparent 70%),
    url("${STARS_SVG}");
}
.dde-bg-p-aurora {
  background-color: #050b12;
  background-image:
    radial-gradient(760px 520px at 18% 22%, rgba(45, 212, 191, .16), transparent 60%),
    radial-gradient(820px 560px at 86% 16%, rgba(61, 120, 255, .18), transparent 58%),
    radial-gradient(900px 640px at 55% 118%, rgba(99, 102, 241, .14), transparent 62%);
  animation: dde-aurora 26s ease-in-out infinite alternate;
}
.dde-bg-p-ember {
  background-color: #0a0706;
  background-image:
    radial-gradient(900px 620px at 20% -10%, rgba(249, 115, 22, .16), transparent 58%),
    radial-gradient(760px 540px at 104% 34%, rgba(190, 60, 20, .12), transparent 56%),
    radial-gradient(640px 480px at 50% 122%, rgba(120, 40, 12, .2), transparent 62%);
  animation: dde-drift 34s ease-in-out infinite alternate-reverse;
}
.dde-bg-p-ink {
  background-color: #0c0d0f;
  background-image:
    radial-gradient(1100px 760px at 64% -8%, rgba(255, 255, 255, .045), transparent 55%),
    radial-gradient(900px 700px at 12% 108%, rgba(255, 255, 255, .03), transparent 58%);
}
.dde-bg-p-dark {
  background-color: #08090c;
  background-image:
    radial-gradient(800px 500px at 50% -20%, rgba(255, 255, 255, .03), transparent 60%);
}
.dde-bg-p-light {
  background-color: #eef1f6;
  background-image:
    radial-gradient(1000px 700px at 80% -10%, rgba(255, 255, 255, .8), transparent 55%),
    radial-gradient(800px 600px at 8% 112%, rgba(180, 200, 230, .5), transparent 60%);
}
.dde-bg-p-light::after { opacity: .02; }

@keyframes dde-drift {
  from { transform: translate3d(-2.5%, -1.5%, 0) scale(1); }
  to { transform: translate3d(2.5%, 2%, 0) scale(1.06); }
}
@keyframes dde-aurora {
  0% { transform: translate3d(-3%, -2%, 0) scale(1) rotate(-1deg); }
  100% { transform: translate3d(3%, 2.5%, 0) scale(1.1) rotate(1deg); }
}
@keyframes dde-kenburns {
  from { transform: scale(1.02) translate3d(0, 0, 0); }
  to { transform: scale(1.12) translate3d(-1.5%, -1%, 0); }
}
html[data-dde-motion="on"] .dde-bg-img.dde-live {
  animation: dde-kenburns 42s ease-in-out infinite alternate;
}

/* ---- 表面形态 ---- */
/* 液态玻璃：主体折射（强度可调） */
html[data-dde-surface="glass"] body {
  backdrop-filter: blur(calc(7px * var(--dde-glass-intensity, 0.7))) saturate(1.12);
  -webkit-backdrop-filter: blur(calc(7px * var(--dde-glass-intensity, 0.7))) saturate(1.12);
}
/* 玻璃光斑：指针跟随（transform 由 JS 驱动） */
.dde-sheen {
  position: fixed;
  left: 0;
  top: 0;
  width: 460px;
  height: 460px;
  border-radius: 50%;
  pointer-events: none;
  z-index: 2147483000;
  background: radial-gradient(circle at 32% 28%, rgba(255, 255, 255, .12), rgba(255, 255, 255, .04) 38%, transparent 68%);
  mix-blend-mode: screen;
  transform: translate3d(-50%, -50%, 0) translate3d(-9999px, -9999px, 0);
  opacity: 0;
  transition: opacity .45s ease;
  will-change: transform;
}
html[data-dde-surface="glass"][data-dde-sheen="on"] .dde-sheen { opacity: 1; }

/* 纹理层（拟物/实物：材质颗粒） */
.dde-texture {
  position: fixed;
  inset: 0;
  z-index: 2147482000;
  pointer-events: none;
  background-image: url("${NOISE_SVG}");
  mix-blend-mode: overlay;
  opacity: 0;
  transition: opacity .5s ease;
}
html[data-dde-surface="skeuo"] .dde-texture { opacity: .06; filter: sepia(.4) saturate(1.2); }
html[data-dde-surface="real"] .dde-texture { opacity: .07; }
html[data-dde-surface="glass"] .dde-texture { opacity: .02; }

/* 暗角（实物/拟物：纵深） */
.dde-vignette {
  position: fixed;
  inset: 0;
  z-index: 2147482001;
  pointer-events: none;
  background: radial-gradient(125% 125% at 50% 38%, transparent 52%, rgba(0, 0, 0, .34) 100%);
  opacity: 0;
  transition: opacity .5s ease;
}
html[data-dde-surface="skeuo"] .dde-vignette { opacity: .5; }
html[data-dde-surface="real"] .dde-vignette { opacity: .62; }
html[data-dde-surface="transparent"] .dde-vignette { opacity: .18; }

@media (prefers-reduced-motion: reduce) {
  .dde-bg-p-aurora, .dde-bg-p-ember { animation: none !important; }
  html[data-dde-motion="on"] .dde-bg-img.dde-live { animation: none !important; }
  html[data-dde-surface="glass"] body {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}

/* ===== 顶栏（无边框窗口：图标 + 自绘窗口控制；不覆盖侧边栏） ===== */
.dde-titlebar {
  position: fixed;
  top: 0;
  right: 0;
  height: 36px;
  z-index: 2147482002;
  -webkit-app-region: drag;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 6px 0 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  box-sizing: border-box;
  user-select: none;
  left: var(--dde-sidebar-w, 0px);
}
html[data-dde-surface="glass"] .dde-titlebar {
  background: rgba(10, 13, 18, .42);
  backdrop-filter: blur(14px) saturate(1.15);
  -webkit-backdrop-filter: blur(14px) saturate(1.15);
}
html[data-dde-surface="skeuo"] .dde-titlebar { background: rgba(18, 16, 13, .82); }
html[data-dde-surface="real"] .dde-titlebar {
  background: rgba(8, 11, 16, .62);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}
html[data-dde-surface="transparent"] .dde-titlebar { background: rgba(6, 9, 13, .34); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.dde-titlebar-logo {
  -webkit-app-region: no-drag;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  flex: none;
  color: var(--dsw-alias-label-primary);
}
.dde-titlebar-logo svg { width: 20px; height: 20px; display: block; }
.dde-winbtns {
  -webkit-app-region: no-drag;
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
  margin-left: auto;
}
.dde-winbtn {
  width: 40px;
  height: 30px;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  padding: 0;
}
.dde-winbtn svg { width: 12px; height: 12px; display: block; }
.dde-winbtn:hover { background: var(--dsw-alias-bg-layer-2); }
.dde-winbtn.dde-close:hover { background: #d64545; color: #fff; }
/* 主内容区避让顶栏（侧边栏保持官方原样） */
html[data-dde-titlebar="on"] div[data-dde-main] { padding-top: 36px; }

/* ===== 设置区块组件样式 ===== */
.dde-hint {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
  margin: 0 0 12px;
}
.dde-group-title {
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 500;
  margin: 18px 0 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dde-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
  gap: 8px;
}
.dde-card {
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1);
  cursor: pointer;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font: inherit;
  color: var(--dsw-alias-label-primary);
  text-align: left;
  transition: border-color .18s ease, transform .18s cubic-bezier(.16,1,.3,1);
}
.dde-card:hover { border-color: var(--dsw-alias-border-l1); transform: translateY(-1px); }
.dde-card.dde-selected {
  border-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2));
}
.dde-card-name {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 12px;
  line-height: 18px;
}
.dde-card-desc { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
.dde-check { color: var(--dsw-alias-brand-primary); display: inline-flex; flex: none; }
.dde-preview {
  position: relative;
  height: 52px;
  border-radius: 9px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  display: flex;
}
.dde-preview > .dde-bg-p-space, .dde-preview > .dde-bg-p-aurora,
.dde-preview > .dde-bg-p-ember, .dde-preview > .dde-bg-p-ink,
.dde-preview > .dde-bg-p-dark, .dde-preview > .dde-bg-p-light {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.dde-preview-surface {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}
.dde-preview-surface span {
  display: block;
  width: 44%;
  height: 22px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, .18);
}
.dde-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}
.dde-row:last-child { border-bottom: none; }
.dde-row-label { color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
.dde-row-label small {
  display: block;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 16px;
}
.dde-switch {
  width: 36px;
  height: 20px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-border-l2);
  position: relative;
  cursor: pointer;
  padding: 0;
  flex: none;
  transition: background .2s ease;
}
.dde-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--dsw-alias-label-secondary);
  transition: transform .22s cubic-bezier(.16,1,.3,1);
}
.dde-switch.dde-on { background: var(--dsw-alias-brand-primary); }
.dde-switch.dde-on::after { transform: translateX(16px); background: #fff; }
.dde-range { width: 160px; accent-color: var(--dsw-alias-brand-primary); }
.dde-inline-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 7px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 11px;
  line-height: 18px;
  padding: 2px 8px;
  cursor: pointer;
  transition: background .15s ease;
}
.dde-inline-btn:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.dde-inline-btn:active { transform: scale(.97); }
.dde-install-input {
  flex: 1;
  min-width: 0;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  padding: 7px 10px;
  outline: none;
}
.dde-install-input:focus { border-color: var(--dsw-alias-brand-primary); }
.dde-media-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.dde-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  line-height: 16px;
  border-radius: 999px;
  padding: 1px 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  max-width: 220px;
}
.dde-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dde-chip button {
  border: none;
  background: none;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  padding: 0;
  display: inline-flex;
}
.dde-chip button:hover { color: var(--dsw-alias-state-error-primary); }
.dde-msg {
  margin-top: 10px;
  font-size: 12px;
  line-height: 18px;
  border-radius: 9px;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  word-break: break-all;
  white-space: pre-wrap;
}
.dde-msg.dde-ok { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.dde-msg.dde-err { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
.dde-primary-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--dsw-alias-brand-primary);
  border-radius: 9px;
  background: var(--dsw-alias-brand-primary);
  color: #fff;
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  padding: 6px 14px;
  cursor: pointer;
  transition: transform .15s ease, filter .15s ease;
}
.dde-primary-btn:hover { filter: brightness(1.08); }
.dde-primary-btn:active { transform: scale(.97); }
.dde-primary-btn:disabled { opacity: .55; cursor: default; }
.dde-skill-list { display: flex; flex-direction: column; }
.dde-skill-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 0;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}
.dde-skill-item:last-child { border-bottom: none; }
.dde-skill-name { color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 500; }
.dde-skill-desc { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.dde-skill-path {
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
  opacity: .8;
  word-break: break-all;
}
.dde-empty {
  border: 1px dashed var(--dsw-alias-border-l2);
  border-radius: 12px;
  padding: 18px 16px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 20px;
}
.dde-guide {
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
  padding: 12px 14px;
  margin-top: 12px;
  font-size: 12px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}
.dde-guide code {
  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
  font-size: 11px;
  background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 5px;
  padding: 1px 5px;
  color: var(--dsw-alias-label-primary);
}
.dde-market-item {
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  padding: 12px 14px;
  margin-bottom: 8px;
  background: var(--dsw-alias-bg-layer-1);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.dde-market-meta { min-width: 0; }
.dde-market-name { color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 500; display: flex; align-items: center; gap: 6px; }
.dde-market-desc { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; margin-top: 2px; }
.dde-market-note { color: var(--dsw-alias-state-warn-primary); font-size: 11px; margin-top: 2px; }
.dde-chip.dde-installed { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.dde-loading { color: var(--dsw-alias-label-secondary); font-size: 12px; padding: 8px 0; }
`;

		(function injectCss() {
			if (typeof document === "undefined") return;
			if (document.querySelector('style[data-plugin-css="dsh-desktop-ext/styles"]')) return;
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-desktop-ext";
			tag.dataset.pluginCss = "dsh-desktop-ext/styles";
			tag.textContent = CSS;
			document.head.appendChild(tag);
		})();

		// ================= 形态定义（注册进官方主题系统） =================
		const SURFACES = [
			{
				id: "glass",
				name: "液态玻璃",
				desc: "半透明折射 + 光斑跟随",
				preview: ["rgba(8,11,16,.72)", "rgba(255,255,255,.08)", "#3d9bf5"],
				tokens: {
					"--dsw-alias-bg-base": "rgba(8,11,16,.78)",
					"--dsw-alias-bg-layer-1": "rgba(13,17,24,.38)",
					"--dsw-alias-bg-layer-2": "rgba(20,26,36,.5)",
					"--dsw-alias-bg-overlay": "rgba(8,10,14,.82)",
					"--dsw-alias-border-l1": "rgba(255,255,255,.10)",
					"--dsw-alias-border-l2": "rgba(255,255,255,.18)",
					"--dsw-alias-brand-primary": "#3d9bf5",
					"--dsw-alias-label-primary": "rgba(244,247,251,.96)",
					"--dsw-alias-label-secondary": "rgba(160,172,188,.92)",
					"--dsw-alias-state-error-primary": "#f0506e",
					"--dsw-alias-state-success-primary": "#3fb68b",
					"--dsw-alias-state-warn-primary": "#e0a23c",
					"--dsw-specific-sidebar-fill": "rgba(255,255,255,.05)"
				}
			},
			{
				id: "skeuo",
				name: "拟物",
				desc: "材质颗粒 + 暖调面板",
				preview: ["#12100d", "#1c1916", "#d8b98a"],
				tokens: {
					"--dsw-alias-bg-base": "#12100d",
					"--dsw-alias-bg-layer-1": "#1c1916",
					"--dsw-alias-bg-layer-2": "#242019",
					"--dsw-alias-bg-overlay": "#0f0d0a",
					"--dsw-alias-border-l1": "rgba(214,190,160,.12)",
					"--dsw-alias-border-l2": "rgba(214,190,160,.22)",
					"--dsw-alias-brand-primary": "#4da3ff",
					"--dsw-alias-label-primary": "rgba(240,236,229,.95)",
					"--dsw-alias-label-secondary": "rgba(178,168,152,.9)",
					"--dsw-alias-state-error-primary": "#e5484d",
					"--dsw-alias-state-success-primary": "#30a46c",
					"--dsw-alias-state-warn-primary": "#f5a524",
					"--dsw-specific-sidebar-fill": "#191613"
				}
			},
			{
				id: "real",
				name: "实物",
				desc: "背景主导 + 深色遮罩面板",
				preview: ["rgba(6,8,12,.5)", "rgba(10,14,20,.62)", "#4da3ff"],
				tokens: {
					"--dsw-alias-bg-base": "rgba(6,8,12,.55)",
					"--dsw-alias-bg-layer-1": "rgba(10,14,20,.66)",
					"--dsw-alias-bg-layer-2": "rgba(14,19,26,.72)",
					"--dsw-alias-bg-overlay": "rgba(5,7,10,.8)",
					"--dsw-alias-border-l1": "rgba(255,255,255,.14)",
					"--dsw-alias-border-l2": "rgba(255,255,255,.24)",
					"--dsw-alias-brand-primary": "#4da3ff",
					"--dsw-alias-label-primary": "rgba(248,251,255,.97)",
					"--dsw-alias-label-secondary": "rgba(168,180,198,.94)",
					"--dsw-alias-state-error-primary": "#f0506e",
					"--dsw-alias-state-success-primary": "#3fb68b",
					"--dsw-alias-state-warn-primary": "#e0a23c",
					"--dsw-specific-sidebar-fill": "rgba(8,11,16,.5)"
				}
			},
			{
				id: "transparent",
				name: "透明",
				desc: "极简透亮，背景尽显",
				preview: ["rgba(5,8,12,.3)", "rgba(255,255,255,.05)", "#3d9bf5"],
				tokens: {
					"--dsw-alias-bg-base": "rgba(5,8,12,.35)",
					"--dsw-alias-bg-layer-1": "rgba(10,14,20,.30)",
					"--dsw-alias-bg-layer-2": "rgba(16,22,30,.4)",
					"--dsw-alias-bg-overlay": "rgba(6,8,12,.62)",
					"--dsw-alias-border-l1": "rgba(255,255,255,.08)",
					"--dsw-alias-border-l2": "rgba(255,255,255,.14)",
					"--dsw-alias-brand-primary": "#3d9bf5",
					"--dsw-alias-label-primary": "rgba(250,252,255,.97)",
					"--dsw-alias-label-secondary": "rgba(170,180,196,.94)",
					"--dsw-alias-state-error-primary": "#f0506e",
					"--dsw-alias-state-success-primary": "#3fb68b",
					"--dsw-alias-state-warn-primary": "#e0a23c",
					"--dsw-specific-sidebar-fill": "rgba(255,255,255,.03)"
				}
			}
		];

		// 内置背景预设
		const BACKGROUND_PRESETS = [
			{ id: "space", name: "星际深空", cls: "dde-bg-p-space" },
			{ id: "aurora", name: "极光流", cls: "dde-bg-p-aurora" },
			{ id: "ember", name: "熔岩暗夜", cls: "dde-bg-p-ember" },
			{ id: "ink", name: "水墨", cls: "dde-bg-p-ink" },
			{ id: "dark", name: "深空黑", cls: "dde-bg-p-dark" },
			{ id: "light", name: "浅色", cls: "dde-bg-p-light" },
		];

		// 精选市场条目（社区项目，安装前自行评估）
		const MARKET = [
			{ spec: "@deepseek-ai/dsh-tui", name: "@deepseek-ai/dsh-tui", description: "官方 TUI 界面 bundle（终端形态界面）", note: "" },
			{ spec: "github:dsh-external/turtle-ui", name: "turtle-ui", description: "社区 TUI bundle", note: "社区项目，请自行验证" },
			{ spec: "github:dsh-external/plugin-registry", name: "plugin-registry", description: "社区插件注册表", note: "社区项目，请自行验证" }
		];

		// ================= 工具 =================
		const Icon = (name, size = 14) => {
			const comp = primitives[name];
			if (!comp) return null;
			return jsx(comp, { size });
		};

		function Switch({ checked, onChange, label }) {
			return jsx("button", {
				type: "button",
				role: "switch",
				"aria-checked": checked,
				"aria-label": label,
				className: "dde-switch" + (checked ? " dde-on" : ""),
				onClick: () => onChange(!checked)
			});
		}

		function readConfig() {
			try {
				const raw = localStorage.getItem(CONFIG_KEY);
				if (raw) return JSON.parse(raw);
			} catch {
				/* 默认值 */
			}
			return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
		}

		function normalizeConfig(raw) {
			const base = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
			if (!raw || typeof raw !== "object") return base;
			base.surface = SURFACES.some((s) => s.id === raw.surface) ? raw.surface : base.surface;
			base.background = { ...base.background, ...(raw.background || {}) };
			if (!BACKGROUND_PRESETS.some((p) => p.id === base.background.preset)) {
				base.background.preset = "space";
			}
			base.effects = { ...base.effects, ...(raw.effects || {}) };
			if (typeof raw.savedAt === "number") base.savedAt = raw.savedAt;
			return base;
		}

		// 配置持久化：localStorage（本机缓存，同步写，立即生效）+ 宿主
		// （跨重启；随机端口下 localStorage 不可靠）。带 savedAt 时间戳，
		// 启动时宿主与本地取较新者，避免"退出前保存丢失 → 旧配置回滚"。
		let hostConfigTimer = null;
		function saveConfig(cfg) {
			const stamped = { ...cfg, savedAt: Date.now() };
			try {
				localStorage.setItem(CONFIG_KEY, JSON.stringify(stamped));
			} catch {
				/* 忽略 */
			}
			if (hostConfigTimer) clearTimeout(hostConfigTimer);
			hostConfigTimer = setTimeout(() => {
				fetch("/desktop-ext/config", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(stamped),
				}).catch(() => {});
			}, 150);
		}

		async function loadHostConfig() {
			try {
				const res = await fetch("/desktop-ext/config", { cache: "no-store" });
				if (!res.ok) return null;
				return await res.json();
			} catch {
				return null;
			}
		}

		// 共享配置状态（设置页 UI 与 DOM 应用层共用）
		let currentCfg = normalizeConfig(readConfig());
		const cfgListeners = new Set();
		function onCfg(fn) {
			cfgListeners.add(fn);
			return () => cfgListeners.delete(fn);
		}

		function useStatus() {
			const [status, setStatus] = useState(null);
			useEffect(() => {
				let alive = true;
				const load = () => {
					fetch("/desktop-ext/status", { cache: "no-store" })
						.then((r) => (r.ok ? r.json() : null))
						.then((data) => {
							if (alive && data) setStatus(data);
						})
						.catch(() => {});
				};
				load();
				const timer = setInterval(load, 4000);
				return () => {
					alive = false;
					clearInterval(timer);
				};
			}, []);
			const refresh = () => {
				fetch("/desktop-ext/status", { cache: "no-store" })
					.then((r) => (r.ok ? r.json() : null))
					.then((data) => {
						if (data) setStatus(data);
					})
					.catch(() => {});
			};
			return [status, refresh];
		}

		// ================= 外观应用（DOM 侧） =================
		// fallbackRef：图片加载失败时的配置回退回调（由 apply 注入）
		function createAppearanceDom(ctx, fallbackRef) {
			const bg = document.createElement("div");
			bg.className = "dde-bg";
			const img = document.createElement("img");
			img.className = "dde-bg-img dde-live";
			// 背景图片加载失败（文件被删/网络不可达）时回退内置预设，避免空白
			img.addEventListener("error", () => {
				if (img.src && img.style.display === "block") {
					img.removeAttribute("src");
					img.style.display = "none";
					if (fallbackRef.current) {
						const cfg2 = currentCfg || readConfig();
						fallbackRef.current({
							...cfg2,
							background: { kind: "preset", preset: "space", source: null, dim: cfg2.background.dim, motion: cfg2.background.motion },
						});
					}
				}
			});
			img.alt = "";
			const video = document.createElement("video");
			video.className = "dde-bg-video";
			video.muted = true;
			video.loop = true;
			video.playsInline = true;
			video.autoplay = true;
			video.preload = "auto";
			const dim = document.createElement("div");
			dim.className = "dde-bg-dim";
			bg.append(img, video, dim);
			const texture = document.createElement("div");
			texture.className = "dde-texture";
			const vignette = document.createElement("div");
			vignette.className = "dde-vignette";
			const sheen = document.createElement("div");
			sheen.className = "dde-sheen";
			document.body.append(bg, texture, vignette, sheen);

			let raf = 0;
			let lastX = -9999;
			let lastY = -9999;
			const reduced =
				typeof matchMedia !== "undefined" &&
				matchMedia("(prefers-reduced-motion: reduce)").matches;
			const onMove = (e) => {
				lastX = e.clientX;
				lastY = e.clientY;
				if (raf) return;
				raf = requestAnimationFrame(() => {
					raf = 0;
					sheen.style.transform = `translate3d(${lastX - 230}px, ${lastY - 230}px, 0)`;
				});
			};
			if (!reduced) window.addEventListener("mousemove", onMove);
			const onVisibility = () => {
				if (document.hidden) video.pause();
				else if (video.src) video.play().catch(() => {});
			};
			document.addEventListener("visibilitychange", onVisibility);

			const applyConfig = (cfg) => {
				const root = document.documentElement;
				root.dataset.ddeSurface = cfg.surface;
				root.dataset.ddeSheen = cfg.effects.sheen ? "on" : "off";
				root.dataset.ddeMotion = cfg.background.motion ? "on" : "off";
				root.style.setProperty("--dde-dim", String(cfg.background.dim));
				root.style.setProperty("--dde-glass-intensity", String(cfg.effects.glassIntensity));
				const b = cfg.background;
				img.style.display = "none";
				video.style.display = "none";
				video.removeAttribute("src");
				bg.className = "dde-bg";
				if (b.kind === "preset") {
					const preset = BACKGROUND_PRESETS.find((p) => p.id === b.preset);
					bg.className = "dde-bg " + (preset ? preset.cls : "dde-bg-p-space");
				} else if (b.kind === "image" && b.source) {
					bg.className = "dde-bg";
					img.src = b.source;
					img.style.display = "block";
				} else if (b.kind === "video" && b.source) {
					bg.className = "dde-bg";
					video.src = b.source;
					video.style.display = "block";
					video.play().catch(() => {});
				}
				try {
					ctx.theme.setTheme(cfg.surface);
				} catch {
					/* 内置主题 id 等 */
				}
			};

			const dispose = () => {
				window.removeEventListener("mousemove", onMove);
				document.removeEventListener("visibilitychange", onVisibility);
				if (raf) cancelAnimationFrame(raf);
				video.pause();
				bg.remove();
				texture.remove();
				vignette.remove();
				sheen.remove();
			};

			return { applyConfig, dispose };
		}

		// ================= 外观区块 =================
		function AppearanceSection({ cfg, setCfg, media, deleteMedia }) {
			const [urlValue, setUrlValue] = useState("");
			const [uploading, setUploading] = useState(false);
			const [uploadMsg, setUploadMsg] = useState("");
			const imgInputRef = useRef(null);
			const videoInputRef = useRef(null);

			const setBg = (patch) => {
				setCfg({ ...cfg, background: { ...cfg.background, ...patch } });
			};
			const setEffect = (key, value) => {
				setCfg({ ...cfg, effects: { ...cfg.effects, [key]: value } });
			};

			const bgCards = BACKGROUND_PRESETS.map((p) => {
				const selected = cfg.background.kind === "preset" && cfg.background.preset === p.id;
				return jsx(
					"button",
					{
						type: "button",
						className: "dde-card" + (selected ? " dde-selected" : ""),
						"aria-pressed": selected,
						key: p.id,
						onClick: () => setBg({ kind: "preset", preset: p.id, source: null }),
						children: [
							jsx("div", { className: "dde-preview", children: jsx("div", { className: p.cls }) }),
							jsxs("div", {
								className: "dde-card-name",
								children: [jsx("span", { children: p.name }), selected ? jsx("span", { className: "dde-check", children: Icon("IconCheckOutline16", 14) }) : null]
							})
						]
					}
				);
			});

			const surfaceCards = SURFACES.map((s) => {
				const selected = cfg.surface === s.id;
				const sample = s.preview;
				return jsx(
					"button",
					{
						type: "button",
						className: "dde-card" + (selected ? " dde-selected" : ""),
						"aria-pressed": selected,
						key: s.id,
						onClick: () => setCfg({ ...cfg, surface: s.id }),
						children: [
							jsxs("div", {
								className: "dde-preview",
								style: { background: sample[0] },
								children: jsxs("div", {
									className: "dde-preview-surface",
									children: [
										jsx("span", { style: { background: sample[1], borderColor: sample[2] } }),
										jsx("span", { style: { background: sample[1], borderColor: sample[2] } })
									]
								})
							}),
							jsxs("div", { className: "dde-card-name", children: [
								jsx("span", { children: s.name }),
								selected ? jsx("span", { className: "dde-check", children: Icon("IconCheckOutline16", 14) }) : null
							] }),
							jsx("div", { className: "dde-card-desc", children: s.desc })
						]
					}
				);
			});

			const doUpload = (file, kind) => {
				if (!file) return;
				if (file.size > 300 * 1024 * 1024) {
					setUploadMsg("文件过大（上限 300MB）");
					return;
				}
				setUploading(true);
				setUploadMsg("");
				const name = file.name.replace(/[^\w.-]/g, "_");
				fetch("/desktop-ext/media?name=" + encodeURIComponent(name), { method: "POST", body: file })
					.then((r) => r.json())
					.then((d) => {
						if (d.ok) {
							setBg({ kind, preset: null, source: d.url });
							setUploadMsg(`已应用：${name}`);
						} else {
							setUploadMsg(`上传失败：${d.message || "未知错误"}`);
						}
					})
					.catch(() => setUploadMsg("上传失败：网络错误"))
					.finally(() => setUploading(false));
			};

			const applyUrl = () => {
				const v = urlValue.trim();
				if (!v) return;
				const kind = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(v) ? "video" : "image";
				setBg({ kind, preset: null, source: v });
				setUrlValue("");
			};

			const customSelected = cfg.background.kind !== "preset";
			return jsxs("div", {
				children: [
					jsx("p", { className: "dde-hint", children: "形态会同步出现在「常规设置 → 外观」的官方选择器中；背景图片/视频保存在本机（$DSH_HOME/desktop-ext-media），离线可用。" }),
					jsxs("div", { className: "dde-group-title", children: [
						jsx("span", { children: "背景" }),
						jsx("span", { className: "dde-card-desc", children: "视频 / 图片 / 内置渐变" })
					] }),
					jsxs("div", { className: "dde-grid", children: bgCards }),
					jsxs("div", { className: "dde-row", style: { marginTop: 8 }, children: [
						jsxs("div", { className: "dde-row-label", children: ["自定义背景", jsx("small", { children: "选择本机图片或视频，或粘贴网络地址" })] }),
						jsxs("div", { className: "dde-media-row", children: [
							jsx("button", {
								type: "button",
								className: "dde-inline-btn",
								disabled: uploading,
								onClick: () => imgInputRef.current && imgInputRef.current.click(),
								children: [Icon("IconBrowseOutline16", 13), "图片"]
							}),
							jsx("button", {
								type: "button",
								className: "dde-inline-btn",
								disabled: uploading,
								onClick: () => videoInputRef.current && videoInputRef.current.click(),
								children: [Icon("IconTriangleRightFill14", 13), "视频"]
							}),
							jsx("input", {
								ref: imgInputRef,
								type: "file",
								accept: "image/*",
								style: { display: "none" },
								onChange: (e) => {
									doUpload(e.target.files && e.target.files[0], "image");
									e.target.value = "";
								}
							}),
							jsx("input", {
								ref: videoInputRef,
								type: "file",
								accept: "video/*",
								style: { display: "none" },
								onChange: (e) => {
									doUpload(e.target.files && e.target.files[0], "video");
									e.target.value = "";
								}
							})
						] })
					] }),
					jsxs("div", { className: "dde-install-row", children: [
						jsx("input", {
							className: "dde-install-input",
							placeholder: "https://…/背景.mp4 或 …/背景.jpg（需联网）",
							value: urlValue,
							onChange: (e) => setUrlValue(e.target.value),
							onKeyDown: (e) => {
								if (e.key === "Enter") applyUrl();
							}
						}),
						jsx("button", { type: "button", className: "dde-primary-btn", disabled: !urlValue.trim(), onClick: applyUrl, children: "应用" })
					] }),
					uploadMsg ? jsx("div", { className: "dde-msg", children: uploadMsg }) : null,
					media && media.length
						? jsxs("div", { className: "dde-media-row", style: { marginTop: 8 }, children: media.map((m) =>
								jsx("span", {
									className: "dde-chip",
									key: m.name,
									children: [
										jsx("span", { children: m.name }),
										jsx("button", {
											type: "button",
											"aria-label": "删除 " + m.name,
											onClick: () => deleteMedia(m.name),
											children: Icon("IconTrashOutline16", 12)
										})
									]
								})
							) })
						: null,
					customSelected && cfg.background.source
						? jsxs("div", { className: "dde-row", children: [
								jsx("div", { className: "dde-row-label", children: "清除自定义背景" }),
								jsx("button", { type: "button", className: "dde-inline-btn", onClick: () => setBg({ kind: "preset", preset: "space", source: null }), children: "恢复预设" })
							] })
						: null,
					jsx("div", { className: "dde-group-title", children: "形态" }),
					jsxs("div", { className: "dde-grid", children: surfaceCards }),
					jsx("div", { className: "dde-group-title", children: "效果" }),
					jsxs("div", { className: "dde-row", children: [
						jsxs("div", { className: "dde-row-label", children: ["背景压暗", jsx("small", { children: "提升前景可读性" })] }),
						jsx("input", {
							type: "range",
							className: "dde-range",
							min: "0.15",
							max: "0.85",
							step: "0.05",
							value: cfg.background.dim,
							onChange: (e) => setBg({ dim: Number(e.target.value) }),
							"aria-label": "背景压暗"
						})
					] }),
					jsxs("div", { className: "dde-row", children: [
						jsxs("div", { className: "dde-row-label", children: ["背景动效", jsx("small", { children: "渐变流动与图片缓慢推移（尊重系统减弱动态设置）" })] }),
						jsx(Switch, { checked: cfg.background.motion, onChange: (v) => setBg({ motion: v }), label: "背景动效" })
					] }),
					cfg.surface === "glass"
						? jsxs("div", { className: "dde-row", children: [
								jsxs("div", { className: "dde-row-label", children: ["玻璃光斑", jsx("small", { children: "光标经过时光线跟随" })] }),
								jsx(Switch, { checked: cfg.effects.sheen, onChange: (v) => setEffect("sheen", v), label: "玻璃光斑" })
							] })
						: null,
					cfg.surface === "glass"
						? jsxs("div", { className: "dde-row", children: [
								jsxs("div", { className: "dde-row-label", children: ["折射强度", jsx("small", { children: "液态玻璃的模糊强度" })] }),
								jsx("input", {
									type: "range",
									className: "dde-range",
									min: "0.3",
									max: "1",
									step: "0.05",
									value: cfg.effects.glassIntensity,
									onChange: (e) => setEffect("glassIntensity", Number(e.target.value)),
									"aria-label": "折射强度"
								})
							] })
						: null
				]
			});
		}

		// ================= 技能区块 =================
		const SKILL_GUIDE =
			"1. 创建目录  ~/.agents/skills/<技能名>/ \n2. 在目录中写入 SKILL.md，开头用 frontmatter 声明 name 与 description\n3. 回到本页刷新即可看到新技能";

		function SkillsSection({ status, refresh }) {
			const [copied, setCopied] = useState(false);
			const skills = status ? status.skills : [];
			const copyGuide = () => {
				if (typeof navigator !== "undefined" && navigator.clipboard) {
					navigator.clipboard.writeText(SKILL_GUIDE).then(() => {
						setCopied(true);
						setTimeout(() => setCopied(false), 1600);
					}, () => {});
				}
			};
			const list = skills.length
				? skills.map((s) =>
						jsxs("div", {
							className: "dde-skill-item",
							key: s.path,
							children: [
								jsx("span", { className: "dde-skill-name", children: s.name }),
								s.description ? jsx("span", { className: "dde-skill-desc", children: s.description }) : null,
								jsx("span", { className: "dde-skill-path", children: s.path })
							]
						})
					)
				: jsx("div", {
						className: "dde-empty",
						children: "本机还没有可用的技能。技能放在 ~/.agents/skills/<技能名>/SKILL.md，创建后刷新即可显示。"
					});
			return jsxs("div", {
				children: [
					jsxs("div", { className: "dde-row", children: [
						jsxs("div", { className: "dde-row-label", children: ["已安装技能", jsx("small", { children: "扫描 ~/.agents/skills 与 $DSH_HOME/.agent-presets" })] }),
						jsx("button", {
							type: "button",
							className: "dde-inline-btn",
							onClick: refresh,
							children: [Icon("IconRefreshOutline16", 13), "刷新"]
						})
					] }),
					jsxs("div", { className: "dde-skill-list", children: list }),
					jsxs("div", { className: "dde-guide", children: [
						jsx("span", { className: "dde-group-title", style: { margin: 0, display: "inline-block", marginRight: 8 }, children: "如何添加技能" }),
						jsx("button", { type: "button", className: "dde-inline-btn", onClick: copyGuide, children: [Icon(copied ? "IconCheckOutline16" : "IconCopyOutline16", 13), copied ? "已复制" : "复制指引"] }),
						jsxs("div", { style: { marginTop: 6 }, children: [
							jsx("code", { children: "~/.agents/skills/<技能名>/SKILL.md" }),
							"  目录结构 + frontmatter（name / description），详见 README 或系统提示中的技能规范"
						] })
					] })
				]
			});
		}

		// ================= 插件市场区块 =================
		function MarketSection({ status, refresh }) {
			const [spec, setSpec] = useState("");
			const [busy, setBusy] = useState(false);
			const plugins = status ? status.plugins : [];
			const install = status && status.install ? status.install : { state: "idle", message: "" };
			const installedNames = new Set(plugins.map((p) => p.name));
			const requestInstall = (s) => {
				const target = String(s || "").trim();
				if (!target || busy) return;
				setBusy(true);
				fetch("/desktop-ext/install", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ spec: target }),
				})
					.then(() => refresh())
					.catch(() => {})
					.finally(() => setTimeout(() => setBusy(false), 800));
			};
			const items = MARKET.map((m) => {
				const installed = installedNames.has(m.name) || installedNames.has(m.spec);
				return jsx(
					"div",
					{
						className: "dde-market-item",
						key: m.spec,
						children: jsxs("div", {
							style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, width: "100%" },
							children: [
								jsxs("div", { className: "dde-market-meta", children: [
									jsxs("span", { className: "dde-market-name", children: [
										m.name,
										installed ? jsx("span", { className: "dde-chip dde-installed", children: "已安装" }) : null
									] }),
									jsx("div", { className: "dde-market-desc", children: m.description }),
									m.note ? jsx("div", { className: "dde-market-note", children: m.note }) : null
								] }),
								jsx("button", {
									type: "button",
									className: "dde-primary-btn",
									disabled: installed || busy || install.state === "running",
									onClick: () => requestInstall(m.spec),
									children: [Icon("IconPlusOutline16", 13), installed ? "已安装" : "安装"]
								})
							]
						})
					}
				);
			});
			const msgClass =
				install.state === "done" ? "dde-msg dde-ok" : install.state === "failed" ? "dde-msg dde-err" : "dde-msg";
			return jsxs("div", {
				children: [
					jsx("p", { className: "dde-hint", children: "安装通过官方 dsh plugin 机制写入 web profile（bundle 层），安装后重启应用生效。已安装列表同步自 profile 的 bundle 清单。" }),
					jsxs("div", { children: items }),
					jsx("div", { className: "dde-group-title", children: "手动安装" }),
					jsxs("div", { className: "dde-install-row", children: [
						jsx("input", {
							className: "dde-install-input",
							placeholder: "npm 包名 / github:owner/repo / 本地路径",
							value: spec,
							onChange: (e) => setSpec(e.target.value),
							onKeyDown: (e) => {
								if (e.key === "Enter") requestInstall(spec);
							}
						}),
						jsx("button", {
							type: "button",
							className: "dde-primary-btn",
							disabled: !spec.trim() || busy || install.state === "running",
							onClick: () => requestInstall(spec),
							children: [Icon("IconRightUpOutline16", 13), "安装"]
						})
					] }),
					install.message ? jsx("div", { className: msgClass, children: install.message }) : null
				]
			});
		}

		// ================= 顶栏（无边框窗口：左上图标 + 右上自绘窗口控制，不覆盖侧边栏） =================
		// 仅在桌面壳环境（window.desktopShell 由 preload 提供）下创建。
		// 侧边栏保持官方原样：顶栏 left 动态跟随侧边栏宽度，主内容区单独避让。
		const WHALE_SVG =
			'<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" xmlns="http://www.w3.org/2000/svg"><path d="M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z"/></svg>';

		function createTitlebar() {
			if (typeof window === "undefined" || !window.desktopShell) return null;

			// 布局：深度查找侧边栏（左列窄栏），以其父级为 frame；
			// 顶栏从侧边栏右侧开始；找不到时回退全宽（顶栏 left 0）。
			// 注意：插件激活时官方 React 树可能尚未挂载，需轮询等待。
			let side = null;
			let main = null;
			let ro = null;
			let domObserver = null;
			let initTimer = null;
			let moTimer = 0;

			const findLayout = () => {
				const all = [...document.querySelectorAll("body div")];
				const nextSide = all.find((el) => {
					if (el.offsetHeight < 200) return false;
					const r = el.getBoundingClientRect();
					return r.left < 140 && r.width >= 40 && r.width < 420;
				});
				if (!nextSide) return { side: null, main: null };
				const frame = nextSide.parentElement;
				let nextMain = null;
				if (frame) {
					nextMain = [...frame.children].find(
						(el) => el !== nextSide && el.offsetHeight > 80 && el.getBoundingClientRect().width > 520
					);
				}
				return { side: nextSide, main: nextMain };
			};

			let measureRaf = 0;
			const measure = () => {
				if (measureRaf) return;
				measureRaf = requestAnimationFrame(() => {
					measureRaf = 0;
					const { side: nextSide, main: nextMain } = findLayout();
					if (nextSide) {
						side = nextSide;
						document.documentElement.style.setProperty("--dde-sidebar-w", Math.round(side.getBoundingClientRect().width) + "px");
					} else {
						document.documentElement.style.removeProperty("--dde-sidebar-w");
					}
					if (nextMain) {
						if (main && main !== nextMain) main.removeAttribute("data-dde-main");
						main = nextMain;
						main.setAttribute("data-dde-main", "");
					} else if (main) {
						main.removeAttribute("data-dde-main");
						main = null;
					}
				});
			};

			const tryInit = () => {
				const { side: found } = findLayout();
				if (!found) {
					initTimer = setTimeout(tryInit, 300);
					return;
				}
				measure();
				ro = new ResizeObserver(measure);
				ro.observe(document.body);
				// 侧边栏折叠/展开、React 重渲染导致布局变化时重新测量。
				// 官方 SPA 的消息流/滚动会频繁变更 DOM：debounce 到 150ms，
				// 避免每次变化都触发全量遍历 + getBoundingClientRect（强制 reflow）
				domObserver = new MutationObserver(() => {
					if (moTimer) return;
					moTimer = setTimeout(() => {
						moTimer = 0;
						measure();
					}, 150);
				});
				domObserver.observe(document.body, { childList: true, subtree: true, attributes: false });
			};
			tryInit();

			const bar = document.createElement("div");
			bar.className = "dde-titlebar";

			const logo = document.createElement("span");
			logo.className = "dde-titlebar-logo";
			logo.innerHTML = WHALE_SVG;

			// 自绘窗口控制（无边框窗口）：最小化 / 最大化(还原) / 关闭
			const winBtns = document.createElement("div");
			winBtns.className = "dde-winbtns";

			const MIN_SVG = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.1"><line x1="1.5" y1="6" x2="10.5" y2="6"/></svg>';
			const MAX_SVG = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.1"><rect x="1.6" y="1.6" width="8.8" height="8.8" rx="1"/></svg>';
			const RESTORE_SVG = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.1"><rect x="1.4" y="3.4" width="7.2" height="7.2" rx="1"/><path d="M3.4 3.4v-1.2a1 1 0 0 1 1-1h5.2a1 1 0 0 1 1 1v5.2a1 1 0 0 1-1 1h-1.2"/></svg>';
			const CLOSE_SVG = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.1"><line x1="2" y1="2" x2="10" y2="10"/><line x1="10" y1="2" x2="2" y2="10"/></svg>';

			const makeWinBtn = (svg, label, cls, fn) => {
				const b = document.createElement("button");
				b.type = "button";
				b.className = "dde-winbtn" + (cls ? " " + cls : "");
				b.setAttribute("aria-label", label);
				b.innerHTML = svg;
				b.addEventListener("click", fn);
				winBtns.appendChild(b);
				return b;
			};
			const btnMin = makeWinBtn(MIN_SVG, "minimize", "", () => window.desktopShell.minimize());
			const btnMax = makeWinBtn(MAX_SVG, "maximize", "", () => window.desktopShell.toggleMaximize());
			const btnClose = makeWinBtn(CLOSE_SVG, "close", "dde-close", () => window.desktopShell.close());

			// 最大化状态轮询（还原图标）
			let maxTimer = null;
			const syncMax = () => {
				window.desktopShell.isMaximized().then((maxed) => {
					btnMax.innerHTML = maxed ? RESTORE_SVG : MAX_SVG;
					btnMax.setAttribute("aria-label", maxed ? "restore" : "maximize");
				}).catch(() => {});
			};
			maxTimer = setInterval(syncMax, 1200);
			syncMax();

			bar.append(logo, winBtns);
			document.body.appendChild(bar);
			document.documentElement.dataset.ddeTitlebar = "on";

			return {
				dispose() {
					if (measureRaf) cancelAnimationFrame(measureRaf);
					if (maxTimer) clearInterval(maxTimer);
					if (initTimer) clearTimeout(initTimer);
					if (moTimer) clearTimeout(moTimer);
					if (ro) ro.disconnect();
					if (domObserver) domObserver.disconnect();
					bar.remove();
					if (main) main.removeAttribute("data-dde-main");
					delete document.documentElement.dataset.ddeTitlebar;
					document.documentElement.style.removeProperty("--dde-sidebar-w");
				},
			};
		}

		// ================= 插件入口 =================
		const inject = ["slots", "connection", "remote", "theme"];

		function apply(ctx) {
			// 注册形态为官方主题（官方外观选择器自动列出）
			for (const surface of SURFACES) {
				try {
					ctx.theme.register({
						id: surface.id,
						colorScheme: "dark",
						tokens: surface.tokens
					});
				} catch (err) {
					console.warn(`[dsh-desktop-ext] 形态注册失败 ${surface.id}: ${err.message}`);
				}
			}

			// 背景/形态/效果 DOM 层 + 顶栏
			const fallbackRef = { current: null };
			const dom = createAppearanceDom(ctx, fallbackRef);
			const titlebar = createTitlebar();

			const applyAndNotify = (next) => {
				currentCfg = normalizeConfig(next);
				saveConfig(currentCfg);
				dom.applyConfig(currentCfg);
				for (const fn of cfgListeners) fn(currentCfg);
			};
			fallbackRef.current = applyAndNotify;

			// 先以本地缓存/默认立即生效（避免闪烁），再合并宿主持久配置：
			// 宿主与本地各带 savedAt，取较新者（防止退出前未落盘的本地改动被旧配置覆盖）
			dom.applyConfig(currentCfg);
			void loadHostConfig().then((hostCfg) => {
				const local = readConfig();
				const localAt = typeof local.savedAt === "number" ? local.savedAt : 0;
				if (hostCfg && hostCfg.surface && hostCfg.background) {
					const hostAt = typeof hostCfg.savedAt === "number" ? hostCfg.savedAt : 0;
					if (hostAt >= localAt) {
						applyAndNotify(hostCfg);
					} else {
						applyAndNotify(local); // 本地更新（退出前保存），写回宿主
					}
				} else if (localStorage.getItem(CONFIG_KEY)) {
					applyAndNotify(local); // 首次迁移：本地缓存写入宿主
				}
			});

			// 官方选择器切换形态时同步
			ctx.on("theme/change", (snapshot) => {
				if (snapshot && SURFACES.some((s) => s.id === snapshot.preference)) {
					applyAndNotify({ ...currentCfg, surface: snapshot.preference });
				}
			});

			// 注入设置区块
			function AppearanceSectionView() {
				const [, force] = useState(0);
				useEffect(() => onCfg(() => force((v) => v + 1)), []);
				const [status, refreshStatus] = useStatus();
				const media = status ? status.media : [];
				const deleteMedia = (name) => {
					fetch("/desktop-ext/media/delete?name=" + encodeURIComponent(name), { method: "POST" })
						.then(() => refreshStatus())
						.catch(() => {});
				};
				return jsx(AppearanceSection, {
					cfg: currentCfg || JSON.parse(JSON.stringify(DEFAULT_CONFIG)),
					setCfg: applyAndNotify,
					media,
					deleteMedia,
				});
			}
			function SkillsSectionView() {
				const [status, refresh] = useStatus();
				return jsx(SkillsSection, { status, refresh });
			}
			function MarketSectionView() {
				const [status, refresh] = useStatus();
				return jsx(MarketSection, { status, refresh });
			}

			ctx.slots.inject("settings.section", () =>
				ctx.slots.register(
					{
						name: "settings.section",
						id: "desktop-appearance",
						order: 20,
						label: () => "外观"
					},
					AppearanceSectionView
				)
			);
			ctx.slots.inject("settings.section", () =>
				ctx.slots.register(
					{
						name: "settings.section",
						id: "desktop-skills",
						order: 30,
						label: () => "技能"
					},
					SkillsSectionView
				)
			);
			ctx.slots.inject("settings.section", () =>
				ctx.slots.register(
					{
						name: "settings.section",
						id: "desktop-market",
						order: 40,
						label: () => "插件市场"
					},
					MarketSectionView
				)
			);

			ctx.effect(() => () => {
				cfgListeners.clear();
				if (titlebar) titlebar.dispose();
				dom.dispose();
			});
		}

		exports.inject = inject;
		exports.apply = apply;
		return module.exports;
	}
});
