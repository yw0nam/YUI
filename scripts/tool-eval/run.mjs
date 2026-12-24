#!/usr/bin/env node
/**
 * Measures how a real model uses the client tools: it asks each request in requests.mjs of the
 * model, over the schemas this checkout declares and a pretend client, and prints per request how
 * many runs did what was asked, with the calls, the Ask cards and the errors of an average run.
 *
 *   node scripts/tool-eval/run.mjs run <label> [--root <checkout>] [--runs 4] [--only sit,save] [--model <id>]
 *   node scripts/tool-eval/run.mjs show <label>…
 *
 * See README.md beside this file.
 */

import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { OBSERVATION, REQUESTS } from "./requests.mjs";
import { readSchemas } from "./schemas.mjs";
import { createStubClient } from "./stub-client.mjs";

const REPO = resolve(import.meta.dirname, "../..");
const RESULTS = join(REPO, "node_modules/.cache/yui-tool-eval/results");
/** Model processes at once: most of a run is waiting on the network. */
const PARALLEL = 12;
const RUN_LIMIT_MS = 300_000;

/** generate_express as the WebSocket adapters declare it, with a small vocabulary. */
const EXPRESS = {
  name: "generate_express",
  description:
    "Place expression cues on the words you are about to speak: facial expression, body motion. " +
    "Call this once per reply, listing every cue in speaking order, and name for each one the " +
    "sentence it belongs before. Spoken words never go in the arguments, and cues never go in the speech.",
  parameters: {
    type: "object",
    properties: {
      cues: {
        type: "array",
        description: "every cue of this reply, in speaking order",
        items: {
          type: "object",
          properties: {
            emotion_id: {
              type: "string",
              enum: ["neutral", "happy", "sad", "angry", "surprised", "relaxed", "embarrassed"],
            },
            motion_id: { type: "string", enum: ["nod", "wave", "shrug", "bow"] },
            sentence: {
              type: "string",
              description:
                "the opening words of the sentence this cue is placed before, copied from your reply",
            },
          },
          additionalProperties: false,
        },
      },
    },
    required: ["cues"],
    additionalProperties: false,
  },
};

/** An MCP server on loopback: each run posts to its own path, which holds its own client. */
async function serve(tools, clients) {
  const answer = async (id, { method, params }) => {
    if (method === "initialize") {
      return {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "yui", version: "1" },
      };
    }
    if (method === "tools/list") return { tools };
    if (method !== "tools/call") return {};
    const { client, calls } = clients.get(id);
    const args = params.arguments ?? {};
    const call = await client.call(params.name, args);
    calls.push({ name: params.name, args, ...call });
    return { content: [{ type: "text", text: call.result }] };
  };
  const server = createServer(async (request, response) => {
    if (request.method !== "POST") return void response.writeHead(405).end();
    let body = "";
    for await (const chunk of request) body += chunk;
    const message = JSON.parse(body);
    // A notification carries no id and takes no answer.
    if (message.id === undefined) return void response.writeHead(202).end();
    const result = await answer(request.url.slice(1), message);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  return server;
}

/** One turn of the Claude Code CLI with no tool but the client's, no settings and no saved session. */
function askModel({ prompt, system, url, model, cwd }) {
  const config = JSON.stringify({ mcpServers: { yui: { type: "http", url } } });
  const args = ["-p", prompt, "--model", model, "--system-prompt", system, "--tools", ""];
  args.push("--strict-mcp-config", "--mcp-config", config, "--allowedTools", "mcp__yui");
  args.push("--setting-sources", "", "--no-session-persistence", "--output-format", "json");
  return new Promise((done, fail) => {
    const child = execFile("claude", args, { cwd, timeout: RUN_LIMIT_MS }, (error, stdout) => {
      if (error) return fail(error);
      const parsed = JSON.parse(stdout);
      const last = Array.isArray(parsed) ? parsed.at(-1) : parsed;
      done({ reply: last.result ?? "", ms: last.duration_ms ?? 0 });
    });
    child.stdin.end();
  });
}

async function run(label, { root, runs, only, model }) {
  const ids = only ? only.split(",") : Object.keys(REQUESTS);
  const unknown = ids.filter((id) => !REQUESTS[id]);
  if (unknown.length > 0) throw new Error(`tool-eval: unknown request ${unknown.join(", ")}`);
  const { schemas, runScript, close } = await readSchemas(resolve(root));
  const tools = [EXPRESS, ...schemas.tools].map(({ name, description, parameters }) => ({
    name,
    description,
    inputSchema: parameters,
  }));
  const system = `You are Yui, a warm and lively companion who answers in the user's language.\n\n${schemas.rules.join("\n")}`;
  const clients = new Map();
  const server = await serve(tools, clients);
  const folder = join(RESULTS, label);
  mkdirSync(folder, { recursive: true });
  const cwd = mkdtempSync(join(tmpdir(), "yui-tool-eval-"));
  const queue = ids.flatMap((id) => Array.from({ length: runs }, (_, n) => `${id}.${n}`));
  let failed = 0;
  const work = async () => {
    for (let key = queue.shift(); key; key = queue.shift()) {
      const id = key.split(".")[0];
      const calls = [];
      const client = createStubClient({ schemas, runScript, screenRequests: id !== "screen_off" });
      clients.set(key, { client, calls });
      const url = `http://127.0.0.1:${server.address().port}/${key}`;
      try {
        const prompt = OBSERVATION + REQUESTS[id][0];
        const answer = await askModel({ prompt, system, url, model, cwd });
        writeFileSync(join(folder, `${key}.json`), JSON.stringify({ ...answer, calls }, null, 1));
      } catch (error) {
        failed += 1;
        console.error(`${key}: no answer (${String(error.message).split("\n")[0].slice(0, 200)})`);
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, work));
  server.close();
  await close();
  rmSync(cwd, { recursive: true });
  const size = schemas.tools.reduce((sum, tool) => sum + JSON.stringify(tool).length, 0);
  console.log(`${label}: ${schemas.tools.length} window tools, ${size} characters of schema`);
  if (failed > 0) console.log(`${failed} runs gave no answer and are left out`);
}

/** What the runs of one request came to, or null when the label has none. */
function summarise(label, id) {
  const names = readdirSync(join(RESULTS, label)).filter((name) => name.startsWith(`${id}.`));
  if (names.length === 0) return null;
  const runs = names.map((name) => JSON.parse(readFileSync(join(RESULTS, label, name), "utf8")));
  const mean = (of) => (runs.reduce((sum, entry) => sum + of(entry), 0) / runs.length).toFixed(1);
  const used = ({ calls }) => calls.filter(({ name }) => name !== "generate_express");
  const passed = runs.filter(({ calls, reply }) => REQUESTS[id][1](calls.at(-1)?.did ?? [], reply));
  const wrong = /^(error|not_found)|^\{"status":"error"/;
  return [
    `${passed.length}/${runs.length}`,
    `${mean((entry) => used(entry).length)} calls`,
    `${mean(({ calls }) => calls.at(-1)?.cards.length ?? 0)} cards`,
    `${mean((entry) => used(entry).filter(({ result }) => wrong.test(result)).length)} errors`,
  ].join("  ");
}

function show(labels) {
  const width = 38;
  console.log(`${"".padEnd(12)}${labels.map((label) => label.padEnd(width)).join("")}`);
  for (const id of Object.keys(REQUESTS)) {
    const cells = labels.map((label) => summarise(label, id));
    if (cells.every((cell) => cell === null)) continue;
    console.log(`${id.padEnd(12)}${cells.map((cell) => (cell ?? "—").padEnd(width)).join("")}`);
  }
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    root: { type: "string", default: REPO },
    runs: { type: "string", default: "4" },
    only: { type: "string" },
    model: { type: "string", default: "claude-sonnet-5-6" },
  },
});
const [command, ...labels] = positionals;
if (command === "run" && labels.length === 1 && /^[\w-]+$/.test(labels[0])) {
  await run(labels[0], { ...values, runs: Number(values.runs) });
  show(labels);
} else if (command === "show" && labels.length > 0) {
  show(labels);
} else {
  console.error("usage: run.mjs run <label> [--root --runs --only --model] | show <label>…");
  process.exitCode = 2;
}
