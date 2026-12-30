"""Registers the skills in the plugin's folder with the Hermes gateway."""

from __future__ import annotations

import logging
from pathlib import Path

from agent.skill_utils import parse_frontmatter

logger = logging.getLogger(__name__)

_PLATFORM_PREFIX = "yui-platform-"


def register_skills(ctx, root: Path) -> None:
    """Registers root/skills/* in name order; yui-platform-* is for whoever installs or tests the plugin."""
    skills = sorted((root / "skills").glob("*/SKILL.md"), key=lambda path: path.parent.name)
    for path in skills:
        name = path.parent.name
        if name.startswith(_PLATFORM_PREFIX):
            continue
        try:
            frontmatter, _ = parse_frontmatter(path.read_text(encoding="utf-8"))
            ctx.register_skill(name, path, frontmatter.get("description") or "")
        except Exception:
            logger.warning("YUI: failed to register skill %s", name, exc_info=True)
