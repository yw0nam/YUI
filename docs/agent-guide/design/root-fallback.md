# Render-failure fallback

When a component inside a React root throws while rendering, that root shows a fallback: a Danger title naming the root (Settings, Threads or Developer Tools), one line, a soft `Button`, Reload window, and a link `Button`, Copy error, that reads Copied for 2 s.

A settings page that fails shows the fallback in its page area under the page title; the header, search and rail keep working. Selecting the page renders it again.

The settings stage foot and the Character menu show nothing after their own render error; Esc or a click outside still closes the menu. The Threads fallback keeps a head with the title, the drag and the ×. There is no motion. The fallback takes no focus of its own; in the settings window the panel's open moves focus to its first button as it does for any page. Reloading Threads closes the window; the next chip press opens it again.
