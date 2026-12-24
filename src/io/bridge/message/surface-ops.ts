/**
 * Each pet → message surface op once: the `RemoteSurfaces` call that sends it, its payload, the call
 * that draws it in the message window, and whether `ready` replays it. The key order is the replay
 * order; a bubble op draws the speech bubble and its quoted turn.
 */

import type { MessageControlOp } from "./message-bridge";
import type { RemoteSurfaces } from "./message-remote";

type Control = (op: MessageControlOp) => void;

interface Flags<P> {
  /** `ready` sends the last payload again, or `initial` before any call. */
  replay?: true;
  initial?: P;
  bubble?: true;
}

function entry<M extends keyof RemoteSurfaces, P extends object, const F extends Flags<P>>(
  method: M,
  encode: (...args: Parameters<RemoteSurfaces[M]>) => P,
  receive: (payload: P, port: Pick<RemoteSurfaces, M>, control: Control) => void,
  // An entry without flags has none set; F only carries the literal flags a call passes.
  flags = {} as F,
) {
  return { method, encode, receive, ...flags };
}

export const surfaceOps = {
  waiting: entry(
    "setWaiting",
    (waiting) => ({ waiting }),
    (p, s) => s.setWaiting(p.waiting),
    { replay: true },
  ),
  commands: entry(
    "setCommands",
    (commands) => ({ commands }),
    (p, s) => s.setCommands(p.commands),
    { replay: true },
  ),
  "command-reply": entry(
    "showCommandReply",
    (reply) => ({ reply }),
    (p, s) => s.showCommandReply(p.reply),
    { replay: true },
  ),
  "attachment-limits": entry(
    "setAttachmentLimits",
    (limits) => ({ limits }),
    (p, s) => s.setAttachmentLimits(p.limits),
    { replay: true },
  ),
  name: entry(
    "setName",
    (name) => ({ name }),
    (p, s) => s.setName(p.name),
    { replay: true },
  ),
  busy: entry(
    "setBusy",
    (busy) => ({ busy }),
    (p, s) => s.setBusy(p.busy),
    {
      replay: true,
      initial: { busy: false },
    },
  ),
  begin: entry(
    "beginSpeech",
    (_, opts) =>
      opts?.parks !== undefined
        ? { aside: opts.aside === true, parks: opts.parks }
        : opts?.aside === true
          ? { aside: true }
          : {},
    (p, s) =>
      "parks" in p
        ? s.beginSpeech(undefined, { aside: p.aside === true, parks: p.parks })
        : "aside" in p && p.aside === true
          ? s.beginSpeech(undefined, { aside: true })
          : s.beginSpeech(),
    { bubble: true },
  ),
  restore: entry(
    "restoreSpeech",
    () => ({}),
    (_, s) => s.restoreSpeech(),
    { bubble: true },
  ),
  push: entry(
    "pushSpeech",
    (text, _identity, sentence) => (sentence === undefined ? { text } : { text, sentence }),
    (p, s) => s.pushSpeech(p.text, undefined, p.sentence),
    {
      bubble: true,
    },
  ),
  playback: entry(
    "speechPlayback",
    (event) => ({ event }),
    (p, s) => s.speechPlayback(p.event),
    { bubble: true },
  ),
  end: entry(
    "endSpeech",
    (opts) => (opts?.defer ? { defer: true } : {}),
    (p, s) => s.endSpeech(p.defer ? { defer: true } : undefined),
    { bubble: true },
  ),
  finish: entry(
    "finishSpeech",
    (outcome) => (outcome ? { played: outcome.played, failed: outcome.failed } : {}),
    (p, s) =>
      s.finishSpeech(
        p.played !== undefined && p.failed !== undefined
          ? { played: p.played, failed: p.failed }
          : undefined,
      ),
    { bubble: true },
  ),
  hide: entry(
    "hideSpeech",
    () => ({}),
    (_, s) => s.hideSpeech(),
    { bubble: true },
  ),
  quote: entry(
    "quoteUser",
    (quote) => ({ quote }),
    (p, s) => s.quoteUser(p.quote),
    {
      bubble: true,
    },
  ),
  "quote-signals": entry(
    "quoteSignals",
    (lines) => ({ lines }),
    (p, s) => s.quoteSignals(p.lines),
    { bubble: true },
  ),
  "quote-trigger": entry(
    "quoteTrigger",
    (text) => ({ text }),
    (p, s) => s.quoteTrigger(p.text),
    { bubble: true },
  ),
  "settle-quote": entry(
    "settleQuote",
    () => ({}),
    (_, s) => s.settleQuote(),
    { bubble: true },
  ),
  "clear-quote": entry(
    "clearQuote",
    () => ({}),
    (_, s) => s.clearQuote(),
    { bubble: true },
  ),
  "summon-input": entry(
    "summonInput",
    (draft) => (draft ? { draft } : {}),
    (p, s) => s.summonInput(p.draft),
  ),
  "dismiss-input": entry(
    "dismissInput",
    () => ({}),
    (_, s) => s.dismissInput(),
  ),
  "hand-over-input": entry(
    "handOverInput",
    (id) => ({ id }),
    (p, s) => s.handOverInput(p.id),
  ),
  "clear-input": entry(
    "clearInput",
    () => ({}),
    (_, s) => s.clearInput(),
  ),
  "input-error": entry(
    "showInputError",
    (message, action) =>
      action === "retry"
        ? { message, retry: true }
        : action
          ? { message, action: { label: action.label } }
          : { message },
    (p, s, control) =>
      s.showInputError(
        p.message,
        "retry" in p
          ? "retry"
          : p.action
            ? { label: p.action.label, onClick: () => control({ op: "input-error-action" }) }
            : undefined,
      ),
  ),
  "speech-actions": entry(
    "showSpeechActions",
    (actions, opts) => ({
      actions: actions.map(({ label, busy }) => (busy ? { label, busy } : { label })),
      ...(opts?.for === undefined ? {} : { tied: true }),
      ...(opts?.expiresMs === undefined ? {} : { expiresMs: opts.expiresMs }),
    }),
    (p, s, control) =>
      s.showSpeechActions(
        p.actions.map(({ label, busy }, index) => ({
          label,
          busy,
          onClick: () => control({ op: "speech-action", index }),
        })),
        ...(p.tied || p.expiresMs !== undefined ? [{ tied: p.tied, expiresMs: p.expiresMs }] : []),
      ),
  ),
  "restore-input": entry(
    "restoreInput",
    (text, images) => ({ text, images }),
    (p, s) => s.restoreInput(p.text, p.images),
  ),
  threads: entry(
    "setThreads",
    (threads) => ({ threads }),
    (p, s) => s.setThreads(p.threads),
    { replay: true },
  ),
  files: entry(
    "setFilePills",
    (items) => ({ items }),
    (p, s) => s.setFilePills(p.items),
    { replay: true },
  ),
  "things-availability": entry(
    "setThingsAvailability",
    (value) => ({ value }),
    (p, s) => s.setThingsAvailability(p.value),
    { replay: true },
  ),
  "open-things": entry(
    "openThings",
    () => ({}),
    (_, s) => s.openThings(),
  ),
};

type Table = typeof surfaceOps;
type OpName = keyof Table;

/** Pet → message: one call on the message window's local `Surfaces`. */
export type MessageSurfaceOp = {
  [K in OpName]: { op: K } & ReturnType<Table[K]["encode"]>;
}[OpName];

/** The calls the message window makes to draw the named ops. */
export type SurfacePort<K extends OpName = OpName> = Pick<RemoteSurfaces, Table[K]["method"]>;

interface AnyEntry extends Flags<object> {
  method: string;
  encode(...args: unknown[]): object;
  receive(payload: unknown, port: SurfacePort, control: Control): void;
}

// The entries' payload types differ, so the code that iterates the table casts to one shape.
const entries = Object.entries(surfaceOps) as unknown as [OpName, AnyEntry][];

/** Draws one op on the port; false when the op names no entry. */
export function receiveSurfaceOp<O extends MessageSurfaceOp>(
  op: O,
  port: SurfacePort<O["op"]>,
  control: Control,
): boolean {
  if (!Object.hasOwn(surfaceOps, op.op)) return false;
  // The port holds the method of the op's own entry, the only one its receive calls.
  (surfaceOps[op.op] as unknown as AnyEntry).receive(op, port as SurfacePort, control);
  return true;
}

/** The `RemoteSurfaces` calls that send each op, and `replay` for a message window that comes up later. */
export function createSurfaceSender(emit: (op: MessageSurfaceOp) => void) {
  const held = new Map<OpName, MessageSurfaceOp>();
  const send = (op: OpName, replay: boolean | undefined, payload: object): MessageSurfaceOp => {
    // The payload is the one this op's own entry encodes.
    const sent = { op, ...payload } as MessageSurfaceOp;
    if (replay) held.set(op, sent);
    return sent;
  };
  for (const [op, e] of entries) if (e.initial) send(op, e.replay, e.initial);
  // Every entry adds the method it names, so the object holds each port method.
  const methods = Object.fromEntries(
    entries.map(([op, e]) => [
      e.method,
      (...args: unknown[]) => emit(send(op, e.replay, e.encode(...args))),
    ]),
  ) as SurfacePort;
  return {
    methods,
    replay(): void {
      for (const [op] of entries) {
        const sent = held.get(op);
        if (sent) emit(sent);
      }
    },
  };
}
