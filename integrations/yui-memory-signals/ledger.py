"""Atomic JSON ledger, timestamp parsing, and process lock for yui-memory-signals."""

from __future__ import annotations

import contextlib
import fcntl
import json
import os
import re
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

GC_RETENTION = timedelta(days=30)
_ISO_FRAC_RE = re.compile(r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\.(\d+)([+-]\d{2}:\d{2})$")


def make_key(note_id: str, due_at: str) -> str:
    return f"{note_id}|{due_at}"


def parse_iso_utc(raw: Any) -> datetime | None:
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    if not text:
        return None
    if text.endswith("Z") or text.endswith("z"):
        text = text[:-1] + "+00:00"
    match = _ISO_FRAC_RE.match(text)
    if match:
        prefix, frac, offset = match.groups()
        text = f"{prefix}.{(frac + '000000')[:6]}{offset}"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None or dt.utcoffset() is None:
        return None
    return dt.astimezone(timezone.utc)


class LockHeldError(RuntimeError):
    pass


@contextlib.contextmanager
def state_lock(state_path: Path) -> Iterator[None]:
    state_path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    lock_path = state_path.with_name(state_path.name + ".lock")
    with open(lock_path, "a+", encoding="utf-8") as handle:
        try:
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as err:
            raise LockHeldError("another instance holds the lock") from err
        try:
            yield
        finally:
            fcntl.flock(handle.fileno(), fcntl.LOCK_UN)


def _backup_corrupt(state_path: Path, now_utc: datetime, reason: str) -> None:
    stamp = now_utc.strftime("%Y%m%dT%H%M%SZ")
    backup = state_path.with_name(f"{state_path.name}.corrupt-{stamp}")
    try:
        os.replace(state_path, backup)
        print(
            f"yui-memory-signals: corrupt ledger moved to {backup}: {reason}",
            file=sys.stderr,
        )
    except OSError:
        print(f"yui-memory-signals: unreadable ledger {state_path}: {reason}", file=sys.stderr)


def load_sent(state_path: Path, now_utc: datetime) -> dict[str, str]:
    if not state_path.exists():
        return {}
    try:
        raw = json.loads(state_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as err:
        _backup_corrupt(state_path, now_utc, str(err))
        return {}
    sent = raw.get("sent") if isinstance(raw, dict) else None
    if not isinstance(sent, dict) or not all(
        isinstance(key, str) and isinstance(value, str) for key, value in sent.items()
    ):
        _backup_corrupt(state_path, now_utc, "unexpected ledger shape")
        return {}
    return dict(sent)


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
        ts = parse_iso_utc(ts_raw)
        if ts is not None and ts >= cutoff:
            kept[key] = ts_raw
    return kept


def save_sent_atomic(state_path: Path, sent: dict[str, str], now_utc: datetime) -> None:
    state_path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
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
