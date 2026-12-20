"use strict";

const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");

const DEFAULT_TARGET_URL = "http://103.236.92.32:5433";
const DEFAULT_PORT = 17890;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};

function isProxyPath(pathname) {
  return (
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname === "/talk" ||
    pathname.startsWith("/talk/")
  );
}

function sendJsonError(res, statusCode, message) {
  if (res.headersSent) {
    res.end();
    return;
  }
  const body = JSON.stringify({ detail: message });
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function proxyRequest(req, res, targetUrl) {
  const upstream = new URL(req.url, targetUrl);
  const client = upstream.protocol === "https:" ? https : http;
  const headers = { ...req.headers, host: upstream.host };
  // 去掉 Accept-Encoding 防止压缩缓冲延迟 SSE / 音频流
  delete headers["accept-encoding"];

  const proxyReq = client.request(
    {
      protocol: upstream.protocol,
      hostname: upstream.hostname,
      port: upstream.port || (upstream.protocol === "https:" ? 443 : 80),
      method: req.method,
      path: `${upstream.pathname}${upstream.search}`,
      headers,
    },
    (proxyRes) => {
      const respHeaders = { ...proxyRes.headers };
      delete respHeaders["transfer-encoding"];
      res.writeHead(proxyRes.statusCode || 502, respHeaders);
      proxyRes.pipe(res);
    },
  );

  proxyReq.on("error", (err) => {
    sendJsonError(res, 502, `连接后端失败（${targetUrl}）：${err.message}`);
  });

  res.on("close", () => {
    if (!proxyReq.destroyed && !res.writableEnded) {
      proxyReq.destroy();
    }
  });

  req.pipe(proxyReq);
}

function serveStatic(req, res, distDir, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    sendJsonError(res, 400, "非法路径编码");
    return;
  }

  const rootResolved = path.resolve(distDir);
  const relPath = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  let filePath = path.resolve(rootResolved, relPath);

  if (filePath !== rootResolved && !filePath.startsWith(rootResolved + path.sep)) {
    sendJsonError(res, 403, "禁止访问目录外文件");
    return;
  }

  const existsAsFile = fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  if (!existsAsFile) {
    // 非静态资源扩展名回退 SPA index.html
    if (path.extname(filePath)) {
      sendJsonError(res, 404, `文件不存在：${pathname}`);
      return;
    }
    filePath = path.join(rootResolved, "index.html");
    if (!fs.existsSync(filePath)) {
      sendJsonError(res, 500, "未找到 frontend/dist/index.html，请先执行 frontend 构建");
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const cacheControl = ext === ".html" ? "no-cache" : "public, max-age=3600";
  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": cacheControl,
  });

  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on("error", (err) => {
    sendJsonError(res, 500, `读取静态文件失败：${err.message}`);
  });
  stream.pipe(res);
}

function listenOnPort(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener("error", onError);
      resolve(server.address().port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });
}

async function startLocalServer(options = {}) {
  const distDir = options.distDir || path.resolve(__dirname, "..", "frontend", "dist");
  const targetUrl = (
    options.targetUrl ||
    process.env.JAZZY_SERVER_URL ||
    DEFAULT_TARGET_URL
  ).replace(/\/+$/, "");
  const preferredPort = Number(options.port ?? process.env.JAZZY_DESKTOP_PORT ?? DEFAULT_PORT);

  const server = http.createServer((req, res) => {
    const rawUrl = req.url || "/";
    const qIdx = rawUrl.indexOf("?");
    const pathname = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;

    if (pathname === "/__jazzy_health") {
      const body = JSON.stringify({ ok: true, app: "jazzy-hunch-desktop", targetUrl });
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
        "Cache-Control": "no-store",
      });
      res.end(body);
      return;
    }

    if (isProxyPath(pathname)) {
      proxyRequest(req, res, targetUrl);
      return;
    }
    serveStatic(req, res, distDir, pathname);
  });

  let actualPort;
  try {
    actualPort = await listenOnPort(server, preferredPort);
  } catch (err) {
    if (err && err.code === "EADDRINUSE" && preferredPort !== 0) {
      actualPort = await listenOnPort(server, 0);
    } else {
      throw err;
    }
  }

  return {
    server,
    port: actualPort,
    targetUrl,
    url: `http://127.0.0.1:${actualPort}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}

module.exports = { startLocalServer, DEFAULT_TARGET_URL, DEFAULT_PORT };
