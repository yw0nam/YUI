"""The plugin's Hermes hooks, registered at load and again at the turn start after a reload dropped them.

Hermes reloads every plugin when one is installed or enabled in a running gateway. The connected
adapter stays with the modules it was built from, so these modules register their hooks again.
"""

from __future__ import annotations

import logging
from typing import Any

from ..speech import speech
from . import delegations, reasoning, tool_status, usage

logger = logging.getLogger(__name__)

RELOAD_SETTLE_S = 1.0

_HOOKS = (
    ("subagent_start", delegations.on_subagent_start),
    ("subagent_stop", delegations.on_subagent_stop),
    ("on_stream_delta", reasoning.on_stream_delta),
    ("on_stream_delta", speech.on_stream_delta),
    ("pre_tool_call", tool_status.on_pre_tool_call),
    ("post_tool_call", tool_status.on_post_tool_call),
    ("post_api_request", usage.on_post_api_request),
)

_ctx: Any = None
_handles: dict[tuple, Any] = {}


def set_context(ctx: Any) -> None:
    global _ctx
    _ctx = ctx


def declare() -> None:
    """Register each hook that holds no active registration."""
    if _ctx is None:
        return
    for entry in _HOOKS:
        if getattr(_handles.get(entry), "active", False):
            continue
        try:
            _handles[entry] = _ctx.register_hook(*entry)
        except Exception:
            logger.warning("YUI: failed to register the %s hook", entry[0], exc_info=True)
