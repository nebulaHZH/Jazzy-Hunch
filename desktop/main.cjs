"use strict";

const path = require("node:path");
const { app, BrowserWindow, Menu, dialog, session, shell } = require("electron");
const { startLocalServer, DEFAULT_TARGET_URL } = require("./local-server.cjs");

let mainWindow = null;
let localServer = null;

function isLocalOrigin(originUrl) {
  if (!originUrl || !localServer) return false;
  try {
    return new URL(originUrl).origin === new URL(localServer.url).origin;
  } catch {
    return false;
  }
}

function buildMenu() {
  const template = [
    {
      label: "小灵",
      submenu: [
        {
          label: "刷新页面",
          accelerator: "CmdOrCtrl+R",
          click: () => mainWindow?.reload(),
        },
        {
          label: "强制刷新",
          accelerator: "CmdOrCtrl+Shift+R",
          click: () => mainWindow?.webContents.reloadIgnoringCache(),
        },
        { type: "separator" },
        {
          label: "查看当前后端地址",
          click: () => {
            if (!localServer) return;
            dialog.showMessageBox(mainWindow, {
              type: "info",
              title: "后端连接信息",
              message: `当前转发后端：${localServer.targetUrl}`,
              detail:
                "如需切换为本地后端，可在启动前设置环境变量 JAZZY_SERVER_URL（例如 http://127.0.0.1:8000）。\n\n提示：Electron 内置 Chromium 默认不含 Google 语音识别密钥；若想立刻直接开口说话，请运行 desktop/start-edge-app.bat（Edge 独立桌面窗口模式）。",
            });
          },
        },
        {
          label: "开发者工具",
          accelerator: "F12",
          click: () => mainWindow?.webContents.toggleDevTools(),
        },
        { type: "separator" },
        { label: "退出", role: "quit" },
      ],
    },
    {
      label: "视图",
      submenu: [
        { label: "放大", role: "zoomIn" },
        { label: "缩小", role: "zoomOut" },
        { label: "重置缩放", role: "resetZoom" },
        { type: "separator" },
        { label: "全屏", role: "togglefullscreen" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createMainWindow() {
  const targetUrl = (process.env.JAZZY_SERVER_URL || DEFAULT_TARGET_URL).replace(/\/+$/, "");
  localServer = await startLocalServer({
    distDir: path.resolve(__dirname, "..", "frontend", "dist"),
    targetUrl,
  });

  // 允许本地 127.0.0.1 源申请并查询麦克风权限
  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    return permission === "media" && isLocalOrigin(requestingOrigin);
  });
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents.getURL();
    if (permission === "media" && isLocalOrigin(url)) {
      callback(true);
      return;
    }
    callback(false);
  });

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#faf8f4",
    title: "Jazzy-Hunch · 小灵陪伴手账",
    icon: path.join(__dirname, "icon.ico"),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  buildMenu();
  await mainWindow.loadURL(localServer.url);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  if (process.platform === "win32") {
    app.setAppUserModelId("com.jazzyhunch.desktop");
  }
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    try {
      await createMainWindow();
    } catch (err) {
      dialog.showErrorBox(
        "启动失败",
        `未能启动小灵桌面端：${err instanceof Error ? err.message : String(err)}`,
      );
      app.quit();
    }
  });

  app.on("before-quit", () => {
    if (localServer) {
      const srv = localServer;
      localServer = null;
      void srv.close();
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}
