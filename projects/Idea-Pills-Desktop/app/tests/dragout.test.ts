import { describe, expect, it } from "vitest";
import { performDragOut, type DragOutPort } from "../src/core/dragout";

function fakePort() {
  const calls: string[] = [];
  const port: DragOutPort = {
    hidePanel: () => void calls.push("hidePanel"),
    writeClipboard: (text) => void calls.push("writeClipboard:" + text),
    delay: async (ms) => void calls.push("delay:" + ms),
    sendPaste: () => void calls.push("sendPaste"),
    fadeBubble: async (ms) => void calls.push("fadeBubble:" + ms),
    showPanel: () => void calls.push("showPanel"),
    restoreView: () => void calls.push("restoreView"),
    animateReturn: () => void calls.push("animateReturn"),
    closeBubble: () => void calls.push("closeBubble")
  };
  return { port, calls };
}

describe("performDragOut", () => {
  it("follows the documented timing when released outside", async () => {
    const { port, calls } = fakePort();
    await performDragOut(port, "正文");
    expect(calls).toEqual([
      "hidePanel",
      "writeClipboard:正文",
      "delay:300",
      "sendPaste",
      "fadeBubble:150",
      "showPanel",
      "restoreView",
      "animateReturn",
      "closeBubble"
    ]);
  });

  it("cancels without touching the clipboard", async () => {
    const { port, calls } = fakePort();
    await performDragOut(port, "正文", { cancelled: true });
    expect(calls).toEqual(["fadeBubble:150", "showPanel", "restoreView", "closeBubble"]);
    expect(calls.some((c) => c.startsWith("writeClipboard"))).toBe(false);
  });
});
