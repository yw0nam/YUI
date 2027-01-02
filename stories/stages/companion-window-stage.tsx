import type { ReactNode } from "react";

export interface CompanionWindowStageProps {
  characterName: string;
  companionLabel: string;
  side?: "left" | "right";
  children: ReactNode;
}

/**
 * Simulates YUI's 600x600 character window beside a companion window separated by the
 * 12px companion gap. Useful for checking card proportions, shadow margin, and side
 * alignment — but cannot verify native Tauri multi-WebviewWindow transparency, OS
 * click-through hit-testing, WebGL VRM rendering, or cross-window IPC.
 */
export function CompanionWindowStage({
  characterName,
  companionLabel,
  side = "right",
  children,
}: CompanionWindowStageProps) {
  const petFrame = (
    <div className="sb-companion-stage__pet" aria-label="Simulated 600 by 600 character window">
      <span className="sb-companion-stage__badge">Pet window · 600 × 600</span>
      <div className="sb-companion-stage__silhouette">
        <span className="sb-companion-stage__pet-name">{characterName}</span>
        <span className="sb-companion-stage__pet-note">VRM stage placeholder</span>
      </div>
      <p className="sb-companion-stage__pet-note">
        Real desktop transparency, click-through hit-test, and WebGL VRM stay in Tauri.
      </p>
    </div>
  );

  const companionFrame = (
    <div className="sb-companion-stage__companion" aria-label={`${companionLabel} companion frame`}>
      <span className="sb-companion-stage__badge">{companionLabel}</span>
      {children}
    </div>
  );

  return (
    <div className="sb-companion-stage">
      <div className="sb-companion-stage__row">
        {side === "left" ? companionFrame : petFrame}
        <div className="sb-companion-stage__gap" aria-hidden="true">
          <span className="sb-companion-stage__gap-label">12px</span>
        </div>
        {side === "left" ? petFrame : companionFrame}
      </div>
      <p className="sb-companion-stage__limits">
        Browser simulation only: native multi-WebviewWindow transparency, OS click-through
        hit-testing, WebGL VRM, and Tauri cross-window IPC require a live desktop run.
      </p>
    </div>
  );
}
