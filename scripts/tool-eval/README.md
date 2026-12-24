# tool-eval

Measures how a real model uses the client tools: 32 requests, worded as a user says them, over the schemas a checkout declares. Run it before and after a change to a tool's name, description, arguments or result.

```bash
node scripts/tool-eval/run.mjs run before --root <a checkout of main>
node scripts/tool-eval/run.mjs run after
node scripts/tool-eval/run.mjs show before after
```

Each row gives the runs that did what was asked, then the calls, the Ask cards the user would see and the errors of an average run. `--runs` (4), `--only sit,save` and `--model` narrow a run. The transcripts are in `node_modules/.cache/yui-tool-eval/results/<label>/`.

A run starts one `claude -p` process per request and run, on the account the Claude Code CLI is signed in to. The full set at 4 runs is 128 model turns.

## Reading a result

- Compare two labels run with the same stub. A difference of one run in four is noise: repeat that request with `--runs 8`.
- Read the transcripts of a row that moved before changing a word. A request can fail because the stub answers something YUI would not.
- Look at the rows you did not mean to change. Text removed from one tool can be the only place a model learned another one from.
- The model is given a whole description here. Hermes lists a tool by its first sentence, cut at 80 characters, so a change is also checked in one live Hermes turn (`integrations/hermes/platform/yui/skills/yui-platform-smoke-test/SKILL.md`).

## Files

| File | Holds |
|---|---|
| `requests.mjs` | The requests and how each is judged |
| `schemas.mjs` | Reads the tools, `help()`, the guides and the `yui_run` sandbox from a checkout's source |
| `stub-client.mjs` | A pretend Mac that answers in the client's words, runs no command and touches no file |
| `run.mjs` | The runner and the table |

A tool whose result changes needs the same change in `stub-client.mjs`; `--root` picks the schemas, never the stub. The model's `yui_run` code runs in the client's own QuickJS sandbox.
