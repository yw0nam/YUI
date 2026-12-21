# yui-memory-signals

Proactive reminder poller that pulls due `prospective` notes from `yui-memory` (`POST /v1/recall` with `query: ""`, `categories: ["prospective"]`) and delivers them to YUI's loopback signals ingress (`POST /presets/<id>/signals` or `POST /signals`).

Runs on macOS and Linux (it uses `fcntl` for its file lock) and uses the Python 3.10+ standard library only.

## Design

- **Server and poller filters**: Calling `POST /v1/recall` with an empty query uses the deterministic prospective lane directly, so `remind_window` and `prospective_overdue_grace` come from the server. The poller itself skips notes that are `redacted`, have `recall_policy` `ask_first`, or have a `status` other than `open`.
- **Privacy**: `redacted` or `ask_first` notes are skipped. Signal payloads carry metadata (`kind`, `id`, `title`, `due_at`, `status`, `overdue`) plus, when the note is not redacted, a plain-text `excerpt` of up to 280 Unicode code points (whitespace-collapsed) from the note body. The note's whole body is never sent. The excerpt is omitted when the cleaned body is empty or equals `title`.
- **Delivery state**: Each `(note_id, due_at)` is recorded in the ledger, written atomically (`os.replace`), after the ingress accepts its group. A crash or a timeout between the accept and the ledger write sends that group again; the deterministic `event_id` makes the ingress replace a group only while that group is still buffered. Rescheduling `due_at` allows a fresh notification.
- **YUI ingress safety**: Sends one signal group per tick, holding at most `max_items_per_tick` (default 5) notes. `HTTP 503` (closed pet window) and connection errors defer without recording state so the next tick retries cleanly.

## Running it

```bash
YUI_MEMORY_URL=http://127.0.0.1:<memory-port> \
YUI_MEMORY_API_KEY=... \
YUI_SIGNALS_URL=http://127.0.0.1:8770/presets/<preset-id>/signals \
YUI_MEMORY_CHARACTER=<character> \
python3 integrations/yui-memory-signals/poller.py --once --timeout 5
```

| Environment variable | Required | Description |
|---|---|---|
| `YUI_MEMORY_URL` | yes | `yui-memory` base URL (`http://` or `https://`) |
| `YUI_MEMORY_API_KEY` | yes | Character-scoped `yui-memory` API key |
| `YUI_SIGNALS_URL` | yes | Target YUI ingress route (`http://127.0.0.1:8770/presets/<id>/signals` on YUI's default ingress port) |
| `YUI_MEMORY_CHARACTER` | no | Label slug used in `event_id` and default state file path |
| `YUI_MEMORY_SIGNALS_STATE` | no | Path to JSON ledger (default `~/.local/state/yui-memory-signals/<character>.json`) |
| `YUI_SIGNALS_LABEL` | no | Optional ingress `envelope.label` (auto-truncated to 120 code points) |

To reach YUI's ingress from another machine, see [`skills/thread-producer/references/remote.md`](../../skills/thread-producer/references/remote.md).

## Tests

```bash
cd integrations/yui-memory-signals
uv run pytest
uv run ruff check .
```