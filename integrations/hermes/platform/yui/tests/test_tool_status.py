"""Which tool the agent is using: the tool hooks."""

from __future__ import annotations

import pytest
from gateway_stub import STUB_ENV
from yui.src.activity import tool_status
from yui.src.turns import state

CHAT = "yui-3f9a2c1d"
NO_RUN = ("", "")


@pytest.fixture(autouse=True)
def clean():
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    yield
    tool_status.set_sink(None)
    tool_status.set_end_sink(None)
    for name in (
        "HERMES_SESSION_CHAT_ID",
        "HERMES_CRON_SESSION",
        "HERMES_CRON_AUTO_DELIVER_PLATFORM",
        "HERMES_CRON_AUTO_DELIVER_CHAT_ID",
    ):
        STUB_ENV.pop(name, None)


def collect() -> list[tuple[str, str, str, str | None, str | None, tuple[str, str]]]:
    taken: list[tuple[str, str, str, str | None, str | None, tuple[str, str]]] = []
    tool_status.set_sink(
        lambda chat_id, tool_state, tool_name, call_id, kind, run_key: taken.append(
            (chat_id, tool_state, tool_name, call_id, kind, run_key)
        )
    )
    return taken


def test_a_pre_tool_call_hands_running_to_the_sink_and_returns_none():
    taken = collect()
    result = tool_status.on_pre_tool_call(tool_name="read_file", task_id="", session_id="")
    assert result is None
    assert taken == [(CHAT, "running", "read_file", None, "files", NO_RUN)]


def test_a_post_tool_call_hands_done_to_the_sink():
    taken = collect()
    tool_status.on_post_tool_call(tool_name="read_file", task_id="", session_id="")
    assert taken == [(CHAT, "done", "read_file", None, "files", NO_RUN)]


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
    assert taken == [(CHAT, "running", tool_name, "call-7", kind, NO_RUN)]


def test_a_post_tool_call_hands_the_call_id_and_the_kind_to_the_sink():
    taken = collect()
    tool_status.on_post_tool_call(tool_name="patch", task_id="", session_id="", tool_call_id="call-7")
    assert taken == [(CHAT, "done", "patch", "call-7", "files", NO_RUN)]


@pytest.mark.parametrize(
    ("status", "result"),
    [("error", "boom"), ("blocked", "blocked by a plugin")],
)
def test_a_call_that_errored_or_was_refused_hands_failed_to_the_sink(status, result):
    taken = collect()
    tool_status.on_post_tool_call(
        tool_name="read_file", task_id="", session_id="", status=status, result=result
    )
    assert taken == [(CHAT, "failed", "read_file", None, "files", NO_RUN)]


def test_a_body_action_that_did_not_answer_ok_hands_failed_to_the_sink():
    taken = collect()
    tool_status.on_post_tool_call(
        tool_name="body_action", task_id="", session_id="", status="ok", result="busy"
    )
    assert taken == [(CHAT, "failed", "body_action", None, None, NO_RUN)]
    tool_status.on_post_tool_call(
        tool_name="body_action", task_id="", session_id="", status="ok", result="ok"
    )
    assert taken == [
        (CHAT, "failed", "body_action", None, None, NO_RUN),
        (CHAT, "done", "body_action", None, None, NO_RUN),
    ]


def test_a_look_result_starting_with_error_reports_done():
    taken = collect()
    tool_status.on_post_tool_call(
        tool_name="look", task_id="", session_id="", status="ok", result="error: client disconnected"
    )
    assert taken == [(CHAT, "done", "look", None, None, NO_RUN)]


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
    assert taken == [(CHAT, "running", "read_file", None, "files", ("sess-1", "sess-1"))]


def test_a_cron_runs_own_call_is_reported_with_its_run_key():
    taken = collect()
    tool_status.on_pre_tool_call(tool_name="read_file", task_id="cron:job1:exec1", session_id="sess-1")
    assert taken == [(CHAT, "running", "read_file", None, "files", ("sess-1", "cron:job1:exec1"))]


def test_a_subagent_spawned_in_a_cron_run_stays_suppressed():
    taken = collect()
    STUB_ENV["HERMES_CRON_SESSION"] = "1"
    tool_status.on_pre_tool_call(tool_name="read_file", task_id="subagent-123", session_id="sess-1")
    tool_status.on_post_tool_call(tool_name="read_file", task_id="subagent-123", session_id="sess-1")
    assert taken == []


def test_with_no_chat_and_no_connected_client_nothing_reaches_the_sink():
    taken = collect()
    STUB_ENV.pop("HERMES_SESSION_CHAT_ID", None)
    state.set_connected(CHAT, False)
    tool_status.on_pre_tool_call(tool_name="read_file", task_id="", session_id="")
    tool_status.on_post_tool_call(tool_name="read_file", task_id="", session_id="")
    assert taken == []


@pytest.mark.parametrize(
    ("session_id", "task_id", "expected"),
    [
        ("sess-1", "cron:job1:exec1", ("sess-1", "cron:job1:exec1")),
        ("sess-1", None, ("sess-1", "")),
        (None, None, ("", "")),
    ],
)
def test_on_session_end_hands_its_run_key_to_the_end_sink(session_id, task_id, expected):
    ended: list[tuple[str, str]] = []
    tool_status.set_end_sink(ended.append)
    tool_status.on_session_end(session_id=session_id, task_id=task_id)
    assert ended == [expected]


def test_on_session_end_without_an_end_sink_does_nothing():
    assert tool_status.on_session_end(session_id="s", task_id="t") is None
