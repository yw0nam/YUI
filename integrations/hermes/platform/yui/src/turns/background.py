"""Background runs that act on a chat without an open client turn.

A run the gateway starts on its own has no client turn id; it keeps a minted ``hermes-<n>`` here
from its first tool call until its session ends or its turn id goes idle.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable
from dataclasses import dataclass

RunKey = tuple[str, str]


@dataclass
class _Run:
    chat_id: str
    turn_id: str
    last_at: float


_lock = threading.Lock()
_runs: dict[RunKey, _Run] = {}


def _clock() -> float:
    return time.monotonic()


def start_or_get(run_key: RunKey, chat_id: str, mint_fn: Callable[[], str], now: float | None = None) -> str:
    """The run's turn id, minted once by ``mint_fn``; refreshes its idle clock."""
    at = _clock() if now is None else now
    with _lock:
        run = _runs.get(run_key)
        if run is None:
            run = _Run(chat_id=chat_id, turn_id=mint_fn(), last_at=at)
            _runs[run_key] = run
        else:
            run.last_at = at
        return run.turn_id


def get(run_key: RunKey, now: float | None = None) -> str | None:
    """The run's turn id, refreshing its idle clock; never mints one."""
    at = _clock() if now is None else now
    with _lock:
        run = _runs.get(run_key)
        if run is None:
            return None
        run.last_at = at
        return run.turn_id


def _newest_chat_key(chat_id: str) -> RunKey | None:
    keys = [key for key, run in _runs.items() if run.chat_id == chat_id]
    if not keys:
        return None
    return max(keys, key=lambda key: _runs[key].last_at)


def active_turn_for_chat(chat_id: str) -> str | None:
    """The newest active background run's turn id on this chat, if any."""
    with _lock:
        key = _newest_chat_key(chat_id)
        return None if key is None else _runs[key].turn_id


def pop(run_key: RunKey) -> tuple[str, str] | None:
    """Remove a run and return its chat id and turn id."""
    with _lock:
        run = _runs.pop(run_key, None)
        return (run.chat_id, run.turn_id) if run is not None else None


def pop_active_for_chat(chat_id: str) -> str | None:
    """Remove the newest active run of this chat and return its turn id."""
    with _lock:
        key = _newest_chat_key(chat_id)
        if key is None:
            return None
        return _runs.pop(key).turn_id


def pop_chat(chat_id: str) -> list[str]:
    """Remove every run of this chat and return their turn ids, newest first."""
    with _lock:
        keys = sorted(
            (key for key, run in _runs.items() if run.chat_id == chat_id),
            key=lambda key: _runs[key].last_at,
            reverse=True,
        )
        return [_runs.pop(key).turn_id for key in keys]


def pop_expired(now: float | None = None, ttl_s: float = 180.0) -> list[tuple[str, str]]:
    """Remove and return the chat id and turn id of runs idle for at least ``ttl_s``."""
    at = _clock() if now is None else now
    with _lock:
        expired = [(key, run) for key, run in _runs.items() if at - run.last_at >= ttl_s]
        for key, _ in expired:
            del _runs[key]
        return [(run.chat_id, run.turn_id) for _, run in expired]


def clear() -> None:
    with _lock:
        _runs.clear()
