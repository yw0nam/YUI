"""Validate pushed cues against the client vocabulary without blocking speech."""

from __future__ import annotations

from dataclasses import dataclass, field

from .voice_schema import readable_schema, voice_fault

EXPRESS_STRENGTHS = ("low", "medium", "high")


@dataclass
class Vocabulary:
    """What the client can currently render, as published in its hello."""

    emotion_ids: list[str] = field(default_factory=list)
    motion_ids: list[str] = field(default_factory=list)
    motion_hold: str | None = None
    voice_schema: dict | None = None
    voice_spec_id: str | None = None

    @classmethod
    def from_payload(cls, payload: object) -> Vocabulary:
        data = payload if isinstance(payload, dict) else {}

        def ids(key: str) -> list[str]:
            raw = data.get(key)
            return [i for i in raw or [] if isinstance(i, str) and i.strip()]

        spec_id = data.get("voice_spec_id")
        schema = readable_schema(data.get("voice_schema")) if isinstance(spec_id, str) else None
        raw_hold = data.get("motion_hold")
        motion_hold = raw_hold if raw_hold in ("sitting", "peeking") else None
        return cls(
            emotion_ids=ids("emotion_ids"),
            motion_ids=ids("motion_ids"),
            motion_hold=motion_hold,
            voice_schema=schema,
            voice_spec_id=spec_id if schema is not None else None,
        )


def validate_cue(args: dict, vocab: Vocabulary) -> dict:
    """Apply the gate to one ``generate_express`` call."""
    warnings: list[str] = []

    def text_arg(key: str) -> str | None:
        value = args.get(key)
        return value if isinstance(value, str) else None

    emotion_id = text_arg("emotion_id")
    applied_emotion = emotion_id
    if emotion_id is not None and emotion_id not in vocab.emotion_ids:
        warnings.append(f"emotion_id '{emotion_id}' not in live vocabulary (dropped)")
        applied_emotion = None

    motion_id = text_arg("motion_id")
    applied_motion = motion_id
    if motion_id is not None:
        if vocab.motion_hold is not None:
            warnings.append(f"motion_id '{motion_id}' dropped: the body holds its {vocab.motion_hold} pose")
            applied_motion = None
        elif motion_id not in vocab.motion_ids:
            warnings.append(f"motion_id '{motion_id}' not in live vocabulary (dropped)")
            applied_motion = None

    applied_strength: str | None = None
    if "strength" in args:
        value = args["strength"]
        if applied_emotion is None:
            warnings.append("strength needs an emotion_id in the same cue (dropped)")
        elif value not in EXPRESS_STRENGTHS:
            warnings.append(f"strength '{value}' is not low, medium or high (dropped)")
        else:
            applied_strength = value

    applied_voice: dict | None = None
    applied_voice_id: str | None = None
    voice_warning: str | None = None
    if "voice" in args:
        if vocab.voice_schema is None:
            voice_warning = "voice is not offered by the live vocabulary (dropped)"
        else:
            fault = voice_fault(vocab.voice_schema, args["voice"])
            if fault is not None:
                voice_warning = f"{fault} (dropped)"
        if voice_warning is None:
            applied_voice = args["voice"]
            applied_voice_id = vocab.voice_spec_id
        else:
            warnings.append(voice_warning)

    result = {
        "ok": True,
        "accepted": {
            "emotion_id": applied_emotion,
            "motion_id": applied_motion,
            "strength": applied_strength,
            "voice": applied_voice,
            "voice_spec_id": applied_voice_id,
        },
        "warnings": warnings,
    }
    if voice_warning is not None and vocab.voice_schema is not None:
        result["voice_schema"] = vocab.voice_schema
    return result


def cue_of(accepted: dict) -> dict:
    """The render-payload cue for an accepted result — absent fields are omitted."""
    return {k: v for k, v in accepted.items() if v is not None}
