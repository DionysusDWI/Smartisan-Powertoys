import type { Capsule } from "./types";

export function sortCapsules(capsules: Capsule[]): Capsule[] {
  const manual = capsules.some((capsule) => capsule.manualSort);
  const copy = [...capsules];
  if (manual) {
    copy.sort((a, b) => a.sortIndex - b.sortIndex || b.createdAt - a.createdAt);
  } else {
    copy.sort((a, b) => b.createdAt - a.createdAt);
  }
  return copy;
}

export function topSortIndex(capsules: Capsule[]): number {
  if (capsules.length === 0) return 0;
  return Math.min(...capsules.map((capsule) => capsule.sortIndex)) - 1;
}

export interface ReorderEntry {
  id: string;
  sortIndex: number;
  manualSort: boolean;
}

export function reorderPlan(capsules: Capsule[], orderedIds: string[]): ReorderEntry[] {
  const known = new Set(capsules.map((capsule) => capsule.id));
  return orderedIds
    .filter((id) => known.has(id))
    .map((id, index) => ({ id, sortIndex: index, manualSort: true }));
}
