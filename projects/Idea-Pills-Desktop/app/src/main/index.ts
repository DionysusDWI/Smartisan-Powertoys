import { app, session } from "electron";
import { join } from "node:path";
import { connect } from "node:net";
import { AppController } from "./controller";

app.setName("IdeaPillsDesktop");
app.setAppUserModelId("com.ideapills.desktop");
// The design is authored at 100% Windows scaling; keep DIP equal to physical pixels.
app.commandLine.appendSwitch("force-device-scale-factor", "1");

const userDataDir = join(app.getPath("appData"), "IdeaPillsDesktop");
app.setPath("userData", userDataDir);

const forwardedArgs = process.argv.filter((arg) => arg.startsWith("--"));
const PIPE_NAME = String.raw`\\.\pipe\IdeaPillsDesktop`;

function forwardArgs(args: string[]): Promise<void> {
  return new Promise((resolve) => {
    let attempts = 0;
    const tryConnect = () => {
      const socket = connect(PIPE_NAME);
      socket.on("connect", () => {
        socket.end(JSON.stringify({ args }));
        resolve();
      });
      socket.on("error", () => {
        socket.destroy();
        attempts += 1;
        if (attempts < 20) setTimeout(tryConnect, 75);
        else resolve();
      });
    };
    tryConnect();
  });
}

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  void forwardArgs(forwardedArgs).finally(() => app.exit(0));
} else {
  let controller: AppController | null = null;

  // Forwarding goes through the named pipe; handling second-instance as well
  // would toggle twice for every forwarded argument.
  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(permission === "media");
    });
    controller = new AppController(userDataDir);
    await controller.init();
    if (controller && forwardedArgs.length > 0) controller.handleArgs(forwardedArgs);
  });

  // The app lives in the tray; closing windows must not quit it.
  app.on("window-all-closed", () => undefined);

  app.on("before-quit", () => {
    controller?.dispose();
  });
}
