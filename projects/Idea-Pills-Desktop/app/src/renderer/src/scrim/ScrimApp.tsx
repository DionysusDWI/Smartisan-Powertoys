import { useEffect, useState } from "react";
import { useMainEvent, useSnapshot } from "../useSnapshot";

export function ScrimApp() {
  const snapshot = useSnapshot();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (snapshot) setOpen(snapshot.panelOpen);
  }, [snapshot?.panelOpen]);

  useMainEvent((event) => {
    if (event.type === "panel") setOpen(event.open);
  });

  if (!snapshot) return <div className="scrim" />;
  const opacity = snapshot.settings.scrimOpacity;
  const color =
    snapshot.settings.scrimColor === "white"
      ? "rgba(255,255,255," + opacity + ")"
      : "rgba(28,28,30," + opacity + ")";
  return (
    <div
      className={"scrim scrim--" + snapshot.settings.scrimStyle + (open ? " open" : "")}
      style={{ ["--scrim-color" as string]: color }}
    />
  );
}
