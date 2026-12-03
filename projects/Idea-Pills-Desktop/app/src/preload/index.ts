import { contextBridge, ipcRenderer } from "electron";
import type { MainEvent, Snapshot, CreateCapsulePayload, UpdateCapsulePayload, DragArmPayload, DragReleasePayload } from "../shared/ipc";
import type { Settings, ViewState } from "../core/types";

const api = {
  getSnapshot: (): Promise<Snapshot> => ipcRenderer.invoke("app:getSnapshot"),
  onSnapshot: (callback: (snapshot: Snapshot) => void): (() => void) => {
    const handler = (_event: unknown, snapshot: Snapshot) => callback(snapshot);
    ipcRenderer.on("state:snapshot", handler);
    return () => ipcRenderer.removeListener("state:snapshot", handler);
  },
  onEvent: (callback: (event: MainEvent) => void): (() => void) => {
    const handler = (_event: unknown, payload: MainEvent) => callback(payload);
    ipcRenderer.on("app:event", handler);
    return () => ipcRenderer.removeListener("app:event", handler);
  },
  createCapsule: (payload: CreateCapsulePayload = {}): Promise<{ snapshot: Snapshot; id: string }> => ipcRenderer.invoke("capsule:create", payload),
  updateCapsule: (payload: UpdateCapsulePayload): Promise<Snapshot> => ipcRenderer.invoke("capsule:update", payload),
  deleteCapsules: (ids: string[]): Promise<Snapshot> => ipcRenderer.invoke("capsule:delete", ids),
  reorderCapsules: (ids: string[]): Promise<Snapshot> => ipcRenderer.invoke("capsule:reorder", ids),
  copyCapsules: (ids: string[]): Promise<{ ok: boolean; text: string }> => ipcRenderer.invoke("capsule:copy", ids),
  addAttachment: (capsuleId: string): Promise<Snapshot> => ipcRenderer.invoke("attachment:add", capsuleId),
  removeAttachment: (attachmentId: string): Promise<Snapshot> => ipcRenderer.invoke("attachment:remove", attachmentId),
  openAttachment: (attachmentId: string): Promise<{ ok: boolean }> => ipcRenderer.invoke("attachment:open", attachmentId),
  shareAttachment: (attachmentId: string): Promise<{ ok: boolean }> => ipcRenderer.invoke("attachment:share", attachmentId),
  openShareTarget: (payload: { ids: string[]; targetId: string }): Promise<Snapshot> => ipcRenderer.invoke("share:openTarget", payload),
  updateSettings: (patch: Partial<Settings>): Promise<Snapshot> => ipcRenderer.invoke("settings:update", patch),
  pickCapsuleDir: (): Promise<string | null> => ipcRenderer.invoke("settings:pickCapsuleDir"),
  pickExe: (): Promise<string | null> => ipcRenderer.invoke("settings:pickExe"),
  detectKey: (): Promise<{ found: boolean; last4?: string }> => ipcRenderer.invoke("settings:detectKey"),
  testConnection: (): Promise<{ ok: boolean; message: string }> => ipcRenderer.invoke("settings:testConnection"),
  validateHotkey: (hotkey: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke("settings:validateHotkey", hotkey),
  openPath: (target: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke("shell:openPath", target),
  exportIcs: (id: string): Promise<{ ok: boolean; path?: string; error?: string }> => ipcRenderer.invoke("capsule:exportIcs", id),
  quit: (): void => ipcRenderer.send("app:quit"),
  openSettings: (): void => ipcRenderer.send("panel:openSettings"),
  togglePanel: (): void => ipcRenderer.send("panel:toggle"),
  closePanel: (): void => ipcRenderer.send("panel:close"),
  setViewState: (view: ViewState): void => ipcRenderer.send("panel:setView", view),
  hotzoneDoubleClick: (): void => ipcRenderer.send("hotzone:doubleClick"),
  armDrag: (payload: DragArmPayload): void => ipcRenderer.send("drag:arm", payload),
  releaseDrag: (payload: DragReleasePayload): void => ipcRenderer.send("drag:release", payload),
  cancelDrag: (): void => ipcRenderer.send("drag:cancel"),
  voiceStart: (): Promise<{ ok: boolean; message?: string }> => ipcRenderer.invoke("voice:start"),
  voiceStop: (): Promise<void> => ipcRenderer.invoke("voice:stop"),
  voiceCancel: (): Promise<void> => ipcRenderer.invoke("voice:cancel"),
  voiceChunk: (bytes: Uint8Array): void => ipcRenderer.send("voice:chunk", bytes)
};

contextBridge.exposeInMainWorld("ideaPills", api);

export type IdeaPillsApi = typeof api;
