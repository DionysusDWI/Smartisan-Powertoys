import type { Capsule, Settings, ViewState } from "../core/types";
import type { Geometry } from "../core/geometry";

export interface ScreenInfo {
  width: number;
  height: number;
  workArea: { x: number; y: number; width: number; height: number };
}

export interface VoiceStatus {
  status: "idle" | "recording" | "recognizing" | "error";
  message?: string;
  startedAt?: number;
}

export interface Snapshot {
  capsules: Capsule[];
  settings: Settings;
  geometry: Geometry;
  screen: ScreenInfo;
  panelOpen: boolean;
  viewState: ViewState;
  voiceKey: { found: boolean; last4?: string };
  hotkeyActive: boolean;
  shareIcons: Record<string, string>;
  version: string;
  launchCommand: string;
  voice: VoiceStatus;
  bubble: { id: string; text: string; color: string; width: number; height: number } | null;
}

export type MainEvent =
  | { type: "panel"; open: boolean }
  | { type: "toast"; text: string; tone: "info" | "error" }
  | { type: "focusCapsule"; id: string; expand: boolean }
  | { type: "voice"; status: VoiceStatus }
  | { type: "returnCapsule"; id: string; fromX: number; fromY: number; width: number; height: number }
  | { type: "copied"; text: string }
  | { type: "bubbleFade" };

export interface DragArmPayload {
  id: string;
  width: number;
  height: number;
  targetX: number;
  targetY: number;
}

export interface DragReleasePayload {
  id: string;
  inside: boolean;
  orderedIds?: string[];
}

export interface CreateCapsulePayload {
  text?: string;
  color?: Capsule["color"];
  todo?: boolean;
}

export interface UpdateCapsulePayload {
  id: string;
  text?: string;
  color?: Capsule["color"];
  todo?: boolean;
  done?: boolean;
  pinned?: boolean;
  reminderAt?: number | null;
}
