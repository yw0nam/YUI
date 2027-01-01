"""Minimal stand-ins for the Hermes gateway modules the plugin imports.

Tests run without a gateway process; ``install_stubs`` puts these into ``sys.modules`` before
``yui.src.transport.adapter`` is imported, so the plugin's ``gateway.*`` imports resolve to
recording stubs.
"""

from __future__ import annotations

import copy
import os
import re
import sys
import types
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path
from types import SimpleNamespace

# The stand-in for the gateway's session ContextVars; tests set values directly.
STUB_ENV: dict[str, str] = {}

# The stand-in for Hermes's scoped secrets; tests put values here, never in os.environ.
STUB_SECRETS: dict[str, str] = {}

# The stand-in for Hermes's config files; tests set the inputs and read what was saved.
STUB_CONFIG: dict = {}  # what read_raw_config returns
STUB_EFFECTIVE: dict | None = None  # what load_config returns; None means STUB_CONFIG
STUB_REFUSALS: dict[
    str, str
] = {}  # "config" or "env" -> the message the require_* check raises; "managed" -> is_managed
STUB_ANSWERS: list[str] = []  # what hermes_cli.setup.prompt returns, in order
SAVED_CONFIGS: list[dict] = []
SAVED_ENV: dict[str, str] = {}


def reset_config_stub() -> None:
    STUB_CONFIG.clear()
    STUB_REFUSALS.clear()
    STUB_ANSWERS.clear()
    SAVED_CONFIGS.clear()
    SAVED_ENV.clear()
    globals()["STUB_EFFECTIVE"] = None


def read_raw_config() -> dict:
    return copy.deepcopy(STUB_CONFIG)


def load_config() -> dict:
    return copy.deepcopy(STUB_CONFIG if STUB_EFFECTIVE is None else STUB_EFFECTIVE)


def save_config(config: dict, **_kwargs) -> None:
    SAVED_CONFIGS.append(copy.deepcopy(config))


def save_env_value(key: str, value: str) -> None:
    SAVED_ENV[key] = value


def get_config_path() -> Path:
    return Path("/stub/config.yaml")


def require_writable_config(config_path) -> dict:
    if "config" in STUB_REFUSALS:
        raise RuntimeError(STUB_REFUSALS["config"])
    return {}


def require_env_writable(key: str, action: str) -> None:
    if "env" in STUB_REFUSALS:
        raise ValueError(STUB_REFUSALS["env"])


def prompt(question: str, default: str | None = None, password: bool = False) -> str:
    return STUB_ANSWERS.pop(0) if STUB_ANSWERS else (default or "")


# An absolute path up to its last character that could not be sentence punctuation.
_BARE_PATH_RE = re.compile(r"/\S*[^\s.,;:!?)]")


class Platform:
    """Stand-in for the Platform enum; plugin platforms are dynamic members anyway."""

    def __init__(self, value: str) -> None:
        self.value = str(value)

    def __repr__(self) -> str:  # pragma: no cover
        return f"Platform({self.value!r})"


class MessageType(Enum):
    TEXT = "text"


class ProcessingOutcome(Enum):
    SUCCESS = "success"
    FAILURE = "failure"
    CANCELLED = "cancelled"


@dataclass
class SessionSource:
    platform: Platform
    chat_id: str
    chat_name: str | None = None
    chat_type: str = "dm"
    user_id: str | None = None
    user_name: str | None = None


@dataclass
class HomeChannel:
    """Stand-in for gateway.config.HomeChannel."""

    platform: Platform
    chat_id: str
    name: str
    thread_id: str | None = None
    user_id: str | None = None
    scope_id: str | None = None

    def to_dict(self) -> dict:
        optional = {k: v for k in ("thread_id", "user_id", "scope_id") if (v := getattr(self, k))}
        return {"platform": self.platform.value, "chat_id": self.chat_id, "name": self.name, **optional}

    @classmethod
    def from_dict(cls, data: dict) -> HomeChannel:
        optional = {k: str(data[k]) if data.get(k) else None for k in ("thread_id", "user_id", "scope_id")}
        return cls(
            platform=Platform(data["platform"]),
            chat_id=str(data["chat_id"]),
            name=data.get("name", "Home"),
            **optional,
        )


# What persist_home_channel was asked to write; tests read and clear it.
PERSISTED_HOMES: list[HomeChannel] = []


def persist_home_channel(home: HomeChannel, *, enabled_if_new: bool = False) -> None:
    """The real one writes config.yaml; here the call itself is the observable."""
    PERSISTED_HOMES.append(home)
    platform = STUB_CONFIG.setdefault("platforms", {}).setdefault(home.platform.value, {})
    if enabled_if_new:
        platform.setdefault("enabled", True)
    platform["home_channel"] = home.to_dict()


@dataclass
class MessageEvent:
    text: str
    message_type: MessageType = MessageType.TEXT
    source: SessionSource | None = None
    message_id: str | None = None
    internal: bool = False
    allow_gateway_control: bool = True
    metadata: dict = field(default_factory=dict)
    reply_expected: bool | None = None
    media_urls: list[str] = field(default_factory=list)
    media_types: list[str] = field(default_factory=list)
    _gateway_accepted: bool = field(default=False, init=False, repr=False)

    def is_command(self) -> bool:
        return self.allow_gateway_control and (self.text or "").lstrip().startswith("/")

    def get_command(self) -> str | None:
        if not self.is_command():
            return None
        return (self.text or "").lstrip().split(maxsplit=1)[0][1:].lower().split("@", 1)[0]


@dataclass
class ExecApprovalPrompt:
    chat_id: str
    session_key: str
    text: str
    actions: list[tuple[str, str, str]]
    command: str
    description: str
    smart_denied: bool
    metadata: dict | None = None
    request_id: str | None = None

    @property
    def choices(self) -> list[str]:
        return [choice for _, choice, _ in self.actions]


APPROVAL_RESOLVED: list[tuple[str, str, str | None]] = []
APPROVAL_OBSERVERS: dict[tuple[str, str], object] = {}


def resolve_gateway_approval(session_key, choice, *, request_id=None):
    APPROVAL_RESOLVED.append((session_key, choice, request_id))
    return 1


def observe_gateway_settle(session_key, request_id, observer):
    APPROVAL_OBSERVERS[session_key, request_id] = observer
    return True


class ClarifyStub:
    def __init__(self):
        self.entries = {}
        self.calls = []
        self.timeout = 3600

    def get_pending(self, clarify_id):
        return self.entries.get(clarify_id)

    def mark_awaiting_text(self, clarify_id):
        self.calls.append(("mark", clarify_id))
        return clarify_id in self.entries

    def attempt(self, clarify_id, text):
        self.calls.append(("attempt", clarify_id, text))
        return "resolved"

    def resolve(self, clarify_id, value):
        self.calls.append(("resolve", clarify_id, value))
        return True


CLARIFY = ClarifyStub()


@dataclass
class SendResult:
    success: bool
    message_id: str | None = None
    error: str | None = None


# What cache_image_from_bytes_async was asked to write; tests read and clear it.
CACHED_IMAGES: list[tuple[bytes, str]] = []


async def cache_image_from_bytes_async(data: bytes, ext: str = ".jpg") -> str:
    """The real one writes the image cache; here the call itself is the observable."""
    CACHED_IMAGES.append((data, ext))
    return f"/tmp/yui-img-{len(CACHED_IMAGES)}{ext}"


class BasePlatformAdapter:
    """Records dispatched events instead of running the gateway pipeline."""

    gateway_runner = None

    def __init__(self, config=None, platform=None, **_kwargs) -> None:
        self.config = config
        self.platform = platform
        self.dispatched: list[MessageEvent] = []
        self.connected = False
        self.fatal: tuple[str, str] | None = None
        self._message_handler = object()  # truthy: the real base drops events without one
        # The real base holds an interrupt Event per busy session; tests only ask who is in here.
        self._active_sessions: dict[str, object] = {}

    async def _notify_turn_error(self, event, error):
        await self.send(event.source.chat_id, str(error))

    async def _send_exec_approval_prompt(self, prompt) -> SendResult:
        return SendResult(success=False, error="Not supported")

    @property
    def name(self) -> str:
        return "stub"

    def build_source(self, chat_id: str, **kwargs) -> SessionSource:
        known = ("chat_name", "chat_type", "user_id", "user_name")
        return SessionSource(
            platform=self.platform or Platform("stub"),
            chat_id=str(chat_id),
            **{k: kwargs[k] for k in known if kwargs.get(k) is not None},
        )

    def _event_session_key(self, event: MessageEvent) -> str:
        """The real base builds ``agent:<ns>:<platform>:<chat_type>:<chat_id>...`` from the source."""
        source = event.source
        platform = getattr(getattr(source, "platform", None), "value", "stub")
        chat_type = getattr(source, "chat_type", "dm")
        return ":".join(("agent:main", platform, chat_type, getattr(source, "chat_id", "") or ""))

    async def handle_message(self, event: MessageEvent) -> None:
        self.dispatched.append(event)
        event._gateway_accepted = True
        if self._event_session_key(event) in self._active_sessions:
            await self._handle_message_while_active(event)

    async def _handle_message_while_active(self, event: MessageEvent) -> None:
        """The real base awaits its busy handler here; tests replace it to fire the event's hooks."""

    def _should_auto_tts_for_chat(self, chat_id: str) -> bool:
        """The real base answers from voice.auto_tts; True here so an override is visible."""
        return True

    @staticmethod
    def extract_media(content: str) -> tuple[list[tuple[str, bool]], str]:
        """The real one pulls ``MEDIA:`` tags out of the text; no test writes one."""
        return [], content

    @staticmethod
    def extract_images(content: str) -> tuple[list[tuple[str, str]], str]:
        """The real one pulls image links out of the text; no test writes one."""
        return [], content

    @staticmethod
    def strip_media_directives_for_display(text: str) -> str:
        """The real one drops the media directives extraction left behind; none are written here."""
        return text

    @staticmethod
    def extract_local_files(content: str) -> tuple[list[str], str]:
        """Absolute paths of files that exist leave the text; the real one also wants a media extension."""
        paths: list[str] = []
        cleaned = content
        for candidate in _BARE_PATH_RE.findall(content):
            if os.path.isfile(candidate) and candidate not in paths:
                paths.append(candidate)
                cleaned = cleaned.replace(candidate, "")
        return paths, cleaned.strip()

    async def _send_media_fallback_notice(
        self, method, kind, path, chat_id, caption=None, reply_to=None, metadata=None, *, file_name=None
    ) -> SendResult:
        """The real base's "couldn't deliver" notice, which reaches the chat as ordinary text."""
        return await self.send(
            chat_id=chat_id,
            content=f"\u26a0\ufe0f Couldn't deliver the {kind} attachment.",
            reply_to=reply_to,
            metadata=metadata,
        )

    async def send_voice(self, chat_id, audio_path, caption=None, reply_to=None, metadata=None, **kwargs):
        return await self._send_media_fallback_notice(
            "send_voice", "audio", audio_path, chat_id, caption, reply_to, metadata
        )

    async def send_document(
        self, chat_id, file_path, caption=None, file_name=None, reply_to=None, metadata=None, **kwargs
    ):
        return await self._send_media_fallback_notice(
            "send_document", "file", file_path, chat_id, caption, reply_to, metadata, file_name=file_name
        )

    async def send_video(self, chat_id, video_path, caption=None, reply_to=None, metadata=None, **kwargs):
        return await self._send_media_fallback_notice(
            "send_video", "video", video_path, chat_id, caption, reply_to, metadata
        )

    async def send_image_file(
        self, chat_id, image_path, caption=None, reply_to=None, metadata=None, **kwargs
    ):
        return await self._send_media_fallback_notice(
            "send_image_file", "image", image_path, chat_id, caption, reply_to, metadata
        )

    async def send_image(self, chat_id, image_url, caption=None, reply_to=None, metadata=None) -> SendResult:
        """The real base falls back to sending the URL as text."""
        return await self.send(chat_id=chat_id, content=image_url, reply_to=reply_to, metadata=metadata)

    async def _send_with_retry(
        self,
        chat_id: str,
        content: str,
        reply_to=None,
        metadata=None,
        max_retries: int = 2,
        base_delay: float = 2.0,
    ) -> SendResult:
        """The gateway's busy path calls this; the real base retries around the same send()."""
        return await self.send(chat_id=chat_id, content=content, reply_to=reply_to, metadata=metadata)

    async def emit_warning(
        self,
        chat_id: str,
        content: str,
        *,
        reply_to=None,
        metadata=None,
        logical_platform=None,
    ) -> SendResult | None:
        """The real base gates this on warning notifications, then sends the warning as text."""
        return await self.send(chat_id, content, reply_to=reply_to, metadata=metadata)

    def _mark_connected(self) -> None:
        self.connected = True

    def _mark_disconnected(self) -> None:
        self.connected = False

    def _set_fatal_error(self, code: str, message: str, *, retryable: bool) -> None:
        self.connected = False
        self.fatal = (code, message)


def get_session_env(name: str, default: str | None = None) -> str | None:
    return STUB_ENV.get(name, default)


class SlashConfirmStub:
    """Stand-in for tools.slash_confirm: records what the adapter registers and resolves."""

    def __init__(self) -> None:
        self.pending: dict[str, dict] = {}
        self.resolved: list[tuple[str, str, str]] = []

    def register(self, session_key: str, confirm_id: str, command: str, handler=None) -> None:
        self.pending[session_key] = {"confirm_id": confirm_id, "command": command}

    def get_pending(self, session_key: str) -> dict | None:
        entry = self.pending.get(session_key)
        return dict(entry) if entry else None

    def clear(self, session_key: str) -> None:
        self.pending.pop(session_key, None)

    async def resolve(self, session_key: str, confirm_id: str, choice: str) -> str | None:
        self.resolved.append((session_key, confirm_id, choice))
        self.pending.pop(session_key, None)
        return "✨ New conversation started."


SLASH_CONFIRM = SlashConfirmStub()


def get_scoped_secret(name, default=None, **_):
    return STUB_SECRETS.get(name, default)


def install_stubs() -> None:
    if "gateway.platforms.base" in sys.modules:
        return
    gateway = types.ModuleType("gateway")
    gateway.__path__ = []
    config = types.ModuleType("gateway.config")
    config.Platform = Platform
    config.HomeChannel = HomeChannel
    config.persist_home_channel = persist_home_channel
    platforms = types.ModuleType("gateway.platforms")
    platforms.__path__ = []
    base = types.ModuleType("gateway.platforms.base")
    base.BasePlatformAdapter = BasePlatformAdapter
    base.SendResult = SendResult
    base.ExecApprovalPrompt = ExecApprovalPrompt
    base.cache_image_from_bytes_async = cache_image_from_bytes_async
    shared = types.ModuleType("gateway.platforms._shared")
    shared.get_scoped_secret = get_scoped_secret
    event = types.ModuleType("gateway.platforms.event")
    event.MessageEvent = MessageEvent
    event.MessageType = MessageType
    event.ProcessingOutcome = ProcessingOutcome
    session_context = types.ModuleType("gateway.session_context")
    session_context.get_session_env = get_session_env
    tools = types.ModuleType("tools")
    tools.__path__ = []
    slash_confirm = types.ModuleType("tools.slash_confirm")
    slash_confirm.DEFAULT_TIMEOUT_SECONDS = 300
    slash_confirm.clear = SLASH_CONFIRM.clear
    slash_confirm.register = SLASH_CONFIRM.register
    slash_confirm.get_pending = SLASH_CONFIRM.get_pending
    slash_confirm.resolve = SLASH_CONFIRM.resolve
    exec_approval = types.ModuleType("gateway.platforms.base_exec_approval")
    exec_approval.approval_timeout_seconds = lambda: 300
    approval = types.ModuleType("tools.approval")
    approval.resolve_gateway_approval = resolve_gateway_approval
    approval.observe_gateway_settle = observe_gateway_settle
    clarify = types.ModuleType("tools.clarify_gateway")
    clarify.resolve_gateway_clarify = CLARIFY.resolve
    clarify.mark_awaiting_text = CLARIFY.mark_awaiting_text
    clarify.get_pending = CLARIFY.get_pending
    clarify.attempt_text_response = CLARIFY.attempt
    clarify.TEXT_RESOLVED = "resolved"
    clarify.get_clarify_timeout = lambda: CLARIFY.timeout
    clarify_tool = types.ModuleType("tools.clarify_tool")
    clarify_tool.strip_recommended = lambda text: str(text).strip().removesuffix("(Recommended)").strip()
    hermes_cli = types.ModuleType("hermes_cli")
    hermes_cli.__path__ = []
    commands_platforms = types.ModuleType("hermes_cli.commands_platforms")
    commands_platforms._gateway_available_commands = lambda: [
        SimpleNamespace(name=name, describe=lambda name=name: name + " description", args_hint=hint)
        for name, hint in [
            ("status", ""),
            ("model", "[model|reset]"),
            ("undo", ""),
            *[
                (name, "")
                for name in [
                    "new",
                    "stop",
                    "start",
                    "topic",
                    "retry",
                    "bg",
                    "btw",
                    "queue",
                    "steer",
                    "goal",
                    "heartbeat",
                    "refine",
                    "review",
                    "loop",
                    "plan",
                    "moa",
                    "learn",
                    "init",
                    "blueprint",
                ]
            ],
        ]
    ]
    hermes_cli.commands_platforms = commands_platforms
    hermes_config = types.ModuleType("hermes_cli.config")
    hermes_config.read_raw_config = read_raw_config
    hermes_config.load_config = load_config
    hermes_config.save_config = save_config
    hermes_config.save_env_value = save_env_value
    hermes_config.get_config_path = get_config_path
    hermes_config.require_writable_config = require_writable_config
    hermes_config.require_env_writable = require_env_writable
    hermes_config.is_managed = lambda: "managed" in STUB_REFUSALS
    hermes_setup = types.ModuleType("hermes_cli.setup")
    hermes_setup.prompt = prompt
    sys.modules["hermes_cli.config"] = hermes_config
    sys.modules["hermes_cli.setup"] = hermes_setup
    sys.modules["hermes_cli"] = hermes_cli
    sys.modules["hermes_cli.commands_platforms"] = commands_platforms
    agent = types.ModuleType("agent")
    agent.__path__ = []
    i18n = types.ModuleType("agent.i18n")
    i18n.t = lambda key: key
    skill_utils = types.ModuleType("agent.skill_utils")

    def parse_frontmatter(text):
        frontmatter = {}
        lines = text.splitlines()
        if lines and lines[0].strip() == "---":
            for line in lines[1:]:
                if line.strip() == "---":
                    break
                key, sep, value = line.partition(":")
                if sep:
                    frontmatter[key.strip()] = value.strip()
        return frontmatter, text

    skill_utils.parse_frontmatter = parse_frontmatter
    sys.modules.update(
        {
            "tools.clarify_gateway": clarify,
            "tools.clarify_tool": clarify_tool,
            "agent": agent,
            "agent.i18n": i18n,
            "agent.skill_utils": skill_utils,
            "gateway": gateway,
            "gateway.config": config,
            "gateway.platforms": platforms,
            "gateway.platforms.base": base,
            "gateway.platforms._shared": shared,
            "gateway.platforms.event": event,
            "gateway.session_context": session_context,
            "tools": tools,
            "tools.approval": approval,
            "gateway.platforms.base_exec_approval": exec_approval,
            "tools.slash_confirm": slash_confirm,
        }
    )
    tools.slash_confirm = slash_confirm
    gateway.config = config
    gateway.platforms = platforms
    platforms.base = base
    platforms.event = event
