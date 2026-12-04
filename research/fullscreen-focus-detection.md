# Research: fullscreen, game, presentation, and OS Focus detection on macOS and Windows without extra permissions

Issue: yw0nam/YUI#2338 (`wayfinder:research`)
Scope: facts only; no design recommendation for YUI.

Verification legend:
- **[V]** verified: primary documentation or local macOS SDK header / YUI source read directly in this session, with URL or path cited.
- **[U]** unverified: page returned 404 or title-only, local crate source absent, or runtime OS behavior requires hardware measurement.

---

## 1. Current YUI State (`src-tauri/`)

- **Polling loop (`src-tauri/src/os_event_watcher/mod.rs`) [V]**: Polls every 5 s (`POLL_INTERVAL`, line 28) and emits `os_idle_tick` containing `os_idle_ms`, `frontmost_app`, and `frontmost_title` (`OsEventData`, lines 41–52). Exposes `list_windows` and `window_bounds` (lines 110–145). Carries no fullscreen, presentation, Focus, or screen-lock field.
- **macOS watcher (`src-tauri/src/os_event_watcher/macos.rs`) [V]**: Uses `CGEventSourceSecondsSinceLastEventType` (line 32), `CGWindowListCopyWindowInfo` (`kCGWindowNumber`, `kCGWindowOwnerPID`, `kCGWindowOwnerName`, `kCGWindowName`, `kCGWindowLayer`, `kCGWindowBounds`, lines 34–68), `CGEventSourceButtonState` (line 41), and `proc_pidpath` (line 81). `CGSessionCopyCurrentDictionary` appears only in unit tests (lines 414–420). Absent: `NSWorkspace`, `CGDisplayBounds`, `currentSystemPresentationOptions`, `INFocusStatusCenter`, and any screen-lock query.
- **Windows watcher (`src-tauri/src/os_event_watcher/windows.rs`) [V]**: Uses `GetLastInputInfo` + `GetTickCount` (lines 122–139), `GetForegroundWindow` + `GetWindowThreadProcessId` + `QueryFullProcessImageNameW` (lines 157–189), `EnumWindows` + `DwmGetWindowAttribute` (`DWMWA_CLOAKED`, `DWMWA_EXTENDED_FRAME_BOUNDS`) + `MonitorFromWindow` + `GetDpiForMonitor` (lines 18–36, 204–297). Absent: `SHQueryUserNotificationState`, `GetMonitorInfo`, `IsZoomed`, and elevation/UIPI checks.
- **Dependencies & entitlements (`src-tauri/Cargo.toml`, `src-tauri/Entitlements.plist`, `src-tauri/src/screenshot.rs`) [V]**:
  - `Entitlements.plist` declares only `com.apple.security.device.audio-input = true` (lines 5–6).
  - `screenshot.rs:15,76` gates screen capture on `ScreenCaptureAccess.preflight()`; `macos.rs:359–366` reads `kCGWindowName` without a preflight gate.
  - `Cargo.toml:77` configures `windows` `0.61` without `Win32_UI_Shell`; `Cargo.toml:86` configures `objc2-app-kit` `0.3` with `NSWindow`, `NSResponder`, `NSScreen`, `NSGraphics` (without `NSApplication`).

---

## 2. Windows Detection

### 2.1 `SHQueryUserNotificationState` (`Shell32`)

- **API contract [V]**: `SHQueryUserNotificationState(pquns)` (Windows Vista+ desktop apps, `Shell32`) returns `S_OK` or an `HRESULT` error (`https://learn.microsoft.com/en-us/windows/win32/api/shellapi/nf-shellapi-shqueryusernotificationstate`). Microsoft guidance states: *"Notifications should only be displayed if this API returns QNS_ACCEPTS_NOTIFICATIONS"* (note: the remarks print `QNS_ACCEPTS_NOTIFICATIONS`, a typo for enum member `QUNS_ACCEPTS_NOTIFICATIONS`) and *"If this function returns QUNS_QUIET_TIME, notifications should be displayed only if critical."* Requires no special manifest capability or elevation in documentation.
- **Enum states (`QUERY_USER_NOTIFICATION_STATE`) [V]** (`https://learn.microsoft.com/en-us/windows/win32/api/shellapi/ne-shellapi-query_user_notification_state`):
  - `QUNS_NOT_PRESENT`: A screen saver is displayed, the machine is locked, or a nonactive Fast User Switching session is in progress.
  - `QUNS_BUSY`: *"A full-screen application is running or Presentation Settings are applied."*
  - `QUNS_RUNNING_D3D_FULL_SCREEN`: *"A full-screen (exclusive mode) Direct3D application is running."*
  - `QUNS_PRESENTATION_MODE`: *"The user has activated Windows presentation settings to block notifications and pop-up messages."*
  - `QUNS_ACCEPTS_NOTIFICATIONS`: *"None of the other states are found"* (notifications can be displayed freely).
  - `QUNS_QUIET_TIME`: Introduced in Windows 7; covers only the first hour after a new user's first logon or an OS upgrade/clean install (not Windows 10/11 Focus Assist or Focus sessions). No deprecation note appears on the page.
  - `QUNS_APP`: Introduced in Windows 8; *"A Windows Store app is running."*
- **`windows` crate feature [U]**: `windows-0.61` crate source was not cached locally; the exact feature name exposing `SHQueryUserNotificationState` (expected `Win32_UI_Shell`) must be confirmed when editing `Cargo.toml`.

### 2.2 Borderless Fullscreen & Multi-Monitor Bounds

- **Bounds & monitor APIs [V]**:
  - `GetForegroundWindow` returns the foreground `HWND`, or `NULL` such as when a window is losing activation (`https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getforegroundwindow`).
  - `GetWindowRect` may include invisible resize borders on Vista+ and is DPI-virtualized; Microsoft docs direct callers to `DwmGetWindowAttribute` with `DWMWA_EXTENDED_FRAME_BOUNDS` for visible window bounds in screen space (`https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getwindowrect`, `dwmapi/ne-dwmwindowattribute`). YUI already calls `DWMWA_EXTENDED_FRAME_BOUNDS` in `windows.rs:281–297`.
  - `MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST)` resolves the window's monitor (`https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-monitorfromwindow`).
  - `MONITORINFO` provides `rcMonitor` (full display monitor rectangle in virtual-screen coordinates) and `rcWork` (work area rectangle excluding taskbars/appbars) (`https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-monitorinfo`).
- **Borderless fullscreen & elevated-window limits [U]**:
  - Comparing a foreground window's `DWMWA_EXTENDED_FRAME_BOUNDS` against its monitor's `rcMonitor` is a geometric heuristic for borderless fullscreen (not guaranteed by a dedicated Win32 fullscreen flag).
  - The Microsoft UIPI documentation page returned HTTP 404; Mandatory Integrity Control docs (`https://learn.microsoft.com/en-us/windows/win32/secauthz/mandatory-integrity-control` [V]) establish that lower-integrity processes cannot write to higher-integrity objects, while whether reading `DWMWA_EXTENDED_FRAME_BOUNDS` or `GetForegroundWindow` on an elevated game/admin window degrades or succeeds remains **[U]** for runtime measurement on Windows.

### 2.3 Windows 10/11 Focus Assist & Focus Sessions

- **Public Win32/WinRT Focus state API [V / U]**: No public Win32 or WinRT API for reading Windows 10/11 Focus Assist or Windows 11 Focus Session state was found in the fetched Microsoft Learn pages. `Windows.UI.Notifications.Management.UserNotificationListener` (`https://learn.microsoft.com/en-us/uwp/api/windows.ui.notifications.management.usernotificationlistener` [V]) requires explicit user permission (`RequestAccessAsync`) and manages notification access rather than reading Focus state. Whether Windows 11 Focus triggers `QUNS_BUSY` or leaves `SHQueryUserNotificationState` at `QUNS_ACCEPTS_NOTIFICATIONS` requires Windows hardware measurement **[U]**.

---

## 3. macOS Detection

### 3.1 `CGWindowListCopyWindowInfo` & `CGDisplayBounds` (Fullscreen / Bounds)

- **API behavior [V]**:
  - `CGWindowListCopyWindowInfo` (`CoreGraphics`) returns window dictionaries in current user session front-to-back order for `kCGWindowListOptionOnScreenOnly` (SDK `CGWindow.h:145,170–172`; Apple docs `https://developer.apple.com/documentation/coregraphics/cgwindowlistcopywindowinfo(_:_:)`).
  - `CGDisplayBounds` returns the display bounds in global display coordinate space (`https://developer.apple.com/documentation/coregraphics/cgdisplaybounds(_:)`).
  - `CGWindow.h:115–119` defines `kCGWindowName` as *"If present, the name of the window"*, and Apple docs note *"few applications set the Quartz window name"*. Neither the SDK header nor the fetched Apple documentation mentions Screen Recording permission text.
- **Zero-permission scope [U]**: Whether reading `kCGWindowBounds`, `kCGWindowOwnerPID`, `kCGWindowLayer`, or `kCGWindowName` on another app's window returns values or strips fields when macOS Screen Recording permission is denied was not verified in primary docs fetched here and must be tested empirically on macOS with Screen Recording off.

### 3.2 `NSApplication.currentSystemPresentationOptions`

- **API contract [V]**: `NSApplication.shared.currentSystemPresentationOptions` (macOS 10.6+, SDK `NSApplication.h:333`, Apple docs `https://developer.apple.com/documentation/appkit/nsapplication/currentsystempresentationoptions`) returns the presentation options currently put into effect by the active application. No permission prompt or entitlement is stated in the fetched docs.
- **Flags (`NSApplication.h:136–166`) [V]**: Includes `NSApplicationPresentationAutoHideDock` (`1 << 0`), `NSApplicationPresentationHideDock` (`1 << 1`), `NSApplicationPresentationHideMenuBar` (`1 << 3`), and `NSApplicationPresentationFullScreen` (`1 << 10`, macOS 10.7+).

### 3.3 Screen Lock (`CGSessionCopyCurrentDictionary`)

- **SDK keys [V]**: `CGSessionCopyCurrentDictionary` (SDK `CGSession.h:23–51`) defines `kCGSessionUserIDKey`, `kCGSessionUserNameKey`, `kCGSessionConsoleSetKey`, `kCGSessionOnConsoleKey`, and `kCGSessionLoginDoneKey`.
- **`CGSSessionScreenIsLocked` [V absent / U]**: Searching `CoreGraphics.framework` and `PrivateFrameworks` in macOS SDK 26.2 returned zero occurrences of `CGSSessionScreenIsLocked`; no fetched primary Apple page documents a public `CGSessionCopyCurrentDictionary` lock key. Screen-lock detection on macOS therefore has no public CoreGraphics key verified here (AppKit/DistributedNotificationCenter screen-lock notifications were not researched in this pass).

### 3.4 OS Focus (`INFocusStatusCenter`)

- **Requires explicit user authorization (NOT zero-permission) [V]**: `INFocusStatusCenter` (macOS 12.0+, SDK `INFocusStatusCenter.h:18–31`, Apple docs `https://developer.apple.com/documentation/intents/infocusstatuscenter`) exposes `authorizationStatus` (`NotDetermined`, `Restricted`, `Denied`, `Authorized`) and `requestAuthorization(completionHandler:)`, whose discussion explicitly states: *"The first time you make this request, the system prompts the user to grant or deny permission."* `INFocusStatus.h:20` defines `@property (readonly, copy, nullable) NSNumber *isFocused`.
- **Entitlement & Info.plist key [U]**: Apple documentation pages for `com.apple.developer.focus-status`, `com.apple.developer.usernotifications.communication`, and `NSFocusStatusUsageDescription` body text returned HTTP 404 or title-only; exact entitlement requirements for macOS Focus remain unverified.

---

## 4. Open Items for Hardware Verification

1. **Windows hardware check (`SHQueryUserNotificationState` + borderless/elevated windows)**: Log `SHQueryUserNotificationState` and `DWMWA_EXTENDED_FRAME_BOUNDS` vs `rcMonitor` across Focus Assist, Windows 11 Focus sessions, exclusive Direct3D fullscreen, borderless fullscreen, Presentation mode, and an elevated foreground window.
2. **macOS Screen-Recording-off check**: On macOS with Screen Recording denied, verify which `CGWindowListCopyWindowInfo` keys (`kCGWindowBounds`, `kCGWindowOwnerPID`, `kCGWindowLayer`, `kCGWindowName`) remain populated for foreground fullscreen and non-fullscreen apps, and compare against `NSApplication.currentSystemPresentationOptions`.
3. **macOS screen-lock & Focus entitlement**: If needed for etiquette rules, check public screen-lock notifications (`NSWorkspace` / `NSDistributedNotificationCenter`) and Apple's Focus entitlement portal docs directly.
