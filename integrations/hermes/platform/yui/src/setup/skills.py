"""Registers the plugin's shared skills with the Hermes gateway."""

from __future__ import annotations

import logging
from pathlib import Path

logger = logging.getLogger(__name__)

_PLATFORM_PREFIX = "yui-platform-"


def register_skills(ctx, root: Path) -> None:
    """Registers each shared skill under root/skills in name order, skipping the installer's skills."""
    skills = sorted((root / "skills").glob("*/SKILL.md"), key=lambda path: path.parent.name)
    for path in skills:
        name = path.parent.name
        if name.startswith(_PLATFORM_PREFIX):
            continue
        try:
            ctx.register_skill(name, path)
        except Exception:
            logger.warning("YUI: failed to register skill %s", name, exc_info=True)
