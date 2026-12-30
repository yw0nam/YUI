"""Which chat the gateway is currently running a turn for."""

from __future__ import annotations

import pytest
from gateway_stub import STUB_ENV
from yui.src.turns import session, state

CRON_ENV = (
    "HERMES_SESSION_CHAT_ID",
    "HERMES_CRON_SESSION",
    "HERMES_CRON_AUTO_DELIVER_PLATFORM",
    "HERMES_CRON_AUTO_DELIVER_CHAT_ID",
)


@pytest.fixture(autouse=True)
def clean():
    for name in CRON_ENV:
        STUB_ENV.pop(name, None)
    for chat in ("yui", "other"):
        state.set_connected(chat, False)
    yield
    for name in CRON_ENV:
        STUB_ENV.pop(name, None)
    for chat in ("yui", "other"):
        state.set_connected(chat, False)


def test_the_session_chat_wins_over_the_cron_delivery_target():
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = "yui-session"
    STUB_ENV["HERMES_CRON_SESSION"] = "1"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_PLATFORM"] = "yui"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_CHAT_ID"] = "yui-cron"
    assert session.current_chat_id() == "yui-session"


def test_a_yui_cron_run_routes_to_the_auto_delivery_chat_with_many_clients_connected():
    state.set_connected("yui", True)
    state.set_connected("other", True)
    STUB_ENV["HERMES_CRON_SESSION"] = "job-1"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_PLATFORM"] = "yui"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_CHAT_ID"] = "other"
    assert session.current_chat_id() == "other"


def test_a_yui_cron_run_with_no_chat_id_uses_the_sole_connected_client():
    state.set_connected("yui", True)
    STUB_ENV["HERMES_CRON_SESSION"] = "job-1"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_PLATFORM"] = "yui"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_CHAT_ID"] = ""
    assert session.current_chat_id() == "yui"


def test_a_yui_cron_run_with_no_chat_id_and_two_clients_reaches_no_chat():
    state.set_connected("yui", True)
    state.set_connected("other", True)
    STUB_ENV["HERMES_CRON_SESSION"] = "job-1"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_PLATFORM"] = "yui"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_CHAT_ID"] = ""
    assert session.current_chat_id() == ""


@pytest.mark.parametrize("platform", ["telegram", "local", "", "yui-cli"])
def test_a_cron_run_for_another_platform_never_leaks_onto_a_connected_yui_client(platform):
    state.set_connected("yui", True)
    STUB_ENV["HERMES_CRON_SESSION"] = "job-1"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_PLATFORM"] = platform
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_CHAT_ID"] = "yui"
    assert session.current_chat_id() == ""


def test_the_sole_connected_client_is_used_when_no_session_or_cron_context_is_set():
    state.set_connected("yui", True)
    assert session.current_chat_id() == "yui"
    state.set_connected("other", True)
    assert session.current_chat_id() == ""
