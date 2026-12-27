import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DEFAULT_DIST_DIR = path.resolve(__dirname, "..", ".preview_dist");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".ico": "image/x-icon",
  ".bcmap": "application/octet-stream",
  ".pfb": "application/octet-stream",
  ".traineddata": "application/octet-stream",
  ".gz": "application/gzip",
};

/**
 * Inicia un servidor HTTP estático local para servir el bundle de demo (.preview_dist)
 * dentro del mismo proceso Node que ejecuta Playwright.
 */
export async function startStaticServer({
  distDir = DEFAULT_DIST_DIR,
  host = "127.0.0.1",
  port = 4277,
} = {}) {
  const absDist = path.resolve(distDir);
  if (!fs.existsSync(path.join(absDist, "index.html"))) {
    throw new Error(
      `No existe index.html en ${absDist}. Ejecuta primero: node scripts/build_demo_preview.mjs`
    );
  }

  const server = http.createServer((req, res) => {
    try {
      const reqUrl = new URL(req.url || "/", `http://${host}`);
      const rawPath = decodeURIComponent(reqUrl.pathname);

      // Evitar path traversal
      let targetPath = path.join(absDist, rawPath === "/" ? "index.html" : rawPath);
      if (!targetPath.startsWith(absDist)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }

      if (fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory()) {
        targetPath = path.join(targetPath, "index.html");
      }

      if (!fs.existsSync(targetPath)) {
        // Fallback SPA solo si no parece archivo estático con extensión conocida
        if (path.extname(rawPath) && rawPath !== "/sw.js") {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        targetPath = path.join(absDist, "index.html");
      }

      const ext = path.extname(targetPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";

      res.setHeader("Content-Type", contentType);
      // Coincidir con cabeceras de producción / Vite preview para Workers / WASM
      res.setHeader("Cache-Control", rawPath === "/sw.js" ? "no-cache" : "public, max-age=3600");
      res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
      res.setHeader("Cross-Origin-Embedder-Policy", "credentialless");

      if (req.method === "HEAD") {
        res.writeHead(200);
        res.end();
        return;
      }

      res.writeHead(200);
      fs.createReadStream(targetPath).pipe(res);
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  });

  await new Promise((resolve, reject) => {
    const onError = (err) => {
      if (err.code === "EADDRINUSE" && port !== 0) {
        server.off("error", onError);
        server.listen(0, host, resolve);
      } else {
        reject(err);
      }
    };
    server.once("error", onError);
    server.listen(port, host, () => {
      server.off("error", onError);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  const baseUrl = `http://${host}:${actualPort}`;

  return {
    baseUrl,
    port: actualPort,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
