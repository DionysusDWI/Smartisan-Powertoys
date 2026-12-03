import { describe, expect, it } from "vitest";
import { expiredIds, shouldPurge, TRASH_RETENTION_MS } from "../src/core/trash";

describe("trash retention", () => {
  const now = 2_000_000_000_000;

  it("keeps a capsule younger than 30 days", () => {
    expect(shouldPurge(now - TRASH_RETENTION_MS + 1, now)).toBe(false);
  });

  it("purges a capsule older than 30 days", () => {
    expect(shouldPurge(now - TRASH_RETENTION_MS - 1, now)).toBe(true);
  });

  it("ignores capsules that are not in the trash", () => {
    expect(shouldPurge(null, now)).toBe(false);
  });

  it("lists only expired trash ids", () => {
    expect(
      expiredIds(
        [
          { id: "old", deletedAt: now - TRASH_RETENTION_MS - 1 },
          { id: "fresh", deletedAt: now - TRASH_RETENTION_MS + 1 },
          { id: "live", deletedAt: null }
        ],
        now
      )
    ).toEqual(["old"]);
  });
});
