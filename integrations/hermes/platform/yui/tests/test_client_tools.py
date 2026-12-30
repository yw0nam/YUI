"""The client-declared tools: registration from ``hello.tools``, the blocking handler, the failures."""

from __future__ import annotations

import asyncio
import contextlib
import json
from types import SimpleNamespace

import pytest
from gateway_stub import STUB_ENV
from yui.src.express import tools
from yui.src.express.gate import Vocabulary
from yui.src.tools import handler, pending, registry
from yui.src.transport.adapter import YuiAdapter
from yui.src.turns import background, state

CHAT = "yui-3f9a2c1d"


class FakeConfig:
    def __init__(self, **extra):
        self.extra = extra


@pytest.fixture(autouse=True)
def clean():
    state.set_connected(CHAT, True)
    background.clear()
    yield
    handler.set_sink(None)
    background.clear()
    pending._calls.clear()
    pending._locks.clear()
    state.set_connected(CHAT, False)
    state.close_turns(CHAT)
    STUB_ENV.pop("HERMES_SESSION_CHAT_ID", None)


def made_adapter(monkeypatch, sends: list[dict] | None = None, *, answers: bool = True) -> YuiAdapter:
    """An adapter on this loop whose frame writes are recorded instead of put on a socket."""
    made = YuiAdapter(FakeConfig(key="k"))
    made._loop = asyncio.get_running_loop()

    async def fake_send(chat_id: str, frame: dict) -> bool:
        if sends is not None:
            sends.append(frame)
        if answers and chat_id == CHAT and frame.get("type") == "tool_call":
            pending.resolve(chat_id, str(frame["id"]), "ok")
        return True

    monkeypatch.setattr(made, "_send_frame", fake_send)
    return made


def address_tool(*names: str) -> dict:
    return {
        "type": "function",
        "function": {
            "name": "address_character",
            "description": "Speak to another character",
            "parameters": {
                "type": "object",
                "properties": {"to": {"type": "string", "enum": list(names)}},
                "required": ["to"],
            },
        },
    }


def test_a_tool_whose_schema_differs_per_chat_is_registered_again_with_the_chats_own(monkeypatch):
    """Hermes keeps one schema per name: each chat's turn start declares its own enum again."""
    enums: list[list[str]] = []

    class Ctx:
        def register_tool(self, **kwargs):
            enums.append(kwargs["schema"]["parameters"]["properties"]["to"]["enum"])

    monkeypatch.setattr(registry, "_ctx", Ctx())
    monkeypatch.setattr(registry, "_declared", {})
    monkeypatch.setattr(state, "_client_tools", {})

    state.set_client_tools("yui-perlica", [address_tool("natsume")])
    state.set_client_tools("yui-natsume", [address_tool("perlica")])
    registry.declare(state.client_tools("yui-perlica"), "yui-perlica")
    registry.declare(state.client_tools("yui-natsume"), "yui-natsume")
    registry.declare(state.client_tools("yui-natsume"), "yui-natsume")
    registry.declare(state.client_tools("yui-perlica"), "yui-perlica")

    assert enums == [["natsume"], ["perlica"], ["perlica"], ["natsume"]]
    assert state.client_tools("yui-nobody") == []


def test_a_client_tool_is_offered_on_the_yui_platform_only(monkeypatch):
    platforms: list[tuple[str, ...]] = []

    class Ctx:
        def register_tool(self, **kwargs):
            platforms.append(kwargs.get("default_platforms"))

    monkeypatch.setattr(registry, "_ctx", Ctx())
    monkeypatch.setattr(registry, "_declared", {})
    monkeypatch.setattr(state, "_client_tools", {})

    registry.declare([address_tool("natsume")], "yui-perlica")

    assert platforms == [("yui",)]


@pytest.mark.parametrize(
    ("module", "declare", "name"),
    [
        (tools, lambda: tools.declare(Vocabulary()), "generate_express"),
        (registry, lambda: registry.declare([address_tool("natsume")]), "address_character"),
    ],
)
def test_a_tool_declared_again_leaves_no_earlier_registration_in_hermes(monkeypatch, module, declare, name):
    """Hermes keeps an entry it replaces for as long as the entry that replaced it."""
    live: list[object] = []
    found_at_register: list[int] = []

    class Ctx:
        def register_tool(self, **kwargs):
            found_at_register.append(len(live))
            handle = SimpleNamespace(name=kwargs["name"], dispose=lambda: live.remove(handle))
            live.append(handle)
            return handle

    monkeypatch.setattr(module, "_ctx", Ctx())

    for _ in range(3):
        declare()

    assert found_at_register == [0, 0, 0]
    assert [handle.name for handle in live] == [name]


async def test_the_handler_sends_one_tool_call_and_returns_the_result(monkeypatch):
    sends: list[dict] = []
    made = made_adapter(monkeypatch, sends)
    handler.set_sink(made)
    state.open_turn(CHAT, "t1")
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT

    result = await asyncio.to_thread(handler.handle("body_action"), {"action": "stand"})

    assert result == "ok"
    assert [json.dumps(frame, sort_keys=True) for frame in sends] == [
        json.dumps(
            {
                "type": "tool_call",
                "id": sends[0]["id"],
                "turn_id": "t1",
                "name": "body_action",
                "arguments": {"action": "stand"},
            },
            sort_keys=True,
        )
    ]
    assert sends[0]["turn_id"] == "t1"


async def test_the_handler_names_the_active_background_turn_when_no_client_turn_is_open(monkeypatch):
    sends: list[dict] = []
    made = made_adapter(monkeypatch, sends)
    handler.set_sink(made)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    background.start_or_get(("s", "t"), CHAT, lambda: "hermes-9", now=10.0)

    result = await asyncio.to_thread(handler.handle("body_action"), {"action": "stand"})

    assert result == "ok"
    assert sends[0]["turn_id"] == "hermes-9"


async def test_the_handler_answers_disconnected_with_no_ready_socket(monkeypatch):
    made = made_adapter(monkeypatch)
    handler.set_sink(made)
    state.set_connected(CHAT, False)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT

    result = await asyncio.to_thread(handler.handle("yui_run"), {"code": "return 1"})

    assert result == "error: client disconnected"


async def test_a_wait_that_passes_answers_no_reply(monkeypatch):
    made = made_adapter(monkeypatch, answers=False)
    handler.set_sink(made)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    monkeypatch.setitem(handler.WAITS_S, "yui_run", 1.0)

    result = await asyncio.to_thread(handler.handle("yui_run"), {"code": "return 1"})

    assert result == "error: no reply from the client within 1 s"
    assert pending._calls.get(CHAT) is None


async def test_a_stop_fails_the_named_turns_calls(monkeypatch):
    made = made_adapter(monkeypatch, answers=False)
    handler.set_sink(made)
    state.open_turn(CHAT, "t1")
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT

    task = asyncio.create_task(asyncio.to_thread(handler.handle("body_action"), {"action": "stand"}))
    await asyncio.sleep(0.05)
    await made._on_stop(CHAT, {"type": "stop", "turn_ids": ["t1"]})

    assert await asyncio.wait_for(task, 2.0) == "error: turn stopped"


async def test_a_stop_fails_a_call_still_waiting_on_the_chat_lock_and_it_never_sends(monkeypatch):
    sends: list[dict] = []
    made = made_adapter(monkeypatch, sends, answers=False)
    handler.set_sink(made)
    state.open_turn(CHAT, "t1")
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT

    first = asyncio.create_task(asyncio.to_thread(handler.handle("body_action"), {"action": "stand"}))
    await asyncio.sleep(0.05)
    second = asyncio.create_task(asyncio.to_thread(handler.handle("yui_run"), {"code": "return 1"}))
    await asyncio.sleep(0.05)
    assert [frame["name"] for frame in sends] == ["body_action"]

    await made._on_stop(CHAT, {"type": "stop", "turn_ids": ["t1"]})

    assert await asyncio.wait_for(first, 2.0) == "error: turn stopped"
    assert await asyncio.wait_for(second, 2.0) == "error: turn stopped"
    assert [frame["name"] for frame in sends] == ["body_action"]
    assert pending._calls.get(CHAT) is None


async def test_a_reset_fails_every_pending_call_of_the_chat(monkeypatch):
    made = made_adapter(monkeypatch, answers=False)
    handler.set_sink(made)
    state.open_turn(CHAT, "t1")
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT

    task = asyncio.create_task(asyncio.to_thread(handler.handle("body_action"), {"action": "stand"}))
    await asyncio.sleep(0.05)
    await made._on_reset(CHAT)

    assert await asyncio.wait_for(asyncio.shield(task), 2.0) == "error: turn stopped"


async def test_a_reset_fails_the_call_the_old_turn_places_before_the_gateway_ends_it(monkeypatch):
    made = made_adapter(monkeypatch, answers=False)
    handler.set_sink(made)
    state.open_turn(CHAT, "t1")
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT

    async def interrupts(event):
        await asyncio.sleep(0.2)

    monkeypatch.setattr(made, "handle_message", interrupts)

    def batch():
        return [handler.handle("body_action")({"action": "stand"}) for _ in range(2)]

    task = asyncio.create_task(asyncio.to_thread(batch))
    await asyncio.sleep(0.05)
    await made._on_reset(CHAT)

    assert await asyncio.wait_for(asyncio.shield(task), 2.0) == ["error: turn stopped"] * 2


async def test_a_close_fails_every_pending_call_of_the_chat(monkeypatch):
    made = made_adapter(monkeypatch, answers=False)
    handler.set_sink(made)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    ws = SimpleNamespace(closed=False)

    task = asyncio.create_task(asyncio.to_thread(handler.handle("yui_run"), {"code": "return 1"}))
    await asyncio.sleep(0.05)
    made._sockets[CHAT] = ws
    made._forget(CHAT, ws)

    assert await asyncio.wait_for(task, 2.0) == "error: client disconnected"


async def test_a_replacement_fails_the_replaced_sockets_pending_calls(monkeypatch):
    made = made_adapter(monkeypatch, answers=False)
    handler.set_sink(made)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    old_ws = SimpleNamespace(closed=False)
    made._sockets[CHAT] = old_ws

    task = asyncio.create_task(asyncio.to_thread(handler.handle("yui_run"), {"code": "return 1"}))
    await asyncio.sleep(0.05)
    new_ws = SimpleNamespace(closed=False, sent=[], send_str=None)

    async def record(text: str) -> None:
        new_ws.sent.append(text)  # type: ignore[attr-defined]

    new_ws.send_str = record
    with contextlib.suppress(Exception):
        await made._greet(new_ws, {"type": "hello", "key": "k", "chat_id": CHAT})

    assert await asyncio.wait_for(task, 2.0) == "error: client disconnected"


async def test_a_result_for_an_unknown_call_is_ignored(monkeypatch):
    made = made_adapter(monkeypatch)
    future = pending.register(CHAT, "c1", "t1")

    await made._on_frame(CHAT, {"type": "tool_result", "id": "other", "result": "x"})
    await made._on_frame(CHAT, {"type": "tool_result", "result": "x"})

    assert future.done() is False

    await made._on_frame(CHAT, {"type": "tool_result", "id": "c1", "result": "{}"})
    assert future.result(timeout=1) == "{}"


async def test_a_tool_call_write_that_times_out_never_goes_out_later(monkeypatch):
    made = YuiAdapter(FakeConfig(key="k"))
    made._loop = asyncio.get_running_loop()
    gate = asyncio.Event()
    wrote: list[dict] = []

    async def slow_send(chat_id: str, frame: dict) -> bool:
        await gate.wait()
        wrote.append(frame)
        return True

    monkeypatch.setattr(made, "_send_frame", slow_send)
    monkeypatch.setattr("yui.src.transport.adapter.TOOL_SEND_WAIT_S", 0.1)

    sent = await asyncio.to_thread(made.send_tool_call, CHAT, {"type": "tool_call"})
    gate.set()
    await asyncio.sleep(0.05)

    assert sent is False
    assert wrote == []


async def test_a_call_that_waited_on_the_lock_does_not_send_after_the_client_is_gone():
    sends: list[dict] = []

    class Sink:
        def send_tool_call(self, chat_id: str, frame: dict) -> bool:
            sends.append(frame)
            return True

    handler.set_sink(Sink())
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT
    lock = pending.chat_lock(CHAT)
    lock.acquire()

    task = asyncio.create_task(asyncio.to_thread(handler.handle("yui_run"), {"code": "return 1"}))
    await asyncio.sleep(0.05)
    state.set_connected(CHAT, False)
    lock.release()

    assert await asyncio.wait_for(task, 2.0) == "error: client disconnected"
    assert sends == []


@pytest.mark.parametrize("images", [None, [], ["data:image/jpeg;base64,YQ==", "data:image/png;base64,Yg=="]])
async def test_screen_tool_result_images_reach_the_handler_inline(monkeypatch, images):
    made = made_adapter(monkeypatch, answers=False)
    handler.set_sink(made)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT

    async def answer(chat_id, frame):
        result = {
            "type": "tool_result",
            "id": frame["id"],
            "turn_id": frame["turn_id"],
            "result": "screenshot of display 1",
        }
        if images is not None:
            result["images"] = images
        await made._on_frame(chat_id, result)
        return True

    monkeypatch.setattr(made, "_send_frame", answer)
    result = await asyncio.to_thread(handler.handle("yui_run"), {"code": "return 1"})
    expected = (
        {
            "_multimodal": True,
            "content": [
                {"type": "text", "text": "screenshot of display 1"},
                *[{"type": "image_url", "image_url": {"url": url}} for url in images],
            ],
        }
        if images
        else "screenshot of display 1"
    )
    assert result == expected


@pytest.mark.parametrize("raw, text", [(42, "42"), (None, ""), ({"a": 1}, "{'a': 1}")])
async def test_a_non_string_result_reaches_the_model_as_text(monkeypatch, raw, text):
    made = made_adapter(monkeypatch, answers=False)
    handler.set_sink(made)
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = CHAT

    async def answer(chat_id, frame):
        await made._on_frame(
            chat_id,
            {
                "type": "tool_result",
                "id": frame["id"],
                "turn_id": frame["turn_id"],
                "result": raw,
                "images": ["data:image/jpeg;base64,YQ=="],
            },
        )
        return True

    monkeypatch.setattr(made, "_send_frame", answer)
    result = await asyncio.to_thread(handler.handle("yui_run"), {"code": "return 1"})
    assert result["content"][0] == {"type": "text", "text": text}


@pytest.mark.parametrize(
    ("name", "client_wait_s"),
    [
        ("yui_run", 121.0),
        ("body_action", 15.0),
        ("yui_look_screen", 75.0),
        ("show_artifact", 15.0),
        ("yui_read_file", 70.0),
        ("yui_search_files", 70.0),
        ("yui_write_file", 70.0),
        ("yui_edit_file", 70.0),
        ("yui_exec", 130.0),
        ("set_mood", 2.0),
    ],
)
def test_the_wait_outlasts_the_clients_own_wait(name: str, client_wait_s: float):
    assert handler.WAITS_S.get(name, 0.0) > client_wait_s
