"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { startLocalServer, DEFAULT_TARGET_URL } = require("./local-server.cjs");

function findEdgeExecutable() {
  const candidates = [
    path.join(process.env["PROGRAMFILES(X86)"] || "", "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(process.env.PROGRAMFILES || "", "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(process.env.LOCALAPPDATA || "", "Microsoft", "Edge", "Application", "msedge.exe"),
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

async function main() {
  const edgePath = findEdgeExecutable();
  if (!edgePath) {
    console.error("未找到 Microsoft Edge（msedge.exe），请改用 npm start 启动 Electron 桌面端。");
    process.exit(1);
  }

  const targetUrl = (process.env.JAZZY_SERVER_URL || DEFAULT_TARGET_URL).replace(/\/+$/, "");
  const srv = await startLocalServer({
    distDir: path.resolve(__dirname, "..", "frontend", "dist"),
    targetUrl,
  });

  const profileDir = path.join(
    process.env.LOCALAPPDATA || os.tmpdir(),
    "JazzyHunchDesktop",
    "edge-profile",
  );
  fs.mkdirSync(profileDir, { recursive: true });

  console.log(`[Jazzy-Hunch] 本地安全窗口地址: ${srv.url}`);
  console.log(`[Jazzy-Hunch] 后端代理目标: ${srv.targetUrl}`);
  console.log("[Jazzy-Hunch] 关闭桌面窗口后本进程会自动退出。");

  const child = spawn(
    edgePath,
    [
      `--app=${srv.url}`,
      `--user-data-dir=${profileDir}`,
      "--window-size=1440,900",
      "--no-first-run",
      "--disable-features=msEdgeSidebarV2",
    ],
    { stdio: "ignore" },
  );

  const shutdown = async () => {
    await srv.close();
    process.exit(0);
  };

  child.on("exit", () => {
    void shutdown();
  });
  child.on("error", (err) => {
    console.error("启动 Edge 桌面窗口失败：", err.message);
    void shutdown();
  });
  process.on("SIGINT", () => {
    child.kill();
    void shutdown();
  });
}

main().catch((err) => {
  console.error("启动失败：", err);
  process.exit(1);
});
