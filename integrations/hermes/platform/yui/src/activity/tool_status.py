"""Which tool the agent is using, as the client's chip and tool phrase show it."""

from __future__ import annotations

import logging
from collections.abc import Callable

from ..express import tools
from ..turns import session

logger = logging.getLogger(__name__)

# Which tool panel a hermes tool's calls raise, for the tools the client does not declare itself.
_KINDS = {
    "web_search": "web",
    "web_extract": "web",
    "terminal": "terminal",
    "execute_code": "terminal",
    "process_manage": "terminal",
    "read_terminal": "terminal",
    "close_terminal": "terminal",
    "read_file": "files",
    "write_file": "files",
    "patch": "files",
    "search_files": "files",
}

_sink: Callable[[str, str, str, str | None, str | None], None] | None = None


def set_sink(callback: Callable[[str, str, str, str | None, str | None], None] | None) -> None:
    """Who to hand a tool state to; the adapter frames it onto its loop."""
    global _sink
    _sink = callback


def _kind(tool_name: str) -> str | None:
    """The tool panel the name raises, or none for a tool without one."""
    return "web" if tool_name.startswith("browser_") else _KINDS.get(tool_name)


def on_pre_tool_call(
    tool_name: object = None,
    task_id: object = None,
    session_id: object = None,
    tool_call_id: object = None,
    **_kwargs: object,
) -> None:
    """A tool call starts. The gateway awaits a dict to alter the call, so nothing is returned."""
    _report("running", tool_name, task_id, session_id, tool_call_id)


def on_post_tool_call(
    tool_name: object = None,
    task_id: object = None,
    session_id: object = None,
    result: object = None,
    status: object = None,
    tool_call_id: object = None,
    **_kwargs: object,
) -> None:
    """A tool call came back."""
    _report(
        "failed" if _failed(tool_name, result, status) else "done",
        tool_name,
        task_id,
        session_id,
        tool_call_id,
    )


def _failed(tool_name: object, result: object, status: object) -> bool:
    """A call that errored or Hermes refused fails, and so does a non-ok body action (a non-string is not ok)."""
    if status in ("error", "blocked"):
        return True
    name = str(tool_name or "")
    if name == "body_action":
        return result != "ok"
    return False


def _report(state: str, tool_name: object, task_id: object, session_id: object, tool_call_id: object) -> None:
    """One call's state to the sink, when the call is work a YUI turn's agent is waiting on."""
    name = str(tool_name or "")
    task = str(task_id or "")
    if not name or name == tools.TOOL_NAME:
        return
    if task and task != str(session_id or ""):
        return
    chat_id = session.current_chat_id()
    sink = _sink
    if not chat_id or sink is None:
        return
    call_id = tool_call_id if isinstance(tool_call_id, str) and tool_call_id else None
    try:
        sink(chat_id, state, name, call_id, _kind(name))
    except Exception:
        logger.debug("yui: tool status sink failed", exc_info=True)
