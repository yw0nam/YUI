"""The expression-cue gate: unknown ids drop, the call still succeeds."""

from __future__ import annotations

import pytest
from websocket_frames import FIXTURES
from yui.src.express.gate import Vocabulary, cue_of, validate_cue


def vocab(**overrides) -> Vocabulary:
    base = {
        "emotion_ids": ["happy", "sad"],
        "motion_ids": ["dance"],
    }
    base.update(overrides)
    return Vocabulary(**base)


def voice_cases():
    """Every shared accept and reject value, run through the gate's public entry."""
    cases = []
    for index, example in enumerate(FIXTURES["voice_examples"]):
        for kept, name in ((True, "accept"), (False, "reject")):
            for position, value in enumerate(example[name]):
                cases.append(
                    pytest.param(example["schema"], value, kept, id=f"example{index}-{name}{position}")
                )
    return cases


@pytest.mark.parametrize("schema, value, kept", voice_cases())
def test_a_cue_voice_is_checked_against_the_chat_schema(schema, value, kept):
    result = validate_cue(
        {"emotion_id": "happy", "voice": value},
        Vocabulary(emotion_ids=["happy"], voice_schema=schema, voice_spec_id="spec-1"),
    )
    assert result["accepted"]["emotion_id"] == "happy"
    if kept:
        assert result["accepted"].get("voice") == value
        assert result["accepted"].get("voice_spec_id") == "spec-1"
        assert result["warnings"] == []
    else:
        assert result["accepted"].get("voice") is None
        assert result["accepted"].get("voice_spec_id") is None
        assert len(result["warnings"]) == 1
        assert result["warnings"][0].startswith("voice")
        assert result["warnings"][0].endswith("(dropped)")
        assert result.get("voice_schema") == schema


def test_an_invalid_voice_warns_with_its_first_violation_and_the_chats_schema():
    schema = FIXTURES["voice_examples"][0]["schema"]
    result = validate_cue(
        {"emotion_id": "happy", "voice": {"tags": ["😆", "🙂"]}},
        Vocabulary(emotion_ids=["happy"], voice_schema=schema, voice_spec_id="spec-1"),
    )
    assert result["accepted"] == {
        "emotion_id": "happy",
        "motion_id": None,
        "strength": None,
        "voice": None,
        "voice_spec_id": None,
    }
    assert result["warnings"] == ["voice.tags[1] is not an allowed value (dropped)"]
    assert result["voice_schema"] == schema


def test_a_non_string_voice_tag_warns_that_it_is_not_a_string():
    schema = FIXTURES["voice_examples"][0]["schema"]
    result = validate_cue(
        {"emotion_id": "happy", "voice": {"tags": ["😆", 1]}},
        Vocabulary(emotion_ids=["happy"], voice_schema=schema, voice_spec_id="spec-1"),
    )
    assert result["warnings"] == ["voice.tags[1] is not a string (dropped)"]


def test_a_chat_with_no_voice_schema_drops_the_voice():
    result = validate_cue({"emotion_id": "happy", "voice": {"tags": ["👂"]}}, vocab())
    assert result["accepted"]["emotion_id"] == "happy"
    assert result["accepted"].get("voice") is None
    assert result["warnings"] == ["voice is not offered by the live vocabulary (dropped)"]
    assert "voice_schema" not in result


def test_an_unreadable_voice_schema_is_dropped_at_intake():
    schema = FIXTURES["voice_examples"][0]["schema"]
    readable = Vocabulary.from_payload({"voice_schema": schema, "voice_spec_id": "spec-1"})
    assert readable.voice_schema == schema
    assert readable.voice_spec_id == "spec-1"
    malformed = [
        {"voice_schema": None, "voice_spec_id": "spec-1"},
        {"voice_schema": {"properties": "tags", "required": []}, "voice_spec_id": "spec-1"},
        {"voice_schema": {"properties": {}, "required": "tags"}, "voice_spec_id": "spec-1"},
        {
            "voice_schema": {"properties": {"tags": {"type": "integer"}}, "required": []},
            "voice_spec_id": "spec-1",
        },
        {
            "voice_schema": {"properties": {"tags": {"type": "array"}}, "required": []},
            "voice_spec_id": "spec-1",
        },
        {
            "voice_schema": {"properties": {"tags": {"type": "string", "maxLength": "200"}}, "required": []},
            "voice_spec_id": "spec-1",
        },
        {
            "voice_schema": {
                "properties": {
                    "tags": {"type": "array", "items": {"type": "string", "enum": ["a"]}, "maxItems": "4"}
                },
                "required": [],
            },
            "voice_spec_id": "spec-1",
        },
        {
            "voice_schema": {"properties": {"tags": {"type": "string", "enum": [1]}}, "required": []},
            "voice_spec_id": "spec-1",
        },
        {
            "voice_schema": {
                "properties": {"tags": {"type": "array", "items": {"type": "string", "enum": [1]}}},
                "required": [],
            },
            "voice_spec_id": "spec-1",
        },
        {"voice_schema": schema, "voice_spec_id": 5},
    ]
    for payload in malformed:
        unreadable = Vocabulary.from_payload(payload)
        assert unreadable.voice_schema is None
        assert unreadable.voice_spec_id is None


def test_known_ids_pass_through():
    result = validate_cue({"emotion_id": "happy", "motion_id": "dance"}, vocab())
    assert result["ok"] is True
    assert result["warnings"] == []
    assert result["accepted"]["emotion_id"] == "happy"
    assert result["accepted"]["motion_id"] == "dance"


def test_unknown_emotion_id_is_dropped_with_a_warning():
    result = validate_cue({"emotion_id": "smug"}, vocab())
    assert result["ok"] is True
    assert result["accepted"]["emotion_id"] is None
    assert result["warnings"] == ["emotion_id 'smug' not in live vocabulary (dropped)"]


def test_unknown_motion_id_is_dropped_with_a_warning():
    result = validate_cue({"motion_id": "moonwalk"}, vocab())
    assert result["accepted"]["motion_id"] is None
    assert result["warnings"] == ["motion_id 'moonwalk' not in live vocabulary (dropped)"]


@pytest.mark.parametrize("strength", ["low", "medium", "high"])
def test_a_strength_in_scale_passes_beside_an_applied_emotion(strength):
    result = validate_cue({"emotion_id": "happy", "strength": strength}, vocab())
    assert result["warnings"] == []
    assert cue_of(result["accepted"]) == {"emotion_id": "happy", "strength": strength}


@pytest.mark.parametrize(
    "strength, warning",
    [
        ("loud", "strength 'loud' is not low, medium or high (dropped)"),
        (5, "strength '5' is not low, medium or high (dropped)"),
    ],
)
def test_a_strength_outside_the_scale_is_dropped_with_a_warning(strength, warning):
    result = validate_cue({"emotion_id": "happy", "strength": strength}, vocab())
    assert result["accepted"]["emotion_id"] == "happy"
    assert result["accepted"].get("strength") is None
    assert result["warnings"] == [warning]


def test_a_strength_with_no_emotion_is_dropped_with_a_warning():
    result = validate_cue({"strength": "low"}, vocab())
    assert result["accepted"].get("strength") is None
    assert result["warnings"] == ["strength needs an emotion_id in the same cue (dropped)"]


def test_a_strength_beside_a_dropped_emotion_is_dropped_too():
    result = validate_cue({"emotion_id": "smug", "strength": "low"}, vocab())
    assert result["accepted"]["emotion_id"] is None
    assert result["accepted"].get("strength") is None
    assert result["warnings"] == [
        "emotion_id 'smug' not in live vocabulary (dropped)",
        "strength needs an emotion_id in the same cue (dropped)",
    ]


def test_cue_of_omits_absent_fields():
    result = validate_cue({"emotion_id": "happy"}, vocab())
    assert cue_of(result["accepted"]) == {"emotion_id": "happy"}


def test_an_empty_call_applies_nothing():
    result = validate_cue({}, vocab())
    assert cue_of(result["accepted"]) == {}
    assert result["ok"] is True


def test_a_vocabulary_renders_nothing_until_the_client_publishes_one():
    assert Vocabulary().emotion_ids == []
    assert Vocabulary().motion_ids == []


def test_an_empty_published_list_stays_empty():
    v = Vocabulary.from_payload({"emotion_ids": [], "motion_ids": None})
    assert v.emotion_ids == []
    assert v.motion_ids == []


def test_blank_and_non_string_ids_are_dropped():
    v = Vocabulary.from_payload({"emotion_ids": ["happy", "  ", 3], "motion_ids": ["idle"]})
    assert v.emotion_ids == ["happy"]
    assert v.motion_ids == ["idle"]


def test_vocabulary_from_payload_takes_the_published_ids():
    v = Vocabulary.from_payload({"emotion_ids": ["happy"], "motion_ids": ["dance"]})
    assert v.emotion_ids == ["happy"]
    assert v.motion_ids == ["dance"]


@pytest.mark.parametrize(
    "raw, expected",
    [("sitting", "sitting"), ("peeking", "peeking"), ("standing", None), (5, None), (None, None)],
)
def test_vocabulary_from_payload_reads_motion_hold(raw, expected):
    v = Vocabulary.from_payload({"motion_hold": raw})
    assert hasattr(v, "motion_hold")
    assert v.motion_hold == expected


@pytest.mark.parametrize("hold", ["sitting", "peeking"])
def test_a_motion_id_under_a_held_pose_is_dropped_and_warned(hold):
    held = Vocabulary.from_payload({"emotion_ids": ["happy"], "motion_ids": ["dance"], "motion_hold": hold})
    result = validate_cue({"emotion_id": "happy", "motion_id": "dance"}, held)
    accepted = result.get("accepted")
    assert accepted is not None
    assert accepted["emotion_id"] == "happy"
    assert accepted["motion_id"] is None
    assert result["warnings"] == [f"motion_id 'dance' dropped: the body holds its {hold} pose"]


def test_the_hold_check_wins_over_an_unknown_motion_id():
    held = Vocabulary.from_payload(
        {"emotion_ids": ["happy"], "motion_ids": ["dance"], "motion_hold": "sitting"}
    )
    result = validate_cue({"motion_id": "moonwalk"}, held)
    assert result["warnings"] == ["motion_id 'moonwalk' dropped: the body holds its sitting pose"]


def test_the_gate_reports_accepted_not_applied():
    result = validate_cue({"emotion_id": "happy"}, vocab())
    assert set(result) == {"ok", "accepted", "warnings"}
