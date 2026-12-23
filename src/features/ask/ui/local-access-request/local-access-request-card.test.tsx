// @vitest-environment jsdom
/** local-access-request-card.test.tsx — folder access card in the Ask window through its React component. */

import { within } from "@testing-library/dom";
import { act, fireEvent } from "@testing-library/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LocalAccessRequestFrame } from "../../../../contract";
import { setLocale } from "../../../../ui/i18n";
import {
  type LocalAccessAnswerPort,
  LocalAccessRequestCard,
  localAccessRequestTitle,
} from "./local-access-request-card";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOSTILE = "<img src=x onerror=alert(1)>";

const mounted: Array<{ unmount(): void }> = [];

function frame(over: Partial<LocalAccessRequestFrame> = {}): LocalAccessRequestFrame {
  return {
    type: "local_access_request",
    request_id: "r1",
    name: "Yui",
    kind: "folder_read",
    folder_path: "~/Desktop/docs",
    target_path: "~/Desktop/docs/notes.md",
    why: "Checking the launch checklist.",
    expires_at: 60_000,
    ...over,
  };
}

/** The card with the warning's state its window owns. */
function Card({
  frame,
  answer,
}: {
  frame: LocalAccessRequestFrame;
  answer: LocalAccessAnswerPort;
}) {
  const [warning, setWarning] = useState(false);
  return (
    <LocalAccessRequestCard
      frame={frame}
      answer={answer}
      warning={warning}
      onWarning={setWarning}
    />
  );
}

function renderCard(f: LocalAccessRequestFrame = frame(), answer: LocalAccessAnswerPort = vi.fn()) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(<Card frame={f} answer={answer} />));
  const handle = {
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
  mounted.push(handle);
  const view = within(host);
  return { host, view, answer };
}

beforeEach(() => {
  setLocale("en");
});

afterEach(() => {
  for (const item of mounted.splice(0)) item.unmount();
  document.body.innerHTML = "";
});

it.each([
  [
    "folder",
    frame(),
    [
      ["Deny", "soft"],
      ["Allow", "outline"],
      ["Add a note", "link"],
    ],
  ],
  [
    "command",
    execFrame(),
    [
      ["Deny", "soft"],
      ["Run once", "outline"],
      ["Allow this command here for this session", "link"],
      ["Add a note", "link"],
      ["Allow every command until I quit…", "link"],
    ],
  ],
])("puts Deny first and filled on a %s request, and fills nothing that allows", (_, f, expected) => {
  const buttons = renderCard(f).view.getAllByRole<HTMLButtonElement>("button");
  expect(buttons.map((b) => [b.textContent, b.dataset.variant])).toEqual(expected);
});

it("reads a command request as its folder, the command, the risk and why, then the answers", () => {
  const { host } = renderCard(execFrame());
  expect(host.textContent).toBe(
    [
      "in ~/Desktop/app",
      "pnpm vitest run --project unit",
      "This command runs with your account's permissions. It can change or delete files outside this folder and use the network.",
      "“Run the unit tests you asked about”",
      "Sent only with Deny. Enter sends Deny, Shift+Enter starts a new line",
      "Deny",
      "Run once",
      "Allow this command here for this session",
      "Runs again without asking, only this exact command in this folder, until you quit YUI.",
      "Add a note",
      "Allow every command until I quit…",
    ].join(""),
  );
});

it.each([
  ["en", "It can change or delete files outside this folder and use the network."],
  ["ko", "이 폴더 밖의 파일을 바꾸거나 지울 수 있고, 네트워크를 쓸 수 있어요."],
  ["ja", "このフォルダ外のファイルを変更・削除したり、ネットワークを使ったりできます。"],
] as const)("says in %s that a command can delete files", (locale, line) => {
  setLocale(locale);
  expect(renderCard(execFrame()).host.textContent).toContain(line);
});

it("renders folder, target, scope, why and footer as plain text without code elements", () => {
  const f = frame();
  const { host } = renderCard(f);
  const card = host.querySelector("section");
  const pathEl = host.querySelector(".yui-local-card__path");
  const targetEl = host.querySelector(".yui-local-card__target");

  expect({
    title: localAccessRequestTitle(f),
    ariaLabel: card?.getAttribute("aria-label"),
    path: pathEl?.textContent,
    target: targetEl?.textContent,
    hasCode: host.querySelector("code") !== null,
    scope: host.querySelector(".yui-ask-card__risk")?.textContent,
    why: host.querySelector(".yui-settings-card__why")?.textContent,
    foot: host.querySelector(".yui-settings-card__shared")?.textContent,
  }).toEqual({
    title: "Yui wants to read files",
    ariaLabel: "Folder access request waiting for your answer",
    path: "~/Desktop/docs",
    target: "notes.md",
    hasCode: false,
    scope: "Read files in this folder and its subfolders for this session",
    why: "“Checking the launch checklist.”",
    foot: "Take back any time in Settings › Permissions.",
  });
});

it("renders the Read & edit title and scope for a folder_write request", () => {
  const f = frame({ kind: "folder_write" });
  const { host } = renderCard(f);

  expect({
    title: localAccessRequestTitle(f),
    scope: host.querySelector(".yui-ask-card__risk")?.textContent,
  }).toEqual({
    title: "Yui wants to edit files",
    scope: "Read and edit files in this folder and its subfolders for this session",
  });
});

it("shows only the path under the folder as target, the full path otherwise, and omits it when equal", () => {
  const cases = [
    "~/Desktop/docs/a.txt",
    "~/Desktop/docs/notes/c.md",
    "/other/file.txt",
    "~/Desktop/docs-other/x.txt",
    "~/Desktop/docs",
  ];
  const rendered = cases.map((target_path) => {
    const { host } = renderCard(frame({ folder_path: "~/Desktop/docs", target_path }));
    return host.querySelector(".yui-local-card__target")?.textContent ?? null;
  });

  expect(rendered).toEqual([
    "a.txt",
    "notes/c.md",
    "/other/file.txt",
    "~/Desktop/docs-other/x.txt",
    null,
  ]);
});

it.each([
  ["folder_path", frame({ folder_path: HOSTILE }), HOSTILE],
  ["target_path", frame({ target_path: HOSTILE }), HOSTILE],
  ["why", frame({ why: HOSTILE }), `“${HOSTILE}”`],
])("prints hostile %s as plain text and creates no element from it", (_field, f, expected) => {
  const { host } = renderCard(f);
  expect(host.textContent).toContain(expected);
  expect(host.querySelector("img")).toBeNull();
});

it("calls answer(id, true) once on Allow even when clicked twice", () => {
  const answer = vi.fn<LocalAccessAnswerPort>(async () => {});
  const { view } = renderCard(frame({ request_id: "r7" }), answer);
  const allowBtn = view.queryByRole("button", { name: "Allow" });
  expect(allowBtn).not.toBeNull();

  act(() => {
    fireEvent.click(allowBtn!);
    fireEvent.click(allowBtn!);
  });

  expect(answer).toHaveBeenCalledExactlyOnceWith("r7", "allow");
});

it("opens a focused note with Add a note and sends Deny with the trimmed note once", () => {
  const answer = vi.fn<LocalAccessAnswerPort>(async () => {});
  const { view } = renderCard(frame({ request_id: "r8" }), answer);
  const addNote = view.queryByRole("button", { name: "Add a note" });
  expect(addNote).not.toBeNull();

  act(() => fireEvent.click(addNote!));
  const field = view.queryByRole<HTMLTextAreaElement>("textbox");
  expect(field).not.toBeNull();
  expect(document.activeElement).toBe(field);

  act(() => fireEvent.input(field!, { target: { value: "  Only read the draft  " } }));
  const denyBtn = view.queryByRole("button", { name: "Deny" });
  expect(denyBtn).not.toBeNull();
  act(() => {
    fireEvent.click(denyBtn!);
    fireEvent.click(denyBtn!);
  });

  expect(answer).toHaveBeenCalledExactlyOnceWith("r8", "deny", "Only read the draft");
});

it("sends Deny once on Enter in the note and ignores Shift+Enter and IME composition", () => {
  const answer = vi.fn<LocalAccessAnswerPort>(async () => {});
  const { view } = renderCard(frame({ request_id: "r9" }), answer);
  const addNote = view.queryByRole("button", { name: "Add a note" });
  expect(addNote).not.toBeNull();

  act(() => fireEvent.click(addNote!));
  const field = view.queryByRole<HTMLTextAreaElement>("textbox");
  expect(field).not.toBeNull();
  act(() => fireEvent.input(field!, { target: { value: "Not that folder" } }));

  const dispatchEnter = (init: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      ...init,
    });
    if (init.keyCode !== undefined) Object.defineProperty(e, "keyCode", { value: init.keyCode });
    act(() => void field!.dispatchEvent(e));
  };

  dispatchEnter({ shiftKey: true });
  dispatchEnter({ isComposing: true });
  dispatchEnter({ keyCode: 229 });
  expect(answer).not.toHaveBeenCalled();

  dispatchEnter();
  dispatchEnter();
  expect(answer).toHaveBeenCalledExactlyOnceWith("r9", "deny", "Not that folder");
});

it("cuts a pasted note to 200 code points, counting each emoji as one", () => {
  const { view } = renderCard();
  const addNote = view.queryByRole("button", { name: "Add a note" });
  expect(addNote).not.toBeNull();

  act(() => fireEvent.click(addNote!));
  const field = view.queryByRole<HTMLTextAreaElement>("textbox");
  expect(field).not.toBeNull();
  act(() => fireEvent.input(field!, { target: { value: "😀".repeat(201) } }));

  expect([...field!.value].length).toBe(200);
});

it("shows Time ran out, so access was not granted and no buttons in the expired phase", () => {
  const { host, view } = renderCard(frame({ phase: "expired", expires_at: undefined }));

  expect(host.textContent).toContain("Time ran out, so access was not granted");
  expect(view.queryByRole("status")?.textContent).toBe("Time ran out, so access was not granted");
  expect(view.queryAllByRole("button")).toHaveLength(0);
});

function execFrame(over: Partial<LocalAccessRequestFrame> = {}): LocalAccessRequestFrame {
  return frame({
    kind: "exec",
    folder_path: "~/Desktop/app",
    target_path: "",
    command: "pnpm vitest run --project unit",
    why: "Run the unit tests you asked about",
    ...over,
  });
}

it("renders command, cwd, risk, why, session scope note and no footer for an exec request", () => {
  const f = execFrame();
  const { host, view } = renderCard(f);
  const card = host.querySelector("section");

  expect({
    title: localAccessRequestTitle(f),
    ariaLabel: card?.getAttribute("aria-label"),
    command: host.querySelector("code.yui-local-card__command")?.textContent,
    cwd: host.querySelector(".yui-local-card__cwd")?.textContent,
    risk: host.querySelector(".yui-ask-card__risk")?.textContent,
    why: host.querySelector(".yui-settings-card__why")?.textContent,
    scopeNote: host.querySelector(".yui-local-card__scope-note")?.textContent,
    hasFooter: host.querySelector(".yui-settings-card__shared") !== null,
    buttons: view.queryAllByRole("button").map((b) => b.textContent),
  }).toEqual({
    title: "Yui wants to run a command",
    ariaLabel: "Command request waiting for your answer",
    command: "pnpm vitest run --project unit",
    cwd: "in ~/Desktop/app",
    risk: "This command runs with your account's permissions. It can change or delete files outside this folder and use the network.",
    why: "“Run the unit tests you asked about”",
    scopeNote:
      "Runs again without asking, only this exact command in this folder, until you quit YUI.",
    hasFooter: false,
    buttons: [
      "Deny",
      "Run once",
      "Allow this command here for this session",
      "Add a note",
      "Allow every command until I quit…",
    ],
  });
});

it("sends deny with the trimmed note once on an exec request and shows the Deny-only note hint", () => {
  const answer = vi.fn<LocalAccessAnswerPort>(async () => {});
  const { host, view } = renderCard(execFrame({ request_id: "e1" }), answer);
  const addNote = view.queryByRole("button", { name: "Add a note" });
  expect(addNote).not.toBeNull();

  act(() => fireEvent.click(addNote!));
  expect(host.querySelector(".yui-settings-card__hint")?.textContent).toBe(
    "Sent only with Deny. Enter sends Deny, Shift+Enter starts a new line",
  );
  const field = view.queryByRole<HTMLTextAreaElement>("textbox");
  expect(field).not.toBeNull();
  act(() => fireEvent.input(field!, { target: { value: "  Only the render tests, please  " } }));

  const denyBtn = view.queryByRole("button", { name: "Deny" });
  expect(denyBtn).not.toBeNull();
  act(() => {
    fireEvent.click(denyBtn!);
    fireEvent.click(denyBtn!);
  });

  expect(answer).toHaveBeenCalledExactlyOnceWith("e1", "deny", "Only the render tests, please");
});

it.each([
  ["Run once", "once"],
  ["Allow this command here for this session", "allow"],
] as const)("sends %s once without any typed note on an exec request", (label, decision) => {
  const answer = vi.fn<LocalAccessAnswerPort>(async () => {});
  const { view } = renderCard(execFrame({ request_id: "e2" }), answer);
  const addNote = view.queryByRole("button", { name: "Add a note" });
  expect(addNote).not.toBeNull();
  act(() => fireEvent.click(addNote!));
  const field = view.queryByRole<HTMLTextAreaElement>("textbox");
  expect(field).not.toBeNull();
  act(() => fireEvent.input(field!, { target: { value: "Ignored note" } }));

  const btn = view.queryByRole("button", { name: label });
  expect(btn).not.toBeNull();
  act(() => {
    fireEvent.click(btn!);
    fireEvent.click(btn!);
  });

  expect(answer).toHaveBeenCalledExactlyOnceWith("e2", decision);
});

it("shows Time ran out, so it was not run and no buttons for an expired exec request", () => {
  const { host, view } = renderCard(execFrame({ phase: "expired", expires_at: undefined }));

  expect(host.querySelector("section")?.getAttribute("aria-label")).toBe(
    "Command request waiting for your answer",
  );
  expect(view.queryByRole("status")?.textContent).toBe("Time ran out, so it was not run");
  expect(view.queryAllByRole("button")).toHaveLength(0);
});

it("shows the Row 3 allow-all link on an exec card and omits it on a folder card", () => {
  const execView = renderCard(execFrame()).view;
  const folderView = renderCard(frame({ kind: "folder_write" })).view;

  expect(
    execView.queryByRole("button", { name: "Allow every command until I quit…" }),
  ).not.toBeNull();
  expect(
    folderView.queryByRole("button", { name: "Allow every command until I quit…" }),
  ).toBeNull();
});

it("swaps to the allow-all warning, focuses Cancel, returns on Cancel, and confirms allow_all once", async () => {
  let rejectAnswer!: (err: Error) => void;
  const answer = vi
    .fn<LocalAccessAnswerPort>()
    .mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          rejectAnswer = reject;
        }),
    )
    .mockResolvedValueOnce(undefined);
  const { host, view } = renderCard(execFrame({ request_id: "e5" }), answer);

  const openLink = view.queryByRole("button", { name: "Allow every command until I quit…" });
  expect(openLink).not.toBeNull();
  act(() => void fireEvent.click(openLink!));

  expect(view.queryByRole("alertdialog")?.getAttribute("aria-label")).toBe(
    "Allow all commands for Yui?",
  );
  expect(host.textContent).toContain(
    "Every command Yui runs will run without asking, in any folder, with your account's permissions, including deleting files or sending data over the network.",
  );
  expect(host.textContent).toContain(
    "File tools still ask per folder, but a shell command can do anything your account can. Turn this off any time from the status label or Settings › Permissions.",
  );
  expect(host.textContent).not.toContain("Also runs now");

  const cancelBtn = view.queryByRole<HTMLButtonElement>("button", { name: "Cancel" });
  const confirmBtn = view.queryByRole<HTMLButtonElement>("button", {
    name: "Allow until I quit YUI",
  });
  expect(cancelBtn).not.toBeNull();
  expect(confirmBtn).not.toBeNull();
  expect(document.activeElement).toBe(cancelBtn);
  expect([cancelBtn!.dataset.variant, confirmBtn!.dataset.variant]).toEqual(["soft", "danger"]);

  act(() => void fireEvent.click(cancelBtn!));
  expect(answer).not.toHaveBeenCalled();
  expect(view.queryByRole("alertdialog")).toBeNull();
  expect(document.activeElement).toBe(
    view.queryByRole("button", { name: "Allow every command until I quit…" }),
  );

  act(
    () =>
      void fireEvent.click(view.getByRole("button", { name: "Allow every command until I quit…" })),
  );
  const confirmAgain = view.getByRole<HTMLButtonElement>("button", {
    name: "Allow until I quit YUI",
  });
  const cancelAgain = view.getByRole<HTMLButtonElement>("button", { name: "Cancel" });

  act(() => {
    fireEvent.click(confirmAgain);
    fireEvent.click(confirmAgain);
  });
  expect(answer).toHaveBeenCalledExactlyOnceWith("e5", "allow_all");
  expect(confirmAgain.disabled).toBe(true);
  expect(cancelAgain.disabled).toBe(true);

  await act(async () => {
    rejectAnswer(new Error("ipc failed"));
  });
  expect(confirmAgain.disabled).toBe(false);
  expect(cancelAgain.disabled).toBe(false);

  act(() => void fireEvent.click(confirmAgain));
  expect(answer).toHaveBeenCalledTimes(2);
  expect(answer).toHaveBeenLastCalledWith("e5", "allow_all");
});
