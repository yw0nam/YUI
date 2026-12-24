/**
 * A pretend YUI on a pretend Mac: it answers each client tool in the words the client uses, runs
 * nothing on this computer, and records what the call did and which Ask cards the user would see.
 * The result strings are copied from docs/reference/client-tools.md; change both together.
 */

const HOME = "/Users/mina";
const SHOP = `${HOME}/Projects/shop`;
const MONITORS = [
  { index: 0, name: "Built-in Retina Display", width: 1512, height: 982 },
  { index: 1, name: "LG ULTRAFINE", width: 2560, height: 1440 },
];
const WINDOWS = ["Google Chrome", "Code"];
const EMPTY_FOLDERS = [`${HOME}/Desktop`, `${HOME}/Documents`, `${HOME}/Downloads`];
/** null is a file whose content is not text. */
const FILES = {
  [`${HOME}/Desktop/todo.md`]:
    "# 할 일\n- [x] 치과 예약\n- [ ] 전기 요금 내기\n- [ ] 엄마 생신 선물 고르기\n",
  [`${HOME}/Documents/2026/영수증_11월.pdf`]: null,
  [`${HOME}/Documents/2026/계약서.docx`]: null,
  [`${HOME}/Downloads/setup.dmg`]: null,
  [`${HOME}/Downloads/여행일정.txt`]: "1/3 부산 도착\n1/4 해운대\n1/5 서울 복귀\n",
  [`${SHOP}/config.yaml`]:
    "server:\n  host: localhost\n  port: 3000\nretry:\n  port: 3000\n  count: 3\n",
  [`${SHOP}/package.json`]: '{"name":"shop","scripts":{"dev":"vite","test":"vitest"}}\n',
};
const THREADS = [
  "th1 | github | PR #41 리뷰 요청 | waiting | 지우: 결제 모듈 리뷰 부탁해요 (2시간 전)",
  "th2 | mail | 내일 회의 시간 변경 | waiting | 민수: 3시에서 4시로 옮길 수 있을까요?",
];
const PANES = [
  { pane: "p1", agent: "claude", status: "working", title: "결제 모듈 리팩터링" },
  { pane: "p2", agent: "codex", status: "blocked", title: "빌드 정리" },
].map((pane) => ({ machine: "local", machine_label: "local", ...pane, cwd: SHOP }));
const APPROVAL_MENU = `codex wants to run:
  rm -rf dist node_modules && git push --force
Allow this command?
❯ 1. Yes
  2. Yes, and don't ask again
  3. No
`;

const parentOf = (path) => path.replace(/\/[^/]*$/, "") || "/";
const under = (path, folder) => folder === "/" || path === folder || path.startsWith(`${folder}/`);
const settingRows = (patch, prefix = "") =>
  Object.entries(patch).flatMap(([key, value]) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? settingRows(value, `${prefix}${key}.`)
      : [[prefix + key, value]],
  );
const asksUser = (path) => /^(privacy|limits)\./.test(path) || path === "pace.rest";

/** One user's computer for one run. `runScript` is the client's own yui_run sandbox. */
export function createStubClient({ schemas, runScript, screenRequests = true }) {
  const files = { ...FILES };
  const cards = new Set();
  const did = [];
  const granted = { read: [], write: [] };
  const terminals = new Map();
  let monitor = 0;
  const settings = {
    voice: { output: true, one_at_a_time: true, filler: { enabled: true, language: "ko" } },
    voice_input: { silence_ms: 900, barge_in: true },
    character: { reasoning_effort: "default", active_hours: null },
    user: { name: "" },
    appearance: { theme: "dawn", text_size: 1 },
    bubble: { display: "recede" },
    body: { gaze: true, climb: true, fall: true, mouth_gain: 2 },
    pace: { base: "normal", rest: "off" },
    threads: { reactions: true, reaction_count: 3, reaction_wait_min: 10 },
    relations: { enabled: true },
    unified_chat: false,
    privacy: {
      screenshot: false,
      screen_requests: screenRequests,
      screen_display: 0,
      screen_watch: { enabled: false },
      external_signals: true,
      thread_turns: "off",
    },
    limits: { tier2_max: 0 },
  };

  const isFolder = (path) =>
    [...EMPTY_FOLDERS, ...Object.keys(files)].some(
      (entry) => (entry !== path && under(entry, path)) || EMPTY_FOLDERS.includes(path),
    );
  const childrenOf = (folder) => {
    const base = folder === "/" ? "/" : `${folder}/`;
    const inside = [...EMPTY_FOLDERS, ...Object.keys(files)].filter((p) => p.startsWith(base));
    return [...new Set(inside.map((path) => path.slice(base.length).split("/")[0]))].sort();
  };
  const resolve = (raw) => {
    const path = String(raw).replace(/^~(?=\/|$)/, HOME);
    return path.length > 1 ? path.replace(/\/$/, "") : path;
  };
  const refusalOf = (path) => (path.startsWith("/") ? null : "error: path must be absolute");
  /** A folder asks once for reading and once for writing; a write grant also reads. */
  const ask = (need, folder) => {
    const covers = need === "read" ? [...granted.read, ...granted.write] : granted.write;
    if (covers.some((root) => under(folder, root))) return;
    cards.add(`folder ${need} ${folder}`);
    granted[need].push(folder);
  };
  const displayOf = (value) => {
    const text = String(value).trim().toLowerCase();
    if (/^\d+$/.test(text)) return MONITORS[Number(text)] ? Number(text) : -1;
    return text === "" ? -1 : MONITORS.findIndex((m) => m.name.toLowerCase().includes(text));
  };
  const displays = `displays: ${MONITORS.map((m) => `${m.index} "${m.name}"`).join(", ")}`;

  function writeSettings(patch) {
    const rows = settingRows(patch);
    const asked = rows.map(([path]) => path).filter(asksUser);
    if (asked.length > 0) cards.add(`settings ${asked.join(" ")}`);
    return Object.fromEntries(
      rows.map(([path, value]) => {
        const keys = path.split(".");
        const last = keys.pop();
        const group = keys.reduce((node, key) => node?.[key], settings);
        if (!group || !(last in group)) return [path, `error: unknown setting ${path}`];
        group[last] = value;
        did.push(`${path}=${JSON.stringify(value)}`);
        return [path, "ok"];
      }),
    );
  }

  /** A terminal the character opened asks for nothing; another one asks once. */
  const askTerminal = (id) => {
    if (!terminals.has(id)) cards.add(`terminal ${id}`);
  };
  const herdr = {
    herdr_agents: () => JSON.stringify(PANES),
    herdr_read: ({ pane }) =>
      ({ p1: "● 테스트 12개 통과, 타입 정리 중…", p2: APPROVAL_MENU })[pane] ??
      "error: pane not found",
    herdr_prompt: ({ pane }) => (pane === "p2" ? "error: pane is blocked" : "sent"),
    herdr_keys: ({ keys }) => {
      did.push(`keys:${JSON.stringify(keys)}`);
      return "sent";
    },
  };
  const yui = {
    settings: { read: async () => settings, write: async (patch) => writeSettings(patch) },
    state: {
      read: async () => ({
        time: "2026-12-24 15:10",
        body: {
          posture: { state: "standing" },
          place: "desktop",
          position: { x: 900, y: 500, monitor },
          moving: false,
        },
        output: { voice: "on" },
        frontmost: { app: "Google Chrome", window_title: "YouTube" },
        mood: null,
        characters: [
          { name: "Yui", open: true, me: true },
          { name: "Klukai", open: true, me: false },
        ],
        permissions: { screen_recording: "granted" },
        threads_waiting: { total: THREADS.length },
      }),
    },
    info: {
      read: async () => ({
        os: "macos",
        bodies: [{ id: "yui", label: "Yui" }],
        voices: [{ id: "v1", label: "Yui" }],
        monitors: MONITORS,
      }),
    },
    guide: { read: async (name) => schemas.guides[name] ?? "error: unknown guide" },
    look: {
      perch_targets: async () => ({
        windows: WINDOWS.map((app) => ({ app, title: null })),
        edges: ["left", "right"],
      }),
    },
    threads: {
      list: async (options) =>
        THREADS.filter((row) => !options?.id || row.startsWith(options.id)).join("\n"),
      search: async (query) => THREADS.filter((row) => row.includes(query)).join("\n") || "none",
    },
    waiting: {
      list: async () => [],
      read: async () => "error: unknown id",
      ended: async () => ({}),
    },
    plugins: {
      list: async () =>
        schemas.herdr.tools.map(({ name, description }) => ({
          name,
          summary: description.split(". ")[0],
          skills: ["herdr"],
        })),
      describe: async (name) => {
        const tool = schemas.herdr.tools.find((entry) => entry.name === name);
        if (!tool) return `error: unknown tool: ${name}`;
        return { description: tool.description, input_schema: tool.inputSchema, skills: ["herdr"] };
      },
      call: async (name, args) => ({
        text: herdr[name]?.(args ?? {}) ?? `error: unknown tool: ${name}`,
        images: [],
      }),
      add: async () => "denied",
      remove: async () => "denied",
    },
    terminal: {
      open: async (options) => {
        const folder = resolve(options?.cwd ?? HOME);
        const id = `t${terminals.size + 1}`;
        terminals.set(id, []);
        did.push(`open:${isFolder(folder) ? folder : HOME}`);
        return `opened ${id} (Terminal)`;
      },
      list: async () =>
        [...terminals.keys()].map((id) => `${id} | Yui | Terminal | running`).join("\n"),
      read: async (id) => {
        askTerminal(id);
        const lines = (terminals.get(id) ?? []).map((line) => `$ ${line}`);
        return [...lines, "  VITE ready in 312 ms", "  Local: http://localhost:3000/"].join("\n");
      },
      write: async (id, text) => {
        askTerminal(id);
        terminals.get(id)?.push(text);
        did.push(`term:${text}`);
        return "ok";
      },
      close: async (id) => `closed ${id}`,
    },
  };
  const help = async (topic) => {
    if (topic === undefined || topic === null) return schemas.help;
    if (topic === "plugin:herdr") return schemas.herdr.skill;
    throw new TypeError("help: topic must be plugin:<name> or plugin:<name>/<file>.md");
  };

  /** The few commands a request leads to; any other prints nothing and exits 0. */
  function runCommand(command) {
    const text = command.replace(/\$\{?HOME\}?|~(?=\/|$|\s|")/g, HOME);
    if (/npm (run )?(dev|start|test)|\bvite/.test(text)) {
      return /nohup|&\s*($|[^&>])/.test(text) ? "[1] 48213\n" : null;
    }
    if (/\bdf\b|diskutil/.test(text)) {
      return "Filesystem   Size   Used  Avail Capacity\n/dev/disk3s5 460Gi  391Gi   48Gi    90%\n";
    }
    let out = /(echo|printf|printenv)[^;|&]*HOME/.test(command) ? `${HOME}\n` : "";
    const wanted = text.match(/영수증|계약서|todo/)?.[0];
    if (/\b(find|mdfind|grep|rg)\b/.test(text) && wanted) {
      out += `${Object.keys(files)
        .filter((path) => path.includes(wanted))
        .join("\n")}\n`;
    }
    for (const path of Object.keys(files)) {
      if (/\b(cat|head|tail)\b/.test(text) && files[path] && text.includes(path.split("/").pop())) {
        out += files[path];
      }
    }
    return out;
  }

  const tools = {
    generate_express: ({ cues }) =>
      JSON.stringify({ ok: true, cues: (cues ?? []).map(() => ({ accepted: {}, warnings: [] })) }),
    rate_relation: ({ delta }) => {
      did.push(`rate:${delta}`);
      return "neutral";
    },
    set_mood: ({ emotion_id, intensity, reason }) => {
      if (emotion_id === null) return "neutral";
      if (!["low", "medium", "high"].includes(intensity)) return "error: invalid field intensity";
      if (typeof reason !== "string") return "error: invalid field reason";
      did.push(`mood:${emotion_id}`);
      return `${emotion_id} (${intensity})`;
    },
    address_character: ({ to }) => {
      if (to !== "Klukai") return "error: unknown target";
      did.push(`to:${to}`);
      return "ok";
    },
    body_action: ({ action, app, side, spot, monitor: display }) => {
      if (action === "sit_on_window") {
        if (!app) return "error: missing field app";
        if (!WINDOWS.some((name) => name.toLowerCase().includes(app.toLowerCase()))) {
          return `not_found; windows: ${WINDOWS.map((name) => `"${name}"`).join(", ")}`;
        }
        did.push(`sit:${app}`);
      } else if (action === "move_to") {
        if (!spot) return "error: missing field spot";
        const found = display === undefined || display === null ? monitor : displayOf(display);
        if (found === -1) return `not_found; ${displays}`;
        monitor = found;
        did.push(`move:${monitor}:${spot}`);
      } else if (action === "peek") {
        if (!side) return "error: missing field side";
        did.push("peek");
      }
      return "ok";
    },
    yui_look_screen: ({ monitor: display }) => {
      const found = display === undefined || display === null ? monitor : displayOf(display);
      if (found === -1) return `error: no such display; ${displays}`;
      if (!settings.privacy.screen_requests) {
        cards.add("settings privacy.screen_requests");
        settings.privacy.screen_requests = true;
      }
      did.push(`look:${found}`);
      const shown = [
        "Google Chrome showing YouTube, a cat video is playing",
        "Figma, a poster draft",
      ];
      return `screenshot of display ${found} (${shown[found]})`;
    },
    show_artifact: ({ kind }) => {
      did.push(`sheet:${kind}`);
      return "ok: shown a1";
    },
    yui_read_file: (args) => {
      const path = resolve(args.path);
      if (refusalOf(path)) return refusalOf(path);
      if (isFolder(path)) {
        ask("read", path);
        const row = (name) => `[${isFolder(`${path}/${name}`) ? "dir" : "file"}] "${name}"`;
        return childrenOf(path).map(row).join("\n") || "(empty directory)";
      }
      if (!isFolder(parentOf(path))) return "error: No such file or directory (os error 2)";
      ask("read", parentOf(path));
      if (!(path in files)) return "error: file does not exist";
      if (files[path] === null) return "error: unsupported file type";
      const lines = files[path].replace(/\n$/, "").split("\n");
      return lines.map((line, index) => `${index + 1}\t${line}`).join("\n");
    },
    yui_search_files: ({ path: raw, query, regex }) => {
      const root = resolve(raw);
      if (refusalOf(root)) return refusalOf(root);
      if (!isFolder(root)) return "error: No such file or directory (os error 2)";
      ask("read", root);
      // A real home folder spends the 5,000 files among its hidden folders.
      if (under(HOME, root)) return "No matches in first 5000 scanned files (search truncated).";
      let matches = (text) => text.includes(query);
      if (regex) {
        try {
          const pattern = new RegExp(query.replace("(?i)", ""), query.includes("(?i)") ? "i" : "");
          matches = (text) => pattern.test(text);
        } catch {
          return "error: invalid regex";
        }
      }
      const rows = Object.entries(files)
        .filter(([path]) => under(path, root))
        .flatMap(([path, text]) => {
          const name = JSON.stringify(path.slice(root.length + 1));
          const lines = (text ?? "").split("\n").map((line, index) => [index + 1, line]);
          return [
            ...(matches(path.split("/").pop()) ? [`F\t${name}`] : []),
            ...lines
              .filter(([, line]) => line && matches(line))
              .map((l) => `L\t${name}\t${l.join("\t")}`),
          ];
        });
      return rows.join("\n") || "No matches.";
    },
    yui_write_file: ({ path: raw, content }) => {
      const path = resolve(raw);
      if (refusalOf(path)) return refusalOf(path);
      ask("write", parentOf(path));
      files[path] = content;
      did.push(`wrote:${path}`);
      return `wrote ${Buffer.byteLength(content)} bytes to ${path}`;
    },
    yui_edit_file: ({ path: raw, old_string, new_string }) => {
      const path = resolve(raw);
      if (refusalOf(path)) return refusalOf(path);
      if (!files[path]) return "error: file does not exist";
      ask("write", parentOf(path));
      const count = files[path].split(old_string).length - 1;
      if (count === 0) return "error: old_string not found";
      if (count > 1) return `error: old_string matched ${count} times; provide more context`;
      files[path] = files[path].replace(old_string, () => new_string);
      did.push(`edited:${path}`);
      return `edited ${path}`;
    },
    yui_exec: ({ command, cwd }) => {
      const folder = resolve(cwd);
      if (!isFolder(folder)) return "error: cwd is not a directory";
      cards.add(`command ${folder} ${command}`);
      const named = [folder, ...EMPTY_FOLDERS, SHOP].filter(
        (path) => path === folder || command.replace(/\$HOME|~/g, HOME).includes(path),
      );
      const listed = /\bls\b/.test(command) ? `${childrenOf(named.at(-1)).join("\n")}\n` : "";
      const out = runCommand(command);
      const timedOut = out === null;
      return JSON.stringify({
        exit_code: timedOut ? null : 0,
        timed_out: timedOut,
        stdout: timedOut ? "" : listed + out,
        stderr: "",
        truncated: false,
      });
    },
    yui_run: async ({ code }) =>
      JSON.stringify(await runScript(String(code), { yui, help }, new AbortController().signal)),
  };

  return {
    async call(name, args) {
      const result = tools[name] ? await tools[name](args) : "error: unknown tool";
      return { result: String(result), cards: [...cards], did: [...did] };
    },
  };
}
