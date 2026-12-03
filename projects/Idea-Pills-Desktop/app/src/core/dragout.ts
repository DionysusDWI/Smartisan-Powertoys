export interface DragOutPort {
  hidePanel: () => void;
  writeClipboard: (text: string) => void;
  delay: (ms: number) => Promise<void>;
  sendPaste: () => void;
  fadeBubble: (ms: number) => Promise<void>;
  showPanel: () => void;
  restoreView: () => void;
  animateReturn: () => Promise<void> | void;
  closeBubble: () => void;
}

export interface DragOutOptions {
  cancelled?: boolean;
  pasteDelayMs?: number;
  fadeMs?: number;
}

/**
 * Sequence from DESIGN-v1 9.3. The panel is already hidden when the pointer
 * leaves; this function covers release, paste and restore.
 */
export async function performDragOut(port: DragOutPort, payload: string, options: DragOutOptions = {}): Promise<void> {
  const pasteDelayMs = options.pasteDelayMs ?? 300;
  const fadeMs = options.fadeMs ?? 150;
  if (options.cancelled) {
    await port.fadeBubble(fadeMs);
    port.showPanel();
    port.restoreView();
    port.closeBubble();
    return;
  }
  port.hidePanel();
  port.writeClipboard(payload);
  await port.delay(pasteDelayMs);
  port.sendPaste();
  await port.fadeBubble(fadeMs);
  port.showPanel();
  port.restoreView();
  await port.animateReturn();
  port.closeBubble();
}
