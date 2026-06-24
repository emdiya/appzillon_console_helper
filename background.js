const MAX_ENTRIES = 250;
const tabState = new Map();

function getDefaultState() {
  return {
    status: "waiting",
    entries: [],
    overlayEnabled: true,
    updatedAt: null,
  };
}

function getTabState(tabId) {
  if (!tabState.has(tabId)) {
    tabState.set(tabId, getDefaultState());
  }

  return tabState.get(tabId);
}

function pushEntry(tabId, entry) {
  const state = getTabState(tabId);
  state.entries.push(entry);

  if (state.entries.length > MAX_ENTRIES) {
    state.entries.shift();
  }

  state.updatedAt = Date.now();
}

function broadcastState(tabId) {
  const state = getTabState(tabId);
  chrome.runtime.sendMessage({
    type: "appz:stateUpdate",
    tabId,
    state,
  }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(() => {
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: true })
      .catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabState.delete(tabId);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender.tab && typeof sender.tab.id === "number" ? sender.tab.id : null;

  if (message.type === "appz:logEntry" && tabId !== null) {
    pushEntry(tabId, message.entry);
    broadcastState(tabId);
    return false;
  }

  if (message.type === "appz:updateStatus" && tabId !== null) {
    const state = getTabState(tabId);
    state.status = message.status;
    if (typeof message.overlayEnabled === "boolean") {
      state.overlayEnabled = message.overlayEnabled;
    }
    state.updatedAt = Date.now();
    broadcastState(tabId);
    return false;
  }

  if (message.type === "appz:updateOverlay" && tabId !== null) {
    const state = getTabState(tabId);
    state.overlayEnabled = message.overlayEnabled;
    state.updatedAt = Date.now();
    broadcastState(tabId);
    return false;
  }

  if (message.type === "appz:clearEntries" && tabId !== null) {
    const state = getTabState(tabId);
    state.entries = [];
    state.updatedAt = Date.now();
    broadcastState(tabId);
    return false;
  }

  if (message.type === "appz:getState") {
    const targetTabId = typeof message.tabId === "number" ? message.tabId : null;
    sendResponse({
      state: targetTabId !== null ? getTabState(targetTabId) : getDefaultState(),
    });
    return true;
  }

  return false;
});
