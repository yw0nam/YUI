import type { ScreenRect } from "../../../src/contract";

export interface DragLimits {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const at = { x: 0, y: 0 };
let movable = false;
let limits: DragLimits | null = null;

export function browserRect(): ScreenRect {
  return { ...at, width: 0, height: 0 };
}

export function placeWindow(x: number, y: number): void {
  void x;
  void y;
}

export function setDraggable(on: boolean, next: DragLimits | null = null): void {
  movable = on;
  limits = next;
}

export function onMoved(callback: () => void): void {
  void callback;
}

export function onDrag(callback: (dragging: boolean) => void): void {
  void callback;
}
