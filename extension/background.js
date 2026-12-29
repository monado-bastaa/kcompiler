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

  function isRestrictedUrl(url) {
    const u = String(url || "");
    if (!u) return true;
    return /^(?:chrome|edge|brave|opera|vivaldi|about|chrome-extension|devtools|view-source):/i.test(u) ||
      /^https:\/\/chromewebstore\.google\.com\//i.test(u) ||
      /^https:\/\/chrome\.google\.com\/webstore/i.test(u);
  }

  function getSettings() {
    return new Promise((resolve) => {
      chrome.storage.local.get([STORAGE_KEY], (data) => {
        resolve({ ...DEFAULTS, ...(data && data[STORAGE_KEY] ? data[STORAGE_KEY] : {}) });
      });
    });
  }

  function sendTabMessage(tabId, message) {
    return new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, message, (resp) => {
        const err = chrome.runtime.lastError;
        resolve({ ok: !err, error: err ? err.message : "", resp });
      });
    });
  }

  async function ensureInjectedAndSend(tab, message) {
    if (!tab || !tab.id || isRestrictedUrl(tab.url)) {
      const cfg = await getSettings();
      chrome.tabs.create({ url: cfg.appUrl || DEFAULT_APP_URL });
      return;
    }

    const first = await sendTabMessage(tab.id, message);
    if (first.ok) return;

    if (/Receiving end does not exist|Could not establish connection/i.test(first.error)) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["sample_extractor.js", "content.js"]
        });
        await sendTabMessage(tab.id, message);
      } catch {
        const cfg = await getSettings();
        chrome.tabs.create({ url: cfg.appUrl || DEFAULT_APP_URL });
      }
    }
  }

  function setupContextMenus() {
    if (!chrome.contextMenus) return;
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: "kc-open-right",
        title: "KCompiler を右側に表示",
        contexts: ["action", "page"]
      });
      chrome.contextMenus.create({
        id: "kc-open-left",
        title: "KCompiler を左側に表示",
        contexts: ["action", "page"]
      });
      chrome.contextMenus.create({
        id: "kc-extract-only",
        title: "このページの入出力例だけを取得",
        contexts: ["action", "page"]
      });
    });
  }

  chrome.runtime.onInstalled.addListener(() => {
    setupContextMenus();
  });

  if (chrome.action && chrome.action.onClicked) {
    chrome.action.onClicked.addListener((tab) => {
      ensureInjectedAndSend(tab, { type: "kc:toggle" });
    });
  }

  if (chrome.commands && chrome.commands.onCommand) {
    chrome.commands.onCommand.addListener((command) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tab = tabs && tabs[0];
        if (!tab) return;
        if (command === "toggle-dock") {
          ensureInjectedAndSend(tab, { type: "kc:toggle" });
        } else if (command === "flip-side") {
          ensureInjectedAndSend(tab, { type: "kc:flipSide" });
        } else if (command === "extract-samples") {
          ensureInjectedAndSend(tab, { type: "kc:extractNow" });
        }
      });
    });
  }

  if (chrome.contextMenus && chrome.contextMenus.onClicked) {
    chrome.contextMenus.onClicked.addListener((info, tab) => {
      if (!tab) return;
      if (info.menuItemId === "kc-open-right") {
        ensureInjectedAndSend(tab, { type: "kc:openSide", side: "right" });
      } else if (info.menuItemId === "kc-open-left") {
        ensureInjectedAndSend(tab, { type: "kc:openSide", side: "left" });
      } else if (info.menuItemId === "kc-extract-only") {
        ensureInjectedAndSend(tab, { type: "kc:extractNow" });
      }
    });
  }
})();
