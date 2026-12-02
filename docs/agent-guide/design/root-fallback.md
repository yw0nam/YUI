# Render-failure fallback

When a component inside a React root throws while rendering, that root shows a fallback: a Danger title naming the root (Settings, Threads or Developer Tools), one line, a Reload window button and a Copy error row action that reads Copied for 2 s.

The settings stage foot shows nothing after its own render error. The Threads fallback keeps a head with the title, the drag and the ×. There is no motion. The fallback takes no focus of its own; in the settings window the panel's open moves focus to its first button as it does for any page. Reloading Threads closes the window; the next chip press opens it again.
