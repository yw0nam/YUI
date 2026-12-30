"""Background runs: the minted turn id of a run that has no client turn, kept apart from turns."""

from __future__ import annotations

import pytest
from yui.src.turns import background


@pytest.fixture(autouse=True)
def clean():
    background.clear()
    yield
    background.clear()


def minted(*ids: str):
    source = iter(ids)
    return lambda: next(source)


def test_a_run_mints_once_and_reuses_its_turn_id():
    start = minted("hermes-1", "hermes-2")
    first = background.start_or_get(("s", "t"), "yui", start, now=10.0)
    second = background.start_or_get(("s", "t"), "yui", start, now=11.0)
    assert (first, second) == ("hermes-1", "hermes-1")


def test_separate_runs_mint_separate_turn_ids():
    start = minted("hermes-1", "hermes-2")
    assert background.start_or_get(("s", "t1"), "yui", start, now=10.0) == "hermes-1"
    assert background.start_or_get(("s", "t2"), "yui", start, now=10.0) == "hermes-2"


def test_get_returns_the_turn_id_without_minting_a_missing_one():
    assert background.get(("s", "t")) is None
    background.start_or_get(("s", "t"), "yui", minted("hermes-1"), now=10.0)
    assert background.get(("s", "t"), now=20.0) == "hermes-1"


def test_get_refreshes_the_idle_clock():
    background.start_or_get(("s", "t"), "yui", minted("hermes-1"), now=0.0)
    assert background.get(("s", "t"), now=100.0) == "hermes-1"
    assert background.pop_expired(now=270.0, ttl_s=180.0) == []
    assert background.pop_expired(now=280.0, ttl_s=180.0) == [("yui", "hermes-1")]


def test_active_turn_for_chat_is_the_newest_run_on_that_chat():
    background.start_or_get(("s", "t1"), "yui", minted("hermes-1"), now=10.0)
    background.start_or_get(("s", "t2"), "other", minted("hermes-2"), now=20.0)
    assert background.active_turn_for_chat("yui") == "hermes-1"
    assert background.active_turn_for_chat("missing") is None
    background.start_or_get(("s", "t3"), "yui", minted("hermes-3"), now=30.0)
    assert background.active_turn_for_chat("yui") == "hermes-3"


def test_pop_removes_the_run_and_returns_its_chat_and_turn_id():
    background.start_or_get(("s", "t"), "yui", minted("hermes-1"), now=10.0)
    assert background.pop(("s", "t")) == ("yui", "hermes-1")
    assert background.pop(("s", "t")) is None


def test_pop_active_for_chat_takes_only_the_newest_run_of_that_chat():
    background.start_or_get(("s", "t1"), "yui", minted("hermes-1"), now=10.0)
    background.start_or_get(("s", "t2"), "yui", minted("hermes-2"), now=20.0)
    background.start_or_get(("s", "t3"), "other", minted("hermes-3"), now=30.0)
    assert background.pop_active_for_chat("yui") == "hermes-2"
    assert background.active_turn_for_chat("yui") == "hermes-1"
    assert background.active_turn_for_chat("other") == "hermes-3"
    assert background.pop_active_for_chat("yui") == "hermes-1"
    assert background.pop_active_for_chat("yui") is None


def test_pop_chat_takes_every_run_of_that_chat_newest_first_and_leaves_others():
    background.start_or_get(("s", "t1"), "yui", minted("hermes-1"), now=10.0)
    background.start_or_get(("s", "t2"), "other", minted("hermes-2"), now=20.0)
    background.start_or_get(("s", "t3"), "yui", minted("hermes-3"), now=30.0)
    assert background.pop_chat("yui") == ["hermes-3", "hermes-1"]
    assert background.pop_chat("yui") == []
    assert background.active_turn_for_chat("other") == "hermes-2"


def test_pop_expired_takes_runs_idle_for_the_ttl_and_leaves_fresher_ones():
    background.start_or_get(("s", "t1"), "yui", minted("hermes-1"), now=0.0)
    background.start_or_get(("s", "t2"), "other", minted("hermes-2"), now=20.0)
    assert background.pop_expired(now=179.9, ttl_s=180.0) == []
    assert background.pop_expired(now=190.0, ttl_s=180.0) == [("yui", "hermes-1")]
    assert background.pop_expired(now=190.0, ttl_s=180.0) == []
    assert background.pop_expired(now=199.9, ttl_s=180.0) == []
    assert background.pop_expired(now=200.0, ttl_s=180.0) == [("other", "hermes-2")]


def test_clear_removes_every_run():
    background.start_or_get(("s", "t"), "yui", minted("hermes-1"), now=10.0)
    background.clear()
    assert background.active_turn_for_chat("yui") is None
