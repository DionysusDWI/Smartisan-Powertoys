import type { Capsule, CapsuleColor } from "./types";

export interface FilterOptions {
  query?: string;
  color?: CapsuleColor | null;
  showCompleted?: boolean;
}

export function filterCapsules(capsules: Capsule[], options: FilterOptions): Capsule[] {
  const query = (options.query ?? "").trim().toLowerCase();
  return capsules.filter((capsule) => {
    if (options.color && capsule.color !== options.color) return false;
    if (!options.showCompleted && capsule.done) return false;
    if (!query) return true;
    if (capsule.text.toLowerCase().includes(query)) return true;
    return capsule.attachments.some((attachment) => attachment.fileName.toLowerCase().includes(query));
  });
}
