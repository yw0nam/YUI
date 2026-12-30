"""Which chat the gateway is currently running a turn for."""

from __future__ import annotations

from . import state


def _env(name: str) -> str:
    from gateway.session_context import get_session_env

    return str(get_session_env(name) or "").strip()


def current_chat_id() -> str:
    """The chat of the turn in flight; with the context empty, the sole connected client."""
    chat_id = _env("HERMES_SESSION_CHAT_ID")
    if chat_id:
        return chat_id
    if _env("HERMES_CRON_SESSION") and _env("HERMES_CRON_AUTO_DELIVER_PLATFORM") == "yui":
        chat_id = _env("HERMES_CRON_AUTO_DELIVER_CHAT_ID")
        if chat_id:
            return chat_id
    connected = state.connected_chats()
    return connected[0] if len(connected) == 1 else ""


def tool_status_chat_id() -> str:
    """The chat a tool_status frame belongs to; no unrelated run reaches a sole connected client."""
    chat_id = _env("HERMES_SESSION_CHAT_ID")
    if chat_id:
        return chat_id
    connected = state.connected_chats()
    sole = connected[0] if len(connected) == 1 else ""
    if _env("HERMES_CRON_SESSION"):
        if _env("HERMES_CRON_AUTO_DELIVER_PLATFORM") != "yui":
            return ""
        return _env("HERMES_CRON_AUTO_DELIVER_CHAT_ID") or sole
    return sole if sole and state.turn_id(sole) is not None else ""
