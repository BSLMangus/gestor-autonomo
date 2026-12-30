import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SqliteExecutor } from "../src/core/contracts/types";
import viteConfig from "../vite.config";

const rootDir = process.cwd();
const noopEvalClientPath = path.resolve(rootDir, "src/features/inspector/noopEvalRunnerClient.ts");
const viteConfigPath = path.resolve(rootDir, "vite.config.ts");
const tsconfigPath = path.resolve(rootDir, "tsconfig.json");

afterEach(() => {
  vi.doUnmock("@eval-runner-client");
  vi.resetModules();
  vi.unstubAllEnvs();
});

describe("P1-8: Higiene de empaquetado Capacitor y producción", () => {
  it("noopEvalRunnerClient existe, desactiva evals, rechaza ejecución y no referencia evals.worker", async () => {
    expect(fs.existsSync(noopEvalClientPath)).toBe(true);
    const source = fs.readFileSync(noopEvalClientPath, "utf8");
    expect(source).not.toContain("evals.worker");

    const mod = await import("../src/features/inspector/noopEvalRunnerClient");
    expect(mod.EVALS_RUNNER_ENABLED).toBe(false);
    await expect(mod.runOnDeviceEvalsSuite()).rejects.toThrow();
  });

  it("InspectorView oculta run-evals-btn cuando EVALS_RUNNER_ENABLED es false y lo muestra en true", async () => {
    const fakeExecutor = {} as SqliteExecutor;

    vi.resetModules();
    vi.doMock("@eval-runner-client", () => ({
      EVALS_RUNNER_ENABLED: false,
      runOnDeviceEvalsSuite: vi.fn(),
    }));
    const { InspectorView: ProdInspectorView } = await import(
      "../src/features/inspector/InspectorView"
    );
    const prodHtml = renderToStaticMarkup(
      createElement(ProdInspectorView, { executor: fakeExecutor })
    );
    expect(prodHtml).not.toContain('data-testid="run-evals-btn"');
    expect(prodHtml).not.toContain("Comprobación del asistente");
    expect(prodHtml).toContain("Precios aprendidos en tu tarifario");
    expect(prodHtml).toContain("Historial de tareas del asistente");

    vi.doUnmock("@eval-runner-client");
    vi.resetModules();
    const { InspectorView: DevInspectorView } = await import(
      "../src/features/inspector/InspectorView"
    );
    const devHtml = renderToStaticMarkup(
      createElement(DevInspectorView, { executor: fakeExecutor })
    );
    expect(devHtml).toContain('data-testid="run-evals-btn"');
  });

  it("vite.config.ts limpia assets/mediapipe en Capacitor y redirige @eval-runner-client en build productivo", () => {
    const source = fs.readFileSync(viteConfigPath, "utf8");
    const stripFnStart = source.indexOf("function stripPwaManifestForCapacitor()");
    const defaultExportStart = source.indexOf("export default defineConfig(");
    expect(stripFnStart).toBeGreaterThan(-1);
    expect(defaultExportStart).toBeGreaterThan(stripFnStart);

    const stripFnBody = source.slice(stripFnStart, defaultExportStart);
    expect(stripFnBody).toContain('path.join(distDir, "assets", "mediapipe")');
    expect(stripFnBody).toContain("fs.rmSync");

    expect(source).toContain("noopEvalRunnerClientPath");
    expect(source).toContain("evalRunnerClientPath");
    expect(source).toContain('"@eval-runner-client"');
    expect(source).toContain('command === "build" && !isTest');

    const resolveAlias = (command: "build" | "serve", mode: string) => {
      const cfg = viteConfig({ command, mode, isSsrBuild: false, isPreview: false });
      const aliases = (cfg as { resolve?: { alias?: Record<string, string> } }).resolve?.alias;
      return aliases?.["@eval-runner-client"];
    };

    try {
      vi.stubEnv("VITEST", "");
      expect(resolveAlias("build", "web")?.replace(/\\/g, "/")).toMatch(
        /\/src\/features\/inspector\/noopEvalRunnerClient\.ts$/
      );
      expect(resolveAlias("build", "capacitor")?.replace(/\\/g, "/")).toMatch(
        /\/src\/features\/inspector\/noopEvalRunnerClient\.ts$/
      );
      expect(resolveAlias("serve", "web")?.replace(/\\/g, "/")).toMatch(
        /\/src\/features\/inspector\/evalRunnerClient\.ts$/
      );
      expect(resolveAlias("build", "test")?.replace(/\\/g, "/")).toMatch(
        /\/src\/features\/inspector\/evalRunnerClient\.ts$/
      );
    } finally {
      vi.unstubAllEnvs();
    }

    const tsconfig = JSON.parse(fs.readFileSync(tsconfigPath, "utf8")) as {
      compilerOptions?: { paths?: Record<string, string[]> };
    };
    expect(tsconfig.compilerOptions?.paths?.["@eval-runner-client"]).toEqual([
      "./src/features/inspector/evalRunnerClient.ts",
    ]);
  });
});
