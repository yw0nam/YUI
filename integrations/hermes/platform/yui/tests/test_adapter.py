"""The WebSocket the client talks to: hello, turns, renders, reports and delegations."""

from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import logging
import os
import re
import time
from pathlib import Path
from types import SimpleNamespace

import aiohttp
import pytest
from aiohttp.test_utils import TestClient, TestServer, unused_port
from gateway_stub import (
    APPROVAL_OBSERVERS,
    APPROVAL_RESOLVED,
    CACHED_IMAGES,
    CLARIFY,
    PERSISTED_HOMES,
    SLASH_CONFIRM,
    STUB_ENV,
    STUB_SECRETS,
    ExecApprovalPrompt,
    MessageEvent,
    MessageType,
    ProcessingOutcome,
)
from multidict import CIMultiDict
from support import FakeConfig, recv, wait_for
from websocket_frames import PLUGIN_VERSION
from yui.src.activity import delegations, hooks, reasoning, reports, tool_status, usage
from yui.src.express import tools
from yui.src.speech import speech
from yui.src.tools import registry
from yui.src.transport.adapter import NOTICE_MARKER, YuiAdapter
from yui.src.transport.frames import MAX_FRAME_BYTES, MAX_TURN_BYTES, fit_frame
from yui.src.turns import background, state

CHAT = "yui-3f9a2c1d"
REPO = Path(__file__).resolve().parents[5]
KEY = "test-key"
VOCABULARY = {
    "emotion_ids": ["neutral", "happy", "curious"],
    "motion_ids": ["idle"],
    "voice_schema": None,
    "voice_spec_id": None,
}


@pytest.fixture(autouse=True)
def clean():
    background.clear()
    STUB_ENV.pop("HERMES_SESSION_CHAT_ID", None)
    for name in (
        "HERMES_CRON_SESSION",
        "HERMES_CRON_AUTO_DELIVER_PLATFORM",
        "HERMES_CRON_AUTO_DELIVER_CHAT_ID",
    ):
        STUB_ENV.pop(name, None)
    yield
    for chat in (CHAT, "other", "yui-other"):
        state.reset(chat)
        state.set_connected(chat, False)
        state.close_turns(chat)
        state.take_closing(chat)
        state.set_muted(chat, False)
        reports.take(chat)
        reports.take_renders(chat)
        delegations.forget(chat)
        reasoning.clear(chat)
        usage.take(chat)
    delegations.set_notifier(None)
    reasoning.set_sink(None)
    speech.set_sink(None)
    tool_status.set_sink(None)
    tool_status.set_end_sink(None)
    background.clear()
    PERSISTED_HOMES.clear()
    APPROVAL_OBSERVERS.clear()
    APPROVAL_RESOLVED.clear()
    SLASH_CONFIRM.pending.clear()
    SLASH_CONFIRM.resolved.clear()
    for name in (
        "HERMES_SESSION_CHAT_ID",
        "HERMES_CRON_SESSION",
        "HERMES_CRON_AUTO_DELIVER_PLATFORM",
        "HERMES_CRON_AUTO_DELIVER_CHAT_ID",
    ):
        STUB_ENV.pop(name, None)
    CACHED_IMAGES.clear()
    CLARIFY.__init__()


@pytest.fixture
async def adapter():
    made = YuiAdapter(FakeConfig(key=KEY))
    yield made
    await made.disconnect()


@pytest.fixture
async def client(adapter):
    served = TestClient(TestServer(adapter.build_app()))
    await served.start_server()
    yield served
    await served.close()


@pytest.fixture
async def keyless():
    served = TestClient(TestServer(YuiAdapter(FakeConfig()).build_app()))
    await served.start_server()
    yield served
    await served.close()


@pytest.fixture
def declared(monkeypatch):
    """Every schema registered during the test, and a clean slate for the module globals."""
    schemas = []

    class Ctx:
        def register_tool(self, **kwargs):
            schemas.append(kwargs["schema"])

    monkeypatch.setattr(tools, "_ctx", Ctx())
    monkeypatch.setattr(tools, "_declared", "")
    monkeypatch.setattr(state, "_vocabularies", {})
    return schemas


async def hello(client, chat_id=CHAT, key=KEY, vocabulary=VOCABULARY, accepts=None, version=None):
    ws = await client.ws_connect("/ws")
    frame = {"type": "hello", "key": key, "chat_id": chat_id, "vocabulary": vocabulary}
    if version is not None:
        frame["version"] = version
    if accepts is not None:
        frame["accepts"] = accepts
    await ws.send_json(frame)
    return ws


READY_FRAME = {"type": "ready", "chat_id": CHAT, "max_turn_bytes": MAX_TURN_BYTES, "version": PLUGIN_VERSION}


async def ready(client, chat_id=CHAT, **kwargs):
    """Open a socket through the handshake and hand back the socket past its ready frame."""
    ws = await hello(client, chat_id=chat_id, **kwargs)
    frame = await recv(ws)
    if "command_reply" in (kwargs.get("accepts") or []):
        frame.pop("commands", None)
    assert frame == {**READY_FRAME, "chat_id": chat_id}
    assert (await recv(ws))["type"] == "delegations"
    return ws


async def recv_raw(ws):
    return await asyncio.wait_for(ws.receive(), 2.0)


def user_turn(adapter, turn_id, chat_id=CHAT):
    return MessageEvent(
        text="hi", message_id=turn_id, source=adapter.build_source(chat_id=chat_id, chat_type="dm")
    )


def internal_event(adapter, text):
    return MessageEvent(
        text=text,
        message_type=MessageType.TEXT,
        internal=True,
        source=adapter.build_source(chat_id=CHAT, chat_type="dm"),
    )


async def test_a_hello_with_the_right_key_is_answered_with_ready(client):
    ws = await hello(client)
    assert await recv(ws) == READY_FRAME


async def test_a_wrong_key_closes_the_socket_and_says_nothing(client):
    ws = await hello(client, key="wrong")
    message = await recv_raw(ws)
    assert message.type is aiohttp.WSMsgType.CLOSE
    assert message.data == 4401


async def test_an_empty_key_on_a_keyless_socket_closes_with_4401(keyless):
    ws = await hello(keyless, key="")
    message = await recv_raw(ws)
    assert message.type is aiohttp.WSMsgType.CLOSE
    assert message.data == 4401


async def test_the_key_comes_from_hermes_secret_route_when_the_config_has_none(monkeypatch):
    monkeypatch.setitem(STUB_SECRETS, "YUI_PLATFORM_KEY", "scoped-key")
    served = TestClient(TestServer(YuiAdapter(FakeConfig()).build_app()))
    await served.start_server()
    try:
        right = await hello(served, key="scoped-key")
        assert await recv(right) == READY_FRAME
        wrong = await hello(served, chat_id="other", key="wrong")
        message = await recv_raw(wrong)
        assert message.type is aiohttp.WSMsgType.CLOSE
        assert message.data == 4401
    finally:
        await served.close()


async def test_a_hello_with_no_chat_id_is_turned_away(client):
    ws = await client.ws_connect("/ws")
    await ws.send_json({"type": "hello", "key": KEY})
    message = await recv_raw(ws)
    assert message.type is aiohttp.WSMsgType.CLOSE
    assert message.data == 4401


@pytest.mark.parametrize(
    "headers",
    [
        {"Origin": "https://evil.example"},
        {"Origin": "http://192.168.0.5:1420"},
        {"Origin": "null"},
        {"Origin": "http://localhost.:1420"},
        {"Origin": "http://evil@localhost:1420"},
        {"Origin": "http://127.0.0.1:1420/path"},
        CIMultiDict([("Origin", "tauri://localhost"), ("Origin", "https://evil.example")]),
        {"Sec-WebSocket-Origin": "tauri://localhost"},
    ],
    ids=[
        "another_site",
        "lan_address",
        "null",
        "trailing_dot",
        "userinfo",
        "path",
        "two_origins",
        "legacy_header",
    ],
)
async def test_a_browser_origin_outside_the_allowlist_is_refused(client, headers):
    with pytest.raises(aiohttp.WSServerHandshakeError) as refused:
        await client.ws_connect("/ws", headers=headers)
    assert refused.value.status == 403


@pytest.mark.parametrize(
    "origin",
    [
        "tauri://localhost",
        "http://tauri.localhost",
        "https://tauri.localhost",
        "http://127.0.0.1:1420",
        "http://localhost:5173",
        "http://[::1]:5173",
        "TAURI://LOCALHOST",
    ],
)
async def test_a_webview_or_loopback_origin_opens_the_socket(client, origin):
    ws = await client.ws_connect("/ws", headers={"Origin": origin})
    await ws.send_json({"type": "hello", "key": KEY, "chat_id": CHAT, "vocabulary": VOCABULARY})
    assert (await recv(ws))["type"] == "ready"
    await ws.close()


def padded(frame: dict, size: int) -> str:
    """The frame as JSON text of exactly `size` bytes; the plugin ignores the padding field."""
    body = json.dumps({**frame, "pad": ""}, ensure_ascii=False)
    return json.dumps({**frame, "pad": "x" * (size - len(body.encode("utf-8")))}, ensure_ascii=False)


def _app_version() -> str:
    """The root package.json's version, the release the plugin is shipped with."""
    root = REPO / "package.json"
    return re.search(r'^  "version": "(.+)",$', root.read_text(encoding="utf-8"), re.MULTILINE).group(1)


async def test_ready_names_the_release_of_the_app(client):
    ws = await hello(client)
    assert (await recv(ws)).get("version") == _app_version()


async def test_a_hello_from_another_release_is_answered_and_warned_once(client, caplog):
    with caplog.at_level(logging.WARNING):
        ws = await hello(client, version="0.0.1")
        assert await recv(ws) == READY_FRAME
    assert [r.getMessage() for r in caplog.records if "release" in r.getMessage()] == [
        f"yui: client is on release 0.0.1, this plugin is {_app_version()}"
    ]


async def test_a_frame_of_exactly_the_cap_is_accepted(client):
    ws = await client.ws_connect("/ws")
    body = padded({"type": "hello", "key": KEY, "chat_id": CHAT, "vocabulary": VOCABULARY}, MAX_FRAME_BYTES)
    assert len(body.encode("utf-8")) == MAX_FRAME_BYTES
    await ws.send_str(body)
    assert await recv(ws) == READY_FRAME


async def test_an_oversized_frame_closes_the_socket(client, monkeypatch):
    """A frame past the stated turn size dies at the reader; the cap is shrunk to keep the send small."""
    import yui.src.transport.adapter as adapter_module

    monkeypatch.setattr(adapter_module, "MAX_TURN_BYTES", 1024)
    ws = await hello(client)
    assert await recv(ws) == {**READY_FRAME, "max_turn_bytes": 1024}
    assert (await recv(ws))["type"] == "delegations"

    await ws.send_str("x" * 2049)
    message = await recv_raw(ws)
    assert message.type is aiohttp.WSMsgType.CLOSE
    assert message.data == 1009


async def test_an_oversize_non_turn_frame_is_dropped_and_the_socket_stays_open(client, adapter):
    ws = await ready(client)
    await ws.send_str(padded({"type": "vocabulary", "vocabulary": {}}, MAX_FRAME_BYTES + 1))

    # The socket never closed: the next turn still reaches the gateway.
    await ws.send_json({"type": "turn", "turn_id": "5", "client_context": "", "text": "still there?"})
    await wait_for(lambda: adapter.dispatched)
    assert adapter.dispatched[-1].text == "still there?"


async def test_a_turn_frame_over_256kib_is_handled(client, adapter):
    ws = await ready(client)
    await ws.send_str(
        padded({"type": "turn", "turn_id": "9", "client_context": "", "text": "big"}, 300 * 1024)
    )

    await wait_for(lambda: adapter.dispatched)
    assert adapter.dispatched[-1].message_id == "9"


async def test_a_second_hello_for_one_chat_replaces_the_first(client, adapter):
    first = await ready(client)
    second = await ready(client)
    message = await recv_raw(first)
    assert message.type is aiohttp.WSMsgType.CLOSE
    assert message.data == 4409
    assert state.is_connected(CHAT) is True
    await second.close()


async def test_a_render_sent_while_the_replaced_socket_closes_reaches_the_new_socket(
    client, adapter, monkeypatch
):
    """The new socket is registered before the replaced one closes, so a send during that close
    cannot fall back to the socket that is going away."""
    await ready(client)
    replaced = adapter._sockets[CHAT]
    paused = asyncio.Event()
    resume = asyncio.Event()
    real_close = replaced.close

    async def pausing_close(**kwargs):
        paused.set()
        await resume.wait()
        return await real_close(**kwargs)

    monkeypatch.setattr(replaced, "close", pausing_close)
    opened = asyncio.create_task(hello(client))
    await asyncio.wait_for(paused.wait(), 2)
    await adapter.send(CHAT, "The tests passed.", metadata={"notify": True})
    resume.set()
    second = await asyncio.wait_for(opened, 2)
    assert await recv(second) == READY_FRAME
    assert (await recv(second))["type"] == "delegations"
    assert (await recv(second))["segments"] == [{"cues": [], "speech": "The tests passed."}]


async def test_the_handshake_does_not_wait_for_the_replaced_socket_to_close(client, adapter, monkeypatch):
    """A peer that is gone takes the whole close timeout, and the frames after ready cannot wait."""
    await ready(client)
    replaced = adapter._sockets[CHAT]
    resume = asyncio.Event()
    real_close = replaced.close

    async def pausing_close(**kwargs):
        await resume.wait()
        return await real_close(**kwargs)

    monkeypatch.setattr(replaced, "close", pausing_close)
    reports.queue_render(
        CHAT,
        {
            "type": "render",
            "turn_id": "777",
            "source": "hermes",
            "segments": [{"cues": [], "speech": "Held."}],
        },
    )
    second = await hello(client)
    assert await recv(second) == READY_FRAME
    assert (await recv(second))["type"] == "delegations"
    assert (await recv(second))["turn_id"] == "777"
    resume.set()


async def test_shutdown_cancels_a_close_still_waiting(client, adapter, monkeypatch):
    """A close left pending at shutdown is destroyed with the loop unless it is cancelled first."""
    await ready(client)
    replaced = adapter._sockets[CHAT]
    resume = asyncio.Event()
    real_close = replaced.close

    async def pausing_close(**kwargs):
        await resume.wait()
        return await real_close(**kwargs)

    monkeypatch.setattr(replaced, "close", pausing_close)
    await hello(client)
    await wait_for(lambda: adapter._closings)
    (closing,) = adapter._closings
    await adapter.disconnect()
    await wait_for(closing.done)
    assert closing.cancelled() is True
    resume.set()


async def test_closing_the_socket_leaves_the_chat_disconnected(client):
    ws = await ready(client)
    await ws.close()
    await wait_for(lambda: not state.is_connected(CHAT))


async def test_a_turn_reaches_the_gateway_as_context_then_utterance(client, adapter):
    ws = await ready(client)
    await ws.send_json(
        {
            "type": "turn",
            "turn_id": "1789365854947",
            "client_context": "<observation>\ntrigger: user message\n</observation>",
            "text": "How did the tests go?",
        }
    )
    await wait_for(lambda: adapter.dispatched)
    event = adapter.dispatched[-1]
    assert event.text == ("<observation>\ntrigger: user message\n</observation>\n\nHow did the tests go?")
    assert event.allow_gateway_control is False
    assert event.reply_expected is False
    assert event.source.chat_id == CHAT
    assert event.source.chat_type == "dm"
    assert event.message_id == "1789365854947"


async def test_a_turn_with_no_utterance_still_carries_its_context(client, adapter):
    ws = await ready(client)
    await ws.send_json(
        {"type": "turn", "turn_id": "7", "client_context": "<observation>\n</observation>", "text": ""}
    )
    await wait_for(lambda: adapter.dispatched)
    assert adapter.dispatched[-1].text == "<observation>\n</observation>"


def image_data_url(subtype: str, payload: bytes) -> str:
    return f"data:image/{subtype};base64,{base64.b64encode(payload).decode()}"


async def send_image_turn(client, images) -> None:
    ws = await ready(client)
    await ws.send_json(
        {"type": "turn", "turn_id": "7", "client_context": "", "text": "look", "images": images}
    )


async def test_a_turns_images_reach_the_gateway_as_cached_paths(client, adapter):
    await send_image_turn(
        client,
        [image_data_url("png", b"\x89PNG"), image_data_url("jpeg", b"\xff\xd8\xff")],
    )

    await wait_for(lambda: adapter.dispatched)
    event = adapter.dispatched[-1]
    assert event.media_urls == ["/tmp/yui-img-1.png", "/tmp/yui-img-2.jpg"]
    assert event.media_types == ["image/png", "image/jpeg"]
    assert event.message_type is MessageType.TEXT


async def test_a_bad_image_is_skipped_and_the_turn_still_runs(client, adapter):
    await send_image_turn(
        client,
        ["data:image/png;base64,not!valid!base64", image_data_url("webp", b"RIFF")],
    )

    await wait_for(lambda: adapter.dispatched)
    event = adapter.dispatched[-1]
    assert event.media_urls == ["/tmp/yui-img-1.webp"]
    assert event.media_types == ["image/webp"]


async def test_a_turn_whose_images_are_not_a_list_is_handled_without_any(client, adapter):
    await send_image_turn(client, "data:image/png;base64,AAAA")

    await wait_for(lambda: adapter.dispatched)
    event = adapter.dispatched[-1]
    assert event.media_urls == []
    assert event.media_types == []


async def test_a_reset_starts_a_new_conversation_through_the_gateway_command(client, adapter):
    ws = await ready(client)
    await ws.send_json({"type": "reset"})
    await wait_for(lambda: adapter.dispatched)
    event = adapter.dispatched[-1]
    assert event.text == "/new"
    assert event.allow_gateway_control is True
    assert event.source.chat_id == CHAT


async def test_a_vocabulary_frame_replaces_what_the_cues_are_checked_against(client):
    ws = await ready(client)
    await ws.send_json({"type": "vocabulary", "vocabulary": {"emotion_ids": ["smug"], "motion_ids": []}})
    await wait_for(lambda: state.vocabulary(CHAT).emotion_ids == ["smug"])


IRODORI_VOICE = {
    "type": "object",
    "properties": {
        "tags": {
            "type": "array",
            "description": "😆 = joyfully; 👂 = whisper. A repeat intensifies.",
            "items": {"type": "string", "enum": ["😆", "👂"]},
            "maxItems": 4,
        }
    },
    "required": [],
    "additionalProperties": False,
}
OPENAI_VOICE = {
    "type": "object",
    "properties": {
        "instructions": {
            "type": "string",
            "description": "How to speak the sentence, never the words to say.",
            "maxLength": 200,
        }
    },
    "required": ["instructions"],
    "additionalProperties": False,
}


async def test_each_chat_gates_voice_against_its_own_published_schema(client, adapter, monkeypatch):
    """The declared tool schema is one per process; the gate still reads the chat's own."""
    ws_a = await ready(
        client,
        chat_id=CHAT,
        vocabulary={
            "emotion_ids": ["happy", "curious"],
            "motion_ids": [],
            "voice_schema": IRODORI_VOICE,
            "voice_spec_id": "irodori-1",
        },
    )
    ws_b = await ready(
        client,
        chat_id="other",
        vocabulary={
            "emotion_ids": ["happy", "curious"],
            "motion_ids": [],
            "voice_schema": OPENAI_VOICE,
            "voice_spec_id": "openai-9",
        },
    )
    cues = {
        CHAT: [
            {"emotion_id": "happy", "strength": "low", "voice": {"tags": ["👂"]}},
            {"emotion_id": "curious", "voice": {"instructions": "warm"}},
        ],
        "other": [
            {"emotion_id": "happy", "strength": "medium", "voice": {"instructions": "warm"}},
            {"emotion_id": "curious", "voice": {"tags": ["👂"]}},
        ],
    }
    results = {}
    for chat, listed in cues.items():
        monkeypatch.setitem(STUB_ENV, "HERMES_SESSION_CHAT_ID", chat)
        results[chat] = json.loads(tools.handler({"cues": listed}))["cues"]
    assert results[CHAT][1]["warnings"] == ["voice.instructions is not a known field (dropped)"]
    assert results[CHAT][1]["voice_schema"] == IRODORI_VOICE
    assert results["other"][1]["warnings"] == ["voice.tags is not a known field (dropped)"]
    assert results["other"][1]["voice_schema"] == OPENAI_VOICE

    await adapter.send(CHAT, "All green.", metadata={"notify": True})
    assert (await recv(ws_a))["segments"] == [
        {
            "cues": [
                {
                    "emotion_id": "happy",
                    "strength": "low",
                    "voice": {"tags": ["👂"]},
                    "voice_spec_id": "irodori-1",
                },
                {"emotion_id": "curious"},
            ],
            "speech": "All green.",
        }
    ]
    await adapter.send("other", "All green.", metadata={"notify": True})
    assert (await recv(ws_b))["segments"] == [
        {
            "cues": [
                {
                    "emotion_id": "happy",
                    "strength": "medium",
                    "voice": {"instructions": "warm"},
                    "voice_spec_id": "openai-9",
                },
                {"emotion_id": "curious"},
            ],
            "speech": "All green.",
        }
    ]


async def test_a_tools_frame_replaces_the_declared_tools_the_next_turn_start_registers(
    client, adapter, monkeypatch
):
    registered = []

    class Ctx:
        def register_tool(self, **kwargs):
            registered.append(kwargs["schema"]["description"])

    def tool(description):
        return {
            "type": "function",
            "function": {"name": "yui_run", "description": description, "parameters": {}},
        }

    monkeypatch.setattr(registry, "_ctx", Ctx())
    monkeypatch.setattr(registry, "_declared", {})
    ws = await client.ws_connect("/ws")
    await ws.send_json({"type": "hello", "key": KEY, "chat_id": CHAT, "tools": [tool("first")]})
    assert (await recv(ws))["type"] == "ready"
    assert (await recv(ws))["type"] == "delegations"
    assert registered == ["first"]
    await ws.send_json({"type": "tools", "tools": [tool("second")]})
    await wait_for(lambda: state.client_tools(CHAT) == [tool("second")])
    assert registered == ["first"]
    await adapter.on_processing_start(user_turn(adapter, "1789365854947"))

    assert registered == ["first", "second"]


async def test_a_turn_start_registers_the_tools_again_after_hermes_dropped_them(client, adapter, monkeypatch):
    registered: dict[str, dict] = {}

    class Ctx:
        def register_tool(self, **kwargs):
            registered[kwargs["name"]] = kwargs

    ctx = Ctx()
    monkeypatch.setattr(registry, "_ctx", ctx)
    monkeypatch.setattr(registry, "_declared", {})
    monkeypatch.setattr(tools, "_ctx", ctx)
    monkeypatch.setattr(tools, "_declared", "")
    yui_run = {
        "type": "function",
        "function": {
            "name": "yui_run",
            "description": "YUI: see the screen and body.",
            "parameters": {"type": "object", "properties": {"code": {"type": "string"}}},
        },
    }
    ws = await client.ws_connect("/ws")
    await ws.send_json(
        {
            "type": "hello",
            "key": KEY,
            "chat_id": CHAT,
            "tools": [yui_run],
            "vocabulary": {"emotion_ids": ["happy", "curious"]},
        }
    )
    assert (await recv(ws))["type"] == "ready"
    assert (await recv(ws))["type"] == "delegations"
    await adapter.on_processing_start(user_turn(adapter, "1789365854947"))
    assert set(registered) == {"yui_run", "generate_express"}

    registered.clear()
    await adapter.on_processing_start(user_turn(adapter, "1789365854948"))

    assert set(registered) == {"yui_run", "generate_express"}
    assert registered["yui_run"]["schema"]["description"] == "YUI: see the screen and body."
    assert registered["yui_run"]["toolset"] == "yui"
    assert registered["yui_run"]["schema"]["parameters"]["properties"] == {"code": {"type": "string"}}
    assert callable(registered["yui_run"]["handler"])
    cues = registered["generate_express"]["schema"]["parameters"]["properties"]["cues"]
    assert cues["items"]["properties"]["emotion_id"]["enum"] == ["happy", "curious"]


class ReloadingHermes:
    """Hermes's hook and tool tables: a plugin reload drops every registration, then calls the unload callbacks."""

    def __init__(self) -> None:
        self.hooks: list[SimpleNamespace] = []
        self.unloads: list[SimpleNamespace] = []
        self.tools: dict[str, dict] = {}

    def _track(self, table, **fields):
        handle = SimpleNamespace(active=True, **fields)

        def dispose() -> None:
            handle.active = False
            if handle in table:
                table.remove(handle)

        handle.dispose = dispose
        table.append(handle)
        return handle

    def register_hook(self, name, callback):
        return self._track(self.hooks, name=name, callback=callback)

    def register_tool(self, name, schema, **_kwargs):
        self.tools[name] = schema

    def on_unload(self, callback):
        return self._track(self.unloads, callback=callback)

    def reload(self) -> None:
        unloads = list(self.unloads)
        for handle in (*self.hooks, *self.unloads):
            handle.active = False
        self.hooks.clear()
        self.unloads.clear()
        self.tools.clear()
        for handle in unloads:
            handle.callback()

    def fire(self, name, **kwargs) -> None:
        for handle in list(self.hooks):
            if handle.name == name:
                handle.callback(**kwargs)


@pytest.fixture
async def hermes(adapter, monkeypatch):
    made = ReloadingHermes()
    monkeypatch.setattr(hooks, "_ctx", made)
    monkeypatch.setattr(hooks, "_handles", {})
    monkeypatch.setattr(hooks, "_unload", None)
    monkeypatch.setattr(hooks, "RELOAD_SETTLE_S", 0)
    monkeypatch.setitem(STUB_ENV, "HERMES_SESSION_CHAT_ID", CHAT)
    adapter.host, adapter.port = "127.0.0.1", unused_port()
    hooks.declare()
    assert await adapter.connect()
    yield made
    delegations.forget(CHAT)


async def delegation_states(ws) -> list[str]:
    """The state of each item in the frames that arrive before the socket falls quiet."""
    states: list[str] = []
    with contextlib.suppress(asyncio.TimeoutError):
        while True:
            frame = await asyncio.wait_for(ws.receive_json(), 0.3)
            states += [item["state"] for item in frame.get("items", [])]
    return states


async def test_a_delegation_after_a_hermes_reload_reaches_the_client_once(client, adapter, hermes):
    ws = await client.ws_connect("/ws")
    await ws.send_json({"type": "hello", "key": KEY, "chat_id": CHAT})
    assert await delegation_states(ws) == []

    hermes.reload()
    for turn in ("1789365854947", "1789365854948"):
        await adapter.on_processing_start(user_turn(adapter, turn))
    hermes.fire("subagent_start", child_subagent_id="sa-1", child_session_id="s-1", child_goal="Sort it")

    assert await delegation_states(ws) == ["running"]


async def test_a_delegation_that_ends_after_a_reload_closes_with_no_turn_between(client, adapter, hermes):
    ws = await client.ws_connect("/ws")
    await ws.send_json({"type": "hello", "key": KEY, "chat_id": CHAT})
    hermes.fire("subagent_start", child_subagent_id="sa-1", child_session_id="s-1", child_goal="Sort it")
    assert await delegation_states(ws) == ["running"]

    hermes.reload()
    await asyncio.sleep(0.05)
    hermes.fire("subagent_stop", child_session_id="s-1", child_status="completed")

    assert await delegation_states(ws) == ["done"]


async def test_a_running_turn_wins_its_own_tools_over_the_home_chat_after_a_reload(
    client, adapter, hermes, monkeypatch
):
    for module in (registry, tools):
        monkeypatch.setattr(module, "_ctx", hermes)
    other = "yui-other"
    for chat_id, emotion in ((CHAT, "curious"), (other, "sad")):
        ws = await client.ws_connect("/ws")
        hello = {"type": "hello", "key": KEY, "chat_id": chat_id}
        hello["tools"] = [
            {"type": "function", "function": {"name": name, "description": f"runs for {chat_id}"}}
            for name in ("yui_run", f"only_{emotion}")
        ]
        await ws.send_json({**hello, "vocabulary": {"emotion_ids": [emotion]}})
        assert (await recv(ws))["type"] == "ready"
    await adapter.on_processing_start(user_turn(adapter, "1789365854947", other))

    hermes.reload()
    assert hermes.tools == {}
    await asyncio.sleep(0.05)

    assert set(hermes.tools) == {"yui_run", "only_curious", "only_sad", "generate_express"}
    assert hermes.tools["yui_run"]["description"] == f"runs for {other}"
    cues = hermes.tools["generate_express"]["parameters"]["properties"]["cues"]
    assert cues["items"]["properties"]["emotion_id"]["enum"] == ["sad"]


@pytest.mark.parametrize(
    ("secret", "home"),
    [
        pytest.param(None, "other", id="adopted-home"),
        pytest.param(CHAT, CHAT, id="scoped-secret"),
    ],
)
async def test_a_reload_declares_every_connected_chats_tools_with_the_home_chats_winning(
    client, adapter, hermes, monkeypatch, secret, home
):
    if secret is not None:
        monkeypatch.setitem(STUB_SECRETS, "YUI_HOME_CHANNEL", secret)
    for module in (registry, tools):
        monkeypatch.setattr(module, "_ctx", hermes)
    chats = (("other", "curious"), (CHAT, "sad"))
    for chat_id, emotion in chats:
        ws = await client.ws_connect("/ws")
        hello = {"type": "hello", "key": KEY, "chat_id": chat_id}
        hello["tools"] = [
            {"type": "function", "function": {"name": name, "description": f"runs for {chat_id}"}}
            for name in ("yui_run", f"only_{emotion}")
        ]
        await ws.send_json({**hello, "vocabulary": {"emotion_ids": [emotion]}})
        assert (await recv(ws))["type"] == "ready"

    hermes.reload()
    assert hermes.tools == {}
    await asyncio.sleep(0.05)

    assert set(hermes.tools) == {"yui_run", "only_curious", "only_sad", "generate_express"}
    assert hermes.tools["yui_run"]["description"] == f"runs for {home}"
    cues = hermes.tools["generate_express"]["parameters"]["properties"]["cues"]
    assert cues["items"]["properties"]["emotion_id"]["enum"] == [dict(chats)[home]]


async def test_a_turn_start_repairs_a_hook_whose_handle_still_reads_active(client, adapter, hermes):
    ws = await client.ws_connect("/ws")
    await ws.send_json({"type": "hello", "key": KEY, "chat_id": CHAT})
    assert await delegation_states(ws) == []

    hermes.hooks.clear()
    await adapter.on_processing_start(user_turn(adapter, "1789365854947"))
    hermes.fire("subagent_start", child_subagent_id="sa-1", child_session_id="s-1", child_goal="Sort it")

    assert await delegation_states(ws) == ["running"]


async def test_the_final_reply_renders_as_cued_sentences(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "1789365854947"))
    state.append_cue(CHAT, {"emotion_id": "happy"}, "All green")
    state.append_cue(CHAT, {"emotion_id": "curious"}, "Want the slow ones")
    await adapter.send(CHAT, "All green. Want the slow ones listed?", metadata={"notify": True})
    frame = await recv(ws)
    assert frame == {
        "type": "render",
        "turn_id": "1789365854947",
        "source": "hermes",
        "segments": [
            {"cues": [{"emotion_id": "happy"}], "speech": "All green."},
            {"cues": [{"emotion_id": "curious"}], "speech": "Want the slow ones listed?"},
        ],
    }


async def test_a_reply_the_gateway_did_not_mark_final_still_renders(client, adapter):
    ws = await ready(client)
    await adapter.send(CHAT, "The tests passed.", metadata={"thread_id": "t1"})
    assert (await recv(ws))["segments"] == [{"cues": [], "speech": "The tests passed."}]


async def test_an_interim_stream_frame_is_not_rendered(client, adapter):
    ws = await ready(client)
    await adapter.send(CHAT, "The tests", metadata={"expect_edits": True})
    await adapter.send(CHAT, "The tests passed.", metadata={"notify": True})
    assert (await recv(ws))["segments"] == [{"cues": [], "speech": "The tests passed."}]


async def test_the_busy_acknowledgement_is_not_rendered(client, adapter):
    """The gateway's busy path sends it through _send_with_retry, carrying no marker of its own."""
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "1789365854947"))
    await adapter._send_with_retry(
        chat_id=CHAT,
        content="⏳ Still working on the previous message — this one is queued.",
        reply_to="1789365854948",
        metadata=None,
    )
    await adapter.send(CHAT, "Done.", metadata={"notify": True})
    assert (await recv(ws))["segments"] == [{"cues": [], "speech": "Done."}]


async def test_a_gateway_status_notice_is_not_rendered(client, adapter):
    """_send_or_update_status_coro routes every status notice to send_or_update_status."""
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "1789365854947"))
    result = await adapter.send_or_update_status(
        CHAT, "context_pressure", "⚠️ Context is nearly full.", metadata=None
    )
    assert result.success is True
    await adapter.send(CHAT, "Done.", metadata={"notify": True})
    assert (await recv(ws))["segments"] == [{"cues": [], "speech": "Done."}]


async def test_a_gateway_warning_is_not_rendered(client, adapter):
    ws = await ready(client)
    result = await adapter.emit_warning(
        CHAT, "Context compression deferred.", metadata={}, logical_platform="yui"
    )
    assert result is None
    await adapter.send(CHAT, "Done.", metadata={"notify": True})
    assert (await recv(ws))["segments"] == [{"cues": [], "speech": "Done."}]


async def deliver_platform_notice(adapter, content):
    """What GatewayRunner._deliver_platform_notice does: private when the config asks and it succeeds."""
    extra = getattr(adapter.config, "extra", None)
    if isinstance(extra, dict) and extra.get("notice_delivery") == "private":
        result = await adapter.send_private_notice(CHAT, "yui", content, metadata={})
        if getattr(result, "success", False):
            return
    await adapter.send(CHAT, content, metadata={})


async def test_a_notice_during_a_turn_is_not_rendered(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "1789365854947"))
    await deliver_platform_notice(adapter, "✓ Plugins updated automatically: yui")
    await adapter.send(CHAT, "Done.", metadata={"notify": True})
    assert (await recv(ws))["segments"] == [{"cues": [], "speech": "Done."}]


async def test_a_notice_outside_a_turn_is_rendered(client, adapter):
    ws = await ready(client)
    await deliver_platform_notice(adapter, "https://example.invalid/login")
    assert (await recv(ws))["segments"] == [{"cues": [], "speech": "https://example.invalid/login"}]


async def test_a_sign_in_result_that_lands_during_a_turn_is_rendered(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "1789365854947"))
    adapter.gateway_runner = SimpleNamespace(
        _login_attempts={"single": SimpleNamespace(source=SimpleNamespace(chat_id=CHAT))}
    )
    await deliver_platform_notice(adapter, "You're signed in.")
    try:
        frame = await recv(ws)
    except TimeoutError:
        pytest.fail("the sign-in result was not rendered")
    assert frame["segments"] == [{"cues": [], "speech": "You're signed in."}]


def test_the_gateway_says_nothing_to_this_platform_when_it_restarts():
    """The home-channel ping and the restart and shutdown notices share this one gate."""
    config = FakeConfig(key=KEY)
    config.gateway_restart_notification = True
    YuiAdapter(config)
    assert config.gateway_restart_notification is False


def test_a_config_without_the_restart_gate_is_reported_and_left_alone(caplog):
    """An upstream rename of the gate shows up in the log instead of silently bringing pings back."""
    config = FakeConfig(key=KEY)
    with caplog.at_level(logging.WARNING):
        YuiAdapter(config)
    assert not hasattr(config, "gateway_restart_notification")
    assert "gateway_restart_notification" in caplog.text


async def test_the_words_before_a_tool_call_still_render(client, adapter):
    """Interim commentary reaches send() with no metadata at all; it is the agent speaking."""
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "1789365854947"))
    await adapter.send(CHAT, "Let me look at the logs.", metadata=None)
    assert (await recv(ws))["segments"] == [{"cues": [], "speech": "Let me look at the logs."}]


async def test_a_mid_turn_status_line_is_not_rendered(client, adapter):
    ws = await ready(client)
    await adapter.send(CHAT, "⏳ Working — 2 min", metadata={"_interim_send": True})
    await adapter.send(CHAT, "Done.", metadata={"notify": True})
    assert (await recv(ws))["segments"] == [{"cues": [], "speech": "Done."}]


async def test_a_send_with_no_words_is_not_rendered(client, adapter):
    ws = await ready(client)
    await adapter.send(CHAT, "   ", metadata={"notify": True})
    await adapter.send(CHAT, "Done.", metadata={"notify": True})
    assert (await recv(ws))["segments"] == [{"cues": [], "speech": "Done."}]


async def test_an_internal_turn_carries_a_minted_id_through_its_frames(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(internal_event(adapter, "the build finished"))
    await adapter.send(CHAT, "The build finished.", metadata={"notify": True})
    render = await recv(ws)
    assert isinstance(render["turn_id"], str)
    assert render["turn_id"].startswith("hermes-")
    event = MessageEvent(text="hi", source=adapter.build_source(chat_id=CHAT))
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": render["turn_id"]}


async def test_two_internal_turns_get_different_minted_ids(client, adapter):
    await ready(client)
    await adapter.on_processing_start(internal_event(adapter, "the build finished"))
    first = state.turn_id(CHAT)
    await adapter.on_processing_start(internal_event(adapter, "the deploy finished"))
    second = state.turn_id(CHAT)
    assert isinstance(first, str) and first.startswith("hermes-")
    assert isinstance(second, str) and second.startswith("hermes-")
    assert first != second


async def test_a_silent_turn_with_no_cues_gets_only_a_turn_end(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "7"))
    event = MessageEvent(text="hi", source=adapter.build_source(chat_id=CHAT))
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "7"}


async def test_a_delivered_turn_still_gets_one_turn_end_after_its_render(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await adapter.send(CHAT, "Done.", metadata={"notify": True})
    await recv(ws)
    event = MessageEvent(text="hi", source=adapter.build_source(chat_id=CHAT))
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}


HERMES_USAGE = {
    "input_tokens": 100,
    "output_tokens": 20,
    "prompt_tokens": 1500,
    "total_tokens": 1520,
}
TURN_USAGE = {"input_tokens": 1500, "output_tokens": 20, "total_tokens": 1520}


async def test_a_turn_end_carries_the_usage_of_the_calls_the_hook_reported(client, adapter):
    ws = await ready(client)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    try:
        await adapter.on_processing_start(user_turn(adapter, "7"))
        usage.on_post_api_request(
            platform="yui", usage={**HERMES_USAGE, "prompt_tokens": 900, "total_tokens": 920}
        )
        usage.on_post_api_request(platform="yui", usage=HERMES_USAGE)
        event = MessageEvent(text="hi", source=adapter.build_source(chat_id=CHAT))
        await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
        assert await recv(ws) == {"type": "turn_end", "turn_id": "7", "usage": TURN_USAGE}
    finally:
        STUB_ENV.pop("HERMES_SESSION_CHAT_ID", None)


async def test_a_turn_after_one_with_usage_ends_with_no_usage(client, adapter):
    ws = await ready(client)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    try:
        await adapter.on_processing_start(user_turn(adapter, "7"))
        usage.on_post_api_request(platform="yui", usage=HERMES_USAGE)
        event = MessageEvent(text="hi", source=adapter.build_source(chat_id=CHAT))
        await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
        assert (await recv(ws))["usage"] == TURN_USAGE
        await adapter.on_processing_start(user_turn(adapter, "8"))
        await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
        assert await recv(ws) == {"type": "turn_end", "turn_id": "8"}
    finally:
        STUB_ENV.pop("HERMES_SESSION_CHAT_ID", None)


async def test_a_failed_turn_end_carries_the_usage_of_its_last_call(client, adapter):
    ws = await ready(client)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    try:
        failed = user_turn(adapter, "777")
        await adapter.on_processing_start(failed)
        usage.on_post_api_request(platform="yui", usage=HERMES_USAGE)
        await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
        await adapter.send(CHAT, "Sorry, that one broke.", metadata={"notify": True})
        assert (await recv(ws))["type"] == "render"
        assert await recv(ws) == {"type": "turn_end", "turn_id": "777", "usage": TURN_USAGE}
    finally:
        STUB_ENV.pop("HERMES_SESSION_CHAT_ID", None)


async def test_a_send_with_no_turn_in_flight_ends_the_turn_it_mints(client, adapter):
    ws = await ready(client)
    await adapter.send(CHAT, "Next.", metadata={"notify": True})
    render = await recv(ws)
    assert render["turn_id"].startswith("hermes-")
    assert render["segments"] == [{"cues": [], "speech": "Next."}]
    assert await recv(ws) == {"type": "turn_end", "turn_id": render["turn_id"]}


async def test_a_report_arriving_with_a_client_connected_goes_straight_through(client, adapter):
    await ready(client)
    await adapter.handle_message(internal_event(adapter, "the build finished"))
    assert [e.text for e in adapter.dispatched] == ["the build finished"]


async def test_one_report_held_while_away_is_delivered_untouched(client, adapter):
    await adapter.handle_message(internal_event(adapter, "the build finished"))
    assert adapter.dispatched == []
    await ready(client)
    await wait_for(lambda: adapter.dispatched)
    assert adapter.dispatched[-1].text == "the build finished"
    assert adapter.dispatched[-1].internal is True


async def test_a_held_report_is_accepted_so_the_gateway_stops_retrying(adapter):
    event = internal_event(adapter, "the build finished")
    await adapter.handle_message(event)
    assert event._gateway_accepted is True


async def test_several_reports_held_while_away_arrive_as_one_factual_turn(client, adapter):
    for text in ("first", "second", "third"):
        await adapter.handle_message(internal_event(adapter, text))
    await ready(client)
    await wait_for(lambda: adapter.dispatched)
    event = adapter.dispatched[-1]
    assert event.internal is True
    assert event.allow_gateway_control is False
    assert event.reply_expected is False
    assert event.text.split("\n\n") == [
        ("While the client was disconnected, 3 reports arrived. They follow, oldest first."),
        "first",
        "second",
        "third",
    ]


async def test_a_single_held_report_is_flushed_with_no_reply_expected(client, adapter):
    event = internal_event(adapter, "the build finished")
    event.reply_expected = True
    await adapter.handle_message(event)
    await ready(client)
    await wait_for(lambda: adapter.dispatched)
    assert adapter.dispatched[-1].reply_expected is False


async def test_a_flood_of_reports_keeps_forty_and_counts_the_rest(client, adapter):
    for number in range(45):
        await adapter.handle_message(internal_event(adapter, f"report {number}"))
    await ready(client)
    await wait_for(lambda: adapter.dispatched)
    lines = adapter.dispatched[-1].text.split("\n\n")
    assert lines[0].startswith(
        "While the client was disconnected, 40 reports arrived (5 older ones dropped)."
    )
    assert lines[1:] == [f"report {number}" for number in range(5, 45)]


async def test_a_typed_turn_is_never_held_while_away(client, adapter):
    event = MessageEvent(text="hello", source=adapter.build_source(chat_id=CHAT))
    await adapter.handle_message(event)
    assert [e.text for e in adapter.dispatched] == ["hello"]


async def test_the_delegation_list_arrives_right_after_ready(client):
    ws = await client.ws_connect("/ws")
    await ws.send_json({"type": "hello", "key": KEY, "chat_id": CHAT, "vocabulary": VOCABULARY})
    assert (await recv(ws))["type"] == "ready"
    assert await recv(ws) == {"type": "delegations", "items": []}


async def test_a_delegation_change_reaches_the_connected_client(client, adapter):
    ws = await ready(client)
    adapter.notify_delegations(CHAT)
    frame = await recv(ws)
    assert frame["type"] == "delegations"


async def test_a_failed_delegations_push_is_logged(client, adapter, monkeypatch, caplog):
    await ready(client)

    async def broken(chat_id):
        raise RuntimeError("socket exploded")

    monkeypatch.setattr(adapter, "_send_delegations", broken)
    with caplog.at_level(logging.WARNING):
        adapter.notify_delegations(CHAT)
        await wait_for(lambda: "delegations push failed" in caplog.text)
    assert "socket exploded" in caplog.text


async def test_a_cancelled_delegations_push_is_not_reported(client, adapter, monkeypatch, caplog):
    """A cancelled push has no exception to hand back, and asking it for one raises."""
    await ready(client)
    pushes: list = []
    schedule = asyncio.run_coroutine_threadsafe

    def capturing(coro, loop):
        pushes.append(schedule(coro, loop))
        return pushes[-1]

    monkeypatch.setattr(asyncio, "run_coroutine_threadsafe", capturing)
    adapter.notify_delegations(CHAT)
    with caplog.at_level(logging.WARNING):
        assert pushes[0].cancel() is True
    assert "CancelledError" not in caplog.text
    assert "delegations push failed" not in caplog.text
    await asyncio.sleep(0)


async def test_the_plugin_approves_the_gateway_confirmation_of_its_own_reset(adapter):
    SLASH_CONFIRM.register("agent:main:yui:dm:" + CHAT, "7", "new")
    result = await adapter.send_slash_confirm(
        chat_id=CHAT,
        title="/new",
        message="⚠️ **Confirm /new**",
        session_key="agent:main:yui:dm:" + CHAT,
        confirm_id="7",
    )
    assert result.success is True
    await wait_for(lambda: SLASH_CONFIRM.resolved)
    assert SLASH_CONFIRM.resolved == [("agent:main:yui:dm:" + CHAT, "7", "once")]


async def test_a_reset_clears_the_delegations_the_client_was_shown(client, adapter):
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    delegations.on_subagent_start(child_subagent_id="sa-1", child_session_id="s-1", child_goal="Work")
    ws = await ready(client)
    assert delegations.items(CHAT)
    await ws.send_json({"type": "reset"})
    await wait_for(lambda: adapter.dispatched)
    assert await recv(ws) == {"type": "delegations", "items": []}
    assert delegations.items(CHAT) == []


async def test_the_reset_reply_is_not_spoken_but_the_next_one_is(client, adapter):
    ws = await ready(client)
    await ws.send_json({"type": "reset"})
    await wait_for(lambda: adapter.dispatched)
    assert (await recv(ws))["type"] == "delegations"
    await adapter.send(CHAT, "✨ New conversation started.", metadata={"notify": True})
    await adapter.send(CHAT, "Hello again.", metadata={"notify": True})
    frame = await recv(ws)
    assert frame["segments"] == [{"cues": [], "speech": "Hello again."}]


async def test_the_reset_turn_runs_under_a_turn_id_of_its_own(client, adapter):
    ws = await ready(client)
    await ws.send_json({"type": "reset"})
    await wait_for(lambda: adapter.dispatched)
    assert (await recv(ws))["type"] == "delegations"
    event = adapter.dispatched[-1]
    await adapter.on_processing_start(event)
    running = state.turn_id(CHAT)
    assert isinstance(running, str)
    await adapter.send(CHAT, "\u2728 New conversation started.", metadata={"notify": True})
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": running}


async def test_the_approved_reset_reply_ends_the_reset_turn_once(client, adapter):
    ws = await ready(client)
    await ws.send_json({"type": "reset"})
    await wait_for(lambda: adapter.dispatched)
    assert (await recv(ws))["type"] == "delegations"
    event = adapter.dispatched[-1]
    await adapter.on_processing_start(event)
    running = state.turn_id(CHAT)
    SLASH_CONFIRM.register("agent:main:yui:dm:" + CHAT, "7", "new")
    await adapter.send_slash_confirm(
        chat_id=CHAT,
        title="/new",
        message="\u26a0\ufe0f **Confirm /new**",
        session_key="agent:main:yui:dm:" + CHAT,
        confirm_id="7",
    )
    await adapter.send(CHAT, "\u2728 New conversation started.", metadata={"notify": True})
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    assert (await recv(ws))["turn_id"] == running
    assert await recv(ws) == {"type": "turn_end", "turn_id": running}


async def test_approving_the_confirmation_leaves_the_next_reply_speakable(client, adapter):
    ws = await ready(client)
    await ws.send_json({"type": "reset"})
    await wait_for(lambda: adapter.dispatched)
    assert (await recv(ws))["type"] == "delegations"
    SLASH_CONFIRM.register("agent:main:yui:dm:" + CHAT, "7", "new")
    await adapter.send_slash_confirm(
        chat_id=CHAT,
        title="/new",
        message="⚠️ **Confirm /new**",
        session_key="agent:main:yui:dm:" + CHAT,
        confirm_id="7",
    )
    await adapter.send(CHAT, "Hello again.", metadata={"notify": True})
    frame = await recv(ws)
    assert frame["segments"] == [{"cues": [], "speech": "Hello again."}]


async def test_a_stop_naming_an_open_turn_dispatches_the_gateway_stop_command(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "1789365854947"))
    await ws.send_json({"type": "stop", "turn_ids": ["1789365854947"]})
    await wait_for(lambda: adapter.dispatched)
    event = adapter.dispatched[-1]
    assert event.text == "/stop"
    assert event.allow_gateway_control is True
    assert event.source.chat_id == CHAT


@pytest.mark.parametrize("outcome", [ProcessingOutcome.CANCELLED, ProcessingOutcome.SUCCESS])
async def test_the_stop_acknowledgement_is_not_spoken_but_the_next_reply_is(client, adapter, outcome):
    """The mute holds with the run cancelled mid-flight and with it just gone idle."""
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await ws.send_json({"type": "stop", "turn_ids": ["777"]})
    await wait_for(lambda: adapter.dispatched)
    await adapter.send(CHAT, "⏹ Generation stopped.", metadata={"notify": True})
    await adapter.on_processing_complete(user_turn(adapter, "777"), outcome)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}
    await adapter.on_processing_start(user_turn(adapter, "778"))
    await adapter.send(CHAT, "Hello again.", metadata={"notify": True})
    assert await recv(ws) == {
        "type": "render",
        "turn_id": "778",
        "source": "hermes",
        "segments": [{"cues": [], "speech": "Hello again."}],
    }
    # The next frame proves the stopped turn's end was the only one the stop closed.
    adapter.notify_delegations(CHAT)
    assert (await recv(ws))["type"] == "delegations"


async def test_a_stop_naming_only_closed_turns_dispatches_nothing(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await adapter.on_processing_complete(user_turn(adapter, "777"), ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}
    await ws.send_json({"type": "stop", "turn_ids": ["777"]})
    # An empty turn answers at once, so its turn_end proves the stop frame was fully handled.
    await ws.send_json({"type": "turn", "turn_id": "9", "client_context": "", "text": ""})
    assert await recv(ws) == {"type": "turn_end", "turn_id": "9"}
    assert adapter.dispatched == []


async def test_a_stop_leaving_a_newer_turn_unnamed_dispatches_nothing_and_ends_neither(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await adapter.on_processing_start(user_turn(adapter, "778"))
    await ws.send_json({"type": "stop", "turn_ids": ["777"]})
    await ws.send_json({"type": "turn", "turn_id": "9", "client_context": "", "text": ""})
    assert await recv(ws) == {"type": "turn_end", "turn_id": "9"}
    assert adapter.dispatched == []
    # Both turns stay open and end through their own completions, newer one first.
    await adapter.on_processing_complete(user_turn(adapter, "778"), ProcessingOutcome.SUCCESS)
    await adapter.on_processing_complete(user_turn(adapter, "777"), ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "778"}
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}
    adapter.notify_delegations(CHAT)
    assert (await recv(ws))["type"] == "delegations"


@pytest.mark.parametrize("frame", [{}, {"turn_ids": []}, {"turn_ids": [777]}])
async def test_a_stop_with_malformed_turn_ids_dispatches_nothing(client, adapter, frame):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await ws.send_json({"type": "stop", **frame})
    await ws.send_json({"type": "turn", "turn_id": "9", "client_context": "", "text": ""})
    assert await recv(ws) == {"type": "turn_end", "turn_id": "9"}
    assert adapter.dispatched == []


async def test_the_turn_id_is_bound_when_the_gateway_starts_the_turn(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await adapter.send(CHAT, "Done.", metadata={"notify": True})
    assert (await recv(ws))["turn_id"] == "777"


async def test_every_reply_of_a_turn_names_it(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await adapter.send(CHAT, "The tests passed.", metadata={"thread_id": "t1"})
    await adapter.send(CHAT, "And the child finished.", metadata={"notify": True})
    assert (await recv(ws))["turn_id"] == "777"
    assert (await recv(ws))["turn_id"] == "777"


async def test_a_turn_that_spoke_leaves_its_id_cleared(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await adapter.send(CHAT, "Done.", metadata={"notify": True})
    assert (await recv(ws))["turn_id"] == "777"
    event = MessageEvent(text="hi", source=adapter.build_source(chat_id=CHAT))
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    assert state.turn_id(CHAT) is None


async def test_a_turn_that_ended_empty_leaves_its_id_cleared(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    event = MessageEvent(text="hi", source=adapter.build_source(chat_id=CHAT))
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    assert (await recv(ws))["turn_id"] == "777"
    assert state.turn_id(CHAT) is None


async def test_a_cue_only_turn_leaves_its_id_cleared(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    state.append_cue(CHAT, {"emotion_id": "happy"}, "")
    event = MessageEvent(text="hi", source=adapter.build_source(chat_id=CHAT))
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    assert (await recv(ws))["turn_id"] == "777"
    assert state.turn_id(CHAT) is None


async def test_a_cue_only_turn_with_no_turn_in_flight_names_one_id(client, adapter):
    ws = await ready(client)
    state.append_cue(CHAT, {"emotion_id": "happy"}, "")
    event = MessageEvent(text="hi", source=adapter.build_source(chat_id=CHAT))
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    render = await recv(ws)
    assert render["type"] == "render"
    assert render["turn_id"].startswith("hermes-")
    assert await recv(ws) == {"type": "turn_end", "turn_id": render["turn_id"]}


async def test_a_muted_turn_leaves_its_id_cleared(client, adapter):
    await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    state.set_muted(CHAT, True)
    await adapter.send(CHAT, "✨ New conversation started.", metadata={"notify": True})
    event = MessageEvent(text="hi", source=adapter.build_source(chat_id=CHAT))
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    assert state.turn_id(CHAT) is None


async def test_a_follow_up_completed_inside_an_open_turn_waits_for_the_outer_one(client, adapter):
    """The backend interrupts the running turn and answers the later one inside its task."""
    ws = await ready(client)
    outer = user_turn(adapter, "777")
    await adapter.on_processing_start(outer)
    follow_up = user_turn(adapter, "778")
    await adapter.on_processing_start(follow_up)
    state.append_cue(CHAT, {"emotion_id": "happy"}, "All green")
    await adapter.on_processing_complete(follow_up, ProcessingOutcome.SUCCESS)
    await adapter.send(CHAT, "All green.", metadata={"notify": True})
    assert await recv(ws) == {
        "type": "render",
        "turn_id": "778",
        "source": "hermes",
        "segments": [{"cues": [{"emotion_id": "happy"}], "speech": "All green."}],
    }
    await adapter.on_processing_complete(outer, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "778"}
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}
    # The next frame proves the two ends were all the pair sent.
    adapter.notify_delegations(CHAT)
    assert (await recv(ws))["type"] == "delegations"


async def test_a_turn_the_gateway_takes_into_the_running_one_names_the_newest_turn(client, adapter):
    """Steered or redirected into the running turn, it never gets hooks of its own, and every
    frame the plugin sends after it arrives names it; both turns still end behind the run."""
    ws = await ready(client)
    running = user_turn(adapter, "777")
    await adapter.on_processing_start(running)
    adapter._active_sessions[adapter._event_session_key(running)] = object()
    await ws.send_json({"type": "turn", "turn_id": "778", "client_context": "", "text": "and the docs?"})
    await wait_for(lambda: adapter.dispatched)
    await adapter.send(CHAT, "About the docs.", metadata={"notify": True})
    assert await recv(ws) == {
        "type": "render",
        "turn_id": "778",
        "source": "hermes",
        "segments": [{"cues": [], "speech": "About the docs."}],
    }
    await adapter.on_processing_complete(running, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}
    assert await recv(ws) == {"type": "turn_end", "turn_id": "778"}
    # The next frame proves the two ends were all the pair sent.
    adapter.notify_delegations(CHAT)
    assert (await recv(ws))["type"] == "delegations"


async def test_a_cue_only_render_after_a_turn_joined_names_the_joined_turn(client, adapter):
    """Cues left at completion ride the newest turn the chat holds, not the one that opened first."""
    ws = await ready(client)
    running = user_turn(adapter, "777")
    await adapter.on_processing_start(running)
    adapter._active_sessions[adapter._event_session_key(running)] = object()
    await ws.send_json({"type": "turn", "turn_id": "778", "client_context": "", "text": "and the docs?"})
    await wait_for(lambda: adapter.dispatched)
    state.append_cue(CHAT, {"emotion_id": "happy"}, "")
    await adapter.on_processing_complete(running, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {
        "type": "render",
        "turn_id": "778",
        "source": "hermes",
        "segments": [{"cues": [{"emotion_id": "happy"}], "speech": ""}],
    }
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}
    assert await recv(ws) == {"type": "turn_end", "turn_id": "778"}


async def test_a_turn_the_gateway_gives_hooks_of_its_own_keeps_its_id(client, adapter):
    """Interrupted into a turn of its own, it names its reply and ends ahead of the outer turn."""
    ws = await ready(client)
    running = user_turn(adapter, "777")
    await adapter.on_processing_start(running)
    adapter._active_sessions[adapter._event_session_key(running)] = object()
    await ws.send_json({"type": "turn", "turn_id": "778", "client_context": "", "text": "and the docs?"})
    await wait_for(lambda: adapter.dispatched)
    joined = user_turn(adapter, "778")
    await adapter.on_processing_start(joined)
    await adapter.send(CHAT, "answer", metadata={"notify": True})
    render = await recv(ws)
    assert render["type"] == "render"
    assert render["turn_id"] == "778"
    await adapter.on_processing_complete(joined, ProcessingOutcome.SUCCESS)
    await adapter.on_processing_complete(running, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "778"}
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}
    # The next frame proves each of the two ids ended exactly once.
    adapter.notify_delegations(CHAT)
    assert (await recv(ws))["type"] == "delegations"


async def test_hooks_that_fire_inside_the_dispatch_keep_the_turn_they_belong_to(client, adapter):
    """The gateway awaits its busy handler inline, so the later turn's hooks run inside the accept."""
    ws = await ready(client)
    running = user_turn(adapter, "777")
    await adapter.on_processing_start(running)
    adapter._active_sessions[adapter._event_session_key(running)] = object()

    async def hooks_inline(event):
        await adapter.on_processing_start(event)
        await adapter.send(CHAT, "answer", metadata={"notify": True})
        await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)

    adapter._handle_message_while_active = hooks_inline
    await ws.send_json({"type": "turn", "turn_id": "778", "client_context": "", "text": "and the docs?"})
    render = await recv(ws)
    assert render["type"] == "render"
    assert render["turn_id"] == "778"
    await adapter.on_processing_complete(running, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "778"}
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}
    # The next frame proves each of the two ids ended exactly once.
    adapter.notify_delegations(CHAT)
    assert (await recv(ws))["type"] == "delegations"


async def test_a_mark_a_departed_client_left_does_not_close_a_new_clients_turn(client, adapter):
    """Client turn ids restart at 1 per process, so a mark left behind would name a live turn."""
    ws = await ready(client)
    adapter._active_sessions[adapter._event_session_key(user_turn(adapter, "1"))] = object()
    await ws.send_json({"type": "turn", "turn_id": "2", "client_context": "", "text": "and the docs?"})
    await wait_for(lambda: adapter.dispatched)
    adapter._active_sessions.clear()
    await ws.close()
    await wait_for(lambda: not state.is_connected(CHAT))

    back = await ready(client)
    await back.send_json({"type": "turn", "turn_id": "2", "client_context": "", "text": "and now?"})
    await wait_for(lambda: len(adapter.dispatched) == 2)
    # A turn of the gateway's own ends while turn 2 is still on its way to its hooks.
    cron = internal_event(adapter, "the nightly build finished")
    await adapter.on_processing_start(cron)
    await adapter.on_processing_complete(cron, ProcessingOutcome.SUCCESS)
    ended = await recv(back)
    assert ended["type"] == "turn_end"
    assert ended["turn_id"].startswith("hermes-")
    # The next frame proves nothing closed the new client's turn.
    adapter.notify_delegations(CHAT)
    assert (await recv(back))["type"] == "delegations"


async def test_a_turn_that_arrives_on_an_idle_chat_stays_open(client, adapter):
    ws = await ready(client)
    await ws.send_json({"type": "turn", "turn_id": "778", "client_context": "", "text": "how did it go?"})
    await wait_for(lambda: adapter.dispatched)
    # The next frame proves the accepted turn closed nothing of its own.
    adapter.notify_delegations(CHAT)
    assert (await recv(ws))["type"] == "delegations"


async def test_a_failed_turn_sends_its_failure_line_as_an_error_frame_then_ends(client, adapter):
    ws = await ready(client, accepts=["error"])
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    await adapter.send(CHAT, "Sorry, that one broke.")
    assert await recv(ws) == {"type": "error", "turn_id": "777", "message": "Sorry, that one broke."}
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}


async def test_the_failure_line_is_one_line_in_the_error_frame(client, adapter):
    ws = await ready(client, accepts=["error"])
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    await adapter.send(CHAT, "Provider failed:\n  rate limit reached\n")
    assert (await recv(ws))["message"] == "Provider failed: rate limit reached"


async def test_an_oversize_failure_line_is_cut_to_fit_the_error_frame(client, adapter):
    ws = await ready(client, accepts=["error"])
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    await adapter.send(CHAT, "x" * (MAX_FRAME_BYTES * 2))
    frame = await recv(ws)
    assert frame["type"] == "error"
    assert frame["turn_id"] == "777"
    assert 0 < len(frame["message"].encode()) <= MAX_FRAME_BYTES
    assert (await recv(ws)) == {"type": "turn_end", "turn_id": "777"}


async def test_a_turn_joined_to_a_failed_one_ends_behind_its_error_frame(client, adapter):
    ws = await ready(client, accepts=["error"])
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    adapter._active_sessions[adapter._event_session_key(failed)] = object()
    await ws.send_json({"type": "turn", "turn_id": "778", "client_context": "", "text": "and the docs?"})
    await wait_for(lambda: adapter.dispatched)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    await adapter.send(CHAT, "Sorry, that one broke.")
    assert await recv(ws) == {"type": "error", "turn_id": "777", "message": "Sorry, that one broke."}
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}
    assert await recv(ws) == {"type": "error", "turn_id": "778", "message": "Sorry, that one broke."}
    assert await recv(ws) == {"type": "turn_end", "turn_id": "778"}


@pytest.mark.parametrize("marker", [NOTICE_MARKER, "_interim_send"])
async def test_a_notice_or_interim_before_the_failure_line_leaves_the_turn_waiting_for_it(
    client, adapter, marker
):
    ws = await ready(client, accepts=["error"])
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    await adapter.send(CHAT, "Still working on it.", metadata={marker: True})
    await adapter.send(CHAT, "Sorry, that one broke.")
    assert await recv(ws) == {"type": "error", "turn_id": "777", "message": "Sorry, that one broke."}
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}


async def test_a_failure_while_the_client_is_away_holds_an_error_frame_for_it(client, adapter):
    ws = await ready(client, accepts=["error"])
    await ws.close()
    await wait_for(lambda: not state.is_connected(CHAT))
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    await adapter.send(CHAT, "Sorry, that one broke.")
    back = await ready(client, accepts=["error"])
    assert await recv(back) == {"type": "error", "turn_id": "777", "message": "Sorry, that one broke."}
    assert await recv(back) == {"type": "turn_end", "turn_id": "777"}


async def test_a_reply_sent_while_a_failed_turn_waits_for_its_line_still_renders(client, adapter):
    ws = await ready(client, accepts=["error"])
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    await adapter.send(CHAT, "The build finished.", metadata={"notify": True})
    assert await recv(ws) == {
        "type": "render",
        "turn_id": "777",
        "source": "hermes",
        "segments": [{"cues": [], "speech": "The build finished."}],
    }
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}


async def test_a_muted_acknowledgement_is_not_the_failure_line(client, adapter):
    ws = await ready(client, accepts=["error"])
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    state.set_muted(CHAT, True)
    await adapter.send(CHAT, "Stopped.")
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}


async def test_a_client_that_lists_no_error_gets_the_failure_line_rendered(client, adapter):
    ws = await ready(client)
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    await adapter.send(CHAT, "Sorry, that one broke.")
    assert await recv(ws) == {
        "type": "render",
        "turn_id": "777",
        "source": "hermes",
        "segments": [{"cues": [], "speech": "Sorry, that one broke."}],
    }
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}


@pytest.mark.parametrize("accepts", ["error", ["error", 3], {"error": True}, [], ["tool_call"]])
async def test_an_accepts_that_does_not_list_error_counts_as_none(client, adapter, accepts):
    ws = await ready(client, accepts=accepts)
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    await adapter.send(CHAT, "Sorry, that one broke.")
    assert (await recv(ws))["type"] == "render"
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}


async def test_a_turn_joined_to_a_failed_one_ends_behind_the_failure_line_of_a_client_with_no_error(
    client, adapter
):
    ws = await ready(client)
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    adapter._active_sessions[adapter._event_session_key(failed)] = object()
    await ws.send_json({"type": "turn", "turn_id": "778", "client_context": "", "text": "and the docs?"})
    await wait_for(lambda: adapter.dispatched)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    await adapter.send(CHAT, "Sorry, that one broke.")
    assert (await recv(ws))["turn_id"] == "778"
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}
    assert await recv(ws) == {"type": "turn_end", "turn_id": "778"}


async def test_a_failed_turn_with_no_failure_line_ends_before_the_next_turn_opens(client, adapter):
    ws = await ready(client)
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    # The next frame proves the failed turn ended nothing on its own.
    adapter.notify_delegations(CHAT)
    assert (await recv(ws))["type"] == "delegations"
    following = user_turn(adapter, "778")
    await adapter.on_processing_start(following)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}
    await adapter.on_processing_complete(following, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "778"}
    adapter.notify_delegations(CHAT)
    assert (await recv(ws))["type"] == "delegations"


async def test_a_report_admitted_mid_turn_leaves_the_running_turn_alone(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    state.append_cue(CHAT, {"emotion_id": "happy"}, "")
    await adapter.handle_message(internal_event(adapter, "the build finished"))
    await adapter.send(CHAT, "Done.", metadata={"notify": True})
    frame = await recv(ws)
    assert frame["turn_id"] == "777"
    assert frame["segments"] == [{"cues": [{"emotion_id": "happy"}], "speech": "Done."}]


async def test_an_empty_turn_is_closed_at_once(client, adapter):
    ws = await ready(client)
    await ws.send_json({"type": "turn", "turn_id": "9", "client_context": "", "text": ""})
    assert await recv(ws) == {"type": "turn_end", "turn_id": "9"}
    assert adapter.dispatched == []


async def test_a_turn_without_a_turn_id_is_dropped(client, adapter, caplog):
    ws = await ready(client)
    with caplog.at_level(logging.WARNING):
        await ws.send_json({"type": "turn", "client_context": "", "text": ""})
        await wait_for(lambda: "turn_id" in caplog.text)
        # The next frame proves the dropped turn sent nothing of its own.
        adapter.notify_delegations(CHAT)
        assert (await recv(ws))["type"] == "delegations"
    assert adapter.dispatched == []


async def test_a_silent_turn_still_plays_its_cues(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "7"))
    state.append_cue(CHAT, {"emotion_id": "happy"}, "One")
    state.append_cue(CHAT, {"motion_id": "idle"}, "")
    event = MessageEvent(text="hi", source=adapter.build_source(chat_id=CHAT))
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {
        "type": "render",
        "turn_id": "7",
        "source": "hermes",
        "segments": [{"cues": [{"emotion_id": "happy"}, {"motion_id": "idle"}], "speech": ""}],
    }
    assert await recv(ws) == {"type": "turn_end", "turn_id": "7"}


async def test_a_turn_end_held_while_away_follows_its_render_on_reconnect(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await ws.close()
    await wait_for(lambda: not state.is_connected(CHAT))
    await adapter.send(CHAT, "The tests passed.", metadata={"notify": True})
    event = MessageEvent(text="hi", source=adapter.build_source(chat_id=CHAT))
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    back = await ready(client)
    assert await recv(back) == {
        "type": "render",
        "turn_id": "777",
        "source": "hermes",
        "segments": [{"cues": [], "speech": "The tests passed."}],
    }
    assert await recv(back) == {"type": "turn_end", "turn_id": "777"}


async def test_an_oversize_render_loses_its_trailing_segments(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "7"))
    await adapter.send(CHAT, ("x" * 1000 + ". ") * 300, metadata={"notify": True})
    frame = await recv(ws)
    assert len(json.dumps(frame, ensure_ascii=False).encode("utf-8")) <= MAX_FRAME_BYTES
    assert 0 < len(frame["segments"]) < 300


@pytest.mark.parametrize("host", ["127.0.0.1", "localhost", "::1", "0.0.0.0"])
async def test_a_start_without_a_key_is_refused(host):
    refused = YuiAdapter(FakeConfig(host=host, port=unused_port()))
    try:
        assert await refused.connect() is False
        assert refused.fatal is not None
        assert refused.fatal[0] == "no_key"
    finally:
        await refused.disconnect()


async def test_a_reply_finished_while_the_client_is_away_arrives_on_reconnect(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await ws.close()
    await wait_for(lambda: not state.is_connected(CHAT))
    assert (await adapter.send(CHAT, "The tests passed.", metadata={"notify": True})).success is True
    back = await ready(client)
    assert await recv(back) == {
        "type": "render",
        "turn_id": "777",
        "source": "hermes",
        "segments": [{"cues": [], "speech": "The tests passed."}],
    }


async def test_a_reply_the_socket_cannot_take_is_held_not_failed(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await ws.close()
    # The connected mark can outlive a socket the client has already dropped.
    await wait_for(lambda: not state.is_connected(CHAT))
    state.set_connected(CHAT, True)
    assert (await adapter.send(CHAT, "The tests passed.", metadata={"notify": True})).success is True
    back = await ready(client)
    assert (await recv(back))["turn_id"] == "777"


async def test_a_socket_that_dies_mid_flush_keeps_the_replies_it_did_not_take(adapter):
    for turn_id in ("1", "2"):
        reports.queue_render(
            CHAT, {"type": "render", "turn_id": turn_id, "segments": [{"cues": [], "speech": "hi"}]}
        )
    await adapter._flush_renders(CHAT)
    held, _dropped = reports.take_renders(CHAT)
    assert [frame["turn_id"] for frame in held] == ["1", "2"]


async def test_commentary_places_only_the_cues_it_names(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    state.append_cue(CHAT, {"emotion_id": "curious"}, "Let me check")
    state.append_cue(CHAT, {"emotion_id": "happy"}, "All green")
    await adapter.send(CHAT, "Let me check the tests.", metadata={"thread_id": "t1"})
    first = await recv(ws)
    await adapter.send(CHAT, "All green.", metadata={"notify": True})
    second = await recv(ws)
    assert first["segments"] == [{"cues": [{"emotion_id": "curious"}], "speech": "Let me check the tests."}]
    assert second["segments"] == [{"cues": [{"emotion_id": "happy"}], "speech": "All green."}]


async def test_a_socket_that_arrives_during_the_send_still_gets_the_reply(client, adapter, monkeypatch):
    ws = await ready(client)
    connected = state.is_connected
    seen: list[str] = []

    def racing(chat_id: str) -> bool:
        # The first look happens before the new socket marks itself ready.
        seen.append(chat_id)
        return connected(chat_id) if len(seen) > 1 else False

    monkeypatch.setattr(state, "is_connected", racing)
    await adapter.send(CHAT, "The tests passed.", metadata={"notify": True})
    assert (await recv(ws))["segments"] == [{"cues": [], "speech": "The tests passed."}]


# -- the audio, files and images the gateway offers ------------------------------------------


def test_the_gateway_never_synthesizes_audio_for_this_platform(adapter):
    """voice.auto_tts drives the base probe, and the client runs its own TTS."""
    assert adapter._should_auto_tts_for_chat(CHAT) is False


@pytest.mark.parametrize(
    "deliver",
    [
        lambda a: a.send_voice(chat_id=CHAT, audio_path="/tmp/reply.ogg"),
        lambda a: a.send_document(chat_id=CHAT, file_path="/tmp/notes.pdf"),
        lambda a: a.send_image(chat_id=CHAT, image_url="https://example.invalid/cat.png"),
        lambda a: a.send_video(chat_id=CHAT, video_path="/tmp/clip.mp4"),
        lambda a: a.send_image_file(chat_id=CHAT, image_path="/tmp/cat.png"),
    ],
)
async def test_media_is_dropped_without_a_word_reaching_the_reply(adapter, deliver, monkeypatch):
    """The base defaults put a "couldn't deliver" line in the chat; this platform speaks only."""
    spoken: list[str] = []

    async def spy(chat_id, content, reply_to=None, metadata=None):
        spoken.append(content)

    monkeypatch.setattr(adapter, "send", spy)
    result = await deliver(adapter)
    assert result.success is True
    assert spoken == []


# -- the home channel ------------------------------------------------------------------------


async def test_the_first_client_becomes_the_platform_home_channel(client, adapter):
    """Without one the gateway hints about /sethome on the first message of every session."""
    await ready(client)
    (home,) = PERSISTED_HOMES
    assert home.chat_id == CHAT
    assert home.name == "YUI"
    assert home.platform.value == "yui"
    assert adapter.config.home_channel is home


async def test_a_reconnecting_client_does_not_set_the_home_channel_again(client):
    ws = await ready(client)
    await ws.close()
    await ready(client)
    assert len(PERSISTED_HOMES) == 1


async def test_a_saved_home_channel_stays_home_when_the_live_one_is_cleared(client, adapter):
    """Hermes re-reads config.yaml off the event loop and drops the live home it loaded earlier."""
    await ready(client)
    adapter.config.home_channel = None
    await ready(client, chat_id="yui-other")
    assert [home.chat_id for home in PERSISTED_HOMES] == [CHAT]
    assert adapter.config.home_channel.chat_id == CHAT


async def test_a_configured_home_channel_is_left_alone(client, adapter):
    adapter.config.home_channel = "already set"
    await ready(client)
    assert PERSISTED_HOMES == []


async def test_a_home_channel_that_cannot_be_saved_leaves_the_client_connected(client, adapter, monkeypatch):
    import gateway.config as gateway_config

    real_persist = gateway_config.persist_home_channel

    def refuse(home, **_kwargs):
        raise OSError("read-only config")

    monkeypatch.setattr(gateway_config, "persist_home_channel", refuse)
    ws = await ready(client)
    await ws.send_json({"type": "vocabulary", "vocabulary": {"emotion_ids": ["smug"], "motion_ids": []}})
    await wait_for(lambda: state.vocabulary(CHAT).emotion_ids == ["smug"])
    await ws.close()
    monkeypatch.setattr(gateway_config, "persist_home_channel", real_persist)
    await ready(client)
    assert [home.chat_id for home in PERSISTED_HOMES] == [CHAT]
    assert adapter.config.home_channel.chat_id == CHAT


# -- reasoning -------------------------------------------------------------------------------


async def test_the_reasoning_stream_reaches_the_client_as_one_coalesced_frame(client, adapter):
    """The hook runs on a worker thread, so the deltas are marshaled onto the adapter's loop."""
    ws = await ready(client)
    reasoning.set_sink(adapter.push_reasoning)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    await adapter.on_processing_start(user_turn(adapter, "7"))
    for delta in ("I will ", "check ", "the log."):
        await asyncio.to_thread(reasoning.on_stream_delta, delta=delta, kind="reasoning", surface="yui")
    assert await recv(ws) == {"type": "reasoning", "turn_id": "7", "delta": "I will check the log."}


async def test_a_reasoning_delta_flushed_after_its_turn_closed_sends_no_frame(client, adapter):
    """Reasoning streams inside a turn; a window that outlives it has no turn to name."""
    ws = await ready(client)
    reasoning.set_sink(adapter.push_reasoning)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    await adapter.on_processing_start(user_turn(adapter, "7"))
    await adapter.on_processing_complete(user_turn(adapter, "7"), ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "7"}
    # The flush runs here directly: the armed task is still inside its window sleep.
    adapter._reasoning.collect(CHAT, "HEAD")
    await adapter._reasoning.flush(CHAT)
    # An empty turn answers at once, so its turn_end proves no reasoning frame was queued ahead.
    await ws.send_json({"type": "turn", "turn_id": "9", "client_context": "", "text": ""})
    assert await recv(ws) == {"type": "turn_end", "turn_id": "9"}


async def test_the_render_carries_the_streamed_reasoning(client, adapter):
    ws = await ready(client)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    await adapter.on_processing_start(user_turn(adapter, "7"))
    reasoning.on_stream_delta(delta="The whole thought.", kind="reasoning", surface="yui")
    reply = "\U0001f4ad **Reasoning:**\n```\nThe truncated thought.\n```\n\nAll green."
    await adapter.send(CHAT, reply, metadata={"notify": True})
    frame = await recv(ws)
    assert frame["reasoning"] == "The whole thought."
    # The block the gateway prepended is part of the reply; nothing is stripped off the front.
    assert frame["segments"][0]["speech"].startswith("\U0001f4ad **Reasoning:**")
    assert frame["segments"][-1]["speech"] == "All green."


async def test_the_reply_text_reaches_the_client_unchanged(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "7"))
    reply = "\U0001f4ad **Reasoning:**\n```\nThe log is the first place to look.\n```\n\nAll green."
    await adapter.send(CHAT, reply, metadata={"notify": True})
    frame = await recv(ws)
    # The block the gateway prepended is part of the reply; nothing is stripped off the front.
    assert frame["segments"][0]["speech"].startswith("\U0001f4ad **Reasoning:**")
    assert frame["segments"][-1]["speech"] == "All green."
    assert "reasoning" not in frame


async def test_a_render_with_no_reasoning_at_all_carries_no_reasoning_field(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "7"))
    await adapter.send(CHAT, "All green.", metadata={"notify": True})
    assert "reasoning" not in await recv(ws)


async def test_a_delta_that_lands_during_a_flush_leaves_on_the_next_one(client, adapter, monkeypatch):
    """The window pops its buffer before the send, so a token can arrive with the flush still armed."""
    ws = await ready(client)
    send_frame = adapter._send_frame
    admitted: list[bool] = []

    async def admitting(chat_id, frame):
        if not admitted:
            admitted.append(True)
            adapter._reasoning.collect(chat_id, "TAIL")
        return await send_frame(chat_id, frame)

    monkeypatch.setattr(adapter, "_send_frame", admitting)
    await adapter.on_processing_start(user_turn(adapter, "7"))
    adapter._reasoning.collect(CHAT, "HEAD")
    assert (await recv(ws))["delta"] == "HEAD"
    assert (await recv(ws))["delta"] == "TAIL"


async def test_a_new_turn_keeps_none_of_the_last_turns_reasoning(client, adapter, monkeypatch):
    ws = await ready(client)
    send_frame = adapter._send_frame
    admitted: list[bool] = []

    async def admitting(chat_id, frame):
        if not admitted:
            admitted.append(True)
            adapter._reasoning.collect(chat_id, "TAIL")
        return await send_frame(chat_id, frame)

    monkeypatch.setattr(adapter, "_send_frame", admitting)
    await adapter.on_processing_start(user_turn(adapter, "7"))
    adapter._reasoning.collect(CHAT, "HEAD")
    assert (await recv(ws))["delta"] == "HEAD"
    await adapter.on_processing_start(user_turn(adapter, "8"))
    assert adapter._reasoning.pending == {}
    assert adapter._reasoning.flushes == {}


def test_an_oversize_render_drops_its_reasoning_before_any_speech():
    segments = [{"cues": [], "speech": "x" * 1000} for _ in range(3)]
    frame = {"type": "render", "turn_id": "7", "segments": segments, "reasoning": "y" * MAX_FRAME_BYTES}
    fitted = json.loads(fit_frame(frame))
    assert "reasoning" not in fitted
    assert len(fitted["segments"]) == 3


def test_a_frame_that_cannot_be_trimmed_has_nothing_to_send(caplog):
    """A delegations frame whose items carry no summary has nothing to trim, and the client closes the socket on one."""
    frame = {
        "type": "delegations",
        "items": [{"id": "d-1", "title": "x" * (MAX_FRAME_BYTES + 100), "started_at": 1, "state": "running"}],
    }
    with caplog.at_level(logging.WARNING):
        assert fit_frame(frame) is None
    assert "still over" in caplog.text


def test_an_oversize_delegations_frame_drops_summaries_oldest_first_until_it_fits():
    items = [
        {
            "id": f"d-{n}",
            "title": "t",
            "started_at": n,
            "state": "done",
            "ended_at": n,
            "status": "ok",
            "summary": "안" * 2000,
        }
        for n in range(50)
    ]
    frame = {"type": "delegations", "items": items}
    fitted = json.loads(fit_frame(frame))
    assert len(json.dumps(fitted, ensure_ascii=False).encode("utf-8")) <= MAX_FRAME_BYTES
    kept = [item for item in fitted["items"] if "summary" in item]
    assert kept and kept[0]["id"] != "d-0"
    assert all("summary" in item for item in fitted["items"][len(fitted["items"]) - len(kept) :])
    assert [item["id"] for item in fitted["items"]] == [f"d-{n}" for n in range(50)]


async def test_a_frame_that_cannot_be_trimmed_is_dropped_instead_of_sent(client, adapter):
    ws = await ready(client)
    frame = {
        "type": "delegations",
        "items": [{"id": "d-1", "title": "x" * (MAX_FRAME_BYTES + 100), "started_at": 1, "state": "running"}],
    }
    assert await adapter._send_frame(CHAT, frame) is False
    assert await adapter._send_frame(CHAT, {"type": "turn_end", "turn_id": "7"}) is True
    assert await recv(ws) == {"type": "turn_end", "turn_id": "7"}


def test_an_oversize_reasoning_frame_keeps_what_fits_of_its_delta():
    frame = {"type": "reasoning", "delta": "y" * (MAX_FRAME_BYTES * 2)}
    fitted = json.loads(fit_frame(frame))
    assert len(json.dumps(fitted, ensure_ascii=False).encode("utf-8")) <= MAX_FRAME_BYTES
    assert 0 < len(fitted["delta"]) < MAX_FRAME_BYTES * 2


def test_an_oversize_multibyte_reasoning_delta_is_cut_by_bytes_not_characters():
    frame = {"type": "reasoning", "delta": "안" * MAX_FRAME_BYTES}
    fitted = json.loads(fit_frame(frame))
    assert len(json.dumps(fitted, ensure_ascii=False).encode("utf-8")) <= MAX_FRAME_BYTES
    # Three bytes per character; the frame's own keys cost well under 64 bytes.
    assert len(fitted["delta"]) >= (MAX_FRAME_BYTES - 64) // 3
    assert set(fitted["delta"]) == {"안"}


# -- tool status -----------------------------------------------------------------------------


async def test_a_tool_call_reaches_the_client_as_tool_status_frames(client, adapter):
    """The hook runs on a worker thread, so the states are marshaled onto the adapter's loop."""
    ws = await ready(client)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    tool_status.set_sink(adapter.push_tool_status)
    state.open_turn(CHAT, "t-1")
    await asyncio.to_thread(tool_status.on_pre_tool_call, tool_name="read_file", task_id="s", session_id="s")
    assert await recv(ws) == {
        "type": "tool_status",
        "turn_id": "t-1",
        "state": "running",
        "tool_id": "read_file",
        "kind": "files",
    }
    await asyncio.to_thread(tool_status.on_post_tool_call, tool_name="read_file", task_id="s", session_id="s")
    assert await recv(ws) == {
        "type": "tool_status",
        "turn_id": "t-1",
        "state": "done",
        "tool_id": "read_file",
        "kind": "files",
    }


async def test_a_tool_call_carries_the_call_id_and_the_kind(client, adapter):
    """The hook's tool_call_id and the mapped kind travel through the loop onto the frame."""
    ws = await ready(client)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    tool_status.set_sink(adapter.push_tool_status)
    state.open_turn(CHAT, "t-1")
    await asyncio.to_thread(
        tool_status.on_pre_tool_call,
        tool_name="web_search",
        task_id="s",
        session_id="s",
        tool_call_id="call-7",
    )
    assert await recv(ws) == {
        "type": "tool_status",
        "turn_id": "t-1",
        "state": "running",
        "tool_id": "web_search",
        "call_id": "call-7",
        "kind": "web",
    }
    await asyncio.to_thread(tool_status.on_pre_tool_call, tool_name="look", task_id="s", session_id="s")
    assert await recv(ws) == {
        "type": "tool_status",
        "turn_id": "t-1",
        "state": "running",
        "tool_id": "look",
    }


async def test_a_tool_call_after_a_turn_joined_names_the_joined_turn(client, adapter):
    """The joined turn is the newest the chat holds, so its id names the frame."""
    ws = await ready(client)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    tool_status.set_sink(adapter.push_tool_status)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    state.mark_joined(CHAT, "778")
    await asyncio.to_thread(tool_status.on_pre_tool_call, tool_name="read_file", task_id="s", session_id="s")
    assert await recv(ws) == {
        "type": "tool_status",
        "turn_id": "778",
        "state": "running",
        "tool_id": "read_file",
        "kind": "files",
    }


async def test_a_tool_call_on_a_chat_with_no_open_turn_opens_a_background_run(client, adapter):
    """A run the gateway starts on its own has no client turn; its first tool call mints one."""
    ws = await ready(client)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    tool_status.set_sink(adapter.push_tool_status)
    tool_status.set_end_sink(adapter.push_session_end)
    await asyncio.to_thread(tool_status.on_pre_tool_call, tool_name="read_file", task_id="s", session_id="s")
    frame = await recv(ws)
    assert frame["type"] == "tool_status"
    assert frame["state"] == "running"
    assert frame["tool_id"] == "read_file"
    assert frame["kind"] == "files"
    assert frame["turn_id"].startswith("hermes-")
    turn_id = frame["turn_id"]
    await asyncio.to_thread(tool_status.on_post_tool_call, tool_name="read_file", task_id="s", session_id="s")
    assert await recv(ws) == {
        "type": "tool_status",
        "turn_id": turn_id,
        "state": "done",
        "tool_id": "read_file",
        "kind": "files",
    }
    await asyncio.to_thread(tool_status.on_session_end, session_id="s", task_id="s")
    assert await recv(ws) == {"type": "turn_end", "turn_id": turn_id}


async def test_a_cron_runs_tool_call_opens_a_background_turn_and_its_session_end_closes_it(client, adapter):
    ws = await ready(client)
    STUB_ENV["HERMES_CRON_SESSION"] = "1"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_PLATFORM"] = "yui"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_CHAT_ID"] = CHAT
    tool_status.set_sink(adapter.push_tool_status)
    tool_status.set_end_sink(adapter.push_session_end)
    await asyncio.to_thread(
        tool_status.on_pre_tool_call,
        tool_name="read_file",
        task_id="cron:job1:exec1",
        session_id="sess-1",
        tool_call_id="call-1",
    )
    frame = await recv(ws)
    assert frame["type"] == "tool_status"
    assert frame["state"] == "running"
    assert frame["tool_id"] == "read_file"
    assert frame["call_id"] == "call-1"
    assert frame["kind"] == "files"
    assert frame["turn_id"].startswith("hermes-")
    turn_id = frame["turn_id"]
    await asyncio.to_thread(
        tool_status.on_post_tool_call,
        tool_name="read_file",
        task_id="cron:job1:exec1",
        session_id="sess-1",
        tool_call_id="call-1",
    )
    assert await recv(ws) == {
        "type": "tool_status",
        "turn_id": turn_id,
        "state": "done",
        "tool_id": "read_file",
        "call_id": "call-1",
        "kind": "files",
    }
    await asyncio.to_thread(tool_status.on_session_end, session_id="sess-1", task_id="cron:job1:exec1")
    assert await recv(ws) == {"type": "turn_end", "turn_id": turn_id}


async def test_an_orphan_post_tool_call_is_dropped_without_minting_a_turn(client, adapter):
    ws = await ready(client)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    tool_status.set_sink(adapter.push_tool_status)
    await asyncio.to_thread(tool_status.on_post_tool_call, tool_name="read_file", task_id="s", session_id="s")
    await quiet(adapter, ws)
    assert background.active_turn_for_chat(CHAT) is None


@pytest.mark.parametrize("platform", ["telegram", "local"])
async def test_a_cron_run_for_another_platform_reaches_no_yui_socket(client, adapter, platform):
    ws = await ready(client)
    STUB_ENV["HERMES_CRON_SESSION"] = "1"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_PLATFORM"] = platform
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_CHAT_ID"] = CHAT
    tool_status.set_sink(adapter.push_tool_status)
    await asyncio.to_thread(
        tool_status.on_pre_tool_call,
        tool_name="read_file",
        task_id="cron:job1:exec1",
        session_id="sess-1",
    )
    await quiet(adapter, ws)
    assert background.active_turn_for_chat(CHAT) is None


async def test_a_cron_run_with_two_clients_reaches_only_its_delivery_chat(client, adapter):
    ws = await ready(client)
    other = await ready(client, chat_id="other")
    STUB_ENV["HERMES_CRON_SESSION"] = "1"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_PLATFORM"] = "yui"
    STUB_ENV["HERMES_CRON_AUTO_DELIVER_CHAT_ID"] = "other"
    tool_status.set_sink(adapter.push_tool_status)
    tool_status.set_end_sink(adapter.push_session_end)
    await asyncio.to_thread(
        tool_status.on_pre_tool_call,
        tool_name="read_file",
        task_id="cron:job1:exec1",
        session_id="sess-1",
    )
    frame = await recv(other)
    assert frame["type"] == "tool_status"
    assert frame["state"] == "running"
    assert frame["turn_id"].startswith("hermes-")
    turn_id = frame["turn_id"]
    await asyncio.to_thread(tool_status.on_session_end, session_id="sess-1", task_id="cron:job1:exec1")
    assert await recv(other) == {"type": "turn_end", "turn_id": turn_id}
    await quiet(adapter, ws)


async def test_a_background_runs_session_end_closes_its_turn_even_while_a_client_turn_is_open(
    client, adapter
):
    ws = await ready(client)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    tool_status.set_sink(adapter.push_tool_status)
    tool_status.set_end_sink(adapter.push_session_end)
    await asyncio.to_thread(tool_status.on_pre_tool_call, tool_name="read_file", task_id="s", session_id="s")
    turn_id = (await recv(ws))["turn_id"]
    await adapter.on_processing_start(user_turn(adapter, "777"))
    assert state.open_turns(CHAT) == ["777"]
    await asyncio.to_thread(tool_status.on_session_end, session_id="s", task_id="s")
    assert await recv(ws) == {"type": "turn_end", "turn_id": turn_id}


async def test_a_background_session_end_never_holds_a_turn_end_for_an_away_client(client, adapter):
    ws = await ready(client)
    background.start_or_get(("s", "old"), CHAT, lambda: "hermes-old", now=10.0)
    await ws.close()
    await wait_for(lambda: not state.is_connected(CHAT))
    assert background.active_turn_for_chat(CHAT) is None
    background.start_or_get(("s", "t"), CHAT, lambda: "hermes-55", now=10.0)
    adapter.push_session_end(("s", "t"))
    await wait_for(lambda: background.get(("s", "t")) is None)
    assert reports.take_renders(CHAT) == ([], 0)


async def test_a_reply_with_no_client_turn_does_not_take_over_an_active_background_run(client, adapter):
    ws = await ready(client)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    tool_status.set_sink(adapter.push_tool_status)
    tool_status.set_end_sink(adapter.push_session_end)
    await asyncio.to_thread(tool_status.on_pre_tool_call, tool_name="read_file", task_id="s", session_id="s")
    background_turn = (await recv(ws))["turn_id"]
    await adapter.send(CHAT, "The nightly build passed.", metadata=None)
    frame = await recv(ws)
    assert frame["type"] == "render"
    assert frame["turn_id"] != background_turn
    assert frame["turn_id"].startswith("hermes-")
    assert frame["segments"] == [{"cues": [], "speech": "The nightly build passed."}]
    assert await recv(ws) == {"type": "turn_end", "turn_id": frame["turn_id"]}
    assert background.active_turn_for_chat(CHAT) == background_turn
    await asyncio.to_thread(tool_status.on_session_end, session_id="s", task_id="s")
    assert await recv(ws) == {"type": "turn_end", "turn_id": background_turn}
    assert background.active_turn_for_chat(CHAT) is None


async def test_push_tool_status_mints_the_background_turn_before_the_event_loop_runs(client, adapter):
    ws = await ready(client)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    adapter.push_tool_status(CHAT, "running", "read_file", None, "files", ("s", "s"))
    turn_id = background.active_turn_for_chat(CHAT)
    assert turn_id is not None
    assert turn_id.startswith("hermes-")
    frame = await recv(ws)
    assert frame == {
        "type": "tool_status",
        "turn_id": turn_id,
        "state": "running",
        "tool_id": "read_file",
        "kind": "files",
    }


async def test_the_background_sweeper_closes_a_run_idle_for_the_ttl(client, adapter):
    ws = await ready(client)
    background.start_or_get(("s", "t"), CHAT, lambda: "hermes-1", now=0.0, running=False)
    await adapter._sweep_background_once(now=179.9)
    await quiet(adapter, ws)
    await adapter._sweep_background_once(now=180.0)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "hermes-1"}
    assert background.active_turn_for_chat(CHAT) is None


async def test_a_reset_closes_the_chats_background_turns_and_clears_them(client, adapter):
    ws = await ready(client)
    background.start_or_get(("s", "t"), CHAT, lambda: "hermes-1", now=10.0)
    await ws.send_json({"type": "reset"})
    await wait_for(lambda: adapter.dispatched)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "hermes-1"}
    assert await recv(ws) == {"type": "delegations", "items": []}
    assert background.active_turn_for_chat(CHAT) is None


async def test_disconnect_clears_background_runs():
    made = YuiAdapter(FakeConfig(key=KEY))
    made.host, made.port = "127.0.0.1", unused_port()
    assert await made.connect()
    background.start_or_get(("s", "t"), CHAT, lambda: "hermes-1")
    await made.disconnect()
    assert background.active_turn_for_chat(CHAT) is None


async def test_connect_wires_the_session_end_sink():
    made = YuiAdapter(FakeConfig(key=KEY))
    made.host, made.port = "127.0.0.1", unused_port()
    try:
        assert await made.connect()
        background.start_or_get(("s", "t"), CHAT, lambda: "hermes-1")
        await asyncio.to_thread(tool_status.on_session_end, session_id="s", task_id="t")
        await wait_for(lambda: background.get(("s", "t")) is None)
    finally:
        await made.disconnect()
        background.clear()


# -- streamed speech -------------------------------------------------------------------------

# The hermes turn id of a gateway turn: its session and task parts are the same.
ANSWER = "20260917_101010_ab12:20260917_101010_ab12:0f3c9a1e"
NEXT_ANSWER = "20260917_101010_ab12:20260917_101010_ab12:7d2e4b90"

# A Windows path the gateway's Unix-only cleaner leaves in the text.
WIN_PATH = r"C:\Users\me\audit.md"


def speech_frame(turn_id, speech, cues=()):
    return {"type": "speech", "turn_id": turn_id, "segments": [{"cues": list(cues), "speech": speech}]}


def render_frame(turn_id, segments):
    return {"type": "render", "turn_id": turn_id, "source": "hermes", "segments": segments}


async def stream(adapter, *deltas, turn=ANSWER, iteration=1):
    """Hand deltas over as the hook does, each taken before the next."""
    for delta in deltas:
        await adapter._speaker.speak(CHAT, turn, iteration, delta)


async def hooked(adapter, *deltas, turn=ANSWER, iteration=1):
    """Deltas through the gateway's stream hook, every one taken before this returns."""
    speech.set_sink(adapter.push_speech)
    for delta in deltas:
        speech.on_stream_delta(delta=delta, kind="text", turn_id=turn, iteration=iteration, surface="yui")
    await asyncio.sleep(0)
    await asyncio.gather(*adapter._sends)


async def quiet(adapter, ws):
    """The next frame proves nothing else was sent before it."""
    adapter.notify_delegations(CHAT)
    assert (await recv(ws))["type"] == "delegations"


async def test_the_answer_leaves_sentence_by_sentence_as_the_hook_hands_it_over(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    for delta in ("All gr", "een. Want the slow", " ones listed? ", "Or"):
        await asyncio.to_thread(adapter.push_speech, CHAT, ANSWER, 1, delta)
    assert await recv(ws) == speech_frame("777", "All green.")
    assert await recv(ws) == speech_frame("777", "Want the slow ones listed?")


async def test_a_streamed_sentence_waits_for_the_character_after_its_terminator(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, "All green.")
    await quiet(adapter, ws)
    await stream(adapter, " ")
    assert await recv(ws) == speech_frame("777", "All green.")


async def test_a_streamed_sentence_takes_the_cues_it_opens_else_one_naming_nothing(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    state.append_cue(CHAT, {"emotion_id": "happy"}, "All green")
    state.append_cue(CHAT, {"motion_id": "idle"}, "")
    state.append_cue(CHAT, {"emotion_id": "curious"}, "Want the slow")
    state.append_cue(CHAT, {"emotion_id": "neutral"}, "")
    await stream(adapter, "All green. The slow ones took long. Want")
    assert await recv(ws) == speech_frame("777", "All green.", [{"emotion_id": "happy"}])
    assert await recv(ws) == speech_frame("777", "The slow ones took long.", [{"motion_id": "idle"}])
    await adapter.send(
        CHAT, "All green. The slow ones took long. Want the slow ones listed?", metadata={"notify": True}
    )
    assert await recv(ws) == render_frame(
        "777",
        [
            {
                "cues": [{"emotion_id": "curious"}, {"emotion_id": "neutral"}],
                "speech": "Want the slow ones listed?",
            }
        ],
    )


async def test_every_cue_a_streamed_sentence_opens_rides_its_frame(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    state.append_cue(CHAT, {"emotion_id": "happy"}, "All green")
    state.append_cue(CHAT, {"motion_id": "idle"}, "")
    state.append_cue(CHAT, {"emotion_id": "curious"}, "all")
    await stream(adapter, "All green. Next", " one. ")
    assert await recv(ws) == speech_frame(
        "777", "All green.", [{"emotion_id": "happy"}, {"emotion_id": "curious"}]
    )
    assert await recv(ws) == speech_frame("777", "Next one.", [{"motion_id": "idle"}])


async def test_cues_left_after_the_stream_spoke_everything_ride_a_silent_segment(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    state.append_cue(CHAT, {"emotion_id": "happy"}, "All green")
    state.append_cue(CHAT, {"emotion_id": "curious"}, "Nothing like this")
    await stream(adapter, "All green. ")
    assert await recv(ws) == speech_frame("777", "All green.", [{"emotion_id": "happy"}])
    await adapter.send(CHAT, "All green.", metadata={"notify": True})
    assert await recv(ws) == render_frame("777", [{"cues": [{"emotion_id": "curious"}], "speech": ""}])


async def test_a_reply_the_stream_already_spoke_still_renders_to_close_it(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, "All green. ")
    assert await recv(ws) == speech_frame("777", "All green.")
    await adapter.send(CHAT, "All green.", metadata={"notify": True})
    assert await recv(ws) == render_frame("777", [])


async def test_deltas_while_no_turn_is_open_are_not_spoken(client, adapter):
    ws = await ready(client)
    await stream(adapter, "Stale words. ")
    await quiet(adapter, ws)
    turn = user_turn(adapter, "777")
    await adapter.on_processing_start(turn)
    await adapter.on_processing_complete(turn, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}
    await stream(adapter, "Late words. ", turn=NEXT_ANSWER)
    await quiet(adapter, ws)


async def test_an_interrupted_turns_late_deltas_are_not_spoken_under_the_next_turn(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, "Working on")
    await adapter.on_processing_start(user_turn(adapter, "778"))
    await stream(adapter, " it. Still here. ")
    await stream(adapter, "Next answer. ", turn=NEXT_ANSWER)
    assert await recv(ws) == speech_frame("778", "Next answer.")


async def test_a_send_that_continues_the_stream_renders_the_rest_and_seals_its_source(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, "All green. Want")
    assert await recv(ws) == speech_frame("777", "All green.")
    await adapter.send(CHAT, "All green. Want the slow ones listed?", metadata=None)
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "Want the slow ones listed?"}])
    await stream(adapter, " the slow ones listed? Late. ")
    await stream(adapter, "Next part. ", iteration=2)
    assert await recv(ws) == speech_frame("777", "Next part.")


async def test_a_send_matching_the_stream_before_any_sentence_left_seals_its_source(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, "Let me check the logs.")
    await adapter.send(CHAT, "Let me check the logs.", metadata=None)
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "Let me check the logs."}])
    await stream(adapter, " More. And more. ")
    await quiet(adapter, ws)


async def test_commentary_the_stream_never_carried_leaves_the_streamed_record_alone(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, "All green. ")
    assert await recv(ws) == speech_frame("777", "All green.")
    await adapter.send(CHAT, "Let me check the docs too.", metadata=None)
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "Let me check the docs too."}])
    await adapter.send(CHAT, "All green. Want details?", metadata={"notify": True})
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "Want details?"}])


async def test_a_sentence_queued_behind_the_reply_is_not_spoken_after_it(client, adapter, monkeypatch):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    paused = asyncio.Event()
    resume = asyncio.Event()
    send_frame = adapter._send_frame

    async def pausing(chat_id, frame):
        if frame["type"] == "speech" and not paused.is_set():
            paused.set()
            await resume.wait()
        return await send_frame(chat_id, frame)

    monkeypatch.setattr(adapter, "_send_frame", pausing)
    adapter._collect_speech(CHAT, ANSWER, 1, "All green. ")
    await asyncio.wait_for(paused.wait(), 2)
    replying = asyncio.create_task(adapter.send(CHAT, "All green. Want details?", metadata={"notify": True}))
    await asyncio.sleep(0.01)
    adapter._collect_speech(CHAT, ANSWER, 1, "Want details? Extra. ")
    await asyncio.sleep(0.01)
    resume.set()
    await asyncio.wait_for(replying, 2)
    assert await recv(ws) == speech_frame("777", "All green.")
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "Want details?"}])
    await quiet(adapter, ws)


async def test_the_reply_skips_the_streamed_words_when_the_stream_lost_a_newline(client, adapter):
    """The gateway drops a newline that opens a delta."""
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, "First line", "Second line. Third")
    assert await recv(ws) == speech_frame("777", "First lineSecond line.")
    await adapter.send(CHAT, "First line\nSecond line. Third line.", metadata={"notify": True})
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "Third line."}])


async def test_a_reply_that_does_not_continue_the_stream_renders_whole(client, adapter, caplog):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, "All green. ")
    assert await recv(ws) == speech_frame("777", "All green.")
    with caplog.at_level(logging.INFO):
        await adapter.send(CHAT, "Something else entirely. Sorry.", metadata={"notify": True})
    assert await recv(ws) == render_frame(
        "777", [{"cues": [], "speech": "Something else entirely."}, {"cues": [], "speech": "Sorry."}]
    )
    assert "send does not continue the streamed text" in caplog.text


async def test_a_streamed_sentence_leaves_without_the_local_file_path_the_gateway_takes_out(
    client, adapter, caplog, tmp_path
):
    report = tmp_path / "audit.md"
    report.write_text("done")
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, f"The report is at {report}. Want the summary? ")
    assert await recv(ws) == speech_frame("777", "The report is at .")
    assert await recv(ws) == speech_frame("777", "Want the summary?")
    with caplog.at_level(logging.INFO):
        await adapter.send(
            CHAT, "The report is at . Want the summary? It is short.", metadata={"notify": True}
        )
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "It is short."}])
    assert "send does not continue the streamed text" not in caplog.text


async def test_a_streamed_sentence_that_is_only_such_a_path_is_not_spoken(client, adapter, tmp_path):
    report = tmp_path / "audit.md"
    report.write_text("done")
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, f"{report}\nThe summary is short. ")
    assert await recv(ws) == speech_frame("777", "The summary is short.")
    await adapter.send(CHAT, "The summary is short. Done.", metadata={"notify": True})
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "Done."}])


async def test_a_streamed_sentence_leaves_without_the_windows_path_the_gateways_cleaner_misses(
    client, adapter, monkeypatch
):
    real_isfile = os.path.isfile
    monkeypatch.setattr(os.path, "isfile", lambda p: p == WIN_PATH or real_isfile(p))
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, f"The report is at {WIN_PATH}. Want the summary? ")
    assert await recv(ws) == speech_frame("777", "The report is at .")
    assert await recv(ws) == speech_frame("777", "Want the summary?")


async def test_a_windows_path_with_spaces_is_removed_from_speech(client, adapter, monkeypatch):
    spaced = r"C:\Users\yui\Program Files\audit.md"
    real_isfile = os.path.isfile
    monkeypatch.setattr(os.path, "isfile", lambda p: p == spaced or real_isfile(p))
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, f"The report is at {spaced}. Want the summary? ")
    assert await recv(ws) == speech_frame("777", "The report is at .")
    assert await recv(ws) == speech_frame("777", "Want the summary?")


async def test_a_send_with_the_same_windows_path_renders_only_the_unspoken_tail(
    client, adapter, caplog, monkeypatch
):
    real_isfile = os.path.isfile
    monkeypatch.setattr(os.path, "isfile", lambda p: p == WIN_PATH or real_isfile(p))
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, f"The report is at {WIN_PATH}. Want the summary? ")
    assert await recv(ws) == speech_frame("777", "The report is at .")
    assert await recv(ws) == speech_frame("777", "Want the summary?")
    with caplog.at_level(logging.INFO):
        await adapter.send(
            CHAT, f"The report is at {WIN_PATH}. Want the summary? It is short.", metadata={"notify": True}
        )
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "It is short."}])
    assert "send does not continue the streamed text" not in caplog.text


async def test_a_missing_windows_path_does_not_hide_a_later_existing_one(client, adapter, monkeypatch):
    real_isfile = os.path.isfile
    monkeypatch.setattr(os.path, "isfile", lambda p: p == r"C:\exists.txt" or real_isfile(p))
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, r"Copy C:\missing.txt to C:\exists.txt now. ")
    assert await recv(ws) == speech_frame("777", r"Copy C:\missing.txt to  now.")


async def test_a_send_after_a_missing_and_an_existing_windows_path_renders_only_the_unspoken_tail(
    client, adapter, caplog, monkeypatch
):
    real_isfile = os.path.isfile
    monkeypatch.setattr(os.path, "isfile", lambda p: p == r"C:\exists.txt" or real_isfile(p))
    streamed = r"Skip C:\missing.txt now. Saved to C:\exists.txt. More? "
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, streamed)
    assert await recv(ws) == speech_frame("777", r"Skip C:\missing.txt now.")
    assert await recv(ws) == speech_frame("777", "Saved to .")
    assert await recv(ws) == speech_frame("777", "More?")
    with caplog.at_level(logging.INFO):
        await adapter.send(CHAT, f"{streamed}Done.", metadata={"notify": True})
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "Done."}])
    assert "send does not continue the streamed text" not in caplog.text


async def test_a_send_removes_a_windows_path_followed_by_many_words(client, adapter, monkeypatch):
    real_isfile = os.path.isfile
    monkeypatch.setattr(os.path, "isfile", lambda p: p == WIN_PATH or real_isfile(p))
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await adapter.send(
        CHAT,
        f"See {WIN_PATH} for the notes on one two three four five six seven eight nine.",
        metadata={"notify": True},
    )
    assert await recv(ws) == render_frame(
        "777", [{"cues": [], "speech": "See  for the notes on one two three four five six seven eight nine."}]
    )


async def test_a_windows_path_that_is_no_file_stays_in_the_speech(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, r"Open C:\Users\me\missing.md first. ")
    assert await recv(ws) == speech_frame("777", r"Open C:\Users\me\missing.md first.")


async def test_a_unc_path_is_never_looked_up(client, adapter, monkeypatch):
    """A stat of \\\\host\\share opens an SMB session on Windows; the cleaner only takes drive paths."""
    looked_up: list[str] = []
    real_isfile = os.path.isfile
    monkeypatch.setattr(os.path, "isfile", lambda p: looked_up.append(p) or real_isfile(p))
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, r"Try \\10.0.0.5\c$\x.md next. ")
    assert await recv(ws) == speech_frame("777", r"Try \\10.0.0.5\c$\x.md next.")
    assert not any(p.startswith("\\\\") for p in looked_up)


async def test_a_send_that_is_only_a_windows_path_renders_nothing(client, adapter, caplog, monkeypatch):
    real_isfile = os.path.isfile
    monkeypatch.setattr(os.path, "isfile", lambda p: p == WIN_PATH or real_isfile(p))
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    with caplog.at_level(logging.DEBUG):
        await adapter.send(CHAT, WIN_PATH, metadata={"notify": True})
    assert "nothing to render for this send" in caplog.text
    await adapter.on_processing_complete(user_turn(adapter, "777"), ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}


async def test_a_client_that_reconnects_mid_answer_gets_the_rest_of_the_turn_in_its_render(client, adapter):
    """The text streamed while it was away never reaches the adapter under its chat."""
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    state.append_cue(CHAT, {"emotion_id": "happy"}, "All green")
    state.append_cue(CHAT, {"emotion_id": "curious"}, "Want")
    await hooked(adapter, "All green. Want")
    assert await recv(ws) == speech_frame("777", "All green.", [{"emotion_id": "happy"}])
    await ws.close()
    await wait_for(lambda: not state.is_connected(CHAT))
    await hooked(adapter, " details? The slow")
    back = await ready(client)
    await hooked(adapter, " ones took long. Done")
    await adapter.send(
        CHAT, "All green. Want details? The slow ones took long. Done", metadata={"notify": True}
    )
    assert await recv(back) == render_frame(
        "777",
        [
            {"cues": [{"emotion_id": "curious"}], "speech": "Want details?"},
            {"cues": [], "speech": "The slow ones took long."},
            {"cues": [], "speech": "Done"},
        ],
    )


async def test_a_client_that_drops_mid_answer_hears_no_more_speech_of_that_turn(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await hooked(adapter, "All green. Want")
    assert await recv(ws) == speech_frame("777", "All green.")
    await ws.close()
    await wait_for(lambda: not state.is_connected(CHAT))
    back = await ready(client)
    await hooked(adapter, " details? Done. ")
    await adapter.send(CHAT, "All green. Want details? Done.", metadata={"notify": True})
    assert await recv(back) == render_frame(
        "777", [{"cues": [], "speech": "Want details?"}, {"cues": [], "speech": "Done."}]
    )


async def test_a_client_whose_socket_is_replaced_mid_answer_gets_the_rest_in_its_render(client, adapter):
    """The replaced socket may have been half open, and what streamed to it never arrived."""
    first = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await hooked(adapter, "All green. Want")
    assert await recv(first) == speech_frame("777", "All green.")
    second = await ready(client)
    await hooked(adapter, " details? Done. ")
    await adapter.send(CHAT, "All green. Want details? Done.", metadata={"notify": True})
    assert await recv(second) == render_frame(
        "777", [{"cues": [], "speech": "Want details?"}, {"cues": [], "speech": "Done."}]
    )


async def test_text_streamed_while_no_single_client_is_connected_stops_the_stream(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await hooked(adapter, "All green. Want")
    assert await recv(ws) == speech_frame("777", "All green.")
    other = await ready(client, chat_id="other")
    await hooked(adapter, " details? The slow")
    await other.close()
    await wait_for(lambda: not state.is_connected("other"))
    await hooked(adapter, " ones took long. Done")
    await adapter.send(
        CHAT, "All green. Want details? The slow ones took long. Done", metadata={"notify": True}
    )
    assert await recv(ws) == render_frame(
        "777",
        [
            {"cues": [], "speech": "Want details?"},
            {"cues": [], "speech": "The slow ones took long."},
            {"cues": [], "speech": "Done"},
        ],
    )


async def test_a_client_that_connects_while_a_turn_runs_gets_that_turn_in_its_render(client, adapter):
    ws = await ready(client)
    await ws.close()
    await wait_for(lambda: not state.is_connected(CHAT))
    await adapter.on_processing_start(user_turn(adapter, "777"))
    back = await ready(client)
    await hooked(adapter, "All green. ")
    await adapter.send(CHAT, "All green.", metadata={"notify": True})
    assert await recv(back) == render_frame("777", [{"cues": [], "speech": "All green."}])


async def test_a_failed_speech_send_stops_the_stream_and_the_render_carries_its_cues(
    client, adapter, monkeypatch
):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    state.append_cue(CHAT, {"emotion_id": "happy"}, "All green")
    state.append_cue(CHAT, {"emotion_id": "curious"}, "Want")
    send_frame = adapter._send_frame
    attempts: list[dict] = []

    async def failing(chat_id, frame):
        if frame["type"] == "speech":
            attempts.append(frame)
            return False
        return await send_frame(chat_id, frame)

    monkeypatch.setattr(adapter, "_send_frame", failing)
    await stream(adapter, "All green. Want details? ")
    assert len(attempts) == 1
    await adapter.send(CHAT, "All green. Want details?", metadata={"notify": True})
    assert await recv(ws) == render_frame(
        "777",
        [
            {"cues": [{"emotion_id": "happy"}], "speech": "All green."},
            {"cues": [{"emotion_id": "curious"}], "speech": "Want details?"},
        ],
    )


async def test_a_muted_chat_streams_nothing_and_stays_muted(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    state.set_muted(CHAT, True)
    await stream(adapter, "New conversation started. ")
    await adapter.send(CHAT, "New conversation started.", metadata={"notify": True})
    await quiet(adapter, ws)


async def test_text_streamed_while_muted_stops_the_stream_after_the_mute_is_taken(client, adapter):
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    state.set_muted(CHAT, True)
    await stream(adapter, "All green. Want")
    await adapter.send(CHAT, "New conversation started.", metadata={"notify": True})
    await stream(adapter, " the slow ones listed? Ok")
    await quiet(adapter, ws)


async def test_an_answer_after_unsent_pre_tool_text_renders_only_its_own_unspoken_rest(client, adapter):
    """The text before a tool call streamed, and no send carried it."""
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, "I will check the logs. Then", iteration=1)
    assert await recv(ws) == speech_frame("777", "I will check the logs.")
    await stream(adapter, "\n\nThe logs are clean. Nothing failed. Bye", iteration=2)
    assert await recv(ws) == speech_frame("777", "The logs are clean.")
    assert await recv(ws) == speech_frame("777", "Nothing failed.")
    await adapter.send(CHAT, "The logs are clean. Nothing failed. Bye", metadata={"notify": True})
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "Bye"}])


async def test_an_answer_continued_across_iterations_renders_only_its_unspoken_rest(client, adapter):
    """An answer cut off by the length limit goes on in the next call."""
    ws = await ready(client)
    await adapter.on_processing_start(user_turn(adapter, "777"))
    await stream(adapter, "All green. ", iteration=1)
    assert await recv(ws) == speech_frame("777", "All green.")
    await stream(adapter, "Want details? Bye", iteration=2)
    assert await recv(ws) == speech_frame("777", "Want details?")
    await adapter.send(CHAT, "All green. Want details? Bye", metadata={"notify": True})
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "Bye"}])


async def test_the_turn_end_plays_cues_left_after_streamed_speech_even_after_commentary(client, adapter):
    ws = await ready(client)
    turn = user_turn(adapter, "777")
    await adapter.on_processing_start(turn)
    state.append_cue(CHAT, {"motion_id": "idle"}, "Nothing matches")
    await adapter.send(CHAT, "Let me check.", metadata=None)
    assert await recv(ws) == render_frame("777", [{"cues": [], "speech": "Let me check."}])
    await stream(adapter, "All green. ", iteration=2)
    assert await recv(ws) == speech_frame("777", "All green.")
    await adapter.on_processing_complete(turn, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == render_frame("777", [{"cues": [{"motion_id": "idle"}], "speech": ""}])
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}


async def test_the_turn_end_and_its_cue_only_render_follow_a_speech_frame_on_its_way(
    client, adapter, monkeypatch
):
    ws = await ready(client)
    turn = user_turn(adapter, "777")
    await adapter.on_processing_start(turn)
    state.append_cue(CHAT, {"motion_id": "idle"}, "Nothing matches")
    paused = asyncio.Event()
    resume = asyncio.Event()
    send_frame = adapter._send_frame

    async def pausing(chat_id, frame):
        if frame["type"] == "speech":
            paused.set()
            await resume.wait()
        return await send_frame(chat_id, frame)

    monkeypatch.setattr(adapter, "_send_frame", pausing)
    speaking = asyncio.create_task(stream(adapter, "All green. "))
    await asyncio.wait_for(paused.wait(), 2)
    completing = asyncio.create_task(adapter.on_processing_complete(turn, ProcessingOutcome.SUCCESS))
    await asyncio.sleep(0.01)
    resume.set()
    await asyncio.wait_for(asyncio.gather(speaking, completing), 2)
    assert await recv(ws) == speech_frame("777", "All green.")
    assert await recv(ws) == render_frame("777", [{"cues": [{"motion_id": "idle"}], "speech": ""}])
    assert await recv(ws) == {"type": "turn_end", "turn_id": "777"}


async def test_a_turn_reads_the_ids_its_own_chat_published(client, adapter, declared):
    await ready(client, vocabulary={**VOCABULARY, "motion_ids": ["idle", "dance"]})
    await ready(client, chat_id="other", vocabulary={**VOCABULARY, "motion_ids": ["idle"]})
    await adapter.on_processing_start(user_turn(adapter, "t1"))
    motion_enum = declared[-1]["parameters"]["properties"]["cues"]["items"]["properties"]["motion_id"]["enum"]
    assert "dance" in motion_enum


async def test_a_turn_on_a_chat_that_never_published_leaves_the_schema_alone(adapter, declared):
    await adapter.on_processing_start(user_turn(adapter, "t1"))
    assert declared == []


@pytest.mark.parametrize("images", [None, [], [17], "not-a-list", ["data:image/jpeg;base64,YQ=="]])
def test_tool_result_larger_cap_is_only_for_nonempty_string_images(images):
    from yui.src.transport.adapter import _fits

    frame = {"type": "tool_result", "result": "screen"}
    if images is not None:
        frame["images"] = images
    has_images = isinstance(images, list) and bool(images) and all(isinstance(url, str) for url in images)
    assert _fits(frame, MAX_FRAME_BYTES) is True
    assert _fits(frame, MAX_FRAME_BYTES + 1) is has_images
    assert _fits(frame, MAX_TURN_BYTES) is has_images
    assert _fits(frame, MAX_TURN_BYTES + 1) is False


async def test_failed_playback_for_a_foreign_turn_starts_one_internal_event(client, adapter, monkeypatch):
    from unittest.mock import AsyncMock

    ws = await ready(client, accepts=["error"])
    failed = user_turn(adapter, "777")
    await adapter.on_processing_start(failed)
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    await adapter.send(CHAT, "Provider failed.")
    assert (await recv(ws))["type"] == "error"
    assert (await recv(ws))["type"] == "turn_end"
    handle = AsyncMock()
    monkeypatch.setattr(adapter, "handle_message", handle)
    await adapter._on_frame(CHAT, {"type": "playback", "turn_id": "hermes-1", "ended": "failed"})
    handle.assert_awaited_once()
    event = handle.call_args.args[0]
    assert event.internal is True
    assert event.reply_expected is False
    assert event.allow_gateway_control is False
    assert event.source == adapter._source(CHAT)
    assert event.text == "[playback] failed turn=hermes-1"
    assert reports.take(CHAT) == ([], 0)


@pytest.mark.parametrize("turn_ids", [["777"], ["777", "778"]])
async def test_failed_playback_for_error_framed_turns_logs_without_an_event(
    turn_ids, client, adapter, monkeypatch, caplog
):
    from unittest.mock import AsyncMock

    ws = await ready(client, accepts=["error"])
    failed = user_turn(adapter, turn_ids[0])
    await adapter.on_processing_start(failed)
    adapter._active_sessions[adapter._event_session_key(failed)] = object()
    for turn_id in turn_ids[1:]:
        await adapter._on_frame(CHAT, {"type": "turn", "turn_id": turn_id, "text": "and the docs?"})
    await adapter.on_processing_complete(failed, ProcessingOutcome.FAILURE)
    await adapter.send(CHAT, "Provider failed.")
    for turn_id in turn_ids:
        assert await recv(ws) == {"type": "error", "turn_id": turn_id, "message": "Provider failed."}
        assert await recv(ws) == {"type": "turn_end", "turn_id": turn_id}
    handle = AsyncMock()
    monkeypatch.setattr(adapter, "handle_message", handle)
    with caplog.at_level(logging.INFO):
        for turn_id in turn_ids:
            await adapter._on_frame(CHAT, {"type": "playback", "turn_id": turn_id, "ended": "failed"})
    handle.assert_not_awaited()
    lines = [record.getMessage() for record in caplog.records if "playback" in record.getMessage()]
    assert len(lines) == len(turn_ids)
    for turn_id in turn_ids:
        assert any(turn_id in line for line in lines)


@pytest.mark.parametrize(
    "frame",
    [
        {"type": "playback", "ended": "failed"},
        {"type": "playback", "turn_id": "7", "ended": "interrupted"},
        {"type": "playback", "turn_id": "7", "ended": "complete"},
        {"type": "playback", "turn_id": "7", "ended": "other"},
    ],
)
async def test_malformed_playback_warns_without_an_event(frame, client, adapter, monkeypatch, caplog):
    from unittest.mock import AsyncMock

    await ready(client)
    handle = AsyncMock()
    monkeypatch.setattr(adapter, "handle_message", handle)
    with caplog.at_level(logging.WARNING):
        await adapter._on_frame(CHAT, frame)
    handle.assert_not_awaited()
    assert "malformed playback frame" in caplog.text


APPROVAL_ACTIONS = [
    ("Allow Once", "once", "primary"),
    ("Allow Session", "session", ""),
    ("Always Allow", "always", ""),
    ("Deny", "deny", "danger"),
]


def approval_prompt(smart_denied=False):
    return ExecApprovalPrompt(
        chat_id=CHAT,
        session_key="agent:main:yui:dm:" + CHAT,
        request_id="exec-1",
        text="Run `uptime`?\nReason: inspect host",
        actions=[APPROVAL_ACTIONS[0], APPROVAL_ACTIONS[-1]] if smart_denied else APPROVAL_ACTIONS,
        command="uptime",
        description="inspect host",
        smart_denied=smart_denied,
    )


@pytest.mark.parametrize("smart_denied", [False, True])
async def test_exec_ask_shape(client, adapter, smart_denied):
    ws = await ready(client, accepts=["ask", "ask_end"])
    prompt = approval_prompt(smart_denied)
    before = time.time() * 1000
    result = await adapter._send_exec_approval_prompt(prompt)
    assert result.success
    frame = await recv(ws)
    assert frame["ask"] == {
        "ask_id": result.message_id,
        "questions": [
            {
                "id": "q1",
                "prompt": prompt.text,
                "choices": [
                    {"id": choice, "label": label, **({"tone": style} if style else {})}
                    for label, choice, style in prompt.actions
                ],
                "text": False,
            }
        ],
    }
    assert frame["type"] == "ask"
    assert before + 300000 <= frame["expires_at"] <= time.time() * 1000 + 300000


async def test_exec_ask_requires_acceptance(client, adapter):
    ws = await ready(client)
    result = await adapter._send_exec_approval_prompt(approval_prompt())
    assert not result.success
    assert result.error == "client does not accept ask"
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(ws.receive_json(), 0.05)


@pytest.mark.parametrize("invalid_first", [False, True])
async def test_exec_ask_answer_resolves_only_offered_choice(client, adapter, invalid_first, caplog):
    ws = await ready(client, accepts=["ask"])
    prompt = approval_prompt(True)
    result = await adapter._send_exec_approval_prompt(prompt)
    assert result.success
    await recv(ws)
    if invalid_first:
        await ws.send_json({"type": "answer", "ask_id": "unknown", "answers": {"q1": {"choice": "once"}}})
        await wait_for(lambda: "unknown" in caplog.text)
        await ws.send_json(
            {"type": "answer", "ask_id": result.message_id, "answers": {"q1": {"choice": "always"}}}
        )
        await wait_for(lambda: "refused answer" in caplog.text)
        assert "always" not in caplog.text
        assert APPROVAL_RESOLVED == []
    await ws.send_json({"type": "answer", "ask_id": result.message_id, "answers": {"q1": {"choice": "once"}}})
    await wait_for(lambda: APPROVAL_RESOLVED)
    assert APPROVAL_RESOLVED == [(prompt.session_key, "once", prompt.request_id)]


@pytest.mark.parametrize("answered", [False, True])
async def test_exec_ask_settle_ends_only_open_ask(client, adapter, answered):
    ws = await ready(client, accepts=["ask", "ask_end"])
    prompt = approval_prompt()
    result = await adapter._send_exec_approval_prompt(prompt)
    assert result.success
    await recv(ws)
    if answered:
        await ws.send_json(
            {"type": "answer", "ask_id": result.message_id, "answers": {"q1": {"choice": "deny"}}}
        )
        await wait_for(lambda: APPROVAL_RESOLVED)
    await asyncio.to_thread(APPROVAL_OBSERVERS[prompt.session_key, prompt.request_id], "timeout")
    if answered:
        with pytest.raises(TimeoutError):
            await asyncio.wait_for(ws.receive_json(), 0.05)
    else:
        assert await recv(ws) == {"type": "ask_end", "ask_id": result.message_id}


@pytest.mark.parametrize("reconnect", ["capable", "expired", "incapable"])
async def test_exec_ask_away_replay(client, adapter, reconnect, monkeypatch):
    ws = await ready(client, accepts=["ask"])
    await ws.close()
    await wait_for(lambda: not state.is_connected(CHAT))
    result = await adapter._send_exec_approval_prompt(approval_prompt())
    assert result.success
    if reconnect == "expired":
        now = time.time()
        monkeypatch.setattr("yui.src.transport.adapter.time.time", lambda: now + 301)
    ws = await ready(client, accepts=[] if reconnect == "incapable" else ["ask"])
    if reconnect == "capable":
        assert (await recv(ws))["ask"]["ask_id"] == result.message_id
    else:
        with pytest.raises(TimeoutError):
            await asyncio.wait_for(ws.receive_json(), 0.05)
        if reconnect == "incapable":
            ws = await ready(client, accepts=["ask"])
            assert (await recv(ws))["ask"]["ask_id"] == result.message_id


async def test_exec_ask_settle_requires_ask_end_acceptance(client, adapter):
    ws = await ready(client, accepts=["ask"])
    prompt = approval_prompt()
    result = await adapter._send_exec_approval_prompt(prompt)
    assert result.success
    await recv(ws)
    await asyncio.to_thread(APPROVAL_OBSERVERS[prompt.session_key, prompt.request_id], "timeout")
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(ws.receive_json(), 0.05)
    assert adapter._asks.get(CHAT, result.message_id) is None


async def test_exec_ask_requires_request_id(client, adapter):
    ws = await ready(client, accepts=["ask"])
    prompt = approval_prompt()
    prompt.request_id = None
    result = await adapter._send_exec_approval_prompt(prompt)
    assert not result.success
    assert result.error == "exec approval has no request id"
    assert APPROVAL_OBSERVERS == {}
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(ws.receive_json(), 0.05)


async def clarify(adapter, question="Pick?", choices=None, multi=False):
    CLARIFY.entries["clarify-1"] = SimpleNamespace(choices=choices, multi_select=multi, session_key="session")
    return await adapter.send_clarify(CHAT, question, choices, "clarify-1", "session")


async def test_clarify_frame(client, adapter):
    ws = await ready(client, accepts=["ask"])
    before = time.time() * 1000
    result = await clarify(adapter, choices=["A", "B", "C"])
    assert result.success
    assert result.message_id == "clarify-1"
    frame = await recv(ws)
    assert frame["ask"] == {
        "ask_id": "clarify-1",
        "questions": [
            {
                "id": "q1",
                "prompt": "Pick?",
                "text": True,
                "choices": [{"id": str(i), "label": c} for i, c in enumerate(["A", "B", "C"], 1)],
            }
        ],
    }
    assert before + 3600000 <= frame["expires_at"] <= time.time() * 1000 + 3600000
    await clarify(adapter)
    assert (await recv(ws))["ask"] == {
        "ask_id": "clarify-1",
        "questions": [{"id": "q1", "prompt": "Pick?", "text": True}],
    }


async def test_clarify_long_label(client, adapter):
    ws = await ready(client, accepts=["ask"])
    label = "😀" * 70
    await clarify(adapter, choices=[label, "B"])
    q = (await recv(ws))["ask"]["questions"][0]
    assert q["choices"][0]["label"] == "😀" * 63 + "…"
    assert q["prompt"] == f"Pick?\n\n1. {label}\n2. B"


async def test_clarify_unlimited_replay(client, adapter, monkeypatch):
    ws = await ready(client, accepts=["ask"])
    CLARIFY.timeout = 0
    await clarify(adapter)
    frame = await recv(ws)
    assert "expires_at" not in frame
    await ws.close()
    await wait_for(lambda: not state.is_connected(CHAT))
    now = time.time()
    monkeypatch.setattr("yui.src.transport.adapter.time.time", lambda: now + 7200)
    ws = await ready(client, accepts=["ask"])
    assert await recv(ws) == frame


@pytest.mark.parametrize("multi", [False, True])
async def test_clarify_choice(client, adapter, multi):
    ws = await ready(client, accepts=["ask"])
    await clarify(adapter, choices=["α", "B"], multi=multi)
    q = (await recv(ws))["ask"]["questions"][0]
    assert "placeholder" not in q
    assert q["prompt"] == "Pick?"
    assert q.get("multiple") is (True if multi else None)
    await adapter._on_frame(
        CHAT,
        {
            "type": "answer",
            "ask_id": "clarify-1",
            "answers": {"q1": {"choices": ["1"]} if multi else {"choice": "1"}},
        },
    )
    assert CLARIFY.calls == [("resolve", "clarify-1", '["α"]' if multi else "α")]


async def test_clarify_text(client, adapter):
    ws = await ready(client, accepts=["ask"])
    await clarify(adapter, choices=["A", "B", "C"])
    await recv(ws)
    await adapter._on_frame(
        CHAT, {"type": "answer", "ask_id": "clarify-1", "answers": {"q1": {"text": "why"}}}
    )
    assert CLARIFY.calls == [("mark", "clarify-1"), ("attempt", "clarify-1", "why")]


async def test_clarify_choice_and_text(client, adapter):
    ws = await ready(client, accepts=["ask"])
    await clarify(adapter, choices=["A (Recommended)", "B"])
    await recv(ws)
    await adapter._on_frame(
        CHAT, {"type": "answer", "ask_id": "clarify-1", "answers": {"q1": {"choice": "1", "text": "why"}}}
    )
    assert CLARIFY.calls == [("resolve", "clarify-1", "A\nwhy")]


async def test_clarify_refused_answers_stay_open(client, adapter):
    ws = await ready(client, accepts=["ask"])
    result = await adapter._send_exec_approval_prompt(approval_prompt())
    await recv(ws)
    await adapter._on_frame(
        CHAT,
        {"type": "answer", "ask_id": result.message_id, "answers": {"q1": {"choice": "once", "text": "why"}}},
    )
    assert APPROVAL_RESOLVED == []
    assert adapter._asks.get(CHAT, result.message_id) is not None
    await clarify(adapter, choices=["A"])
    await recv(ws)
    await adapter._on_frame(
        CHAT, {"type": "answer", "ask_id": "clarify-1", "answers": {"q1": {"choice": "2"}}}
    )
    assert CLARIFY.calls == []
    assert adapter._asks.get(CHAT, "clarify-1") is not None


@pytest.mark.parametrize("answered", [False, True])
async def test_clarify_retire(client, adapter, answered):
    ws = await ready(client, accepts=["ask", "ask_end"])
    await clarify(adapter, choices=["A"])
    await recv(ws)
    if answered:
        await adapter._on_frame(
            CHAT, {"type": "answer", "ask_id": "clarify-1", "answers": {"q1": {"choice": "1"}}}
        )
    await adapter.retire_clarify_card("clarify-1", "expired")
    assert adapter._asks.get(CHAT, "clarify-1") is None
    if answered:
        with pytest.raises(TimeoutError):
            await asyncio.wait_for(ws.receive_json(), 0.05)
    else:
        assert await recv(ws) == {"type": "ask_end", "ask_id": "clarify-1"}


async def test_clarify_requires_acceptance(client, adapter):
    ws = await ready(client)
    result = await clarify(adapter)
    assert not result.success
    assert result.error == "client does not accept ask"
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(ws.receive_json(), 0.05)


@pytest.mark.parametrize(
    "multi,prompt",
    [
        (False, "Pick?\n\n1. A\n2. B\n3. C\n4. D\n5. E\n6. F\n7. G"),
        (True, "Pick?\n\n1. A\n2. B\n3. C\n4. D\n5. E\n6. F\n7. G\n\ngateway.clarify.hint_multi"),
    ],
)
async def test_clarify_seven_choices(client, adapter, multi, prompt):
    ws = await ready(client, accepts=["ask"])
    choices = list("ABCDEFG")
    await clarify(adapter, choices=choices, multi=multi)
    q = (await recv(ws))["ask"]["questions"][0]
    assert "choices" not in q
    assert "multiple" not in q
    assert q["text"] is True
    assert q["prompt"] == prompt


@pytest.mark.parametrize("source", ["clarify", "exec"])
async def test_ask_oversize(client, adapter, source):
    ws = await ready(client, accepts=["ask"])
    if source == "clarify":
        result = await clarify(adapter, question="x" * MAX_FRAME_BYTES)
    else:
        prompt = approval_prompt()
        prompt.text = "x" * MAX_FRAME_BYTES
        result = await adapter._send_exec_approval_prompt(prompt)
    assert not result.success
    assert result.error == "ask too large"
    assert adapter._asks.pending(CHAT, time.time() * 1000) == []
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(ws.receive_json(), 0.05)


COMMANDS = [
    {"name": "status", "description": "status description", "args": ""},
    {"name": "model", "description": "model description", "args": "[model|reset]"},
    {"name": "undo", "description": "undo description", "args": ""},
]
COMMAND = {"type": "command", "id": "c1", "name": "status", "args": ""}


@pytest.mark.parametrize("accepts", [[], ["command_reply"]])
async def test_backend_commands_ready(client, accepts):
    ws = await hello(client, accepts=accepts)
    frame = await recv(ws)
    assert frame.get("commands") == (COMMANDS if accepts else None)


async def test_backend_command_event(client, adapter):
    await ready(client, accepts=["command_reply"])
    await adapter._on_frame(CHAT, {**COMMAND, "name": "model", "args": "gpt-5"})
    assert len(adapter.dispatched) == 1
    event = adapter.dispatched[0]
    assert event.text == "/model gpt-5"
    assert event.allow_gateway_control is True
    assert event.message_id == "c1"
    assert event.source == adapter._source(CHAT)


async def test_backend_command_background_completion(client, adapter):
    ws = await ready(client, accepts=["command_reply"])
    state.set_muted(CHAT, True)
    state.append_cue(CHAT, {"motion_id": "idle"}, "")
    await adapter._on_frame(CHAT, COMMAND)
    assert len(adapter.dispatched) == 1
    event = adapter.dispatched[0]
    await adapter.on_processing_start(event)
    assert state.open_turns(CHAT) == []
    await adapter.send(CHAT, "First", reply_to="c1", metadata={"notify": True})
    await adapter.send(CHAT, "Second", reply_to="c1", metadata={"notify": True})
    assert state.is_muted(CHAT)
    assert len(state.cues(CHAT)) == 1
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(ws.receive_json(), 0.05)
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    assert await recv(ws) == {"type": "command_reply", "id": "c1", "text": "First\n\nSecond"}
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(ws.receive_json(), 0.05)


@pytest.mark.parametrize("text", ["Inline reply", ""])
async def test_backend_command_inline_reply(client, adapter, monkeypatch, text):
    ws = await ready(client, accepts=["command_reply"])

    async def inline(event):
        if text:
            await adapter.send(CHAT, text, reply_to=event.message_id, metadata={"notify": True})

    monkeypatch.setattr(adapter, "handle_message", inline)
    await adapter._on_frame(CHAT, COMMAND)
    assert await recv(ws) == {"type": "command_reply", "id": "c1", "text": text}


async def test_backend_command_failure(client, adapter):
    ws = await ready(client, accepts=["command_reply", "error"])
    await adapter._on_frame(CHAT, COMMAND)
    assert len(adapter.dispatched) == 1
    event = adapter.dispatched[0]
    await adapter.on_processing_start(event)
    await adapter.send(CHAT, "Partial", reply_to="c1")
    await adapter.on_processing_complete(event, ProcessingOutcome.FAILURE)
    frame = await recv(ws)
    assert frame["type"] == "command_reply"
    assert frame["text"].startswith("Partial\n\n")
    assert "failed" in frame["text"].lower()
    await adapter._notify_turn_error(event, RuntimeError("boom"))
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(ws.receive_json(), 0.05)


async def test_backend_command_unlisted(client, adapter):
    ws = await ready(client, accepts=["command_reply"])
    await adapter._on_frame(CHAT, {**COMMAND, "name": "new"})
    frame = await recv(ws)
    assert frame["type"] == "command_reply"
    assert frame["id"] == "c1"
    assert frame["text"]
    assert adapter.dispatched == []


async def command_confirmation(client, adapter):
    ws = await ready(client, accepts=["command_reply", "ask", "ask_end"])
    await adapter._on_frame(CHAT, {**COMMAND, "name": "undo"})
    assert len(adapter.dispatched) == 1
    event = adapter.dispatched[0]
    await adapter.on_processing_start(event)
    session = adapter._event_session_key(event)
    SLASH_CONFIRM.register(session, "confirm-1", "undo")
    before = time.time() * 1000
    message = (
        "⚠️ **Confirm /undo**\n\nDiscard turn?\n\n_Text fallback: reply `/approve`, `/always`, or `/cancel`._"
    )
    result = await adapter.send_slash_confirm(CHAT, "/undo", message, session, "confirm-1")
    assert result.success
    ask = await recv(ws)
    assert ask["ask"] == {
        "ask_id": result.message_id,
        "questions": [
            {
                "id": "q1",
                "prompt": "⚠️ **Confirm /undo**\n\nDiscard turn?",
                "choices": [
                    {"id": "once", "label": "Approve once", "tone": "primary"},
                    {"id": "always", "label": "Always approve"},
                    {"id": "cancel", "label": "Cancel", "tone": "danger"},
                ],
                "text": False,
            }
        ],
    }
    assert before + 300000 <= ask["expires_at"] <= time.time() * 1000 + 300000
    await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(ws.receive_json(), 0.05)
    return ws, session, result.message_id


async def test_backend_command_confirmation_answer(client, adapter, monkeypatch):
    from tools import slash_confirm

    async def resolve(session, confirm_id, choice):
        SLASH_CONFIRM.resolved.append((session, confirm_id, choice))
        return "Undone."

    monkeypatch.setattr(slash_confirm, "resolve", resolve)
    ws, session, ask_id = await command_confirmation(client, adapter)
    await adapter._on_frame(CHAT, {"type": "answer", "ask_id": ask_id, "answers": {"q1": {"choice": "once"}}})
    assert await recv(ws) == {"type": "command_reply", "id": "c1", "text": "Undone."}
    assert SLASH_CONFIRM.resolved == [(session, "confirm-1", "once")]


async def test_backend_command_confirmation_expiry(client, adapter, monkeypatch):
    from tools import slash_confirm

    timers = []
    loop = asyncio.get_running_loop()
    call_later = loop.call_later

    def capture(delay, callback, *args, **kwargs):
        if delay == slash_confirm.DEFAULT_TIMEOUT_SECONDS:
            timers.append((callback, args))
        return call_later(delay, callback, *args, **kwargs)

    monkeypatch.setattr(loop, "call_later", capture)
    ws, session, ask_id = await command_confirmation(client, adapter)
    assert len(timers) == 1
    callback, args = timers[0]
    callback(*args)
    assert await recv(ws) == {"type": "ask_end", "ask_id": ask_id}
    frame = await recv(ws)
    assert frame["type"] == "command_reply"
    assert "not run" in frame["text"].lower()
    assert SLASH_CONFIRM.get_pending(session) is None
    assert SLASH_CONFIRM.resolved == []


async def test_backend_command_reply_cut(client, adapter, monkeypatch):
    ws = await ready(client, accepts=["command_reply"])

    async def inline(event):
        await adapter.send(CHAT, '"\n😀' * MAX_FRAME_BYTES, reply_to=event.message_id)

    monkeypatch.setattr(adapter, "handle_message", inline)
    await adapter._on_frame(CHAT, COMMAND)
    raw = (await recv_raw(ws)).data
    assert len(raw.encode("utf-8")) <= MAX_FRAME_BYTES
    frame = json.loads(raw)
    assert frame["type"] == "command_reply"
    assert frame["text"].endswith("…")


@pytest.mark.parametrize("ended", ["dropped", "finished"])
async def test_backend_command_late_output_is_not_rendered(client, adapter, monkeypatch, ended):
    from unittest.mock import AsyncMock

    ws = await ready(client, accepts=["command_reply"])
    await adapter._on_frame(CHAT, COMMAND)
    event = adapter.dispatched[-1]
    if ended == "dropped":
        await ws.close()
        await wait_for(lambda: not state.is_connected(CHAT))
        ws = await ready(client, accepts=["command_reply"])
    else:
        await adapter.on_processing_complete(event, ProcessingOutcome.SUCCESS)
        assert await recv(ws) == {"type": "command_reply", "id": "c1", "text": ""}
    deliver = AsyncMock()
    monkeypatch.setattr(adapter, "_deliver", deliver)
    result = await adapter.send(CHAT, "Late command output", reply_to="c1", metadata={"notify": True})
    assert result.success
    deliver.assert_not_awaited()
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(ws.receive_json(), 0.05)


@pytest.mark.parametrize(
    "picks,text,expected",
    [
        (["1", "2"], "why", '["α (Recommended)", "B", "why"]'),
        (["2"], None, '["B"]'),
        (["2", "1"], None, '["α (Recommended)", "B"]'),
    ],
)
async def test_clarify_multiple_answer(client, adapter, picks, text, expected):
    ws = await ready(client, accepts=["ask"])
    await clarify(adapter, choices=["α (Recommended)", "B"], multi=True)
    assert (await recv(ws))["ask"]["questions"][0]["prompt"] == "Pick?"
    await adapter._on_frame(
        CHAT,
        {"type": "answer", "ask_id": "clarify-1", "answers": {"q1": {"choices": picks, "text": text}}},
    )
    assert CLARIFY.calls == [("resolve", "clarify-1", expected)]


@pytest.mark.parametrize(
    "fields",
    [
        {"choice": "1"},
        {"choices": []},
        {"choices": ["1", "1"]},
        {"choices": ["3"]},
    ],
)
async def test_clarify_invalid_multiple_answer(client, adapter, fields):
    ws = await ready(client, accepts=["ask"])
    await clarify(adapter, choices=["A", "B"], multi=True)
    await recv(ws)
    await adapter._on_frame(
        CHAT, {"type": "answer", "ask_id": "clarify-1", "answers": {"q1": {"text": "why", **fields}}}
    )
    assert CLARIFY.calls == []
    assert adapter._asks.get(CHAT, "clarify-1") is not None


async def test_multi_question_ask_accepts_complete_answers(client, adapter):
    await ready(client, accepts=["ask"])
    resolved = []
    adapter._asks.open(
        CHAT,
        "multi-1",
        {
            "title": "Deploy",
            "questions": [
                {
                    "id": "target",
                    "prompt": "Target?",
                    "choices": [{"id": "staging", "label": "Staging"}, {"id": "prod", "label": "Prod"}],
                    "text": False,
                },
                {
                    "id": "checks",
                    "prompt": "Checks?",
                    "choices": [{"id": "unit", "label": "Unit"}, {"id": "smoke", "label": "Smoke"}],
                    "multiple": True,
                    "text": True,
                },
            ],
        },
        None,
        lambda answers: resolved.append(answers),
    )
    payload = {
        "target": {"choice": "staging"},
        "checks": {"choices": ["unit", "smoke"], "text": "fast"},
    }
    await adapter._on_frame(CHAT, {"type": "answer", "ask_id": "multi-1", "answers": payload})
    assert resolved == [payload]
    assert adapter._asks.get(CHAT, "multi-1") is None


@pytest.mark.parametrize(
    "answers",
    [
        {"target": {"choice": "staging"}},
        {"target": {"choice": "staging"}, "checks": {"choices": ["unit"]}, "extra": {"text": "x"}},
        {"target": {"choice": "staging"}, "checks": {"choices": ["unknown"]}},
        [{"choice": "staging"}],
    ],
)
async def test_multi_question_ask_rejects_invalid_answers(client, adapter, answers):
    await ready(client, accepts=["ask"])
    resolved = []
    adapter._asks.open(
        CHAT,
        "multi-1",
        {
            "questions": [
                {
                    "id": "target",
                    "prompt": "Target?",
                    "choices": [{"id": "staging", "label": "Staging"}],
                    "text": False,
                },
                {
                    "id": "checks",
                    "prompt": "Checks?",
                    "choices": [{"id": "unit", "label": "Unit"}],
                    "multiple": True,
                    "text": True,
                },
            ],
        },
        None,
        lambda ans: resolved.append(ans),
    )
    await adapter._on_frame(CHAT, {"type": "answer", "ask_id": "multi-1", "answers": answers})
    assert resolved == []
    assert adapter._asks.get(CHAT, "multi-1") is not None
