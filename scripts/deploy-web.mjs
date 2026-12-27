import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROD_ENV_FILE = ".env.production.local";

export function parseViteEnvText(text) {
  const result = {};
  if (typeof text !== "string") return result;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    if (!key.startsWith("VITE_")) continue;

    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1).trim();
    }
    result[key] = value;
  }

  return result;
}

export function buildDeployEnv({
  rootDir = process.cwd(),
  baseEnv = process.env,
} = {}) {
  const childEnv = { ...baseEnv };
  const envFilePath = path.join(rootDir, PROD_ENV_FILE);

  if (fs.existsSync(envFilePath)) {
    const parsed = parseViteEnvText(fs.readFileSync(envFilePath, "utf8"));
    for (const [key, value] of Object.entries(parsed)) {
      if (!Object.prototype.hasOwnProperty.call(baseEnv, key)) {
        childEnv[key] = value;
      }
    }
  }

  if (!Object.prototype.hasOwnProperty.call(baseEnv, "PRODUCTION_DEPLOY")) {
    childEnv.PRODUCTION_DEPLOY = "true";
  }

  return childEnv;
}

function runStep(command, args, { cwd, env, shell = false }) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio: "inherit",
    shell,
  });

  if (result.error) {
    console.error(`[deploy-web] Error ejecutando ${command} ${args.join(" ")}:`, result.error);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function runCli() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(scriptDir, "..");
  const env = buildDeployEnv({ rootDir, baseEnv: process.env });
  const isWindows = process.platform === "win32";
  const npmCmd = isWindows ? "npm.cmd" : "npm";
  const npxCmd = isWindows ? "npx.cmd" : "npx";

  runStep(process.execPath, ["scripts/guard-web-deploy.mjs"], { cwd: rootDir, env });
  runStep(npmCmd, ["run", "build"], { cwd: rootDir, env, shell: isWindows });
  runStep(process.execPath, ["scripts/guard-web-deploy.mjs", "--check-dist"], {
    cwd: rootDir,
    env,
  });
  runStep(npxCmd, ["wrangler", "deploy"], { cwd: rootDir, env, shell: isWindows });
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  runCli();
}
