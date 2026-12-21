/** DOM CSS-token reader, data-theme watcher, and CSS-to-three.js colour converter for tool panels. */

import * as THREE from "three";
import { buildToolPanelPalette, type ToolPanelPalette } from "./palette";

export interface ThemeSource {
  readPalette(): ToolPanelPalette;
  isHearth?(): boolean;
  watch(onChange: () => void): () => void;
  toThreeColor(cssColor: string, out?: THREE.Color): THREE.Color;
}

/** Converts a browser CSS colour (including oklch()) into a three.js Color via a 1x1 canvas read-back. */
export function cssColorToThreeColor(cssColor: string, out = new THREE.Color()): THREE.Color {
  const probe = document.createElement("canvas");
  probe.width = 1;
  probe.height = 1;
  const ctx = probe.getContext("2d", { willReadFrequently: true });
  if (ctx) {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = cssColor;
    ctx.fillRect(0, 0, 1, 1);
    const pixel = ctx.getImageData(0, 0, 1, 1).data;
    if (pixel[3]! > 0) {
      return out.setRGB(pixel[0]! / 255, pixel[1]! / 255, pixel[2]! / 255, THREE.SRGBColorSpace);
    }
  }
  return out.setStyle(cssColor);
}

/** Reads the active tool-panel palette from CSS theme tokens on `root`. */
export function readToolPanelPalette(
  root: HTMLElement = document.documentElement,
): ToolPanelPalette {
  const isHearth = root.dataset.theme === "hearth";
  const style = getComputedStyle(root);
  const readToken = (name: string): string => style.getPropertyValue(name).trim();
  return buildToolPanelPalette(isHearth, {
    accent: readToken("--yui-accent"),
    ink: readToken("--yui-ink"),
    danger: readToken("--yui-danger"),
    ok: readToken("--yui-ok"),
  });
}

/** Default theme source reading CSS tokens from `root` and watching data-theme switches. */
export function createDocumentThemeSource(
  root: HTMLElement = document.documentElement,
): ThemeSource {
  return {
    readPalette: () => readToolPanelPalette(root),
    isHearth: () => root.dataset.theme === "hearth",
    watch(onChange) {
      const observer = new MutationObserver(onChange);
      observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
      return () => observer.disconnect();
    },
    toThreeColor: cssColorToThreeColor,
  };
}
