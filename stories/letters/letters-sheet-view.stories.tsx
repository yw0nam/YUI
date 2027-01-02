import "../../src/ui/controls/card-window/card-window.css";
import "../../src/features/letters/ui/sheet/letters-sheet.css";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useMemo } from "react";
import {
  type LettersSheetDraw,
  LettersSheetView,
  type SheetMode,
} from "../../src/features/letters/ui/sheet/letters-sheet-view";
import type { Letter } from "../../src/settings/letters/letters-store";
import { avatarEl } from "../../src/ui/avatar/avatar";
import { getLocale } from "../../src/ui/i18n";
import { createDrawStore } from "../../src/ui/react-root/draw-store";
import { CompanionWindowStage } from "../stages/companion-window-stage";

const NOW = new Date(2027, 0, 2, 18, 0).getTime();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const OPEN_LETTERS: Letter[] = [
  {
    id: "letter-newest",
    written_at: NOW - 2 * HOUR,
    read_at: null,
    closed_at: null,
    text: [
      "You stayed at the keyboard past sunset again, so I left the tea warm by the window.",
      "While you were debugging the Vite config, I sorted through the notes from yesterday's build and kept only the parts that actually mattered.",
      "Take five minutes away from the monitor before you open the next pull request.",
    ].join("\n\n"),
  },
  {
    id: "letter-second",
    written_at: NOW - 19 * HOUR,
    read_at: null,
    closed_at: null,
    text: [
      "Rain started right after lunch. It looked nice against the windowpane from my corner of the screen.",
      "If you want to review the older letters later, I tucked them into the archive.",
    ].join("\n\n"),
  },
  {
    id: "letter-oldest",
    written_at: NOW - 2 * DAY,
    read_at: NOW - DAY,
    closed_at: null,
    text: "Just leaving a short note so tomorrow morning starts a little quieter.",
  },
];

const PAST_LETTERS: Letter[] = [
  {
    id: "past-1",
    written_at: NOW - 4 * DAY,
    read_at: NOW - 4 * DAY + HOUR,
    closed_at: NOW - 3 * DAY,
    text: "Thank you for fixing the speech bubble shadow margin — it feels much cleaner over bright windows now.",
  },
  {
    id: "past-2",
    written_at: NOW - 9 * DAY,
    read_at: NOW - 8 * DAY,
    closed_at: NOW - 8 * DAY,
    text: "First winter evening on the new display. The Hearth theme suits late coding sessions.",
  },
];

function LettersSheetHarness({
  open,
  past,
  mode,
  selectedId,
  side = "right",
}: {
  open: Letter[];
  past: Letter[];
  mode: SheetMode;
  selectedId: string | null;
  side?: "left" | "right";
}) {
  const locale = getLocale();
  const face = useMemo(() => avatarEl({ id: "preset-haneul", name: "Haneul" }, 16), []);
  const store = useMemo(
    () =>
      createDrawStore<LettersSheetDraw>({
        open,
        past,
        mode,
        selectedId,
        confirm: false,
        shown: true,
        side,
        name: "Haneul",
        now: NOW,
        locale,
        swapKey: 0,
        focusIntent: null,
      }),
    [open, past, mode, selectedId, side, locale],
  );

  const actions = useMemo(
    () => ({
      onPage(delta: -1 | 1) {
        const cur = store.get();
        const idx = cur.open.findIndex((l) => l.id === cur.selectedId);
        const next = cur.open[idx + delta];
        if (!next) return;
        store.set({ selectedId: next.id, confirm: false, swapKey: cur.swapKey + 1 });
      },
      onShowPast() {
        const cur = store.get();
        store.set({ mode: "past", confirm: false, swapKey: cur.swapKey + 1 });
      },
      onBackFromPast() {
        const cur = store.get();
        const first = cur.open[0];
        store.set({
          mode: first ? "open" : "blank",
          selectedId: first?.id ?? null,
          confirm: false,
          swapKey: cur.swapKey + 1,
        });
      },
      onSelectPast(id: string) {
        const cur = store.get();
        store.set({ mode: "pastone", selectedId: id, confirm: false, swapKey: cur.swapKey + 1 });
      },
      onAskThrow() {
        store.set({ confirm: true });
      },
      onCancelThrow() {
        store.set({ confirm: false });
      },
      onConfirmThrow() {
        const cur = store.get();
        const remaining = cur.open.filter((l) => l.id !== cur.selectedId);
        const next = remaining[0];
        store.set({
          open: remaining,
          mode: next ? "open" : "blank",
          selectedId: next?.id ?? null,
          confirm: false,
          swapKey: cur.swapKey + 1,
        });
      },
      onClose() {},
      onOpenThings() {},
      onHeight() {},
      startDragging() {},
    }),
    [store],
  );

  return <LettersSheetView store={store} face={face} actions={actions} />;
}

const meta: Meta = {
  title: "Letters/LettersSheetView",
  parameters: {
    surface: "floating",
  },
};

export default meta;
type Story = StoryObj;

export const UnreadMultiPage: Story = {
  render: () => (
    <LettersSheetHarness
      open={OPEN_LETTERS}
      past={PAST_LETTERS}
      mode="open"
      selectedId={OPEN_LETTERS[0].id}
    />
  ),
};

export const PastLettersList: Story = {
  render: () => (
    <LettersSheetHarness
      open={OPEN_LETTERS}
      past={PAST_LETTERS}
      mode="past"
      selectedId={null}
    />
  ),
};

export const EmptyState: Story = {
  render: () => <LettersSheetHarness open={[]} past={[]} mode="blank" selectedId={null} />,
};

export const MultiWindowCompanionStage: Story = {
  render: () => (
    <CompanionWindowStage characterName="Haneul" companionLabel="Letters window" side="right">
      <LettersSheetHarness
        open={OPEN_LETTERS}
        past={PAST_LETTERS}
        mode="open"
        selectedId={OPEN_LETTERS[0].id}
        side="right"
      />
    </CompanionWindowStage>
  ),
};
