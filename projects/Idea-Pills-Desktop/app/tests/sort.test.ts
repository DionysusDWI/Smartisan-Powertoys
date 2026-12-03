import { describe, expect, it } from "vitest";
import { reorderPlan, sortCapsules, topSortIndex } from "../src/core/sort";
import { capsule } from "./helpers";

describe("sortCapsules", () => {
  it("sorts by creation time descending by default", () => {
    const list = [capsule({ id: "a", createdAt: 1 }), capsule({ id: "b", createdAt: 3 }), capsule({ id: "c", createdAt: 2 })];
    expect(sortCapsules(list).map((c) => c.id)).toEqual(["b", "c", "a"]);
  });

  it("uses sortIndex once manual sorting started", () => {
    const list = [
      capsule({ id: "a", createdAt: 1, sortIndex: 2, manualSort: true }),
      capsule({ id: "b", createdAt: 3, sortIndex: 1, manualSort: true }),
      capsule({ id: "c", createdAt: 2, sortIndex: 3, manualSort: true })
    ];
    expect(sortCapsules(list).map((c) => c.id)).toEqual(["b", "a", "c"]);
  });

  it("puts a new capsule above the current top", () => {
    const list = [capsule({ id: "a", sortIndex: 4 }), capsule({ id: "b", sortIndex: 9 })];
    expect(topSortIndex(list)).toBe(3);
    expect(topSortIndex([])).toBe(0);
  });

  it("reorders selected ids and marks the list manual", () => {
    const list = [capsule({ id: "a" }), capsule({ id: "b" }), capsule({ id: "c" })];
    const plan = reorderPlan(list, ["c", "a", "b"]);
    expect(plan).toEqual([
      { id: "c", sortIndex: 0, manualSort: true },
      { id: "a", sortIndex: 1, manualSort: true },
      { id: "b", sortIndex: 2, manualSort: true }
    ]);
  });
});
