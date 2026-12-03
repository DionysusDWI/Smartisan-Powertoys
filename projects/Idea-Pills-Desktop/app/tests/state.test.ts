import { describe, expect, it } from "vitest";
import { beginEdit, canCommit, cancelEdit, commitEdit, toggleCapsule } from "../src/core/state";

describe("capsule state machine", () => {
  it("toggles between collapsed and expanded", () => {
    expect(toggleCapsule("collapsed")).toBe("expanded");
    expect(toggleCapsule("expanded")).toBe("collapsed");
  });

  it("enters edit only from expanded", () => {
    expect(beginEdit("expanded")).toBe("editing");
    expect(beginEdit("collapsed")).toBe("collapsed");
  });

  it("refuses to commit empty text", () => {
    expect(canCommit("   ")).toBe(false);
    expect(commitEdit("   ").ok).toBe(false);
    expect(commitEdit("   ").state).toBe("editing");
  });

  it("commits non-empty text back to expanded", () => {
    expect(canCommit("写点东西")).toBe(true);
    expect(commitEdit("  写点东西  ")).toEqual({ ok: true, state: "expanded", text: "写点东西" });
  });

  it("cancels back to expanded", () => {
    expect(cancelEdit("editing")).toBe("expanded");
  });
});
