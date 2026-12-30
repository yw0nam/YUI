"""What ``register`` hands the gateway, starting with the platform hint the agent reads."""

from __future__ import annotations

import pytest
import yui
from gateway_stub import STUB_SECRETS
from support import FakeConfig
from yui import register
from yui.src.express import tools


class FakeCtx:
    """Records the platform, CLI and skill registrations; the tool and hook calls only have to succeed."""

    def __init__(self) -> None:
        self.platform: dict = {}
        self.tools: list[dict] = []
        self.cli: dict = {}
        self.skills: list[tuple[str, object, str]] = []

    def register_skill(self, name, path, description="") -> None:
        self.skills.append((name, path, description))

    def register_tool(self, **kwargs) -> None:
        self.tools.append(kwargs)

    def register_hook(self, hook, callback) -> None:
        pass

    def register_platform(self, **kwargs) -> None:
        self.platform = kwargs

    def register_cli_command(self, **kwargs) -> None:
        self.cli = kwargs


def test_register_registers_the_shared_skills_and_not_the_platform_ones(monkeypatch, tmp_path):
    speaking = tmp_path / "skills" / "yui-speaking" / "SKILL.md"
    speaking.parent.mkdir(parents=True)
    speaking.write_text(
        "---\nname: yui-speaking\ndescription: Read when you answer as a character.\n---\n",
        encoding="utf-8",
    )
    installer = tmp_path / "skills" / "yui-platform-install" / "SKILL.md"
    installer.parent.mkdir(parents=True)
    installer.write_text("---\nname: yui-platform-install\n---\n", encoding="utf-8")
    monkeypatch.setattr(yui, "__file__", str(tmp_path / "__init__.py"))
    monkeypatch.setattr(tools, "_ctx", None)
    monkeypatch.setattr(tools, "_declared", "")
    ctx = FakeCtx()

    register(ctx)

    assert ctx.skills == [("yui-speaking", speaking.resolve(), "Read when you answer as a character.")]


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


@pytest.mark.parametrize(
    ("extra", "secrets", "connected"),
    [
        ({}, {}, False),
        ({"key": "inline-key"}, {}, True),
        ({}, {"YUI_PLATFORM_KEY": "scoped-key"}, True),
    ],
)
def test_a_key_in_the_block_or_on_the_secret_route_marks_the_platform_connected(
    monkeypatch, extra, secrets, connected
):
    monkeypatch.setattr(tools, "_ctx", None)
    monkeypatch.setattr(tools, "_declared", "")
    for name, value in secrets.items():
        monkeypatch.setitem(STUB_SECRETS, name, value)
    ctx = FakeCtx()

    register(ctx)

    assert ctx.platform["is_connected"](FakeConfig(**extra)) is connected
