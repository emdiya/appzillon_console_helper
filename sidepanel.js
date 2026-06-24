const panelStatus = document.getElementById("panel-status");
const panelTabTitle = document.getElementById("panel-tab-title");
const panelCount = document.getElementById("panel-count");
const panelLogs = document.getElementById("panel-logs");
const panelSearch = document.getElementById("panel-search");
const overlayButton = document.getElementById("panel-overlay");
const copyButton = document.getElementById("panel-copy");
const clearButton = document.getElementById("panel-clear");

let activeTabId = null;
let currentState = {
  status: "waiting",
  entries: [],
  overlayEnabled: true,
};

function formatCount(count) {
  return `${count} ${count === 1 ? "log" : "logs"}`;
}

function buildEntryText(entry) {
  return `[${entry.time}] [${entry.source.toUpperCase()}] [${entry.type.toUpperCase()}]\n${entry.message}`;
}

function getFilteredEntries() {
  const query = panelSearch.value.trim().toLowerCase();
  return currentState.entries.filter((entry) =>
    entry.message.toLowerCase().includes(query)
  );
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    const original = button.textContent;
    button.textContent = "Copied";
    window.setTimeout(() => {
      button.textContent = original;
    }, 1200);
  } catch {
    const original = button.textContent;
    button.textContent = "Failed";
    window.setTimeout(() => {
      button.textContent = original;
    }, 1200);
  }
}

function render() {
  const filteredEntries = getFilteredEntries();
  panelLogs.innerHTML = "";
  panelCount.textContent = formatCount(filteredEntries.length);
  overlayButton.textContent = currentState.overlayEnabled ? "Hide Overlay" : "Show Overlay";
  panelStatus.textContent =
    currentState.status === "connected"
      ? "Connected to the active Appzillon tab"
      : "Waiting for logs from the active tab";

  if (!filteredEntries.length) {
    const empty = document.createElement("div");
    empty.className = "panel-empty";
    empty.textContent = "Logs from the active Appzillon tab will appear here.";
    panelLogs.appendChild(empty);
    return;
  }

  filteredEntries.forEach((entry) => {
    const row = document.createElement("article");
    row.className = `panel-log panel-log-${entry.type}`;

    const meta = document.createElement("div");
    meta.className = "panel-log-meta";

    const metaText = document.createElement("span");
    metaText.textContent = `${entry.source.toUpperCase()} • ${entry.type.toUpperCase()} • ${entry.time}`;

    const copy = document.createElement("button");
    copy.className = "panel-log-copy";
    copy.type = "button";
    copy.textContent = "Copy";
    copy.addEventListener("click", () => copyText(buildEntryText(entry), copy));

    meta.append(metaText, copy);

    const message = document.createElement("pre");
    message.className = "panel-log-message";
    message.textContent = entry.message;

    row.append(meta, message);
    panelLogs.appendChild(row);
  });
}

async function loadActiveTabState() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTabId = tab && typeof tab.id === "number" ? tab.id : null;
  panelTabTitle.textContent = tab && tab.title ? tab.title : "No active tab";

  if (activeTabId === null) {
    currentState = { status: "waiting", entries: [], overlayEnabled: true };
    render();
    return;
  }

  const response = await chrome.runtime.sendMessage({
    type: "appz:getState",
    tabId: activeTabId,
  });

  currentState = response && response.state ? response.state : { status: "waiting", entries: [], overlayEnabled: true };
  render();
}

chrome.runtime.onMessage.addListener((message) => {
  if (message.type !== "appz:stateUpdate") {
    return;
  }

  if (message.tabId !== activeTabId) {
    return;
  }

  currentState = message.state;
  render();
});

chrome.tabs.onActivated.addListener(() => {
  loadActiveTabState().catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tabId !== activeTabId) {
    return;
  }

  if (changeInfo.title) {
    panelTabTitle.textContent = changeInfo.title;
  } else if (tab && tab.title) {
    panelTabTitle.textContent = tab.title;
  }
});

panelSearch.addEventListener("input", render);

copyButton.addEventListener("click", () => {
  const payload = getFilteredEntries().map(buildEntryText).join("\n\n") || "No logs available.";
  copyText(payload, copyButton);
});

clearButton.addEventListener("click", async () => {
  if (activeTabId === null) {
    return;
  }

  await chrome.tabs.sendMessage(activeTabId, { type: "appz:clearOverlayLogs" }).catch(() => {});
});

overlayButton.addEventListener("click", async () => {
  if (activeTabId === null) {
    return;
  }

  await chrome.tabs.sendMessage(activeTabId, {
    type: "appz:setOverlayVisibility",
    enabled: !currentState.overlayEnabled,
  }).catch(() => {});
});

loadActiveTabState().catch(() => {
  currentState = { status: "waiting", entries: [], overlayEnabled: true };
  render();
});
