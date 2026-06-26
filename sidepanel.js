const panelStatus = document.getElementById("panel-status");
const panelTabTitle = document.getElementById("panel-tab-title");
const panelCount = document.getElementById("panel-count");
const panelLogs = document.getElementById("panel-logs");
const panelSearch = document.getElementById("panel-search");
const overlayButton = document.getElementById("panel-overlay");
const copyButton = document.getElementById("panel-copy");
const copySelectedButton = document.getElementById("panel-copy-selected");
const clearButton = document.getElementById("panel-clear");
const activeFilters = {
  source: "all",
};
const selectedEntryIds = new Set();

let activeTabId = null;
let currentState = {
  status: "waiting",
  entries: [],
  overlayEnabled: true,
};

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function highlightJson(value) {
  const jsonText = escapeHtml(JSON.stringify(value, null, 2));
  return jsonText.replace(
    /("(?:\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+\-]?\d+)?/g,
    (match, stringToken, keySuffix, literalToken) => {
      if (stringToken && keySuffix) {
        return `<span class="panel-json-key">${stringToken}</span><span class="panel-json-punctuation">:</span>`;
      }

      if (stringToken) {
        return `<span class="panel-json-string">${stringToken}</span>`;
      }

      if (literalToken === "true" || literalToken === "false") {
        return `<span class="panel-json-boolean">${match}</span>`;
      }

      if (literalToken === "null") {
        return `<span class="panel-json-null">${match}</span>`;
      }

      return `<span class="panel-json-number">${match}</span>`;
    }
  );
}

function renderEntryParts(container, entry) {
  const parts = Array.isArray(entry.parts) ? entry.parts : [];

  if (!parts.length) {
    container.textContent = entry.message;
    return;
  }

  parts.forEach((part, index) => {
    if (part.kind === "json") {
      const block = document.createElement("code");
      block.className = "panel-log-json";
      block.innerHTML = highlightJson(part.value);
      container.appendChild(block);
    } else {
      const textNode = document.createElement("span");
      textNode.className = "panel-log-text";
      textNode.textContent =
        typeof part.text === "string" ? part.text : String(part.text);
      container.appendChild(textNode);
    }

    if (index < parts.length - 1) {
      container.appendChild(document.createTextNode("\n"));
    }
  });
}

function getFunctionPathFromParts(parts) {
  const functionPart = parts.find(
    (part) =>
      part &&
      part.kind === "text" &&
      typeof part.text === "string" &&
      part.text.startsWith("function=")
  );

  return functionPart ? functionPart.text.slice("function=".length) : "";
}

function getEntryHeadline(entry) {
  if (entry.label) {
    return entry.label;
  }

  if (entry.source === "appz") {
    const eventName = (entry.parts || []).find(
      (part) => part && part.kind === "text" && typeof part.text === "string"
    )?.text;
    const functionPath = getFunctionPathFromParts(entry.parts || []);
    const shortName = functionPath.split(".").filter(Boolean).pop() || "function";
    if (eventName === "APPZ FUNCTION REGISTERED") {
      return `Function Registered • ${shortName}`;
    }
    return `Function Call • ${shortName}`;
  }

  return `${entry.source.toUpperCase()} • ${entry.type.toUpperCase()}`;
}

function isFunctionEntry(entry) {
  if (!entry || typeof entry !== "object") {
    return false;
  }

  if (entry.source === "appz") {
    return true;
  }

  const label = typeof entry.label === "string" ? entry.label : "";
  if (label.includes("Function Call") || label.includes("Function Registered")) {
    return true;
  }

  const message = typeof entry.message === "string" ? entry.message : "";
  if (
    message.includes("APPZ FUNCTION CALL") ||
    message.includes("APPZ FUNCTION REGISTERED") ||
    message.includes("function=apz.app")
  ) {
    return true;
  }

  const parts = Array.isArray(entry.parts) ? entry.parts : [];
  return parts.some((part) => {
    if (!part || part.kind !== "text" || typeof part.text !== "string") {
      return false;
    }

    return (
      part.text === "APPZ FUNCTION CALL" ||
      part.text === "APPZ FUNCTION REGISTERED" ||
      part.text.startsWith("function=apz.app")
    );
  });
}

function matchesSourceFilter(entry) {
  if (activeFilters.source === "all") {
    return true;
  }

  if (activeFilters.source === "appz") {
    return isFunctionEntry(entry);
  }

  return entry.source === activeFilters.source;
}

function formatCount(count) {
  return `${count} ${count === 1 ? "log" : "logs"}`;
}

function buildEntryText(entry) {
  return `[${entry.time}] [${entry.source.toUpperCase()}] [${entry.type.toUpperCase()}]\n${entry.message}`;
}

function parseNestedJsonStrings(value, seen = new WeakSet()) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
      try {
        return parseNestedJsonStrings(JSON.parse(trimmed), seen);
      } catch {
        return value;
      }
    }

    return value;
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  if (seen.has(value)) {
    return value;
  }

  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => parseNestedJsonStrings(item, seen));
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, currentValue]) => [
      key,
      parseNestedJsonStrings(currentValue, seen),
    ])
  );
}

function buildStructuredCopyValue(entry) {
  const parts = Array.isArray(entry.parts) ? entry.parts : [];
  const hasJsonPart = parts.some((part) => part && part.kind === "json");

  if (!hasJsonPart) {
    return null;
  }

  return {
    label: getEntryHeadline(entry),
    time: entry.time,
    source: entry.source,
    level: entry.type,
    functionPath: getFunctionPathFromParts(parts) || null,
    parts: parts.map((part) =>
      part.kind === "json"
        ? { kind: "json", value: parseNestedJsonStrings(part.value) }
        : { kind: "text", text: typeof part.text === "string" ? part.text : String(part.text) }
    ),
  };
}

function stringifyPart(part) {
  if (!part || typeof part !== "object") {
    return String(part);
  }

  if (part.kind === "json") {
    try {
      return JSON.stringify(part.value, null, 2);
    } catch {
      return String(part.value);
    }
  }

  return typeof part.text === "string" ? part.text : String(part.text);
}

function buildJsonPayload(entry) {
  const structuredValue = buildStructuredCopyValue(entry);
  if (!structuredValue) {
    return "";
  }

  return JSON.stringify(structuredValue, null, 2);
}

function buildCopyPayload(entry) {
  return buildJsonPayload(entry) || buildEntryText(entry);
}

function getFilteredEntries() {
  const query = panelSearch.value.trim().toLowerCase();
  return currentState.entries.filter((entry) => {
    const matchQuery =
      entry.message.toLowerCase().includes(query) ||
      getEntryHeadline(entry).toLowerCase().includes(query);
    const matchSource = matchesSourceFilter(entry);

    return matchQuery && matchSource;
  });
}

function getSelectedEntries() {
  return getFilteredEntries().filter((entry) => selectedEntryIds.has(entry.id));
}

function toggleEntrySelection(entryId, selected) {
  if (selected) {
    selectedEntryIds.add(entryId);
  } else {
    selectedEntryIds.delete(entryId);
  }
}

function updateActiveFilterButtons() {
  document.querySelectorAll(".panel-chip").forEach((button) => {
    const filterGroup = button.dataset.filterGroup;
    const filterValue = button.dataset.filterValue;
    const isActive = activeFilters[filterGroup] === filterValue;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
}

function bindFilterButtons() {
  document.querySelectorAll(".panel-chip").forEach((button) => {
    button.addEventListener("click", () => {
      const filterGroup = button.dataset.filterGroup;
      const filterValue = button.dataset.filterValue;
      activeFilters[filterGroup] = filterValue;
      updateActiveFilterButtons();
      render();
    });
  });

  updateActiveFilterButtons();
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
    row.classList.toggle("is-selected", selectedEntryIds.has(entry.id));

    const meta = document.createElement("div");
    meta.className = "panel-log-meta";

    const metaStart = document.createElement("div");
    metaStart.className = "panel-log-meta-start";

    const selector = document.createElement("input");
    selector.className = "panel-log-select";
    selector.type = "checkbox";
    selector.checked = selectedEntryIds.has(entry.id);
    selector.setAttribute("aria-label", `Select ${getEntryHeadline(entry)}`);
    selector.addEventListener("change", () => {
      toggleEntrySelection(entry.id, selector.checked);
      row.classList.toggle("is-selected", selector.checked);
    });

    const metaText = document.createElement("span");
    metaText.textContent = `${getEntryHeadline(entry)} • ${entry.time}`;
    metaStart.append(selector, metaText);

    const copy = document.createElement("button");
    copy.className = "panel-log-copy";
    copy.type = "button";
    copy.textContent = "Copy";
    copy.addEventListener("click", () => {
      copyText(buildCopyPayload(entry), copy);
    });

    meta.append(metaStart, copy);

    const message = document.createElement("pre");
    message.className = "panel-log-message";
    renderEntryParts(message, entry);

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
  selectedEntryIds.forEach((entryId) => {
    if (!currentState.entries.some((entry) => entry.id === entryId)) {
      selectedEntryIds.delete(entryId);
    }
  });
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
  selectedEntryIds.forEach((entryId) => {
    if (!currentState.entries.some((entry) => entry.id === entryId)) {
      selectedEntryIds.delete(entryId);
    }
  });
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
bindFilterButtons();

copyButton.addEventListener("click", () => {
  const payload =
    getFilteredEntries()
      .map((entry) => buildCopyPayload(entry))
      .join("\n\n") || "No logs available.";
  copyText(payload, copyButton);
});

copySelectedButton.addEventListener("click", () => {
  const payload =
    getSelectedEntries()
      .map((entry) => buildCopyPayload(entry))
      .join("\n\n") || "No selected logs.";
  copyText(payload, copySelectedButton);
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
