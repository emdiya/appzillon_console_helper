# Appzillon Console Helper

Chrome extension for debugging Appzillon web applications.

It has two UIs:

- An in-page overlay injected into Appzillon pages
- A Chrome side panel that acts like the main extension application view

It captures:

- `console.log`, `console.info`, `console.warn`, `console.error`
- uncaught errors
- unhandled promise rejections
- `fetch` requests and responses
- `XMLHttpRequest` requests and responses

## Project Structure

```text
appzillon-console-helper/
├── manifest.json
├── background.js
├── content.js
├── page-bridge.js
├── panel.css
├── sidepanel.html
├── sidepanel.css
├── sidepanel.js
├── appzillon_console.png
└── README.md
```

## File Responsibilities

### `manifest.json`

Extension entrypoint and wiring.

- defines the content script
- defines the background service worker
- defines the Chrome side panel
- exposes web-accessible resources like the injected bridge and PNG logo

### `background.js`

Shared runtime state manager.

- stores logs per browser tab
- stores connection status per tab
- stores overlay visibility state per tab
- broadcasts updates to the side panel

### `content.js`

Injected overlay controller.

- renders the floating Appzillon helper UI
- receives page logs from `page-bridge.js`
- supports filtering, copy, minimize, maximize, taskbar mode
- sends captured entries to `background.js`
- responds to side panel commands like clear logs and show/hide overlay

### `page-bridge.js`

Runs in the actual web page context.

- patches browser console methods
- patches `fetch`
- patches `XMLHttpRequest`
- emits structured events back to the content script

This file exists because many Appzillon pages use strict CSP, so page-context logging is more reliable through a real injected file than inline script text.

### `panel.css`

Styles for the in-page overlay helper.

### `sidepanel.html`

Markup for the Chrome side panel application UI.

### `sidepanel.css`

Styles for the side panel UI.

### `sidepanel.js`

Side panel controller.

- reads active tab state from `background.js`
- renders logs for the selected tab
- copies and clears logs
- controls overlay visibility

### `appzillon_console.png`

Logo used for:

- extension icon
- side panel branding
- in-page overlay branding

## Runtime Flow

### Overlay Flow

1. Chrome injects `content.js` and `panel.css`
2. `content.js` injects `page-bridge.js` into the real page
3. `page-bridge.js` captures console/API activity
4. events are sent to `content.js`
5. `content.js` renders the overlay and forwards entries to `background.js`

### Side Panel Flow

1. User opens the extension side panel
2. `sidepanel.js` asks `background.js` for the active tab state
3. `background.js` returns stored logs/status for that tab
4. side panel updates live as new entries arrive

## Features

### In-Page Overlay

- floating console panel
- filter by source and level
- copy one log or all visible logs
- minimize to taskbar
- maximize to full window
- real Appzillon page logo

### Side Panel

- application-style extension UI
- active-tab log viewer
- clear logs
- copy logs
- hide/show in-page overlay

## Installation

1. Open `chrome://extensions`
2. Enable `Developer mode`
3. Click `Load unpacked`
4. Select the extension project folder

## Development

After code changes:

1. Save files
2. Reload the extension in `chrome://extensions`
3. Refresh the Appzillon page

## Testing Against AppziilonWebProject

Typical local run:

```sh
cd <AppziilonWebProject-root>
docker compose --env-file .env.dev up --build
```

Then:

1. Reload the extension
2. Refresh the AppziilonWebProject page
3. Open the side panel from the extension icon
4. Use the app normally

## License

Copyright (c) [Em Diya, Software Engineer](https://www.emdiya.com/)

All rights reserved.

See [LICENSE](/Users/kalidy/dev/frontend/appzillon-console-helper/LICENSE).

## Notes

- The side panel is now the best primary UI for long debugging sessions.
- The in-page overlay is useful when you want logs directly inside Appzillon screens.
- DevTools still provides live expandable objects; this extension shows serialized snapshots for captured objects.
