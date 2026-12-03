import { BrowserWindow, nativeImage, screen, type Display } from "electron";
import { join } from "node:path";
import type { Geometry } from "../core/geometry";
import { APP_ICON_DATA_URL } from "./app-icon";
import type { Settings } from "../core/types";
import type { MainEvent, Snapshot } from "../shared/ipc";
import { placeWindowBehind } from "./win32";

export interface WindowManagerOptions {
  getGeometry: () => Geometry;
  getSettings: () => Settings;
  getSnapshot: () => Snapshot;
  onPanelBlur: () => void;
  onPanelShown: () => void;
  onPanelHidden: () => void;
  onSettingsClosed: () => void;
}

export class WindowManager {
  panel: BrowserWindow | null = null;
  scrim: BrowserWindow | null = null;
  hotzone: BrowserWindow | null = null;
  bubbleWindow: BrowserWindow | null = null;
  recorderWindow: BrowserWindow | null = null;
  settingsWindow: BrowserWindow | null = null;
  panelOpen = false;
  private suppressBlurUntil = 0;
  private hideTimer: NodeJS.Timeout | null = null;
  private readonly preloadPath = join(__dirname, "../preload/index.js");
  private readonly rendererFile = join(__dirname, "../renderer/index.html");
  private readonly devUrl = process.env.ELECTRON_RENDERER_URL;

  constructor(private readonly options: WindowManagerOptions) {}

  primaryDisplay(): Display {
    return screen.getPrimaryDisplay();
  }

  private load(win: BrowserWindow, route: string): void {
    if (this.devUrl) {
      void win.loadURL(this.devUrl + "#/" + route);
    } else {
      void win.loadFile(this.rendererFile, { hash: "/" + route });
    }
  }

  private webPreferences() {
    return {
      preload: this.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    } as const;
  }

  createBaseWindows(): void {
    const display = this.primaryDisplay();
    const appIcon = nativeImage.createFromDataURL(APP_ICON_DATA_URL);
    const geometry = this.options.getGeometry();
    const work = display.workArea;

    this.scrim = new BrowserWindow({
      icon: nativeImage.createFromDataURL(APP_ICON_DATA_URL),
      x: work.x,
      y: work.y,
      width: work.width,
      height: work.height,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      show: false,
      skipTaskbar: true,
      focusable: false,
      resizable: false,
      movable: false,
      hasShadow: false,
      webPreferences: this.webPreferences()
    });
    this.scrim.setIgnoreMouseEvents(true, { forward: true });
    this.scrim.setAlwaysOnTop(true, "screen-saver");
    this.load(this.scrim, "scrim");

    this.panel = new BrowserWindow({
      icon: nativeImage.createFromDataURL(APP_ICON_DATA_URL),
      x: work.x + work.width - geometry.panelWidth,
      y: work.y,
      width: geometry.panelWidth,
      height: work.height,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      show: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      hasShadow: false,
      webPreferences: this.webPreferences()
    });
    this.panel.setAlwaysOnTop(true, "screen-saver");
    this.panel.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    this.panel.on("blur", () => this.handlePanelBlur());
    this.panel.on("closed", () => {
      this.panel = null;
    });
    this.load(this.panel, "panel");

    this.hotzone = new BrowserWindow({
      icon: nativeImage.createFromDataURL(APP_ICON_DATA_URL),
      x: work.x + work.width - geometry.hotzoneWidth,
      y: work.y,
      width: geometry.hotzoneWidth,
      height: geometry.hotzoneHeight,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      show: true,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      resizable: false,
      movable: false,
      hasShadow: false,
      webPreferences: this.webPreferences()
    });
    this.hotzone.setAlwaysOnTop(true, "screen-saver");
    this.load(this.hotzone, "hotzone");
    this.hotzone.once("ready-to-show", () => this.hotzone?.moveTop());
  }

  private handlePanelBlur(): void {
    if (!this.panelOpen || Date.now() < this.suppressBlurUntil) return;
    this.options.onPanelBlur();
  }

  suppressBlur(ms = 800): void {
    this.suppressBlurUntil = Date.now() + ms;
  }

  applyGeometry(): void {
    const display = this.primaryDisplay();
    const geometry = this.options.getGeometry();
    const work = display.workArea;
    if (this.panel && !this.panel.isDestroyed()) {
      this.panel.setBounds({ x: work.x + work.width - geometry.panelWidth, y: work.y, width: geometry.panelWidth, height: work.height });
    }
    if (this.scrim && !this.scrim.isDestroyed()) {
      this.scrim.setBounds({ x: work.x, y: work.y, width: work.width, height: work.height });
    }
    if (this.hotzone && !this.hotzone.isDestroyed()) {
      this.hotzone.setBounds({
        x: work.x + work.width - geometry.hotzoneWidth,
        y: work.y,
        width: geometry.hotzoneWidth,
        height: geometry.hotzoneHeight
      });
    }
  }

  showPanel(): void {
    if (!this.panel || !this.scrim) return;
    this.hotzone?.hide();
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    this.suppressBlur(350);
    this.scrim.showInactive();
    this.panel.setBounds({ ...this.panel.getBounds(), height: this.primaryDisplay().workArea.height });
    this.panel.show();
    this.panel.focus();
    this.panel.webContents.send("app:event", { type: "panel", open: true } satisfies MainEvent);
    this.scrim.webContents.send("app:event", { type: "panel", open: true } satisfies MainEvent);
    this.panelOpen = true;
    placeWindowBehind(this.scrim, this.panel);
    this.options.onPanelShown();
  }

  hidePanel(immediate = false): void {
    if (!this.panel || !this.scrim || !this.panelOpen) return;
    this.panelOldState();
    this.panelOpen = false;
    this.panel.webContents.send("app:event", { type: "panel", open: false } satisfies MainEvent);
    this.scrim.webContents.send("app:event", { type: "panel", open: false } satisfies MainEvent);
    const finish = () => {
      if (this.panel && !this.panel.isDestroyed()) this.panel.hide();
      if (this.scrim && !this.scrim.isDestroyed()) this.scrim.hide();
      if (this.hotzone && !this.hotzone.isDestroyed()) this.hotzone.showInactive();
      this.options.onPanelHidden();
    };
    if (immediate) {
      finish();
      return;
    }
    this.hideTimer = setTimeout(finish, 300);
  }

  private panelOldState(): void {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  togglePanel(): void {
    if (this.panelOpen) this.hidePanel();
    else this.showPanel();
  }

  assertZOrder(): void {
    if (this.scrim && this.panel) placeWindowBehind(this.scrim, this.panel);
    if (this.bubbleWindow && this.panel) placeWindowBehind(this.panel, this.bubbleWindow);
  }

  sendToPanel(event: MainEvent): void {
    if (this.panel && !this.panel.isDestroyed()) this.panel.webContents.send("app:event", event);
  }

  sendToAll(event: MainEvent): void {
    for (const win of [this.panel, this.settingsWindow, this.scrim, this.bubbleWindow, this.recorderWindow]) {
      if (win && !win.isDestroyed()) win.webContents.send("app:event", event);
    }
  }

  broadcast(snapshot: Snapshot): void {
    for (const win of [this.panel, this.settingsWindow, this.scrim, this.bubbleWindow, this.recorderWindow]) {
      if (win && !win.isDestroyed()) win.webContents.send("state:snapshot", snapshot);
    }
  }

  openSettings(): void {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.show();
      this.settingsWindow.focus();
      return;
    }
    this.suppressBlur(500);
    if (this.panelOpen) this.hidePanel(true);
    this.settingsWindow = new BrowserWindow({
      icon: nativeImage.createFromDataURL(APP_ICON_DATA_URL),
      width: 480,
      height: 560,
      resizable: false,
      minimizable: false,
      maximizable: false,
      show: false,
      title: "设置 · Idea-Pills-Desktop",
      backgroundColor: "#1e1e1e",
      autoHideMenuBar: true,
      webPreferences: this.webPreferences()
    });
    this.settingsWindow.setMenuBarVisibility(false);
    this.settingsWindow.on("closed", () => {
      this.settingsWindow = null;
      this.options.onSettingsClosed();
    });
    this.load(this.settingsWindow, "settings");
    this.settingsWindow.once("ready-to-show", () => {
      this.settingsWindow?.show();
      this.settingsWindow?.focus();
    });
  }

  showBubble(payload: { id: string; text: string; color: string; width: number; height: number }, x: number, y: number): void {
    if (this.bubbleWindow && !this.bubbleWindow.isDestroyed()) {
      this.bubbleWindow.close();
      this.bubbleWindow = null;
    }
    this.bubbleWindow = new BrowserWindow({
      icon: nativeImage.createFromDataURL(APP_ICON_DATA_URL),
      x: Math.round(x),
      y: Math.round(y),
      width: Math.max(40, Math.round(payload.width)),
      height: Math.max(24, Math.round(payload.height)),
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      show: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      resizable: false,
      movable: false,
      hasShadow: false,
      webPreferences: this.webPreferences()
    });
    this.bubbleWindow.setIgnoreMouseEvents(true, { forward: true });
    this.bubbleWindow.setAlwaysOnTop(true, "screen-saver");
    this.load(this.bubbleWindow, "bubble");
    this.bubbleWindow.once("ready-to-show", () => {
      this.bubbleWindow?.showInactive();
      if (this.bubbleWindow) this.bubbleWindow.webContents.send("state:snapshot", this.options.getSnapshot());
    });
  }

  moveBubble(x: number, y: number): void {
    if (!this.bubbleWindow || this.bubbleWindow.isDestroyed()) return;
    const bounds = this.bubbleWindow.getBounds();
    this.bubbleWindow.setPosition(Math.round(x - bounds.width / 2), Math.round(y - bounds.height / 2));
  }

  async fadeBubble(ms: number): Promise<void> {
    if (!this.bubbleWindow || this.bubbleWindow.isDestroyed()) return;
    this.bubbleWindow.webContents.send("app:event", { type: "bubbleFade" } satisfies MainEvent);
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  closeBubble(): void {
    if (this.bubbleWindow && !this.bubbleWindow.isDestroyed()) this.bubbleWindow.close();
    this.bubbleWindow = null;
  }

  showRecorder(): void {
    if (this.recorderWindow && !this.recorderWindow.isDestroyed()) {
      this.recorderWindow.showInactive();
      return;
    }
    const display = this.primaryDisplay();
    const work = display.workArea;
    const geometry = this.options.getGeometry();
    const width = Math.round(260 * geometry.scale);
    const height = Math.round(44 * geometry.scale);
    this.recorderWindow = new BrowserWindow({
      icon: nativeImage.createFromDataURL(APP_ICON_DATA_URL),
      x: work.x + work.width - width - 24,
      y: work.y + work.height - height - 24,
      width,
      height,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      show: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      resizable: false,
      movable: false,
      hasShadow: false,
      webPreferences: this.webPreferences()
    });
    this.recorderWindow.setAlwaysOnTop(true, "screen-saver");
    this.load(this.recorderWindow, "recorder");
    this.recorderWindow.once("ready-to-show", () => this.recorderWindow?.showInactive());
    this.recorderWindow.on("closed", () => {
      this.recorderWindow = null;
    });
  }

  hideRecorder(): void {
    if (this.recorderWindow && !this.recorderWindow.isDestroyed()) this.recorderWindow.close();
    this.recorderWindow = null;
  }

  destroy(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    for (const win of [this.bubbleWindow, this.recorderWindow, this.settingsWindow, this.scrim, this.panel, this.hotzone]) {
      if (win && !win.isDestroyed()) win.destroy();
    }
  }
}