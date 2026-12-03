import type { BrowserWindow } from "electron";
import koffi from "koffi";

interface User32 {
  SetWindowPos: (hwnd: bigint | number, after: bigint | number, x: number, y: number, cx: number, cy: number, flags: number) => boolean;
  GetAsyncKeyState: (vk: number) => number;
  keybd_event: (vk: number, scan: number, flags: number, extra: number) => void;
}

let user32: User32 | null = null;
let loadFailed = false;

function api(): User32 | null {
  if (process.platform !== "win32" || loadFailed) return null;
  if (user32) return user32;
  try {
    const lib = koffi.load("user32.dll");
    user32 = {
      SetWindowPos: lib.func("bool __stdcall SetWindowPos(uintptr_t hWnd, uintptr_t hWndInsertAfter, int X, int Y, int cx, int cy, uint flags)"),
      GetAsyncKeyState: lib.func("int16_t __stdcall GetAsyncKeyState(int vKey)"),
      keybd_event: lib.func("void __stdcall keybd_event(uint8_t bVk, uint8_t bScan, uint32_t dwFlags, uintptr_t dwExtraInfo)")
    };
    return user32;
  } catch {
    loadFailed = true;
    return null;
  }
}

const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOACTIVATE = 0x0010;
const KEYEVENTF_KEYUP = 0x0002;

export function placeWindowBehind(lower: BrowserWindow, upper: BrowserWindow): void {
  const lib = api();
  if (!lib || lower.isDestroyed() || upper.isDestroyed()) return;
  try {
    const lowerHandle = lower.getNativeWindowHandle().readBigUInt64LE(0);
    const upperHandle = upper.getNativeWindowHandle().readBigUInt64LE(0);
    lib.SetWindowPos(lowerHandle, upperHandle, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
  } catch {
    // Layering degrades to creation order; the UI still works.
  }
}

export function isKeyDown(vk: number): boolean {
  const lib = api();
  if (!lib) return false;
  try {
    return (lib.GetAsyncKeyState(vk) & 0x8000) !== 0;
  } catch {
    return false;
  }
}

export function isMouseDown(): boolean {
  return isKeyDown(0x01);
}

export function sendPasteShortcut(): void {
  const lib = api();
  if (!lib) return;
  try {
    lib.keybd_event(0x11, 0, 0, 0);
    lib.keybd_event(0x56, 0, 0, 0);
    lib.keybd_event(0x56, 0, KEYEVENTF_KEYUP, 0);
    lib.keybd_event(0x11, 0, KEYEVENTF_KEYUP, 0);
  } catch {
    // UIPI can reject injection into elevated windows; the clipboard stays usable.
  }
}

export const VK = {
  alt: 0x12,
  ctrl: 0x11,
  shift: 0x10,
  win: 0x5b,
  space: 0x20,
  enter: 0x0d,
  escape: 0x1b,
  tab: 0x09,
  backspace: 0x08,
  delete: 0x2e,
  left: 0x25,
  up: 0x26,
  right: 0x27,
  down: 0x28
} as const;

export function keyToVk(key: string): number | null {
  const upper = key.toUpperCase();
  if (upper.length === 1) {
    if (upper >= "A" && upper <= "Z") return upper.charCodeAt(0);
    if (upper >= "0" && upper <= "9") return upper.charCodeAt(0);
  }
  const fKey = /^F([1-9]|1[0-9]|2[0-4])$/.exec(upper);
  if (fKey) return 0x70 + Number(fKey[1]) - 1;
  const named: Record<string, number> = {
    SPACE: VK.space,
    ENTER: VK.enter,
    RETURN: VK.enter,
    ESC: VK.escape,
    ESCAPE: VK.escape,
    TAB: VK.tab,
    BACKSPACE: VK.backspace,
    DELETE: VK.delete,
    INSERT: 0x2d,
    HOME: 0x24,
    END: 0x23,
    PAGEUP: 0x21,
    PAGEDOWN: 0x22,
    LEFT: VK.left,
    UP: VK.up,
    RIGHT: VK.right,
    DOWN: VK.down,
    "-": 0xbd,
    "=": 0xbb,
    "+": 0xbb,
    "[": 0xdb,
    "]": 0xdd,
    "\\": 0xdc,
    ";": 0xba,
    "'": 0xde,
    ",": 0xbc,
    ".": 0xbe,
    "/": 0xbf,
    "`": 0xc0
  };
  return named[upper] ?? null;
}
