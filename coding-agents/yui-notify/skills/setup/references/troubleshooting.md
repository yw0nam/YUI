# Troubleshooting

`probe` and `test` exit 0 on success and 1 on failure. `hook` always exits 0 and records
failed requests in `last-error.json`. Startup warnings prefix the probe failure with `yui-notify: `.

## Read the line

The probe GETs `/threads/yui-notify-probe`.
HTTP 405 means the Threads route answered, so the probe succeeds. HTTP 400 or 404 means YUI
needs updating. A successful probe creates no Thread or signal.

| Line | Cause and action |
|---|---|
| `YUI is not listening at <url> (Signals from other programs off, wrong port, or no tunnel)` | Enable Signals from other programs, check the listener port, restart YUI, or repair the tunnel using `remote.md`. |
| `update YUI: Threads are not supported at <url>` | Update YUI to a version with Threads; the probe answered HTTP 400 or 404. |
| `unknown or invalid thread id: <url>` | The Thread id is unknown or invalid. Check the request path. |
| `invalid endpoint: use http://127.0.0.1:<port> with no path: <url>` | Remove every path component from the listener endpoint. |
| `unexpected HTTP 400 from <url>` | A test PUT was refused. Report the payload failure. |
| `unexpected HTTP 421 from <url>` or `unexpected HTTP 403 from <url>` | Use a loopback endpoint on the YUI machine, or a reverse tunnel to it. |
| `unexpected HTTP <n> from <url>` | Read the YUI log and report the status. |

## A permission Thread stays `input-required`

The Thread returns to `working` when the allowed tool runs and its `PostToolUse` or
`PostToolUseFailure` hook matches the pending permission marker. A denied request, or a tool
that never ran, leaves the Thread waiting until the next prompt, stop, or session end removes
the marker. yui-notify writes no permission marker for Codex, so its permission Thread waits
until its next `Stop` or `UserPromptSubmit`.

## Read `last-error.json`

Failed hook requests write `$XDG_STATE_HOME/yui-notify/last-error.json`, defaulting to
`~/.local/state/yui-notify/last-error.json`.

```json
{ "time": "2026-10-23T10:00:00+00:00", "url": "http://127.0.0.1:8770/threads/codex:host:session", "status": null, "error": "Connection refused" }
```

`time` is UTC, `url` is the failing request, `status` is the HTTP code or null, and `error`
is the transport or HTTP error. Probe and startup checks do not write this file.
A stale record is the last hook failure; delete it after fixing the cause.
