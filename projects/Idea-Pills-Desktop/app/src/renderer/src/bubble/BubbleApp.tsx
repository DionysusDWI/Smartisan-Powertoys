import { useEffect, useState } from "react";
import { COLOR_HEX } from "../panel/CapsuleCard";
import type { CapsuleColor } from "../../../core/types";
import { useMainEvent, useSnapshot } from "../useSnapshot";

export function BubbleApp() {
  const snapshot = useSnapshot();
  const [fade, setFade] = useState(false);

  useMainEvent((event) => {
    if (event.type === "bubbleFade") setFade(true);
  });

  useEffect(() => {
    setFade(false);
  }, [snapshot?.bubble?.id]);

  if (!snapshot?.bubble) return <div />;
  const bubble = snapshot.bubble;
  return (
    <div
      className={"bubble" + (fade ? " fade" : "")}
      style={{ background: COLOR_HEX[bubble.color as CapsuleColor] ?? "#ffaf43" }}
    >
      {bubble.text || " "}
    </div>
  );
}
