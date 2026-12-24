"""Install the gateway stubs before any ``yui`` module import."""

from __future__ import annotations

import pytest
from gateway_stub import install_stubs, reset_config_stub

install_stubs()


@pytest.fixture(autouse=True)
def _fresh_config_stub():
    reset_config_stub()


@pytest.fixture(autouse=True)
def _no_tool_handles(monkeypatch):
    """A handle belongs to the Hermes that gave it, and each test brings its own."""
    from yui.src.express import tools
    from yui.src.tools import registry

    monkeypatch.setattr(tools, "_handle", None)
    monkeypatch.setattr(registry, "_handles", {})
