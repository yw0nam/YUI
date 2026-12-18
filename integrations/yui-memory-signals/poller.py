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

import state

DEFAULT_TIMEOUT_S = 5.0
DEFAULT_URGENT_WINDOW_S = 3600
DEFAULT_MAX_ITEMS_PER_TICK = 5
DEFAULT_RECALL_MAX_TOKENS = 8000
MAX_LABEL_CODEPOINTS = 120
SIGNAL_SOURCE = "yui-memory-signals"
SIGNAL_EVENT_TYPE = "memory.prospective.due"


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


def _parse_iso_utc(raw: Any) -> datetime | None:
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    if not text:
        return None
    if text.endswith("Z") or text.endswith("z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        return None
    return parsed.astimezone(timezone.utc)


def _truncate_label(label: str) -> str:
    cleaned = " ".join(label.split())
    if len(cleaned) <= MAX_LABEL_CODEPOINTS:
        return cleaned
    return cleaned[: MAX_LABEL_CODEPOINTS - 1] + "…"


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
            raw = resp.read().decode("utf-8")
            if not 200 <= status < 300:
                return None, f"memory HTTP {status}"
    except urllib_error.HTTPError as err:
        return None, f"memory HTTP {err.code}"
    except Exception as err:  # noqa: BLE001
        return None, f"memory transport error: {err}"
    try:
        parsed = json.loads(raw) if raw else {}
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
        if item.get("redacted") is True:
            continue
        if str(item.get("recall_policy") or "").strip().lower() == "ask_first":
            continue
        if str(item.get("status") or "open").strip().lower() != "open":
            continue
        note_id = str(item.get("id") or "").strip()
        due_raw = item.get("due_at")
        due_dt = _parse_iso_utc(due_raw)
        if not note_id or due_dt is None or not isinstance(due_raw, str):
            continue
        key = state.make_key(note_id, due_raw.strip())
        active_keys.add(key)
        if key in sent:
            continue
        signal_item = {
            "kind": "memory_reminder",
            "id": note_id,
            "title": str(item.get("title") or "").strip(),
            "due_at": due_raw.strip(),
            "status": "open",
            "overdue": due_dt <= now_utc,
        }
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
        envelope["label"] = _truncate_label(cfg.label)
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
    except Exception as err:  # noqa: BLE001
        return "transport_error", str(err), event_id


def poll_once(
    cfg: PollerConfig,
    *,
    now: datetime | None = None,
    opener: Callable[..., Any] | None = None,
) -> PollResult:
    now_utc = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    http_open = opener or urllib_request.urlopen

    items, mem_err = _fetch_prospective_items(cfg, now_utc, http_open)
    if mem_err is not None or items is None:
        return PollResult(status="memory_error", error=mem_err or "memory error")

    sent = state.load_sent(cfg.state_path)
    candidates, active_keys = _select_candidates(items, sent, now_utc)
    pruned = state.prune_stale(sent, active_keys, now_utc)
    if not candidates:
        if pruned != sent and cfg.state_path.exists():
            state.save_sent_atomic(cfg.state_path, pruned, now_utc)
        return PollResult(status="idle", sent_count=0)

    limit = max(1, cfg.max_items_per_tick)
    batch = candidates[:limit]
    delivery_status, err, event_id = _post_signals(cfg, batch, now_utc, http_open)
    if delivery_status != "sent":
        return PollResult(status=delivery_status, sent_count=0, event_id=event_id, error=err)

    stamp = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    for _, key, _ in batch:
        pruned[key] = stamp
    state.save_sent_atomic(cfg.state_path, pruned, now_utc)
    return PollResult(status="sent", sent_count=len(batch), event_id=event_id)


def _config_from_env(args: argparse.Namespace) -> PollerConfig:
    memory_url = (args.memory_url or os.environ.get("YUI_MEMORY_URL") or "").strip()
    api_key = (args.api_key or os.environ.get("YUI_MEMORY_API_KEY") or "").strip()
    signals_url = (args.signals_url or os.environ.get("YUI_SIGNALS_URL") or "").strip()
    character = (args.character or os.environ.get("YUI_MEMORY_CHARACTER") or "default").strip()
    if not memory_url or not api_key or not signals_url:
        raise ValueError("YUI_MEMORY_URL, YUI_MEMORY_API_KEY, and YUI_SIGNALS_URL are required")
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
            result = poll_once(cfg, opener=opener)
            if result.error:
                print(f"yui-memory-signals: {result.status}: {result.error}", file=sys.stderr)
            time.sleep(args.interval)

    result = poll_once(cfg, now=now, opener=opener)
    if result.status in {"sent", "idle", "deferred_503", "transport_error"}:
        if result.error:
            print(f"yui-memory-signals: {result.status}: {result.error}", file=sys.stderr)
        return 0
    print(f"yui-memory-signals: {result.status}: {result.error}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
