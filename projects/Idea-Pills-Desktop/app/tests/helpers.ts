import type { Attachment, Capsule } from "../src/core/types";

export function capsule(patch: Partial<Capsule> = {}): Capsule {
  return {
    id: patch.id ?? "c1",
    text: patch.text ?? "正文",
    color: patch.color ?? "orange",
    todo: patch.todo ?? true,
    done: patch.done ?? false,
    pinned: patch.pinned ?? false,
    sortIndex: patch.sortIndex ?? 0,
    manualSort: patch.manualSort ?? false,
    reminderAt: patch.reminderAt ?? null,
    deletedAt: patch.deletedAt ?? null,
    createdAt: patch.createdAt ?? 1000,
    updatedAt: patch.updatedAt ?? 1000,
    attachments: patch.attachments ?? []
  };
}

export function attachment(patch: Partial<Attachment> = {}): Attachment {
  return {
    id: patch.id ?? "a1",
    capsuleId: patch.capsuleId ?? "c1",
    fileName: patch.fileName ?? "报告.pdf",
    relPath: patch.relPath ?? "报告.pdf",
    size: patch.size ?? 12,
    createdAt: patch.createdAt ?? 1000
  };
}
