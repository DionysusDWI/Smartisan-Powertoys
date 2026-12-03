import { describe, expect, it } from "vitest";
import { defaultSettings, isValidBaseUrl, normalizeHotkey, normalizeSettings } from "../src/core/settings";

describe("settings", () => {
  it("starts from the documented defaults", () => {
    const settings = defaultSettings("C:\\data");
    expect(settings.tier).toBe(56);
    expect(settings.hotkey).toBe("Alt+Space");
    expect(settings.scrimStyle).toBe("feather");
    expect(settings.scrimOpacity).toBe(0.5);
    expect(settings.autoStart).toBe(true);
    expect(settings.showCompleted).toBe(false);
  });

  it("clamps opacity and rejects an invalid base URL", () => {
    const settings = normalizeSettings({ scrimOpacity: 9, dashscopeBaseUrl: "http://example.com" }, "C:\\data");
    expect(settings.scrimOpacity).toBe(0.85);
    expect(settings.dashscopeBaseUrl).toBe("wss://dashscope.aliyuncs.com/api-ws/v1/realtime");
    expect(isValidBaseUrl("ws://localhost:1/realtime")).toBe(true);
    expect(isValidBaseUrl("https://example.com")).toBe(false);
  });

  it("normalizes modifier names and rejects broken hotkeys", () => {
    expect(normalizeHotkey("control+alt+k")).toBe("Ctrl+Alt+K");
    expect(normalizeHotkey("Shift+Space")).toBe("Shift+Space");
    expect(() => normalizeHotkey("Alt+Alt+K")).toThrow();
    expect(() => normalizeHotkey("Alt+")).toThrow();
    expect(normalizeHotkey("K")).toBe("K");
  });
});
