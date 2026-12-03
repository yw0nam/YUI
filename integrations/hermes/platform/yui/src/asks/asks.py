"""Open Asks; every call runs on the adapter's event loop."""

from collections.abc import Callable
from dataclasses import dataclass


@dataclass
class Ask:
    frame: dict
    resolve: Callable[[dict[str, dict]], None]
    expires_at: float | None


def _valid_question_answer(question: dict, raw: object) -> bool:
    if not isinstance(raw, dict):
        return False
    choice_ids = frozenset(c["id"] for c in question.get("choices", []))
    multiple = bool(question.get("multiple"))
    accept_text = bool(question.get("text"))
    choice = raw.get("choice")
    choices = raw.get("choices")
    text = raw.get("text")
    if multiple and choice is not None:
        return False
    if choices is not None and (
        not multiple
        or not isinstance(choices, list)
        or not choices
        or any(not isinstance(item, str) or item not in choice_ids for item in choices)
        or len(set(choices)) != len(choices)
    ):
        return False
    if choice is not None and (not isinstance(choice, str) or choice not in choice_ids):
        return False
    if text is not None and (not isinstance(text, str) or not text.strip() or not accept_text):
        return False
    return not (choice is None and choices is None and text is None)


class Asks:
    def __init__(self) -> None:
        self._chats: dict[str, dict[str, Ask]] = {}

    def open(self, chat_id: str, ask_id: str, body: dict, expires_at: float | None, resolve: Callable) -> Ask:
        frame = {"type": "ask", "ask": {"ask_id": ask_id, **body}}
        if expires_at is not None:
            frame["expires_at"] = expires_at
        ask = Ask(frame, resolve, expires_at)
        self._chats.setdefault(chat_id, {})[ask_id] = ask
        return ask

    def get(self, chat_id: str, ask_id: str) -> Ask | None:
        return self._chats.get(chat_id, {}).get(ask_id)

    def take(self, chat_id: str, ask_id: str, answers: object) -> Ask | None:
        ask = self.get(chat_id, ask_id)
        if ask is None or not isinstance(answers, dict):
            return None
        questions = ask.frame["ask"]["questions"]
        if set(answers.keys()) != {q["id"] for q in questions}:
            return None
        if not all(_valid_question_answer(q, answers[q["id"]]) for q in questions):
            return None
        self.drop(chat_id, ask_id)
        return ask

    def pending(self, chat_id: str, now_ms: float) -> list[Ask]:
        for ask_id, ask in list(self._chats.get(chat_id, {}).items()):
            if ask.expires_at is not None and ask.expires_at <= now_ms:
                self.drop(chat_id, ask_id)
        return list(self._chats.get(chat_id, {}).values())

    def chat_of(self, ask_id: str) -> str | None:
        return next((chat_id for chat_id, asks in self._chats.items() if ask_id in asks), None)

    def drop(self, chat_id: str, ask_id: str) -> bool:
        chat = self._chats.get(chat_id, {})
        removed = chat.pop(ask_id, None) is not None
        if not chat:
            self._chats.pop(chat_id, None)
        return removed
