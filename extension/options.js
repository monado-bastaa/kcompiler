(() => {
  "use strict";

  const STORAGE_KEY = "kcompiler_ext_settings_v1";
  const DEFAULT_APP_URL = "https://monado-bastaa.github.io/kcompiler/";
  const DEFAULTS = {
    side: "right",
    layoutMode: "split",
    widthPct: 50,
    autoExtract: true,
    keepOpen: false,
    appUrl: DEFAULT_APP_URL
  };

  const sideSelect = document.getElementById("sideSelect");
  const layoutModeSelect = document.getElementById("layoutModeSelect");
  const widthPctRange = document.getElementById("widthPctRange");
  const widthPctVal = document.getElementById("widthPctVal");
  const autoExtractChk = document.getElementById("autoExtractChk");
  const keepOpenChk = document.getElementById("keepOpenChk");
  const appUrlInput = document.getElementById("appUrlInput");
  const resetUrlBtn = document.getElementById("resetUrlBtn");
  const saveBtn = document.getElementById("saveBtn");
  const statusMsg = document.getElementById("statusMsg");
  const extVersionInfo = document.getElementById("extVersionInfo");
  const checkUpdateBtn = document.getElementById("checkUpdateBtn");
  const downloadUpdateBtn = document.getElementById("downloadUpdateBtn");
  const reloadExtBtn = document.getElementById("reloadExtBtn");
  const DEFAULT_ZIP_URL = "https://monado-bastaa.github.io/kcompiler/extension/kcompiler-extension.zip";
  let currentDownloadUrl = DEFAULT_ZIP_URL;

  function sanitizeUrl(raw) {
    try {
      const u = new URL(String(raw || DEFAULT_APP_URL).trim());
      if (u.protocol !== "https:" && u.protocol !== "http:") return DEFAULT_APP_URL;
      u.hash = "";
      return u.toString();
    } catch {
      return DEFAULT_APP_URL;
    }
  }

  function formatCheckedAt(ts) {
    if (!ts) return "未確認";
    try {
      return new Date(ts).toLocaleString("ja-JP");
    } catch {
      return "不明";
    }
  }

  function renderUpdateState(state) {
    if (!extVersionInfo) return;
    const manifestVer = (chrome.runtime && chrome.runtime.getManifest) ? chrome.runtime.getManifest().version : "1.1.0";
    if (!state) {
      extVersionInfo.textContent = `現在: v${manifestVer} / 最終確認: 未確認`;
      return;
    }
    const cur = state.currentVersion || manifestVer;
    const lat = state.latestVersion || cur;
    currentDownloadUrl = state.downloadUrl || DEFAULT_ZIP_URL;
    const lines = [];
    lines.push(`現在: v${cur} / 最新: v${lat}${state.appBuild ? ` (本体ビルド: ${state.appBuild})` : ""}`);
    if (state.error) {
      lines.push(`状態: 更新確認エラー (${state.error})`);
    } else if (state.hasUpdate) {
      lines.push(`状態: 新しいバージョン v${lat} が利用可能です`);
    } else {
      lines.push("状態: 最新バージョンです");
    }
    if (state.notes) {
      lines.push(`変更点: ${state.notes}`);
    }
    lines.push(`最終確認: ${formatCheckedAt(state.checkedAt)}`);
    extVersionInfo.textContent = lines.join("\n");
  }

  function applyToForm(cfg) {
    const c = { ...DEFAULTS, ...(cfg || {}) };
    sideSelect.value = c.side === "left" ? "left" : "right";
    layoutModeSelect.value = c.layoutMode === "overlay" ? "overlay" : "split";
    const pct = Math.max(30, Math.min(75, Number(c.widthPct) || 50));
    widthPctRange.value = String(pct);
    widthPctVal.textContent = `${pct}%`;
    autoExtractChk.checked = c.autoExtract !== false;
    keepOpenChk.checked = !!c.keepOpen;
    appUrlInput.value = sanitizeUrl(c.appUrl);
  }

  widthPctRange.addEventListener("input", () => {
    widthPctVal.textContent = `${widthPctRange.value}%`;
  });

  resetUrlBtn.addEventListener("click", () => {
    appUrlInput.value = DEFAULT_APP_URL;
  });

  if (checkUpdateBtn) {
    checkUpdateBtn.addEventListener("click", () => {
      checkUpdateBtn.disabled = true;
      checkUpdateBtn.textContent = "確認中...";
      chrome.runtime.sendMessage({ type: "kc:checkUpdate" }, (resp) => {
        checkUpdateBtn.disabled = false;
        checkUpdateBtn.textContent = "今すぐ更新確認";
        if (!chrome.runtime.lastError && resp && resp.state) {
          renderUpdateState(resp.state);
          statusMsg.textContent = resp.state.error ? "確認失敗" : (resp.state.hasUpdate ? "更新あり" : "✓ 最新です");
          setTimeout(() => { statusMsg.textContent = ""; }, 2600);
        }
      });
    });
  }

  if (downloadUpdateBtn) {
    downloadUpdateBtn.addEventListener("click", () => {
      chrome.tabs.create({ url: currentDownloadUrl || DEFAULT_ZIP_URL });
    });
  }

  if (reloadExtBtn) {
    reloadExtBtn.addEventListener("click", () => {
      statusMsg.textContent = "再読み込み中...";
      chrome.runtime.sendMessage({ type: "kc:reloadExtension" }, () => {
        void chrome.runtime.lastError;
      });
    });
  }

  saveBtn.addEventListener("click", () => {
    const widthPct = Math.max(30, Math.min(75, Number(widthPctRange.value) || 50));
    const appUrl = sanitizeUrl(appUrlInput.value);
    appUrlInput.value = appUrl;
    const next = {
      side: sideSelect.value === "left" ? "left" : "right",
      layoutMode: layoutModeSelect.value === "overlay" ? "overlay" : "split",
      widthPct,
      autoExtract: !!autoExtractChk.checked,
      keepOpen: !!keepOpenChk.checked,
      appUrl
    };

    chrome.storage.local.get([STORAGE_KEY], (data) => {
      const merged = { ...(data && data[STORAGE_KEY] ? data[STORAGE_KEY] : {}), ...next };
      // Clear saved widthPx so new default widthPct takes effect visibly
      delete merged.widthPx;
      chrome.storage.local.set({ [STORAGE_KEY]: merged }, () => {
        statusMsg.textContent = "✓ 保存しました";
        setTimeout(() => { statusMsg.textContent = ""; }, 2200);
        chrome.tabs.query({}, (tabs) => {
          for (const t of tabs || []) {
            if (!t.id) continue;
            chrome.tabs.sendMessage(t.id, { type: "kc:settingsUpdated", settings: merged }, () => {
              void chrome.runtime.lastError;
            });
          }
        });
      });
    });
  });

  chrome.storage.local.get([STORAGE_KEY], (data) => {
    applyToForm(data && data[STORAGE_KEY]);
  });

  chrome.runtime.sendMessage({ type: "kc:getUpdateState" }, (resp) => {
    if (!chrome.runtime.lastError && resp && resp.state) {
      renderUpdateState(resp.state);
    } else {
      renderUpdateState(null);
    }
  });
})();
