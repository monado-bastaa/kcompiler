(() => {
  "use strict";

  const STORAGE_KEY = "kcompiler_ext_settings_v1";
  const UPDATE_STATE_KEY = "kcompiler_ext_update_v1";
  const UPDATE_MANIFEST_URL = "https://monado-bastaa.github.io/kcompiler/extension/version.json";
  const UPDATE_ALARM_NAME = "kc-check-update";
  const UPDATE_PERIOD_MINUTES = 180;
  const DEFAULT_APP_URL = "https://monado-bastaa.github.io/kcompiler/";
  const DEFAULT_ACTION_TITLE = "KCompiler - Super fast を開く / 閉じる (Alt+Shift+K)";
  const DEFAULTS = {
    side: "right",
    layoutMode: "split",
    widthPct: 50,
    autoExtract: true,
    keepOpen: false,
    appUrl: DEFAULT_APP_URL
  };

  function compareVersions(a, b) {
    const pa = String(a || "0").split(".").map((n) => parseInt(n, 10) || 0);
    const pb = String(b || "0").split(".").map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const va = pa[i] || 0;
      const vb = pb[i] || 0;
      if (va > vb) return 1;
      if (va < vb) return -1;
    }
    return 0;
  }

  function getStoredUpdateState() {
    return new Promise((resolve) => {
      chrome.storage.local.get([UPDATE_STATE_KEY], (data) => {
        resolve((data && data[UPDATE_STATE_KEY]) || null);
      });
    });
  }

  function saveUpdateState(state) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [UPDATE_STATE_KEY]: state }, () => resolve(state));
    });
  }

  function applyUpdateBadge(state) {
    if (!chrome.action) return;
    if (state && state.hasUpdate) {
      if (chrome.action.setBadgeText) chrome.action.setBadgeText({ text: "NEW" });
      if (chrome.action.setBadgeBackgroundColor) chrome.action.setBadgeBackgroundColor({ color: "#049c68" });
      if (chrome.action.setTitle) {
        chrome.action.setTitle({
          title: `KCompiler - Super fast v${state.latestVersion} が利用可能です (現在 v${state.currentVersion})`
        });
      }
    } else {
      if (chrome.action.setBadgeText) chrome.action.setBadgeText({ text: "" });
      if (chrome.action.setTitle) chrome.action.setTitle({ title: DEFAULT_ACTION_TITLE });
    }
  }

  async function checkForUpdate() {
    const manifest = (chrome.runtime && chrome.runtime.getManifest) ? chrome.runtime.getManifest() : { version: "0.0.0" };
    const currentVersion = manifest.version || "0.0.0";
    const prev = await getStoredUpdateState();
    try {
      const url = `${UPDATE_MANIFEST_URL}?t=${Date.now()}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const remote = await res.json();
      const latestVersion = String(remote && remote.version ? remote.version : currentVersion);
      const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;
      const state = {
        currentVersion,
        latestVersion,
        appBuild: remote && remote.appBuild ? String(remote.appBuild) : "",
        hasUpdate,
        downloadUrl: (remote && remote.downloadUrl) ? String(remote.downloadUrl) : "https://monado-bastaa.github.io/kcompiler/extension/kcompiler-extension.zip",
        notes: (remote && remote.notes) ? String(remote.notes) : "",
        releasedAt: (remote && remote.releasedAt) ? String(remote.releasedAt) : "",
        checkedAt: Date.now(),
        error: ""
      };
      await saveUpdateState(state);
      applyUpdateBadge(state);
      return state;
    } catch (err) {
      const state = {
        currentVersion,
        latestVersion: (prev && prev.latestVersion) ? prev.latestVersion : currentVersion,
        appBuild: (prev && prev.appBuild) ? prev.appBuild : "",
        hasUpdate: prev ? compareVersions(prev.latestVersion || currentVersion, currentVersion) > 0 : false,
        downloadUrl: (prev && prev.downloadUrl) ? prev.downloadUrl : "https://monado-bastaa.github.io/kcompiler/extension/kcompiler-extension.zip",
        notes: (prev && prev.notes) ? prev.notes : "",
        releasedAt: (prev && prev.releasedAt) ? prev.releasedAt : "",
        checkedAt: Date.now(),
        error: err && err.message ? String(err.message) : "更新確認に失敗しました"
      };
      await saveUpdateState(state);
      applyUpdateBadge(state);
      return state;
    }
  }

  function scheduleUpdateAlarm() {
    if (!chrome.alarms || !chrome.alarms.create) return;
    chrome.alarms.create(UPDATE_ALARM_NAME, { periodInMinutes: UPDATE_PERIOD_MINUTES });
  }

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
    scheduleUpdateAlarm();
    checkForUpdate();
  });

  if (chrome.runtime.onStartup) {
    chrome.runtime.onStartup.addListener(() => {
      scheduleUpdateAlarm();
      checkForUpdate();
    });
  }

  if (chrome.alarms && chrome.alarms.onAlarm) {
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm && alarm.name === UPDATE_ALARM_NAME) {
        checkForUpdate();
      }
    });
  }

  if (chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return false;
      if (msg.type === "kc:checkUpdate") {
        checkForUpdate().then((state) => sendResponse({ ok: true, state }));
        return true;
      }
      if (msg.type === "kc:getUpdateState") {
        getStoredUpdateState().then((state) => {
          if (state) {
            sendResponse({ ok: true, state });
          } else {
            checkForUpdate().then((fresh) => sendResponse({ ok: true, state: fresh }));
          }
        });
        return true;
      }
      if (msg.type === "kc:reloadExtension") {
        if (chrome.runtime.reload) {
          sendResponse({ ok: true });
          setTimeout(() => chrome.runtime.reload(), 120);
        } else {
          sendResponse({ ok: false });
        }
        return false;
      }
      return false;
    });
  }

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
