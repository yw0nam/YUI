# Write a small server

Use this when no published server does the job.

1. Choose one form: a single Python file that begins with a PEP 723 inline block declaring its dependencies and runs with `uv run`, or a single Node script. Done when the file's header declares every dependency it imports.

2. Write MCP over stdio. Stdout carries MCP messages only, so every log line goes to stderr, where it reaches the plugin log. Done when no log call writes to stdout.

3. Use `${CLAUDE_PLUGIN_ROOT}/<path>` for the plugin's own files and `${CLAUDE_PLUGIN_DATA}/<path>` for data that must persist. These placeholders work in `command`, `args` and `env`. A Python file is run as `uv` with `["run", "${CLAUDE_PLUGIN_ROOT}/server.py"]`. Done when every path in those fields uses a placeholder.

4. Keep the files within the caps: at most 64 files, each 256 KiB or less, 1 MiB in all, and every path part made only of letters, digits, `.`, `_` and `-`. Done when you have counted the files and checked each size against the caps.

5. Pass the files in `files`, and add with the `command` and `args` above, as in the add step of this skill. Done when the add answers `running` or `starting`.
