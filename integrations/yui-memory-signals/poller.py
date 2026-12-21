"""Environment-neutral proactive reminder poller from yui-memory to YUI /signals ingress."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable
from urllib import error as urllib_error
from urllib import request as urllib_request
from urllib.parse import urlsplit

import ledger

DEFAULT_TIMEOUT_S = 5.0
DEFAULT_URGENT_WINDOW_S = 3600
DEFAULT_MAX_ITEMS_PER_TICK = 5
MAX_ITEMS_CAP = 20
DEFAULT_RECALL_MAX_TOKENS = 8000
MAX_RESPONSE_BYTES = 2 * 1024 * 1024
MAX_TITLE_CODEPOINTS = 200
MAX_LABEL_CODEPOINTS = 120
MAX_EXCERPT_CODEPOINTS = 280
SIGNAL_SOURCE = "yui-memory-signals"
SIGNAL_EVENT_TYPE = "memory.prospective.due"


class _NoRedirectHandler(urllib_request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _default_opener() -> Callable[..., Any]:
    opener = urllib_request.build_opener(
        urllib_request.ProxyHandler({}),
        _NoRedirectHandler(),
    )
    return opener.open


@dataclass(frozen=True)
class PollerConfig:
    memory_url: str
    memory_api_key: str
    signals_url: str
    character: str
    state_path: Path
    timeout_s: float = DEFAULT_TIMEOUT_S
    urgent_window_s: int = DEFAULT_URGENT_WINDOW_S
    max_items_per_tick: int = DEFAULT_MAX_ITEMS_PER_TICK
    label: str = ""


@dataclass(frozen=True)
class PollResult:
    status: str
    sent_count: int = 0
    event_id: str | None = None
    error: str | None = None


def _collapse_whitespace(text: str) -> str:
    return " ".join(text.split())


def _replace_lone_surrogates(text: str) -> str:
    return "".join("\ufffd" if 0xD800 <= ord(ch) <= 0xDFFF else ch for ch in text)


def _truncate_text(text: str, limit: int) -> str:
    cleaned = _collapse_whitespace(_replace_lone_surrogates(text))
    if len(cleaned) <= limit:
        return cleaned
    return cleaned[: limit - 1] + "…"


def _build_excerpt(item: dict[str, Any], raw_title: str) -> str | None:
    raw_body = item.get("body")
    if not isinstance(raw_body, str):
        return None
    cleaned = _collapse_whitespace(raw_body)
    if not cleaned or cleaned == _collapse_whitespace(raw_title):
        return None
    return _truncate_text(cleaned, MAX_EXCERPT_CODEPOINTS)


def _deterministic_event_id(character: str, keys: list[str]) -> str:
    digest = hashlib.sha256("\n".join(sorted(keys)).encode("utf-8")).hexdigest()[:16]
    slug = character.strip() or "default"
    return f"yui-memory:prospective:{slug}:{digest}"


def _fetch_prospective_items(
    cfg: PollerConfig,
    now_utc: datetime,
    opener: Callable[..., Any],
) -> tuple[list[dict[str, Any]] | None, str | None]:
    url = cfg.memory_url.rstrip("/") + "/v1/recall"
    body = {
        "query": "",
        "categories": ["prospective"],
        "scope": "private",
        "max_tokens": DEFAULT_RECALL_MAX_TOKENS,
        "now": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    req = urllib_request.Request(
        url,
        data=json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "X-API-Key": cfg.memory_api_key,
        },
        method="POST",
    )
    try:
        with opener(req, timeout=cfg.timeout_s) as resp:
            status = getattr(resp, "status", 200)
            raw = resp.read(MAX_RESPONSE_BYTES + 1)
            if len(raw) > MAX_RESPONSE_BYTES:
                return None, "memory response exceeded size limit"
            text = raw.decode("utf-8")
            if not 200 <= status < 300:
                return None, f"memory HTTP {status}"
    except urllib_error.HTTPError as err:
        return None, f"memory HTTP {err.code}"
    except Exception as err:
        return None, f"memory transport error: {err}"
    try:
        parsed = json.loads(text) if text else {}
    except json.JSONDecodeError as err:
        return None, f"memory invalid json: {err}"
    items = parsed.get("items") if isinstance(parsed, dict) else None
    if not isinstance(items, list):
        return [], None
    return [item for item in items if isinstance(item, dict)], None


def _select_candidates(
    items: list[dict[str, Any]],
    sent: dict[str, str],
    now_utc: datetime,
) -> tuple[list[tuple[datetime, str, dict[str, Any]]], set[str]]:
    active_keys: set[str] = set()
    candidates: list[tuple[datetime, str, dict[str, Any]]] = []
    for item in items:
        if item.get("redacted"):
            continue
        if str(item.get("recall_policy") or "").strip().lower() == "ask_first":
            continue
        if str(item.get("status") or "open").strip().lower() != "open":
            continue
        note_id = str(item.get("id") or "").strip()
        due_raw = item.get("due_at")
        if not note_id or not isinstance(due_raw, str) or not due_raw.strip():
            continue
        due_dt = ledger.parse_iso_utc(due_raw)
        if due_dt is None:
            print(
                f"yui-memory-signals: skipping note {note_id} with invalid/naive due_at {due_raw!r}",
                file=sys.stderr,
            )
            continue
        key = ledger.make_key(note_id, due_raw.strip())
        active_keys.add(key)
        if key in sent:
            continue
        raw_title = str(item.get("title") or "")
        title = _truncate_text(raw_title, MAX_TITLE_CODEPOINTS)
        signal_item = {
            "kind": "memory_reminder",
            "id": note_id,
            "title": title,
            "due_at": due_raw.strip(),
            "status": "open",
            "overdue": due_dt <= now_utc,
        }
        excerpt = _build_excerpt(item, raw_title)
        if excerpt is not None:
            signal_item["excerpt"] = excerpt
        candidates.append((due_dt, key, signal_item))
    candidates.sort(key=lambda entry: (entry[0], entry[1]))
    return candidates, active_keys


def _post_signals(
    cfg: PollerConfig,
    batch: list[tuple[datetime, str, dict[str, Any]]],
    now_utc: datetime,
    opener: Callable[..., Any],
) -> tuple[str, str | None, str]:
    keys = [entry[1] for entry in batch]
    signals = [entry[2] for entry in batch]
    urgent = any((entry[0] - now_utc).total_seconds() <= cfg.urgent_window_s for entry in batch)
    event_id = _deterministic_event_id(cfg.character, keys)
    envelope: dict[str, Any] = {
        "source": SIGNAL_SOURCE,
        "event_type": SIGNAL_EVENT_TYPE,
        "delivery": "urgent" if urgent else "batched",
        "event_id": event_id,
        "occurred_at": int(now_utc.timestamp() * 1000),
    }
    if cfg.label.strip():
        envelope["label"] = _truncate_text(cfg.label, MAX_LABEL_CODEPOINTS)
    payload = {"signals": signals, "envelope": envelope}
    req = urllib_request.Request(
        cfg.signals_url,
        data=json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with opener(req, timeout=cfg.timeout_s) as resp:
            status = getattr(resp, "status", 200)
            if 200 <= status < 300:
                return "sent", None, event_id
            if status == 503:
                return "deferred_503", "HTTP 503", event_id
            return "http_error", f"HTTP {status}", event_id
    except urllib_error.HTTPError as err:
        if err.code == 503:
            return "deferred_503", "HTTP 503", event_id
        return "http_error", f"HTTP {err.code}", event_id
    except Exception as err:
        return "transport_error", str(err), event_id


def poll_once(
    cfg: PollerConfig,
    *,
    now: datetime | None = None,
    opener: Callable[..., Any] | None = None,
) -> PollResult:
    now_utc = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    http_open = opener or _default_opener()

    try:
        with ledger.state_lock(cfg.state_path):
            items, mem_err = _fetch_prospective_items(cfg, now_utc, http_open)
            if mem_err is not None or items is None:
                return PollResult(status="memory_error", error=mem_err or "memory error")

            sent = ledger.load_sent(cfg.state_path, now_utc)
            candidates, active_keys = _select_candidates(items, sent, now_utc)
            pruned = ledger.prune_stale(sent, active_keys, now_utc)
            if not candidates:
                if pruned != sent and cfg.state_path.exists():
                    try:
                        ledger.save_sent_atomic(cfg.state_path, pruned, now_utc)
                    except OSError as err:
                        return PollResult(status="state_error", error=str(err))
                return PollResult(status="idle", sent_count=0)

            limit = max(1, min(cfg.max_items_per_tick, MAX_ITEMS_CAP))
            batch = candidates[:limit]
            delivery_status, err, event_id = _post_signals(cfg, batch, now_utc, http_open)
            if delivery_status != "sent":
                return PollResult(status=delivery_status, sent_count=0, event_id=event_id, error=err)

            stamp = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
            for _, key, _ in batch:
                pruned[key] = stamp
            try:
                ledger.save_sent_atomic(cfg.state_path, pruned, now_utc)
            except OSError as save_err:
                return PollResult(
                    status="state_error",
                    sent_count=len(batch),
                    event_id=event_id,
                    error=str(save_err),
                )
            return PollResult(status="sent", sent_count=len(batch), event_id=event_id)
    except ledger.LockHeldError as err:
        return PollResult(status="lock_held", error=str(err))


def _validate_url_scheme(variable: str, value: str) -> None:
    if urlsplit(value).scheme.lower() not in {"http", "https"}:
        raise ValueError(f"{variable} must use http:// or https://")


def _config_from_env(args: argparse.Namespace) -> PollerConfig:
    memory_url = (args.memory_url or os.environ.get("YUI_MEMORY_URL") or "").strip()
    api_key = (args.api_key or os.environ.get("YUI_MEMORY_API_KEY") or "").strip()
    signals_url = (args.signals_url or os.environ.get("YUI_SIGNALS_URL") or "").strip()
    character = (args.character or os.environ.get("YUI_MEMORY_CHARACTER") or "default").strip()
    if not memory_url or not api_key or not signals_url:
        raise ValueError("YUI_MEMORY_URL, YUI_MEMORY_API_KEY, and YUI_SIGNALS_URL are required")
    _validate_url_scheme("YUI_MEMORY_URL", memory_url)
    _validate_url_scheme("YUI_SIGNALS_URL", signals_url)
    raw_state = (args.state or os.environ.get("YUI_MEMORY_SIGNALS_STATE") or "").strip()
    state_path = (
        Path(raw_state).expanduser()
        if raw_state
        else Path.home() / ".local" / "state" / "yui-memory-signals" / f"{character}.json"
    )
    return PollerConfig(
        memory_url=memory_url,
        memory_api_key=api_key,
        signals_url=signals_url,
        character=character,
        state_path=state_path,
        timeout_s=args.timeout,
        urgent_window_s=args.urgent_window,
        max_items_per_tick=args.max_items,
        label=args.label or os.environ.get("YUI_SIGNALS_LABEL", ""),
    )


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Poll yui-memory prospective notes and push to YUI /signals."
    )
    parser.add_argument("--once", action="store_true", help="Run one poll tick and exit (default).")
    parser.add_argument("--interval", type=int, default=0, help="Loop interval in seconds (0 = run once).")
    parser.add_argument("--memory-url", default="")
    parser.add_argument("--api-key", default="")
    parser.add_argument("--signals-url", default="")
    parser.add_argument("--character", default="")
    parser.add_argument("--state", default="")
    parser.add_argument("--label", default="")
    parser.add_argument("--timeout", type=float, default=DEFAULT_TIMEOUT_S)
    parser.add_argument("--urgent-window", type=int, default=DEFAULT_URGENT_WINDOW_S)
    parser.add_argument("--max-items", type=int, default=DEFAULT_MAX_ITEMS_PER_TICK)
    return parser


def main(
    argv: list[str] | None = None,
    *,
    now: datetime | None = None,
    opener: Callable[..., Any] | None = None,
) -> int:
    args = _build_parser().parse_args(argv)
    try:
        cfg = _config_from_env(args)
    except ValueError as err:
        print(f"yui-memory-signals: {err}", file=sys.stderr)
        return 2

    if args.interval > 0 and not args.once:
        while True:
            try:
                result = poll_once(cfg, opener=opener)
                if result.status == "lock_held":
                    print(f"yui-memory-signals: {result.error}", file=sys.stderr)
                    return 0
                if result.error:
                    print(f"yui-memory-signals: {result.status}: {result.error}", file=sys.stderr)
            except Exception as err:
                print(f"yui-memory-signals: unexpected error: {err}", file=sys.stderr)
            time.sleep(args.interval)

    result = poll_once(cfg, now=now, opener=opener)
    if result.status == "lock_held":
        print(f"yui-memory-signals: {result.error}", file=sys.stderr)
        return 0
    if result.status in {"sent", "idle", "deferred_503", "transport_error"}:
        if result.error:
            print(f"yui-memory-signals: {result.status}: {result.error}", file=sys.stderr)
        return 0
    print(f"yui-memory-signals: {result.status}: {result.error}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
