// @vitest-environment jsdom

/**
 * boot-error.test.tsx
 *
 * Boot-failure notice (issue #316): classification of the boot error into
 * actionable guidance (ConfigError → file + issues, otherwise VRM guidance),
 * and the dismissible DOM notice itself.
 */

import { act, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./boot-error.css", () => ({}));

import { ConfigError } from "../../config/validators/shared";
import { setLocale, t } from "../i18n";
import { bootErrorContent, showBootError } from "./boot-error";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("bootErrorContent — failure classification", () => {
  beforeEach(() => setLocale("en"));

  it("ConfigError maps to config guidance naming the file, issues as detail", () => {
    const err = new ConfigError("endpoints.json", ["chat_base_url: not a valid URL"]);
    const content = bootErrorContent(err);
    expect(content.title).toBe(t("boot.error_title"));
    expect(content.guidance).toBe(t("boot.error_config", { file: "endpoints.json" }));
    expect(content.guidance).toContain("endpoints.json");
    expect(content.detail).toBe("chat_base_url: not a valid URL");
  });

  it("ConfigError with multiple issues joins them in the detail", () => {
    const err = new ConfigError("avatar.json", ["vrm_url: missing", "framing.fov: not a number"]);
    expect(bootErrorContent(err).detail).toBe("vrm_url: missing; framing.fov: not a number");
  });

  it("any other error maps to the VRM guidance with the raw error as detail", () => {
    const content = bootErrorContent(new Error("fetch of /vrms/carlotta.vrm failed"));
    expect(content.title).toBe(t("boot.error_title"));
    expect(content.guidance).toBe(t("boot.error_vrm"));
    expect(content.detail).toBe("Error: fetch of /vrms/carlotta.vrm failed");
  });
});

describe("showBootError — dismissible DOM notice", () => {
  let mount: HTMLElement;
  const teardowns: (() => void)[] = [];

  const show = (err: unknown, cause?: "graphics"): HTMLElement =>
    showBootError(mount, err, (dispose) => teardowns.push(dispose), cause);

  beforeEach(() => {
    setLocale("en");
    mount = document.createElement("div");
    document.body.appendChild(mount);
  });

  afterEach(() => {
    act(() => {
      for (const dispose of teardowns.splice(0)) dispose();
    });
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("mounts a role=alert notice carrying title, guidance and detail", () => {
    const el = show(new Error("boom"));
    expect(el.getAttribute("role")).toBe("alert");
    expect(mount.contains(el)).toBe(true);
    expect(el.textContent).toContain(t("boot.error_title"));
    expect(el.textContent).toContain(t("boot.error_vrm"));
    expect(el.textContent).toContain("Error: boom");
  });

  it("folds the raw detail behind a disclosure", () => {
    const fold = show(new Error("boom")).querySelector("details");
    expect([fold?.open, fold?.querySelector("summary")?.textContent]).toEqual([false, "Details"]);
    expect(fold?.textContent).toContain("Error: boom");
  });

  it("renders ConfigError guidance with the failing file name", () => {
    const el = show(new ConfigError("motions.json", ["idle: vrma_path missing"]));
    expect(el.textContent).toContain("motions.json");
    expect(el.textContent).toContain("idle: vrma_path missing");
  });

  it("dismiss button removes the notice from the DOM", () => {
    const el = show(new Error("boom"));
    const dismiss = el.querySelector<HTMLButtonElement>(".yui-boot-error__dismiss");
    expect(dismiss).not.toBeNull();
    expect(dismiss?.getAttribute("aria-label")).toBe(t("boot.error_dismiss"));
    if (dismiss) fireEvent.click(dismiss);
    expect(mount.contains(el)).toBe(false);
  });

  it("leaves with its window when the registered disposer runs, twice without throwing", () => {
    const el = show(new Error("boom"));
    const dispose = teardowns[0]!;

    act(() => dispose());
    expect(mount.contains(el)).toBe(false);
    expect(() => dispose()).not.toThrow();
  });

  it("offers Try again for a graphics failure and reloads on press, but offers none for a VRM failure", () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });

    const vrmCard = show(new Error("missing vrm"));
    expect(within(vrmCard).queryByRole("button", { name: "Try again" })).toBeNull();

    const graphicsCard = show(new Error("WebGL context creation failed"), "graphics");
    expect(graphicsCard.textContent).toContain(
      "Graphics (WebGL) could not start, so the character cannot be drawn. If trying again does not help, restart the computer.",
    );
    const retry = within(graphicsCard).queryByRole<HTMLButtonElement>("button", {
      name: "Try again",
    });
    expect(retry).not.toBeNull();
    expect(retry?.dataset.variant).toBe("soft");

    fireEvent.click(retry!);
    expect(reload).toHaveBeenCalledOnce();
  });
});
