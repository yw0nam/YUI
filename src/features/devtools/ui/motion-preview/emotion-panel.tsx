/** The Emotion section: the emotion rows, intensity and transition, then → neutral. */

import { useRef, useState } from "react";
import type { EmotionId } from "../../../../contract";
import type { FaceLease, RenderEmotionSignal } from "../../../../renderer";
import { Button } from "../../../../ui/controls/button/button";
import type { MotionPreview } from "./motion-preview";
import { PreviewRow } from "./preview-row";
import { RailSliderRow } from "./rail-row";

const EMOTION_ORDER: EmotionId[] = [
  "neutral",
  "happy",
  "angry",
  "sad",
  "relaxed",
  "surprised",
  "thinking",
  "curious",
  "sleepy",
  "embarrassed",
];

export function EmotionPanel({
  preview,
  active,
  onActive,
}: {
  /** Null until the renderer exists; the rows wait for it. */
  preview: MotionPreview | null;
  /** The emotion last applied. */
  active: EmotionId | null;
  onActive(id: EmotionId): void;
}) {
  const [intensity, setIntensity] = useState(1);
  const [transition, setTransition] = useState(250);
  const face = useRef<FaceLease | null>(null);

  /** Shows the face on top, then gives back the one it replaced. */
  function show(signal: RenderEmotionSignal): void {
    if (!preview) return;
    const previous = face.current;
    face.current = preview.renderer.showFace(signal);
    previous?.release();
  }

  return (
    <>
      {preview && (
        <ul className="motion-list">
          {EMOTION_ORDER.map((id) => {
            // The base candidate's key map, not the face the renderer may pick.
            const base = preview.emotions[id]?.candidates[0]?.keys;
            const expression = base ? Object.keys(base).join(" + ") : undefined;
            return (
              <li key={id}>
                <PreviewRow
                  name={id}
                  playing={active === id}
                  onPlay={() => {
                    show({ id, intensity, transition_ms: transition, variant: "base" });
                    onActive(id);
                  }}
                >
                  {expression && <span className="tag">{expression}</span>}
                </PreviewRow>
              </li>
            );
          })}
        </ul>
      )}
      <RailSliderRow
        label="intensity"
        min={0}
        max={1}
        step={0.05}
        value={intensity}
        text={intensity.toFixed(2)}
        onChange={setIntensity}
      />
      <RailSliderRow
        label="transition"
        min={0}
        max={1000}
        step={10}
        value={transition}
        text={`${transition}ms`}
        onChange={setTransition}
      />
      <div className="btn-row">
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            show({ id: "neutral" });
            onActive("neutral");
          }}
        >
          → neutral
        </Button>
      </div>
    </>
  );
}
