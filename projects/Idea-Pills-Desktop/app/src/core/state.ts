export type CapsuleState = "collapsed" | "expanded" | "editing";

export function toggleCapsule(state: CapsuleState): CapsuleState {
  return state === "collapsed" ? "expanded" : "collapsed";
}

export function beginEdit(state: CapsuleState): CapsuleState {
  return state === "expanded" ? "editing" : state;
}

export function canCommit(text: string): boolean {
  return text.trim().length > 0;
}

export function commitEdit(text: string): { ok: boolean; state: CapsuleState; text: string } {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, state: "editing", text };
  return { ok: true, state: "expanded", text: trimmed };
}

export function cancelEdit(state: CapsuleState): CapsuleState {
  return state === "editing" ? "expanded" : state;
}
