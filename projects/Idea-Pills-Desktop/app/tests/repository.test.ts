import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SqliteRepository } from "../src/adapters/sqlite-repository";

const dirs: string[] = [];
function repo() {
  const dir = mkdtempSync(join(tmpdir(), "idea-pills-"));
  dirs.push(dir);
  return { dir, db: new SqliteRepository(join(dir, "data.db"), dir) };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("SqliteRepository", () => {
  it("persists capsules and returns newest first", async () => {
    const { dir, db } = repo();
    const first = db.createCapsule({ text: "第一条", color: "blue" });
    await tick();
    const second = db.createCapsule({ text: "第二条" });
    expect(db.listCapsules().map((item) => item.text)).toEqual(["第二条", "第一条"]);
    expect(second.color).toBe("orange");
    expect(second.todo).toBe(true);
    db.close();

    const reopened = new SqliteRepository(join(dir, "data.db"), dir);
    expect(reopened.listCapsules().map((item) => item.text)).toEqual(["第二条", "第一条"]);
    reopened.close();
  });

  it("updates text, color and done state", () => {
    const { db } = repo();
    const item = db.createCapsule({ text: "旧" });
    const updated = db.updateCapsule(item.id, { text: "新", color: "red", done: true });
    expect(updated.text).toBe("新");
    expect(updated.color).toBe("red");
    expect(updated.done).toBe(true);
    expect(updated.updatedAt).toBeGreaterThanOrEqual(item.updatedAt);
    db.close();
  });

  it("hides soft-deleted capsules and purges them after 30 days", () => {
    const { db } = repo();
    const item = db.createCapsule({ text: "删我" });
    const now = Date.now();
    db.softDelete([item.id], now);
    expect(db.listCapsules()).toHaveLength(0);
    expect(db.getCapsule(item.id)?.deletedAt).toBe(now);
    expect(db.purgeExpired(now + 29 * 24 * 60 * 60 * 1000)).toEqual([]);
    expect(db.purgeExpired(now + 31 * 24 * 60 * 60 * 1000)).toEqual([item.id]);
    expect(db.getCapsule(item.id)).toBeNull();
    db.close();
  });

  it("reorders manually and marks the list", () => {
    const { db } = repo();
    const a = db.createCapsule({ text: "A" });
    const b = db.createCapsule({ text: "B" });
    const c = db.createCapsule({ text: "C" });
    db.reorder([c.id, a.id, b.id]);
    expect(db.listCapsules().map((item) => item.text)).toEqual(["C", "A", "B"]);
    expect(db.listCapsules().every((item) => item.manualSort)).toBe(true);
    const newest = db.createCapsule({ text: "D" });
    expect(newest.sortIndex).toBeLessThan(0);
    expect(db.listCapsules().map((item) => item.text)).toEqual(["D", "C", "A", "B"]);
    db.close();
  });

  it("stores attachments and removes them", () => {
    const { db } = repo();
    const item = db.createCapsule({ text: "带附件" });
    const attachment = db.addAttachment(item.id, { fileName: "a.pdf", relPath: "a.pdf", size: 3 });
    expect(db.getCapsule(item.id)?.attachments).toHaveLength(1);
    db.removeAttachment(attachment.id);
    expect(db.getCapsule(item.id)?.attachments).toHaveLength(0);
    db.close();
  });

  it("persists settings and applies defaults", () => {
    const { dir, db } = repo();
    expect(db.getSettings().tier).toBe(56);
    db.saveSettings({ tier: 40, showCompleted: true });
    db.close();
    const reopened = new SqliteRepository(join(dir, "data.db"), dir);
    expect(reopened.getSettings().tier).toBe(40);
    expect(reopened.getSettings().showCompleted).toBe(true);
    reopened.close();
  });
});
