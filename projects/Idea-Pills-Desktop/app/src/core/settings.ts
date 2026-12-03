import type { Settings, ShareTarget } from "./types";

export const DEFAULT_HOTKEY = "Alt+Space";
export const DEFAULT_BASE_URL = "wss://dashscope.aliyuncs.com/api-ws/v1/realtime";
export const DEFAULT_MODEL = "qwen3-asr-flash-realtime";
export const DEFAULT_REGION = "cn-beijing";

export function defaultSettings(capsuleDir: string): Settings {
  return {
    hotkeyEnabled: true,
    hotkey: DEFAULT_HOTKEY,
    tier: 56,
    scrimStyle: "feather",
    scrimColor: "dark",
    scrimOpacity: 0.5,
    shareTargets: [],
    capsuleDir,
    dashscopeBaseUrl: DEFAULT_BASE_URL,
    dashscopeModel: DEFAULT_MODEL,
    dashscopeRegion: DEFAULT_REGION,
    autoStart: true,
    showCompleted: false
  };
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function normalizeSettings(input: Partial<Settings> | null | undefined, capsuleDir: string): Settings {
  const base = defaultSettings(capsuleDir);
  if (!input || typeof input !== "object") return base;
  const tier = input.tier === 40 || input.tier === 48 || input.tier === 56 ? input.tier : base.tier;
  const scrimStyle =
    input.scrimStyle === "feather" || input.scrimStyle === "hard" || input.scrimStyle === "blur"
      ? input.scrimStyle
      : base.scrimStyle;
  const scrimColor = input.scrimColor === "white" ? "white" : "dark";
  const targets = Array.isArray(input.shareTargets)
    ? input.shareTargets.filter(
        (target): target is ShareTarget =>
          Boolean(target) && typeof target.id === "string" && typeof target.name === "string" && typeof target.exePath === "string"
      )
    : [];
  return {
    ...base,
    ...input,
    tier,
    scrimStyle,
    scrimColor,
    scrimOpacity: Math.min(0.85, Math.max(0.15, asNumber(input.scrimOpacity, base.scrimOpacity))),
    shareTargets: targets,
    dashscopeBaseUrl: typeof input.dashscopeBaseUrl === "string" && isValidBaseUrl(input.dashscopeBaseUrl)
      ? input.dashscopeBaseUrl
      : base.dashscopeBaseUrl,
    dashscopeModel: typeof input.dashscopeModel === "string" && input.dashscopeModel.trim()
      ? input.dashscopeModel.trim()
      : base.dashscopeModel,
    hotkey: typeof input.hotkey === "string" && input.hotkey.trim() ? input.hotkey.trim() : base.hotkey,
    capsuleDir: typeof input.capsuleDir === "string" && input.capsuleDir.trim() ? input.capsuleDir : capsuleDir
  };
}

export function isValidBaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "wss:" || url.protocol === "ws:";
  } catch {
    return false;
  }
}

const MODIFIERS = ["Alt", "Ctrl", "Shift", "Win"];

export function normalizeHotkey(value: string): string {
  const parts = value
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) throw new Error("热键不能为空");
  const key = parts[parts.length - 1];
  const modifiers = parts.slice(0, -1).map((modifier) => {
    const lower = modifier.toLowerCase();
    if (lower === "alt") return "Alt";
    if (lower === "ctrl" || lower === "control") return "Ctrl";
    if (lower === "shift") return "Shift";
    if (lower === "win" || lower === "super" || lower === "meta") return "Win";
    throw new Error("不支持的修饰键：" + modifier);
  });
  for (const modifier of modifiers) {
    if (!MODIFIERS.includes(modifier)) throw new Error("不支持的修饰键：" + modifier);
  }
  if (new Set(modifiers).size !== modifiers.length) throw new Error("热键里有重复的修饰键");
  if (!key || key === "Alt" || key === "Ctrl" || key === "Shift" || key === "Win") {
    throw new Error("热键缺少主键");
  }
  const normalizedKey = key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1);
  return [...modifiers, normalizedKey].join("+");
}
