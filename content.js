const PANEL_ID = "appz-panel";
const HOST_ID = "appz-panel-host";
const PAGE_EVENT = "appz-console-helper:page-log";
const MAX_ENTRIES = 250;
const LOGO_URL = chrome.runtime.getURL("appzillon_console.png");

const entries = [];
const activeFilters = {
  source: "all",
  level: "all",
};

let isConsolePatched = false;
let isBridgeListening = false;
let originalConsole;
let bridgeStatus = "waiting";
let dragState = null;
let panelSnapshot = null;
let isMinimized = false;
let overlayEnabled = true;

function postToExtension(message) {
  if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.sendMessage) {
    return;
  }

  chrome.runtime.sendMessage(message).catch(() => {});
}

function formatValue(value) {
  if (typeof value === "string") {
    return value;
  }

  if (value instanceof Error) {
    return value.stack || value.message;
  }

  if (typeof value === "undefined") {
    return "undefined";
  }

  if (typeof Element !== "undefined" && value instanceof Element) {
    const idPart = value.id ? `#${value.id}` : "";
    return `<${value.tagName.toLowerCase()}${idPart}>`;
  }

  if (typeof value === "function") {
    return `[Function ${value.name || "anonymous"}]`;
  }

  try {
    const seen = new WeakSet();

    return JSON.stringify(
      value,
      (key, currentValue) => {
        if (typeof currentValue === "bigint") {
          return `${currentValue.toString()}n`;
        }

        if (typeof currentValue === "function") {
          return `[Function ${currentValue.name || "anonymous"}]`;
        }

        if (
          typeof Element !== "undefined" &&
          currentValue instanceof Element
        ) {
          const idPart = currentValue.id ? `#${currentValue.id}` : "";
          return `<${currentValue.tagName.toLowerCase()}${idPart}>`;
        }

        if (currentValue && typeof currentValue === "object") {
          if (seen.has(currentValue)) {
            return "[Circular]";
          }

          seen.add(currentValue);
        }

        return currentValue;
      },
      2
    );
  } catch {
    return String(value);
  }
}

function getTimeLabel() {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function getCurrentUi() {
  return {
    panelHost: document.getElementById(HOST_ID),
    panel: document.getElementById(PANEL_ID),
    logs: document.getElementById("logs"),
    searchInput: document.getElementById("appz-search"),
    countLabel: document.getElementById("appz-count"),
    statusLabel: document.getElementById("appz-status-text"),
    statusBadge: document.getElementById("appz-status-badge"),
    taskbar: document.getElementById("appz-taskbar"),
    taskbarCount: document.getElementById("appz-taskbar-count"),
  };
}

function updateCount(countLabel, visibleCount = entries.length) {
  const suffix = visibleCount === 1 ? "log" : "logs";
  countLabel.textContent =
    visibleCount === entries.length
      ? `${entries.length} ${suffix}`
      : `${visibleCount}/${entries.length} ${suffix}`;

  const { taskbarCount } = getCurrentUi();
  if (taskbarCount) {
    taskbarCount.textContent = `${entries.length}`;
  }
}

function updateStatusUi() {
  const { statusLabel, statusBadge } = getCurrentUi();

  if (!statusLabel || !statusBadge) {
    return;
  }

  const isConnected = bridgeStatus === "connected";
  statusLabel.textContent = isConnected
    ? "Bridge connected to page console"
    : "Waiting for page console";
  statusBadge.textContent = isConnected ? "Connected" : "Listening";
  statusBadge.dataset.status = bridgeStatus;
  postToExtension({
    type: "appz:updateStatus",
    status: bridgeStatus,
    overlayEnabled,
  });
}

function filterEntries(query) {
  return entries.filter((entry) => {
    const matchQuery = entry.message.toLowerCase().includes(query);
    const matchSource =
      activeFilters.source === "all" || entry.source === activeFilters.source;
    const matchLevel =
      activeFilters.level === "all" || entry.type === activeFilters.level;

    return matchQuery && matchSource && matchLevel;
  });
}

function getFilteredEntries() {
  const { searchInput } = getCurrentUi();
  const query = searchInput ? searchInput.value.trim().toLowerCase() : "";
  return filterEntries(query);
}

async function copyTextToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    return copied;
  }
}

function buildEntryText(entry) {
  return `[${entry.time}] [${entry.source.toUpperCase()}] [${entry.type.toUpperCase()}]\n${entry.message}`;
}

async function copyEntry(entry, button) {
  const copied = await copyTextToClipboard(buildEntryText(entry));
  const originalText = button.textContent;
  button.textContent = copied ? "Copied" : "Failed";

  window.setTimeout(() => {
    button.textContent = originalText;
  }, 1200);
}

async function copyVisibleLogs(button) {
  const filteredEntries = getFilteredEntries();
  const payload = filteredEntries.length
    ? filteredEntries.map(buildEntryText).join("\n\n")
    : "No logs available.";
  const copied = await copyTextToClipboard(payload);
  const originalText = button.textContent;
  button.textContent = copied ? "Copied" : "Failed";

  window.setTimeout(() => {
    button.textContent = originalText;
  }, 1200);
}

function renderLogs() {
  const { logs, searchInput, countLabel } = getCurrentUi();

  if (!logs || !searchInput || !countLabel) {
    return;
  }

  const query = searchInput.value.trim().toLowerCase();
  const filteredEntries = filterEntries(query);

  logs.innerHTML = "";

  if (!filteredEntries.length) {
    const empty = document.createElement("div");
    empty.className = "appz-empty";
    empty.textContent = query
      ? "No logs match the current filter."
      : "Console activity will appear here.";
    logs.appendChild(empty);
    updateCount(countLabel, 0);
    return;
  }

  filteredEntries.forEach((entry) => {
    const row = document.createElement("article");
    row.className = `appz-log appz-log-${entry.type}`;

    const meta = document.createElement("div");
    meta.className = "appz-log-meta";

    const metaText = document.createElement("span");
    metaText.textContent = `${entry.source.toUpperCase()} • ${entry.type.toUpperCase()} • ${entry.time}`;

    const copyButton = document.createElement("button");
    copyButton.className = "appz-copy-button";
    copyButton.type = "button";
    copyButton.textContent = "Copy";
    copyButton.addEventListener("click", () => copyEntry(entry, copyButton));

    meta.append(metaText, copyButton);

    const message = document.createElement("pre");
    message.className = "appz-log-message";
    message.textContent = entry.message;

    row.append(meta, message);
    logs.append(row);
  });

  logs.scrollTop = logs.scrollHeight;
  updateCount(countLabel, filteredEntries.length);
}

function pushEntry(type, args, source = "content") {
  const entry = {
    type,
    message: args.map(formatValue).join(" "),
    source,
    time: getTimeLabel(),
  };
  entries.push(entry);

  if (entries.length > MAX_ENTRIES) {
    entries.shift();
  }

  postToExtension({ type: "appz:logEntry", entry });
  renderLogs();
}

function patchConsole() {
  if (isConsolePatched) {
    return;
  }

  originalConsole = {
    log: console.log.bind(console),
    info: console.info.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console),
  };

  ["log", "info", "warn", "error"].forEach((type) => {
    console[type] = (...args) => {
      originalConsole[type](...args);
      pushEntry(type, args, "content");
    };
  });

  window.azLog = (...args) => {
    originalConsole.log("[AZ]", ...args);
    pushEntry("log", ["[AZ]", ...args], "content");
  };

  isConsolePatched = true;
}

function listenToPageConsole() {
  if (isBridgeListening) {
    return;
  }

  window.addEventListener(PAGE_EVENT, (event) => {
    const detail = event.detail || {};
    const type = typeof detail.type === "string" ? detail.type : "log";
    const args = Array.isArray(detail.args) ? detail.args : [String(detail.args)];
    const source =
      typeof detail.source === "string" ? detail.source : "page";

    if (bridgeStatus !== "connected") {
      bridgeStatus = "connected";
      updateStatusUi();
    }

    pushEntry(type, args, source);
  });

  isBridgeListening = true;
}

function listenToExtensionMessages() {
  if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.onMessage) {
    return;
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === "appz:clearOverlayLogs") {
      entries.length = 0;
      postToExtension({ type: "appz:clearEntries" });
      renderLogs();
      return false;
    }

    if (message.type === "appz:setOverlayVisibility") {
      setOverlayVisibility(Boolean(message.enabled));
      return false;
    }

    return false;
  });
}

function injectPageConsoleBridge() {
  if (
    document.documentElement &&
    document.documentElement.dataset.appzConsoleBridge === "true"
  ) {
    bridgeStatus = "connected";
    updateStatusUi();
    return;
  }

  const script = document.createElement("script");
  script.src = chrome.runtime.getURL("page-bridge.js");
  script.async = false;

  (document.head || document.documentElement).appendChild(script);
  script.remove();
}

function updateActiveFilterButtons() {
  document.querySelectorAll(".appz-chip").forEach((button) => {
    const filterGroup = button.dataset.filterGroup;
    const filterValue = button.dataset.filterValue;
    const isActive = activeFilters[filterGroup] === filterValue;

    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
}

function bindFilterButtons() {
  document.querySelectorAll(".appz-chip").forEach((button) => {
    button.addEventListener("click", () => {
      const filterGroup = button.dataset.filterGroup;
      const filterValue = button.dataset.filterValue;
      activeFilters[filterGroup] = filterValue;
      updateActiveFilterButtons();
      renderLogs();
    });
  });

  updateActiveFilterButtons();
}

function clampPanelToViewport(panel) {
  if (panel.classList.contains("is-maximized")) {
    return;
  }

  const rect = panel.getBoundingClientRect();
  const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
  const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
  const currentLeft = parseFloat(panel.style.left || `${rect.left}`);
  const currentTop = parseFloat(panel.style.top || `${rect.top}`);

  panel.style.left = `${Math.min(Math.max(8, currentLeft), maxLeft)}px`;
  panel.style.top = `${Math.min(Math.max(8, currentTop), maxTop)}px`;
  panel.style.right = "auto";
  panel.style.bottom = "auto";
}

function bindDragging(panel) {
  const dragHandle = document.getElementById("appz-drag-handle");

  if (!dragHandle) {
    return;
  }

  const stopDrag = () => {
    dragState = null;
    document.body.classList.remove("appz-dragging");
  };

  dragHandle.addEventListener("pointerdown", (event) => {
    if (panel.classList.contains("is-maximized")) {
      return;
    }

    if (event.target.closest("button, input")) {
      return;
    }

    const rect = panel.getBoundingClientRect();
    dragState = {
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    };

    panel.style.left = `${rect.left}px`;
    panel.style.top = `${rect.top}px`;
    panel.style.right = "auto";
    panel.style.bottom = "auto";
    document.body.classList.add("appz-dragging");
    dragHandle.setPointerCapture(event.pointerId);
  });

  dragHandle.addEventListener("pointermove", (event) => {
    if (!dragState) {
      return;
    }

    const nextLeft = event.clientX - dragState.offsetX;
    const nextTop = event.clientY - dragState.offsetY;

    panel.style.left = `${nextLeft}px`;
    panel.style.top = `${nextTop}px`;
    clampPanelToViewport(panel);
  });

  dragHandle.addEventListener("pointerup", stopDrag);
  dragHandle.addEventListener("pointercancel", stopDrag);
  window.addEventListener("resize", () => clampPanelToViewport(panel));
}

function toggleMaximize(panel, button) {
  const isMaximized = panel.classList.contains("is-maximized");

  if (isMaximized) {
    panel.classList.remove("is-maximized");

    if (panelSnapshot) {
      panel.style.left = panelSnapshot.left;
      panel.style.top = panelSnapshot.top;
      panel.style.right = panelSnapshot.right;
      panel.style.bottom = panelSnapshot.bottom;
      panel.style.width = panelSnapshot.width;
      panel.style.height = panelSnapshot.height;
    }

    button.textContent = "Maximize";
    button.setAttribute("aria-label", "Expand panel to full window");
    clampPanelToViewport(panel);
    return;
  }

  panelSnapshot = {
    left: panel.style.left || "",
    top: panel.style.top || "",
    right: panel.style.right || "",
    bottom: panel.style.bottom || "",
    width: panel.style.width || "",
    height: panel.style.height || "",
  };

  panel.classList.add("is-maximized");
  panel.style.left = "12px";
  panel.style.top = "12px";
  panel.style.right = "12px";
  panel.style.bottom = "12px";
  panel.style.width = "auto";
  panel.style.height = "auto";
  button.textContent = "Restore";
  button.setAttribute("aria-label", "Restore panel size");
}

function setMinimizedState(minimized) {
  const { panelHost, panel, taskbar } = getCurrentUi();
  if (!panelHost || !panel || !taskbar) {
    return;
  }

  isMinimized = minimized;
  panel.classList.toggle("is-hidden", minimized);
  taskbar.classList.toggle("is-visible", minimized);
}

function toggleMinimize() {
  setMinimizedState(!isMinimized);
}

function setOverlayVisibility(enabled) {
  const { panelHost } = getCurrentUi();
  overlayEnabled = enabled;

  if (panelHost) {
    panelHost.style.display = enabled ? "" : "none";
  }

  if (!enabled) {
    isMinimized = false;
  }

  postToExtension({
    type: "appz:updateOverlay",
    overlayEnabled,
  });
  updateStatusUi();
}

function buildPanel() {
  if (document.getElementById(PANEL_ID)) {
    return;
  }

  const panelHost = document.createElement("div");
  panelHost.id = HOST_ID;
  panelHost.innerHTML = `
    <section id="appz-panel" class="is-open">
      <header class="appz-header">
        <div id="appz-drag-handle" class="appz-title">
          <div class="appz-brand">
            <div class="appz-logo" aria-hidden="true">
              <img src="${LOGO_URL}" alt="Appzillon Console Helper logo" />
            </div>
            <div class="appz-brand-copy">
              <p class="appz-eyebrow">Debug Toolkit</p>
              <h3>Appzillon Console Helper</h3>
              <p id="appz-status-text" class="appz-status-text">Waiting for page console</p>
            </div>
          </div>
        </div>
        <div class="appz-actions">
          <button id="appz-maximize" type="button" aria-label="Expand panel to full window">Maximize</button>
          <button id="appz-copy-all" type="button" aria-label="Copy visible logs">Copy All</button>
          <button id="appz-clear" type="button" aria-label="Clear logs">Clear</button>
          <button id="appz-toggle" type="button" aria-label="Minimize panel">Minimize</button>
        </div>
      </header>
      <div class="appz-toolbar">
        <label class="appz-search">
          <input
            id="appz-search"
            type="search"
            placeholder="Filter logs or errors"
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck="false"
          />
        </label>
        <div class="appz-meta">
          <span id="appz-count">0 logs</span>
          <span id="appz-status-badge" class="appz-badge" data-status="waiting">Listening</span>
        </div>
      </div>
      <div class="appz-filterbar">
        <div class="appz-chip-group">
          <button class="appz-chip is-active" type="button" data-filter-group="source" data-filter-value="all" aria-pressed="true">All Sources</button>
          <button class="appz-chip" type="button" data-filter-group="source" data-filter-value="page" aria-pressed="false">Page</button>
          <button class="appz-chip" type="button" data-filter-group="source" data-filter-value="network" aria-pressed="false">API</button>
          <button class="appz-chip" type="button" data-filter-group="source" data-filter-value="content" aria-pressed="false">Helper</button>
        </div>
        <div class="appz-chip-group">
          <button class="appz-chip is-active" type="button" data-filter-group="level" data-filter-value="all" aria-pressed="true">All Levels</button>
          <button class="appz-chip" type="button" data-filter-group="level" data-filter-value="info" aria-pressed="false">Info</button>
          <button class="appz-chip" type="button" data-filter-group="level" data-filter-value="error" aria-pressed="false">Errors</button>
          <button class="appz-chip" type="button" data-filter-group="level" data-filter-value="warn" aria-pressed="false">Warnings</button>
        </div>
      </div>
      <div id="logs" aria-live="polite">
        <div class="appz-empty">Console activity will appear here.</div>
      </div>
    </section>
    <button id="appz-taskbar" type="button" aria-label="Restore Appzillon Console Helper">
      <span class="appz-taskbar-logo">
        <img src="${LOGO_URL}" alt="" />
      </span>
      <span class="appz-taskbar-copy">
        <span class="appz-taskbar-title">Appzillon Console Helper</span>
        <span class="appz-taskbar-subtitle"><span id="appz-taskbar-count">0</span> logs</span>
      </span>
    </button>
  `;

  document.body.appendChild(panelHost);

  const panel = document.getElementById(PANEL_ID);
  const taskbar = document.getElementById("appz-taskbar");
  const maximizeButton = document.getElementById("appz-maximize");
  const copyAllButton = document.getElementById("appz-copy-all");
  const clearButton = document.getElementById("appz-clear");
  const toggleButton = document.getElementById("appz-toggle");
  const searchInput = document.getElementById("appz-search");

  maximizeButton.addEventListener("click", () => {
    toggleMaximize(panel, maximizeButton);
  });

  copyAllButton.addEventListener("click", () => {
    copyVisibleLogs(copyAllButton);
  });

  clearButton.addEventListener("click", () => {
    entries.length = 0;
    postToExtension({ type: "appz:clearEntries" });
    renderLogs();
  });

  toggleButton.addEventListener("click", () => {
    toggleMinimize();
  });

  taskbar.addEventListener("click", () => {
    setMinimizedState(false);
  });

  searchInput.addEventListener("input", renderLogs);

  bindFilterButtons();
  bindDragging(panel);
  updateStatusUi();
  setOverlayVisibility(overlayEnabled);
  setMinimizedState(false);
  renderLogs();
}

function mountPanelWhenReady() {
  if (document.body) {
    buildPanel();
    return;
  }

  const observer = new MutationObserver(() => {
    if (!document.body) {
      return;
    }

    observer.disconnect();
    buildPanel();
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
}

function init() {
  patchConsole();
  listenToPageConsole();
  listenToExtensionMessages();
  injectPageConsoleBridge();
  mountPanelWhenReady();
  postToExtension({
    type: "appz:updateStatus",
    status: bridgeStatus,
    overlayEnabled,
  });
  originalConsole.log("Appzillon Helper Loaded");
}

init();
