"""The WebSocket frame fixtures shared with the OpenClaw channel plugin, and the check that a frame follows them."""

from __future__ import annotations

import json
import re
from pathlib import Path

FIXTURES = json.loads(
    (Path(__file__).resolve().parents[5] / "src/contract/websocket-frames.json").read_text()
)
MANIFEST = Path(__file__).resolve().parents[1] / "plugin.yaml"
PLUGIN_VERSION = re.search(r"^version: (.+)$", MANIFEST.read_text(encoding="utf-8"), re.MULTILINE).group(1)
# A fixture hello is a same-release hello, so no case gains a warning.
FIXTURES["client"]["hello"]["version"] = PLUGIN_VERSION
FIXTURES["backend"]["ready"]["version"] = PLUGIN_VERSION


def check_backend_frame(frame: dict) -> None:
    """A frame of a type the fixtures cover carries every non-optional field of its canonical frame, as the same JSON type."""
    canonical = FIXTURES["backend"].get(frame.get("type"))
    if canonical is None:
        return
    for name, value in canonical.items():
        if name in FIXTURES["optional"]:
            continue
        assert name in frame, f"{frame['type']} frame lacks {name}"
        assert type(frame[name]) is type(value), f"{frame['type']}.{name} is {type(frame[name]).__name__}"
