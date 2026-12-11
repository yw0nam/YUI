"""``hermes yui setup`` and the gateway wizard: what each saves to the profile's config and env."""

from __future__ import annotations

import argparse
import re

import gateway_stub
import pytest
from gateway_stub import SAVED_CONFIGS, SAVED_ENV, STUB_ANSWERS, STUB_CONFIG, STUB_REFUSALS, STUB_SECRETS
from test_register import FakeCtx
from yui import register
from yui.src.express import tools

AFTER_SETUP = (
    "Print the key for YUI's Connection page: hermes yui key",
    "Restart the gateway for changes to take effect: hermes gateway restart",
)

TOOLSETS = ["hermes-cli", "delegation", "skills", "yui"]


def registered(monkeypatch) -> FakeCtx:
    monkeypatch.setattr(tools, "_ctx", None)
    monkeypatch.setattr(tools, "_declared", "")
    ctx = FakeCtx()
    register(ctx)
    return ctx


def hermes_yui(monkeypatch, *argv):
    """Runs ``hermes yui <argv>`` the way Hermes does: build the parser, parse, call the handler."""
    cli = registered(monkeypatch).cli
    parser = argparse.ArgumentParser(prog="hermes yui")
    cli["setup_fn"](parser)
    args = parser.parse_args(list(argv))
    cli["handler_fn"](args)


def wizard(monkeypatch):
    """Runs the ``setup_fn`` Hermes calls from ``hermes gateway setup``."""
    registered(monkeypatch).platform["setup_fn"]()


def expected_config(port, host="127.0.0.1", **extra) -> dict:
    return {
        "platforms": {"yui": {"enabled": True, "extra": {"host": host, "port": port, **extra}}},
        "platform_toolsets": {"yui": TOOLSETS},
        "display": {"platforms": {"yui": {"show_reasoning": False, "runtime_footer": {"enabled": False}}}},
    }


def test_setup_with_a_port_enables_the_platform_and_stores_a_new_key_in_the_env(monkeypatch, capsys):
    hermes_yui(monkeypatch, "setup", "--port", "8700")

    assert SAVED_CONFIGS == [expected_config(8700)]
    assert list(SAVED_ENV) == ["YUI_PLATFORM_KEY"]
    key = SAVED_ENV["YUI_PLATFORM_KEY"]
    assert re.fullmatch(r"yui-[0-9a-f]{32}", key)
    out = capsys.readouterr().out
    assert key not in out
    for line in AFTER_SETUP:
        assert line in out


def test_setup_keeps_what_is_set_and_adds_the_missing_toolsets(monkeypatch):
    STUB_CONFIG.update(
        {
            "platform_toolsets": {"yui": '["hermes-cli", "mcp-notes"]'},
            "platforms": {"yui": {"extra": {"host": "0.0.0.0", "port": 9100, "key": "yui-kept"}}},
        }
    )

    hermes_yui(monkeypatch, "setup")

    expected = expected_config(9100, host="0.0.0.0", key="yui-kept")
    expected["platform_toolsets"]["yui"] = ["hermes-cli", "mcp-notes", "delegation", "skills", "yui"]
    assert SAVED_CONFIGS == [expected]
    assert SAVED_ENV == {}


def test_setup_stores_no_key_when_the_secret_route_already_has_one(monkeypatch):
    monkeypatch.setitem(STUB_SECRETS, "YUI_PLATFORM_KEY", "yui-from-env")

    hermes_yui(monkeypatch, "setup")

    assert SAVED_CONFIGS == [expected_config(8646)]
    assert SAVED_ENV == {}


def test_setup_refuses_a_port_the_gateway_cannot_bind(monkeypatch):
    with pytest.raises(SystemExit) as raised:
        hermes_yui(monkeypatch, "setup", "--port", "0")

    assert raised.value.code == 2
    assert SAVED_CONFIGS == []
    assert SAVED_ENV == {}


@pytest.mark.parametrize("refusal", ["config", "managed"])
def test_setup_saves_nothing_and_exits_1_when_hermes_refuses_the_config_write(monkeypatch, capsys, refusal):
    STUB_REFUSALS[refusal] = "config.yaml cannot be read"

    with pytest.raises(SystemExit) as raised:
        hermes_yui(monkeypatch, "setup", "--port", "8700")

    assert raised.value.code == 1
    assert SAVED_CONFIGS == []
    assert SAVED_ENV == {}
    out = capsys.readouterr().out
    for line in AFTER_SETUP:
        assert line not in out


def test_the_gateway_wizard_saves_the_same_setup_for_the_port_it_is_given(monkeypatch, capsys):
    STUB_ANSWERS.append("8700")

    wizard(monkeypatch)

    assert SAVED_CONFIGS == [expected_config(8700)]
    assert list(SAVED_ENV) == ["YUI_PLATFORM_KEY"]
    assert re.fullmatch(r"yui-[0-9a-f]{32}", SAVED_ENV["YUI_PLATFORM_KEY"])
    out = capsys.readouterr().out
    for line in AFTER_SETUP:
        assert line in out


def test_the_gateway_wizard_saves_nothing_for_a_port_the_gateway_cannot_bind(monkeypatch, capsys):
    STUB_ANSWERS.append("70000")

    wizard(monkeypatch)

    assert SAVED_CONFIGS == []
    assert SAVED_ENV == {}
    shown = capsys.readouterr()
    assert "'70000' is not a port from 1 to 65535" in shown.out + shown.err


@pytest.mark.parametrize(
    ("raw", "effective", "secret", "printed"),
    [
        ({"platforms": {"yui": {"extra": {"key": "yui-kept"}}}}, None, "yui-from-env", "yui-kept"),
        ({}, None, "yui-from-env", "yui-from-env"),
        (
            {"platforms": {"yui": {"extra": {"key": "${YUI_K}"}}}},
            {"platforms": {"yui": {"extra": {"key": "yui-expanded"}}}},
            "",
            "yui-expanded",
        ),
    ],
    ids=["config key wins", "secret route alone", "effective config expands a reference"],
)
def test_key_prints_the_key_the_adapter_receives(monkeypatch, capsys, raw, effective, secret, printed):
    STUB_CONFIG.update(raw)
    gateway_stub.STUB_EFFECTIVE = effective
    if secret:
        monkeypatch.setitem(STUB_SECRETS, "YUI_PLATFORM_KEY", secret)

    hermes_yui(monkeypatch, "key")

    assert capsys.readouterr().out == printed + "\n"


def test_key_exits_1_and_names_the_setup_command_when_no_key_is_set(monkeypatch, capsys):
    with pytest.raises(SystemExit) as raised:
        hermes_yui(monkeypatch, "key")

    assert raised.value.code == 1
    shown = capsys.readouterr()
    assert shown.out == ""
    assert shown.err == "No key is set. Run: hermes yui setup\n"
