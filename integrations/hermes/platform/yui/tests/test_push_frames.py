"""The adapter against the push-frame fixtures shared with the OpenClaw channel plugin."""

from __future__ import annotations

import asyncio

import pytest
from aiohttp.test_utils import TestClient, TestServer
from push_frames import FIXTURES
from test_adapter import FakeConfig, recv, wait_for
from yui.src.activity import delegations
from yui.src.transport.adapter import YuiAdapter
from yui.src.turns import state

CLIENT = FIXTURES["client"]
CHAT = CLIENT["hello"]["chat_id"]


@pytest.fixture(autouse=True)
def clean():
    yield
    state.reset(CHAT)
    state.set_connected(CHAT, False)
    state.close_turns(CHAT)
    state.take_closing(CHAT)
    delegations.forget(CHAT)


@pytest.fixture
async def adapter():
    made = YuiAdapter(FakeConfig(key=CLIENT["hello"]["key"]))
    yield made
    await made.disconnect()


@pytest.fixture
async def client(adapter):
    served = TestClient(TestServer(adapter.build_app()))
    await served.start_server()
    yield served
    await served.close()


async def test_every_client_fixture_frame_is_accepted(client, adapter):
    ws = await client.ws_connect("/ws")
    await ws.send_json(CLIENT["hello"])
    assert (await recv(ws))["type"] == "ready"
    assert await recv(ws) == {"type": "delegations", "items": []}
    assert state.vocabulary(CHAT).emotion_ids == CLIENT["hello"]["vocabulary"]["emotion_ids"]
    assert state.client_tools(CHAT) == CLIENT["hello"]["tools"]

    await ws.send_json(CLIENT["vocabulary"])
    await wait_for(lambda: state.vocabulary(CHAT).emotion_ids == ["neutral"])
    await ws.send_json(CLIENT["tools"])
    await wait_for(lambda: state.client_tools(CHAT) == CLIENT["tools"]["tools"])
    await ws.send_json(CLIENT["turn"])
    await wait_for(lambda: adapter.dispatched)
    assert adapter.dispatched[-1].message_id == CLIENT["turn"]["turn_id"]
    await ws.send_json(CLIENT["reset"])
    await wait_for(lambda: adapter.dispatched[-1].text == "/new")
    assert await recv(ws) == {"type": "delegations", "items": []}
    await ws.send_json(CLIENT["stop"])
    await ws.send_json(CLIENT["tool_result"])

    assert not ws.closed
    with pytest.raises(asyncio.TimeoutError):
        await ws.receive(timeout=0.2)
