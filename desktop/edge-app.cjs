"use strict";

const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { startLocalServer, DEFAULT_PORT, DEFAULT_TARGET_URL } = require("./local-server.cjs");

function findEdgeExecutable() {
  const candidates = [
    path.join(process.env["PROGRAMFILES(X86)"] || "", "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(process.env.PROGRAMFILES || "", "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(process.env.LOCALAPPDATA || "", "Microsoft", "Edge", "Application", "msedge.exe"),
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function checkExistingServer(port) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: "127.0.0.1", port, path: "/__jazzy_health", timeout: 800 },
      (res) => {
        let raw = "";
        res.on("data", (c) => {
          raw += c;
        });
        res.on("end", () => {
          try {
            const data = JSON.parse(raw);
            resolve(Boolean(data && data.ok && data.app === "jazzy-hunch-desktop"));
          } catch {
            resolve(false);
          }
        });
      },
    );
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
  });
}

function openEdgeWindow(edgePath, url) {
  const profileDir = path.join(
    process.env.LOCALAPPDATA || os.tmpdir(),
    "JazzyHunchDesktop",
    "edge-profile",
  );
  fs.mkdirSync(profileDir, { recursive: true });

  return spawn(
    edgePath,
    [
      `--app=${url}`,
      `--user-data-dir=${profileDir}`,
      "--window-size=1440,900",
      "--no-first-run",
      "--disable-features=msEdgeSidebarV2",
    ],
    { stdio: "ignore", detached: false },
  );
}

async function main() {
  const edgePath = findEdgeExecutable();
  if (!edgePath) {
    console.error("未找到 Microsoft Edge（msedge.exe），请改用 npm start 启动 Electron 桌面端。");
    process.exit(1);
  }

  const preferredPort = Number(process.env.JAZZY_DESKTOP_PORT ?? DEFAULT_PORT);
  const reused = await checkExistingServer(preferredPort);

  if (reused) {
    const url = `http://127.0.0.1:${preferredPort}`;
    console.log(`[Jazzy-Hunch] 复用已运行的本地安全代理: ${url}`);
    const child = openEdgeWindow(edgePath, url);
    child.unref();
    return;
  }

  const targetUrl = (process.env.JAZZY_SERVER_URL || DEFAULT_TARGET_URL).replace(/\/+$/, "");
  const srv = await startLocalServer({
    distDir: path.resolve(__dirname, "..", "frontend", "dist"),
    targetUrl,
    port: preferredPort,
  });

  console.log(`[Jazzy-Hunch] 本地安全窗口地址: ${srv.url}`);
  console.log(`[Jazzy-Hunch] 后端代理目标: ${srv.targetUrl}`);

  const startedAt = Date.now();
  const child = openEdgeWindow(edgePath, srv.url);

  const shutdown = async () => {
    await srv.close();
    process.exit(0);
  };

  child.on("exit", () => {
    const livedMs = Date.now() - startedAt;
    // Edge 在 Windows 上若转交给已有进程会秒退，此时不能关掉本地代理，否则页面会报拒绝连接
    if (livedMs >= 8000) {
      void shutdown();
    } else {
      console.log("[Jazzy-Hunch] Edge 已转交窗口进程，保持本地安全代理常驻运行。");
    }
  });
  child.on("error", (err) => {
    console.error("启动 Edge 桌面窗口失败：", err.message);
    void shutdown();
  });
  process.on("SIGINT", () => {
    void shutdown();
  });
}

main().catch((err) => {
  console.error("启动失败：", err);
  process.exit(1);
});
