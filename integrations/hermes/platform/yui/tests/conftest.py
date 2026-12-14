"""Install the gateway stubs before any ``yui`` module import."""

from __future__ import annotations

import pytest
from gateway_stub import install_stubs, reset_config_stub

install_stubs()


@pytest.fixture(autouse=True)
def _fresh_config_stub():
    reset_config_stub()
