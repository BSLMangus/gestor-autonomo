import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SANDBOX_KEY_PREFIX = "rcb_sb_";
const SANDBOX_KEY_PATTERN = /rcb_sb_[A-Za-z0-9_-]{6,}/;
const ENV_FILES = [
  ".env",
  ".env.local",
  ".env.web",
  ".env.web.local",
  ".env.production",
  ".env.production.local",
];

export function detectSandboxKeyInText(text) {
  return typeof text === "string" && SANDBOX_KEY_PATTERN.test(text);
}

export function extractWebApiKeyFromEnvText(text) {
  if (typeof text !== "string") return "";
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (!line.startsWith("VITE_REVENUECAT_WEB_API_KEY=")) continue;
    const rawValue = line.slice("VITE_REVENUECAT_WEB_API_KEY=".length).trim();
    return rawValue.replace(/^["']|["']$/g, "").trim();
  }
  return "";
}

export function findSandboxFindings({
  rootDir = process.cwd(),
  env = process.env,
  checkDist = false,
} = {}) {
  const findings = [];

  const hasExplicitEnvOverride = Object.prototype.hasOwnProperty.call(
    env,
    "VITE_REVENUECAT_WEB_API_KEY"
  );
  const envKey = (env.VITE_REVENUECAT_WEB_API_KEY ?? "").trim();
  if (envKey.startsWith(SANDBOX_KEY_PREFIX)) {
    findings.push("process.env.VITE_REVENUECAT_WEB_API_KEY contiene una clave Sandbox (rcb_sb_...).");
  }

  // Vite prioriza process.env sobre .env*. Solo inspeccionamos archivos .env cuando no existe
  // un override explícito no-sandbox (p. ej. " " para despliegue abierto o rcb_live_...).
  if (!(hasExplicitEnvOverride && !envKey.startsWith(SANDBOX_KEY_PREFIX))) {
    for (const fileName of ENV_FILES) {
      const filePath = path.join(rootDir, fileName);
      if (!fs.existsSync(filePath)) continue;
      const content = fs.readFileSync(filePath, "utf8");
      const fileKey = extractWebApiKeyFromEnvText(content);
      if (fileKey.startsWith(SANDBOX_KEY_PREFIX)) {
        findings.push(`${fileName} define VITE_REVENUECAT_WEB_API_KEY con una clave Sandbox (rcb_sb_...).`);
      }
    }
  }

  if (checkDist) {
    const distDir = path.join(rootDir, "dist");
    if (fs.existsSync(distDir)) {
      for (const entry of fs.readdirSync(distDir, { withFileTypes: true })) {
        if (!entry.isFile() || !/\.(m?js|cjs)$/i.test(entry.name)) continue;
        const filePath = path.join(distDir, entry.name);
        const content = fs.readFileSync(filePath, "utf8");
        if (detectSandboxKeyInText(content)) {
          findings.push(`dist/${entry.name} contiene una referencia a clave Sandbox (rcb_sb_).`);
        }
      }
    }
    const assetsDir = path.join(distDir, "assets");
    if (fs.existsSync(assetsDir)) {
      for (const entry of fs.readdirSync(assetsDir, { withFileTypes: true })) {
        if (!entry.isFile() || !/\.(m?js|cjs)$/i.test(entry.name)) continue;
        const assetPath = path.join(assetsDir, entry.name);
        const content = fs.readFileSync(assetPath, "utf8");
        if (detectSandboxKeyInText(content)) {
          findings.push(`dist/assets/${entry.name} contiene una referencia a clave Sandbox (rcb_sb_).`);
        }
      }
    }
  }

  return findings;
}

function runCli() {
  if (process.env.ALLOW_SANDBOX_DEPLOY === "true") {
    console.warn(
      "[billing-guard] ALLOW_SANDBOX_DEPLOY=true detectado: omitiendo bloqueo de clave Sandbox (rcb_sb_)."
    );
    return;
  }

  const checkDist = process.argv.includes("--check-dist");
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(scriptDir, "..");
  const findings = findSandboxFindings({ rootDir, env: process.env, checkDist });

  if (findings.length > 0) {
    console.error("");
    console.error("======================================================================");
    console.error("[billing-guard] DESPLIEGUE BLOQUEADO: clave SANDBOX de RevenueCat");
    console.error("Se ha detectado una clave de pruebas (`rcb_sb_...`) en este entorno:");
    for (const item of findings) {
      console.error(`  - ${item}`);
    }
    console.error("Sustituye VITE_REVENUECAT_WEB_API_KEY por la clave de producción (`rcb_...`)");
    console.error("antes de ejecutar `npm run deploy:web` o `wrangler deploy`.");
    console.error("======================================================================");
    console.error("");
    process.exit(1);
  }
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  runCli();
}
