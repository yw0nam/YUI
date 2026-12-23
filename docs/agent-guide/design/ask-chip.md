# Ask chip

The pill above a pet window's input while any card waits: a floating chip ([`chip-column.md`](chip-column.md)) led by the `ask` icon. It opens the Ask window, shows the nearest deadline once 나중에 hides it, retries a failed open, and enters and leaves with a fade and a 4px rise over `--yui-dur`.

The speech bubble clears the chip by at least 10px with the input open or closed. This gap also clears the Backlog pill when it shows. The bubble slides up as needed when the chip appears and returns to its usual anchor after the chip fades out.

The pill sits 30px in from the input's right edge; while the Ask window is on her left it sits 30px in from the left instead. Its arrow points toward the window, before the text on the left and after it on the right. Until the window first shows the side is unknown, so the waiting label has no arrow.

Three states:

- The Ask window shows: "요청 대기 중" with an arrow toward the window's side.
- 나중에 hides the window: "요청 대기 중 · m:ss" with the nearest deadline among the waiting cards, or plain "요청 대기 중" when none has one.
- The open failed: "요청 창 열기 · 다시 시도" in Danger ink, led by the `warn` icon, and a click opens a new window.

A click opens the window when it is hidden, and retries when the open failed. With the window already shown it does nothing.

The chip leaves the way it entered, and a card that arrives during the exit turns it back. Under reduced motion both are an opacity fade only.

Its accessible name stays "요청 대기 중" or "요청 창 열기 · 다시 시도" per phase: the arrow and the time are hidden from assistive technology, and no live region announces the ticking time.
