// Opening an https address hands it to the OS opener; other protocols open nothing and a non-URL throws TypeError.

import { beforeEach, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { openHttpsUrl } from "./open-https-url";

beforeEach(() => invoke.mockResolvedValue(undefined));

it.each<[address: string, result: string | null | ErrorConstructor]>([
  ["https://example.com/a b", "https://example.com/a%20b"],
  ["http://example.com/a b", null],
  ["file:///tmp/a b", null],
  ["javascript:alert(1)", null],
  ["not a url", TypeError],
])("openHttpsUrl(%s) opens %s", async (address, result) => {
  if (result === TypeError) {
    await expect(openHttpsUrl(address)).rejects.toThrow(TypeError);
    return;
  }
  await openHttpsUrl(address);
  if (result === null) expect(invoke).not.toHaveBeenCalled();
  else expect(invoke).toHaveBeenCalledExactlyOnceWith("plugin:opener|open_url", { url: result });
});
