import { useEffect, useRef, useState } from "react";
import type { MainEvent, Snapshot } from "../../shared/ipc";

export function useSnapshot(): Snapshot | null {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  useEffect(() => {
    let alive = true;
    void window.ideaPills.getSnapshot().then((value) => {
      if (alive) setSnapshot(value);
    });
    const off = window.ideaPills.onSnapshot((value) => setSnapshot(value));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return snapshot;
}

export function useMainEvent(handler: (event: MainEvent) => void): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    return window.ideaPills.onEvent((event) => ref.current(event));
  }, []);
}
