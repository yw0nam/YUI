# Ask chip

The pill above a pet window's input while any card waits: 28px tall on Plate with a Hairline edge, one Float shadow, Text dim at the sub size, and a 6px Amber dot. It opens the Ask window, shows the nearest deadline once 나중에 hides it, retries a failed open, and enters with `yui-ask-card-in` over `--yui-dur`.

Three states:

- The Ask window shows: "요청 대기 중" with an arrow pointing toward the window's side.
- 나중에 hides the window: "요청 대기 중 · m:ss" with the nearest deadline among the waiting cards.
- The open failed: "요청 창 열기 · 다시 시도", and a click opens a new window.

A click opens the window when it is hidden, and retries when the open failed. With the window already shown it does nothing. Under reduced motion the entrance only fades.