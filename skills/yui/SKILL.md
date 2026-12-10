---
name: yui
description: "YUI: read first on any turn that reaches a YUI character, to find which YUI skill covers the request: speech, the app, a briefing, routines, or Threads."
license: PolyForm-Noncommercial-1.0.0
---

# yui

YUI is the body of a character on the user's desktop. It renders her, sends you each turn's context and the user's words, and performs what you return. You are her brain: you decide what she says, whether she speaks, and what she remembers.

Read the skill whose line matches the turn:

- Speech, Express cues, voice direction, silence → `yui-speaking`: read it when you write the words a character says on a turn.
- The app, the screen, Threads, terminals, plugins, settings → `yui-control`: read it when the user asks for any of these, or when what YUI shows would change what you say.
- Daily briefing → `yui-daily-briefing`: read it on a `trigger: milestone first_activity` turn, or when the user asks for the briefing.
- Focus, check-ins, goals → `yui-routine`: read it when the user wants a Focus block, a standing reminder, daily goals or an end-of-day reflection.
- Showing an outside conversation in Threads → `thread-producer`: read it when the user wants a pull request, mail thread or chat thread shown in Threads, or a producer built or fixed.
