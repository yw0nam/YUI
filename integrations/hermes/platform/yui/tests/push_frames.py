"""The push-frame fixtures shared with the OpenClaw channel plugin, and the check that a frame follows them."""

from __future__ import annotations

import json
from pathlib import Path

FIXTURES = json.loads((Path(__file__).resolve().parents[5] / "src/contract/push-frames.json").read_text())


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
