"""Helpers the adapter test files share: a config stand-in, one frame read, and a wait on a condition."""

from __future__ import annotations

import asyncio
import time


class FakeConfig:
    def __init__(self, **extra):
        self.extra = extra


async def recv(ws):
    """One frame, or a failure; a missing frame must not hang the suite."""
    return await asyncio.wait_for(ws.receive_json(), 2.0)


async def wait_for(predicate, timeout=2.0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("condition never held")
