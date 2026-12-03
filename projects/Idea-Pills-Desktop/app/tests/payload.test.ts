import { describe, expect, it } from "vitest";
import { buildPayload, mergePayloads, toFileUrl } from "../src/core/payload";
import { attachment } from "./helpers";

describe("buildPayload", () => {
  const dir = "C:\\Users\\asus\\AppData\\Roaming\\IdeaPillsDesktop";

  it("joins paragraphs with a blank line", () => {
    expect(buildPayload("第一段\n\n第二段", [], dir, "c1")).toBe("第一段\n\n第二段");
  });

  it("normalizes extra blank lines and trims each paragraph", () => {
    expect(buildPayload("  第一段  \n\n\n 第二段 \n", [], dir, "c1")).toBe("第一段\n\n第二段");
  });

  it("appends one markdown link per attachment", () => {
    const text = buildPayload("正文", [attachment(), attachment({ id: "a2", fileName: "截图 1.png", relPath: "截图 1.png" })], dir, "c1");
    expect(text).toBe(
      "正文\n\n[报告.pdf](file:///C:/Users/asus/AppData/Roaming/IdeaPillsDesktop/capsules/c1/报告.pdf)\n" +
        "[截图 1.png](file:///C:/Users/asus/AppData/Roaming/IdeaPillsDesktop/capsules/c1/截图%201.png)"
    );
  });

  it("returns only attachment links when there is no text", () => {
    expect(buildPayload("   ", [attachment()], dir, "c1")).toMatch(/^\[报告\.pdf\]/);
  });

  it("returns an empty string when there is nothing to copy", () => {
    expect(buildPayload("", [], dir, "c1")).toBe("");
  });

  it("merges batch payloads with a blank line and drops empty ones", () => {
    expect(mergePayloads(["第一条", "", "第二条"])).toBe("第一条\n\n第二条");
  });

  it("encodes spaces and backslashes in file URLs", () => {
    expect(toFileUrl("C:\\A B\\c d.pdf")).toBe("file:///C:/A%20B/c%20d.pdf");
  });
});
