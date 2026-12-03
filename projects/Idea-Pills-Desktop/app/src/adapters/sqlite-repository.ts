import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { Attachment, Capsule, CapsuleColor, Settings } from "../core/types";
import { normalizeSettings } from "../core/settings";
import { sortCapsules } from "../core/sort";
import { TRASH_RETENTION_MS } from "../core/trash";
import type {
  CreateCapsuleInput,
  NewAttachment,
  RepositoryPort,
  UpdateCapsuleInput
} from "../core/repository";

interface CapsuleRow {
  id: string;
  text: string;
  color: string;
  todo: number;
  done: number;
  pinned: number;
  sort_index: number;
  manual_sort: number;
  reminder_at: number | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
}

interface AttachmentRow {
  id: string;
  capsule_id: string;
  file_name: string;
  rel_path: string;
  size: number;
  created_at: number;
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS capsules (
  id          TEXT PRIMARY KEY,
  text        TEXT NOT NULL DEFAULT '',
  color       TEXT NOT NULL,
  todo        INTEGER NOT NULL DEFAULT 0,
  done        INTEGER NOT NULL DEFAULT 0,
  pinned      INTEGER NOT NULL DEFAULT 0,
  sort_index  REAL NOT NULL,
  manual_sort INTEGER NOT NULL DEFAULT 0,
  reminder_at INTEGER,
  deleted_at  INTEGER,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS attachments (
  id         TEXT PRIMARY KEY,
  capsule_id TEXT NOT NULL REFERENCES capsules(id) ON DELETE CASCADE,
  file_name  TEXT NOT NULL,
  rel_path   TEXT NOT NULL,
  size       INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachments_capsule ON attachments(capsule_id);
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export class SqliteRepository implements RepositoryPort {
  private readonly db: DatabaseSync;
  private readonly capsuleDir: string;

  constructor(dbPath: string, capsuleDir: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.capsuleDir = capsuleDir;
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec(SCHEMA);
  }

  private mapCapsule(row: CapsuleRow): Capsule {
    const attachments = this.db
      .prepare("SELECT * FROM attachments WHERE capsule_id = ? ORDER BY created_at ASC")
      .all(row.id) as unknown as AttachmentRow[];
    return {
      id: row.id,
      text: row.text,
      color: row.color as CapsuleColor,
      todo: Boolean(row.todo),
      done: Boolean(row.done),
      pinned: Boolean(row.pinned),
      sortIndex: row.sort_index,
      manualSort: Boolean(row.manual_sort),
      reminderAt: row.reminder_at,
      deletedAt: row.deleted_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      attachments: attachments.map((item) => this.mapAttachment(item))
    };
  }

  private mapAttachment(row: AttachmentRow): Attachment {
    return {
      id: row.id,
      capsuleId: row.capsule_id,
      fileName: row.file_name,
      relPath: row.rel_path,
      size: row.size,
      createdAt: row.created_at
    };
  }

  listCapsules(): Capsule[] {
    const rows = this.db
      .prepare("SELECT * FROM capsules WHERE deleted_at IS NULL")
      .all() as unknown as CapsuleRow[];
    return sortCapsules(rows.map((row) => this.mapCapsule(row)));
  }

  getCapsule(id: string): Capsule | null {
    const row = this.db.prepare("SELECT * FROM capsules WHERE id = ?").get(id) as unknown as CapsuleRow | undefined;
    return row ? this.mapCapsule(row) : null;
  }

  createCapsule(input: CreateCapsuleInput = {}): Capsule {
    const now = Date.now();
    const id = randomUUID();
    const all = this.db.prepare("SELECT sort_index, manual_sort FROM capsules WHERE deleted_at IS NULL").all() as unknown as Array<{
      sort_index: number;
      manual_sort: number;
    }>;
    const sortIndex = all.length > 0 ? Math.min(...all.map((row) => row.sort_index)) - 1 : 0;
    const manualSort = all.some((row) => row.manual_sort === 1);
    const color = input.color ?? "orange";
    this.db
      .prepare(
        "INSERT INTO capsules (id, text, color, todo, done, pinned, sort_index, manual_sort, reminder_at, deleted_at, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0, ?, ?, NULL, NULL, ?, ?)"
      )
      .run(id, input.text ?? "", color, (input.todo ?? (color === "orange")) ? 1 : 0, sortIndex, manualSort ? 1 : 0, now, now);
    return this.getCapsule(id)!;
  }

  updateCapsule(id: string, patch: UpdateCapsuleInput): Capsule {
    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    if (patch.text !== undefined) {
      sets.push("text = ?");
      values.push(patch.text);
    }
    if (patch.color !== undefined) {
      sets.push("color = ?");
      values.push(patch.color);
    }
    if (patch.todo !== undefined) {
      sets.push("todo = ?");
      values.push(patch.todo ? 1 : 0);
    }
    if (patch.done !== undefined) {
      sets.push("done = ?");
      values.push(patch.done ? 1 : 0);
    }
    if (patch.pinned !== undefined) {
      sets.push("pinned = ?");
      values.push(patch.pinned ? 1 : 0);
    }
    if (patch.reminderAt !== undefined) {
      sets.push("reminder_at = ?");
      values.push(patch.reminderAt);
    }
    sets.push("updated_at = ?");
    values.push(Date.now());
    values.push(id);
    this.db.prepare("UPDATE capsules SET " + sets.join(", ") + " WHERE id = ?").run(...values);
    const updated = this.getCapsule(id);
    if (!updated) throw new Error("胶囊不存在：" + id);
    return updated;
  }

  softDelete(ids: string[], now = Date.now()): void {
    const statement = this.db.prepare("UPDATE capsules SET deleted_at = ?, updated_at = ? WHERE id = ?");
    this.db.exec("BEGIN");
    try {
      for (const id of ids) statement.run(now, now, id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  purgeExpired(now: number): string[] {
    const cutoff = now - TRASH_RETENTION_MS;
    const rows = this.db
      .prepare("SELECT id FROM capsules WHERE deleted_at IS NOT NULL AND deleted_at < ?")
      .all(cutoff) as unknown as Array<{ id: string }>;
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    this.db.exec("BEGIN");
    try {
      const deleteAttachments = this.db.prepare("DELETE FROM attachments WHERE capsule_id = ?");
      const deleteCapsule = this.db.prepare("DELETE FROM capsules WHERE id = ?");
      for (const id of ids) {
        deleteAttachments.run(id);
        deleteCapsule.run(id);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return ids;
  }

  reorder(ids: string[]): void {
    const statement = this.db.prepare("UPDATE capsules SET sort_index = ?, manual_sort = 1, updated_at = ? WHERE id = ?");
    const now = Date.now();
    this.db.exec("BEGIN");
    try {
      ids.forEach((id, index) => statement.run(index, now, id));
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  addAttachment(capsuleId: string, attachment: NewAttachment): Attachment {
    const id = randomUUID();
    const now = Date.now();
    this.db
      .prepare("INSERT INTO attachments (id, capsule_id, file_name, rel_path, size, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, capsuleId, attachment.fileName, attachment.relPath, attachment.size, now);
    const row = this.db.prepare("SELECT * FROM attachments WHERE id = ?").get(id) as unknown as AttachmentRow;
    return this.mapAttachment(row);
  }

  removeAttachment(id: string): void {
    this.db.prepare("DELETE FROM attachments WHERE id = ?").run(id);
  }

  getSettings(): Settings {
    const rows = this.db.prepare("SELECT key, value FROM settings").all() as unknown as Array<{ key: string; value: string }>;
    const raw: Record<string, unknown> = {};
    for (const row of rows) {
      try {
        raw[row.key] = JSON.parse(row.value);
      } catch {
        raw[row.key] = row.value;
      }
    }
    return normalizeSettings(raw as Partial<Settings>, this.capsuleDir);
  }

  saveSettings(patch: Partial<Settings>): Settings {
    const next = normalizeSettings({ ...this.getSettings(), ...patch }, this.capsuleDir);
    const statement = this.db.prepare(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    );
    this.db.exec("BEGIN");
    try {
      for (const [key, value] of Object.entries(next)) statement.run(key, JSON.stringify(value));
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return next;
  }

  close(): void {
    this.db.close();
  }
}
