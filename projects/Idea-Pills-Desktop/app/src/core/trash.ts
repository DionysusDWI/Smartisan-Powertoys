export const TRASH_RETENTION_DAYS = 30;
export const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export function shouldPurge(deletedAt: number | null, now: number): boolean {
  if (deletedAt === null) return false;
  return now - deletedAt > TRASH_RETENTION_MS;
}

export function expiredIds(capsules: Array<{ id: string; deletedAt: number | null }>, now: number): string[] {
  return capsules.filter((capsule) => shouldPurge(capsule.deletedAt, now)).map((capsule) => capsule.id);
}
