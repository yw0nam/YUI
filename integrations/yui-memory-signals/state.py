"""Atomic JSON state ledger for yui-memory-signals (at-most-once per (note_id, due_at))."""

from __future__ import annotations

import json
import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

GC_RETENTION = timedelta(days=30)


def make_key(note_id: str, due_at: str) -> str:
    return f"{note_id}|{due_at}"


def load_sent(state_path: Path) -> dict[str, str]:
    if not state_path.exists():
        return {}
    try:
        raw = json.loads(state_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    sent = raw.get("sent") if isinstance(raw, dict) else None
    if not isinstance(sent, dict):
        return {}
    return {str(k): str(v) for k, v in sent.items() if isinstance(k, str) and isinstance(v, str)}


def _parse_utc(raw: str) -> datetime | None:
    text = raw.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None or dt.utcoffset() is None:
        return None
    return dt.astimezone(timezone.utc)


def prune_stale(
    sent: dict[str, str],
    active_keys: set[str],
    now_utc: datetime,
) -> dict[str, str]:
    cutoff = now_utc - GC_RETENTION
    kept: dict[str, str] = {}
    for key, ts_raw in sent.items():
        if key in active_keys:
            kept[key] = ts_raw
            continue
        ts = _parse_utc(ts_raw)
        if ts is not None and ts >= cutoff:
            kept[key] = ts_raw
    return kept


def save_sent_atomic(state_path: Path, sent: dict[str, str], now_utc: datetime) -> None:
    state_path.parent.mkdir(parents=True, exist_ok=True)
    payload: dict[str, Any] = {
        "version": 1,
        "updated_at": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sent": dict(sorted(sent.items())),
    }
    encoded = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    fd, tmp_name = tempfile.mkstemp(prefix=".yui-mem-sig-", dir=str(state_path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(encoded)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_name, state_path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise
