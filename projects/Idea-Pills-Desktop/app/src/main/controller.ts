import { app, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, Notification, screen, shell, Tray, type OpenDialogOptions } from "electron";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import type { BrowserWindow } from "electron";
import { buildPayload, joinCapsulePath, mergePayloads, toFileUrl } from "../core/payload";
import { computeGeometry, returnOrigin, type Geometry } from "../core/geometry";
import { normalizeHotkey, normalizeSettings } from "../core/settings";
import type { Capsule, Settings, ViewState } from "../core/types";
import { buildIcs } from "../core/ics";
import { performDragOut } from "../core/dragout";
import type { DragArmPayload, MainEvent, Snapshot, VoiceStatus } from "../shared/ipc";
import { SqliteRepository } from "../adapters/sqlite-repository";
import { WindowManager } from "./windows";
import { isKeyDown, isMouseDown, keyToVk, sendPasteShortcut, VK } from "./win32";
import { currentKeyStatus, VoiceService } from "./voice";
import { matchUserEnv, type EnvMatch } from "../core/env";

const TRAY_ICON =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAApElEQVR4nO2VUQqAIAyGrbxJVwl6Cjpq0FPQVbqJUU+GbU6DTSrY91Qo/h/bUGMURVFepsptcM4d3BBrLZlDLkgEPxGJCoThzdyzg/dhISXq0uHwHFhZJCAdnjvvVg5vhzaP63Z9T13LEfHt8K0gKxANj/0zyQsU5gcCsOfMGYCge4AcRAHgABqTqEB4eUiGQ5BAaCclkboJv/kWSIukXkNFUZQT0c9CGIHdj0sAAAAASUVORK5CYII=";

interface DragSession {
  id: string;
  width: number;
  height: number;
  targetX: number;
  targetY: number;
  outside: boolean;
  insidePending: number | null;
  finished: boolean;
  timer: NodeJS.Timeout | null;
  escapeRegistered: boolean;
}

function uniqueFileName(dir: string, fileName: string): string {
  const ext = extname(fileName);
  const base = basename(fileName, ext);
  let candidate = fileName;
  let counter = 2;
  while (existsSync(join(dir, candidate))) {
    candidate = base + " (" + counter + ")" + ext;
    counter += 1;
  }
  return candidate;
}

export class AppController {
  private repo: SqliteRepository;
  private settings: Settings;
  private geometry: Geometry;
  private readonly windows: WindowManager;
  private readonly voice: VoiceService;
  private readonly viewState: ViewState = { expandedIds: [], scrollTop: 0 };
  private readonly reminderTimers = new Map<string, NodeJS.Timeout>();
  private readonly shareIcons: Record<string, string> = {};
  private keyStatus: EnvMatch = { found: false };
  private hotkeyActive = false;
  private voiceStatus: VoiceStatus = { status: "idle" };
  private drag: DragSession | null = null;
  private tray: Tray | null = null;
  private hotkeyDown = false;
  private hotkeyAction: "toggle" | "record" | null = null;
  private hotkeyTimer: NodeJS.Timeout | null = null;
  private clickTimer: NodeJS.Timeout | null = null;
  private outsideWatcher: NodeJS.Timeout | null = null;
  private wasMouseDown = false;
  private pipeServer: import("node:net").Server | null = null;

  constructor(private readonly userDataDir: string) {
    const display = screen.getPrimaryDisplay();
    this.settings = normalizeSettings(null, userDataDir);
    this.geometry = computeGeometry(display.workArea.width, display.workArea.height, this.settings.tier);
    this.repo = new SqliteRepository(join(this.settings.capsuleDir, "data.db"), this.settings.capsuleDir);
    this.settings = this.repo.getSettings();
    this.geometry = computeGeometry(display.workArea.width, display.workArea.height, this.settings.tier);
    this.windows = new WindowManager({
      getGeometry: () => this.geometry,
      getSettings: () => this.settings,
      getSnapshot: () => this.getSnapshot(),
      onPanelBlur: () => this.windows.hidePanel(),
      onPanelShown: () => {
        this.windows.hotzone?.hide();
        this.startOutsideWatcher();
      },
      onPanelHidden: () => {
        this.windows.hotzone?.setAlwaysOnTop(true, "screen-saver");
        this.windows.hotzone?.showInactive();
        this.windows.hotzone?.moveTop();
        this.windows.assertZOrder();
        this.stopOutsideWatcher();
      },
      onSettingsClosed: () => this.refreshShareIcons()
    });
    this.voice = new VoiceService(
      () => this.settings,
      (status) => {
        this.voiceStatus = status;
        this.broadcast();
        this.windows.sendToAll({ type: "voice", status });
      }
    );
  }

  async init(): Promise<void> {
    this.windows.createBaseWindows();
    this.windows.applyGeometry();
    this.purgeTrash();
    this.scheduleAllReminders();
    this.refreshKeyStatus();
    this.registerIpc();
    try {
      this.registerHotkey(this.settings);
    } catch {
      // A global hotkey owned by another program must not prevent tray and hotzone use.
    }
    this.createTray();
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: this.settings.autoStart, path: process.execPath, args: ["--hidden"] });
    }
    this.refreshShareIcons();
    this.windows.broadcast(this.getSnapshot());
    await this.startPipeServer();
  }

  private createTray(): void {
    const icon = nativeImage.createFromDataURL(TRAY_ICON);
    let lastClickAt = 0;
    this.tray = new Tray(icon);
    this.tray.setToolTip("Idea-Pills-Desktop");
    const menu = Menu.buildFromTemplate([
      { label: "打开设置", click: () => this.openSettings() },
      { type: "separator" },
      { label: "退出", click: () => app.quit() }
    ]);
    this.tray.setContextMenu(menu);
    this.tray.on("click", () => {
      const now = Date.now();
      if (now - lastClickAt < 280) {
        lastClickAt = now;
        return;
      }
      lastClickAt = now;
      if (this.clickTimer) clearTimeout(this.clickTimer);
      this.clickTimer = setTimeout(() => {
        this.clickTimer = null;
        this.togglePanel();
      }, 280);
    });
    this.tray.on("double-click", () => {
      lastClickAt = Date.now();
      if (this.clickTimer) {
        clearTimeout(this.clickTimer);
        this.clickTimer = null;
      }
      this.openSettings();
    });
  }

  private openSettings(): void {
    this.windows.openSettings();
  }

  private startOutsideWatcher(): void {
    this.stopOutsideWatcher();
    this.wasMouseDown = isMouseDown();
    this.outsideWatcher = setInterval(() => {
      const down = isMouseDown();
      if (down && !this.wasMouseDown && this.windows.panelOpen) {
        const point = screen.getCursorScreenPoint();
        if (point.x < this.geometry.panelLeft) this.windows.hidePanel();
      }
      this.wasMouseDown = down;
    }, 40);
  }

  private stopOutsideWatcher(): void {
    if (this.outsideWatcher) clearInterval(this.outsideWatcher);
    this.outsideWatcher = null;
  }

  private togglePanel(): void {
    if (this.windows.panelOpen) this.windows.hidePanel();
    else this.windows.showPanel();
  }

  private getSnapshot(): Snapshot {
    const display = screen.getPrimaryDisplay();
    return {
      capsules: this.repo.listCapsules(),
      settings: this.settings,
      geometry: this.geometry,
      screen: {
        width: display.size.width,
        height: display.size.height,
        workArea: {
          x: display.workArea.x,
          y: display.workArea.y,
          width: display.workArea.width,
          height: display.workArea.height
        }
      },
      panelOpen: this.windows.panelOpen,
      viewState: { expandedIds: [...this.viewState.expandedIds], scrollTop: this.viewState.scrollTop },
      voiceKey: this.keyStatus.found ? { found: true, last4: this.keyStatus.last4 } : { found: false },
      hotkeyActive: this.hotkeyActive,
      shareIcons: { ...this.shareIcons },
      version: app.getVersion(),
      launchCommand: '"' + process.execPath + '" --toggle',
      voice: this.voiceStatus,
      bubble: this.drag ? { id: this.drag.id, text: this.findCapsule(this.drag.id)?.text ?? "", color: this.findCapsule(this.drag.id)?.color ?? "orange", width: this.drag.width, height: this.drag.height } : null
    };
  }

  private broadcast(): void {
    this.windows.broadcast(this.getSnapshot());
  }

  private refreshKeyStatus(): void {
    this.keyStatus = currentKeyStatus();
  }

  private findCapsule(id: string): Capsule | null {
    return this.repo.getCapsule(id);
  }

  private purgeTrash(): void {
    const ids = this.repo.purgeExpired(Date.now());
    for (const id of ids) {
      const dir = join(this.settings.capsuleDir, "capsules", id);
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // A locked file stays until the next launch.
      }
    }
  }

  private scheduleAllReminders(): void {
    for (const capsule of this.repo.listCapsules()) this.scheduleReminder(capsule);
  }

  private scheduleReminder(capsule: Capsule): void {
    const existing = this.reminderTimers.get(capsule.id);
    if (existing) clearTimeout(existing);
    this.reminderTimers.delete(capsule.id);
    if (!capsule.reminderAt || capsule.done) return;
    const delay = Math.max(0, capsule.reminderAt - Date.now());
    if (delay > 2 ** 31 - 1) {
      const timer = setTimeout(() => this.scheduleReminder(capsule), 2 ** 31 - 1);
      this.reminderTimers.set(capsule.id, timer);
      return;
    }
    const timer = setTimeout(() => this.fireReminder(capsule.id), delay);
    this.reminderTimers.set(capsule.id, timer);
  }

  private fireReminder(id: string): void {
    this.reminderTimers.delete(id);
    const capsule = this.findCapsule(id);
    if (!capsule || capsule.done) return;
    const firstLine = capsule.text.split(/\r?\n/).find((line) => line.trim().length > 0)?.trim() ?? "胶囊提醒";
    const notification = new Notification({
      title: "闪念胶囊提醒",
      body: firstLine,
      silent: false
    });
    notification.on("click", () => {
      this.windows.showPanel();
      this.windows.sendToPanel({ type: "focusCapsule", id, expand: true });
    });
    notification.show();
  }

  private registerHotkey(settings: Settings): void {
    const accelerator = settings.hotkeyEnabled ? normalizeHotkey(settings.hotkey).replace(/^Win/, "Super") : "";
    globalShortcut.unregisterAll();
    this.hotkeyActive = false;
    if (!settings.hotkeyEnabled) return;
    const ok = globalShortcut.register(accelerator, () => this.onHotkeyDown());
    if (!ok) {
      if (this.settings.hotkeyEnabled) {
        try {
          globalShortcut.register(normalizeHotkey(this.settings.hotkey).replace(/^Win/, "Super"), () => this.onHotkeyDown());
          this.hotkeyActive = true;
        } catch {
          // keep running without a global hotkey
        }
      }
      throw new Error("热键已被其它程序占用：" + settings.hotkey);
    }
    this.hotkeyActive = true;
  }

  private hotkeyParts(settings: Settings): { modifiers: number[]; key: number | null } {
    const parts = settings.hotkey.split("+").map((part) => part.trim());
    const keyName = parts.pop() ?? "";
    const modifiers: number[] = [];
    for (const part of parts) {
      if (part.toLowerCase() === "alt") modifiers.push(VK.alt);
      else if (part.toLowerCase() === "ctrl") modifiers.push(VK.ctrl);
      else if (part.toLowerCase() === "shift") modifiers.push(VK.shift);
      else if (part.toLowerCase() === "win") modifiers.push(VK.win);
    }
    return { modifiers, key: keyToVk(keyName) };
  }

  private hotkeyHeld(): boolean {
    const { modifiers, key } = this.hotkeyParts(this.settings);
    if (key === null) return false;
    return modifiers.every((vk) => isKeyDown(vk)) && isKeyDown(key);
  }

  private onHotkeyDown(): void {
    if (this.hotkeyDown) return;
    this.hotkeyDown = true;
    this.hotkeyAction = null;
    const startedAt = Date.now();
    this.hotkeyTimer = setInterval(() => {
      if (!this.hotkeyHeld()) {
        this.endHotkey();
        return;
      }
      if (!this.hotkeyAction && Date.now() - startedAt >= 300) {
        this.hotkeyAction = "record";
        void this.startVoice();
      }
    }, 25);
  }

  private endHotkey(): void {
    if (this.hotkeyTimer) clearInterval(this.hotkeyTimer);
    this.hotkeyTimer = null;
    const action = this.hotkeyAction;
    this.hotkeyDown = false;
    this.hotkeyAction = null;
    if (action === "record") {
      void this.stopVoice();
    } else {
      this.togglePanel();
    }
  }

  private registerIpc(): void {
    ipcMain.handle("app:getSnapshot", () => this.getSnapshot());
    ipcMain.handle("capsule:create", (_event, payload: { text?: string; color?: Capsule["color"]; todo?: boolean } = {}) => {
      const created = this.repo.createCapsule(payload);
      this.broadcast();
      return { snapshot: this.getSnapshot(), id: created.id };
    });
    ipcMain.handle("capsule:update", (_event, payload: { id: string; text?: string; color?: Capsule["color"]; todo?: boolean; done?: boolean; pinned?: boolean; reminderAt?: number | null }) => {
      const { id, ...patch } = payload;
      const capsule = this.repo.updateCapsule(id, patch);
      this.scheduleReminder(capsule);
      this.broadcast();
      return this.getSnapshot();
    });
    ipcMain.handle("capsule:delete", (_event, ids: string[]) => {
      if (!Array.isArray(ids) || ids.length === 0) return this.getSnapshot();
      this.repo.softDelete(ids);
      for (const id of ids) {
        const timer = this.reminderTimers.get(id);
        if (timer) clearTimeout(timer);
        this.reminderTimers.delete(id);
      }
      this.broadcast();
      return this.getSnapshot();
    });
    ipcMain.handle("capsule:reorder", (_event, ids: string[]) => {
      this.repo.reorder(ids);
      this.broadcast();
      return this.getSnapshot();
    });
    ipcMain.handle("capsule:copy", (_event, ids: string[]) => {
      const text = this.copyPayload(ids);
      if (text) clipboard.writeText(text);
      this.windows.sendToPanel({ type: "copied", text });
      return { ok: text.length > 0, text };
    });
    ipcMain.handle("capsule:exportIcs", (_event, id: string) => this.exportIcs(id));
    ipcMain.handle("attachment:add", (_event, capsuleId: string) => this.addAttachments(capsuleId));
    ipcMain.handle("attachment:remove", (_event, attachmentId: string) => this.removeAttachment(attachmentId));
    ipcMain.handle("attachment:open", (_event, attachmentId: string) => this.openAttachment(attachmentId));
    ipcMain.handle("attachment:share", (_event, attachmentId: string) => this.shareAttachment(attachmentId));
    ipcMain.handle("share:openTarget", (_event, payload: { ids: string[]; targetId: string }) => this.openShareTarget(payload.ids, payload.targetId));
    ipcMain.handle("settings:update", (_event, patch: Partial<Settings>) => this.updateSettings(patch));
    ipcMain.handle("settings:pickCapsuleDir", async () => {
      this.windows.suppressBlur(4000);
      const parent = this.windows.settingsWindow;
      const options: OpenDialogOptions = { properties: ["openDirectory"] };
      const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
      return result.canceled ? null : result.filePaths[0] ?? null;
    });
    ipcMain.handle("settings:pickExe", async () => {
      this.windows.suppressBlur(4000);
      const parent = this.windows.settingsWindow;
      const options: OpenDialogOptions = {
        properties: ["openFile"],
        filters: [{ name: "应用程序", extensions: ["exe"] }]
      };
      const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
      return result.canceled ? null : result.filePaths[0] ?? null;
    });
    ipcMain.handle("settings:detectKey", () => {
      this.refreshKeyStatus();
      this.broadcast();
      return this.keyStatus.found ? { found: true, last4: this.keyStatus.last4 } : { found: false };
    });
    ipcMain.handle("settings:testConnection", () => this.voice.testConnection());
    ipcMain.handle("settings:validateHotkey", (_event, hotkey: string) => this.validateHotkey(hotkey));
    ipcMain.handle("shell:openPath", async (_event, target: string) => {
      const error = await shell.openPath(target);
      return error ? { ok: false, error } : { ok: true };
    });
    ipcMain.on("app:quit", () => app.quit());
    ipcMain.on("panel:openSettings", () => this.openSettings());
    ipcMain.on("panel:toggle", () => this.togglePanel());
    ipcMain.on("panel:close", () => this.windows.hidePanel());
    ipcMain.on("panel:setView", (_event, view: ViewState | undefined) => {
      if (!view || !Array.isArray(view.expandedIds)) return;
      this.viewState.expandedIds = [...view.expandedIds];
      this.viewState.scrollTop = Number(view.scrollTop) || 0;
    });
    ipcMain.on("hotzone:doubleClick", () => this.windows.showPanel());
    ipcMain.on("drag:arm", (_event, payload: DragArmPayload) => this.armDrag(payload));
    ipcMain.on("drag:release", (_event, payload: { id: string; inside: boolean; orderedIds?: string[] }) => {
      if (!this.drag || this.drag.id !== payload.id) return;
      void this.releaseDrag(payload.inside, payload.orderedIds);
    });
    ipcMain.on("drag:cancel", () => void this.cancelDrag());
    ipcMain.handle("voice:start", () => this.startVoice());
    ipcMain.handle("voice:stop", () => this.stopVoice());
    ipcMain.handle("voice:cancel", () => this.cancelVoice());
    ipcMain.on("voice:chunk", (_event, bytes: Uint8Array) => this.voice.append(bytes));
  }

  private copyPayload(ids: string[]): string {
    const parts: string[] = [];
    for (const id of ids) {
      const capsule = this.findCapsule(id);
      if (!capsule) continue;
      const part = buildPayload(capsule.text, capsule.attachments, this.settings.capsuleDir, capsule.id);
      if (part) parts.push(part);
    }
    return mergePayloads(parts);
  }

  private async addAttachments(capsuleId: string): Promise<Snapshot> {
    this.windows.suppressBlur(4000);
    const parent = this.windows.panel;
    const options: OpenDialogOptions = {
      properties: ["openFile", "multiSelections"],
      title: "添加附件"
    };
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    this.windows.suppressBlur(400);
    if (result.canceled) return this.getSnapshot();
    const capsule = this.findCapsule(capsuleId);
    if (!capsule) return this.getSnapshot();
    const targetDir = join(this.settings.capsuleDir, "capsules", capsuleId);
    mkdirSync(targetDir, { recursive: true });
    for (const source of result.filePaths) {
      const fileName = uniqueFileName(targetDir, basename(source));
      copyFileSync(source, join(targetDir, fileName));
      const size = statSync(join(targetDir, fileName)).size;
      this.repo.addAttachment(capsuleId, { fileName, relPath: fileName, size });
    }
    this.broadcast();
    return this.getSnapshot();
  }

  private findAttachment(id: string): { capsule: Capsule; attachment: Capsule["attachments"][number] } | null {
    for (const capsule of this.repo.listCapsules()) {
      const attachment = capsule.attachments.find((item) => item.id === id);
      if (attachment) return { capsule, attachment };
    }
    return null;
  }

  private removeAttachment(attachmentId: string): Snapshot {
    const found = this.findAttachment(attachmentId);
    if (found) {
      const absolute = joinCapsulePath(this.settings.capsuleDir, found.capsule.id, found.attachment.relPath);
      this.repo.removeAttachment(attachmentId);
      try {
        rmSync(absolute, { force: true });
      } catch {
        // The database row is gone even if the file is locked.
      }
    }
    this.broadcast();
    return this.getSnapshot();
  }

  private async openAttachment(attachmentId: string): Promise<{ ok: boolean }> {
    const found = this.findAttachment(attachmentId);
    if (!found) return { ok: false };
    const absolute = joinCapsulePath(this.settings.capsuleDir, found.capsule.id, found.attachment.relPath);
    const error = await shell.openPath(absolute);
    return { ok: !error };
  }

  private shareAttachment(attachmentId: string): { ok: boolean } {
    const found = this.findAttachment(attachmentId);
    if (!found) return { ok: false };
    const absolute = joinCapsulePath(this.settings.capsuleDir, found.capsule.id, found.attachment.relPath);
    clipboard.writeText(toFileUrl(absolute));
    return { ok: true };
  }

  private openShareTarget(ids: string[], targetId: string): Snapshot {
    const target = this.settings.shareTargets.find((item) => item.id === targetId);
    if (!target) throw new Error("分享目标不存在");
    const text = this.copyPayload(ids);
    if (text) clipboard.writeText(text);
    try {
      const child = spawn(target.exePath, [], { detached: true, stdio: "ignore" });
      child.unref();
    } catch {
      void shell.openPath(target.exePath);
    }
    this.windows.hidePanel();
    this.broadcast();
    return this.getSnapshot();
  }

  private async refreshShareIcons(): Promise<void> {
    for (const target of this.settings.shareTargets) {
      if (this.shareIcons[target.id]) continue;
      try {
        const icon = await app.getFileIcon(target.exePath, { size: "large" });
        if (!icon.isEmpty()) this.shareIcons[target.id] = icon.toDataURL();
      } catch {
        // The renderer falls back to the first character.
      }
    }
    this.broadcast();
  }

  private updateSettings(patch: Partial<Settings>): Snapshot {
    const next = normalizeSettings({ ...this.settings, ...patch }, this.settings.capsuleDir);
    const changingHotkey = patch.hotkey !== undefined || patch.hotkeyEnabled !== undefined;
    const changingDir = next.capsuleDir !== this.settings.capsuleDir;
    if (changingHotkey) this.registerHotkey(next);
    const previous = this.settings;
    this.settings = next;
    if (changingDir) {
      this.repo.close();
      this.repo = new SqliteRepository(join(this.settings.capsuleDir, "data.db"), this.settings.capsuleDir);
    }
    this.settings = this.repo.saveSettings(this.settings);
    if (this.settings.tier !== previous.tier) {
      const display = screen.getPrimaryDisplay();
      this.geometry = computeGeometry(display.workArea.width, display.workArea.height, this.settings.tier);
      this.windows.applyGeometry();
    }
    if (this.settings.autoStart !== previous.autoStart && app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: this.settings.autoStart, path: process.execPath, args: ["--hidden"] });
    }
    void this.refreshShareIcons();
    this.broadcast();
    return this.getSnapshot();
  }

  private validateHotkey(hotkey: string): { ok: boolean; error?: string } {
    let normalized: string;
    try {
      normalized = normalizeHotkey(hotkey);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    const current = this.settings;
    globalShortcut.unregisterAll();
    let ok = false;
    try {
      ok = globalShortcut.register(normalized.replace(/^Win/, "Super"), () => undefined);
    } catch {
      ok = false;
    }
    globalShortcut.unregister(normalized.replace(/^Win/, "Super"));
    if (current.hotkeyEnabled) {
      try {
        globalShortcut.register(normalizeHotkey(current.hotkey).replace(/^Win/, "Super"), () => this.onHotkeyDown());
      } catch {
        // keep the app usable
      }
    }
    return ok ? { ok: true } : { ok: false, error: "热键已被其它程序占用" };
  }

  private armDrag(payload: DragArmPayload): void {
    if (this.drag) this.clearDrag();
    const point = screen.getCursorScreenPoint();
    const capsule = this.findCapsule(payload.id);
    if (!capsule) return;
    this.drag = {
      id: payload.id,
      width: payload.width,
      height: payload.height,
      targetX: payload.targetX,
      targetY: payload.targetY,
      outside: false,
      insidePending: null,
      finished: false,
      timer: null,
      escapeRegistered: false
    };
    this.windows.showBubble({ id: payload.id, text: capsule.text, color: capsule.color, width: payload.width, height: payload.height }, point.x, point.y);
    this.drag.timer = setInterval(() => this.pollDrag(), 30);
    try {
      this.drag.escapeRegistered = globalShortcut.register("Escape", () => void this.cancelDrag());
    } catch {
      this.drag.escapeRegistered = false;
    }
  }

  private pollDrag(): void {
    if (!this.drag) return;
    const point = screen.getCursorScreenPoint();
    this.windows.moveBubble(point.x, point.y);
    if (!this.drag.outside && point.x < this.geometry.panelLeft) {
      this.drag.outside = true;
      this.windows.hidePanel();
    }
    if (!isMouseDown()) {
      if (this.drag.outside) {
        void this.releaseDrag(false, undefined);
      } else if (this.drag.insidePending === null) {
        this.drag.insidePending = Date.now();
      } else if (Date.now() - this.drag.insidePending > 500) {
        void this.releaseDrag(true, undefined);
      }
    } else {
      this.drag.insidePending = null;
    }
  }

  private async releaseDrag(inside: boolean, orderedIds?: string[]): Promise<void> {
    if (!this.drag || this.drag.finished) return;
    this.drag.finished = true;
    const session = this.drag;
    const capsule = this.findCapsule(session.id);
    if (!capsule) {
      this.clearDrag();
      return;
    }
    if (inside) {
      if (orderedIds && orderedIds.length > 0) this.repo.reorder(orderedIds);
      this.clearDrag();
      this.broadcast();
      return;
    }
    const payload = buildPayload(capsule.text, capsule.attachments, this.settings.capsuleDir, capsule.id);
    const display = screen.getPrimaryDisplay();
    const origin = returnOrigin(display.workArea.width, display.workArea.height, this.geometry.barLength);
    await performDragOut(
      {
        hidePanel: () => {
          if (this.windows.panelOpen) this.windows.hidePanel();
        },
        writeClipboard: (text) => {
          if (text) clipboard.writeText(text);
        },
        delay: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        sendPaste: () => sendPasteShortcut(),
        fadeBubble: (ms) => this.windows.fadeBubble(ms),
        showPanel: () => this.windows.showPanel(),
        restoreView: () => {
          // The panel renderer keeps its expanded set and scroll position while hidden.
        },
        animateReturn: async () => {
          await this.animateReturn(session, origin.x, origin.y);
        },
        closeBubble: () => this.windows.closeBubble()
      },
      payload
    );
    this.clearDrag();
    this.broadcast();
  }

  private async animateReturn(session: DragSession, originX: number, originY: number): Promise<void> {
    const bubble = this.windows.bubbleWindow;
    if (!bubble || bubble.isDestroyed()) return;
    const startX = Math.round(originX - session.width / 2);
    const startY = Math.round(originY - session.height / 2);
    const endX = Math.round(session.targetX);
    const endY = Math.round(session.targetY);
    bubble.setPosition(startX, startY);
    const startedAt = Date.now();
    const duration = 400;
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (!this.windows.bubbleWindow || this.windows.bubbleWindow.isDestroyed()) {
          clearInterval(timer);
          resolve();
          return;
        }
        const t = Math.min(1, (Date.now() - startedAt) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const x = Math.round(startX + (endX - startX) * eased);
        const y = Math.round(startY + (endY - startY) * eased);
        bubble.setPosition(x, y);
        if (t >= 1) {
          clearInterval(timer);
          resolve();
        }
      }, 16);
    });
  }

  private async cancelDrag(): Promise<void> {
    if (!this.drag || this.drag.finished) return;
    this.drag.finished = true;
    const session = this.drag;
    await performDragOut(
      {
        hidePanel: () => undefined,
        writeClipboard: () => undefined,
        delay: async () => undefined,
        sendPaste: () => undefined,
        fadeBubble: (ms) => this.windows.fadeBubble(ms),
        showPanel: () => this.windows.showPanel(),
        restoreView: () => undefined,
        animateReturn: () => undefined,
        closeBubble: () => this.windows.closeBubble()
      },
      "",
      { cancelled: true }
    );
    this.clearDrag();
    this.broadcast();
  }

  private clearDrag(): void {
    if (this.drag?.timer) clearInterval(this.drag.timer);
    if (this.drag?.escapeRegistered) {
      try {
        globalShortcut.unregister("Escape");
      } catch {
        // ignore
      }
    }
    this.drag = null;
    this.windows.closeBubble();
  }

  private async startVoice(): Promise<{ ok: boolean; message?: string }> {
    const result = await this.voice.start();
    if (!result.ok) {
      this.voiceStatus = { status: "error", message: result.message };
      this.windows.showRecorder();
      this.broadcast();
      setTimeout(() => {
        this.windows.hideRecorder();
        this.voiceStatus = { status: "idle" };
        this.broadcast();
      }, 3200);
      return result;
    }
    this.voiceStatus = { status: "recording", startedAt: Date.now() };
    this.windows.showRecorder();
    this.broadcast();
    return result;
  }

  private async stopVoice(): Promise<void> {
    if (!this.voice.isActive) return;
    this.voiceStatus = { status: "recognizing" };
    this.broadcast();
    const text = await this.voice.stop();
    if (text) {
      const capsule = this.repo.createCapsule({ text, color: "orange", todo: true });
      this.voiceStatus = { status: "idle" };
      this.broadcast();
      this.windows.showPanel();
      this.windows.sendToPanel({ type: "focusCapsule", id: capsule.id, expand: true });
      setTimeout(() => this.windows.hideRecorder(), 900);
    } else {
      this.voiceStatus = { status: "error", message: "未能识别，请重试" };
      this.broadcast();
      setTimeout(() => {
        this.windows.hideRecorder();
        this.voiceStatus = { status: "idle" };
        this.broadcast();
      }, 1800);
    }
  }

  private async cancelVoice(): Promise<void> {
    this.voice.cancel();
    this.voiceStatus = { status: "idle" };
    this.windows.hideRecorder();
    this.broadcast();
  }

  private exportIcs(id: string): { ok: boolean; path?: string; error?: string } {
    const capsule = this.findCapsule(id);
    if (!capsule) return { ok: false, error: "胶囊不存在" };
    const dir = join(this.settings.capsuleDir, "exports");
    mkdirSync(dir, { recursive: true });
    const target = join(dir, capsule.id + ".ics");
    const ics = buildIcs({
      text: capsule.text,
      attachments: capsule.attachments.map((item) => joinCapsulePath(this.settings.capsuleDir, capsule.id, item.relPath)),
      start: capsule.reminderAt ?? Date.now() + 60 * 60 * 1000,
      uid: capsule.id + "@idea-pills-desktop"
    });
    writeFileSync(target, ics, "utf8");
    void shell.openPath(target);
    return { ok: true, path: target };
  }

  handleArgs(argv: string[]): void {
    if (argv.includes("--record")) {
      void this.startVoice();
      return;
    }
    if (argv.includes("--toggle")) this.togglePanel();
  }

  private async startPipeServer(): Promise<void> {
    const { createServer } = await import("node:net");
    const pipeName = "\\\\.\\pipe\\IdeaPillsDesktop";
    this.pipeServer = createServer((socket) => {
      let data = "";
      socket.setEncoding("utf8");
      socket.on("data", (chunk) => {
        data += chunk;
      });
      socket.on("end", () => {
        try {
          const parsed = JSON.parse(data) as { args?: string[] };
          this.handleArgs(parsed.args ?? []);
        } catch {
          // ignore malformed forwards
        }
      });
    });
    this.pipeServer.on("error", () => {
      this.pipeServer = null;
    });
    try {
      this.pipeServer.listen(pipeName);
    } catch {
      this.pipeServer = null;
    }
  }

  dispose(): void {
    for (const timer of this.reminderTimers.values()) clearTimeout(timer);
    this.reminderTimers.clear();
    if (this.hotkeyTimer) clearInterval(this.hotkeyTimer);
    if (this.clickTimer) clearTimeout(this.clickTimer);
    this.stopOutsideWatcher();
    this.clearDrag();
    this.voice.cancel();
    this.tray?.destroy();
    this.pipeServer?.close();
    this.repo.close();
    this.windows.destroy();
  }
}
