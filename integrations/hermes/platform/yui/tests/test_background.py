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
    assert background.start_or_get(("s", "t1"), "yui", start, now=10.0, running=False) == "hermes-1"
    assert background.start_or_get(("s", "t2"), "yui", start, now=10.0, running=False) == "hermes-2"


def test_get_refreshes_the_idle_clock_without_minting_a_missing_run():
    assert background.get(("s", "t")) is None
    background.start_or_get(("s", "t"), "yui", minted("hermes-1"), now=0.0, running=False)
    assert background.get(("s", "t"), now=100.0) == "hermes-1"
    assert background.pop_expired(now=270.0, ttl_s=180.0, max_inflight_ttl_s=600.0) == []
    assert background.pop_expired(now=280.0, ttl_s=180.0, max_inflight_ttl_s=600.0) == [("yui", "hermes-1")]


def test_active_turn_for_chat_is_the_newest_run_on_that_chat():
    background.start_or_get(("s", "t1"), "yui", minted("hermes-1"), now=10.0, running=False)
    background.start_or_get(("s", "t2"), "other", minted("hermes-2"), now=20.0, running=False)
    assert background.active_turn_for_chat("yui") == "hermes-1"
    assert background.active_turn_for_chat("missing") is None
    background.start_or_get(("s", "t3"), "yui", minted("hermes-3"), now=30.0, running=False)
    assert background.active_turn_for_chat("yui") == "hermes-3"


def test_pop_removes_the_run_and_returns_its_chat_and_turn_id():
    background.start_or_get(("s", "t"), "yui", minted("hermes-1"), now=10.0, running=False)
    assert background.pop(("s", "t")) == ("yui", "hermes-1")
    assert background.pop(("s", "t")) is None


def test_an_in_flight_run_outlives_the_idle_ttl_until_the_in_flight_cap():
    background.start_or_get(("s", "t"), "yui", minted("hermes-1"), now=0.0)
    assert background.pop_expired(now=180.0, ttl_s=180.0, max_inflight_ttl_s=600.0) == []
    assert background.pop_expired(now=599.9, ttl_s=180.0, max_inflight_ttl_s=600.0) == []
    assert background.pop_expired(now=600.0, ttl_s=180.0, max_inflight_ttl_s=600.0) == [("yui", "hermes-1")]


def test_mark_finished_starts_the_idle_ttl_and_never_goes_below_zero():
    background.start_or_get(("s", "t"), "yui", minted("hermes-1"), now=0.0)
    assert background.mark_finished(("s", "t"), now=100.0) == "hermes-1"
    assert background.mark_finished(("s", "t"), now=110.0) == "hermes-1"
    assert background.pop_expired(now=289.9, ttl_s=180.0, max_inflight_ttl_s=600.0) == []
    assert background.pop_expired(now=290.0, ttl_s=180.0, max_inflight_ttl_s=600.0) == [("yui", "hermes-1")]
