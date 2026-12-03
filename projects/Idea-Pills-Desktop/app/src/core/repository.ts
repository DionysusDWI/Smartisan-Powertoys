import type { Attachment, Capsule, CapsuleColor, Settings } from "./types";

export interface CreateCapsuleInput {
  text?: string;
  color?: CapsuleColor;
  todo?: boolean;
}

export interface UpdateCapsuleInput {
  text?: string;
  color?: CapsuleColor;
  todo?: boolean;
  done?: boolean;
  pinned?: boolean;
  reminderAt?: number | null;
}

export interface NewAttachment {
  fileName: string;
  relPath: string;
  size: number;
}

export interface RepositoryPort {
  listCapsules(): Capsule[];
  getCapsule(id: string): Capsule | null;
  createCapsule(input?: CreateCapsuleInput): Capsule;
  updateCapsule(id: string, patch: UpdateCapsuleInput): Capsule;
  softDelete(ids: string[], now?: number): void;
  purgeExpired(now: number): string[];
  reorder(ids: string[]): void;
  addAttachment(capsuleId: string, attachment: NewAttachment): Attachment;
  removeAttachment(id: string): void;
  getSettings(): Settings;
  saveSettings(patch: Partial<Settings>): Settings;
  close(): void;
}
