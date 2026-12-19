# yui-memory-signals

Environment-neutral proactive reminder poller that pulls due `prospective` notes from `yui-memory` (`POST /v1/recall` with `query: ""`, `categories: ["prospective"]`) and delivers them to YUI's loopback signals ingress (`POST /presets/<id>/signals` or `POST /signals`).

Runtime uses Python 3.10+ standard library only.

## Design

- **Reuses server policy**: Calling `POST /v1/recall` with an empty query uses the deterministic prospective lane directly, inheriting `remind_window`, `prospective_overdue_grace`, and `ask_first` redaction without duplicating rules in Python.
- **Privacy**: `redacted` or `ask_first` notes are skipped. Signal payloads carry metadata (`kind`, `id`, `title`, `due_at`, `status`, `overdue`) plus an optional plain-text `excerpt` (up to 280 Unicode code points, whitespace-collapsed) taken from the note body only when the note is not redacted and the cleaned body is non-empty and differs from `title`. Raw `body` is never sent.
- **At-most-once state**: Persists sent `(note_id, due_at)` pairs atomically (`os.replace`) with a deterministic `event_id`. Rescheduling `due_at` allows a fresh notification.
- **YUI ingress safety**: Bundles up to `max_items_per_tick` (default 5) into one signal group per tick to respect YUI's 5-group buffer cap. `HTTP 503` (closed pet window) and connection errors defer without recording state so the next tick retries cleanly.

## Configuration

| Environment variable | Required | Description |
|---|---|---|
| `YUI_MEMORY_URL` | yes | `yui-memory` base URL (e.g. `http://127.0.0.1:9180`) |
| `YUI_MEMORY_API_KEY` | yes | Character-scoped `yui-memory` API key |
| `YUI_SIGNALS_URL` | yes | Target YUI ingress route (`http://127.0.0.1:15001/presets/<id>/signals` or `http://127.0.0.1:8770/presets/<id>/signals`) |
| `YUI_MEMORY_CHARACTER` | no | Label slug used in `event_id` and default state file path |
| `YUI_MEMORY_SIGNALS_STATE` | no | Path to JSON ledger (default `~/.local/state/yui-memory-signals/<character>.json`) |
| `YUI_SIGNALS_LABEL` | no | Optional ingress `envelope.label` (auto-truncated to 120 code points) |

## Deployment Modes (Zero Code Changes)

1. **Remote server reusing an existing SSH reverse tunnel** (recommended when backend agents already forward `127.0.0.1:15001 -> Mac 127.0.0.1:8770`):
   ```bash
   YUI_MEMORY_URL=http://127.0.0.1:9180 \
   YUI_MEMORY_API_KEY=... \
   YUI_SIGNALS_URL=http://127.0.0.1:15001/presets/<preset-id>/signals \
   YUI_MEMORY_CHARACTER=<character> \
   python3 integrations/yui-memory-signals/poller.py --once --timeout 5
   ```
   Use `autossh` with `ServerAliveInterval` and `ExitOnForwardFailure=yes` to recover quickly from Mac sleep/wake.

2. **Local Mac (`launchd`) pulling remote `yui-memory`** (recommended for k3s deployments over Tailscale or `ssh -L`):
   Point `YUI_MEMORY_URL` at the remote `yui-memory` endpoint and `YUI_SIGNALS_URL` at `http://127.0.0.1:8770/presets/<preset-id>/signals`, keeping the API key in a `0600` file or Keychain.

## Tests

```bash
cd integrations/yui-memory-signals
uv run pytest
uv run ruff check .
```
