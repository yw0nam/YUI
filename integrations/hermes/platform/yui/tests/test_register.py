"""What ``register`` hands the gateway, starting with the platform hint the agent reads."""

from __future__ import annotations

from gateway_stub import STUB_SECRETS
from support import FakeConfig
from yui import register
from yui.src.express import tools


class FakeCtx:
    """Records the platform and CLI registrations; the tool and hook calls only have to succeed."""

    def __init__(self) -> None:
        self.platform: dict = {}
        self.tools: list[dict] = []
        self.cli: dict = {}

    def register_tool(self, **kwargs) -> None:
        self.tools.append(kwargs)

    def register_hook(self, hook, callback) -> None:
        pass

    def register_platform(self, **kwargs) -> None:
        self.platform = kwargs

    def register_cli_command(self, **kwargs) -> None:
        self.cli = kwargs


def test_the_platform_hint_sends_long_independent_work_to_a_background_delegation(monkeypatch):
    monkeypatch.setattr(tools, "_ctx", None)
    monkeypatch.setattr(tools, "_declared", "")
    ctx = FakeCtx()

    register(ctx)

    hint = ctx.platform["platform_hint"].lower()
    assert "when a delegation tool is available" in hint
    assert "background delegation" in hint


def test_the_platform_hint_says_how_a_reminder_the_user_asked_for_is_marked(monkeypatch):
    monkeypatch.setattr(tools, "_ctx", None)
    monkeypatch.setattr(tools, "_declared", "")
    ctx = FakeCtx()

    register(ctx)

    hint = ctx.platform["platform_hint"]
    assert "[TIME_SENSITIVE]" in hint
    assert 'wrap_response "off"' in hint


def test_generate_express_is_offered_on_the_yui_platform_only(monkeypatch):
    monkeypatch.setattr(tools, "_ctx", None)
    monkeypatch.setattr(tools, "_declared", "")
    ctx = FakeCtx()

    register(ctx)

    registered = [call for call in ctx.tools if call["name"] == "generate_express"]
    assert len(registered) == 1
    assert registered[0].get("default_platforms") == ("yui",)


def test_the_platform_registers_a_cron_home_channel_so_deliver_yui_reaches_her(monkeypatch):
    monkeypatch.setattr(tools, "_ctx", None)
    monkeypatch.setattr(tools, "_declared", "")
    ctx = FakeCtx()

    register(ctx)

    assert ctx.platform.get("cron_deliver_env_var") == "YUI_HOME_CHANNEL"


def test_a_key_on_hermes_secret_route_marks_the_platform_connected(monkeypatch):
    monkeypatch.setattr(tools, "_ctx", None)
    monkeypatch.setattr(tools, "_declared", "")
    ctx = FakeCtx()
    register(ctx)
    is_connected = ctx.platform["is_connected"]

    assert is_connected(FakeConfig()) is False
    monkeypatch.setitem(STUB_SECRETS, "YUI_PLATFORM_KEY", "scoped-key")
    assert is_connected(FakeConfig()) is True
