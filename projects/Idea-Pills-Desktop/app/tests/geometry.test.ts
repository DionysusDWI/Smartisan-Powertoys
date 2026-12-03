import { describe, expect, it } from "vitest";
import { computeGeometry, GeometryConstraintError } from "../src/core/geometry";

describe("computeGeometry", () => {
  it("matches the 2560x1440 design at tier 56", () => {
    const g = computeGeometry(2560, 1440, 56);
    expect(g.scale).toBe(1);
    expect(g.barHeight).toBe(56);
    expect(g.inset).toBe(19);
    expect(g.barLength).toBe(411);
    expect(g.barLeft).toBe(2149);
    expect(g.barTop).toBe(32);
    expect(g.capsuleRight).toBe(2540);
    expect(g.capsuleRightMargin).toBe(20);
    expect(g.panelWidth).toBe(491);
    expect(g.panelLeft).toBe(2069);
    expect(g.capsuleMaxWidth).toBeCloseTo(254, 5);
  });

  it("scales by screen width at 1920 and 3840", () => {
    const small = computeGeometry(1920, 1080, 56);
    expect(small.scale).toBe(0.75);
    expect(small.barHeight).toBe(42);
    expect(small.barLength).toBe(308);
    expect(small.barLength).toBeLessThan(1920 / 6);
    expect(small.capsuleRightMargin).toBe(15);

    const large = computeGeometry(3840, 2160, 56);
    expect(large.scale).toBe(1.5);
    expect(large.barHeight).toBe(84);
    expect(large.barLength).toBe(616);
    expect(large.barLength).toBeLessThan(3840 / 6);
    expect(large.capsuleRightMargin).toBe(30);
  });

  it("keeps the bar shorter than one sixth of the screen at every tier", () => {
    for (const tier of [40, 48, 56] as const) {
      for (const width of [1920, 2560, 3840]) {
        const g = computeGeometry(width, width === 1920 ? 1080 : width === 2560 ? 1440 : 2160, tier);
        expect(g.barLength).toBeLessThan(Math.round(width / 6));
      }
    }
  });

  it("rejects a geometry that would overflow the constraint", () => {
    expect(() => computeGeometry(2560, 1440, 999 as never)).toThrow(GeometryConstraintError);
  });
});
