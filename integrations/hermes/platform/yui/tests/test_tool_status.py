"""Which tool the agent is using: the tool hooks."""

from __future__ import annotations

import pytest
from gateway_stub import STUB_ENV
from yui.src.activity import tool_status
from yui.src.turns import state

CHAT = "yui-3f9a2c1d"


@pytest.fixture(autouse=True)
def clean():
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    yield
    tool_status.set_sink(None)
    STUB_ENV.pop("HERMES_SESSION_CHAT_ID", None)


def collect() -> list[tuple[str, str, str, str | None, str | None]]:
    taken: list[tuple[str, str, str, str | None, str | None]] = []
    tool_status.set_sink(
        lambda chat_id, tool_state, tool_name, call_id, kind: taken.append(
            (chat_id, tool_state, tool_name, call_id, kind)
        )
    )
    return taken


def test_a_pre_tool_call_hands_running_to_the_sink_and_returns_none():
    taken = collect()
    result = tool_status.on_pre_tool_call(tool_name="read_file", task_id="", session_id="")
    assert result is None
    assert taken == [(CHAT, "running", "read_file", None, "files")]


def test_a_post_tool_call_hands_done_to_the_sink():
    taken = collect()
    tool_status.on_post_tool_call(tool_name="read_file", task_id="", session_id="")
    assert taken == [(CHAT, "done", "read_file", None, "files")]


@pytest.mark.parametrize(
    ("tool_name", "kind"),
    [
        ("web_search", "web"),
        ("browser_exec", "web"),
        ("terminal", "terminal"),
        ("read_file", "files"),
        ("look", None),
    ],
)
def test_a_pre_tool_call_hands_the_call_id_and_the_kind_to_the_sink(tool_name, kind):
    taken = collect()
    tool_status.on_pre_tool_call(tool_name=tool_name, task_id="", session_id="", tool_call_id="call-7")
    assert taken == [(CHAT, "running", tool_name, "call-7", kind)]


def test_a_post_tool_call_hands_the_call_id_and_the_kind_to_the_sink():
    taken = collect()
    tool_status.on_post_tool_call(tool_name="patch", task_id="", session_id="", tool_call_id="call-7")
    assert taken == [(CHAT, "done", "patch", "call-7", "files")]


@pytest.mark.parametrize(
    ("status", "result"),
    [("error", "boom"), ("blocked", "blocked by a plugin")],
)
def test_a_call_that_errored_or_was_refused_hands_failed_to_the_sink(status, result):
    taken = collect()
    tool_status.on_post_tool_call(
        tool_name="read_file", task_id="", session_id="", status=status, result=result
    )
    assert taken == [(CHAT, "failed", "read_file", None, "files")]


def test_a_body_action_that_did_not_answer_ok_hands_failed_to_the_sink():
    taken = collect()
    tool_status.on_post_tool_call(
        tool_name="body_action", task_id="", session_id="", status="ok", result="busy"
    )
    assert taken == [(CHAT, "failed", "body_action", None, None)]
    tool_status.on_post_tool_call(
        tool_name="body_action", task_id="", session_id="", status="ok", result="ok"
    )
    assert taken == [(CHAT, "failed", "body_action", None, None), (CHAT, "done", "body_action", None, None)]


def test_a_look_result_starting_with_error_reports_done():
    taken = collect()
    tool_status.on_post_tool_call(
        tool_name="look", task_id="", session_id="", status="ok", result="error: client disconnected"
    )
    assert taken == [(CHAT, "done", "look", None, None)]


def test_generate_express_hands_nothing():
    taken = collect()
    tool_status.on_pre_tool_call(tool_name="generate_express", task_id="", session_id="")
    tool_status.on_post_tool_call(tool_name="generate_express", task_id="", session_id="")
    assert taken == []


def test_a_delegated_childs_call_hands_nothing_and_the_agents_own_does():
    taken = collect()
    tool_status.on_pre_tool_call(tool_name="read_file", task_id="child-1", session_id="sess-1")
    tool_status.on_post_tool_call(tool_name="read_file", task_id="child-1", session_id="sess-1")
    assert taken == []
    tool_status.on_pre_tool_call(tool_name="read_file", task_id="sess-1", session_id="sess-1")
    assert taken == [(CHAT, "running", "read_file", None, "files")]


def test_with_no_chat_and_no_connected_client_nothing_reaches_the_sink():
    taken = collect()
    STUB_ENV.pop("HERMES_SESSION_CHAT_ID", None)
    state.set_connected(CHAT, False)
    tool_status.on_pre_tool_call(tool_name="read_file", task_id="", session_id="")
    tool_status.on_post_tool_call(tool_name="read_file", task_id="", session_id="")
    assert taken == []
