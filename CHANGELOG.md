# Changelog

All notable changes to this project will be documented in this file.

## [1.1.0] - 2026-06-26

### Added

- Appzillon function tracing for `apz.app.*` assignments and callback-style functions
- Function registration and function call logs in the `Functions` filter
- JSON syntax highlighting for object log payloads in the overlay and side panel
- Structured JSON copy for object-based logs
- Nested JSON string parsing during copy, so stringified payload fields copy as real JSON objects and arrays
- Selectable log rows with `Copy Selected` support in both the overlay and side panel

### Changed

- Moved `page-bridge.js` injection to Chrome `MAIN` world at `document_start` for earlier Appzillon hook coverage
- Improved source filtering so function logs still appear in the `Functions` filter even when entries vary in source metadata
- Enhanced copy behavior to preserve object log context in formatted JSON output

## [1.0.0] - 2026-06-24

### Added

- Initial Chrome extension structure for Appzillon Console Helper
- In-page overlay helper for Appzillon web projects
- Chrome side panel application UI
- Page-context bridge for capturing Appzillon console activity
- API capture for `fetch` and `XMLHttpRequest`
- Support for:
  - `console.log`
  - `console.info`
  - `console.warn`
  - `console.error`
  - uncaught errors
  - unhandled promise rejections
- Filtering by source, level, and search text
- Copy actions for single logs and visible log sets
- Overlay maximize, restore, minimize, and taskbar-style launcher
- Side panel control for showing and hiding the overlay
- Extension icon and branding using `appzillon_console.png`
- Project documentation in `README.md`
- License file
- GitHub funding metadata in `.github/FUNDING.yml`

### Notes

- This is the initial public release of Appzillon Console Helper.
