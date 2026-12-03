import { describe, expect, it } from "vitest";
import { LongPressTracker } from "../src/core/longpress";

describe("LongPressTracker", () => {
  it("arms only after 5000 ms without moving more than 8 px", () => {
    const t = new LongPressTracker();
    t.pointerDown(10, 10, 0);
    expect(t.stop(4999)).toBe(false);
    t.pointerMove(18, 10);
    expect(t.isCancelled).toBe(false);
    t.pointerMove(19, 10);
    expect(t.isCancelled).toBe(true);
    expect(t.isArmed(6000)).toBe(false);
  });

  it("reports progress starting at one second", () => {
    const t = new LongPressTracker();
    t.pointerDown(0, 0, 0);
    expect(t.progress(999)).toBe(0);
    expect(t.progress(1000)).toBe(0);
    expect(t.progress(3000)).toBeCloseTo(0.5, 5);
    expect(t.progress(5000)).toBe(1);
  });

  it("does not arm if the button was released", () => {
    const t = new LongPressTracker();
    t.pointerDown(0, 0, 0);
    t.reset();
    expect(t.isArmed(6000)).toBe(false);
  });
});
