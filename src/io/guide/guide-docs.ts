/** The guide docs bundled with the app, and the block that hands one to the backend. */

import capabilities from "../../../docs/guide/capabilities.md?raw";
import controls from "../../../docs/guide/controls.md?raw";
import type { GuideKey } from "../../contract";
import type { YuiNamespace } from "../chat/tools/run/namespace";
import artifactHtml from "./artifact-html.md?raw";

const DOCS: Record<GuideKey, string> = { controls, capabilities };

/** The page's frontmatter, which only the docs site reads. */
const FRONTMATTER = /^---\n[\s\S]*?\n---\n/;

/** A Markdown image line and the blank line after it: the site's pictures, which the backend cannot see. */
const IMAGE_LINE = /^!\[[^\]]*\]\([^)]*\)\n\n?/gm;

export function isGuideKey(value: unknown): value is GuideKey {
  return typeof value === "string" && Object.hasOwn(DOCS, value);
}

/** A guide document as the user reads it, without the site's frontmatter and pictures. */
export function readGuide(key: GuideKey): string {
  return DOCS[key].replace(FRONTMATTER, "").replace(IMAGE_LINE, "").trim();
}

/** The `guide:` block of the client context: the instruction that names the guide and how to read it. */
export function renderGuideBlock(key: GuideKey): string {
  return `guide:\nThe user pressed the in-app help button for the ${key} guide. Read it with yui_run (return await yui.guide.read("${key}")) and answer from it: start with the few most-used items, keep it short, and offer to go on; answer in plain sentences.`;
}

const GUIDE_DECLARATION = `  guide: {
    /** "controls" (gestures, keys), "capabilities" (what she can do), "artifact-html" (kit for show_artifact). */
    read(name: "controls" | "capabilities" | "artifact-html"): Promise<string>;
  };`;

/** The yui.guide namespace: one guide document as text. */
export function createGuideApi(): YuiNamespace {
  return {
    methods: {
      read: async (_signal, name) => {
        if (name === "artifact-html") return artifactHtml.trim();
        if (!isGuideKey(name)) {
          throw new TypeError(
            'yui.guide.read: name must be "controls", "capabilities" or "artifact-html"',
          );
        }
        return readGuide(name);
      },
    },
    declaration: GUIDE_DECLARATION,
  };
}
