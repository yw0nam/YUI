/** Reads the client tools a main window declares, and what yui_run's help() prints, from a checkout's source. */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "vite";

const nothing = () => {};

/** The herdr plugin's tools and skill, as a plugin that is turned on. */
function readHerdr(root) {
  const source = readFileSync(join(root, "plugins/herdr/src/tools.rs"), "utf8");
  const tools = [...source.matchAll(/definition: json!\((\{[\s\S]*?\n {12}\})\),/g)].map((match) =>
    JSON.parse(match[1].replace(/(\d)_(?=\d)/g, "$1")),
  );
  if (tools.length === 0) throw new Error("tool-eval: no tool found in plugins/herdr/src/tools.rs");
  const skill = readFileSync(join(root, "plugins/herdr/skills/herdr/SKILL.md"), "utf8");
  return { tools, skill };
}

/**
 * The declared schemas, the help() text, the speaking rules and the guides of the checkout at
 * `root`, and its yui_run sandbox. `close` ends the loader; the sandbox needs it open.
 */
export async function readSchemas(root) {
  const vite = await createServer({
    root,
    configFile: false,
    cacheDir: join(root, "node_modules/.cache/yui-tool-eval/vite"),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    appType: "custom",
    logLevel: "error",
  });
  const load = (path) => vite.ssrLoadModule(join(root, path));
  try {
    const { runScript } = await load("src/io/chat/tools/run/sandbox.ts");
    const { createAvatarTools, createLookApi } = await load("src/io/chat/tools/avatar.ts");
    const { createLookScreenTool } = await load("src/io/chat/tools/look-screen.ts");
    const { createSetMoodTool } = await load("src/io/chat/tools/mood.ts");
    const { createRateRelationTool } = await load("src/io/chat/tools/relation.ts");
    const { createAddressCharacterTool } = await load("src/io/chat/tools/address-character.ts");
    const { createYuiRunTool } = await load("src/io/chat/tools/run/yui-run-tool.ts");
    const { createWaitingApi } = await load("src/io/chat/tools/run/waiting-api.ts");
    const { helpText } = await load("src/io/chat/tools/run/help.ts");
    const { createGuideApi } = await load("src/io/guide/guide-docs.ts");
    const { createLocalAccessTools } = await load("src/features/local-access/io/local-tools.ts");
    const { createShowArtifactTool } = await load(
      "src/features/artifacts/io/show-artifact-tool.ts",
    );
    const { createTerminalApi } = await load("src/features/threads/io/terminal/terminal-api.ts");
    const { createThreadsApi } = await load("src/features/threads/io/threads/threads-api.ts");
    const { createPluginsApi } = await load("src/features/plugins/io/plugins-api.ts");
    const { speakingRules } = await load(
      "integrations/openclaw/channel/src/channel/speaking-rules.ts",
    );
    const { t } = await load("src/ui/i18n.ts");

    const herdr = readHerdr(root);
    const summary = (tool) => tool._meta["io.github.yw0nam.yui/summary"];
    const about = herdr.skill.match(/^description: (.*)$/m)[1];
    const plugins = createPluginsApi({ host: { snapshot: () => null }, request: nothing });
    const guide = createGuideApi();
    // In the order yui-run-tool.ts prints them.
    const namespaces = {
      guide,
      terminal: createTerminalApi({ invoke: async () => "" }),
      plugins: {
        ...plugins,
        listing: () =>
          `Plugin tools, run with yui.plugins.call: ${herdr.tools
            .map((tool) => `${tool.name} — ${summary(tool)}`)
            .join(" · ")} Plugin skills, read with help("plugin:<name>"): herdr — ${about}`,
      },
      look: createLookApi(() => null),
      threads: createThreadsApi({ threads: () => [] }),
      waiting: createWaitingApi({ waiting: () => [], ended: async () => [] }),
    };
    const tools = [
      createRateRelationTool({ store: {}, targets: () => [] }),
      createSetMoodTool({ store: {} }),
      createAddressCharacterTool({ targets: () => [], record: nothing }),
      ...createAvatarTools(
        () => null,
        async () => [],
      ),
      createLookScreenTool({}, {}),
      createShowArtifactTool({}),
      createYuiRunTool({ namespaces }),
      ...createLocalAccessTools({ client: {}, asks: {}, characterName: () => "Yui" }),
    ];
    const read = (name) => guide.methods.read(undefined, name);
    const schemas = {
      tools: tools.map((tool) => tool.definition.function),
      help: helpText(
        t,
        [],
        Object.values(namespaces).map((namespace) => namespace.declaration),
      ),
      rules: speakingRules().rules,
      guides: {
        controls: await read("controls"),
        capabilities: await read("capabilities"),
        "artifact-html": await read("artifact-html"),
      },
      herdr,
    };
    return { schemas, runScript, close: () => vite.close() };
  } catch (error) {
    await vite.close();
    throw error;
  }
}
