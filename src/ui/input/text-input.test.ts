// @vitest-environment jsdom
/**
 * Tests for the text input: anchor/attachments/busy/stop/i18n, driven through
 * createSurfaces (the mount that composes text-input.ts).
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { guardrailsFixture } from "../../config/load-test-helpers";
import type { DroppedItem } from "../../contract";
import { setLocale, t } from "../i18n";
import { createSurfaces } from "../surfaces/surfaces";
import { noTool } from "../surfaces/test-helpers";
import { createTextInput } from "./text-input";

// jsdom cannot decode images, so the test supplies a deterministic preparation: success by
// default, rejection per test.
const downscale = vi.fn<(file: File) => Promise<string>>();

const readSrc = (name: string): string => readFileSync(resolve(__dirname, name), "utf-8");

function makeSurfaces() {
  const mount = document.createElement("div");
  document.body.appendChild(mount);
  const s = createSurfaces({ tool: noTool, mount, downscaleToJpeg: downscale });
  return { s, mount };
}

/** bytes omitted = a 4-byte PNG magic; otherwise a zero-filled blob of that size. */
function pngFile(name: string, bytes?: number): File {
  const data =
    bytes === undefined ? new Uint8Array([0x89, 0x50, 0x4e, 0x47]) : new Uint8Array(bytes);
  return new File([data], name, { type: "image/png" });
}

function makePasteEvent(files: File[], text = ""): Event & { clipboardData: unknown } {
  const items = files.map((f) => ({ kind: "file" as const, getAsFile: () => f }));
  const e = new Event("paste", { bubbles: true, cancelable: true }) as Event & {
    clipboardData: unknown;
  };
  Object.defineProperty(e, "clipboardData", {
    value: { items, getData: (type: string) => (type === "text" ? text : "") },
    configurable: true,
  });
  return e;
}

describe("setInputAnchor — --yui-input-bottom on the chat form", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function form(): HTMLElement {
    return mount.querySelector(".yui-input") as HTMLElement;
  }

  it("sets --yui-input-bottom to a px value", () => {
    s.setInputAnchor(120);
    expect(form().style.getPropertyValue("--yui-input-bottom")).toBe("120px");
  });

  it("removes the var when given null", () => {
    s.setInputAnchor(120);
    s.setInputAnchor(null);
    expect(form().style.getPropertyValue("--yui-input-bottom")).toBe("");
  });

  it("preserves the var across summonInput()/dismissInput()", () => {
    s.setInputAnchor(96);
    s.summonInput();
    expect(form().style.getPropertyValue("--yui-input-bottom")).toBe("96px");
    s.dismissInput();
    expect(form().style.getPropertyValue("--yui-input-bottom")).toBe("96px");
  });
});

/** The caps configs/guardrails.json delivers through setAttachmentLimits. */
const LIMITS = guardrailsFixture().attachments;

beforeEach(() => {
  downscale.mockResolvedValue("data:image/png;base64,AAA");
});

describe("image attachments — tray chips + onSubmit images", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
    s.setAttachmentLimits(LIMITS);
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function form(): HTMLFormElement {
    return mount.querySelector(".yui-input") as HTMLFormElement;
  }
  function field(): HTMLTextAreaElement {
    return mount.querySelector(".yui-input__field") as HTMLTextAreaElement;
  }
  function tray(): HTMLElement {
    return mount.querySelector(".yui-input__tray") as HTMLElement;
  }

  // Drive the field paste path with a stubbed clipboard carrying image files,
  // then await the mocked downscale → chip render (microtask + macrotask flush).
  async function pasteImages(...files: File[]): Promise<void> {
    const before = tray().children.length;
    field().dispatchEvent(makePasteEvent(files));
    // FileReader load is async — wait until every dispatched chip has rendered.
    while (tray().children.length < before + files.length) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  function submit(): void {
    form().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  }

  it("submits the attached image data URLs alongside text", async () => {
    const seen: Array<[string, string[]]> = [];
    s.onSubmit((text, images) => seen.push([text, images]));

    field().value = "look at this";
    await pasteImages(pngFile("a.png"));

    expect(tray().children.length).toBe(1);
    // Decorative thumbnail — alt="" so screen reader skips it.
    expect(tray().querySelector("img")?.alt).toBe("");
    submit();

    expect(seen.length).toBe(1);
    expect(seen[0][0]).toBe("look at this");
    expect(seen[0][1].length).toBe(1);
    expect(seen[0][1][0]).toMatch(/^data:image\/png/);
  });

  it("fires onSubmit for an images-only message (empty field)", async () => {
    const seen: Array<[string, string[]]> = [];
    s.onSubmit((text, images) => seen.push([text, images]));

    field().value = "";
    await pasteImages(pngFile("only.png"));
    submit();

    expect(seen.length).toBe(1);
    expect(seen[0][0]).toBe("");
    expect(seen[0][1].length).toBe(1);
  });

  it("removing a chip drops that image from the next submit", async () => {
    const seen: Array<[string, string[]]> = [];
    s.onSubmit((text, images) => seen.push([text, images]));

    await pasteImages(pngFile("first.png"));
    await pasteImages(pngFile("second.png"));
    await pasteImages(pngFile("third.png"));
    expect(tray().children.length).toBe(3);

    // remove the middle chip
    const middle = tray().children[1] as HTMLElement;
    const remove = middle.querySelector(".yui-chip__remove") as HTMLButtonElement;
    remove.click();
    expect(tray().children.length).toBe(2);

    field().value = "x";
    submit();
    expect(seen[0][1].length).toBe(2);
  });

  it("preserves text on a mixed image+text paste (does not preventDefault)", async () => {
    const e = makePasteEvent([pngFile("a.png")], "some pasted text");
    field().dispatchEvent(e);
    // image still captured…
    while (tray().children.length < 1) {
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(tray().children.length).toBe(1);
    // …but the text paste is allowed through (default not prevented)
    expect(e.defaultPrevented).toBe(false);
  });

  it("prevents default on an image-only paste (no clipboard text)", async () => {
    const e = makePasteEvent([pngFile("a.png")], "");
    field().dispatchEvent(e);
    while (tray().children.length < 1) {
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(e.defaultPrevented).toBe(true);
  });

  it("clears the tray after submit", async () => {
    s.onSubmit(() => {});
    field().value = "hi";
    await pasteImages(pngFile("a.png"));
    expect(tray().children.length).toBe(1);
    submit();
    expect(tray().children.length).toBe(0);
  });

  it("keeps the typed text and the tray through an Esc close and the next summon", async () => {
    s.onSubmit(() => {});
    s.summonInput();
    await new Promise((r) => requestAnimationFrame(r));
    field().value = "안녕";
    await pasteImages(pngFile("a.png"));

    field().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const te = new Event("transitionend") as TransitionEvent & { propertyName: string };
    Object.defineProperty(te, "propertyName", { value: "opacity", configurable: true });
    form().dispatchEvent(te);
    s.summonInput();

    expect({ text: field().value, chips: tray().children.length }).toEqual({
      text: "안녕",
      chips: 1,
    });
  });

  async function summonOpen(): Promise<void> {
    s.summonInput();
    // is-open lands on the next animation frame.
    await new Promise((r) => requestAnimationFrame(r));
  }

  it("submit clears the field and the tray in the summoned input", async () => {
    const seen: Array<[string, string[]]> = [];
    s.onSubmit((text, images) => seen.push([text, images]));
    await summonOpen();
    field().value = "hello";
    await pasteImages(pngFile("a.png"));

    submit();

    expect(seen).toHaveLength(1);
    expect(seen[0][0]).toBe("hello");
    expect(seen[0][1][0]).toMatch(/^data:image\/png/);
    expect(field().value).toBe("");
    expect(tray().children.length).toBe(0);
  });

  it("restoreInput puts the text and the attachments back into an open, empty field", async () => {
    const seen: string[][] = [];
    s.onSubmit((_text, images) => seen.push(images));
    await summonOpen();
    field().value = "hello";
    await pasteImages(pngFile("a.png"));
    submit();

    s.restoreInput("hello", seen[0]);

    expect(field().value).toBe("hello");
    expect(tray().querySelectorAll(".yui-chip")).toHaveLength(1);
  });

  it("restoreInput leaves a drafted field alone", async () => {
    await summonOpen();
    field().value = "new";

    s.restoreInput("hello", ["data:image/png;base64,AAAA"]);

    expect(field().value).toBe("new");
    expect(tray().querySelector(".yui-chip")).toBeNull();
  });

  it("restoreInput leaves a closed input alone", () => {
    s.restoreInput("hello", []);

    expect(field().value).toBe("");
  });

  it("adding a chip raises the bubble", async () => {
    Object.defineProperty(form(), "offsetHeight", {
      configurable: true,
      get: () => 40 + tray().children.length * 44,
    });
    const bubbleBottom = (): number =>
      Number.parseFloat(
        (mount.querySelector(".yui-bubble") as HTMLElement).style.getPropertyValue(
          "--yui-bubble-bottom",
        ),
      );
    s.setInputAnchor(40);
    s.summonInput();
    const before = bubbleBottom();

    await pasteImages(pngFile("a.png"));
    expect(bubbleBottom()).toBe(before + 44);

    (tray().querySelector(".yui-chip__remove") as HTMLButtonElement).click();
    expect(bubbleBottom()).toBe(before);
  });
});

describe("attachment caps — count + per-image size", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function form(): HTMLFormElement {
    return mount.querySelector(".yui-input") as HTMLFormElement;
  }
  function field(): HTMLTextAreaElement {
    return mount.querySelector(".yui-input__field") as HTMLTextAreaElement;
  }
  function tray(): HTMLElement {
    return mount.querySelector(".yui-input__tray") as HTMLElement;
  }
  function errorEl(): HTMLElement {
    return mount.querySelector(".yui-input__error") as HTMLElement;
  }
  function attachBtn(): HTMLButtonElement {
    return mount.querySelector(".yui-input__attach") as HTMLButtonElement;
  }

  // Paste files in one event, then drain the async downscale → chip render.
  async function paste(...files: File[]): Promise<void> {
    field().dispatchEvent(makePasteEvent(files));
    for (let i = 0; i < files.length + 3; i++) await new Promise((r) => setTimeout(r, 0));
  }

  it("attaches nothing before the configured caps arrive", async () => {
    await paste(pngFile("a.png"), pngFile("b.png"));

    expect(tray().children.length).toBe(0);
  });

  it("shows the not-ready error for a paste that beats the configured caps", async () => {
    await paste(pngFile("a.png"));

    expect(tray().children.length).toBe(0);
    expect(errorEl().textContent).toBe(t("input.attach_not_ready"));
    expect(form().classList.contains("is-error")).toBe(true);
  });

  it("keeps the attach button off until the configured caps arrive", () => {
    expect(attachBtn().disabled).toBe(true);

    s.setAttachmentLimits(LIMITS);

    expect(attachBtn().disabled).toBe(false);
  });

  it("withholds the dragover affordance until the configured caps arrive", () => {
    const dragOver = (): void => {
      form().dispatchEvent(new Event("dragover", { bubbles: true, cancelable: true }));
    };

    dragOver();
    expect(form().classList.contains("is-dragover")).toBe(false);

    s.setAttachmentLimits(LIMITS);
    dragOver();
    expect(form().classList.contains("is-dragover")).toBe(true);
  });

  it("caps the count once the configured caps arrive", async () => {
    s.setAttachmentLimits(LIMITS);
    const over = LIMITS.max_count + 2;
    await paste(...Array.from({ length: over }, (_, i) => pngFile(`img${i}.png`)));

    expect(tray().children.length).toBe(LIMITS.max_count);
  });

  it("stops at max_count within one paste and shows the count error", async () => {
    s.setAttachmentLimits({ max_count: 2, max_image_bytes: 1024 });
    await paste(pngFile("a.png"), pngFile("b.png"), pngFile("c.png"));

    expect(tray().children.length).toBe(2);
    expect(errorEl().textContent).toBe(t("input.attach_too_many", { max: 2 }));
    expect(form().classList.contains("is-error")).toBe(true);
  });

  it("keeps the count cap across separate pastes", async () => {
    s.setAttachmentLimits({ max_count: 1, max_image_bytes: 1024 });
    await paste(pngFile("a.png"));
    await paste(pngFile("b.png"));

    expect(tray().children.length).toBe(1);
  });

  it("frees a slot when a chip is removed", async () => {
    s.setAttachmentLimits({ max_count: 1, max_image_bytes: 1024 });
    await paste(pngFile("a.png"));
    (tray().querySelector(".yui-chip__remove") as HTMLButtonElement).click();
    await paste(pngFile("b.png"));

    expect(tray().children.length).toBe(1);
  });

  it("rejects an image over max_image_bytes and keeps the smaller one", async () => {
    s.setAttachmentLimits({ max_count: 5, max_image_bytes: 1024 * 1024 });
    await paste(pngFile("small.png"), pngFile("huge.png", 2 * 1024 * 1024));

    expect(tray().children.length).toBe(1);
    expect(errorEl().textContent).toBe(t("input.attach_too_large", { max: 1 }));
    expect(form().classList.contains("is-error")).toBe(true);
  });

  it("shows the error and adds no chip when a file cannot be prepared", async () => {
    const seen: string[][] = [];
    s.onSubmit((_text, images) => seen.push(images));
    s.setAttachmentLimits({ max_count: 2, max_image_bytes: 1024 * 1024 });
    downscale.mockRejectedValueOnce(new Error("decode failed"));

    field().value = "look";
    await paste(pngFile("broken.png"));

    expect(tray().children.length).toBe(0);
    expect(errorEl().textContent).toBe(t("input.attach_failed"));
    expect(form().classList.contains("is-error")).toBe(true);

    form().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(seen[0]).toEqual([]);
  });

  it("drops in-flight reads when the tray is cleared mid-read", async () => {
    const seen: string[][] = [];
    s.onSubmit((_text, images) => seen.push(images));
    s.setAttachmentLimits({ max_count: 2, max_image_bytes: 1024 });

    field().value = "hi";
    field().dispatchEvent(makePasteEvent([pngFile("a.png"), pngFile("b.png")]));
    // Submit before those reads resolve — the turn goes out and the tray is cleared.
    form().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));

    expect(seen[0].length).toBe(0);
    expect(tray().children.length).toBe(0);

    // …and the abandoned reads hold no slots.
    await paste(pngFile("c.png"), pngFile("d.png"));
    expect(tray().children.length).toBe(2);
  });

  it("submits only the accepted attachments", async () => {
    const seen: string[][] = [];
    s.onSubmit((_text, images) => seen.push(images));
    s.setAttachmentLimits({ max_count: 1, max_image_bytes: 1024 });
    await paste(pngFile("a.png"), pngFile("b.png"));

    field().value = "hi";
    form().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    expect(seen[0].length).toBe(1);
  });
});

// A re-summon while open (hotkey re-fire, quick-controls message) must not reset the open session.
describe("summonInput — no-op while the input is already open", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function form(): HTMLElement {
    return mount.querySelector(".yui-input") as HTMLElement;
  }
  function field(): HTMLTextAreaElement {
    return mount.querySelector(".yui-input__field") as HTMLTextAreaElement;
  }

  it("keeps the error and the typed text when summoned again while open", async () => {
    s.summonInput();
    // is-open lands on the next animation frame — wait for it so the re-summon hits the guard.
    await new Promise((r) => requestAnimationFrame(r));
    field().value = "안녕";
    s.showInputError("전송 실패");

    s.summonInput();

    expect(form().classList.contains("is-error")).toBe(true);
    expect(field().value).toBe("안녕");
  });
});

describe("summonInput — hotkey focus and the closed frame", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  const form = (): HTMLElement => mount.querySelector(".yui-input") as HTMLElement;
  const field = (): HTMLTextAreaElement =>
    mount.querySelector(".yui-input__field") as HTMLTextAreaElement;

  it("focuses the field synchronously, before the reveal frame adds is-open", () => {
    s.summonInput();

    expect({
      focused: document.activeElement === field(),
      open: form().classList.contains("is-open"),
    }).toEqual({ focused: true, open: false });
  });

  it("releases focus when dismissed before the reveal frame", async () => {
    s.summonInput();
    expect(document.activeElement).toBe(field());

    s.dismissInput();
    await new Promise((r) => requestAnimationFrame(r));

    expect({
      focused: document.activeElement === field(),
      open: form().classList.contains("is-open"),
    }).toEqual({ focused: false, open: false });
  });

  it("establishes the closed frame before the reveal adds is-open", () => {
    const reads: boolean[] = [];
    Object.defineProperty(form(), "offsetWidth", {
      configurable: true,
      get: () => {
        reads.push(form().classList.contains("is-open"));
        return 0;
      },
    });

    s.summonInput();

    expect(reads).toEqual([false]);
  });
});

describe("summonInput — a summon before the dismiss fade ends", () => {
  it("stays open and shown when the fade's transitionend arrives after the summon", async () => {
    const { s, mount } = makeSurfaces();
    const form = mount.querySelector<HTMLElement>(".yui-input")!;
    s.summonInput();
    await new Promise((r) => requestAnimationFrame(r));
    s.dismissInput();

    // A hidden window holds the fade's transitionend until it shows again, after the next summon.
    s.summonInput();
    const end = new Event("transitionend") as TransitionEvent;
    Object.defineProperty(end, "propertyName", { value: "opacity" });
    form.dispatchEvent(end);
    await new Promise((r) => requestAnimationFrame(r));

    expect({ hidden: form.hidden, open: s.isInputOpen() }).toEqual({ hidden: false, open: true });
    s.dispose();
    mount.remove();
  });
});

describe("dismissInput — the 400ms floor and dispose", () => {
  function makeInput(onOpenChange?: (open: boolean) => void) {
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const input = createTextInput(
      { mount, images: false, pop: false },
      { liftAboveInput() {}, resetPosition() {} },
      onOpenChange,
    );
    let disposed = false;
    return {
      input,
      mount,
      form: input.form,
      dispose(): void {
        if (disposed) return;
        disposed = true;
        input.dispose();
        mount.remove();
      },
    };
  }

  const frame = (): Promise<void> =>
    new Promise((resolve) => requestAnimationFrame(() => resolve()));

  function opacityEnd(): TransitionEvent {
    const event = new Event("transitionend") as TransitionEvent & { propertyName: string };
    Object.defineProperty(event, "propertyName", { value: "opacity", configurable: true });
    return event;
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("settles a dismiss at 400ms without a fade end, and a re-summon cancels that fallback", async () => {
    const events: boolean[] = [];
    const made = makeInput((open) => events.push(open));
    try {
      made.input.summonInput();
      await frame();
      made.input.dismissInput();

      vi.advanceTimersByTime(399);
      expect(made.form.hidden).toBe(false);
      vi.advanceTimersByTime(1);
      expect({ hidden: made.form.hidden, events: [...events] }).toEqual({
        hidden: true,
        events: [true, false],
      });

      made.input.summonInput();
      await frame();
      made.input.dismissInput();
      made.input.summonInput();
      vi.advanceTimersByTime(500);
      expect({ hidden: made.form.hidden, open: made.input.isInputOpen() }).toEqual({
        hidden: false,
        open: true,
      });
    } finally {
      made.dispose();
    }
  });

  it("cancels the queued reveal when the input is disposed before its frame", async () => {
    const made = makeInput();
    try {
      made.input.summonInput();
      made.dispose();
      await frame();
      expect(made.form.classList.contains("is-open")).toBe(false);
    } finally {
      made.dispose();
    }
  });

  it("stops a late fade end from closing a disposed input", async () => {
    const events: boolean[] = [];
    const made = makeInput((open) => events.push(open));
    try {
      made.input.summonInput();
      await frame();
      made.input.dismissInput();
      made.dispose();

      made.form.dispatchEvent(opacityEnd());
      vi.advanceTimersByTime(400);
      expect(events).toEqual([true]);
    } finally {
      made.dispose();
    }
  });
});

describe("setInputAnchor — a live anchor tick settles without a glide", () => {
  it("lifts the bubble above the input without asking for a glide", () => {
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const lift = vi.fn();
    const input = createTextInput(
      { mount, images: false, pop: false },
      { liftAboveInput: lift, resetPosition: vi.fn() },
    );
    try {
      input.summonInput();
      lift.mockClear();

      input.setInputAnchor(160);

      expect(lift).toHaveBeenCalledWith(expect.any(Number), false);
    } finally {
      input.dispose();
      mount.remove();
    }
  });
});

describe("send button — the field keeps focus", () => {
  it("mousedown on the send button keeps the field's focus", () => {
    const { s, mount } = makeSurfaces();
    const send = mount.querySelector(".yui-input__send") as HTMLButtonElement;

    const notPrevented = send.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );

    expect(notPrevented).toBe(false);
    s.dispose();
    mount.remove();
  });
});

describe("setBusy — send ↔ stop toggle on the input form", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function form(): HTMLElement {
    return mount.querySelector(".yui-input") as HTMLElement;
  }
  function sendBtn(): HTMLButtonElement {
    return mount.querySelector(".yui-input__send") as HTMLButtonElement;
  }

  it("adds is-running and shows the stop affordance when busy", () => {
    s.setBusy(true);
    expect(form().classList.contains("is-running")).toBe(true);
    expect(sendBtn().getAttribute("aria-label")).toBe(t("aria.stop"));
  });

  it("reverts to the send affordance when no longer busy", () => {
    s.setBusy(true);
    s.setBusy(false);
    expect(form().classList.contains("is-running")).toBe(false);
    expect(sendBtn().getAttribute("aria-label")).toBe(t("aria.send"));
  });
});

describe("onStop — stop fires only on explicit button click while busy", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function form(): HTMLFormElement {
    return mount.querySelector(".yui-input") as HTMLFormElement;
  }
  function field(): HTMLTextAreaElement {
    return mount.querySelector(".yui-input__field") as HTMLTextAreaElement;
  }
  function sendBtn(): HTMLButtonElement {
    return mount.querySelector(".yui-input__send") as HTMLButtonElement;
  }

  it("fires onStop and NOT onSubmit when the button is clicked while busy", () => {
    const onStop = vi.fn();
    const onSubmit = vi.fn();
    s.onStop(onStop);
    s.onSubmit(onSubmit);
    field().value = "안녕";
    s.setBusy(true);

    sendBtn().click();

    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("does NOT fire onSubmit on form submit (Enter) while busy", () => {
    const onSubmit = vi.fn();
    const onStop = vi.fn();
    s.onSubmit(onSubmit);
    s.onStop(onStop);
    field().value = "안녕";
    s.setBusy(true);

    form().dispatchEvent(new Event("submit", { cancelable: true }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onStop).not.toHaveBeenCalled();
  });

  it("does NOT fire onStop when the button is clicked while idle", () => {
    const onStop = vi.fn();
    const onSubmit = vi.fn();
    s.onStop(onStop);
    s.onSubmit(onSubmit);
    field().value = "안녕";

    // idle button click = submit (type=submit). jsdom doesn't auto-submit on
    // click, so drive the submit path the listener guards.
    form().dispatchEvent(new Event("submit", { cancelable: true }));

    expect(onStop).not.toHaveBeenCalled();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("fires onSubmit on Enter / form submit when idle (no regression)", () => {
    const onSubmit = vi.fn();
    s.onSubmit(onSubmit);
    field().value = "안녕";

    form().dispatchEvent(new Event("submit", { cancelable: true }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith("안녕", [], []);
  });
});

describe("surfaces — i18n chrome", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    setLocale("en");
    mount = document.createElement("div");
    document.body.appendChild(mount);
    s = createSurfaces({ tool: noTool, mount });
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    setLocale("en");
  });

  it("uses i18n for the input placeholder and field aria-label", () => {
    const field = mount.querySelector<HTMLTextAreaElement>(".yui-input__field")!;
    expect(field.placeholder).toBe(t("input.placeholder"));
    expect(field.getAttribute("aria-label")).toBe(t("aria.input_field"));
  });

  it("uses i18n for the attach button aria-label", () => {
    const attach = mount.querySelector<HTMLButtonElement>(".yui-input__attach")!;
    expect(attach.getAttribute("aria-label")).toBe(t("aria.attach_image"));
  });

  it("uses i18n for the send button aria-label and toggles to stop when busy", () => {
    const send = mount.querySelector<HTMLButtonElement>(".yui-input__send")!;
    expect(send.getAttribute("aria-label")).toBe(t("aria.send"));
    s.setBusy(true);
    expect(send.getAttribute("aria-label")).toBe(t("aria.stop"));
    s.setBusy(false);
    expect(send.getAttribute("aria-label")).toBe(t("aria.send"));
  });

  it("re-applies static labels on locale change (surfaces is not re-mounted)", () => {
    const field = mount.querySelector<HTMLTextAreaElement>(".yui-input__field")!;
    const attach = mount.querySelector<HTMLButtonElement>(".yui-input__attach")!;
    setLocale("ja");
    expect(field.placeholder).toBe(t("input.placeholder"));
    expect(field.getAttribute("aria-label")).toBe(t("aria.input_field"));
    expect(attach.getAttribute("aria-label")).toBe(t("aria.attach_image"));
    // ja value actually differs from the en value baked at construction
    expect(field.placeholder).not.toBe("Say something…");
  });

  it("preserves the busy state when re-applying labels on locale change", () => {
    const send = mount.querySelector<HTMLButtonElement>(".yui-input__send")!;
    s.setBusy(true);
    setLocale("ja");
    expect(send.getAttribute("aria-label")).toBe(t("aria.stop"));
  });
});

describe("input i18n labels — applied from a single site", () => {
  // The four labels (attach/placeholder/field aria/send aria) must come from one
  // call site (the input view), not be duplicated into the surfaces.ts template
  // as well — otherwise the two copies can drift.
  it("surfaces.ts template does not bake these labels in independently", () => {
    const surfacesSrc = readSrc("../surfaces/surfaces.ts");
    for (const key of ["aria.attach_image", "input.placeholder", "aria.input_field", "aria.send"]) {
      expect(surfacesSrc).not.toContain(`t("${key}")`);
    }
  });
});

describe("showInputError — inline fix affordance", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function errorEl(): HTMLElement {
    return mount.querySelector(".yui-input__error") as HTMLElement;
  }
  function field(): HTMLTextAreaElement {
    return mount.querySelector(".yui-input__field") as HTMLTextAreaElement;
  }

  it("keeps the error through a busy that was already on, and clears it when a new turn starts", () => {
    s.setBusy(true);
    s.showInputError("boom");

    s.setBusy(true);
    expect(errorEl().textContent).toBe("boom");

    s.setBusy(false);
    s.setBusy(true);
    expect(errorEl().textContent).toBe("");
  });

  it("shows the message alone when no action is given", () => {
    s.showInputError("boom");

    expect(errorEl().textContent).toBe("boom");
    expect(errorEl().querySelector(".yui-input__error-action")).toBeNull();
  });

  it("renders an action button that runs its handler, clears the error and returns focus to the field", () => {
    const onClick = vi.fn();
    s.showInputError("boom", { label: "Open settings", onClick });

    const button = errorEl().querySelector<HTMLButtonElement>(".yui-input__error-action")!;
    expect(button).not.toBeNull();
    expect(button.type).toBe("button");
    expect(button.textContent).toBe("Open settings");
    // Separated, so the alert does not announce message and label as one run-on word.
    expect(errorEl().textContent).toBe("boom Open settings");

    button.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(errorEl().textContent).toBe("");
    expect(errorEl().querySelector(".yui-input__error-action")).toBeNull();
    expect(document.activeElement).toBe(field());
  });

  it("drops the action button when the next error carries none", () => {
    s.showInputError("boom", { label: "Open settings", onClick: vi.fn() });
    s.showInputError("later");

    expect(errorEl().querySelector(".yui-input__error-action")).toBeNull();
    expect(errorEl().textContent).toBe("later");
  });

  it("shows the alert before filling it, so the live region announces the message", () => {
    // Content inserted while the span is display: none is outside the accessibility tree.
    const el = errorEl();
    const proto = Object.getOwnPropertyDescriptor(Node.prototype, "textContent")!;
    let shownAtWrite: boolean | undefined;
    Object.defineProperty(el, "textContent", {
      configurable: true,
      get: proto.get,
      set(value: string) {
        shownAtWrite = el.closest(".yui-input")!.classList.contains("is-error");
        proto.set!.call(el, value);
      },
    });

    s.showInputError("boom");

    expect(shownAtWrite).toBe(true);
  });

  it("clears the action button when a closed input is summoned after an error", () => {
    s.showInputError("boom", { label: "Open settings", onClick: vi.fn() });
    s.summonInput();

    expect(errorEl().querySelector(".yui-input__error-action")).toBeNull();
  });
});

describe("isInputOpen — a failure that arrives while the input fades out", () => {
  it("reads closed from the moment dismissInput is called, before the fade ends", async () => {
    const { s, mount } = makeSurfaces();
    s.summonInput();
    await new Promise((r) => requestAnimationFrame(r));
    expect(s.isInputOpen()).toBe(true);

    s.dismissInput();

    // The form is still mounted and visible, so only the open state tells the router to use the status label.
    expect(mount.querySelector<HTMLElement>(".yui-input")!.hidden).toBe(false);
    expect(s.isInputOpen()).toBe(false);
    s.dispose();
    mount.remove();
  });
});

describe("showInputError — Retry in the composer", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  const form = (): HTMLElement => mount.querySelector(".yui-input") as HTMLElement;
  const field = (): HTMLTextAreaElement =>
    mount.querySelector(".yui-input__field") as HTMLTextAreaElement;
  const errorEl = (): HTMLElement => mount.querySelector(".yui-input__error") as HTMLElement;
  const retry = (): HTMLButtonElement | undefined =>
    Array.from(errorEl().querySelectorAll<HTMLButtonElement>(".yui-input__error-action")).find(
      (b) => !b.hidden && b.textContent === "Retry",
    );
  const edit = (text: string): void => {
    field().value = text;
    field().dispatchEvent(new Event("input", { bubbles: true }));
  };
  async function openWith(text: string): Promise<void> {
    s.summonInput();
    await new Promise((r) => requestAnimationFrame(r));
    s.restoreInput(text, []);
  }

  it("offers Retry only while the field holds text, and keeps it through an edit that keeps text", async () => {
    await openWith("hello");
    s.showInputError("No response · check connection", "retry");
    expect(retry()).not.toBeUndefined();

    edit("hello again");
    expect(retry()).not.toBeUndefined();
    expect(errorEl().textContent!.trim()).toBe("Retry");

    edit("");
    expect(form().classList.contains("is-error")).toBe(false);

    s.showInputError("No response · check connection", "retry");
    expect(retry()).toBeUndefined();
    edit("typed");
    expect(retry()).not.toBeUndefined();
  });

  it("resends the field's current text on a Retry click", async () => {
    const seen: string[] = [];
    s.onSubmit((text) => seen.push(text));
    await openWith("hello");
    s.showInputError("The connection stopped responding", "retry");
    edit("hello again");

    expect(retry()).not.toBeUndefined();
    retry()!.click();

    expect(seen).toEqual(["hello again"]);
    expect(form().classList.contains("is-error")).toBe(false);
  });
});

describe("input error layout", () => {
  it("keeps the error below the controls so it cannot squeeze the field", () => {
    const css = readSrc("../surfaces/surfaces.css");

    expect(css).toMatch(/\.yui-input__row\s*\{[\s\S]*?flex-wrap:\s*wrap;/);
    expect(css).toMatch(
      /\.yui-input__error\s*\{[\s\S]*?display:\s*none;[\s\S]*?order:\s*1;[\s\S]*?flex:\s*1\s+0\s+100%;[\s\S]*?box-sizing:\s*border-box;[\s\S]*?white-space:\s*normal;/,
    );
    expect(css).toMatch(/\.yui-input\.is-error\s+\.yui-input__error\s*\{[\s\S]*?display:\s*block;/);
  });
});

describe("input error clearing — turn start, manual dismiss, existing paths", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function form(): HTMLElement {
    return mount.querySelector(".yui-input") as HTMLElement;
  }
  function field(): HTMLTextAreaElement {
    return mount.querySelector(".yui-input__field") as HTMLTextAreaElement;
  }
  function errorEl(): HTMLElement {
    return mount.querySelector(".yui-input__error") as HTMLElement;
  }
  function dismissBtn(): HTMLButtonElement | null {
    return errorEl().querySelector<HTMLButtonElement>(".yui-input__error-dismiss");
  }

  it("clears a standing error when a turn starts (busy edge)", () => {
    s.showInputError("boom");
    expect(form().classList.contains("is-error")).toBe(true);

    s.setBusy(true);

    expect(form().classList.contains("is-error")).toBe(false);
    expect(errorEl().textContent).toBe("");
  });

  it("clears the action button too when a turn starts", () => {
    s.showInputError("boom", { label: "Open settings", onClick: vi.fn() });
    s.setBusy(true);

    expect(errorEl().querySelector(".yui-input__error-action")).toBeNull();
  });

  it("keeps the error when the turn ends — the failure is reported before the slot frees", () => {
    s.showInputError("boom");
    s.setBusy(false);

    expect(form().classList.contains("is-error")).toBe(true);
    expect(errorEl().textContent).toBe("boom");
  });

  it("renders a dismiss button with an i18n aria-label", () => {
    s.showInputError("boom");

    const button = dismissBtn()!;
    expect(button).not.toBeNull();
    expect(button.type).toBe("button");
    expect(button.getAttribute("aria-label")).toBe(t("aria.dismiss_error"));
    // Icon-only — the alert announces the message, not a stray glyph.
    expect(errorEl().textContent).toBe("boom");
  });

  it("clears the error and returns focus to the input when dismiss is clicked", () => {
    s.summonInput();
    s.showInputError("boom", { label: "Open settings", onClick: vi.fn() });

    dismissBtn()!.click();

    expect(form().classList.contains("is-error")).toBe(false);
    expect(errorEl().textContent).toBe("");
    expect(dismissBtn()).toBeNull();
    expect(document.activeElement).toBe(field());
  });

  it("clears the error when the user types again", () => {
    s.showInputError("boom");
    field().value = "h";
    field().dispatchEvent(new Event("input", { bubbles: true }));

    expect(form().classList.contains("is-error")).toBe(false);
    expect(errorEl().textContent).toBe("");
  });

  it("clears the error when a closed input is summoned after an error", () => {
    s.showInputError("boom");
    s.summonInput();

    expect(form().classList.contains("is-error")).toBe(false);
    expect(errorEl().textContent).toBe("");
  });
});

// The input row carries the same exit as the bubble: while typing, the user can move
// speech and the composer into the message window without leaving the field.
describe("input row pop-out button", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;
  let onPop: Mock<() => void>;

  beforeEach(() => {
    setLocale("en");
    mount = document.createElement("div");
    document.body.appendChild(mount);
    onPop = vi.fn<() => void>();
    s = createSurfaces({ tool: noTool, mount, onPop });
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    setLocale("en");
  });

  const popBtn = (): HTMLButtonElement =>
    mount.querySelector(".yui-input__pop") as HTMLButtonElement;

  it("renders a labelled button in the row, immediately before the send button", () => {
    const row = mount.querySelector(".yui-input__row") as HTMLElement;
    expect(popBtn()).not.toBeNull();
    expect(popBtn().type).toBe("button");
    expect(row.contains(popBtn())).toBe(true);
    expect(popBtn().nextElementSibling).toBe(row.querySelector(".yui-input__send"));
    expect(popBtn().getAttribute("aria-label")).toBe(t("aria.pop_message"));
    expect(popBtn().getAttribute("title")).toBe(t("aria.pop_message"));
  });

  it("reports the pop request on click", () => {
    popBtn().click();
    expect(onPop).toHaveBeenCalledTimes(1);
  });

  it("re-applies its label on locale change (surfaces is not re-mounted)", () => {
    setLocale("ja");
    expect(popBtn().getAttribute("aria-label")).toBe(t("aria.pop_message"));
    expect(popBtn().getAttribute("title")).toBe(t("aria.pop_message"));
    expect(popBtn().getAttribute("aria-label")).not.toBe("Move speech to the message window");
  });
});

// The textarea has no implicit submit — Enter is wired by hand, IME-safe, and the
// field grows with its content while the bubble rides above it.
describe("multiline field — Enter, IME safety, auto-grow", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function form(): HTMLFormElement {
    return mount.querySelector(".yui-input") as HTMLFormElement;
  }
  function field(): HTMLTextAreaElement {
    return mount.querySelector(".yui-input__field") as HTMLTextAreaElement;
  }
  function bubble(): HTMLElement {
    return mount.querySelector(".yui-bubble") as HTMLElement;
  }
  function pressEnter(init?: KeyboardEventInit): KeyboardEvent {
    const e = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      ...init,
    });
    field().dispatchEvent(e);
    return e;
  }

  it("renders a textarea, not a single-line input", () => {
    expect(field()).toBeInstanceOf(HTMLTextAreaElement);
  });

  it("sends on Enter and hands the text to onSubmit", () => {
    const onSubmit = vi.fn();
    s.onSubmit(onSubmit);
    field().value = "안녕";

    const e = pressEnter();

    expect(e.defaultPrevented).toBe(true);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith("안녕", [], []);
  });

  it("keeps Shift+Enter as a line break — no submit, default not prevented", () => {
    const onSubmit = vi.fn();
    s.onSubmit(onSubmit);
    field().value = "안녕";

    const e = pressEnter({ shiftKey: true });

    expect(e.defaultPrevented).toBe(false);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("does not send on the Enter that commits IME composition (isComposing)", () => {
    const onSubmit = vi.fn();
    s.onSubmit(onSubmit);
    field().value = "안녕";

    pressEnter({ isComposing: true });

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("does not send on WebKit's IME-committing Enter (keyCode 229)", () => {
    const onSubmit = vi.fn();
    s.onSubmit(onSubmit);
    field().value = "안녕";

    const e = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    Object.defineProperty(e, "keyCode", { value: 229 });
    field().dispatchEvent(e);

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("neither sends nor stops on Enter while busy", () => {
    const onSubmit = vi.fn();
    const onStop = vi.fn();
    s.onSubmit(onSubmit);
    s.onStop(onStop);
    field().value = "안녕";
    s.setBusy(true);

    pressEnter();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onStop).not.toHaveBeenCalled();
  });

  it("grows the field to its content height on input", () => {
    const f = field();
    Object.defineProperty(f, "scrollHeight", { configurable: true, get: () => 120 });

    f.dispatchEvent(new Event("input", { bubbles: true }));

    expect(f.style.height).toBe("120px");
  });

  it("refits the field when an inline error changes the row width", () => {
    const f = field();
    let scrollHeight = 40;
    Object.defineProperty(f, "scrollHeight", { configurable: true, get: () => scrollHeight });

    s.summonInput();
    scrollHeight = 80;
    s.showInputError("x");

    expect(f.style.height).toBe("80px");
  });

  it("lifts the bubble as the field grows", () => {
    let formHeight = 40;
    Object.defineProperty(form(), "offsetHeight", { configurable: true, get: () => formHeight });

    s.summonInput();
    const before = Number.parseFloat(bubble().style.getPropertyValue("--yui-bubble-bottom"));

    formHeight = 100;
    Object.defineProperty(field(), "scrollHeight", { configurable: true, get: () => 120 });
    field().dispatchEvent(new Event("input", { bubbles: true }));
    const after = Number.parseFloat(bubble().style.getPropertyValue("--yui-bubble-bottom"));

    expect(after - before).toBe(60);
  });
});

describe("Backend commands from the real input", () => {
  it.each([
    ["/status", true],
    ["/hello", false],
  ])("routes %s through its matching input path", (text, command) => {
    const { s, mount } = makeSurfaces();
    const submit = vi.fn();
    const run = vi.fn(() => true);
    s.setCommands([{ name: "status", description: "Session info", args: "" }]);
    s.onSubmit(submit);
    s.onCommand(run);
    s.summonInput();
    const field = mount.querySelector<HTMLTextAreaElement>("textarea")!;
    field.value = text;
    field.dispatchEvent(new Event("input"));
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    if (command) {
      expect(run).toHaveBeenCalledWith("status", "");
      expect(submit).not.toHaveBeenCalled();
    } else {
      expect(submit).toHaveBeenCalledWith("/hello", [], []);
      expect(run).not.toHaveBeenCalled();
    }
    expect(field.value).toBe("");
    expect(field.getAttribute("aria-expanded")).toBe("false");
    s.dispose();
    mount.remove();
  });
});

it.each(["pet", "message"])("keeps a busy %s command draft and shows an inline error", (window) => {
  const mount = document.createElement("div");
  document.body.append(mount);
  const s = createSurfaces({ tool: noTool, mount, namePlate: window === "message" });
  try {
    const run = vi.fn(() => true);
    s.onCommand(run);
    s.setCommands([{ name: "status", description: "Info", args: "" }]);
    s.summonInput();
    s.setBusy(true);
    const field = mount.querySelector<HTMLTextAreaElement>("textarea")!;
    field.value = "/status";
    field.dispatchEvent(new Event("input"));
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    expect(field.value).toBe("/status");
    expect(mount.querySelector(".yui-input__error")?.textContent).toBe(
      "Wait for the reply to finish.",
    );
    expect(run).not.toHaveBeenCalled();
    expect(mount.querySelector<HTMLElement>(".yui-cmd-reply")!.hidden).toBe(true);
  } finally {
    s.dispose();
    mount.remove();
  }
});

it("clears an inline error when an interceptor accepts a submit", () => {
  const { s, mount } = makeSurfaces();
  try {
    s.onCommand(() => true);
    s.setCommands([{ name: "status", description: "Info", args: "" }]);
    s.showInputError("Wait for the reply to finish.");
    const form = mount.querySelector<HTMLFormElement>(".yui-input")!;
    const field = mount.querySelector<HTMLTextAreaElement>(".yui-input__field")!;
    field.value = "/status";
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(mount.querySelector(".yui-input__error")!.textContent).toBe("");
    expect(form.classList.contains("is-error")).toBe(false);
    expect(field.value).toBe("");
  } finally {
    s.dispose();
    mount.remove();
  }
});

describe("dropped-file pills — createTextInput", () => {
  const FILE_PILL: DroppedItem = {
    token: "tok-file",
    name: "notes.md",
    kind: "file",
    display_path: "~/Desktop/notes.md",
  };
  const FOLDER_PILL: DroppedItem = {
    token: "tok-folder",
    name: "Q4-Report",
    kind: "folder",
    display_path: "~/Desktop/Q4-Report",
  };

  function makeInput() {
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const input = createTextInput(
      { mount, images: true, pop: false },
      { liftAboveInput() {}, resetPosition() {} },
    );
    return { input, mount };
  }

  afterEach(() => {
    setLocale("en");
  });

  it("draws file and folder pills in order by icon and name, naming their kind, hides the row when empty, and reports removal by token", () => {
    const { input, mount } = makeInput();
    const removed: string[] = [];
    try {
      input.onFileRemove((token) => removed.push(token));
      const row = mount.querySelector<HTMLElement>('[aria-label="Attached files"]');
      expect(row?.hidden).toBe(true);

      input.setFilePills([FILE_PILL, FOLDER_PILL]);
      expect(row?.hidden).toBe(false);

      const pills = [...(row?.querySelectorAll("li") ?? [])].map((li) => [
        li.getAttribute("aria-label"),
        li.querySelector("[data-icon]")?.getAttribute("data-icon"),
        li.textContent,
      ]);
      expect(pills).toEqual([
        ["File · notes.md", "doc", "notes.md"],
        ["Folder · Q4-Report", "folder", "Q4-Report"],
      ]);

      const buttons = Array.from(row?.querySelectorAll<HTMLButtonElement>("button") ?? []);
      expect(buttons.map((btn) => btn.getAttribute("aria-label"))).toEqual([
        "Remove notes.md",
        "Remove Q4-Report",
      ]);

      buttons[0]?.click();
      buttons[1]?.click();
      expect(removed).toEqual(["tok-file", "tok-folder"]);

      input.setFilePills([]);
      expect(row?.hidden).toBe(true);
      expect(row?.querySelectorAll(".yui-input__file")).toHaveLength(0);
    } finally {
      input.dispose();
      mount.remove();
    }
  });

  it("sends a pill-only message with empty text and keeps pills across takeDraft, summonInput and restoreInput", async () => {
    const { input, mount } = makeInput();
    const submitted: Array<[string, string[], unknown[]]> = [];
    try {
      input.onSubmit((text, images, threads) => submitted.push([text, images, threads]));
      input.setFilePills([FILE_PILL]);

      expect(input.takeDraft()).toBeNull();
      input.summonInput({ text: "", images: [] });
      await new Promise((r) => requestAnimationFrame(r));
      input.restoreInput("", []);

      input.showInputError("Send failed", "retry");
      const retry = mount.querySelector<HTMLButtonElement>(".yui-input__error-action");
      expect(retry?.hidden).toBe(false);

      input.form.dispatchEvent(new Event("submit", { cancelable: true }));
      expect(submitted).toEqual([["", [], []]]);
      expect(
        Array.from(mount.querySelectorAll(".yui-input__file-label")).map((el) => el.textContent),
      ).toEqual(["notes.md"]);
    } finally {
      input.dispose();
      mount.remove();
    }
  });
});

describe("leading button — createTextInput", () => {
  const LEADING = { labelKey: "things.name", icon: "together" } as const;

  function makeInput(leadingButton?: typeof LEADING) {
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const input = createTextInput(
      { mount, images: true, pop: true, leadingButton },
      { liftAboveInput() {}, resetPosition() {} },
    );
    return { input, mount };
  }

  afterEach(() => {
    setLocale("en");
  });

  it("draws no leading button without the option", () => {
    const { input, mount } = makeInput();
    try {
      expect(input.leading).toBeNull();
      expect(mount.querySelector(".yui-input__leading")).toBeNull();
    } finally {
      input.dispose();
      mount.remove();
    }
  });

  it("puts the leading button first in the row with the label for its key and its icon", () => {
    const { input, mount } = makeInput(LEADING);
    try {
      const leading = input.leading;
      expect(leading).not.toBeNull();
      if (!leading) return;
      const buttons = [...mount.querySelectorAll<HTMLButtonElement>(".yui-input__row > button")];
      expect(buttons[0]).toBe(leading);
      expect(buttons[1]?.classList.contains("yui-input__attach")).toBe(true);
      expect(leading.classList.contains("yui-input__leading")).toBe(true);
      expect(leading.getAttribute("aria-label")).toBe("Things to do");
      expect(leading.getAttribute("title")).toBe("Things to do");
      expect(leading.querySelector("[data-icon]")?.getAttribute("data-icon")).toBe("together");

      setLocale("ja");
      expect(leading.getAttribute("aria-label")).toBe("いっしょにやること");
      expect(leading.getAttribute("title")).toBe("いっしょにやること");
    } finally {
      input.dispose();
      mount.remove();
    }
  });

  it("disables the leading button while a turn runs and enables it after", () => {
    const { input, mount } = makeInput(LEADING);
    try {
      const leading = input.leading;
      expect(leading).not.toBeNull();
      if (!leading) return;
      expect(leading.disabled).toBe(false);
      input.setBusy(true);
      expect(leading.disabled).toBe(true);
      input.setBusy(false);
      expect(leading.disabled).toBe(false);
    } finally {
      input.dispose();
      mount.remove();
    }
  });
});
