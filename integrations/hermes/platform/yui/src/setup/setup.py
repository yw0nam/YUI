"""Configures the yui platform on a Hermes profile: ``hermes yui setup``, the key command, the gateway wizard."""

from __future__ import annotations

import argparse
import ast
import secrets
import sys

DEFAULT_PORT = 8646
TOOLSETS = ("hermes-cli", "delegation", "skills", "yui")
AFTER_SETUP = (
    "Print the key for YUI's Connection page: hermes yui key",
    "Restart the gateway for changes to take effect: hermes gateway restart",
)


def valid_port(text: str) -> int:
    """The one port check; it is an argparse ``type``, so a refusal is a usage error."""
    try:
        port = int(text)
    except ValueError:
        port = 0
    if not 1 <= port <= 65535:
        raise argparse.ArgumentTypeError(f"{text!r} is not a port from 1 to 65535")
    return port


def _section(parent: dict, name: str) -> dict:
    node = parent.get(name)
    if not isinstance(node, dict):
        node = parent[name] = {}
    return node


def _toolsets(value) -> list:
    """The saved entries; older Hermes builds saved the list as a string."""
    if isinstance(value, str) and value.lstrip().startswith("["):
        try:
            value = ast.literal_eval(value)
        except (ValueError, SyntaxError):
            return []
    return list(value) if isinstance(value, list) else []


def configure(port: int | None) -> bool:
    """Writes the platform's settings once; False, with nothing written, when Hermes refuses a write."""
    from gateway.platforms._shared import get_scoped_secret
    from hermes_cli.config import (
        get_config_path,
        is_managed,
        read_raw_config,
        require_env_writable,
        require_writable_config,
        save_config,
        save_env_value,
    )

    config = read_raw_config()
    platform = _section(_section(config, "platforms"), "yui")
    extra = _section(platform, "extra")
    new_key = not extra.get("key") and not get_scoped_secret("YUI_PLATFORM_KEY")
    try:
        if is_managed():
            raise RuntimeError("Hermes is managed by a package manager, which owns its config")
        require_writable_config(get_config_path())
        if new_key:
            require_env_writable("YUI_PLATFORM_KEY", "set")
    except (RuntimeError, ValueError) as exc:
        print(f"Nothing was changed: {exc}", file=sys.stderr)
        return False

    platform["enabled"] = True
    extra.setdefault("host", "127.0.0.1")
    if port is not None:
        extra["port"] = port
    else:
        extra.setdefault("port", DEFAULT_PORT)
    toolsets = _section(config, "platform_toolsets")
    entries = _toolsets(toolsets.get("yui"))
    toolsets["yui"] = entries + [name for name in TOOLSETS if name not in entries]
    shown = _section(_section(_section(config, "display"), "platforms"), "yui")
    shown["show_reasoning"] = False
    _section(shown, "runtime_footer")["enabled"] = False
    if new_key:
        save_env_value("YUI_PLATFORM_KEY", "yui-" + secrets.token_hex(16))
    save_config(config)
    return True


def key() -> str | None:
    """The key the adapter receives: the effective config's, else the secret route's."""
    from gateway.platforms._shared import get_scoped_secret
    from hermes_cli.config import load_config

    extra = ((load_config().get("platforms") or {}).get("yui") or {}).get("extra") or {}
    return extra.get("key") or get_scoped_secret("YUI_PLATFORM_KEY") or None


def interactive_setup() -> None:
    """The platform's ``setup_fn``: ``hermes gateway setup`` calls it with no arguments."""
    from hermes_cli.config import load_config
    from hermes_cli.setup import prompt

    extra = ((load_config().get("platforms") or {}).get("yui") or {}).get("extra") or {}
    answer = prompt("Port", str(extra.get("port") or DEFAULT_PORT))
    try:
        port = valid_port(answer)
    except argparse.ArgumentTypeError as exc:
        print(f"Nothing was changed: {exc}", file=sys.stderr)
        return
    if configure(port):
        print("\n".join(AFTER_SETUP))


def register_cli(parser) -> None:
    commands = parser.add_subparsers(dest="yui_command", required=True)
    setup = commands.add_parser("setup", help="Configure the YUI platform on this profile")
    setup.add_argument("--port", type=valid_port, help=f"Socket port (default {DEFAULT_PORT})")
    commands.add_parser("key", help="Print the key YUI's Connection page asks for")


def run(args) -> None:
    if args.yui_command == "setup":
        if not configure(args.port):
            sys.exit(1)
        print("\n".join(AFTER_SETUP))
    else:
        found = key()
        if not found:
            print("No key is set. Run: hermes yui setup", file=sys.stderr)
            sys.exit(1)
        print(found)
