"""YUI platform plugin: the client WebSocket, the cue tool, and the delegation hooks."""

from __future__ import annotations

import importlib.util
import logging

logger = logging.getLogger(__name__)

__all__ = ["register"]

_PLATFORM_HINT = (
    "You are speaking through YUI, an on-screen VRM character. Each turn arrives as a "
    "<client_context> block followed by the user's words; the block is client-injected context, "
    "not something the user typed. Reply with the words to say out loud — no markdown, no lists, "
    "no stage directions. Call generate_express once per reply to place facial expression and body "
    "motion cues on the sentences you are about to speak, plus voice direction when the tool offers "
    "it; never write expression "
    "cues into the speech itself. The user hears nothing while a turn runs, so when a delegation "
    "tool is available, work that needs more than a few tool calls and can run on its own goes to a "
    "background delegation even when you could do it yourself in this turn: delegate it, say in one "
    "sentence what you started, and end the turn. The user can keep talking, and the result comes "
    "back for you to report when it finishes. Reply with [SILENT] when the turn does not deserve a "
    "spoken answer."
)


def check_requirements() -> bool:
    """The socket server needs aiohttp; the probe stays passive."""
    return importlib.util.find_spec("aiohttp") is not None


def validate_config(config) -> bool:
    """Host and port have defaults; the key is checked when the platform starts."""
    return True


def is_connected(config) -> bool:
    """Configured when the platform block enables it or Hermes's secret route holds a key."""
    from gateway.platforms._shared import get_scoped_secret

    extra = getattr(config, "extra", {}) or {}
    return bool(extra.get("enabled")) or bool(get_scoped_secret("YUI_PLATFORM_KEY"))


def register(ctx) -> None:
    from .src.activity import delegations, reasoning, tool_status, usage
    from .src.express import tools
    from .src.express.gate import Vocabulary
    from .src.speech import speech
    from .src.tools import registry

    tools.set_context(ctx)
    registry.set_context(ctx)
    try:
        tools.declare(Vocabulary())
    except Exception:
        logger.warning("YUI: failed to declare generate_express", exc_info=True)
    for hook, callback in (
        ("subagent_start", delegations.on_subagent_start),
        ("subagent_stop", delegations.on_subagent_stop),
        ("on_stream_delta", reasoning.on_stream_delta),
        ("on_stream_delta", speech.on_stream_delta),
        ("pre_tool_call", tool_status.on_pre_tool_call),
        ("post_tool_call", tool_status.on_post_tool_call),
        ("post_api_request", usage.on_post_api_request),
    ):
        try:
            ctx.register_hook(hook, callback)
        except Exception:
            logger.warning("YUI: failed to register the %s hook", hook, exc_info=True)
    try:
        from .src.setup.setup import interactive_setup
        from .src.transport.adapter import YuiAdapter

        ctx.register_platform(
            name="yui",
            label="YUI",
            adapter_factory=lambda cfg: YuiAdapter(cfg),
            check_fn=check_requirements,
            validate_config=validate_config,
            is_connected=is_connected,
            required_env=[],
            install_hint="Needs aiohttp (pip install aiohttp)",
            emoji="\U0001f9cd",
            allow_update_command=False,
            platform_hint=_PLATFORM_HINT,
            cron_deliver_env_var="YUI_HOME_CHANNEL",
            setup_fn=interactive_setup,
        )
    except Exception:
        logger.warning("YUI: failed to register platform adapter", exc_info=True)
    try:
        from .src.setup.setup import register_cli, run

        ctx.register_cli_command(
            name="yui", help="Set up the YUI platform", setup_fn=register_cli, handler_fn=run
        )
    except Exception:
        logger.warning("YUI: failed to register the yui command", exc_info=True)
