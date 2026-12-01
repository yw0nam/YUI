"""Install the gateway stubs before any ``yui`` module import."""

from __future__ import annotations

import aiohttp
import pytest
from gateway_stub import install_stubs
from push_frames import check_backend_frame

install_stubs()


@pytest.fixture(autouse=True)
def frames_follow_the_fixtures(monkeypatch):
    """Every frame a test client reads from the adapter follows the shared push-frame fixtures."""
    receive_json = aiohttp.ClientWebSocketResponse.receive_json

    async def checked(self, *args, **kwargs):
        frame = await receive_json(self, *args, **kwargs)
        check_backend_frame(frame)
        return frame

    monkeypatch.setattr(aiohttp.ClientWebSocketResponse, "receive_json", checked)
