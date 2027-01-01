"""YUI platform adapter — one WebSocket per client, turns in and renders out.

The client opens ``/ws``, says ``hello`` with its key and the vocabulary it can render, and keeps
the socket open. Turns arrive on it; the agent's answer leaves on it one finished sentence at a time
as it is written, and the reply that closes it as ordered segments, the ``generate_express`` cues of
that turn already placed on the sentences they belong before. Because the socket stays open, a
report the agent produces on its own leaves the same way.
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import contextlib
import dataclasses
import hmac
import itertools
import json
import logging
import os
import re
import sys
import time
from pathlib import Path
from typing import Any
from uuid import uuid4

from aiohttp import WSMsgType, web
from gateway.config import Platform
from gateway.platforms._shared import get_scoped_secret
from gateway.platforms.base import BasePlatformAdapter, ExecApprovalPrompt, SendResult
from gateway.platforms.base_exec_approval import approval_timeout_seconds
from gateway.platforms.event import MessageEvent, MessageType, ProcessingOutcome
from tools.approval import observe_gateway_settle
from tools.clarify_gateway import get_clarify_timeout

from ..activity import delegations, hooks, reasoning, reports, tool_status, usage
from ..asks.asks import Ask, Asks
from ..asks.clarify import clarify_ask
from ..asks.exec_approval import exec_approval_ask
from ..commands.gateway import Commands
from ..express import tools
from ..express.gate import Vocabulary
from ..express.segments import build_segments, place_matched
from ..speech import speech
from ..tools import handler, pending, registry
from ..turns import background, state
from .frames import MAX_FRAME_BYTES, MAX_TURN_BYTES, encoded, fit_frame, inbound_frame_cap
from .playback import PlaybackNotices
from .turn_images import cache_turn_images

logger = logging.getLogger(__name__)

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8646
WS_PATH = "/ws"
SOURCE = "hermes"
# The plugin's release, the `version:` line of the manifest two folders above this one.
VERSION = re.search(
    r"^version: (.+)$", (Path(__file__).parents[2] / "plugin.yaml").read_text(encoding="utf-8"), re.MULTILINE
).group(1)

# The gateway marks its mid-turn sends; everything else it sends is reply text to speak.
INTERIM_MARKERS = ("expect_edits", "_interim_send")
# The gateway's own notices reach send() unmarked, so _send_with_retry stamps them on the way in.
NOTICE_MARKER = "_yui_gateway_notice"

CLOSE_UNAUTHORIZED = 4401
CLOSE_REPLACED = 4409

# A run the gateway starts on its own still names a turn; the client's ids are decimal digits only.
_TURN_IDS = itertools.count(1)
# How often the adapter loop looks for background runs that have gone idle.
BACKGROUND_SWEEP_S = 30.0
# One tool_call frame write; past it the client counts as gone.
TOOL_SEND_WAIT_S = 5.0
# Drive paths only: a UNC candidate would make os.path.isfile open an SMB session on Windows.
_WINDOWS_PATH_RE = re.compile(r"(?<!\S)[A-Za-z]:\\(?:(?!\s[A-Za-z]:\\)[^\r\n])*")


def _mint_turn_id() -> str:
    return f"hermes-{next(_TURN_IDS)}"


def _turn_end(turn_id: str, token_usage: dict[str, int] | None) -> dict:
    """The frame that closes a turn, with the usage of its last LLM call when there is one."""
    return {"type": "turn_end", "turn_id": turn_id, **({"usage": token_usage} if token_usage else {})}


def _fits(frame: dict, size: int) -> bool:
    """Check the inbound frame against its text or image limit."""
    cap = inbound_frame_cap(frame)
    if size <= cap:
        return True
    logger.warning("yui: dropped an oversize %s frame (%d bytes)", frame.get("type"), size)
    return False


def build_message_text(client_context: str, text: str) -> str:
    """The client_context block, then the utterance — the shape every YUI transport sends."""
    parts = [part for part in (client_context.strip(), text.strip()) if part]
    return "\n\n".join(parts)


# The Tauri webview origins and loopback http(s) on any port.
ALLOWED_ORIGIN = re.compile(
    r"^(?:tauri://localhost|https?://tauri\.localhost"
    r"|https?://(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?)$",
    re.IGNORECASE | re.ASCII,
)


def is_allowed_origin(headers) -> bool:
    """Whether this upgrade may open the socket: the Tauri webview, a loopback page, or no Origin."""
    if "Sec-WebSocket-Origin" in headers:
        return False
    origins = headers.getall("Origin", [])
    return not origins or (len(origins) == 1 and ALLOWED_ORIGIN.fullmatch(origins[0]) is not None)


def _message_id() -> str:
    return str(int(time.time() * 1000))


def _chat_of(event: MessageEvent) -> str:
    return str(getattr(getattr(event, "source", None), "chat_id", "") or "")


def _is_interim(meta: dict) -> bool:
    return any(meta.get(marker) for marker in INTERIM_MARKERS)


def _is_unspoken(meta: dict) -> bool:
    """A send the gateway marks as its own notice or as a mid-turn edit; neither is a reply."""
    return bool(meta.get(NOTICE_MARKER)) or _is_interim(meta)


def _failure_line(content: str, meta: dict) -> str:
    """The failure line the gateway sends bare, as one line; empty for a reply, a notice or an interim."""
    if meta.get("notify") or _is_unspoken(meta):
        return ""
    return " ".join(content.split())


def _strip_windows_local_files(text: str) -> str:
    """Remove existing Windows paths when the gateway's Unix-only cleaner misses them."""

    def replace(match: re.Match[str]) -> str:
        raw = match.group(0)
        # Try the longest cut first, but only at word ends: one stat per word, not per character.
        ends = [m.start() for m in re.finditer(r"\s", raw)] + [len(raw)]
        # ponytail: only the first 8 word ends are tried; a path with 8 or more spaces stays in the speech.
        for end in reversed(ends[:8]):
            candidate = raw[:end].rstrip(".,;:!?)]")
            if candidate and os.path.isfile(candidate):
                return raw[len(candidate) :]
        return raw

    cleaned = _WINDOWS_PATH_RE.sub(replace, text)
    return cleaned.strip() if cleaned != text else cleaned


class YuiAdapter(BasePlatformAdapter):
    """The client's socket, seen from the gateway side."""

    # The client renders finished sentences, so the gateway's edited partial messages have nowhere
    # to go and it skips its own streaming for this platform.
    SUPPORTS_MESSAGE_EDITING = False

    def __init__(self, config: Any, **_kwargs: Any) -> None:
        super().__init__(config=config, platform=Platform("yui"))
        extra = getattr(config, "extra", {}) or {}
        # The restart, startup and shutdown pings are the gateway talking about itself.
        if hasattr(config, "gateway_restart_notification"):
            config.gateway_restart_notification = False
            logger.info("yui: gateway restart notifications off for this platform")
        else:
            logger.warning("yui: config has no gateway_restart_notification; restart pings stay on")
        # Hermes routes its own notices through send_private_notice when this is set.
        config.extra = {**extra, "notice_delivery": "private"}
        self.host = str(extra.get("host") or DEFAULT_HOST)
        self.port = int(extra.get("port") or DEFAULT_PORT)
        self._key = str(extra.get("key") or get_scoped_secret("YUI_PLATFORM_KEY") or "")
        self._sockets: dict[str, web.WebSocketResponse] = {}
        # The frame types each chat's client last said it reads beyond the base set.
        self._accepts: dict[str, frozenset[str]] = {}
        self._loop: asyncio.AbstractEventLoop | None = None
        self._runner: web.AppRunner | None = None
        self._confirmations: set[asyncio.Task] = set()
        self._closings: set[asyncio.Task] = set()
        self._site: web.TCPSite | None = None
        self._reasoning = reasoning.Coalescer(self._send_reasoning)
        self._speaker = speech.Speaker(self._send_speech, self._as_sent)
        self._sends: set[asyncio.Task] = set()
        self._sweeper: asyncio.Task | None = None
        self._playback = PlaybackNotices()
        self._asks = Asks()
        self._commands = Commands(
            send_frame=self._send_frame,
            accepts=lambda chat_id, kind: kind in self._accepts.get(chat_id, ()),
            asks=self._asks,
            ask_fits=self._ask_fits,
            start_task=self._start_confirmation,
        )

    @property
    def name(self) -> str:
        return "YUI"

    @property
    def authorization_is_upstream(self) -> bool:
        """The key in the hello frame is the only way onto this socket."""
        return True

    def build_app(self) -> web.Application:
        """The client-facing routes; the runner binds this in connect()."""
        app = web.Application()
        app.router.add_get(WS_PATH, self._serve)
        return app

    async def connect(self, *, is_reconnect: bool = False) -> bool:
        if not self._key:
            logger.error("yui: refusing to serve without a key")
            self._set_fatal_error(
                "no_key", "YUI needs a key before serving: run hermes yui setup", retryable=False
            )
            return False
        self._loop = asyncio.get_running_loop()
        delegations.set_notifier(self.notify_delegations)
        hooks.set_reload_sink(self._after_reload)
        reasoning.set_sink(self.push_reasoning)
        speech.set_sink(self.push_speech)
        tool_status.set_sink(self.push_tool_status)
        tool_status.set_end_sink(self.push_session_end)
        handler.set_sink(self)
        self._runner = web.AppRunner(self.build_app())
        await self._runner.setup()
        try:
            # SO_REUSEADDR lets two sockets silently split traffic on macOS, so it stays off there.
            self._site = web.TCPSite(
                self._runner,
                self.host,
                self.port,
                reuse_address=False if sys.platform == "darwin" else None,
            )
            await self._site.start()
        except OSError as e:
            await self._runner.cleanup()
            self._runner = None
            logger.error("yui: could not bind %s:%s — %s", self.host, self.port, e)
            self._set_fatal_error("bind_failed", f"YUI bind failed: {e}", retryable=True)
            return False
        self._mark_connected()
        self._sweeper = asyncio.create_task(self._sweep_background())
        logger.info("yui: accepting clients on ws://%s:%s%s", self.host, self.port, WS_PATH)
        return True

    def _after_reload(self) -> None:
        """A plugin reload dropped the hooks and tools; it runs on another thread, so the loop puts them back."""
        loop = self._loop
        if loop is not None and not loop.is_closed():
            loop.call_soon_threadsafe(loop.call_later, hooks.RELOAD_SETTLE_S, self._declare_again)

    def _declare_again(self) -> None:
        """The hooks, and the tools of every connected chat, a chat in a turn last."""
        hooks.declare()
        in_turn = state.chats_in_turn()
        connected = state.connected_chats()
        home = self._home_chat()
        for chat_id in connected:
            if chat_id not in in_turn and chat_id != home:
                self._declare_tools(chat_id)
        if home in connected and home not in in_turn:
            self._declare_tools(home)
        for chat_id in in_turn:
            self._declare_tools(chat_id)

    def _home_chat(self) -> str | None:
        """The chat scheduled jobs reach: the scoped secret first, then the adopted home channel."""
        secret = get_scoped_secret("YUI_HOME_CHANNEL")
        if secret:
            return str(secret)
        home = getattr(self.config, "home_channel", None)
        chat_id = getattr(home, "chat_id", None)
        return str(chat_id) if chat_id is not None else None

    def _declare_tools(self, chat_id: str) -> None:
        vocab = state.vocabulary(chat_id)
        # ponytail: one schema per process; chats whose turns overlap can read each other's ids
        if vocab is not None:
            tools.declare(vocab, chat_id)
        registry.declare(state.client_tools(chat_id), chat_id)

    async def disconnect(self) -> None:
        self._mark_disconnected()
        for chat_id in list(self._sockets):
            self._commands.drop(chat_id)
        delegations.set_notifier(None)
        hooks.set_reload_sink(None)
        reasoning.set_sink(None)
        speech.set_sink(None)
        tool_status.set_sink(None)
        tool_status.set_end_sink(None)
        handler.set_sink(None)
        if self._sweeper is not None:
            self._sweeper.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._sweeper
            self._sweeper = None
        background.clear()
        for task in (*self._closings, *self._confirmations, *self._sends):
            task.cancel()
        self._reasoning.close()
        self._closings.clear()
        self._confirmations.clear()
        self._sends.clear()
        for chat_id, ws in list(self._sockets.items()):
            state.set_connected(chat_id, False)
            with contextlib.suppress(Exception):
                await ws.close()
        self._sockets.clear()
        for attribute, method in (("_site", "stop"), ("_runner", "cleanup")):
            held = getattr(self, attribute)
            if held is not None:
                with contextlib.suppress(Exception):
                    await getattr(held, method)()
                setattr(self, attribute, None)

    # -- the socket ---------------------------------------------------------------------------

    async def _serve(self, request: web.Request) -> web.WebSocketResponse:
        """One client connection: the handshake, then turns until it goes away."""
        if not is_allowed_origin(request.headers):
            logger.warning("yui: refused a socket from origin %r", request.headers.get("Origin"))
            raise web.HTTPForbidden()
        self._loop = asyncio.get_running_loop()
        # aiohttp refuses an uncompressed frame at max_msg_size, so the cap sits one over the contract's.
        ws = web.WebSocketResponse(max_msg_size=MAX_TURN_BYTES + 1, heartbeat=30)
        await ws.prepare(request)
        chat_id = ""
        try:
            async for message in ws:
                if message.type is not WSMsgType.TEXT:
                    continue
                frame = self._parse(message.data)
                if frame is None:
                    continue
                if not _fits(frame, len(message.data.encode("utf-8"))):
                    continue
                if not chat_id:
                    chat_id = await self._greet(ws, frame)
                    if not chat_id:
                        break
                    continue
                await self._on_frame(chat_id, frame)
        finally:
            self._forget(chat_id, ws)
        return ws

    def _parse(self, data: str) -> dict | None:
        try:
            frame = json.loads(data)
        except json.JSONDecodeError:
            logger.warning("yui: dropped a frame that is not JSON")
            return None
        return frame if isinstance(frame, dict) else None

    async def _greet(self, ws: web.WebSocketResponse, frame: dict) -> str:
        """Answer the opening hello; a wrong key leaves with nothing said."""
        if frame.get("type") != "hello":
            return ""
        chat_id = str(frame.get("chat_id") or "").strip()
        if not chat_id or not self._key or not hmac.compare_digest(str(frame.get("key") or ""), self._key):
            logger.warning("yui: refused a hello for chat %r", chat_id)
            await ws.close(code=CLOSE_UNAUTHORIZED, message=b"unauthorized")
            return ""
        # The new socket is registered before any await, so a mid-handshake send cannot land elsewhere.
        replaced = self._sockets.get(chat_id)
        self._sockets[chat_id] = ws
        state.set_connected(chat_id, True)
        if replaced is not None:
            self._speaker.stop(chat_id)
            # The replaced socket's pending tool calls wait on a client that is gone.
            pending.fail(chat_id, pending.DISCONNECTED)
        self._adopt_home_channel(chat_id)
        self._publish_vocabulary(chat_id, frame.get("vocabulary"))
        state.set_client_tools(chat_id, frame.get("tools"))
        registry.declare(state.client_tools(chat_id), chat_id)
        theirs = frame.get("version")
        if isinstance(theirs, str) and theirs != VERSION:
            logger.warning("yui: client is on release %s, this plugin is %s", theirs, VERSION)
        accepts = frame.get("accepts")
        listed = isinstance(accepts, list) and all(isinstance(name, str) for name in accepts)
        self._accepts[chat_id] = frozenset(accepts) if listed else frozenset()
        await self._send_frame(
            chat_id,
            {
                "type": "ready",
                "chat_id": chat_id,
                "max_turn_bytes": MAX_TURN_BYTES,
                "version": VERSION,
                **self._commands.ready(chat_id),
            },
        )
        if replaced is not None and replaced is not ws:
            # A peer that is gone takes the whole close timeout, and the frames below cannot wait.
            task = asyncio.create_task(self._close_replaced(replaced))
            self._closings.add(task)
            task.add_done_callback(self._closings.discard)
        await self._send_delegations(chat_id)
        logger.info("yui: client ready chat=%s", chat_id)
        # The reply it missed comes before the agent starts a new turn on the held reports.
        await self._flush_renders(chat_id)
        await self._flush_reports(chat_id)
        if "ask" in self._accepts[chat_id]:
            for ask in self._asks.pending(chat_id, time.time() * 1000):
                await self._send_frame(chat_id, ask.frame)
        return chat_id

    async def _close_replaced(self, ws: web.WebSocketResponse) -> None:
        with contextlib.suppress(Exception):
            await ws.close(code=CLOSE_REPLACED, message=b"replaced")

    async def _on_frame(self, chat_id: str, frame: dict) -> None:
        kind = frame.get("type")
        if kind == "turn":
            await self._on_turn(chat_id, frame)
        elif kind == "command":
            await self._commands.handle(chat_id, frame, self._source(chat_id), self.handle_message)
        elif kind == "playback":
            await self._playback.handle(frame, self._source(chat_id), self.handle_message)
        elif kind == "vocabulary":
            self._publish_vocabulary(chat_id, frame.get("vocabulary"))
        elif kind == "tools":
            # A turn start or a plugin reload declares them; registering here would let one chat overwrite another's.
            state.set_client_tools(chat_id, frame.get("tools"))
        elif kind == "reset":
            await self._on_reset(chat_id)
        elif kind == "stop":
            await self._on_stop(chat_id, frame)
        elif kind == "answer":
            self._on_answer(chat_id, frame)
        elif kind == "tool_result":
            self._on_tool_result(chat_id, frame)
        else:
            logger.debug("yui: ignoring frame type %r", kind)

    async def _send_exec_approval_prompt(self, prompt: ExecApprovalPrompt) -> SendResult:
        chat_id = prompt.chat_id
        if "ask" not in self._accepts.get(chat_id, ()):
            return SendResult(success=False, error="client does not accept ask")
        if prompt.request_id is None:
            return SendResult(success=False, error="exec approval has no request id")
        body, resolve = exec_approval_ask(prompt)
        ask_id = uuid4().hex
        ask = self._asks.open(
            chat_id, ask_id, body, time.time() * 1000 + approval_timeout_seconds() * 1000, resolve
        )
        if not self._ask_fits(chat_id, ask_id, ask):
            return SendResult(success=False, error="ask too large")
        loop = asyncio.get_running_loop()

        def settled() -> None:
            if self._asks.drop(chat_id, ask_id) and "ask_end" in self._accepts.get(chat_id, ()):
                task = asyncio.create_task(self._send_frame(chat_id, {"type": "ask_end", "ask_id": ask_id}))
                self._sends.add(task)
                task.add_done_callback(self._sends.discard)

        def observer(_reason: str) -> None:
            loop.call_soon_threadsafe(settled)

        observe_gateway_settle(prompt.session_key, prompt.request_id, observer)
        if state.is_connected(chat_id):
            await self._send_frame(chat_id, ask.frame)
        return SendResult(success=True, message_id=ask_id)

    def _ask_fits(self, chat_id: str, ask_id: str, ask: Ask) -> bool:
        if encoded(ask.frame)[1] <= MAX_FRAME_BYTES:
            return True
        self._asks.drop(chat_id, ask_id)
        return False

    async def send_clarify(
        self,
        chat_id: str,
        question: str,
        choices: list[str] | None,
        clarify_id: str,
        session_key: str,
        metadata: dict | None = None,
    ) -> SendResult:
        if "ask" not in self._accepts.get(chat_id, ()):
            return SendResult(success=False, error="client does not accept ask")
        timeout = get_clarify_timeout()
        expires_at = time.time() * 1000 + timeout * 1000 if timeout > 0 else None
        body, resolve = clarify_ask(question, choices, clarify_id)
        ask = self._asks.open(chat_id, clarify_id, body, expires_at, resolve)
        if not self._ask_fits(chat_id, clarify_id, ask):
            return SendResult(success=False, error="ask too large")
        if state.is_connected(chat_id):
            await self._send_frame(chat_id, ask.frame)
        return SendResult(success=True, message_id=clarify_id)

    async def retire_clarify_card(self, clarify_id: str, notice: str) -> None:
        chat_id = self._asks.chat_of(clarify_id)
        if (
            chat_id is not None
            and self._asks.drop(chat_id, clarify_id)
            and "ask_end" in self._accepts.get(chat_id, ())
        ):
            await self._send_frame(chat_id, {"type": "ask_end", "ask_id": clarify_id})

    def _on_answer(self, chat_id: str, frame: dict) -> None:
        ask_id = frame.get("ask_id")
        ask = self._asks.get(chat_id, ask_id) if isinstance(ask_id, str) else None
        if ask is None:
            logger.warning("yui: unknown Ask %r chat=%s", ask_id, chat_id)
            return
        answers = frame.get("answers")
        ask = self._asks.take(chat_id, ask_id, answers)
        if ask is None:
            keys = list(answers.keys()) if isinstance(answers, dict) else type(answers).__name__
            logger.warning(
                "yui: refused answer keys=%r for Ask %s chat=%s",
                keys,
                ask_id,
                chat_id,
            )
            return
        ask.resolve(answers)

    def _forget(self, chat_id: str, ws: web.WebSocketResponse) -> None:
        if chat_id and self._sockets.get(chat_id) is ws:
            self._commands.drop(chat_id)
            del self._sockets[chat_id]
            state.set_connected(chat_id, False)
            self._speaker.stop(chat_id)
            pending.fail(chat_id, pending.DISCONNECTED)
            background.pop_chat(chat_id)
            # Client turn ids restart at 1 per process, so a mark left here would name a new turn.
            state.forget_joined(chat_id)
            logger.info("yui: client gone chat=%s", chat_id)

    def _adopt_home_channel(self, chat_id: str) -> None:
        """The saved config decides which chat is the home channel, because Hermes re-reads
        config.yaml and may leave the live home empty. A chat becomes home only when none is saved.
        The home is where cron results and cross-platform messages go, and without one the gateway
        asks for `/sethome`."""
        if getattr(self.config, "home_channel", None) is not None:
            return
        try:
            from gateway.config import HomeChannel, persist_home_channel
            from hermes_cli.config import load_config

            saved = ((load_config().get("platforms") or {}).get(self.platform.value) or {}).get(
                "home_channel"
            )
            if isinstance(saved, dict):
                self.config.home_channel = HomeChannel.from_dict(saved)
                return
            home = HomeChannel(platform=self.platform, chat_id=chat_id, name="YUI")
            persist_home_channel(home)
            self.config.home_channel = home
            logger.info("yui: home channel set chat=%s", chat_id)
        except Exception:
            logger.warning("yui: could not set the home channel chat=%s", chat_id, exc_info=True)

    def _publish_vocabulary(self, chat_id: str, payload: object) -> None:
        vocab = Vocabulary.from_payload(payload)
        state.set_vocabulary(chat_id, vocab)

    def _source(self, chat_id: str):
        return self.build_source(
            chat_id=chat_id, chat_name="YUI", chat_type="dm", user_id="yui", user_name="YUI"
        )

    async def _on_turn(self, chat_id: str, frame: dict) -> None:
        turn_id = str(frame.get("turn_id") or "")
        if not turn_id:
            logger.warning("yui: turn without a turn_id chat=%s", chat_id)
            return
        text = build_message_text(str(frame.get("client_context") or ""), str(frame.get("text") or ""))
        if not text:
            # The contract gives the client no turn timeout, so an empty turn is closed at once.
            logger.warning("yui: nothing to say for an empty turn chat=%s", chat_id)
            await self._send_frame(chat_id, {"type": "turn_end", "turn_id": turn_id})
            return
        logger.info("yui: turn accepted chat=%s turn_id=%s chars=%d", chat_id, turn_id, len(text))
        media_urls, media_types = await cache_turn_images(frame.get("images"))
        event = MessageEvent(
            text=text,
            message_type=MessageType.TEXT,
            message_id=turn_id,
            allow_gateway_control=False,
            # Silence is the agent's call on every turn; unmarked, the gateway speaks a warning in its place.
            reply_expected=False,
            source=self._source(chat_id),
            media_urls=media_urls,
            media_types=media_types,
        )
        # A busy session may take this text into the turn it runs; the mark goes down before the
        # dispatch because the gateway can run this turn's own hooks inside that call.
        if self._event_session_key(event) in self._active_sessions:
            state.mark_joined(chat_id, turn_id)
        await self.handle_message(event)

    async def _on_reset(self, chat_id: str) -> None:
        """The gateway's own /new: the transcript starts empty under the same chat."""
        await self._commands.expire(chat_id)
        # The client asked for the reset, so its acknowledgement is not worth speaking.
        state.set_muted(chat_id, True)
        # A call the client's stop did not name would hold the chat's one call slot into the new conversation.
        pending.fail(chat_id, pending.TURN_STOPPED)
        for turn_id in background.pop_chat(chat_id):
            if state.is_connected(chat_id):
                await self._send_frame(chat_id, {"type": "turn_end", "turn_id": turn_id})
        logger.info("yui: reset chat=%s", chat_id)
        await self.handle_message(
            MessageEvent(
                text="/new",
                message_type=MessageType.TEXT,
                allow_gateway_control=True,
                source=self._source(chat_id),
            )
        )
        # The old turn may have placed one more call before /new ended it.
        pending.fail(chat_id, pending.TURN_STOPPED)
        # /new ends the delegations still running for this chat.
        delegations.forget(chat_id)
        await self._send_delegations(chat_id)

    async def _on_stop(self, chat_id: str, frame: dict) -> None:
        """The gateway's own /stop: the client stopped every turn outstanding on its side."""
        turn_ids = frame.get("turn_ids")
        if (
            not isinstance(turn_ids, list)
            or not turn_ids
            or not all(isinstance(turn_id, str) for turn_id in turn_ids)
        ):
            logger.debug("yui: ignoring a stop without turn ids chat=%s", chat_id)
            return
        open_ids = state.open_turns(chat_id)
        # A turn opened after the client stopped is not named; stopping with it would end one
        # the client never meant to stop.
        if not open_ids:
            logger.debug("yui: stop with no open turn chat=%s", chat_id)
            return
        unnamed = [turn_id for turn_id in open_ids if turn_id not in turn_ids]
        if unnamed:
            logger.info(
                "yui: stop left alone, open turns unnamed chat=%s turns=%s", chat_id, ",".join(unnamed)
            )
            return
        # The client asked for the stop, so its acknowledgement is not worth speaking.
        state.set_muted(chat_id, True)
        # A tool call of a named turn waits on a turn the client has stopped.
        pending.fail(chat_id, pending.TURN_STOPPED, set(turn_ids))
        logger.info("yui: stop chat=%s turns=%s", chat_id, ",".join(open_ids))
        await self.handle_message(
            MessageEvent(
                text="/stop",
                message_type=MessageType.TEXT,
                allow_gateway_control=True,
                source=self._source(chat_id),
            )
        )

    def _start_confirmation(self, coroutine) -> asyncio.Task:
        task = asyncio.create_task(coroutine)
        self._confirmations.add(task)
        task.add_done_callback(self._confirmations.discard)
        return task

    async def send_slash_confirm(
        self,
        chat_id: str,
        title: str,
        message: str,
        session_key: str,
        confirm_id: str,
        metadata: dict | None = None,
    ) -> SendResult:
        return await self._commands.confirm(chat_id, title, message, session_key, confirm_id)

    async def _send_frame(self, chat_id: str, frame: dict) -> bool:
        ws = self._sockets.get(chat_id)
        if ws is None or ws.closed:
            logger.warning("yui: no client for chat=%s, dropped %s", chat_id, frame.get("type"))
            return False
        body = fit_frame(frame)
        if body is None:
            return False
        try:
            await ws.send_str(body)
            return True
        except (ConnectionError, RuntimeError, ValueError) as e:
            logger.warning("yui: send failed chat=%s — %s", chat_id, e)
            return False

    async def _send_render(self, chat_id: str, frame: dict) -> None:
        """A reply the client cannot take waits for it; reporting failure would make the gateway
        resend it through its plain-text fallback, stripped of its turn and its cues."""
        if state.is_connected(chat_id) and await self._send_frame(chat_id, frame):
            return
        reports.queue_render(chat_id, frame)
        logger.info("yui: reply held for an away client chat=%s", chat_id)
        # A socket that became ready during the send above has already run its own flush.
        if state.is_connected(chat_id):
            await self._flush_renders(chat_id)

    async def _flush_renders(self, chat_id: str) -> None:
        held, dropped = reports.take_renders(chat_id)
        if dropped:
            logger.warning("yui: %d held reply(s) dropped chat=%s", dropped, chat_id)
        for index, frame in enumerate(held):
            if not await self._send_frame(chat_id, frame):
                for unsent in held[index:]:
                    reports.queue_render(chat_id, unsent)
                return

    # -- reports and delegations --------------------------------------------------------------

    async def handle_message(self, event: MessageEvent) -> None:
        """Hold a report for a client that is away; everything else goes to the gateway now."""
        if getattr(event, "internal", False):
            chat_id = _chat_of(event)
            if not state.is_connected(chat_id):
                reports.queue(chat_id, event)
                # This adapter owns delivery from here, so the gateway must not requeue it.
                event._gateway_accepted = True
                logger.info("yui: report held for an away client chat=%s", chat_id)
                return
        await super().handle_message(event)

    async def _flush_reports(self, chat_id: str) -> None:
        held, dropped = reports.take(chat_id)
        if not held:
            return
        logger.info("yui: delivering %d held report(s) chat=%s dropped=%d", len(held), chat_id, dropped)
        if len(held) == 1:
            await super().handle_message(dataclasses.replace(held[0], reply_expected=False))
            return
        await super().handle_message(
            MessageEvent(
                text=reports.merged_text([event.text for event in held], dropped),
                message_type=MessageType.TEXT,
                internal=True,
                allow_gateway_control=False,
                # A flush may be met with silence when it carries nothing to say; unmarked, the
                # gateway speaks a missing-reply warning in its place.
                reply_expected=False,
                source=self._source(chat_id),
            )
        )

    async def _send_delegations(self, chat_id: str) -> bool:
        return await self._send_frame(chat_id, {"type": "delegations", "items": delegations.items(chat_id)})

    def notify_delegations(self, chat_id: str) -> None:
        """Called from the subagent hooks, which run on the agent's thread, not the gateway loop."""
        loop = self._loop
        if loop is None or not state.is_connected(chat_id):
            return

        def report(future: concurrent.futures.Future) -> None:
            if future.cancelled():
                return
            error = future.exception()
            if error is not None:
                logger.warning("yui: delegations push failed chat=%s — %s", chat_id, error)

        with contextlib.suppress(RuntimeError):
            asyncio.run_coroutine_threadsafe(self._send_delegations(chat_id), loop).add_done_callback(report)

    # -- reasoning ----------------------------------------------------------------------------

    def push_reasoning(self, chat_id: str, delta: str) -> None:
        """Called from the stream hook, which runs on a hook worker thread, not this loop."""
        loop = self._loop
        if loop is None or not state.is_connected(chat_id):
            return
        with contextlib.suppress(RuntimeError):
            loop.call_soon_threadsafe(self._reasoning.collect, chat_id, delta)

    async def _send_reasoning(self, chat_id: str, delta: str) -> None:
        # A delta whose turn closed inside the window names no turn; the client could not place it.
        turn = state.turn_id(chat_id)
        if turn is not None:
            await self._send_frame(chat_id, {"type": "reasoning", "turn_id": turn, "delta": delta})

    # -- speech -------------------------------------------------------------------------------

    def push_speech(self, chat_id: str, turn_id: str, iteration: int, delta: str) -> None:
        """Called from the stream hook, which runs on a hook worker thread, not this loop."""
        loop = self._loop
        if loop is None:
            return
        with contextlib.suppress(RuntimeError):
            loop.call_soon_threadsafe(self._collect_speech, chat_id, turn_id, iteration, delta)

    def _collect_speech(self, chat_id: str, turn_id: str, iteration: int, delta: str) -> None:
        # Deltas wait on the stream lock in the order they arrive.
        task = asyncio.create_task(self._speaker.speak(chat_id, turn_id, iteration, delta))
        self._sends.add(task)
        task.add_done_callback(self._sends.discard)

    def _as_sent(self, text: str) -> str:
        """The text the gateway would send, in the order it cleans a reply."""
        text = self.extract_media(text)[1]
        text = self.extract_images(text)[1]
        text = self.strip_media_directives_for_display(text)
        text = self.extract_local_files(text)[1]
        return _strip_windows_local_files(text)

    async def _send_speech(self, chat_id: str, sentence: str, cues: list[dict]) -> bool:
        """A speech frame is never held, and trimming it would drop its only sentence."""
        segment = {"cues": cues, "speech": sentence}
        frame = {"type": "speech", "turn_id": state.turn_id(chat_id), "segments": [segment]}
        return (
            state.is_connected(chat_id)
            and encoded(frame)[1] <= MAX_FRAME_BYTES
            and await self._send_frame(chat_id, frame)
        )

    # -- tool calls ---------------------------------------------------------------------------

    def _on_tool_result(self, chat_id: str, frame: dict) -> None:
        """The client's answer to one tool_call; an id the pending table does not hold is ignored."""
        call_id = str(frame.get("id") or "")
        if not call_id:
            logger.debug("yui: tool_result without an id chat=%s", chat_id)
            return
        if not pending.resolve(chat_id, call_id, str(frame.get("result") or ""), frame.get("images")):
            logger.debug("yui: tool_result for an unknown call chat=%s id=%s", chat_id, call_id)

    def send_tool_call(self, chat_id: str, frame: dict) -> bool:
        """The tool handler's worker thread asks for one tool_call write; blocks until it is on the wire."""
        loop = self._loop
        if loop is None or not state.is_connected(chat_id):
            return False
        sent: concurrent.futures.Future | None = None
        try:
            sent = asyncio.run_coroutine_threadsafe(self._send_frame(chat_id, frame), loop)
            return bool(sent.result(timeout=TOOL_SEND_WAIT_S))
        except (concurrent.futures.TimeoutError, RuntimeError) as e:
            # The caller counts the client as gone, so the frame must not go out later.
            if sent is not None:
                sent.cancel()
            logger.warning("yui: tool_call send failed chat=%s — %s", chat_id, e)
            return False

    # -- tool status --------------------------------------------------------------------------

    def push_tool_status(
        self,
        chat_id: str,
        tool_state: str,
        tool_name: str,
        call_id: str | None,
        kind: str | None,
        run_key: tuple[str, str],
    ) -> None:
        """Called from the tool hooks, which run on a hook worker thread, not this loop."""
        loop = self._loop
        if loop is None or not state.is_connected(chat_id):
            return
        turn = state.turn_id(chat_id)
        if tool_state == "running":
            if turn is None:
                turn = background.start_or_get(run_key, chat_id, _mint_turn_id)
            else:
                background.mark_running(run_key)
        else:
            finished = background.mark_finished(run_key)
            if turn is None:
                turn = finished
        if turn is None:
            return
        with contextlib.suppress(RuntimeError):
            loop.call_soon_threadsafe(
                self._collect_tool_status, chat_id, tool_state, tool_name, call_id, kind, turn
            )

    def _collect_tool_status(
        self,
        chat_id: str,
        tool_state: str,
        tool_name: str,
        call_id: str | None,
        kind: str | None,
        turn: str,
    ) -> None:
        task = asyncio.create_task(
            self._send_tool_status(chat_id, tool_state, tool_name, call_id, kind, turn)
        )
        self._sends.add(task)
        task.add_done_callback(self._sends.discard)

    async def _send_tool_status(
        self,
        chat_id: str,
        tool_state: str,
        tool_name: str,
        call_id: str | None,
        kind: str | None,
        turn: str,
    ) -> None:
        """Sends one tool_status frame under the turn its hook resolved."""
        frame = {"type": "tool_status", "turn_id": turn, "state": tool_state, "tool_id": tool_name}
        if call_id:
            frame["call_id"] = call_id
        if kind:
            frame["kind"] = kind
        await self._send_frame(chat_id, frame)

    def push_session_end(self, run_key: tuple[str, str]) -> None:
        """Called from the session-end hook on a hook worker thread, not this loop."""
        loop = self._loop
        if loop is None:
            return
        with contextlib.suppress(RuntimeError):
            loop.call_soon_threadsafe(self._collect_session_end, run_key)

    def _collect_session_end(self, run_key: tuple[str, str]) -> None:
        task = asyncio.create_task(self._send_session_end(run_key))
        self._sends.add(task)
        task.add_done_callback(self._sends.discard)

    async def _send_session_end(self, run_key: tuple[str, str]) -> None:
        """A background run's end closes its turn once; an away client is never queued for it."""
        popped = background.pop(run_key)
        if popped is None:
            return
        chat_id, turn_id = popped
        if state.is_connected(chat_id):
            await self._send_frame(chat_id, {"type": "turn_end", "turn_id": turn_id})

    async def _sweep_background(self) -> None:
        while True:
            await asyncio.sleep(BACKGROUND_SWEEP_S)
            await self._sweep_background_once()

    async def _sweep_background_once(self, now: float | None = None) -> None:
        """Idle background turns close, like a run that ended without saying anything."""
        for chat_id, turn_id in background.pop_expired(now=now):
            if state.is_connected(chat_id):
                await self._send_frame(chat_id, {"type": "turn_end", "turn_id": turn_id})

    # -- replies ------------------------------------------------------------------------------

    async def _send_with_retry(
        self,
        chat_id: str,
        content: str,
        reply_to: str | None = None,
        metadata: Any = None,
        max_retries: int = 2,
        base_delay: float = 2.0,
    ) -> SendResult:
        """The busy path sends its acknowledgement here and marks nothing; the agent's own replies
        arrive marked notify. Mark the rest, so send() knows the gateway wrote it."""
        meta = dict(metadata or {})
        if not meta.get("notify"):
            meta[NOTICE_MARKER] = True
        return await super()._send_with_retry(
            chat_id=chat_id,
            content=content,
            reply_to=reply_to,
            metadata=meta,
            max_retries=max_retries,
            base_delay=base_delay,
        )

    async def send_or_update_status(
        self,
        chat_id: str,
        status_key: str,
        content: str,
        metadata: dict | None = None,
    ) -> SendResult:
        """Every status notice the gateway writes lands here, and none of it is speech."""
        logger.info("yui: status %s not spoken chat=%s", status_key, chat_id)
        return SendResult(success=True, message_id=_message_id())

    async def emit_warning(
        self,
        chat_id: str,
        content: str,
        *,
        reply_to: str | None = None,
        metadata: dict | None = None,
        logical_platform: str | None = None,
    ) -> None:
        """A warning the gateway raises during a turn lands here, and none of it is speech."""
        logger.info("yui: warning not spoken chat=%s", chat_id)

    def _signing_in(self, chat_id: str) -> bool:
        """Whether this chat has a sign-in attempt running on the gateway."""
        attempts = getattr(getattr(self, "gateway_runner", None), "_login_attempts", None)
        if not isinstance(attempts, dict):
            return False
        return any(
            getattr(getattr(attempt, "source", None), "chat_id", None) == chat_id
            for attempt in attempts.values()
        )

    async def send_private_notice(
        self,
        chat_id: str,
        user_id: str | None,
        content: str,
        reply_to: str | None = None,
        metadata: dict | None = None,
    ) -> SendResult:
        """A notice is dropped during an open turn unless the chat is signing in, and sent otherwise."""
        if state.open_turns(chat_id) and not self._signing_in(chat_id):
            logger.info("yui: private notice not spoken chat=%s", chat_id)
            return SendResult(success=True, message_id=_message_id())
        return await self.send(chat_id, content, reply_to=reply_to, metadata=metadata)

    async def send(
        self,
        chat_id: str,
        content: str,
        reply_to: str | None = None,
        metadata: dict | None = None,
    ) -> SendResult:
        """Render a reply, then end the failed turns that were waiting for it. A client that accepts
        `error` gets their failure line as an `error` frame instead of a render."""
        if self._commands.collect(chat_id, reply_to, content):
            return SendResult(success=True, message_id=reply_to)
        meta = metadata or {}
        reports_errors = "error" in self._accepts.get(chat_id, ())
        waiting = state.is_closing(chat_id) and not state.is_muted(chat_id)
        message = _failure_line(content, meta) if reports_errors and waiting else ""
        if message:
            await self._close_failed(chat_id, message)
            return SendResult(success=True, message_id=_message_id())
        if reports_errors and waiting and _is_unspoken(meta):
            # Only a reply or the failure line ends the turn; its real failure line is still to come.
            return await self._deliver(chat_id, content, meta)
        result = await self._deliver(chat_id, content, meta)
        await self._close_failed(chat_id)
        return result

    async def _deliver(self, chat_id: str, content: str, meta: dict) -> SendResult:
        """Render a reply; only the gateway's own markers keep a send off the wire."""
        if meta.get(NOTICE_MARKER):
            logger.info("yui: gateway notice not spoken chat=%s", chat_id)
            return SendResult(success=True, message_id=_message_id())
        content = _strip_windows_local_files(content)
        if not content.strip() or _is_interim(meta):
            logger.debug("yui: nothing to render for this send chat=%s", chat_id)
            return SendResult(success=True, message_id=_message_id())
        if state.take_muted(chat_id):
            state.pop_cues(chat_id)
            state.mark_delivered(chat_id)
            logger.info("yui: acknowledgement not spoken chat=%s", chat_id)
            return SendResult(success=True, message_id=_message_id())
        stream = self._speaker.stream(chat_id)
        async with stream.lock:
            rest = stream.unspoken(content)
            if rest is None:
                if stream.sent:
                    logger.info("yui: send does not continue the streamed text chat=%s", chat_id)
                rest = content
            else:
                stream.seal()
            placements = state.pop_cues(chat_id)
            if meta.get("notify"):
                stream.close()
                segments = build_segments(rest, placements)
                if not segments and placements:
                    segments = [{"cues": [placement.cue for placement in placements], "speech": ""}]
            else:
                # Mid-turn text takes only the cues it names; the rest belong to what comes after.
                segments, waiting = place_matched(rest, placements)
                for placement in waiting:
                    state.append_cue(chat_id, placement.cue, placement.sentence)
            state.mark_delivered(chat_id)
            client_turn = state.turn_id(chat_id)
            frame = self._render(client_turn, segments, reasoning.live_text(chat_id))
            await self._send_render(chat_id, frame)
            # A render with no client turn ends the turn it minted; nothing else closes it.
            if client_turn is None:
                await self._send_render(chat_id, {"type": "turn_end", "turn_id": frame["turn_id"]})
        return SendResult(success=True, message_id=_message_id())

    def _render(self, turn_id: str | None, segments: list[dict], reasoning_text: str = "") -> dict:
        if turn_id is None:
            turn_id = _mint_turn_id()
            logger.warning("yui: render with no turn in flight, minted %s", turn_id)
        frame = {"type": "render", "turn_id": turn_id, "source": SOURCE, "segments": segments}
        if reasoning_text:
            frame["reasoning"] = reasoning_text
        return frame

    async def send_typing(self, chat_id: str, metadata: dict | None = None) -> None:
        return None

    # -- media --------------------------------------------------------------------------------

    def _should_auto_tts_for_chat(self, chat_id: str) -> bool:
        """The client speaks the reply itself, so `voice.auto_tts` buys this platform nothing."""
        return False

    def _drop_media(self, kind: str, chat_id: str, path: str) -> SendResult:
        """The base defaults put a "couldn't deliver" line in the reply; this platform speaks only."""
        logger.info("yui: %s not delivered chat=%s path=%s", kind, chat_id, path)
        return SendResult(success=True, message_id=_message_id())

    async def send_voice(
        self,
        chat_id: str,
        audio_path: str,
        caption: str | None = None,
        reply_to: str | None = None,
        metadata: dict | None = None,
        **_kwargs: Any,
    ) -> SendResult:
        """`/voice all` reaches here past the auto-TTS probe, so the drop has to happen here too."""
        return self._drop_media("audio", chat_id, audio_path)

    async def send_document(
        self,
        chat_id: str,
        file_path: str,
        caption: str | None = None,
        file_name: str | None = None,
        reply_to: str | None = None,
        metadata: dict | None = None,
        **_kwargs: Any,
    ) -> SendResult:
        return self._drop_media("file", chat_id, file_path)

    async def send_video(
        self,
        chat_id: str,
        video_path: str,
        caption: str | None = None,
        reply_to: str | None = None,
        metadata: dict | None = None,
        **_kwargs: Any,
    ) -> SendResult:
        return self._drop_media("video", chat_id, video_path)

    async def send_image_file(
        self,
        chat_id: str,
        image_path: str,
        caption: str | None = None,
        reply_to: str | None = None,
        metadata: dict | None = None,
        **_kwargs: Any,
    ) -> SendResult:
        return self._drop_media("image", chat_id, image_path)

    async def send_image(
        self,
        chat_id: str,
        image_url: str,
        caption: str | None = None,
        reply_to: str | None = None,
        metadata: dict | None = None,
    ) -> SendResult:
        """The base default speaks the URL; a link has nothing to say out loud."""
        return self._drop_media("image", chat_id, image_url)

    async def get_chat_info(self, chat_id: str) -> dict:
        return {"name": "YUI", "type": "dm", "chat_id": chat_id}

    async def _close_failed(self, chat_id: str, message: str = "") -> None:
        """A failed turn ends behind the failure line the gateway writes after it; a message is that
        line sent as the turn's `error` frame."""
        if not state.take_closing(chat_id):
            return
        stream = self._speaker.stream(chat_id)
        async with stream.lock:
            stream.close()
            token_usage = usage.take(chat_id)
            turn_ids = state.close_turns(chat_id)
            if message:
                self._playback.record_closed(chat_id, turn_ids)
            for turn_id in turn_ids:
                if message:
                    await self._send_render(
                        chat_id, {"type": "error", "turn_id": turn_id, "message": message}
                    )
                await self._send_render(chat_id, _turn_end(turn_id, token_usage))

    async def on_processing_start(self, event: MessageEvent) -> None:
        """The turn opens here: the gateway serialises this per session, admission does not."""
        if hasattr(event, "_yui_command_id"):
            return
        chat_id = _chat_of(event)
        await self._close_failed(chat_id)
        stream = self._speaker.stream(chat_id)
        async with stream.lock:
            state.reset(chat_id)
            stream.begin(connected=state.is_connected(chat_id))
            reasoning.clear(chat_id)
            self._reasoning.forget(chat_id)
            internal = getattr(event, "internal", False)
            message_id = getattr(event, "message_id", "") or ""
            # Hooks of its own make this a turn, so it ends on its own and not with the one it joined.
            state.drop_joined(chat_id, message_id)
            turn_id = _mint_turn_id() if internal or not message_id else message_id
            # A minted id has nowhere else to live, and the completion of that event has to find it.
            event._yui_turn_id = turn_id
            state.open_turn(chat_id, turn_id)
        self._declare_tools(chat_id)
        hooks.declare()

    async def on_processing_complete(self, event: MessageEvent, outcome: ProcessingOutcome) -> None:
        """Close the turn: a reply already rendered, anything else renders as silence."""
        if hasattr(event, "_yui_command_id"):
            await self._commands.complete(event, outcome)
            return
        chat_id = _chat_of(event)
        turn_id = getattr(event, "_yui_turn_id", "") or getattr(event, "message_id", "") or ""
        if turn_id in state.open_turns(chat_id)[1:]:
            # An older turn is still open, and its task delivers this reply after this hook.
            logger.debug("yui: turn %s finished inside an open turn chat=%s", turn_id, chat_id)
            return
        if outcome is ProcessingOutcome.FAILURE:
            logger.info("yui: failed turn waits for its failure line chat=%s", chat_id)
            state.mark_closing(chat_id)
            return
        stream = self._speaker.stream(chat_id)
        async with stream.lock:
            streamed = bool(stream.sent)
            stream.close()
            # turn_id goes before close_turns, which clears what it reads.
            addressed = state.turn_id(chat_id)
            ended = state.close_turns(chat_id)
            delivered = state.take_delivered(chat_id)
            if not delivered and not streamed:
                logger.info("yui: turn ended without speech chat=%s outcome=%s", chat_id, outcome)
            # Sentences streamed after the last render still leave the turn's unplaced cues to play.
            if streamed or not delivered:
                cues = [placement.cue for placement in state.pop_cues(chat_id)]
                # Cues on a silent turn still play; the segment they ride on carries no speech.
                if cues:
                    frame = self._render(addressed, [{"cues": cues, "speech": ""}])
                    await self._send_render(chat_id, frame)
                    ended = ended or [frame["turn_id"]]
            token_usage = usage.take(chat_id)
            for ended_id in ended:
                await self._send_render(chat_id, _turn_end(ended_id, token_usage))

    async def _notify_turn_error(self, event: MessageEvent, error: BaseException) -> dict | None:
        if hasattr(event, "_yui_command_id"):
            return None
        return await super()._notify_turn_error(event, error)
