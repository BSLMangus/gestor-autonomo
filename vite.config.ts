import { defineConfig } from "vitest/config";
import { loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyWebBillingCspToHtml } from "./src/core/billing/webBillingCsp";
import { applyWebVoiceCspToHtml } from "./src/features/voice/webVoiceCsp";

const asyncHooksPolyfillPath = fileURLToPath(
  new URL("./src/agent/asyncLocalStoragePolyfill.ts", import.meta.url)
);
const noopPwaRegisterPath = fileURLToPath(
  new URL("./src/features/pwa/noopPwaRegister.ts", import.meta.url)
);
const webWhisperEnginePath = fileURLToPath(
  new URL("./src/features/voice/webWhisperEngine.ts", import.meta.url)
);
const noopWhisperEnginePath = fileURLToPath(
  new URL("./src/features/voice/noopWhisperEngine.ts", import.meta.url)
);
const webBillingDriverPath = fileURLToPath(
  new URL("./src/core/billing/webBillingDriver.ts", import.meta.url)
);
const noopWebBillingDriverPath = fileURLToPath(
  new URL("./src/core/billing/noopWebBillingDriver.ts", import.meta.url)
);
const evalRunnerClientPath = fileURLToPath(
  new URL("./src/features/inspector/evalRunnerClient.ts", import.meta.url)
);
const noopEvalRunnerClientPath = fileURLToPath(
  new URL("./src/features/inspector/noopEvalRunnerClient.ts", import.meta.url)
);

function injectWebVoiceCspForPwa() {
  return {
    name: "inject-web-voice-csp-for-pwa",
    transformIndexHtml(html: string) {
      return applyWebVoiceCspToHtml(html, process.env.VITE_WHISPER_MODEL_BASE_URL);
    },
  };
}

function injectWebBillingCspForPwa() {
  return {
    name: "inject-web-billing-csp-for-pwa",
    transformIndexHtml(html: string) {
      return applyWebBillingCspToHtml(html);
    },
  };
}

function warnOrGuardSandboxBillingKey(mode: string): Plugin {
  return {
    name: "warn-or-guard-sandbox-billing-key",
    buildStart() {
      const env = loadEnv(mode, process.cwd(), "VITE_");
      const webKey = (
        process.env.VITE_REVENUECAT_WEB_API_KEY ??
        env.VITE_REVENUECAT_WEB_API_KEY ??
        ""
      ).trim();
      if (!webKey.startsWith("rcb_sb_")) return;

      const msg =
        "[billing-guard] AVISO: Build Web compilando con clave SANDBOX de RevenueCat (rcb_sb_...). Solo para pruebas locales (dev/preview); NO desplegar a producción pública.";
      if (
        process.env.PRODUCTION_DEPLOY === "true" &&
        process.env.ALLOW_SANDBOX_DEPLOY !== "true"
      ) {
        this.error(
          `${msg} Bloqueado porque PRODUCTION_DEPLOY=true. Configura la clave de producción (rcb_...) antes de desplegar.`
        );
        return;
      }
      console.warn(`\n⚠️  ${msg}\n`);
    },
  };
}

function stripUnusedOrtAsyncifyWasm() {
  return {
    name: "strip-unused-ort-asyncify-wasm",
    generateBundle(
      _options: unknown,
      bundle: Record<string, { type: string; fileName?: string }>
    ) {
      for (const [key, item] of Object.entries(bundle)) {
        const target = item.fileName ?? key;
        if (/ort-wasm-simd-threaded\.(asyncify|jsep|jspi).*\.wasm$/i.test(target)) {
          delete bundle[key];
        }
      }
    },
  };
}

function stripPwaManifestForCapacitor() {
  return {
    name: "strip-pwa-manifest-for-capacitor",
    transformIndexHtml(html: string) {
      return html.replace(/^\s*<link\s+rel=["']manifest["'][^>]*\/?>\s*\r?\n?/gim, "");
    },
    closeBundle() {
      const distDir = fileURLToPath(new URL("./dist", import.meta.url));
      for (const fileName of ["_headers", ".assetsignore"]) {
        const target = path.join(distDir, fileName);
        if (fs.existsSync(target)) {
          fs.rmSync(target, { force: true });
        }
      }
      const whisperDir = path.join(distDir, "assets", "whisper");
      if (fs.existsSync(whisperDir)) {
        fs.rmSync(whisperDir, { recursive: true, force: true });
      }
      const mediapipeDir = path.join(distDir, "assets", "mediapipe");
      if (fs.existsSync(mediapipeDir)) {
        fs.rmSync(mediapipeDir, { recursive: true, force: true });
      }
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const isCapacitor = mode === "capacitor" || process.env.CAPACITOR_BUILD === "true";
  const isTest = mode === "test" || process.env.VITEST === "true";
  const loadedViteEnv = isTest ? {} : loadEnv(mode, process.cwd(), "VITE_");
  const effectiveWebBillingKey = (
    process.env.VITE_REVENUECAT_WEB_API_KEY ??
    loadedViteEnv.VITE_REVENUECAT_WEB_API_KEY ??
    ""
  ).trim();
  const useNoopWebBilling = isCapacitor || (!isTest && !effectiveWebBillingKey);
  const useNoopEvalRunner = command === "build" && !isTest;

  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(isCapacitor
        ? [stripPwaManifestForCapacitor()]
        : [
            injectWebVoiceCspForPwa(),
            injectWebBillingCspForPwa(),
            ...(!isTest ? [warnOrGuardSandboxBillingKey(mode)] : []),
            stripUnusedOrtAsyncifyWasm(),
          ]),
      ...(!isCapacitor && !isTest
        ? [
            VitePWA({
              registerType: "autoUpdate",
              injectRegister: false,
              manifest: false,
              workbox: {
                maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
                globPatterns: ["**/*.{js,mjs,css,html,wasm,svg,png,woff2,json,webmanifest}"],
                globIgnores: [
                  "assets/mediapipe/**",
                  "assets/ocr/**",
                  "assets/pdf/cmaps/**",
                  "assets/pdf/standard_fonts/**",
                  "assets/evals.worker-*.js",
                  "assets/whisper/**",
                  "assets/chunk-whisper-*.js",
                  "assets/whisper.worker-*.js",
                  "assets/chunk-web-billing-*.js",
                  "assets/ort-wasm-*.wasm",
                ],
                navigateFallback: "index.html",
                runtimeCaching: [
                  {
                    urlPattern: ({ url }) => url.pathname.startsWith("/assets/ocr/"),
                    handler: "CacheFirst",
                    options: {
                      cacheName: "obralocal-ocr-assets-v1",
                      expiration: {
                        maxEntries: 20,
                        maxAgeSeconds: 60 * 60 * 24 * 90,
                      },
                      cacheableResponse: {
                        statuses: [0, 200],
                      },
                    },
                  },
                  {
                    urlPattern: ({ url }) =>
                      url.pathname.startsWith("/assets/pdf/cmaps/") ||
                      url.pathname.startsWith("/assets/pdf/standard_fonts/"),
                    handler: "CacheFirst",
                    options: {
                      cacheName: "obralocal-pdf-assets-v1",
                      expiration: {
                        maxEntries: 200,
                        maxAgeSeconds: 60 * 60 * 24 * 90,
                      },
                      cacheableResponse: {
                        statuses: [0, 200],
                      },
                    },
                  },
                  {
                    urlPattern: ({ url }) =>
                      url.pathname.startsWith("/assets/whisper/") ||
                      /^\/assets\/(chunk-whisper|whisper\.worker).*\.js$/.test(url.pathname),
                    handler: "CacheFirst",
                    options: {
                      cacheName: "obralocal-whisper-runtime-v1",
                      expiration: {
                        maxEntries: 30,
                        maxAgeSeconds: 60 * 60 * 24 * 90,
                      },
                      cacheableResponse: {
                        statuses: [0, 200],
                      },
                    },
                  },
                ],
              },
            }),
          ]
        : []),
    ],
    optimizeDeps: {
      exclude: ["@sqlite.org/sqlite-wasm", "@huggingface/transformers", "onnxruntime-web"],
    },
    ...(isCapacitor
      ? {
          define: {
            "import.meta.env.VITE_REVENUECAT_WEB_API_KEY": JSON.stringify(""),
            "import.meta.env.VITE_REVENUECAT_WEB_OFFERING_ID": JSON.stringify(""),
          },
        }
      : {}),
    resolve: {
      alias: {
        ...(!isTest
          ? {
              async_hooks: asyncHooksPolyfillPath,
              "node:async_hooks": asyncHooksPolyfillPath,
            }
          : {}),
        ...(isCapacitor || isTest
          ? {
              "virtual:pwa-register": noopPwaRegisterPath,
            }
          : {}),
        "@web-whisper-engine": isCapacitor ? noopWhisperEnginePath : webWhisperEnginePath,
        "@web-billing-driver": useNoopWebBilling ? noopWebBillingDriverPath : webBillingDriverPath,
        "@eval-runner-client": useNoopEvalRunner ? noopEvalRunnerClientPath : evalRunnerClientPath,
      } as Record<string, string>,
    },
    worker: {
      format: "es",
      plugins: () => (!isCapacitor ? [stripUnusedOrtAsyncifyWasm()] : []),
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalized = id.replace(/\\/g, "/");
            if (normalized.includes("/node_modules/tesseract.js/")) {
              return "chunk-ocr";
            }
            if (normalized.includes("/node_modules/pdfmake/")) {
              return "chunk-pdf";
            }
            if (normalized.includes("/node_modules/pdfjs-dist/")) {
              return "chunk-pdf-reader";
            }
            if (normalized.includes("/node_modules/@mediapipe/tasks-genai/")) {
              return "chunk-llm-web";
            }
            if (normalized.includes("/node_modules/@revenuecat/purchases-js/")) {
              return "chunk-web-billing";
            }
            if (
              normalized.includes("/node_modules/@huggingface/transformers/") ||
              normalized.includes("/node_modules/onnxruntime-web/")
            ) {
              return "chunk-whisper";
            }
            return undefined;
          },
        },
      },
    },
    test: {
      environment: "node",
      exclude: ["node_modules/**", "dist/**", "tests/e2e/**", ".agents/**"],
    },
  };
});
