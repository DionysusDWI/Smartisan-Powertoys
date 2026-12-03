import { describe, expect, it } from "vitest";
import { filterCapsules } from "../src/core/search";
import { attachment, capsule } from "./helpers";

const list = [
  capsule({ id: "a", text: "买菜 清单", createdAt: 3, color: "green" }),
  capsule({ id: "b", text: "Read the API docs", createdAt: 2, color: "blue", attachments: [attachment({ fileName: "会议记录.pdf" })] }),
  capsule({ id: "c", text: "2026 年目标", createdAt: 1, color: "red", done: true })
];

describe("filterCapsules", () => {
  it("matches Chinese, English and digits without case sensitivity", () => {
    expect(filterCapsules(list, { query: "买菜" }).map((c) => c.id)).toEqual(["a"]);
    expect(filterCapsules(list, { query: "api" }).map((c) => c.id)).toEqual(["b"]);
    expect(filterCapsules(list, { query: "2026", showCompleted: true }).map((c) => c.id)).toEqual(["c"]);
  });

  it("matches attachment file names", () => {
    expect(filterCapsules(list, { query: "会议" }).map((c) => c.id)).toEqual(["b"]);
  });

  it("filters by color", () => {
    expect(filterCapsules(list, { color: "blue" }).map((c) => c.id)).toEqual(["b"]);
  });

  it("hides completed capsules unless showCompleted is on", () => {
    expect(filterCapsules(list, {}).map((c) => c.id)).toEqual(["a", "b"]);
    expect(filterCapsules(list, { showCompleted: true }).map((c) => c.id)).toEqual(["a", "b", "c"]);
  });

  it("keeps a completed capsule when it is searched explicitly", () => {
    expect(filterCapsules(list, { query: "目标", showCompleted: false }).map((c) => c.id)).toEqual([]);
    expect(filterCapsules(list, { query: "目标", showCompleted: true }).map((c) => c.id)).toEqual(["c"]);
  });
});
