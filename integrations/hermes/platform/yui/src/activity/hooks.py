"""The plugin's Hermes hooks."""

from __future__ import annotations

from typing import Any

_ctx: Any = None
_handles: dict[tuple, Any] = {}


def declare() -> None:
    return None
