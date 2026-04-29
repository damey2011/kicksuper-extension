const content = document.getElementById("content");
const masterToggle = document.getElementById("masterToggle");
const navBtns = document.querySelectorAll(".nav-btn");
let currentView = "tabs";
let refreshInterval = null;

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

const AGE_PRESETS = [
  { label: "30 minutes", value: 1800000 },
  { label: "1 hour", value: 3600000 },
  { label: "2 hours", value: 7200000 },
  { label: "4 hours", value: 14400000 },
  { label: "8 hours", value: 28800000 },
  { label: "1 day", value: 86400000 },
  { label: "3 days", value: 259200000 },
  { label: "1 week", value: 604800000 },
];

const INTERVAL_PRESETS = [
  { label: "1 minute", value: 1 },
  { label: "5 minutes", value: 5 },
  { label: "15 minutes", value: 15 },
  { label: "30 minutes", value: 30 },
];

function formatAge(ms) {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return "now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

function ageClass(ms, maxAgeMs) {
  const ratio = ms / maxAgeMs;
  if (ratio < 0.5) return "fresh";
  if (ratio < 0.75) return "aging";
  return "stale";
}

function getDomain(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

function getFavicon(url) {
  try {
    const u = new URL(url);
    return `https://www.google.com/s2/favicons?domain=${u.hostname}&sz=32`;
  } catch {
    return "";
  }
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// --- Navigation ---

navBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    navBtns.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentView = btn.dataset.view;
    renderView();
  });
});

// --- Master toggle ---

async function initMasterToggle() {
  const { rules = DEFAULT_RULES } = await chrome.storage.local.get(["rules"]);
  masterToggle.checked = rules.enabled;
}

masterToggle.addEventListener("change", async () => {
  const { rules = DEFAULT_RULES } = await chrome.storage.local.get(["rules"]);
  rules.enabled = masterToggle.checked;
  await chrome.storage.local.set({ rules });
  chrome.runtime.sendMessage({ type: "UPDATE_BADGE" });
});

// --- Theme ---

async function applyTheme() {
  const { settings = DEFAULT_SETTINGS } = await chrome.storage.local.get([
    "settings",
  ]);
  if (settings.theme === "light" || settings.theme === "dark") {
    document.documentElement.setAttribute("data-theme", settings.theme);
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
}

// --- View Router ---

function renderView() {
  clearInterval(refreshInterval);
  refreshInterval = null;

  switch (currentView) {
    case "tabs":
      renderTabsView();
      break;
    case "rules":
      renderRulesView();
      break;
    case "settings":
      renderSettingsView();
      break;
  }
}

// --- Tabs View ---

async function renderTabsView() {
  const [{ tabData = {}, rules = DEFAULT_RULES }, browserTabs] =
    await Promise.all([
      chrome.storage.local.get(["tabData", "rules"]),
      chrome.tabs.query({}),
    ]);

  const now = Date.now();

  const tabsWithAge = browserTabs
    .map((tab) => {
      const data = tabData[tab.id];
      const referenceTime = data
        ? rules.ageBasedOn === "opened"
          ? data.openedAt
          : data.lastActiveAt
        : now;
      const age = now - referenceTime;
      return { tab, data, age };
    })
    .sort((a, b) => b.age - a.age);

  const staleTabs = tabsWithAge.filter(
    ({ age }) => age > rules.maxAgeMs && rules.enabled
  );

  let html = `<div class="tab-list-header">
    <span class="tab-count">${browserTabs.length} tab${browserTabs.length !== 1 ? "s" : ""}</span>`;

  if (staleTabs.length > 0) {
    html += `<button class="btn btn-danger" id="closeAllOld">Close ${staleTabs.length} old</button>`;
  }

  html += `</div>`;

  if (tabsWithAge.length === 0) {
    html += `<div class="empty-state">
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/></svg>
      <span>No tabs open</span>
    </div>`;
  } else {
    for (const { tab, age } of tabsWithAge) {
      const domain = getDomain(tab.url || "");
      const favicon = getFavicon(tab.url || "");
      const cls = ageClass(age, rules.maxAgeMs);
      const pinIcon = tab.pinned ? ' <span style="opacity:0.4">📌</span>' : "";
      const activeIcon = tab.active
        ? ' <span style="opacity:0.4">●</span>'
        : "";

      html += `<div class="tab-item" data-tab-id="${tab.id}">
        <img class="tab-favicon" src="${escapeHtml(favicon)}" alt="" onerror="this.style.display='none'">
        <div class="tab-info">
          <div class="tab-title">${escapeHtml(tab.title || "New Tab")}${pinIcon}${activeIcon}</div>
          <div class="tab-domain">${escapeHtml(domain)}</div>
        </div>
        <span class="tab-age ${cls}">${formatAge(age)}</span>
        <button class="tab-close" data-close-id="${tab.id}" title="Close tab">&times;</button>
      </div>`;
    }
  }

  content.innerHTML = html;

  content.querySelectorAll(".tab-close").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const tabId = Number(btn.dataset.closeId);
      await chrome.tabs.remove(tabId);
      renderTabsView();
    });
  });

  content.querySelectorAll(".tab-item").forEach((item) => {
    item.addEventListener("click", (e) => {
      if (e.target.closest(".tab-close")) return;
      const tabId = Number(item.dataset.tabId);
      chrome.tabs.update(tabId, { active: true });
      chrome.tabs.get(tabId, (tab) => {
        chrome.windows.update(tab.windowId, { focused: true });
      });
    });
  });

  const closeAllBtn = document.getElementById("closeAllOld");
  if (closeAllBtn) {
    closeAllBtn.addEventListener("click", async () => {
      const ids = staleTabs.map(({ tab }) => tab.id);
      await chrome.tabs.remove(ids);
      renderTabsView();
    });
  }

  refreshInterval = setInterval(renderTabsView, 30000);
}

// --- Rules View ---

async function renderRulesView() {
  const { rules = DEFAULT_RULES } = await chrome.storage.local.get(["rules"]);

  const ageOptions = AGE_PRESETS.map(
    (p) =>
      `<option value="${p.value}" ${p.value === rules.maxAgeMs ? "selected" : ""}>${p.label}</option>`
  ).join("");

  const intervalOptions = INTERVAL_PRESETS.map(
    (p) =>
      `<option value="${p.value}" ${p.value === rules.checkIntervalMinutes ? "selected" : ""}>${p.label}</option>`
  ).join("");

  const domainChips = rules.exemptDomains
    .map(
      (d) =>
        `<span class="domain-chip">${escapeHtml(d)}<button data-remove-domain="${escapeHtml(d)}">&times;</button></span>`
    )
    .join("");

  content.innerHTML = `
    <div class="section">
      <div class="section-title">Auto-close</div>
      <div class="field">
        <div>
          <div class="field-label">Close tabs older than</div>
        </div>
        <select id="maxAge">${ageOptions}</select>
      </div>
      <div class="field">
        <div>
          <div class="field-label">Age based on</div>
        </div>
        <div class="radio-group">
          <label><input type="radio" name="ageBasedOn" value="lastActive" ${rules.ageBasedOn === "lastActive" ? "checked" : ""}><span>Last active</span></label>
          <label><input type="radio" name="ageBasedOn" value="opened" ${rules.ageBasedOn === "opened" ? "checked" : ""}><span>Opened</span></label>
        </div>
      </div>
      <div class="field">
        <div>
          <div class="field-label">Check every</div>
        </div>
        <select id="checkInterval">${intervalOptions}</select>
      </div>
    </div>

    <div class="section">
      <div class="section-title">Exemptions</div>
      <div class="field">
        <div class="field-label">Exempt pinned tabs</div>
        <label class="toggle">
          <input type="checkbox" id="exemptPinned" ${rules.exemptPinned ? "checked" : ""}>
          <span class="toggle-slider"></span>
        </label>
      </div>
    </div>

    <div class="section">
      <div class="section-title">Exempt domains</div>
      <div class="domain-input-row">
        <input type="text" id="domainInput" placeholder="e.g. github.com">
        <button class="btn btn-accent" id="addDomain">Add</button>
      </div>
      <div class="domain-chips" id="domainChips">${domainChips}</div>
    </div>
  `;

  const saveRules = async () => {
    const { rules: current = DEFAULT_RULES } =
      await chrome.storage.local.get(["rules"]);
    current.maxAgeMs = Number(document.getElementById("maxAge").value);
    current.ageBasedOn = document.querySelector(
      'input[name="ageBasedOn"]:checked'
    ).value;
    current.checkIntervalMinutes = Number(
      document.getElementById("checkInterval").value
    );
    current.exemptPinned = document.getElementById("exemptPinned").checked;
    await chrome.storage.local.set({ rules: current });
    chrome.runtime.sendMessage({ type: "UPDATE_ALARM" });
    chrome.runtime.sendMessage({ type: "UPDATE_BADGE" });
  };

  document.getElementById("maxAge").addEventListener("change", saveRules);
  document
    .querySelectorAll('input[name="ageBasedOn"]')
    .forEach((r) => r.addEventListener("change", saveRules));
  document
    .getElementById("checkInterval")
    .addEventListener("change", saveRules);
  document
    .getElementById("exemptPinned")
    .addEventListener("change", saveRules);

  const addDomain = async () => {
    const input = document.getElementById("domainInput");
    const domain = input.value.trim().toLowerCase();
    if (!domain) return;

    const { rules: current = DEFAULT_RULES } =
      await chrome.storage.local.get(["rules"]);
    if (!current.exemptDomains.includes(domain)) {
      current.exemptDomains.push(domain);
      await chrome.storage.local.set({ rules: current });
      chrome.runtime.sendMessage({ type: "UPDATE_BADGE" });
    }
    renderRulesView();
  };

  document.getElementById("addDomain").addEventListener("click", addDomain);
  document.getElementById("domainInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") addDomain();
  });

  document.querySelectorAll("[data-remove-domain]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const domain = btn.dataset.removeDomain;
      const { rules: current = DEFAULT_RULES } =
        await chrome.storage.local.get(["rules"]);
      current.exemptDomains = current.exemptDomains.filter(
        (d) => d !== domain
      );
      await chrome.storage.local.set({ rules: current });
      chrome.runtime.sendMessage({ type: "UPDATE_BADGE" });
      renderRulesView();
    });
  });
}

// --- Settings View ---

async function renderSettingsView() {
  const { settings = DEFAULT_SETTINGS, rules = DEFAULT_RULES } =
    await chrome.storage.local.get(["settings", "rules"]);

  content.innerHTML = `
    <div class="section">
      <div class="section-title">General</div>
      <div class="field">
        <div class="field-label">Auto-close enabled</div>
        <label class="toggle">
          <input type="checkbox" id="settingsEnabled" ${rules.enabled ? "checked" : ""}>
          <span class="toggle-slider"></span>
        </label>
      </div>
      <div class="field">
        <div class="field-label">Show badge count</div>
        <label class="toggle">
          <input type="checkbox" id="showBadge" ${settings.showBadgeCount ? "checked" : ""}>
          <span class="toggle-slider"></span>
        </label>
      </div>
    </div>

    <div class="section">
      <div class="section-title">Appearance</div>
      <div class="field">
        <div class="field-label">Theme</div>
        <div class="radio-group">
          <label><input type="radio" name="theme" value="system" ${settings.theme === "system" ? "checked" : ""}><span>System</span></label>
          <label><input type="radio" name="theme" value="light" ${settings.theme === "light" ? "checked" : ""}><span>Light</span></label>
          <label><input type="radio" name="theme" value="dark" ${settings.theme === "dark" ? "checked" : ""}><span>Dark</span></label>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-title">Actions</div>
      <div style="display: flex; gap: 8px; flex-wrap: wrap;">
        <button class="btn btn-danger" id="closeOldNow">Close old tabs now</button>
        <button class="btn" id="resetSettings">Reset to defaults</button>
      </div>
    </div>
  `;

  document
    .getElementById("settingsEnabled")
    .addEventListener("change", async (e) => {
      const { rules: current = DEFAULT_RULES } =
        await chrome.storage.local.get(["rules"]);
      current.enabled = e.target.checked;
      masterToggle.checked = e.target.checked;
      await chrome.storage.local.set({ rules: current });
      chrome.runtime.sendMessage({ type: "UPDATE_BADGE" });
    });

  document
    .getElementById("showBadge")
    .addEventListener("change", async (e) => {
      const { settings: current = DEFAULT_SETTINGS } =
        await chrome.storage.local.get(["settings"]);
      current.showBadgeCount = e.target.checked;
      await chrome.storage.local.set({ settings: current });
      chrome.runtime.sendMessage({ type: "UPDATE_BADGE" });
    });

  document.querySelectorAll('input[name="theme"]').forEach((r) => {
    r.addEventListener("change", async (e) => {
      const { settings: current = DEFAULT_SETTINGS } =
        await chrome.storage.local.get(["settings"]);
      current.theme = e.target.value;
      await chrome.storage.local.set({ settings: current });
      applyTheme();
    });
  });

  document
    .getElementById("closeOldNow")
    .addEventListener("click", async () => {
      const { tabData = {}, rules: r = DEFAULT_RULES } =
        await chrome.storage.local.get(["tabData", "rules"]);
      const browserTabs = await chrome.tabs.query({});
      const now = Date.now();
      const toClose = [];

      for (const tab of browserTabs) {
        if (tab.active) continue;
        const data = tabData[tab.id];
        if (!data) continue;
        const ref =
          r.ageBasedOn === "opened" ? data.openedAt : data.lastActiveAt;
        if (now - ref > r.maxAgeMs) {
          toClose.push(tab.id);
        }
      }

      if (toClose.length > 0) {
        await chrome.tabs.remove(toClose);
      }

      const btn = document.getElementById("closeOldNow");
      btn.textContent =
        toClose.length > 0
          ? `Closed ${toClose.length} tab${toClose.length !== 1 ? "s" : ""}`
          : "No old tabs";
      btn.disabled = true;
      setTimeout(() => {
        btn.textContent = "Close old tabs now";
        btn.disabled = false;
      }, 2000);
    });

  document
    .getElementById("resetSettings")
    .addEventListener("click", async () => {
      await chrome.storage.local.set({
        rules: DEFAULT_RULES,
        settings: DEFAULT_SETTINGS,
      });
      masterToggle.checked = false;
      applyTheme();
      renderSettingsView();
    });
}

// --- Init ---

(async () => {
  await applyTheme();
  await initMasterToggle();
  renderView();
})();
