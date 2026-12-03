import { describe, expect, it } from "vitest";
import { matchUserEnv, maskKey, parseRegQueryOutput } from "../src/core/env";

describe("DashScope key lookup", () => {
  it("matches the variable name case-insensitively", () => {
    expect(matchUserEnv({ DASHSCOPE_API_KEY: "sk-1234567890" })).toEqual({
      found: true,
      value: "sk-1234567890",
      last4: "7890"
    });
    expect(matchUserEnv({ DashScope_Api_Key: "sk-abcdef" }).found).toBe(true);
  });

  it("reports a missing key without inventing a value", () => {
    expect(matchUserEnv({ PATH: "x" })).toEqual({ found: false });
  });

  it("never returns more than the last four characters in a mask", () => {
    expect(maskKey("sk-1234567890")).toBe("****7890");
    expect(maskKey("abc")).toBe("****abc");
  });

  it("parses reg query output and ignores REG_SZ headers", () => {
    const output = "\r\nHKEY_CURRENT_USER\\Environment\r\n    PATH    REG_EXPAND_SZ    C:\\Windows\r\n    DASHSCOPE_API_KEY    REG_SZ    sk-test-9999\r\n";
    expect(parseRegQueryOutput(output)).toEqual({ PATH: "C:\\Windows", DASHSCOPE_API_KEY: "sk-test-9999" });
  });
});
