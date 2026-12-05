"""The published voice schema's intake shape, and the first fault in a cue's voice."""

from __future__ import annotations


def readable_schema(payload: object) -> dict | None:
    """The published voice schema when it is of the plugin's subset, else None."""
    if not isinstance(payload, dict):
        return None
    properties = payload.get("properties")
    required = payload.get("required")
    if not isinstance(properties, dict):
        return None
    if not isinstance(required, list) or not all(isinstance(name, str) for name in required):
        return None
    for prop in properties.values():
        if not isinstance(prop, dict):
            return None
        if prop.get("type") == "string":
            limit = prop.get("maxLength")
            if "maxLength" in prop and (not isinstance(limit, int) or isinstance(limit, bool)):
                return None
            allowed = prop.get("enum")
            if "enum" in prop and (
                not isinstance(allowed, list) or not all(isinstance(entry, str) for entry in allowed)
            ):
                return None
            continue
        items = prop.get("items")
        if prop.get("type") != "array" or not isinstance(items, dict):
            return None
        allowed = items.get("enum")
        if not isinstance(allowed, list) or not all(isinstance(entry, str) for entry in allowed):
            return None
        limit = prop.get("maxItems")
        if "maxItems" in prop and (not isinstance(limit, int) or isinstance(limit, bool)):
            return None
    return payload


def voice_fault(schema: dict, value: object) -> str | None:
    """The first rule of the subset that ``value`` breaks, or None when it is valid."""
    if not isinstance(value, dict):
        return "voice is not an object"
    properties = schema.get("properties") or {}
    for key in value:
        if key not in properties:
            return f"voice.{key} is not a known field"
    for name in schema.get("required") or []:
        if name not in value:
            return f"voice.{name} is required"
    for name, prop in properties.items():
        if name not in value:
            continue
        field = f"voice.{name}"
        item = value[name]
        if prop.get("type") == "string":
            if not isinstance(item, str):
                return f"{field} is not a string"
            limit = prop.get("maxLength")
            if isinstance(limit, int) and len(item) > limit:
                return f"{field} is longer than {limit} characters"
            allowed = prop.get("enum")
            if isinstance(allowed, list) and item not in allowed:
                return f"{field} is not an allowed value"
            continue
        if not isinstance(item, list):
            return f"{field} is not an array"
        limit = prop.get("maxItems")
        if isinstance(limit, int) and len(item) > limit:
            return f"{field} has more than {limit} items"
        allowed = (prop.get("items") or {}).get("enum") or []
        for index, entry in enumerate(item):
            if not isinstance(entry, str):
                return f"{field}[{index}] is not a string"
            if entry not in allowed:
                return f"{field}[{index}] is not an allowed value"
    return None
