import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(BASE_DIR, "..", "..");
const OUT_DIR = path.join(BASE_DIR, ".preview_dist");
const OUT_DIR_REL = path.relative(REPO_ROOT, OUT_DIR).replace(/\\/g, "/");

const env = {
  ...process.env,
  VITE_FIREBASE_API_KEY: "",
  VITE_FIREBASE_AUTH_DOMAIN: "",
  VITE_FIREBASE_PROJECT_ID: "",
  VITE_FIREBASE_STORAGE_BUCKET: "",
  VITE_FIREBASE_MESSAGING_SENDER_ID: "",
  VITE_FIREBASE_APP_ID: "",
  VITE_REVENUECAT_WEB_API_KEY: "",
  VITE_REVENUECAT_WEB_OFFERING_ID: "",
  VITE_FORCE_PAYWALL_PREVIEW: "false",
};

console.log("[build_demo_preview] Sincronizando assets...");
const syncRes = spawnSync("node", ["scripts/sync-assets.mjs"], {
  cwd: REPO_ROOT,
  env,
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (syncRes.status !== 0) {
  throw new Error(`sync-assets.mjs falló con código ${syncRes.status}`);
}

console.log(`[build_demo_preview] Compilando bundle demo limpio en ${OUT_DIR_REL}...`);
const buildRes = spawnSync(
  "npx",
  ["vite", "build", "--mode", "web", "--outDir", OUT_DIR_REL, "--emptyOutDir"],
  {
    cwd: REPO_ROOT,
    env,
    stdio: "inherit",
    shell: process.platform === "win32",
  }
);
if (buildRes.status !== 0) {
  throw new Error(`vite build falló con código ${buildRes.status}`);
}

const indexPath = path.join(OUT_DIR, "index.html");
if (!fs.existsSync(indexPath)) {
  throw new Error(`No se encontró ${indexPath} tras la compilación`);
}

const assetsDir = path.join(OUT_DIR, "assets");
const jsFiles = fs
  .readdirSync(assetsDir)
  .filter((f) => /^index-.*\.js$/.test(f));

if (jsFiles.length === 0) {
  throw new Error("No se encontró bundle index-*.js en .preview_dist/assets");
}

for (const file of jsFiles) {
  const content = fs.readFileSync(path.join(assetsDir, file), "utf-8");
  if (content.includes("firebaseapp.com")) {
    throw new Error(
      `ABORT: ${file} contiene 'firebaseapp.com'. Las variables VITE_FIREBASE_* no se sobrescribieron correctamente.`
    );
  }
  if (/rcb_[a-zA-Z0-9_]+/.test(content)) {
    throw new Error(
      `ABORT: ${file} contiene una clave RevenueCat Web (rcb_*). Revisa VITE_REVENUECAT_WEB_API_KEY.`
    );
  }
}

console.log("[build_demo_preview] OK: bundle demo limpio (sin Firebase ni RevenueCat).");
