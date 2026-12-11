/** Flat 2D-canvas tool panels (web, terminal, files) mounted on three.js planes with theme redraws. */

import * as THREE from "three";
import { TOOL_PANELS_LAYER, type ToolKind } from "./presentation";

export type PanelTheme = "dawn" | "hearth";

export const PANEL_ASPECT = 480 / 768;
const CW = 768;
const CH = 480;
/** Margin around the rounded card so the ambient Float shadow never clips. */
const INSET = 34;
const RIPPLE_DURATION_S = 0.48;

export interface ToolPanelMesh {
  readonly kind: ToolKind;
  readonly group: THREE.Group;
  readonly material: THREE.MeshBasicMaterial;
  readonly texture: THREE.CanvasTexture;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly base: HTMLCanvasElement;
  width: number;
  ripple: { u: number; v: number; age: number } | null;
  failed: boolean;
  marked: boolean;
}

export interface ToolPanelArtKit {
  readonly panels: readonly ToolPanelMesh[];
  byKind(kind: ToolKind): ToolPanelMesh;
  setPanelWidth(p: ToolPanelMesh, width: number, scaleFactor?: number): void;
  setTheme(theme: PanelTheme): void;
  tick(dt: number): void;
  hasActiveRipple(): boolean;
  tap(p: ToolPanelMesh, localX: number, localY: number): void;
  setFailed(p: ToolPanelMesh, failed: boolean): void;
  setMarked(p: ToolPanelMesh, marked: boolean): void;
  dispose(): void;
}

interface ThemeFramePalette {
  shadowColor: string;
  innerRim: string;
  outerRim: string;
  markStroke: string;
}

const FRAME_PALETTE: Record<PanelTheme, ThemeFramePalette> = {
  dawn: {
    shadowColor: "rgba(32, 24, 16, 0.46)",
    innerRim: "rgba(245, 236, 220, 0.36)",
    outerRim: "rgba(38, 29, 20, 0.78)",
    markStroke: "#d8933c",
  },
  hearth: {
    shadowColor: "rgba(18, 13, 9, 0.56)",
    innerRim: "rgba(245, 236, 220, 0.44)",
    outerRim: "rgba(24, 19, 14, 0.86)",
    markStroke: "#eab66a",
  },
};

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function bar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  r = 4,
): void {
  ctx.fillStyle = color;
  if (r > 0) {
    roundRect(ctx, x, y, w, h, Math.min(r, h / 2, w / 2));
    ctx.fill();
  } else {
    ctx.fillRect(x, y, w, h);
  }
}

function drawWeb(ctx: CanvasRenderingContext2D): void {
  bar(ctx, 0, 0, CW, CH, "#ebe4d8", 0);
  bar(ctx, 0, 0, CW, 62, "#2b241d", 0);

  ctx.fillStyle = "#f4efe6";
  roundRect(ctx, 24, 14, 214, 52, 12);
  ctx.fill();
  ctx.fillStyle = "#c97d2e";
  ctx.beginPath();
  ctx.arc(52, 38, 10, 0, Math.PI * 2);
  ctx.fill();
  bar(ctx, 74, 31, 134, 14, "#3b322a", 6);

  bar(ctx, 254, 20, 176, 36, "#3d342b", 9);
  bar(ctx, 276, 32, 110, 12, "#a89d8e", 5);

  bar(ctx, 0, 62, CW, 66, "#f4efe6", 0);
  bar(ctx, 0, 126, CW, 4, "#c9bfb0", 0);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = "#7e7366";
    ctx.beginPath();
    ctx.arc(36 + i * 32, 95, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  bar(ctx, 138, 74, CW - 166, 42, "#dcd4c6", 21);
  ctx.strokeStyle = "#8a7e70";
  ctx.lineWidth = 3;
  roundRect(ctx, 138, 74, CW - 166, 42, 21);
  ctx.stroke();

  ctx.fillStyle = "#3f7d58";
  ctx.beginPath();
  ctx.arc(166, 95, 9, 0, Math.PI * 2);
  ctx.fill();
  bar(ctx, 190, 88, 250, 14, "#3b322a", 6);
  bar(ctx, 456, 88, 112, 14, "#7a6f62", 6);

  const g = ctx.createLinearGradient(28, 148, CW - 28, 290);
  g.addColorStop(0, "#46515e");
  g.addColorStop(1, "#2f3640");
  roundRect(ctx, 28, 148, CW - 56, 142, 14);
  ctx.fillStyle = g;
  ctx.fill();

  bar(ctx, 56, 174, 310, 22, "#f2ece2", 7);
  bar(ctx, 56, 208, 236, 14, "#c5beb3", 5);
  bar(ctx, 56, 238, 142, 30, "#d48834", 15);
  bar(ctx, 502, 168, 208, 102, "#5b6674", 10);
  bar(ctx, 522, 186, 168, 66, "#8c97a4", 7);

  const cardTops = ["#b87333", "#4b7c62", "#5d6c7d"];
  for (let i = 0; i < 3; i++) {
    const x = 28 + i * 244;
    const w = 224;
    bar(ctx, x, 310, w, 146, "#f7f3eb", 12);
    ctx.strokeStyle = "#b8ae9e";
    ctx.lineWidth = 3;
    roundRect(ctx, x, 310, w, 146, 12);
    ctx.stroke();
    bar(ctx, x + 14, 324, w - 28, 64, cardTops[i]!, 8);
    bar(ctx, x + 14, 402, 146, 14, "#3b322a", 5);
    bar(ctx, x + 14, 426, 180, 11, "#7e7366", 4);
  }
}

function drawTerminal(ctx: CanvasRenderingContext2D): void {
  bar(ctx, 0, 0, CW, CH, "#1c1814", 0);
  bar(ctx, 0, 0, CW, 56, "#29231d", 0);
  bar(ctx, 0, 54, CW, 3, "#43392f", 0);

  const dots = ["#c45b49", "#d4943a", "#5c996f"];
  dots.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(34 + i * 28, 28, 8.5, 0, Math.PI * 2);
    ctx.fill();
  });
  bar(ctx, 290, 20, 188, 16, "#43392f", 8);

  const drawPrompt = (y: number, cmdW: number, argW: number): void => {
    ctx.strokeStyle = "#e6a447";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(36, y);
    ctx.lineTo(62, y + 18);
    ctx.lineTo(36, y + 36);
    ctx.stroke();
    bar(ctx, 84, y + 7, cmdW, 22, "#ebe2d4", 6);
    if (argW > 0) bar(ctx, 84 + cmdW + 18, y + 7, argW, 22, "#a3988a", 6);
  };

  drawPrompt(84, 170, 230);
  bar(ctx, 78, 144, 240, 18, "#6fa882", 5);
  bar(ctx, 336, 144, 290, 18, "#8c8175", 5);
  bar(ctx, 78, 178, 420, 18, "#c2b8aa", 5);
  bar(ctx, 514, 178, 140, 18, "#d4943a", 5);

  drawPrompt(232, 210, 170);
  bar(ctx, 78, 292, 92, 18, "#6fa882", 5);
  bar(ctx, 188, 292, 390, 18, "#dfd6c7", 5);
  bar(ctx, 78, 326, 92, 18, "#c96852", 5);
  bar(ctx, 188, 326, 280, 18, "#b0a596", 5);

  drawPrompt(384, 190, 0);
  bar(ctx, 294, 380, 28, 42, "#e6a447", 4);
}

function drawFiles(ctx: CanvasRenderingContext2D): void {
  bar(ctx, 0, 0, CW, CH, "#2f2923", 0);
  bar(ctx, 0, 0, CW, 58, "#3a332b", 0);
  bar(ctx, 0, 56, CW, 3, "#50463c", 0);

  bar(ctx, 30, 15, 480, 28, "#241f1a", 9);
  bar(ctx, 48, 23, 96, 12, "#9c9183", 5);
  bar(ctx, 162, 23, 126, 12, "#d8cfc0", 5);
  bar(ctx, 306, 23, 146, 12, "#e0a147", 5);

  bar(ctx, 0, 59, 192, CH - 59, "#241f1a", 0);
  bar(ctx, 190, 59, 3, CH - 59, "#4a4036", 0);
  for (let i = 0; i < 5; i++) {
    const y = 84 + i * 74;
    if (i === 0) bar(ctx, 14, y - 10, 162, 52, "#3c342b", 10);
    bar(ctx, 28, y + 4, 28, 24, i === 0 ? "#e0a147" : "#8c8175", 5);
    bar(ctx, 70, y + 9, 92 - (i % 2) * 18, 14, i === 0 ? "#efe7da" : "#9c9183", 5);
  }

  const drawFolder = (x: number, y: number, labelW: number): void => {
    bar(ctx, x, y, 92, 32, "#bd7c2a", 8);
    const fg = ctx.createLinearGradient(x, y + 20, x, y + 132);
    fg.addColorStop(0, "#e8ad52");
    fg.addColorStop(1, "#c7852d");
    roundRect(ctx, x, y + 20, 212, 114, 14);
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.strokeStyle = "#523514";
    ctx.lineWidth = 4;
    roundRect(ctx, x, y + 20, 212, 114, 14);
    ctx.stroke();
    bar(ctx, x + 16, y + 34, 180, 10, "rgba(255, 245, 224, 0.42)", 4);
    bar(ctx, x + (212 - labelW) / 2, y + 148, labelW, 14, "#d8cfc0", 6);
  };

  drawFolder(234, 86, 132);
  drawFolder(494, 86, 152);
  drawFolder(234, 278, 144);
  drawFolder(494, 278, 118);
}

const DRAW: Record<ToolKind, (ctx: CanvasRenderingContext2D) => void> = {
  web: drawWeb,
  terminal: drawTerminal,
  files: drawFiles,
};

function paintBase(kind: ToolKind, canvas: HTMLCanvasElement, theme: PanelTheme): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const palette = FRAME_PALETTE[theme];
  ctx.clearRect(0, 0, CW, CH);

  const rx = INSET;
  const ry = INSET;
  const rw = CW - INSET * 2;
  const rh = CH - INSET * 2;
  const radius = 18;

  ctx.save();
  ctx.shadowColor = palette.shadowColor;
  ctx.shadowBlur = 24;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 9;
  ctx.fillStyle = "#2b241d";
  roundRect(ctx, rx, ry, rw, rh, radius);
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, rx, ry, rw, rh, radius);
  ctx.clip();
  ctx.translate(rx, ry);
  ctx.scale(rw / CW, rh / CH);
  DRAW[kind](ctx);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = palette.innerRim;
  ctx.lineWidth = 3;
  roundRect(ctx, rx + 2.5, ry + 2.5, rw - 5, rh - 5, radius - 2);
  ctx.stroke();

  ctx.strokeStyle = palette.outerRim;
  ctx.lineWidth = 5;
  roundRect(ctx, rx, ry, rw, rh, radius);
  ctx.stroke();
  ctx.restore();
}

function repaint(p: ToolPanelMesh, theme: PanelTheme): void {
  const palette = FRAME_PALETTE[theme];
  p.ctx.clearRect(0, 0, CW, CH);
  p.ctx.drawImage(p.base, 0, 0);

  const rx = INSET;
  const ry = INSET;
  const rw = CW - INSET * 2;
  const rh = CH - INSET * 2;
  const radius = 18;

  if (p.marked && !p.failed) {
    p.ctx.save();
    p.ctx.strokeStyle = palette.markStroke;
    p.ctx.lineWidth = 10;
    roundRect(p.ctx, rx - 2, ry - 2, rw + 4, rh + 4, radius + 2);
    p.ctx.stroke();
    p.ctx.restore();
  }

  if (p.failed) {
    p.ctx.save();
    roundRect(p.ctx, rx, ry, rw, rh, radius);
    p.ctx.clip();
    p.ctx.fillStyle = "rgba(24, 18, 16, 0.58)";
    p.ctx.fillRect(0, 0, CW, CH);
    p.ctx.restore();

    p.ctx.save();
    p.ctx.strokeStyle = "rgba(196, 94, 72, 0.92)";
    p.ctx.lineWidth = 6;
    roundRect(p.ctx, rx, ry, rw, rh, radius);
    p.ctx.stroke();
    p.ctx.restore();

    const cx = CW / 2;
    const cy = CH / 2;
    const r = 64;
    const arm = 26;
    p.ctx.save();
    p.ctx.fillStyle = "rgba(36, 22, 18, 0.94)";
    p.ctx.strokeStyle = "#d4755e";
    p.ctx.lineWidth = 6;
    p.ctx.beginPath();
    p.ctx.arc(cx, cy, r, 0, Math.PI * 2);
    p.ctx.fill();
    p.ctx.stroke();

    p.ctx.strokeStyle = "#f2dfd9";
    p.ctx.lineWidth = 10;
    p.ctx.lineCap = "round";
    p.ctx.beginPath();
    p.ctx.moveTo(cx - arm, cy - arm);
    p.ctx.lineTo(cx + arm, cy + arm);
    p.ctx.moveTo(cx + arm, cy - arm);
    p.ctx.lineTo(cx - arm, cy + arm);
    p.ctx.stroke();
    p.ctx.restore();
  }

  if (p.ripple) {
    const k = Math.min(1, p.ripple.age / RIPPLE_DURATION_S);
    const radiusR = 14 + 88 * k;
    p.ctx.save();
    p.ctx.globalAlpha = (1 - k * 0.7) * 0.95;
    p.ctx.fillStyle = "#f6e7cb";
    p.ctx.beginPath();
    p.ctx.arc(p.ripple.u, p.ripple.v, 10 * (1 - 0.4 * k), 0, Math.PI * 2);
    p.ctx.fill();

    p.ctx.globalAlpha = (1 - k) * 0.95;
    p.ctx.strokeStyle = "#f0d39c";
    p.ctx.lineWidth = 8 - 4.5 * k;
    p.ctx.beginPath();
    p.ctx.arc(p.ripple.u, p.ripple.v, radiusR, 0, Math.PI * 2);
    p.ctx.stroke();

    p.ctx.globalAlpha = (1 - k) * 0.55;
    p.ctx.strokeStyle = "#d99238";
    p.ctx.lineWidth = 4;
    p.ctx.beginPath();
    p.ctx.arc(p.ripple.u, p.ripple.v, radiusR * 1.38, 0, Math.PI * 2);
    p.ctx.stroke();
    p.ctx.restore();
  }

  p.texture.needsUpdate = true;
}

/** Creates the three stylized canvas-backed panel meshes on TOOL_PANELS_LAYER. */
export function createToolPanelArtKit(
  initialWidth: number,
  initialTheme: PanelTheme,
): ToolPanelArtKit {
  let theme = initialTheme;
  const sharedGeometry = new THREE.PlaneGeometry(1, 1);

  const panels: ToolPanelMesh[] = (["web", "terminal", "files"] as const).map((kind) => {
    const base = document.createElement("canvas");
    base.width = CW;
    base.height = CH;
    paintBase(kind, base, theme);

    const canvas = document.createElement("canvas");
    canvas.width = CW;
    canvas.height = CH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2d context unavailable");

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;

    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: true,
    });
    const mesh = new THREE.Mesh(sharedGeometry, material);
    mesh.layers.set(TOOL_PANELS_LAYER);
    mesh.renderOrder = 3;

    const group = new THREE.Group();
    group.layers.set(TOOL_PANELS_LAYER);
    group.visible = false;
    group.add(mesh);

    const panel: ToolPanelMesh = {
      kind,
      group,
      material,
      texture,
      canvas,
      ctx,
      base,
      width: initialWidth,
      ripple: null,
      failed: false,
      marked: false,
    };
    repaint(panel, theme);
    return panel;
  });

  const map = new Map<ToolKind, ToolPanelMesh>(panels.map((p) => [p.kind, p]));

  const setPanelWidth = (p: ToolPanelMesh, width: number, scaleFactor = 1): void => {
    p.width = width;
    const w = width * scaleFactor;
    p.group.scale.set(w, w * PANEL_ASPECT, 1);
  };
  for (const p of panels) setPanelWidth(p, initialWidth);

  return {
    panels,
    byKind(kind) {
      const p = map.get(kind);
      if (!p) throw new Error(`missing panel ${kind}`);
      return p;
    },
    setPanelWidth,
    setTheme(next) {
      if (next === theme) return;
      theme = next;
      for (const p of panels) {
        paintBase(p.kind, p.base, theme);
        repaint(p, theme);
      }
    },
    tick(dt) {
      for (const p of panels) {
        if (!p.ripple) continue;
        p.ripple.age += dt;
        if (p.ripple.age > RIPPLE_DURATION_S) p.ripple = null;
        repaint(p, theme);
      }
    },
    hasActiveRipple() {
      return panels.some((p) => p.ripple !== null);
    },
    tap(p, localX, localY) {
      const u = THREE.MathUtils.clamp((localX + 0.5) * CW, INSET + 10, CW - INSET - 10);
      const v = THREE.MathUtils.clamp((0.5 - localY) * CH, INSET + 10, CH - INSET - 10);
      p.ripple = { u, v, age: 0 };
      repaint(p, theme);
    },
    setFailed(p, failed) {
      if (p.failed === failed) return;
      p.failed = failed;
      repaint(p, theme);
    },
    setMarked(p, marked) {
      if (p.marked === marked) return;
      p.marked = marked;
      repaint(p, theme);
    },
    dispose() {
      sharedGeometry.dispose();
      for (const p of panels) {
        p.texture.dispose();
        p.material.dispose();
      }
    },
  };
}
