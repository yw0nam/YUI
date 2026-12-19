"""The generate_express tool: one call per reply carrying every cue in speaking order."""

from __future__ import annotations

import json

import pytest
from gateway_stub import STUB_ENV
from yui.src.express import tools
from yui.src.express.gate import Vocabulary
from yui.src.express.segments import Placement
from yui.src.turns import state

IRODORI_VOICE = {
    "type": "object",
    "properties": {
        "tags": {
            "type": "array",
            "description": "😆 = joyfully; 👂 = whisper. A repeat intensifies.",
            "items": {"type": "string", "enum": ["😆", "👂"]},
            "maxItems": 4,
        },
        "caption": {
            "type": "string",
            "description": "One short sentence on how the voice should sound, never the words to say.",
            "maxLength": 200,
        },
    },
    "required": [],
    "additionalProperties": False,
}


@pytest.fixture(autouse=True)
def clean():
    state.reset("yui")
    STUB_ENV["HERMES_SESSION_CHAT_ID"] = "yui"
    yield
    state.reset("yui")
    STUB_ENV.pop("HERMES_SESSION_CHAT_ID", None)


def cues_property(vocab: Vocabulary) -> dict:
    return tools.build_schema(vocab)["parameters"]["properties"]["cues"]


def test_the_tool_takes_one_list_of_cues():
    schema = tools.build_schema(Vocabulary())
    assert schema["parameters"]["required"] == ["cues"]
    assert cues_property(Vocabulary())["type"] == "array"


def test_each_cue_carries_the_published_ids_as_enums():
    fields = cues_property(Vocabulary(emotion_ids=["happy", "sad"], motion_ids=["dance"]))["items"]
    assert fields["properties"]["emotion_id"]["enum"] == ["happy", "sad"]
    assert fields["properties"]["motion_id"]["enum"] == ["dance"]
    assert fields["additionalProperties"] is False


def test_a_cue_names_the_sentence_it_is_placed_before():
    fields = cues_property(Vocabulary())["items"]
    assert "sentence" in fields["properties"]
    assert "opening words" in fields["properties"]["sentence"]["description"]


def test_the_cue_offers_strength_only_with_emotions():
    fields = cues_property(Vocabulary(emotion_ids=["happy"], motion_ids=[]))["items"]
    assert fields["properties"].get("strength") == {
        "type": "string",
        "description": "how strongly emotion_id shows; send it with emotion_id in the same cue; omit for the full expression",
        "enum": ["low", "medium", "high"],
    }
    empty = cues_property(Vocabulary(emotion_ids=[], motion_ids=["dance"]))["items"]
    assert "strength" not in empty["properties"]


def test_the_description_asks_for_one_call_per_reply():
    description = tools.build_schema(Vocabulary())["description"]
    assert "once per reply" in description
    assert "never" in description


def test_an_empty_emotion_vocabulary_drops_emotion_from_the_schema_and_the_description():
    vocab = Vocabulary(emotion_ids=[], motion_ids=["dance"])
    assert "emotion_id" not in cues_property(vocab)["items"]["properties"]
    assert "facial expression" not in tools.build_schema(vocab)["description"]


def test_an_empty_motion_vocabulary_drops_motion_from_the_schema_and_the_description():
    schema = tools.build_schema(Vocabulary(emotion_ids=["happy"], motion_ids=[]))
    assert (
        "motion_id"
        not in cues_property(Vocabulary(emotion_ids=["happy"], motion_ids=[]))["items"]["properties"]
    )
    assert "body motion" not in schema["description"]


def test_the_tool_declares_the_chats_voice_schema_and_names_voice_in_its_description():
    vocab = Vocabulary.from_payload({"voice_schema": IRODORI_VOICE, "voice_spec_id": "irodori-1"})
    voice = cues_property(vocab)["items"]["properties"].get("voice")
    assert voice == {
        **IRODORI_VOICE,
        "description": "how the speech around this call is spoken; omit it for a plain reading",
    }
    assert "voice" in tools.build_schema(vocab)["description"]


def test_a_chat_with_no_readable_voice_schema_gets_no_voice_and_no_voice_channel():
    malformed = {
        "type": "object",
        "properties": {"tags": {"type": "integer", "description": "A tag."}},
        "required": [],
        "additionalProperties": False,
    }
    vocab = Vocabulary.from_payload({"voice_schema": malformed, "voice_spec_id": "spec-1"})
    assert "voice" not in cues_property(vocab)["items"]["properties"]
    assert "voice" not in tools.build_schema(vocab)["description"]


def test_the_handler_buffers_every_gated_cue_with_its_sentence():
    state.set_vocabulary("yui", Vocabulary(emotion_ids=["happy"], motion_ids=["idle"]))
    tools.handler({"cues": [{"emotion_id": "happy", "sentence": "One"}, {"motion_id": "idle"}]})
    assert state.pop_cues("yui") == [
        Placement({"emotion_id": "happy"}, "One"),
        Placement({"motion_id": "idle"}, ""),
    ]


def test_the_handler_drops_an_unknown_id_and_still_succeeds():
    state.set_vocabulary("yui", Vocabulary(emotion_ids=["happy"], motion_ids=[]))
    result = json.loads(tools.handler({"cues": [{"emotion_id": "smug", "sentence": "One"}]}))
    assert result["ok"] is True
    assert result["cues"][0]["warnings"] == ["emotion_id 'smug' not in live vocabulary (dropped)"]
    assert state.pop_cues("yui") == []


def test_a_call_with_no_cues_succeeds_and_buffers_nothing():
    result = json.loads(tools.handler({}))
    assert result["ok"] is True
    assert state.pop_cues("yui") == []


def test_a_motion_id_under_a_held_pose_is_not_buffered():
    state.set_vocabulary(
        "yui",
        Vocabulary.from_payload(
            {"emotion_ids": ["happy"], "motion_ids": ["idle"], "motion_hold": "sitting"}
        ),
    )
    result = json.loads(tools.handler({"cues": [{"motion_id": "idle", "sentence": "One"}]}))
    cue_result = result["cues"][0]
    assert cue_result.get("accepted") is not None
    assert cue_result["accepted"]["motion_id"] is None
    assert cue_result["warnings"] == ["motion_id 'idle' dropped: the body holds its sitting pose"]
    assert state.pop_cues("yui") == []
