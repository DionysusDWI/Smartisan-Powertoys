import type { Tier } from "./types";

export const BASE_WIDTH = 2560;
export const BASE_HEIGHT = 1440;
export const TIERS: readonly Tier[] = [40, 48, 56];

export interface Geometry {
  scale: number;
  barHeight: number;
  inset: number;
  barLength: number;
  barLeft: number;
  barTop: number;
  barBottom: number;
  capsuleRight: number;
  capsuleRightMargin: number;
  capsuleLeftLimit: number;
  capsuleMaxWidth: number;
  panelWidth: number;
  panelLeft: number;
  listTop: number;
  listBottom: number;
  hotzoneWidth: number;
  hotzoneHeight: number;
}

export class GeometryConstraintError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeometryConstraintError";
  }
}

/**
 * The design is authored at 2560x1440. Every length scales with screen width;
 * the bar height tier also scales before rounding so the one-sixth constraint
 * keeps holding at 1080P and 2160P.
 */
export function computeGeometry(screenWidth: number, screenHeight: number, tier: Tier): Geometry {
  if (!Number.isFinite(screenWidth) || !Number.isFinite(screenHeight) || screenWidth <= 0 || screenHeight <= 0) {
    throw new GeometryConstraintError("screen size must be positive");
  }
  const scale = screenWidth / BASE_WIDTH;
  const barHeight = Math.round(tier * scale);
  const inset = Math.round(barHeight / 3);
  const barLength = inset + 7 * barHeight;
  const limit = Math.round(screenWidth / 6);
  if (barLength >= limit) {
    throw new GeometryConstraintError("menu bar length " + barLength + " must be less than " + limit);
  }
  const barTop = Math.round(32 * scale);
  const capsuleRightMargin = Math.round(screenWidth / 128);
  const capsuleRight = screenWidth - capsuleRightMargin;
  const capsuleLeftLimit = screenWidth - (barLength * 2) / 3;
  const panelWidth = barLength + Math.round(80 * scale);
  return {
    scale,
    barHeight,
    inset,
    barLength,
    barLeft: screenWidth - barLength,
    barTop,
    barBottom: barTop + barHeight,
    capsuleRight,
    capsuleRightMargin,
    capsuleLeftLimit,
    capsuleMaxWidth: capsuleRight - capsuleLeftLimit,
    panelWidth,
    panelLeft: screenWidth - panelWidth,
    listTop: barTop + barHeight + Math.round(8 * scale),
    listBottom: screenHeight - Math.round(24 * scale),
    hotzoneWidth: Math.max(3, Math.round(4 * scale)),
    hotzoneHeight: Math.round(screenHeight / 3)
  };
}

export function returnOrigin(screenWidth: number, screenHeight: number, barLength: number): { x: number; y: number } {
  return { x: screenWidth - barLength * 1.5, y: screenHeight / 2 };
}
