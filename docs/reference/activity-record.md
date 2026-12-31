---
description: "The YUI activity record: a local, encrypted list of front windows and idle periods, with its key, retention and deletion."
---

# Activity Record

The activity record is a local, encrypted list of the window in front and of the idle periods of this computer. It has one switch, `privacy.noticing.enabled`, and it also follows `privacy.noticing.paused` and `privacy.excluded_apps`.

::: warning
The record holds app names and window titles. Titles can contain sensitive text, such as document names and page titles. Each day of records is kept for 14 days.
:::

Only the Rust shell writes the record, from the OS event watcher's poll. The code is in `src-tauri/src/activity_record/`.

## What is recorded

The watcher samples the front window and the idle time every 5 seconds. A sample holds an app name, a window title and an idle time, and no other field.

The record writes only when something changes:

| Type | Written when |
| --- | --- |
| `app_change` | The app or the window title differs from the previous sample |
| `idle_start` | Idle time reaches 5 minutes |
| `idle_end` | Input returns after an idle start |
| `gap` | A span the record skipped ends. It has no app or title |

Idle entries carry the app and the title in front at the moment of the change.

Each app name and title is cut to 256 characters.

On macOS, window titles need the Screen Recording permission. Without it, entries carry the app alone. `titles_readable` in the status reports whether titles can be read.

## What is never recorded

- Anything beyond the app name, the window title and the idle time. The sample has no field for window contents, keystrokes or screenshots.
- Any entry of an excluded app. The app is not written, and reads leave it out.
- Anything while the switch is off, the record is paused, or an excluded app is in front.

## When nothing is written

- **Switch off.** The record opens only when main configures it on. Until then nothing is read from the keychain and nothing is written.
- **Before main configures it.** Only the main window may send the configuration. Main sends it at boot and each time the switch, the pause or the excluded apps change.
- **Paused.** Nothing is written, and the skipped span is marked with a gap.
- **An excluded app in front.** Nothing is written. The name matches case-insensitively and ignores surrounding spaces.
- **Other platforms.** There is no key store, so the record never opens.

## Where it is kept

- `<app data dir>/activity/gen-<ms>/activity_YYYY-MM-DD.enc`. A generation is one folder with its own key. There is one file per local day.
- The day is the local date in the log time zone, from `YUI_LOG_TZ` when it is set.
- Each line holds one record. The record is JSON encrypted with XChaCha20-Poly1305 under a random 24-byte nonce, and the line is the base64 of the nonce and the ciphertext.
- A torn last line is skipped on read. The next write starts on a fresh line.

## The key

- Each generation has 32 random bytes. The key is kept under the service `com.yui.desktop.activity`, with the generation name as the account.
- On macOS the key is in the login keychain. On Windows it is in Credential Manager with local-machine persistence, so it does not roam with the profile.
- The key is read when the record opens, which is the first keychain access.
- If a key cannot be saved, no generation opens and the record stays off.
- An ad hoc signed macOS build has no stable identity, so macOS can ask for the login password when an updated build reads the key ([Apple Developer Forums](https://developer.apple.com/forums/thread/734689)).
- **When the key cannot be read**, whether it is missing or the read fails, the record starts a fresh generation with a fresh key. The old folder stays closed and its entries are not loaded. The status reports `opened_new: true`.
- The old folder goes with its key once none of its day files is left. That happens when the 14 days pass.

## Keeping 14 days

- Retention is 14 days.
- The record prunes on each configure, and on the first sample of each local day.
- Pruning deletes day files past the cutoff and temporary files. It deletes a generation folder with no day file left, and its key.
- Entries past the cutoff leave memory.
- Turning the switch off or pausing keeps what is recorded until its 14 days pass. Excluding an app hides its earlier entries from reads and leaves them on disk until then.

## Reading the record

- `activity_recent(minutes)` returns the entries of the current generation in the span, without excluded apps.
- `activity_similar(title)` returns up to 5 window entries from earlier days. An exact title match comes first. For a title of at least 3 words, entries that share at least half of its words follow. A leading unread count such as `(3)` is ignored.
- `activity_search(query, limit)` returns window entries whose app or title contains the query, ignoring case, newest first. Excluded apps never match.
- `activity_status()` returns `on`, `failed`, `paused`, `opened_new` and `titles_readable`. `failed` says that the record was turned on and could not open. The `activity-status` event carries the same fields after each configure, and within 5 seconds when the permission for titles changes.
- `activity_facts({ app, title })` returns `{ worked_minutes, days_seen }` for the front window.

Who reads:

- The noticing source reads `recent`, `similar` and `facts`.
- `yui.activity.search` lets the connected agent search every kept day without asking you, while the switch is on, paused or not. It returns at most 20 rows per call, each with the local time, the app and the title. What it returns goes to the agent's backend, where deleting the record does not reach it.
- The capability file `src-tauri/capabilities/activity.json` gives `main` and every `pet-*` window the read, facts, search, delete and status commands. Configure stays with main.

## Facts

`activity_facts` answers from memory only: the poll samples and the current generation's entries.

- `worked_minutes` is the present stretch from its first counted sample to the last input (`now - idle_ms`).
- A pause of 10 minutes or more between inputs starts a new stretch, and so do 10 minutes without a counted sample (sleep, the record off or paused, or an excluded app in front).
- A short visit to an excluded app does not end the stretch. A sample without an idle time changes nothing. A delete starts it anew, and after an app start it is 0.
- `days_seen` is the number of local days, today included, with an `app_change` entry of that app and the same title under `normalized_title`.
- An excluded app answers 0 for both.

## Deleting from a time on

`activity_delete_since({ms})` removes every entry at or after `ms`.

- It opens every day file, of every generation, dated from the day before the span's start.
- Each file is rewritten with its own key. The kept lines go to a temporary file in the same folder, which then replaces the file.
- A day file whose key cannot be read is removed whole.
- A file that cannot be read or written counts as a failure. The command then answers `activity delete incomplete`.
- The `activity-deleted` event fires after every delete, a partial one included.
- Entries at or after `ms` leave memory even when a file failed.
- If the folder cannot be listed for another reason, the command answers the same error and memory is not changed.
- Recording goes on after a delete. The transition detector resets, so the next sample is written.
- A delete covers this record only. Turn records are kept separately for their own 14 days and keep app names without window titles.

## The plain-text folder

The `witness/` folder under the app data directory is removed at start. Nothing reads it. 

## Platform notes

The two platforms answer slightly different questions. macOS reports what sits in front, and Windows reports what holds focus.

| Platform | Front window source | Meaning |
| --- | --- | --- |
| macOS | Topmost on-screen layer-0 window | The topmost window of a non-YUI app that is not a system helper |
| Windows | `GetForegroundWindow()` | The focused window. It is none for shell chrome and for YUI itself. The app is the process base name |
| Other | None | No records |

On macOS, helpers are matched on the executable's base name, not on the display name. The helper names are `WindowManager`, `Dock`, `ControlCenter`, `NotificationCenter`, `Spotlight`, `Screenshot` and `screencaptureui`.
