(() => {
  "use strict";

  const DEFAULT_APP_URL = "https://monado-bastaa.github.io/kcompiler/";
  const STORAGE_KEY = "kcompiler_ext_settings_v1";
  const UPDATE_STATE_KEY = "kcompiler_ext_update_v1";

  const frame = document.getElementById("kcAppFrame");
  const overlay = document.getElementById("kcLoadingOverlay");
  const loadingText = document.getElementById("kcLoadingText");
  const errorActions = document.getElementById("kcErrorActions");
  const errorDetail = document.getElementById("kcErrorDetail");
  const retryBtn = document.getElementById("kcRetryBtn");
  const openTabLink = document.getElementById("kcOpenTabLink");

  let appOrigin = new URL(DEFAULT_APP_URL).origin;
  let currentBaseUrl = DEFAULT_APP_URL;
  let currentAppBuild = "";
  let appReady = false;
  let frameLoaded = false;
  let loadTimer = null;
  let pingTimer = null;
  let pingDelayTimer = null;
  const pendingToApp = [];

  function normalizeAppUrl(raw) {
    try {
      const u = new URL(String(raw || DEFAULT_APP_URL).trim());
      if (u.protocol !== "https:" && u.protocol !== "http:") {
        return DEFAULT_APP_URL;
      }
      u.hash = "";
      return u.toString();
    } catch {
      return DEFAULT_APP_URL;
    }
  }

  function buildEmbedUrl(baseUrl, appBuild) {
    const u = new URL(baseUrl);
    u.searchParams.set("ext", "1");
    u.searchParams.set("v", appBuild || String(Math.floor(Date.now() / 600000)));
    return u.toString();
  }

  function postToParent(msg) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(msg, "*");
      }
    } catch {}
  }

  function postToApp(msg) {
    if (!frameLoaded && !appReady) return;
    try {
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage(msg, appOrigin);
      }
    } catch {}
  }

  function flushPending() {
    while (pendingToApp.length > 0 && appReady) {
      const msg = pendingToApp.shift();
      postToApp(msg);
    }
  }

  function showLoading() {
    overlay.classList.remove("hidden", "error");
    loadingText.textContent = "KCompiler - Super fast を読み込み中...";
    errorActions.hidden = true;
  }

  function showError(detail) {
    overlay.classList.remove("hidden");
    overlay.classList.add("error");
    loadingText.textContent = "読み込みがタイムアウトしました";
    errorDetail.textContent = detail || "ネットワーク接続またはオプション画面の URL 設定を確認してください。";
    errorActions.hidden = false;
  }

  function hideOverlay() {
    clearTimeout(loadTimer);
    clearInterval(pingTimer);
    clearTimeout(pingDelayTimer);
    overlay.classList.add("hidden");
    overlay.classList.remove("error");
  }

  function startFrame(baseUrl, appBuild) {
    currentBaseUrl = normalizeAppUrl(baseUrl);
    if (typeof appBuild === "string" && appBuild) {
      currentAppBuild = appBuild;
    }
    appOrigin = new URL(currentBaseUrl).origin;
    if (openTabLink) openTabLink.href = currentBaseUrl;
    frameLoaded = false;
    appReady = false;
    showLoading();
    clearTimeout(loadTimer);
    clearInterval(pingTimer);
    clearTimeout(pingDelayTimer);

    const embedUrl = buildEmbedUrl(currentBaseUrl, currentAppBuild);
    frame.src = embedUrl;

    loadTimer = setTimeout(() => {
      if (!appReady) {
        showError(`接続先: ${currentBaseUrl}`);
      }
    }, 10000);
  }

  frame.addEventListener("load", () => {
    frameLoaded = true;
    if (appReady) return;
    clearTimeout(pingDelayTimer);
    clearInterval(pingTimer);
    pingDelayTimer = setTimeout(() => {
      if (appReady || !frameLoaded) return;
      postToApp({ type: "kcompiler:ext:ping" });
      let tries = 0;
      pingTimer = setInterval(() => {
        if (appReady || !frameLoaded || tries >= 12) {
          clearInterval(pingTimer);
          return;
        }
        tries++;
        postToApp({ type: "kcompiler:ext:ping" });
      }, 450);
    }, 250);
  });

  if (retryBtn) {
    retryBtn.addEventListener("click", () => startFrame(currentBaseUrl));
  }

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;

    // Messages from embedded KCompiler app -> relay up to content.js
    if (frame.contentWindow && event.source === frame.contentWindow && event.origin === appOrigin) {
      if (msg.type === "kcompiler:ext:ready") {
        frameLoaded = true;
        appReady = true;
        hideOverlay();
        flushPending();
      }
      if (msg.type.startsWith("kcompiler:ext:")) {
        postToParent(msg);
      }
      return;
    }

    // Messages from parent content.js -> relay down to embedded KCompiler app
    if (event.source === window.parent && window.parent !== window) {
      if (msg.type === "kcompiler:ext:reload") {
        startFrame(msg.appUrl || currentBaseUrl);
        return;
      }
      if (msg.type === "kcompiler:ext:ping") {
        if (appReady) {
          postToParent({ type: "kcompiler:ext:ready", version: 1 });
        } else if (frameLoaded) {
          postToApp({ type: "kcompiler:ext:ping" });
        }
        return;
      }
      if (msg.type.startsWith("kcompiler:ext:")) {
        if (appReady) {
          postToApp(msg);
        } else {
          if (msg.type === "kcompiler:ext:importSamples") {
            const idx = pendingToApp.findIndex((m) => m.type === "kcompiler:ext:importSamples");
            if (idx >= 0) pendingToApp.splice(idx, 1);
          }
          pendingToApp.push(msg);
        }
      }
    }
  });

  // Boot: announce dockLoaded to parent, then read configured appUrl from chrome.storage.local
  function boot() {
    postToParent({ type: "kcompiler:ext:dockLoaded", version: 1 });
    const params = new URLSearchParams(window.location.search || "");
    const paramUrl = params.get("appUrl");
    if (paramUrl) {
      startFrame(paramUrl);
      return;
    }
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get([STORAGE_KEY, UPDATE_STATE_KEY], (data) => {
        const saved = data && data[STORAGE_KEY];
        const updateState = data && data[UPDATE_STATE_KEY];
        const url = (saved && saved.appUrl) ? saved.appUrl : DEFAULT_APP_URL;
        const appBuild = (updateState && updateState.appBuild) ? String(updateState.appBuild) : "";
        startFrame(url, appBuild);
      });
    } else {
      startFrame(DEFAULT_APP_URL);
    }
  }

  boot();
})();
