const ALARM_NAME = "tab-age-check";

const DEFAULT_RULES = {
  enabled: false,
  maxAgeMs: 7200000,
  ageBasedOn: "lastActive",
  exemptPinned: true,
  exemptDomains: [],
  checkIntervalMinutes: 5,
};

const DEFAULT_SETTINGS = {
  showBadgeCount: true,
  theme: "system",
};

const INTERNAL_PROTOCOLS = [
  "chrome://",
  "chrome-extension://",
  "about:",
  "edge://",
  "dia://",
  "devtools://",
];

function isInternalUrl(url) {
  if (!url) return true;
  return INTERNAL_PROTOCOLS.some((p) => url.startsWith(p));
}

function isExemptDomain(url, exemptDomains) {
  try {
    const hostname = new URL(url).hostname;
    return exemptDomains.some(
      (domain) => hostname === domain || hostname.endsWith("." + domain)
    );
  } catch {
    return false;
  }
}

function formatAge(ms) {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return "now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

async function getStorage(keys) {
  return chrome.storage.local.get(keys);
}

async function setStorage(data) {
  return chrome.storage.local.set(data);
}

async function reconcileTabs() {
  const { tabData = {} } = await getStorage(["tabData"]);
  const browserTabs = await chrome.tabs.query({});
  const browserTabIds = new Set(browserTabs.map((t) => t.id));
  const now = Date.now();

  for (const tab of browserTabs) {
    if (!tabData[tab.id]) {
      tabData[tab.id] = {
        openedAt: now,
        lastActiveAt: now,
        url: tab.url || "",
        title: tab.title || "",
      };
    }
  }

  for (const tabId of Object.keys(tabData)) {
    if (!browserTabIds.has(Number(tabId))) {
      delete tabData[tabId];
    }
  }

  await setStorage({ tabData });
  return tabData;
}

async function setupAlarm() {
  const { rules = DEFAULT_RULES } = await getStorage(["rules"]);
  await chrome.alarms.clear(ALARM_NAME);
  await chrome.alarms.create(ALARM_NAME, {
    periodInMinutes: rules.checkIntervalMinutes,
  });
}

async function autoCloseTabs() {
  const { rules = DEFAULT_RULES } = await getStorage(["rules"]);
  if (!rules.enabled) return;

  const tabData = await reconcileTabs();
  const browserTabs = await chrome.tabs.query({});
  const now = Date.now();
  const tabsToClose = [];

  for (const tab of browserTabs) {
    if (tab.active) continue;
    if (isInternalUrl(tab.url)) continue;
    if (rules.exemptPinned && tab.pinned) continue;
    if (isExemptDomain(tab.url, rules.exemptDomains)) continue;

    const data = tabData[tab.id];
    if (!data) continue;

    const referenceTime =
      rules.ageBasedOn === "opened" ? data.openedAt : data.lastActiveAt;
    const age = now - referenceTime;

    if (age > rules.maxAgeMs) {
      tabsToClose.push(tab.id);
      delete tabData[tab.id];
    }
  }

  if (tabsToClose.length > 0) {
    await chrome.tabs.remove(tabsToClose);
    await setStorage({ tabData });
  }
}

async function updateBadge() {
  const { rules = DEFAULT_RULES, settings = DEFAULT_SETTINGS } =
    await getStorage(["rules", "settings"]);

  if (!settings.showBadgeCount || !rules.enabled) {
    await chrome.action.setBadgeText({ text: "" });
    return;
  }

  const { tabData = {} } = await getStorage(["tabData"]);
  const browserTabs = await chrome.tabs.query({});
  const now = Date.now();
  let staleCount = 0;

  for (const tab of browserTabs) {
    if (tab.active) continue;
    if (isInternalUrl(tab.url)) continue;
    if (rules.exemptPinned && tab.pinned) continue;
    if (isExemptDomain(tab.url, rules.exemptDomains)) continue;

    const data = tabData[tab.id];
    if (!data) continue;

    const referenceTime =
      rules.ageBasedOn === "opened" ? data.openedAt : data.lastActiveAt;
    const age = now - referenceTime;

    if (age > rules.maxAgeMs * 0.75) {
      staleCount++;
    }
  }

  await chrome.action.setBadgeText({
    text: staleCount > 0 ? String(staleCount) : "",
  });
  await chrome.action.setBadgeBackgroundColor({ color: "#ef4444" });
}

// --- Tab lifecycle listeners ---

chrome.tabs.onCreated.addListener(async (tab) => {
  const { tabData = {} } = await getStorage(["tabData"]);
  const now = Date.now();
  tabData[tab.id] = {
    openedAt: now,
    lastActiveAt: now,
    url: tab.url || tab.pendingUrl || "",
    title: tab.title || "",
  };
  await setStorage({ tabData });
});

chrome.tabs.onActivated.addListener(async (activeInfo) => {
  const { tabData = {} } = await getStorage(["tabData"]);
  if (tabData[activeInfo.tabId]) {
    tabData[activeInfo.tabId].lastActiveAt = Date.now();
    await setStorage({ tabData });
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { tabData = {} } = await getStorage(["tabData"]);
  delete tabData[tabId];
  await setStorage({ tabData });
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete") return;
  const { tabData = {} } = await getStorage(["tabData"]);
  if (tabData[tabId]) {
    tabData[tabId].url = tab.url || "";
    tabData[tabId].title = tab.title || "";
    await setStorage({ tabData });
  }
});

// --- Alarm handler ---

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  await autoCloseTabs();
  await updateBadge();
});

// --- Initialization ---

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === "install") {
    await setStorage({
      tabData: {},
      rules: DEFAULT_RULES,
      settings: DEFAULT_SETTINGS,
    });
  }
  await reconcileTabs();
  await setupAlarm();
  await updateBadge();
});

chrome.runtime.onStartup.addListener(async () => {
  await reconcileTabs();
  await setupAlarm();
  await updateBadge();
});

// --- Messages from popup ---

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "UPDATE_ALARM") {
    setupAlarm().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message.type === "UPDATE_BADGE") {
    updateBadge().then(() => sendResponse({ ok: true }));
    return true;
  }
});
