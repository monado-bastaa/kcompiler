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
})();
