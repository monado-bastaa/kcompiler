(() => {
  "use strict";

  if (window.__KCOMPILER_EXT_LOADED__) return;
  window.__KCOMPILER_EXT_LOADED__ = true;

  const HOST_ID = "kcompiler-ext-host";
  const STORAGE_KEY = "kcompiler_ext_settings_v1";
  const OPEN_ORIGIN_KEY = "kcompiler_ext_open_origin_v1";
  const DEFAULT_APP_URL = "https://monado-bastaa.github.io/kcompiler/";

  const DEFAULTS = {
    side: "right",
    layoutMode: "split",
    widthPct: 50,
    autoExtract: true,
    keepOpen: false,
    appUrl: DEFAULT_APP_URL
  };

  let settings = { ...DEFAULTS };
  let isOpen = false;
  let dockFrameLoaded = false;
  let dockReady = false;
  const pendingToDock = [];
  let lastAutoImportKey = "";
  let hostEl = null;
  let shadowRoot = null;
  let ui = null;
  let savedHtmlStyles = null;
  let spaObserver = null;
  let spaTimer = null;
  let lastHref = location.href;
  let hrefPollTimer = null;

  const getDockOrigin = () => {
    try {
      const url = chrome.runtime.getURL("dock.html");
      return new URL(url).origin;
    } catch {
      return "";
    }
  };

  function loadSettings() {
    return new Promise((resolve) => {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get([STORAGE_KEY, OPEN_ORIGIN_KEY], (data) => {
          const saved = (data && data[STORAGE_KEY]) || {};
          settings = { ...DEFAULTS, ...saved };
          resolve({ settings, openOrigin: data ? data[OPEN_ORIGIN_KEY] : "" });
        });
      } else {
        resolve({ settings: { ...settings }, openOrigin: "" });
      }
    });
  }

  function saveSettings(partial) {
    settings = { ...settings, ...partial };
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ [STORAGE_KEY]: settings });
    }
  }

  function saveOpenOrigin(origin) {
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ [OPEN_ORIGIN_KEY]: origin || "" });
    }
  }

  function clampWidth(px) {
    const vw = Math.max(480, window.innerWidth || 1280);
    const minW = Math.min(340, Math.floor(vw * 0.45));
    const maxW = Math.floor(vw * 0.82);
    return Math.max(minW, Math.min(maxW, Math.round(px)));
  }

  function getActiveWidthPx() {
    if (typeof settings.widthPx === "number" && Number.isFinite(settings.widthPx) && settings.widthPx > 0) {
      return clampWidth(settings.widthPx);
    }
    const pct = Math.max(30, Math.min(75, Number(settings.widthPct) || 50));
    return clampWidth((window.innerWidth || 1280) * (pct / 100));
  }

  function captureHtmlStyles() {
    if (savedHtmlStyles) return;
    const s = document.documentElement.style;
    savedHtmlStyles = {
      marginLeft: s.marginLeft,
      marginRight: s.marginRight,
      width: s.width,
      maxWidth: s.maxWidth,
      boxSizing: s.boxSizing
    };
  }

  function restoreHtmlStyles() {
    if (!savedHtmlStyles) return;
    const s = document.documentElement.style;
    s.marginLeft = savedHtmlStyles.marginLeft;
    s.marginRight = savedHtmlStyles.marginRight;
    s.width = savedHtmlStyles.width;
    s.maxWidth = savedHtmlStyles.maxWidth;
    s.boxSizing = savedHtmlStyles.boxSizing;
    savedHtmlStyles = null;
  }

  function applyLayout() {
    if (!hostEl || !ui) return;
    const w = getActiveWidthPx();
    const isLeft = settings.side === "left";
    const isSplit = settings.layoutMode !== "overlay";

    hostEl.dataset.side = isLeft ? "left" : "right";
    hostEl.dataset.layout = isSplit ? "split" : "overlay";
    hostEl.dataset.open = isOpen ? "1" : "0";

    ui.panel.style.width = `${w}px`;
    ui.panel.classList.toggle("side-left", isLeft);
    ui.panel.classList.toggle("side-right", !isLeft);
    ui.panel.classList.toggle("open", isOpen);

    ui.btnLeft.classList.toggle("active", isLeft);
    ui.btnRight.classList.toggle("active", !isLeft);
    ui.btnLeft.setAttribute("aria-pressed", isLeft ? "true" : "false");
    ui.btnRight.setAttribute("aria-pressed", !isLeft ? "true" : "false");

    ui.btnSplit.classList.toggle("active", isSplit);
    ui.btnOverlay.classList.toggle("active", !isSplit);
    ui.btnSplit.setAttribute("aria-pressed", isSplit ? "true" : "false");
    ui.btnOverlay.setAttribute("aria-pressed", !isSplit ? "true" : "false");

    if (isOpen && isSplit) {
      captureHtmlStyles();
      const s = document.documentElement.style;
      s.boxSizing = "border-box";
      s.marginLeft = isLeft ? `${w}px` : "0px";
      s.marginRight = isLeft ? "0px" : `${w}px`;
      s.width = `calc(100% - ${w}px)`;
      s.maxWidth = `calc(100% - ${w}px)`;
    } else {
      restoreHtmlStyles();
    }
  }

  function setStatus(text, tone = "idle") {
    if (!ui || !ui.statusBadge) return;
    ui.statusBadge.textContent = text;
    ui.statusBadge.dataset.tone = tone;
  }

  function buildStyles() {
    return `
      :host {
        all: initial;
        position: fixed;
        top: 0;
        left: 0;
        width: 0;
        height: 0;
        z-index: 2147483646;
        pointer-events: none;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif;
      }
      *, *::before, *::after { box-sizing: border-box; }
      .kc-panel {
        position: fixed;
        top: 0;
        bottom: 0;
        display: none;
        flex-direction: column;
        background: #040907;
        color: #ecfff6;
        border: 0 solid rgba(3, 252, 169, 0.35);
        box-shadow: 0 0 28px rgba(0, 0, 0, 0.65);
        pointer-events: auto;
        z-index: 2147483646;
      }
      .kc-panel.open { display: flex; }
      .kc-panel.side-right { right: 0; left: auto; border-left-width: 1px; }
      .kc-panel.side-left { left: 0; right: auto; border-right-width: 1px; }

      .kc-resizer {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 7px;
        cursor: col-resize;
        z-index: 5;
        background: transparent;
        transition: background 0.14s ease;
      }
      .kc-panel.side-right .kc-resizer { left: -3px; }
      .kc-panel.side-left .kc-resizer { right: -3px; }
      .kc-resizer:hover,
      .kc-panel.resizing .kc-resizer {
        background: rgba(3, 252, 169, 0.55);
      }

      .kc-header {
        height: 36px;
        min-height: 36px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 0 8px 0 10px;
        background: linear-gradient(180deg, #0b1812 0%, #050d09 100%);
        border-bottom: 1px solid rgba(3, 252, 169, 0.25);
        user-select: none;
        overflow: hidden;
      }
      .kc-brand-wrap {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        flex: 0 1 auto;
      }
      .kc-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #03fca9;
        box-shadow: 0 0 8px rgba(3, 252, 169, 0.8);
        flex-shrink: 0;
      }
      .kc-title {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.01em;
        color: #ecfff6;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .kc-controls {
        display: flex;
        align-items: center;
        gap: 5px;
        flex: 0 0 auto;
      }
      .kc-status {
        font-size: 10.5px;
        font-weight: 600;
        padding: 2px 7px;
        border-radius: 999px;
        border: 1px solid rgba(112, 240, 186, 0.28);
        background: rgba(16, 42, 30, 0.85);
        color: #a8f5d5;
        white-space: nowrap;
        max-width: 145px;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .kc-status[data-tone="ok"] {
        border-color: rgba(3, 252, 169, 0.55);
        background: rgba(3, 252, 169, 0.14);
        color: #7dffd0;
      }
      .kc-status[data-tone="warn"] {
        border-color: rgba(245, 158, 11, 0.5);
        background: rgba(245, 158, 11, 0.14);
        color: #fcd34d;
      }
      .kc-btn {
        height: 24px;
        padding: 0 7px;
        border-radius: 5px;
        border: 1px solid rgba(112, 240, 186, 0.24);
        background: rgba(10, 22, 16, 0.9);
        color: #e6fff4;
        font-size: 11px;
        font-weight: 600;
        line-height: 1;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        white-space: nowrap;
      }
      .kc-btn:hover {
        border-color: #03fca9;
        background: rgba(3, 252, 169, 0.14);
      }
      .kc-btn.active {
        background: #049c68;
        border-color: #03fca9;
        color: #ffffff;
      }
      .kc-btn-close {
        width: 24px;
        padding: 0;
        color: #c8e6d8;
      }
      .kc-btn-close:hover {
        background: rgba(239, 68, 68, 0.22);
        border-color: rgba(239, 68, 68, 0.65);
        color: #fee2e2;
      }
      .kc-seg {
        display: inline-flex;
        border-radius: 6px;
        overflow: hidden;
        border: 1px solid rgba(112, 240, 186, 0.24);
      }
      .kc-seg .kc-btn {
        border: 0;
        border-radius: 0;
        height: 22px;
      }
      .kc-seg .kc-btn + .kc-btn {
        border-left: 1px solid rgba(112, 240, 186, 0.22);
      }
      .kc-body {
        position: relative;
        flex: 1 1 auto;
        min-height: 0;
        background: #000000;
      }
      .kc-iframe {
        display: block;
        width: 100%;
        height: 100%;
        border: 0;
        background: #000000;
      }
      .kc-drag-shield {
        display: none;
        position: absolute;
        inset: 0;
        z-index: 4;
        cursor: col-resize;
        background: transparent;
      }
      .kc-panel.resizing .kc-drag-shield {
        display: block;
      }
      @media (max-width: 560px) {
        .kc-status { display: none; }
      }
    `;
  }

  function ensureHost() {
    if (hostEl && document.documentElement.contains(hostEl)) return;

    dockFrameLoaded = false;
    dockReady = false;
    pendingToDock.length = 0;

    hostEl = document.createElement("div");
    hostEl.id = HOST_ID;
    shadowRoot = hostEl.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = buildStyles();

    const panel = document.createElement("aside");
    panel.className = "kc-panel";
    panel.setAttribute("aria-label", "KCompiler - Super fast ドック");

    const resizer = document.createElement("div");
    resizer.className = "kc-resizer";
    resizer.title = "ドラッグで幅を調整（ダブルクリックで 50%）";

    const header = document.createElement("div");
    header.className = "kc-header";

    const brandWrap = document.createElement("div");
    brandWrap.className = "kc-brand-wrap";
    const dot = document.createElement("span");
    dot.className = "kc-dot";
    const title = document.createElement("span");
    title.className = "kc-title";
    title.textContent = "KCompiler - Super fast";
    brandWrap.appendChild(dot);
    brandWrap.appendChild(title);

    const controls = document.createElement("div");
    controls.className = "kc-controls";

    const statusBadge = document.createElement("span");
    statusBadge.className = "kc-status";
    statusBadge.id = "kcStatusBadge";
    statusBadge.dataset.tone = "idle";
    statusBadge.textContent = "待機中";

    const btnExtract = document.createElement("button");
    btnExtract.type = "button";
    btnExtract.className = "kc-btn";
    btnExtract.id = "kcExtractBtn";
    btnExtract.title = "このページの入出力例だけを再取得 (Alt+Shift+E)";
    btnExtract.textContent = "サンプル取得";

    const segSide = document.createElement("div");
    segSide.className = "kc-seg";
    const btnLeft = document.createElement("button");
    btnLeft.type = "button";
    btnLeft.className = "kc-btn";
    btnLeft.id = "kcSideLeftBtn";
    btnLeft.title = "左側にドック表示 (Alt+Shift+D で切替)";
    btnLeft.textContent = "◧ 左";
    const btnRight = document.createElement("button");
    btnRight.type = "button";
    btnRight.className = "kc-btn";
    btnRight.id = "kcSideRightBtn";
    btnRight.title = "右側にドック表示 (Alt+Shift+D で切替)";
    btnRight.textContent = "◨ 右";
    segSide.appendChild(btnLeft);
    segSide.appendChild(btnRight);

    const segLayout = document.createElement("div");
    segLayout.className = "kc-seg";
    const btnSplit = document.createElement("button");
    btnSplit.type = "button";
    btnSplit.className = "kc-btn";
    btnSplit.id = "kcLayoutSplitBtn";
    btnSplit.title = "ページ幅を縮めて横並びに分割表示";
    btnSplit.textContent = "分割";
    const btnOverlay = document.createElement("button");
    btnOverlay.type = "button";
    btnOverlay.className = "kc-btn";
    btnOverlay.id = "kcLayoutOverlayBtn";
    btnOverlay.title = "ページの上に重ねて表示";
    btnOverlay.textContent = "重ね";
    segLayout.appendChild(btnSplit);
    segLayout.appendChild(btnOverlay);

    const btnHalf = document.createElement("button");
    btnHalf.type = "button";
    btnHalf.className = "kc-btn";
    btnHalf.id = "kcResetWidthBtn";
    btnHalf.title = "パネル幅を 50% に戻す";
    btnHalf.textContent = "50%";

    const btnClose = document.createElement("button");
    btnClose.type = "button";
    btnClose.className = "kc-btn kc-btn-close";
    btnClose.id = "kcCloseBtn";
    btnClose.title = "閉じる (Alt+Shift+K)";
    btnClose.textContent = "✕";

    controls.appendChild(statusBadge);
    controls.appendChild(btnExtract);
    controls.appendChild(segSide);
    controls.appendChild(segLayout);
    controls.appendChild(btnHalf);
    controls.appendChild(btnClose);

    header.appendChild(brandWrap);
    header.appendChild(controls);

    const body = document.createElement("div");
    body.className = "kc-body";
    const dragShield = document.createElement("div");
    dragShield.className = "kc-drag-shield";

    const iframe = document.createElement("iframe");
    iframe.className = "kc-iframe";
    iframe.allow = "clipboard-read; clipboard-write";
    iframe.title = "KCompiler - Super fast";
    iframe.src = chrome.runtime.getURL("dock.html");

    body.appendChild(dragShield);
    body.appendChild(iframe);

    panel.appendChild(resizer);
    panel.appendChild(header);
    panel.appendChild(body);

    shadowRoot.appendChild(style);
    shadowRoot.appendChild(panel);
    document.documentElement.appendChild(hostEl);

    ui = {
      panel,
      resizer,
      statusBadge,
      btnExtract,
      btnLeft,
      btnRight,
      btnSplit,
      btnOverlay,
      btnHalf,
      btnClose,
      iframe
    };

    // Controls
    btnExtract.addEventListener("click", () => extractAndSendSamples(true));
    btnLeft.addEventListener("click", () => setSide("left"));
    btnRight.addEventListener("click", () => setSide("right"));
    btnSplit.addEventListener("click", () => setLayoutMode("split"));
    btnOverlay.addEventListener("click", () => setLayoutMode("overlay"));
    btnHalf.addEventListener("click", () => {
      const w = clampWidth((window.innerWidth || 1280) * 0.5);
      saveSettings({ widthPx: w, widthPct: 50 });
      applyLayout();
    });
    btnClose.addEventListener("click", () => closeDock());

    // Drag resize
    let dragging = false;
    let startX = 0;
    let startW = 0;
    const onMove = (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const rawW = settings.side === "left" ? startW + dx : startW - dx;
      const w = clampWidth(rawW);
      settings.widthPx = w;
      applyLayout();
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      panel.classList.remove("resizing");
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("mouseup", onUp, true);
      saveSettings({ widthPx: settings.widthPx });
    };
    resizer.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragging = true;
      startX = e.clientX;
      startW = getActiveWidthPx();
      panel.classList.add("resizing");
      window.addEventListener("mousemove", onMove, true);
      window.addEventListener("mouseup", onUp, true);
    });
    resizer.addEventListener("dblclick", () => {
      const w = clampWidth((window.innerWidth || 1280) * 0.5);
      saveSettings({ widthPx: w, widthPct: 50 });
      applyLayout();
    });
  }

  function flushPendingToDock() {
    if (!dockFrameLoaded || !ui || !ui.iframe || !ui.iframe.contentWindow) return;
    while (pendingToDock.length > 0) {
      const queued = pendingToDock.shift();
      postToDock(queued);
    }
  }

  function postToDock(msg) {
    if (!ui || !ui.iframe || !ui.iframe.contentWindow) return;
    const dockOrigin = getDockOrigin();
    if (!dockOrigin) return;
    if (!dockFrameLoaded) {
      if (msg && msg.type === "kcompiler:ext:ping") return;
      if (msg && msg.type === "kcompiler:ext:importSamples") {
        const idx = pendingToDock.findIndex((m) => m && m.type === "kcompiler:ext:importSamples");
        if (idx >= 0) pendingToDock.splice(idx, 1);
      }
      pendingToDock.push(msg);
      return;
    }
    try {
      ui.iframe.contentWindow.postMessage(msg, dockOrigin);
    } catch {}
  }

  function extractAndSendSamples(force = false) {
    const ext = globalThis.KCompilerSampleExtractor;
    if (!ext || typeof ext.extractFromDocument !== "function") {
      setStatus("抽出器未読込", "warn");
      return;
    }
    const res = ext.extractFromDocument(document, location.href);
    if (!res.samples || res.samples.length === 0) {
      setStatus("入出力例なし", "idle");
      return;
    }
    const key = `${location.href}::${res.signature}`;
    if (!force && key === lastAutoImportKey) return;
    lastAutoImportKey = key;

    setStatus(`${res.samples.length}件取得済 (${res.source})`, "ok");
    postToDock({
      type: "kcompiler:ext:importSamples",
      samples: res.samples,
      source: res.source,
      url: location.href,
      silent: !force
    });
  }

  function startSpaWatchers() {
    stopSpaWatchers();
    lastHref = location.href;
    hrefPollTimer = setInterval(() => {
      if (!isOpen) return;
      if (location.href !== lastHref) {
        lastHref = location.href;
        lastAutoImportKey = "";
        if (settings.autoExtract !== false) {
          setTimeout(() => extractAndSendSamples(false), 500);
        }
      }
    }, 800);

    if (typeof MutationObserver === "function" && document.body) {
      spaObserver = new MutationObserver((mutations) => {
        if (!isOpen || settings.autoExtract === false) return;
        const meaningful = mutations.some((m) => m.target && m.target.id !== HOST_ID);
        if (!meaningful) return;
        clearTimeout(spaTimer);
        spaTimer = setTimeout(() => {
          extractAndSendSamples(false);
        }, 700);
      });
      spaObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  function stopSpaWatchers() {
    clearInterval(hrefPollTimer);
    hrefPollTimer = null;
    clearTimeout(spaTimer);
    spaTimer = null;
    if (spaObserver) {
      spaObserver.disconnect();
      spaObserver = null;
    }
  }

  async function openDock(overrideSide = null) {
    await loadSettings();
    if (overrideSide === "left" || overrideSide === "right") {
      saveSettings({ side: overrideSide });
    }
    ensureHost();
    isOpen = true;
    applyLayout();
    saveOpenOrigin(location.origin);
    startSpaWatchers();

    if (dockReady) {
      if (settings.autoExtract !== false) extractAndSendSamples(false);
    } else {
      setStatus("読込中...", "idle");
      postToDock({ type: "kcompiler:ext:ping" });
    }
  }

  function closeDock() {
    isOpen = false;
    stopSpaWatchers();
    applyLayout();
    saveOpenOrigin("");
  }

  function setSide(side) {
    const next = side === "left" ? "left" : "right";
    saveSettings({ side: next });
    applyLayout();
  }

  function setLayoutMode(mode) {
    const next = mode === "overlay" ? "overlay" : "split";
    saveSettings({ layoutMode: next });
    applyLayout();
  }

  window.addEventListener("resize", () => {
    if (isOpen) applyLayout();
  });

  window.addEventListener("message", (event) => {
    if (!ui || !ui.iframe || event.source !== ui.iframe.contentWindow) return;
    const dockOrigin = getDockOrigin();
    if (dockOrigin && event.origin !== dockOrigin) return;
    const msg = event.data;
    if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;

    if (!dockFrameLoaded) {
      dockFrameLoaded = true;
      flushPendingToDock();
    }
    if (msg.type === "kcompiler:ext:dockLoaded") {
      if (isOpen && !dockReady) {
        postToDock({ type: "kcompiler:ext:ping" });
      }
      return;
    }

    if (msg.type === "kcompiler:ext:ready") {
      dockReady = true;
      setStatus("準備完了", "ok");
      if (isOpen && settings.autoExtract !== false) {
        extractAndSendSamples(false);
      }
      return;
    }
    if (msg.type === "kcompiler:ext:importSamplesAck") {
      const cnt = Number(msg.count) || 0;
      if (cnt > 0) {
        const src = msg.source ? ` (${msg.source})` : "";
        setStatus(`${cnt}件取込済${src}`, "ok");
      }
    }
  });

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "kc:toggle") {
        if (isOpen) closeDock();
        else openDock();
        sendResponse({ ok: true, open: isOpen });
        return true;
      }
      if (msg.type === "kc:openSide") {
        openDock(msg.side === "left" ? "left" : "right");
        sendResponse({ ok: true, side: msg.side });
        return true;
      }
      if (msg.type === "kc:flipSide") {
        const nextSide = settings.side === "left" ? "right" : "left";
        if (!isOpen) openDock(nextSide);
        else setSide(nextSide);
        sendResponse({ ok: true, side: nextSide });
        return true;
      }
      if (msg.type === "kc:extractNow") {
        if (!isOpen) {
          openDock().then(() => {
            if (dockReady) extractAndSendSamples(true);
            else lastAutoImportKey = "";
          });
        } else {
          extractAndSendSamples(true);
        }
        sendResponse({ ok: true });
        return true;
      }
      if (msg.type === "kc:settingsUpdated" && msg.settings) {
        const prevUrl = settings.appUrl;
        settings = { ...DEFAULTS, ...msg.settings };
        if (isOpen) applyLayout();
        if (ui && settings.appUrl && settings.appUrl !== prevUrl) {
          dockReady = false;
          postToDock({ type: "kcompiler:ext:reload", appUrl: settings.appUrl });
        }
        sendResponse({ ok: true });
        return true;
      }
    });
  }

  // Restore open dock across same-origin navigation when keepOpen is ON
  loadSettings().then(({ settings: cfg, openOrigin }) => {
    if (cfg.keepOpen && openOrigin && openOrigin === location.origin) {
      openDock();
    }
  });
})();
