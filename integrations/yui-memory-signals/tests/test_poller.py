from __future__ import annotations

import contextlib
import io
import json
import socket
import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import pytest

import ledger
import poller


class FakeHTTPServer:
    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []
        self._responder = lambda rec: (200, {"ok": True})
        parent = self

        class Handler(BaseHTTPRequestHandler):
            def _handle(self, method: str) -> None:
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length).decode("utf-8") if length else ""
                rec = {
                    "method": method,
                    "path": self.path,
                    "headers": {k.lower(): v for k, v in self.headers.items()},
                    "body": json.loads(raw) if raw else None,
                    "raw": raw,
                }
                parent.requests.append(rec)
                status, payload, headers = parent._respond(rec)
                encoded = json.dumps(payload).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                for name, value in headers.items():
                    self.send_header(name, value)
                self.send_header("Content-Length", str(len(encoded)))
                self.end_headers()
                self.wfile.write(encoded)

            def do_POST(self) -> None:  # noqa: N802
                self._handle("POST")

            def do_GET(self) -> None:
                self._handle("GET")

            def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
                return

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        host, port = self._server.server_address
        self.base_url = f"http://{host}:{port}"
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

    def _respond(self, rec):
        result = self._responder(rec)
        if len(result) == 3:
            return result
        status, payload = result
        return status, payload, {}

    def set_responder(self, fn) -> None:
        self._responder = fn

    def close(self) -> None:
        self._server.shutdown()
        self._server.server_close()


@pytest.fixture()
def servers():
    memory_srv = FakeHTTPServer()
    yui_srv = FakeHTTPServer()
    try:
        yield memory_srv, yui_srv
    finally:
        memory_srv.close()
        yui_srv.close()


def _make_config(memory_url: str, signals_url: str, state_path, **overrides) -> poller.PollerConfig:
    params = dict(
        memory_url=memory_url,
        memory_api_key="mem-secret",
        signals_url=signals_url,
        character="alice",
        state_path=state_path,
        timeout_s=3.0,
        urgent_window_s=3600,
        max_items_per_tick=5,
        label="",
    )
    params.update(overrides)
    return poller.PollerConfig(**params)


def test_poll_once_bundles_due_prospective_skips_redacted_and_deduplicates(servers, tmp_path):
    memory_srv, yui_srv = servers
    now = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)
    memory_srv.set_responder(
        lambda rec: (
            200,
            {
                "items": [
                    {
                        "id": "note-urgent",
                        "title": "Submit Tax Form",
                        "body": "Sensitive body must not leak to signal",
                        "due_at": "2026-12-18T12:20:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    },
                    {
                        "id": "note-later",
                        "title": "Buy Milk",
                        "body": "Oat milk",
                        "due_at": "2026-12-18T18:00:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    },
                    {
                        "id": "note-ask-first",
                        "title": "Private Medical Note",
                        "body": "",
                        "due_at": "2026-12-18T12:10:00Z",
                        "status": "open",
                        "recall_policy": "ask_first",
                        "redacted": True,
                    },
                    {
                        "id": "note-no-due",
                        "title": "Someday",
                        "body": "No deadline",
                        "due_at": None,
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    },
                ]
            },
        )
    )

    cfg = _make_config(
        memory_srv.base_url,
        f"{yui_srv.base_url}/presets/alice/signals",
        tmp_path / "state.json",
    )
    first = poller.poll_once(cfg, now=now)
    assert first.status == "sent"
    assert first.sent_count == 2

    assert len(memory_srv.requests) == 1
    mem_req = memory_srv.requests[0]
    assert mem_req["path"] == "/v1/recall"
    assert mem_req["headers"]["x-api-key"] == "mem-secret"
    assert mem_req["body"]["query"] == ""
    assert mem_req["body"]["categories"] == ["prospective"]
    assert mem_req["body"]["scope"] == "private"
    assert mem_req["body"]["now"] == "2026-12-18T12:00:00Z"

    assert len(yui_srv.requests) == 1
    sig_req = yui_srv.requests[0]
    assert sig_req["path"] == "/presets/alice/signals"
    payload = sig_req["body"]
    assert len(payload["signals"]) == 2
    ids = [s["id"] for s in payload["signals"]]
    assert ids == ["note-urgent", "note-later"]
    for item in payload["signals"]:
        assert item["kind"] == "memory_reminder"
        assert "body" not in item
    env = payload["envelope"]
    assert env["source"] == "yui-memory-signals"
    assert env["event_type"] == "memory.prospective.due"
    assert env["delivery"] == "urgent"
    assert env["occurred_at"] == 1797595200000
    assert env["event_id"].startswith("yui-memory:prospective:alice:")

    # Second tick with unchanged due_at sends nothing.
    second = poller.poll_once(cfg, now=now + timedelta(minutes=5))
    assert second.status == "idle"
    assert second.sent_count == 0
    assert len(yui_srv.requests) == 1


def test_poll_once_uses_batched_for_non_urgent_and_resends_when_due_at_changes(servers, tmp_path):
    memory_srv, yui_srv = servers
    now = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)
    due = ["2026-12-18T18:00:00Z"]
    memory_srv.set_responder(
        lambda rec: (
            200,
            {
                "items": [
                    {
                        "id": "note-1",
                        "title": "Evening Walk",
                        "due_at": due[0],
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    }
                ]
            },
        )
    )
    cfg = _make_config(
        memory_srv.base_url,
        f"{yui_srv.base_url}/presets/alice/signals",
        tmp_path / "state.json",
    )

    first = poller.poll_once(cfg, now=now)
    assert first.status == "sent"
    assert yui_srv.requests[0]["body"]["envelope"]["delivery"] == "batched"
    first_event_id = yui_srv.requests[0]["body"]["envelope"]["event_id"]

    # Snoozing/rescheduling due_at allows re-notifying with a new deterministic event_id.
    due[0] = "2026-12-19T09:00:00Z"
    second = poller.poll_once(cfg, now=now + timedelta(minutes=10))
    assert second.status == "sent"
    assert len(yui_srv.requests) == 2
    assert yui_srv.requests[1]["body"]["envelope"]["event_id"] != first_event_id


def test_poll_once_503_and_down_ingress_defer_without_recording_state(servers, tmp_path):
    memory_srv, yui_srv = servers
    now = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)
    memory_srv.set_responder(
        lambda rec: (
            200,
            {
                "items": [
                    {
                        "id": "note-overdue",
                        "title": "Call Mom",
                        "due_at": "2026-12-18T10:00:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    }
                ]
            },
        )
    )
    yui_srv.set_responder(lambda rec: (503, {"error": "pet window closed"}))
    state_path = tmp_path / "state.json"
    cfg = _make_config(
        memory_srv.base_url,
        f"{yui_srv.base_url}/presets/alice/signals",
        state_path,
    )

    deferred = poller.poll_once(cfg, now=now)
    assert deferred.status == "deferred_503"
    assert deferred.sent_count == 0
    first_event_id = yui_srv.requests[0]["body"]["envelope"]["event_id"]
    assert yui_srv.requests[0]["body"]["signals"][0]["overdue"] is True

    # Once pet window reopens, retry reuses exact same event_id and persists state.
    yui_srv.set_responder(lambda rec: (200, {"ok": True}))
    recovered = poller.poll_once(cfg, now=now + timedelta(minutes=5))
    assert recovered.status == "sent"
    assert yui_srv.requests[1]["body"]["envelope"]["event_id"] == first_event_id

    # Transport error against closed port fails gracefully without raising.
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        closed_port = sock.getsockname()[1]
    down_cfg = _make_config(
        memory_srv.base_url,
        f"http://127.0.0.1:{closed_port}/presets/alice/signals",
        tmp_path / "state-down.json",
        timeout_s=0.5,
    )
    down = poller.poll_once(down_cfg, now=now)
    assert down.status == "transport_error"
    assert not (tmp_path / "state-down.json").exists()


def test_poll_once_truncates_label_and_caps_batch_size(servers, tmp_path):
    memory_srv, yui_srv = servers
    now = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)
    memory_srv.set_responder(
        lambda rec: (
            200,
            {
                "items": [
                    {
                        "id": f"note-{i}",
                        "title": f"Task {i}",
                        "due_at": (now + timedelta(minutes=10 * (i + 1))).strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    }
                    for i in range(8)
                ]
            },
        )
    )
    long_label = "x" * 150
    cfg = _make_config(
        memory_srv.base_url,
        f"{yui_srv.base_url}/presets/alice/signals",
        tmp_path / "state.json",
        max_items_per_tick=5,
        label=long_label,
    )

    first = poller.poll_once(cfg, now=now)
    assert first.status == "sent"
    assert first.sent_count == 5
    env = yui_srv.requests[0]["body"]["envelope"]
    assert len(env["label"]) == 120
    assert env["label"].endswith("…")

    second = poller.poll_once(cfg, now=now + timedelta(minutes=1))
    assert second.status == "sent"
    assert second.sent_count == 3


def test_cli_once_reads_env_and_validates_required_settings(servers, tmp_path, monkeypatch):
    memory_srv, yui_srv = servers
    memory_srv.set_responder(lambda rec: (200, {"items": []}))
    state_file = tmp_path / "cli-state.json"

    monkeypatch.delenv("YUI_MEMORY_URL", raising=False)
    monkeypatch.delenv("YUI_MEMORY_API_KEY", raising=False)
    monkeypatch.delenv("YUI_SIGNALS_URL", raising=False)
    assert poller.main(["--once"]) == 2

    monkeypatch.setenv("YUI_MEMORY_URL", memory_srv.base_url)
    monkeypatch.setenv("YUI_MEMORY_API_KEY", "mem-key")
    monkeypatch.setenv("YUI_SIGNALS_URL", f"{yui_srv.base_url}/presets/alice/signals")
    monkeypatch.setenv("YUI_MEMORY_CHARACTER", "alice")
    monkeypatch.setenv("YUI_MEMORY_SIGNALS_STATE", str(state_file))
    assert poller.main(["--once"]) == 0


def test_poll_once_blocks_redirects_handles_go_fractional_due_and_corrupt_ledger(servers, tmp_path):
    memory_srv, yui_srv = servers
    now = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)
    memory_srv.set_responder(
        lambda rec: (
            200,
            {
                "items": [
                    {
                        "id": "note-frac",
                        "title": "A" * 350,
                        "due_at": "2026-12-18T12:20:00.5Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    },
                    {
                        "id": "note-nano",
                        "title": "Nano Due",
                        "due_at": "2026-12-18T14:00:00.123456789Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    },
                ]
            },
        )
    )
    # 302 redirect on YUI ingress must NOT be followed or treated as delivered.
    redirect_srv = FakeHTTPServer()
    try:
        yui_srv.set_responder(
            lambda rec: (
                302,
                {"redirect": True},
                {"Location": f"{redirect_srv.base_url}/presets/alice/signals"},
            )
        )
        state_path = tmp_path / "ledger.json"
        state_path.write_text("{corrupt json", encoding="utf-8")
        cfg = _make_config(
            memory_srv.base_url,
            f"{yui_srv.base_url}/presets/alice/signals",
            state_path,
        )

        res = poller.poll_once(cfg, now=now)
        assert redirect_srv.requests == []
        assert res.status == "http_error"
        assert res.sent_count == 0
        assert list(tmp_path.glob("ledger.json.corrupt-*"))

        # Now accept 200 and verify both fractional timestamps parse and oversized title is truncated.
        yui_srv.set_responder(lambda rec: (200, {"ok": True}))
        ok = poller.poll_once(cfg, now=now)
        assert ok.status == "sent"
        assert ok.sent_count == 2
        sent_signals = yui_srv.requests[-1]["body"]["signals"]
        assert [s["id"] for s in sent_signals] == ["note-frac", "note-nano"]
        assert len(sent_signals[0]["title"]) == 200
        assert sent_signals[0]["title"].endswith("…")
    finally:
        redirect_srv.close()


def test_poll_once_attaches_whitespace_collapsed_excerpt_distinct_from_title(servers, tmp_path):
    memory_srv, yui_srv = servers
    now = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)
    memory_srv.set_responder(
        lambda rec: (
            200,
            {
                "items": [
                    {
                        "id": "note-excerpt",
                        "title": "Buy Milk",
                        "body": "  Pick up\n\t oat   milk\nfrom the corner shop  ",
                        "due_at": "2026-12-18T12:20:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    }
                ]
            },
        )
    )
    cfg = _make_config(
        memory_srv.base_url,
        f"{yui_srv.base_url}/presets/alice/signals",
        tmp_path / "state.json",
    )

    assert poller.poll_once(cfg, now=now).status == "sent"
    signal = yui_srv.requests[0]["body"]["signals"][0]
    assert "excerpt" in signal
    assert signal["excerpt"] == "Pick up oat milk from the corner shop"
    assert "body" not in signal


def test_poll_once_caps_excerpt_at_280_codepoints_with_multibyte_text(servers, tmp_path):
    memory_srv, yui_srv = servers
    now = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)
    body = "한국어 메모 " * 60
    memory_srv.set_responder(
        lambda rec: (
            200,
            {
                "items": [
                    {
                        "id": "note-long",
                        "title": "Long Korean Memo",
                        "body": body,
                        "due_at": "2026-12-18T12:20:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    }
                ]
            },
        )
    )
    cfg = _make_config(
        memory_srv.base_url,
        f"{yui_srv.base_url}/presets/alice/signals",
        tmp_path / "state.json",
    )

    assert poller.poll_once(cfg, now=now).status == "sent"
    signal = yui_srv.requests[0]["body"]["signals"][0]
    assert "excerpt" in signal
    excerpt = signal["excerpt"]
    assert len(excerpt) <= 280
    assert excerpt.endswith("…")
    assert excerpt == (
        "한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 "
        "한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 "
        "한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 "
        "한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 "
        "한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 한국어 메모 "
        "한국어 메모…"
    )


def test_poll_once_omits_excerpt_for_redacted_blank_or_title_identical_body(servers, tmp_path):
    memory_srv, yui_srv = servers
    now = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)
    memory_srv.set_responder(
        lambda rec: (
            200,
            {
                "items": [
                    {
                        "id": "note-redacted",
                        "title": "Private Medical Note",
                        "body": "Top secret details",
                        "due_at": "2026-12-18T12:10:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": "true",
                    },
                    {
                        "id": "note-same",
                        "title": "Water Plants",
                        "body": "  Water\n Plants  ",
                        "due_at": "2026-12-18T12:20:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    },
                    {
                        "id": "note-blank",
                        "title": "Stretch",
                        "body": " \n\t ",
                        "due_at": "2026-12-18T12:30:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    },
                    {
                        "id": "note-control",
                        "title": "Call Plumber",
                        "body": "Ask about the leak under the sink",
                        "due_at": "2026-12-18T12:40:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    },
                    {
                        "id": "note-long-same",
                        "title": "Planning " * 30,
                        "body": "Planning\n" * 30,
                        "due_at": "2026-12-18T12:50:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    },
                ]
            },
        )
    )
    cfg = _make_config(
        memory_srv.base_url,
        f"{yui_srv.base_url}/presets/alice/signals",
        tmp_path / "state.json",
    )

    assert poller.poll_once(cfg, now=now).status == "sent"
    signals = yui_srv.requests[0]["body"]["signals"]
    assert [s["id"] for s in signals] == [
        "note-same",
        "note-blank",
        "note-control",
        "note-long-same",
    ]
    assert "excerpt" in signals[2]
    assert signals[2]["excerpt"] == "Ask about the leak under the sink"
    assert len(signals[3]["title"]) == 200
    assert signals[3]["title"].endswith("…")
    for signal in [signals[0], signals[1], signals[3]]:
        assert "excerpt" not in signal


def test_poll_once_delivers_note_with_lone_surrogate_title(servers, tmp_path):
    memory_srv, yui_srv = servers
    now = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)
    memory_srv.set_responder(
        lambda rec: (
            200,
            {
                "items": [
                    {
                        "id": "note-bad-title",
                        "title": "\ud800bad",
                        "due_at": "2026-12-18T12:20:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    }
                ]
            },
        )
    )
    cfg = _make_config(
        memory_srv.base_url,
        f"{yui_srv.base_url}/presets/alice/signals",
        tmp_path / "state.json",
    )

    result = poller.poll_once(cfg, now=now)
    assert result.status == "sent"
    assert yui_srv.requests[0]["body"]["signals"][0]["title"] == "\ufffdbad"


def test_poll_once_backs_up_non_utf8_ledger_and_delivers(servers, tmp_path):
    memory_srv, yui_srv = servers
    now = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)
    memory_srv.set_responder(
        lambda rec: (
            200,
            {
                "items": [
                    {
                        "id": "note-1",
                        "title": "Call Mom",
                        "due_at": "2026-12-18T10:00:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    }
                ]
            },
        )
    )
    state_path = tmp_path / "ledger.json"
    state_path.write_bytes(b"\xff\xfe\x00not utf-8")
    cfg = _make_config(
        memory_srv.base_url,
        f"{yui_srv.base_url}/presets/alice/signals",
        state_path,
    )

    result = poller.poll_once(cfg, now=now)
    assert result.status == "sent"
    backups = list(tmp_path.glob("ledger.json.corrupt-*"))
    assert len(backups) == 1
    assert backups[0].read_bytes() == b"\xff\xfe\x00not utf-8"


@pytest.mark.parametrize(
    "ledger_text",
    [
        "[1, 2]",
        '{"sent": []}',
        '{"sent": {"note-1|2026-12-18T10:00:00Z": 42}}',
    ],
)
def test_poll_once_backs_up_ledger_with_wrong_shape_and_delivers(servers, tmp_path, ledger_text):
    memory_srv, yui_srv = servers
    now = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)
    memory_srv.set_responder(
        lambda rec: (
            200,
            {
                "items": [
                    {
                        "id": "note-1",
                        "title": "Call Mom",
                        "due_at": "2026-12-18T10:00:00Z",
                        "status": "open",
                        "recall_policy": "normal",
                        "redacted": False,
                    }
                ]
            },
        )
    )
    state_path = tmp_path / "ledger.json"
    state_path.write_text(ledger_text, encoding="utf-8")
    cfg = _make_config(
        memory_srv.base_url,
        f"{yui_srv.base_url}/presets/alice/signals",
        state_path,
    )

    result = poller.poll_once(cfg, now=now)
    assert result.status == "sent"
    backups = list(tmp_path.glob("ledger.json.corrupt-*"))
    assert len(backups) == 1
    assert backups[0].read_text(encoding="utf-8") == ledger_text


def test_second_instance_exits_zero_when_locked_by_another(servers, tmp_path, monkeypatch):
    memory_srv, yui_srv = servers
    state_path = tmp_path / "state.json"
    monkeypatch.setenv("YUI_MEMORY_URL", memory_srv.base_url)
    monkeypatch.setenv("YUI_MEMORY_API_KEY", "mem-key")
    monkeypatch.setenv("YUI_SIGNALS_URL", f"{yui_srv.base_url}/presets/alice/signals")
    monkeypatch.setenv("YUI_MEMORY_SIGNALS_STATE", str(state_path))
    stderr = io.StringIO()
    exit_codes: list[int] = []

    def run_main() -> None:
        with contextlib.redirect_stderr(stderr):
            exit_codes.append(poller.main([]))

    with ledger.state_lock(state_path):
        thread = threading.Thread(target=run_main, daemon=True)
        thread.start()
        thread.join(timeout=2.0)
        assert not thread.is_alive()

    assert exit_codes == [0]
    assert stderr.getvalue().splitlines() == ["yui-memory-signals: another instance holds the lock"]
    assert memory_srv.requests == []


@pytest.mark.parametrize(
    ("variable", "value"),
    [
        ("YUI_MEMORY_URL", "file:///tmp/memory"),
        ("YUI_SIGNALS_URL", "file:///tmp/signals"),
    ],
)
def test_cli_rejects_non_http_url_scheme(servers, tmp_path, monkeypatch, capsys, variable, value):
    memory_srv, yui_srv = servers
    monkeypatch.setenv("YUI_MEMORY_URL", memory_srv.base_url)
    monkeypatch.setenv("YUI_MEMORY_API_KEY", "mem-key")
    monkeypatch.setenv("YUI_SIGNALS_URL", f"{yui_srv.base_url}/presets/alice/signals")
    monkeypatch.setenv("YUI_MEMORY_SIGNALS_STATE", str(tmp_path / "state.json"))
    monkeypatch.setenv(variable, value)

    assert poller.main(["--once"]) == 2
    captured = capsys.readouterr()
    assert variable in captured.err
    assert value not in captured.err
    assert memory_srv.requests == []
    assert yui_srv.requests == []


def test_cli_rejects_api_key_flag(servers, tmp_path, monkeypatch):
    memory_srv, yui_srv = servers
    monkeypatch.setenv("YUI_MEMORY_URL", memory_srv.base_url)
    monkeypatch.delenv("YUI_MEMORY_API_KEY", raising=False)
    monkeypatch.setenv("YUI_SIGNALS_URL", f"{yui_srv.base_url}/presets/alice/signals")
    monkeypatch.setenv("YUI_MEMORY_SIGNALS_STATE", str(tmp_path / "state.json"))

    with pytest.raises(SystemExit) as excinfo:
        poller.main(["--once", "--api-key", "mem-key"])

    assert excinfo.value.code == 2
    assert memory_srv.requests == []
