# Attach an existing server

YUI starts the server on the user's computer, so the command must run there.

1. Call `yui.info.read().os` before you write the command, because the command runs on the user's computer and not where this agent runs. Then choose the launcher for the package: `npx -y <package>` for an npm package, or `uvx <package>` for a Python one. Done when you hold the launcher and the package name.

2. Split the command into argv entries, one argument per entry, such as `["-y", "<package>", "--flag", "value"]`. Use `${CLAUDE_PLUGIN_DATA}` for any path the server writes, because `~` is not expanded. Done when each entry is one argument and the command has no pipe, `&&` or other shell syntax.

3. Read the package's README for the key names it reads. Put each name in `secrets`; the user types each value on the card, and the value never reaches you. Done when every key the README names is listed in `secrets`, or the README names none.

4. Go to the add step of this skill with the command and its arguments. A first run may download the package, and then the answer is `starting`. Done when the add answers `running` or `starting`.
