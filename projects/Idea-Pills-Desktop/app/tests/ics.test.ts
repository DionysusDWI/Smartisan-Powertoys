import { describe, expect, it } from "vitest";
import { buildIcs } from "../src/core/ics";

describe("buildIcs", () => {
  it("writes a UTC calendar event with summary and description", () => {
    const ics = buildIcs({
      text: "买牛奶\n\n顺便买面包",
      attachments: ["C:\\data\\a b.pdf"],
      start: Date.UTC(2026, 11, 4, 1, 30, 0),
      uid: "c1@idea-pills-desktop"
    });
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("DTSTART:20261204T013000Z");
    expect(ics).toContain("SUMMARY:买牛奶");
    expect(ics).toContain("DESCRIPTION:买牛奶\\n\\n顺便买面包\\n\\nC:\\\\data\\\\a b.pdf");
    expect(ics).toContain("UID:c1@idea-pills-desktop");
    expect(ics.trim().endsWith("END:VCALENDAR")).toBe(true);
  });

  it("escapes commas and semicolons", () => {
    const ics = buildIcs({ text: "a,b;c", attachments: [], start: 0, uid: "u" });
    expect(ics).toContain("SUMMARY:a\\,b\\;c");
  });
});
