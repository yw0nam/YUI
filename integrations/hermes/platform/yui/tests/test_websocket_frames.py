"""The adapter against the WebSocket frame fixtures shared with the OpenClaw channel plugin."""

from __future__ import annotations

import asyncio

import pytest
from aiohttp.test_utils import TestClient, TestServer
from support import FakeConfig, recv, wait_for
from websocket_frames import FIXTURES, check_backend_frame
from yui.src.activity import delegations
from yui.src.tools import pending
from yui.src.transport.adapter import YuiAdapter
from yui.src.turns import state

CLIENT = FIXTURES["client"]
CHAT = CLIENT["hello"]["chat_id"]


async def read(ws):
    """One frame the adapter sent, which must follow the shared fixtures."""
    frame = await recv(ws)
    check_backend_frame(frame)
    return frame


@pytest.fixture(autouse=True)
def clean():
    yield
    pending._calls.clear()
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
    assert (await read(ws))["type"] == "ready"
    assert await read(ws) == {"type": "delegations", "items": []}
    assert state.vocabulary(CHAT).emotion_ids == CLIENT["hello"]["vocabulary"]["emotion_ids"]
    assert state.vocabulary(CHAT).voice_schema == CLIENT["hello"]["vocabulary"]["voice_schema"]
    assert state.vocabulary(CHAT).voice_spec_id == CLIENT["hello"]["vocabulary"]["voice_spec_id"]
    assert state.client_tools(CHAT) == CLIENT["hello"]["tools"]

    await ws.send_json(CLIENT["vocabulary"])
    await wait_for(lambda: state.vocabulary(CHAT).emotion_ids == ["neutral"])
    await ws.send_json(CLIENT["tools"])
    await wait_for(lambda: state.client_tools(CHAT) == CLIENT["tools"]["tools"])
    await ws.send_json(CLIENT["turn"])
    await wait_for(lambda: adapter.dispatched)
    assert adapter.dispatched[-1].message_id == CLIENT["turn"]["turn_id"]
    await adapter.on_processing_start(adapter.dispatched[-1])
    await ws.send_json(CLIENT["stop"])
    await wait_for(lambda: adapter.dispatched[-1].text == "/stop")
    await ws.send_json(CLIENT["reset"])
    await wait_for(lambda: adapter.dispatched[-1].text == "/new")
    assert await read(ws) == {"type": "delegations", "items": []}
    call = pending.register(CHAT, CLIENT["tool_result"]["id"], CLIENT["tool_result"]["turn_id"])
    await ws.send_json(CLIENT["tool_result"])
    await wait_for(call.done)
    assert call.result() == CLIENT["tool_result"]["result"]
    resolved = []
    ask_body = FIXTURES["backend"]["ask"]["ask"]
    ask = adapter._asks.open(
        CHAT,
        ask_body["ask_id"],
        {"title": ask_body["title"], "questions": ask_body["questions"]},
        None,
        lambda answers: resolved.append(answers),
    )
    check_backend_frame(ask.frame)
    await ws.send_json(CLIENT["answer"])
    await wait_for(lambda: resolved)
    assert resolved == [CLIENT["answer"]["answers"]]

    assert not ws.closed
    with pytest.raises(asyncio.TimeoutError):
        await ws.receive(timeout=0.2)
