"""The plugin's Hermes hooks, registered at load, at every turn start and after a plugin reload.

Hermes reloads every plugin when one is installed or enabled in a running gateway. The connected
adapter stays with the modules it was built from, so these modules register their hooks again.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any

from ..speech import speech
from . import delegations, reasoning, tool_status, usage

logger = logging.getLogger(__name__)

# The unload callback runs while the reload still clears the hook table; that takes milliseconds.
RELOAD_SETTLE_S = 1.0

_HOOKS = (
    ("subagent_start", delegations.on_subagent_start),
    ("subagent_stop", delegations.on_subagent_stop),
    ("on_stream_delta", reasoning.on_stream_delta),
    ("on_stream_delta", speech.on_stream_delta),
    ("pre_tool_call", tool_status.on_pre_tool_call),
    ("post_tool_call", tool_status.on_post_tool_call),
    ("on_session_end", tool_status.on_session_end),
    ("post_api_request", usage.on_post_api_request),
)

_ctx: Any = None
_handles: dict[tuple, Any] = {}
_unload: Any = None
_reload_sink: Callable[[], None] | None = None


def set_context(ctx: Any) -> None:
    global _ctx
    _ctx = ctx


def set_reload_sink(callback: Callable[[], None] | None) -> None:
    """Who to tell that a reload dropped the hooks; the adapter declares them again from its loop."""
    global _reload_sink
    _reload_sink = callback


def _dropped() -> None:
    if _reload_sink is not None:
        _reload_sink()


def declare() -> None:
    """Register every hook on every call; the earlier registration goes once the new one stands."""
    global _unload
    if _ctx is None:
        return
    for entry in _HOOKS:
        earlier = _handles.get(entry)
        try:
            _handles[entry] = _ctx.register_hook(*entry)
        except Exception:
            logger.warning("YUI: failed to register the %s hook", entry[0], exc_info=True)
            continue
        if earlier is not None:
            earlier.dispose()
    # Disposing an unload registration runs its callback, so an active one stays.
    if not getattr(_unload, "active", False):
        try:
            _unload = _ctx.on_unload(_dropped)
        except Exception:
            logger.warning("YUI: failed to register the unload callback", exc_info=True)
