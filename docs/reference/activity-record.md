# Activity Record

The activity record is a local, encrypted list of the window in front and of the idle periods of this computer. It has one switch, `privacy.noticing.enabled`, and it also follows `privacy.noticing.paused` and `privacy.excluded_apps`.

::: warning
The record holds app names and window titles. Titles can contain sensitive text, such as document names and page titles. Each day of records is kept for 14 days.
:::

Only the Rust shell writes the record, and only from the OS event watcher's poll.

## What is recorded

The watcher samples the front window and the idle time every 5 seconds (`src-tauri/src/os_event_watcher/mod.rs:33`, `mod.rs:236`). A sample holds an app name, a window title and an idle time, and no other field (`src-tauri/src/activity_record/record.rs:35-40`).

The record writes only when something changes:

| Type | Written when | Source |
| --- | --- | --- |
| `app_change` | The app or the window title differs from the previous sample | `record.rs:81-86` |
| `idle_start` | Idle time reaches 5 minutes | `record.rs:5`, `record.rs:68-79` |
| `idle_end` | Input returns after an idle start | `record.rs:72-79` |
| `gap` | A span the record skipped ends. It has no app or title | `store.rs:108-122` |

Idle entries carry the app and the title in front at the moment of the change (`record.rs:60-65`).

Each app name and title is cut to 256 characters (`record.rs:7-13`).

`titles_readable` in the status is true only when macOS grants the Screen Recording permission, or on Windows. On other platforms it is false (`store.rs:406-416`, `screenshot.rs:75-82`).

## What is never recorded

- Anything beyond the app name, the window title and the idle time. The sample has no field for window contents, keystrokes or screenshots (`record.rs:35-40`).
- Any entry of an excluded app. The app is not written, and reads leave it out (`store.rs:108`, `store.rs:150-166`, `store.rs:224-256`).
- Anything while the switch is off, the record is paused, or an excluded app is in front (`store.rs:108-113`).

## When nothing is written

- **Switch off.** The record opens only when main configures it on (`store.rs:369-372`). Until then nothing is read from the keychain and nothing is written (`commands.rs:7-8`, `store.rs:105-107`).
- **Before main configures it.** Only the main window may send the configuration (`commands.rs:16-18`). Main sends it at boot and each time the switch, the pause or the excluded apps change (`src/features/noticing/wire/activity-configure.ts:14-38`).
- **Paused.** Nothing is written, and the skipped span is marked with a gap (`store.rs:108-113`).
- **An excluded app in front.** Nothing is written. The name matches case-insensitively and ignores surrounding spaces (`store.rs:458-466`).
- **Other platforms.** There is no key store, so the record never opens (`key.rs:88-92`, `store.rs:377-379`).

## Where it is kept

- `<app data dir>/activity/gen-<ms>/activity_YYYY-MM-DD.enc`. A generation is one folder with its own key. There is one file per local day (`mod.rs:21`, `generations.rs:12`, `generations.rs:77`, `day_file.rs:10-16`, `log_rotation.rs:32-38`).
- The day is the local date in the log time zone, from `YUI_LOG_TZ` when it is set (`app_log.rs:70-72`, `store.rs:421-427`).
- Each line holds one record. The record is JSON encrypted with XChaCha20-Poly1305 under a random 24-byte nonce, and the line is the base64 of the nonce and the ciphertext (`cipher.rs:1-20`, `store.rs:129-141`).
- A torn last line is skipped on read. The next write starts on a fresh line (`day_file.rs:30-55`, `day_file.rs:57-75`).

## The key

- Each generation has 32 random bytes (`key.rs:13-17`). The key is kept under the service `com.yui.desktop.activity`, with the generation name as the account (`key.rs:4`, `key.rs:26-40`).
- On macOS the key is in the login keychain (`key.rs:74-79`). On Windows it is in Credential Manager with local-machine persistence, so it does not roam with the profile (`key.rs:27-30`, `key.rs:81-86`).
- The key is read when the record opens, which is the first keychain access (`commands.rs:7-8`, `generations.rs:28-57`).
- If a key cannot be saved, no generation opens and the record stays off (`generations.rs:90-94`, `generations.rs:76-96`).
- **When the key cannot be read**, whether it is missing or the read fails, the record starts a fresh generation with a fresh key. The old folder stays closed and its entries are not loaded (`generations.rs:34-57`, `generations.rs:116-120`). The status reports `opened_new: true` (`store.rs:383-387`).
- The old folder goes with its key once none of its day files is left. That happens when the 14 days pass (`generations.rs:148-173`).

## Keeping 14 days

- Retention is 14 days (`log_rotation.rs:8`).
- The record prunes on each configure, and on the first sample of each local day (`store.rs:79-90`, `store.rs:326-339`).
- Pruning deletes day files past the cutoff and temporary files. It deletes a generation folder with no day file left, and its key (`generations.rs:148-173`).
- Entries past the cutoff leave memory (`store.rs:341-366`).

## Reading the record

- `activity_recent(minutes)` returns the entries of the current generation in the span, without excluded apps (`store.rs:150-166`).
- `activity_similar(title)` returns up to 5 window entries from earlier days (`store.rs:169-222`). An exact title match comes first. For a title of at least 3 words, entries that share at least half of its words follow. A leading unread count such as `(3)` is ignored (`store.rs:429-456`).
- `activity_search(query, limit)` returns window entries whose app or title contains the query, ignoring case, newest first. Excluded apps never match (`store.rs:224-256`).
- `activity_status()` returns `on`, `paused`, `opened_new` and `titles_readable` (`store.rs:26-33`, `store.rs:392-404`).

Who reads:

- The noticing source reads `recent` and `similar` (`src/features/noticing/wire/wire-noticing.ts:89-90`).
- `yui.activity.search` lets the agent search the record. It returns at most 20 rows, each with the local time, the app and the title. The namespace is present only while the switch is on (`src/io/chat/tools/run/activity-api.ts:8`, `activity-api.ts:36-40`, `activity-api.ts:46`, `activity-api.ts:58`).
- The capability file `src-tauri/capabilities/activity.json` gives `main` and every `pet-*` window the read, search, delete and status commands. Configure stays with main (`commands.rs:16-18`).

## Deleting from a time on

`activity_delete_since({ms})` removes every entry at or after `ms` (`store.rs:258-324`).

- It opens every day file, of every generation, dated from the day before the span's start (`store.rs:272-280`).
- Each file is rewritten with its own key. The kept lines go to a temporary file in the same folder, which then replaces the file (`store.rs:287-304`, `day_file.rs:77-90`).
- A day file whose key cannot be read is removed whole (`store.rs:287-303`).
- A file that cannot be read or written counts as a failure. The command then answers `activity delete incomplete` (`store.rs:306-314`).
- The `activity-deleted` event fires after every delete, a partial one included (`commands.rs:49-60`).
- Entries at or after `ms` leave memory even when a file failed (`store.rs:311`, `store.rs:318-323`).
- If the folder cannot be listed for another reason, the command answers the same error and memory is not changed (`store.rs:272-278`).
- Recording goes on after a delete. The transition detector resets, so the next sample is written (`store.rs:322`).

No settings page or menu calls the delete command on this branch. The client function exists (`src/io/activity/activity-client.ts:116-119`).

## The plain-text folder

The `witness/` folder under the app data directory is removed at start. Nothing reads it (`src-tauri/src/setup.rs:45-50`, `src-tauri/src/activity_record/mod.rs:30-38`). The start runs the removal each time, and the call does nothing once the folder is gone.

## Platform notes

The two platforms answer slightly different questions. macOS reports what sits in front, and Windows reports what holds focus.

| Platform | Front window source | Meaning |
| --- | --- | --- |
| macOS | Topmost on-screen layer-0 window (`os_event_watcher/macos.rs:460-470`) | The topmost window of a non-YUI app that is not a system helper |
| Windows | `GetForegroundWindow()` (`os_event_watcher/windows.rs:170`) | The focused window. It is none for shell chrome (`windows.rs:166-172`) and for YUI itself (`windows.rs:176`). The app is the process base name (`windows.rs:222-227`) |
| Other | None | No records (`key.rs:88-92`) |

On macOS, helpers are matched on the executable's base name, not on the display name. The helper names are `WindowManager`, `Dock`, `ControlCenter`, `NotificationCenter`, `Spotlight`, `Screenshot` and `screencaptureui` (`os_event_watcher/pure_helpers.rs:115-121`).
