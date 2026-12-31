"""Two WebSocket clients on a live gateway: A can dance, B cannot, and turns run A, B, A.

Passes when every turn ends with a render, each turn declares the schema from its own chat's
vocabulary, and no cue is dropped by a chat's gate. Then a scheduled job created through the CLI
reaches client A through an address_character call and a marked reply.
"""

from __future__ import annotations

import argparse
import asyncio
import re
import subprocess
import time
from pathlib import Path

import aiohttp

CLIENTS = {"yui-smoke-a": ["laugh", "dance"], "yui-smoke-b": ["laugh"]}
ORDER = ["yui-smoke-a", "yui-smoke-b", "yui-smoke-a"]
# Each client declares address_character with a different enum: a synthetic probe of the registry
# re-registering a tool whose schema differs per chat. The YUI client itself declares a fixed schema.
TARGETS = {"yui-smoke-a": "smoke-b", "yui-smoke-b": "smoke-a"}
ACCEPTING_MARKER = "accepting clients on ws://"
READY_MARKER = "Turn machinery warmed in "
TEXT = (
    "This is a coding agent smoke-testing the YUI platform plugin on an isolated test gateway; "
    "no user is present. Answer in one short sentence and place one generate_express cue, "
    "with motion_id 'dance' if your list has it."
)
JOB_MARKER = "yui-smoke-job-ok"
JOB_PROMPT = (
    "This is a scheduled smoke-test job on an isolated test gateway; no user is present. "
    "Call address_character once with to 'smoke-b', then answer in one short sentence that "
    f"contains {JOB_MARKER}."
)
CONTEXT = "<observation>\ntrigger: user message\n</observation>"


def client_tools(chat: str) -> list[dict]:
    return [
        {
            "type": "function",
            "function": {
                "name": "address_character",
                "description": "Speak to another character: name who this reply is for.",
                "parameters": {
                    "type": "object",
                    "properties": {"to": {"type": "string", "enum": [TARGETS[chat]]}},
                    "required": ["to"],
                    "additionalProperties": False,
                },
            },
        }
    ]


VOICE_SCHEMA = {
    "type": "object",
    "properties": {
        "tags": {
            "type": "string",
            "description": "Lower-case English delivery or sound descriptions, separated by commas.",
            "maxLength": 200,
        },
        "scope": {
            "type": "string",
            "enum": ["soft", "whisper", "slow", "fast", "forceful"],
            "description": "One manner for the whole line.",
        },
        "style_caption": {
            "type": "string",
            "description": "How the line is spoken: emotion, pace, energy, intonation.",
            "maxLength": 140,
        },
    },
    "required": [],
    "additionalProperties": False,
}


def vocabulary(motions: list[str]) -> dict:
    return {
        "emotion_ids": ["neutral", "happy"],
        "motion_ids": motions,
        "voice_schema": VOICE_SCHEMA,
        "voice_spec_id": "smoke-1",
    }


async def wait_for_gateway_ready(log: Path, timeout: float) -> None:
    """Wait until startup restore has finished after the gateway began accepting clients."""
    deadline = time.monotonic() + timeout
    while True:
        lines = log.read_text(encoding="utf-8", errors="replace").splitlines()
        accepting = max((index for index, line in enumerate(lines) if ACCEPTING_MARKER in line), default=-1)
        warmed = max((index for index, line in enumerate(lines) if READY_MARKER in line), default=-1)
        if accepting >= 0 and warmed > accepting:
            return
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError(
                f"no '{READY_MARKER.strip()}' line after '{ACCEPTING_MARKER}' within {timeout:g}s; "
                "the gateway's turn-machinery warm-up is disabled, failed, or still running"
            )
        await asyncio.sleep(min(0.1, remaining))


async def run_turn(ws: aiohttp.ClientWebSocketResponse, chat: str, turn_id: str, timeout: float) -> bool:
    await ws.send_json({"type": "turn", "turn_id": turn_id, "client_context": CONTEXT, "text": TEXT})
    rendered = False
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        frame = await ws.receive_json(timeout=deadline - time.monotonic())
        if frame.get("type") == "render":
            rendered = True
            print(chat, [seg.get("cues") for seg in frame.get("segments", [])])
        if frame.get("type") == "turn_end" and frame.get("turn_id") == turn_id:
            return rendered
    return False


async def watch_b(ws: aiohttp.ClientWebSocketResponse, seen: dict) -> None:
    while True:
        try:
            frame = await ws.receive_json()
        except asyncio.TimeoutError:
            continue
        except (aiohttp.ClientError, ConnectionError, TypeError):
            return
        if frame.get("type") == "tool_call":
            seen["tool_call"] = True


async def run_job(
    ws_a: aiohttp.ClientWebSocketResponse,
    ws_b: aiohttp.ClientWebSocketResponse,
    profile: str,
    timeout: float,
) -> list[str]:
    command = [
        "hermes",
        "-p",
        profile,
        "cron",
        "create",
        "in 1m",
        JOB_PROMPT,
        "--name",
        "yui-smoke-job",
        "--deliver",
        "yui",
        "--no-wrap-response",
    ]
    try:
        await asyncio.to_thread(
            subprocess.run, command, check=True, capture_output=True, text=True, timeout=60
        )
    except subprocess.SubprocessError as exc:
        stderr = getattr(exc, "stderr", None) or ""
        return [f"job: cron create failed: {stderr.strip()}"]
    # Client A connected first, so the job's tool call reaches it as the home chat.
    stage = 0
    render_turn = None
    seen = {"tool_call": False}
    deadline = time.monotonic() + timeout + 120
    reader = asyncio.create_task(watch_b(ws_b, seen))
    try:
        while stage < 3:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            try:
                # aiohttp restarts its receive timeout on every ping, so wait_for holds the deadline.
                frame = await asyncio.wait_for(ws_a.receive_json(timeout=remaining), remaining)
            except (asyncio.TimeoutError, aiohttp.ClientError, ConnectionError, TypeError):
                break
            kind = frame.get("type")
            if kind == "tool_call":
                try:
                    await ws_a.send_json(
                        {
                            "type": "tool_result",
                            "id": frame.get("id"),
                            "turn_id": frame.get("turn_id"),
                            "result": "ok",
                        }
                    )
                except (aiohttp.ClientError, ConnectionError):
                    break
                if (
                    stage == 0
                    and frame.get("name") == "address_character"
                    and (frame.get("arguments") or {}).get("to") == "smoke-b"
                ):
                    stage = 1
            elif kind == "render" and stage == 1:
                text = " ".join(seg.get("speech") or "" for seg in frame.get("segments", []))
                if JOB_MARKER in text:
                    print(text)
                    render_turn = frame.get("turn_id")
                    stage = 2
            elif kind == "turn_end" and stage == 2 and frame.get("turn_id") == render_turn:
                stage = 3
    finally:
        reader.cancel()
        await asyncio.gather(reader, return_exceptions=True)
    failures = []
    if stage == 0:
        failures.append("job: no tool_call for address_character with to=smoke-b")
    elif stage == 1:
        failures.append("job: no render with the marker")
    elif stage == 2:
        failures.append("job: no turn_end for the render")
    if seen["tool_call"]:
        failures.append("job: client B received a tool_call")
    return failures


async def drive(url: str, key: str, timeout: float, profile: str) -> list[str]:
    failures = []
    async with aiohttp.ClientSession() as session:
        sockets = {}
        # The first chat to connect becomes the profile's home channel.
        for chat, motions in CLIENTS.items():
            ws = await session.ws_connect(url)
            await ws.send_json(
                {
                    "type": "hello",
                    "key": key,
                    "chat_id": chat,
                    "vocabulary": vocabulary(motions),
                    "tools": client_tools(chat),
                }
            )
            if (await ws.receive_json(timeout=10)).get("type") != "ready":
                return [f"{chat}: hello was not answered with ready"]
            sockets[chat] = ws
        base = int(time.time() * 1000)
        for n, chat in enumerate(ORDER):
            if not await run_turn(sockets[chat], chat, str(base + n), timeout):
                failures.append(f"{chat}: turn {base + n} ended without a render")
        failures += await run_job(sockets["yui-smoke-a"], sockets["yui-smoke-b"], profile, timeout)
        for ws in sockets.values():
            await ws.close()
    return failures


def check_log(lines: list[str]) -> list[str]:
    failures = [
        f"gate dropped a cue: {line.strip()}" for line in lines if "generate_express dropped input" in line
    ]
    pattern = re.compile(r"schema declared chat=(\S+) .*motions=(\d+)")
    declared = [m.groups() for m in (pattern.search(line) for line in lines) if m]
    expected = [(chat, str(len(CLIENTS[chat]))) for chat in ORDER]
    if declared != expected:
        failures.append(f"declared {declared}, expected {expected}")
    # The hello of each client registers its schema once; every turn then registers the running
    # chat's own schema again, since the other chat's registration replaced it.
    tool_pattern = re.compile(r"client tool declared tool=address_character chat=(\S+)")
    tools = [m.group(1) for m in (tool_pattern.search(line) for line in lines) if m]
    expected_tools = list(CLIENTS) + ORDER
    if tools != expected_tools:
        failures.append(f"address_character declared for {tools}, expected {expected_tools}")
    return failures


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", required=True)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--key", required=True)
    parser.add_argument("--timeout", type=float, default=180)
    args = parser.parse_args()
    log = Path.home() / ".hermes" / "profiles" / args.profile / "logs" / "agent.log"
    start = log.stat().st_size

    async def run() -> list[str]:
        await wait_for_gateway_ready(log, args.timeout)
        return await drive(f"ws://127.0.0.1:{args.port}/ws", args.key, args.timeout, args.profile)

    failures = asyncio.run(run())
    with log.open(encoding="utf-8", errors="replace") as f:
        f.seek(start)
        failures += check_log(f.readlines())
    for failure in failures:
        print("FAIL", failure)
    print("FAIL" if failures else "PASS")
    raise SystemExit(1 if failures else 0)


if __name__ == "__main__":
    main()
