// @vitest-environment jsdom
/**
 * message-plate.test.tsx — the message window's name-plate handle.
 *
 * The plate is the window's title bar: the only thing left on screen when the
 * bubble and the input are gone, the grab target for the OS drag, and the
 * idle/thinking/responding state tell.
 */

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { setLocale, t } from "../i18n";
import { createMessagePlate, type MessagePlate } from "./message-plate";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("createMessagePlate", () => {
  let mount: HTMLElement;
  let onDock: Mock<() => void>;
  let startDragging: Mock<() => void>;
  let plate: MessagePlate;
  const plates: MessagePlate[] = [];

  function build(options: Parameters<typeof createMessagePlate>[0]): MessagePlate {
    let created!: MessagePlate;
    act(() => {
      created = createMessagePlate(options);
    });
    plates.push(created);
    return created;
  }

  beforeEach(() => {
    mount = document.createElement("div");
    document.body.appendChild(mount);
    onDock = vi.fn<() => void>();
    startDragging = vi.fn<() => void>();
    plate = build({ mount, onDock, startDragging });
  });

  afterEach(() => {
    act(() => {
      for (const created of plates.splice(0)) created.dispose();
    });
    document.body.innerHTML = "";
    setLocale("en");
  });

  const el = (): HTMLElement => mount.querySelector(".yui-plate") as HTMLElement;
  const dock = (): HTMLButtonElement =>
    within(mount).getByRole("button", { name: t("aria.dock_message") }) as HTMLButtonElement;
  const stateLabel = (): HTMLElement => el().querySelector(".yui-plate__state") as HTMLElement;

  it("renders a state dot, the name and a labelled dock button", () => {
    expect(el()).not.toBeNull();
    expect(el().querySelector(".yui-plate__dot")).not.toBeNull();
    expect(el().querySelector(".yui-plate__name")?.textContent).toBe("YUI");
    expect(dock().getAttribute("aria-label")).toBe("Move speech back to the character");
  });

  it("shows the preset's photo as its face", () => {
    act(() =>
      plate.setFace({ id: "perlica", name: "Perlica", thumbnail: "data:image/png;base64,x" }),
    );
    const face = el().querySelector(".yui-plate__face")!.firstElementChild!;
    expect(face.className).toBe("yui-uc__avatar");
    expect(face.querySelector("img")!.getAttribute("src")).toBe("data:image/png;base64,x");
  });

  it("shows a dot in the preset's hue as its face when it has no photo", () => {
    act(() =>
      plate.setFace({ id: "perlica", name: "Perlica", thumbnail: "data:image/png;base64,x" }),
    );
    act(() => plate.setFace({ id: "perlica", name: "Perlica" }));
    const faces = el().querySelector(".yui-plate__face")!.children;
    expect(faces).toHaveLength(1);
    expect(faces[0].tagName).toBe("SPAN");
    expect(faces[0].className).toBe("yui-uc__dot");
  });

  it("shows YUI before setName and the set name after", () => {
    const fresh = document.createElement("div");
    document.body.appendChild(fresh);
    const named = build({ mount: fresh, onDock, startDragging });
    const nameEl = fresh.querySelector(".yui-plate__name") as HTMLElement;
    expect(nameEl.textContent).toBe("YUI");
    act(() => named.setName("perlica"));
    expect(nameEl.textContent).toBe("perlica");
  });

  it("starts idle with an empty state label", () => {
    expect(el().getAttribute("data-state")).toBe("idle");
    expect(stateLabel().textContent).toBe("");
  });

  it("shows thinking while a turn runs", () => {
    act(() => plate.setBusy(true));
    expect(el().getAttribute("data-state")).toBe("thinking");
    expect(stateLabel().textContent).toBe(t("plate.thinking"));
  });

  it("responding outranks thinking, then unwinds back through thinking to idle", () => {
    act(() => plate.setBusy(true));
    act(() => plate.setLive(true));
    expect(el().getAttribute("data-state")).toBe("responding");
    expect(stateLabel().textContent).toBe(t("plate.responding"));

    act(() => plate.setLive(false));
    expect(el().getAttribute("data-state")).toBe("thinking");
    expect(stateLabel().textContent).toBe(t("plate.thinking"));

    act(() => plate.setBusy(false));
    expect(el().getAttribute("data-state")).toBe("idle");
    expect(stateLabel().textContent).toBe("");
  });

  it("shows responding when speech streams without a busy turn", () => {
    act(() => plate.setLive(true));
    expect(el().getAttribute("data-state")).toBe("responding");
    expect(stateLabel().textContent).toBe(t("plate.responding"));
  });

  it("shows waiting while a card waits, above thinking and below responding", () => {
    act(() => plate.setBusy(true));
    act(() => plate.setWaiting(true));
    expect(el().getAttribute("data-state")).toBe("waiting");
    expect(stateLabel().textContent).toBe(t("plate.waiting"));

    act(() => plate.setLive(true));
    expect(el().getAttribute("data-state")).toBe("responding");
    expect(stateLabel().textContent).toBe(t("plate.responding"));

    act(() => {
      plate.setLive(false);
      plate.setWaiting(false);
    });
    expect(el().getAttribute("data-state")).toBe("thinking");
    expect(stateLabel().textContent).toBe(t("plate.thinking"));

    act(() => plate.setBusy(false));
    expect(el().getAttribute("data-state")).toBe("idle");
    expect(stateLabel().textContent).toBe("");
  });

  it("re-applies the state label on locale change", () => {
    act(() => plate.setBusy(true));
    act(() => setLocale("ja"));
    expect(stateLabel().textContent).toBe(t("plate.thinking"));
  });

  it("reports a dock request when the button is clicked", () => {
    act(() => fireEvent.click(dock()));
    expect(onDock).toHaveBeenCalledTimes(1);
  });

  it("starts the OS window drag from a press on the plate", () => {
    act(() => fireEvent.mouseDown(el()));
    expect(startDragging).toHaveBeenCalledTimes(1);
  });

  it("does not drag the window from a press on the dock button", () => {
    act(() => fireEvent.mouseDown(dock()));
    expect(startDragging).not.toHaveBeenCalled();
  });

  it("removes itself and stops responding once disposed", () => {
    act(() => plate.dispose());
    expect(mount.querySelector(".yui-plate")).toBeNull();
  });

  it("shows the reconnecting label over the turn state", () => {
    act(() => plate.setBusy(true));
    act(() => plate.setConnection("reconnecting"));
    expect(el().getAttribute("data-conn")).toBe("reconnecting");
    expect(stateLabel().textContent).toBe(t("plate.reconnecting"));

    act(() => plate.setLive(true));
    expect(stateLabel().textContent).toBe(t("plate.reconnecting"));
  });

  it("shows the key-rejected label over responding and thinking", () => {
    act(() => plate.setBusy(true));
    act(() => plate.setLive(true));
    act(() => plate.setConnection("failed"));
    expect(el().getAttribute("data-conn")).toBe("failed");
    expect(stateLabel().textContent).toBe(t("plate.key_rejected"));
  });

  it("hands the label back to the turn state once the connection is up", () => {
    act(() => plate.setLive(true));
    act(() => plate.setConnection("failed"));
    act(() => plate.setConnection("up"));
    expect(el().getAttribute("data-conn")).toBe("up");
    expect(stateLabel().textContent).toBe(t("plate.responding"));
  });
});

describe("createMessagePlate without the window options", () => {
  let mount: HTMLElement;
  const plates: MessagePlate[] = [];

  beforeEach(() => {
    mount = document.createElement("div");
    document.body.appendChild(mount);
  });

  afterEach(() => {
    act(() => {
      for (const created of plates.splice(0)) created.dispose();
    });
    document.body.innerHTML = "";
  });

  const el = (): HTMLElement => mount.querySelector(".yui-plate") as HTMLElement;

  it("renders no dock button and no drag handle", () => {
    act(() => {
      plates.push(createMessagePlate({ mount }));
    });
    expect(mount.querySelector(".yui-plate__dock")).toBeNull();
    expect(el().hasAttribute("data-draggable")).toBe(false);
  });
});
