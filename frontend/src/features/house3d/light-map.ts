import type { PlanItem, PlanPoint } from "#shared/domain";

/** One light that is on. */
export interface Lit {
  readonly item: PlanItem;
  readonly color: string;
  /** From 0 to 1. */
  readonly strength: number;
  /** What it reaches, up to the walls. */
  readonly outline: readonly PlanPoint[];
}

export interface MapArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const PIXELS_PER_METRE = 20;
const LARGEST = 1024;

/**
 * Draws the light on a plan from above. Everything in the room looks up its light there, so walls
 * keep it in, and any number of lights costs the same.
 */
export function drawLightMap(canvas: HTMLCanvasElement, area: MapArea, lights: readonly Lit[]) {
  const pixels = Math.min(PIXELS_PER_METRE, LARGEST / Math.max(area.width, area.height));
  canvas.width = Math.max(1, Math.ceil(area.width * pixels));
  canvas.height = Math.max(1, Math.ceil(area.height * pixels));
  const context = canvas.getContext("2d");
  if (!context) return;
  context.fillStyle = "#000";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.globalCompositeOperation = "lighter";
  context.scale(canvas.width / area.width, canvas.height / area.height);
  context.translate(-area.x, -area.y);
  for (const { item, color, strength, outline } of lights) {
    const { x, y } = item;
    const reach = item.reach ?? 3.5;
    context.save();
    context.beginPath();
    for (const point of outline) context.lineTo(point.x, point.y);
    context.closePath();
    context.clip();
    const glow = context.createRadialGradient(x, y, 0, x, y, reach);
    // Light gets weaker with the square of the distance, but a room is never only bright below it.
    for (const [at, share] of FADE) glow.addColorStop(at, withAlpha(color, share * strength));
    context.fillStyle = glow;
    context.fillRect(x - reach, y - reach, 2 * reach, 2 * reach);
    context.restore();
  }
  // Beyond the edge, everything looks as it does there.
  context.resetTransform();
  context.globalCompositeOperation = "source-over";
  context.strokeStyle = "#000";
  context.lineWidth = 2;
  context.strokeRect(0, 0, canvas.width, canvas.height);
}

const FADE = [
  [0, 0.95],
  [0.15, 0.82],
  [0.4, 0.5],
  [0.7, 0.2],
  [1, 0],
] as const;

/** Colors of lights are `#rrggbb` or `rgb(…)`. */
function withAlpha(color: string, alpha: number): string {
  const share = Math.max(0, Math.min(1, alpha));
  if (color.startsWith("#") && color.length === 7) {
    return `${color}${Math.round(share * 255)
      .toString(16)
      .padStart(2, "0")}`;
  }
  const numbers = color.match(/[\d.]+/g)?.slice(0, 3) ?? ["255", "207", "138"];
  return `rgba(${numbers.join(",")},${share})`;
}
