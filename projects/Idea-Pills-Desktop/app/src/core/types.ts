export type Tier = 40 | 48 | 56;
export type CapsuleColor = "blue" | "red" | "orange" | "green" | "purple" | "share";
export type ScrimStyle = "feather" | "hard" | "blur";
export type ScrimColor = "dark" | "white";

export const CAPSULE_COLORS: readonly CapsuleColor[] = ["blue", "red", "orange", "green", "purple", "share"];

export interface Attachment {
  id: string;
  capsuleId: string;
  fileName: string;
  relPath: string;
  size: number;
  createdAt: number;
}

export interface Capsule {
  id: string;
  text: string;
  color: CapsuleColor;
  todo: boolean;
  done: boolean;
  pinned: boolean;
  sortIndex: number;
  manualSort: boolean;
  reminderAt: number | null;
  deletedAt: number | null;
  createdAt: number;
  updatedAt: number;
  attachments: Attachment[];
}

export interface ShareTarget {
  id: string;
  name: string;
  exePath: string;
}

export interface Settings {
  hotkeyEnabled: boolean;
  hotkey: string;
  tier: Tier;
  scrimStyle: ScrimStyle;
  scrimColor: ScrimColor;
  scrimOpacity: number;
  shareTargets: ShareTarget[];
  capsuleDir: string;
  dashscopeBaseUrl: string;
  dashscopeModel: string;
  dashscopeRegion: string;
  autoStart: boolean;
  showCompleted: boolean;
}

export interface ViewState {
  expandedIds: string[];
  scrollTop: number;
}
