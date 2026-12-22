import "./index.css";
import { ensureBrowserAsyncLocalStorageInitialized } from "./agent/asyncLocalStoragePolyfill";

// Obligatorio inicializar BrowserAsyncLocalStorage ANTES de compilar el grafo
ensureBrowserAsyncLocalStorageInitialized();

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import type { Photo } from "@capacitor/camera";
import { DemoSeeder } from "./agent/demoSeeder";
import { GraphRunner, type StorageMode } from "./agent/graphRunner";
import { LocalInferenceAdapterImpl } from "./agent/inference/localInferenceAdapter";
import App, { type AppRuntime } from "./App";
import type {
  LocalFileBridge,
  PendingCameraContext,
  RestoredCaptureEvent,
  SqliteExecutor,
} from "./core/contracts/types";
import { InMemorySqliteExecutor } from "./core/db/memorySqliteExecutor";
import { NativeCapacitorSqliteExecutor } from "./core/db/nativeCapacitorExecutor";
import { SettingsRepository } from "./core/db/repositories/settingsRepo";
import { TracesRepository } from "./core/db/repositories/tracesRepo";
import { initializeSchema } from "./core/db/sqliteExecutor";
import { WebSqliteInitError, WebWorkerSqliteExecutor } from "./core/db/webWorkerSqliteExecutor";
import { DocumentOpenerService } from "./core/files/documentOpener";
import { MemoryFileBridge } from "./core/files/memoryFileBridge";
import { NativeFileBridge } from "./core/files/nativeFileBridge";
import { WebOpfsFileBridge } from "./core/files/webOpfsFileBridge";
import { CameraAdapter } from "./core/hardware/cameraAdapter";
import {
  DocumentScannerService,
  type NativeRestoredScanPayload,
} from "./core/hardware/documentScannerService";
import {
  CapacitorVoiceInputAdapter,
  WebVoiceInputAdapter,
} from "./core/hardware/voiceAdapter";
import { LocalMemoryCoordinator } from "./core/memory/memoryCoordinator";
import { ActasRepository } from "./core/db/repositories/actasRepo";
import { QuotesRepository } from "./core/db/repositories/quotesRepo";
import { InvoicesRepository } from "./core/db/repositories/invoicesRepo";
import { DocumentStorageService } from "./features/documents/documentStorageService";
import { CapacitorLlmAdapter } from "./features/llm/capacitorLlmAdapter";
import { MediaPipeLlmAdapter } from "./features/llm/mediaPipeAdapter";
import { TesseractOcrAdapter } from "./features/ocr/tesseractOcrAdapter";
import { PdfMakeAdapter } from "./features/pdf/pdfMakeAdapter";
import { isStandaloneDisplayMode } from "./features/pwa/pwaEnvironment";
import { setupWebStoragePersistence } from "./features/pwa/storagePersistence";
import { setupServiceWorker } from "./features/pwa/swRegistration";
import { initEarlyPwaInstallCapture } from "./features/pwa/usePwaInstallPrompt";
import { CanvasWatermarkAdapter } from "./features/sitelog/canvasWatermark";
import { SiteLogService } from "./features/sitelog/siteLogService";

async function collectProtectedMediaUris(executor: SqliteExecutor): Promise<Set<string>> {
  const uris = new Set<string>();
  try {
    const draftRows = await executor.query<{ widget_json: string }>(
      `SELECT widget_json FROM recovered_drafts WHERE dismissed = 0`
    );
    for (const r of draftRows) {
      try {
        const parsed = JSON.parse(r.widget_json) as {
          widget_payload?: {
            media_uri?: string | null;
            media_uris?: unknown;
            attachment_pages?: unknown;
            pdf_uri?: string | null;
          };
        };
        const wp = parsed.widget_payload;
        if (wp) {
          if (typeof wp.media_uri === "string" && wp.media_uri) {
            uris.add(wp.media_uri);
          }
          if (typeof wp.pdf_uri === "string" && wp.pdf_uri) {
            uris.add(wp.pdf_uri);
          }
          if (Array.isArray(wp.media_uris)) {
            for (const item of wp.media_uris) {
              if (typeof item === "string" && item) uris.add(item);
            }
          }
          if (Array.isArray(wp.attachment_pages)) {
            for (const item of wp.attachment_pages) {
              if (typeof item === "string" && item) {
                uris.add(item);
              } else if (
                item &&
                typeof item === "object" &&
                typeof (item as { uri?: unknown }).uri === "string"
              ) {
                const pageUri = (item as { uri: string }).uri;
                if (pageUri) uris.add(pageUri);
              }
            }
          }
        }
      } catch {
        // ignore invalid draft json
      }
    }
  } catch {
    // ignore sweep helper error
  }
  try {
    const actaRows = await executor.query<{ datos_json: string }>(
      `SELECT datos_json FROM actas_puesta_en_marcha`
    );
    for (const r of actaRows) {
      try {
        const parsed = JSON.parse(r.datos_json) as { fotos?: Array<{ uri?: string }> };
        for (const f of parsed.fotos ?? []) {
          if (f.uri) uris.add(f.uri);
        }
      } catch {
        // ignore invalid acta json
      }
    }
  } catch {
    // ignore sweep helper error
  }
  try {
    const settingsRows = await executor.query<{ pending_camera_context_json: string | null }>(
      `SELECT pending_camera_context_json FROM app_settings WHERE id = 1`
    );
    const rawCtx = settingsRows[0]?.pending_camera_context_json;
    if (rawCtx) {
      const parsed = JSON.parse(rawCtx) as { append_temp_uris?: unknown };
      if (Array.isArray(parsed.append_temp_uris)) {
        for (const item of parsed.append_temp_uris) {
          if (typeof item === "string" && item) uris.add(item);
        }
      }
    }
  } catch {
    // ignore sweep helper error
  }
  return uris;
}

async function bootstrapRuntime(): Promise<AppRuntime> {
  void setupServiceWorker();
  const isNative = Capacitor.isNativePlatform();
  const isStandalonePwa = isNative ? false : isStandaloneDisplayMode();
  let storagePersisted: boolean | null = null;
  let executor: SqliteExecutor;
  let fileBridge: LocalFileBridge;
  let storageMode: StorageMode;
  let initialStorageError: string | null = null;

  if (isNative) {
    executor = await NativeCapacitorSqliteExecutor.create("obralocal");
    fileBridge = new NativeFileBridge();
    storageMode = "capacitor_wal";
  } else {
    initEarlyPwaInstallCapture();
    void setupWebStoragePersistence((next) => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("gestor-autonomo:storage-persistence-changed", {
            detail: next,
          })
        );
      }
    })
      .then((res) => {
        storagePersisted = res.supported ? res.persisted : null;
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("gestor-autonomo:storage-persistence-changed", {
              detail: res,
            })
          );
        }
      })
      .catch(() => {
        storagePersisted = false;
      });
    try {
      executor = await WebWorkerSqliteExecutor.create();
      fileBridge = new WebOpfsFileBridge();
      storageMode = "web_opfs_worker";
    } catch (err) {
      if (err instanceof WebSqliteInitError && err.code === "OPFS_TAB_LOCKED") {
        initialStorageError =
          "Gestor Autónomo ya está abierto en otra pestaña. Cierra la pestaña duplicada y recarga para usar almacenamiento persistente OPFS (operando temporalmente en memoria).";
      } else {
        initialStorageError =
          "OPFS persistente no disponible en este contexto del navegador; operando temporalmente en memoria.";
      }
      executor = await InMemorySqliteExecutor.create();
      fileBridge = new MemoryFileBridge();
      storageMode = "memory";
    }
  }

  await initializeSchema(executor);

  const memoryCoordinator = new LocalMemoryCoordinator();
  const mediaPipeAdapter = new MediaPipeLlmAdapter(memoryCoordinator);
  const capacitorLlmAdapter = new CapacitorLlmAdapter();
  const inferenceAdapter = new LocalInferenceAdapterImpl();
  const ocrPort = new TesseractOcrAdapter(memoryCoordinator);
  const pdfPort = new PdfMakeAdapter(memoryCoordinator);
  const watermarkPort = new CanvasWatermarkAdapter();
  const traceRecorder = new TracesRepository(executor);

  const graphRunner = new GraphRunner(
    {
      executor,
      fileBridge,
      memoryCoordinator,
      inference: inferenceAdapter,
      ocrPort,
      pdfPort,
      traceRecorder,
    },
    storageMode
  );

  const demoSeeder = new DemoSeeder(executor, graphRunner);
  const siteLogService = new SiteLogService(executor, fileBridge, watermarkPort);
  const settingsRepo = new SettingsRepository(executor);
  const quotesRepo = new QuotesRepository(executor, memoryCoordinator);
  const invoicesRepo = new InvoicesRepository(executor, memoryCoordinator);
  const actasRepo = new ActasRepository(executor, memoryCoordinator);
  const documentOpener = new DocumentOpenerService(fileBridge, quotesRepo, invoicesRepo, actasRepo);
  const cameraAdapter = new CameraAdapter(fileBridge, settingsRepo);
  const documentScannerService = new DocumentScannerService(
    fileBridge,
    settingsRepo,
    cameraAdapter,
    memoryCoordinator
  );
  const documentStorageService = new DocumentStorageService(
    executor,
    fileBridge,
    documentScannerService,
    memoryCoordinator
  );
  const voiceAdapter = isNative ? new CapacitorVoiceInputAdapter() : new WebVoiceInputAdapter();

  const bootResult = await graphRunner.bootstrapStorage();
  await demoSeeder.ensureInitialBoot("clean");
  await invoicesRepo.syncOverdueOnRead().catch(() => undefined);

  const protectedUris = await collectProtectedMediaUris(executor);
  await fileBridge.sweepOrphanTempFiles(protectedUris, 24 * 60 * 60 * 1000).catch(() => 0);

  // Carga silenciosa en segundo plano del LLM local nativo (Apple Intelligence en iOS / descarga única por RAM en Android)
  if (isNative) {
    void documentScannerService.warmupScannerModuleInBackground();
    capacitorLlmAdapter
      .initializeFromConfig(settingsRepo)
      .then((ready) => {
        if (ready) {
          inferenceAdapter.setLlmRunner(capacitorLlmAdapter.createRunner());
        }
      })
      .catch(() => {
        // Fallback silencioso a motor determinista
      });
  } else {
    settingsRepo
      .getAdminLlmConfig()
      .then(async (adminCfg) => {
        if (adminCfg.strategy_override === "force_webgpu" && adminCfg.custom_model_uri) {
          const cap = await mediaPipeAdapter.checkWebGpuCapabilities();
          if (cap.supported) {
            await mediaPipeAdapter.initialize(adminCfg.custom_model_uri);
            inferenceAdapter.setLlmRunner(mediaPipeAdapter.createRunner());
          }
        }
      })
      .catch(() => {
        // Fallback silencioso a motor determinista
      });
  }

  // Escucha Android Process Death (appRestoredResult tras Camera.getPhoto y DocumentScanner ML Kit)
  const PENDING_CAMERA_CONTEXT_MAX_AGE_MS = 30 * 60 * 1000;
  const pendingCameraRestores: RestoredCaptureEvent[] = [];
  const restoredListeners = new Set<(ev: RestoredCaptureEvent) => void>();
  const handledScanRestoreTimestamps = new Set<number>();

  const dispatchRestoredCapture = (restoredEvent: RestoredCaptureEvent) => {
    if (restoredListeners.size === 0) {
      pendingCameraRestores.push(restoredEvent);
      return;
    }
    for (const cb of restoredListeners) {
      cb(restoredEvent);
    }
  };

  const consumeValidPendingCameraContext = async (): Promise<PendingCameraContext | null> => {
    const pendingCtx = (await settingsRepo.getAppSettings()).pending_camera_context;
    await settingsRepo.setPendingCameraContext(null);
    if (!pendingCtx) return null;
    if (Date.now() - pendingCtx.started_at_ms > PENDING_CAMERA_CONTEXT_MAX_AGE_MS) {
      return null;
    }
    return pendingCtx;
  };

  const handleRestoredDocumentScan = async (payload: NativeRestoredScanPayload) => {
    if (handledScanRestoreTimestamps.has(payload.restoredAtMs)) {
      return;
    }
    handledScanRestoreTimestamps.add(payload.restoredAtMs);

    if (payload.status !== "ok") {
      const pendingCtx = await consumeValidPendingCameraContext().catch(() => null);
      if (
        pendingCtx?.source === "document_archive" &&
        pendingCtx.append_temp_uris &&
        pendingCtx.append_temp_uris.length > 0
      ) {
        const firstPreserved = pendingCtx.append_temp_uris[0]!;
        dispatchRestoredCapture({
          mediaUri: firstPreserved,
          mediaUris: pendingCtx.append_temp_uris,
          engine: "document_scanner",
          context: pendingCtx,
        });
      }
      return;
    }

    const pendingCtx = await consumeValidPendingCameraContext();
    if (!pendingCtx) {
      return;
    }

    try {
      const ingested = await documentScannerService.ingestRestoredScanPayload(payload);
      if (ingested.status !== "ok") {
        if (
          pendingCtx.source === "document_archive" &&
          pendingCtx.append_temp_uris &&
          pendingCtx.append_temp_uris.length > 0
        ) {
          dispatchRestoredCapture({
            mediaUri: pendingCtx.append_temp_uris[0]!,
            mediaUris: pendingCtx.append_temp_uris,
            engine: "document_scanner",
            context: pendingCtx,
          });
        }
        return;
      }
      const firstMediaUri = ingested.mediaUris[0];
      if (!firstMediaUri) {
        return;
      }
      dispatchRestoredCapture({
        mediaUri: firstMediaUri,
        mediaUris: ingested.mediaUris,
        pdfUri: ingested.pdfUri,
        engine: "document_scanner",
        context: pendingCtx,
      });
    } catch {
      // ignore broken restore payload
    }
  };

  if (isNative) {
    void CapacitorApp.addListener("appRestoredResult", async (event) => {
      if (event.pluginId === "DocumentScanner" && event.success && event.data) {
        const dataObj = event.data as Partial<NativeRestoredScanPayload> & {
          scannedImages?: string[];
          pdf?: { uri: string; pageCount: number };
        };
        if (Array.isArray(dataObj.scannedImages) && dataObj.scannedImages.length > 0) {
          await handleRestoredDocumentScan({
            status: "ok",
            scannedImages: dataObj.scannedImages,
            ...(dataObj.pdf ? { pdf: dataObj.pdf } : {}),
            restoredAtMs:
              typeof dataObj.restoredAtMs === "number" ? dataObj.restoredAtMs : Date.now(),
          });
        }
        return;
      }

      if (event.pluginId !== "Camera") return;
      if (!event.success || !event.data) {
        const pendingCtx = await consumeValidPendingCameraContext().catch(() => null);
        if (
          pendingCtx?.source === "document_archive" &&
          pendingCtx.append_temp_uris &&
          pendingCtx.append_temp_uris.length > 0
        ) {
          dispatchRestoredCapture({
            mediaUri: pendingCtx.append_temp_uris[0]!,
            mediaUris: pendingCtx.append_temp_uris,
            engine: "camera",
            context: pendingCtx,
          });
        }
        return;
      }

      const pendingCtx = await consumeValidPendingCameraContext();
      if (!pendingCtx) return;
      try {
        const mediaUri = await cameraAdapter.ingestRestoredPhoto(event.data as Photo);
        dispatchRestoredCapture({
          mediaUri,
          mediaUris: [mediaUri],
          engine: "camera",
          context: pendingCtx,
        });
      } catch {
        // ignore broken restore payload
      }
    });

    documentScannerService.addRestoredScanListener((payload) => {
      void handleRestoredDocumentScan(payload);
    });

    const pendingScan = await documentScannerService.consumePendingScanResult();
    if (pendingScan) {
      await handleRestoredDocumentScan(pendingScan);
    } else {
      const existingPendingCtx = (await settingsRepo.getAppSettings()).pending_camera_context;
      if (
        existingPendingCtx &&
        Date.now() - existingPendingCtx.started_at_ms > PENDING_CAMERA_CONTEXT_MAX_AGE_MS
      ) {
        await settingsRepo.setPendingCameraContext(null).catch(() => undefined);
      }
    }
  }

  return {
    executor,
    fileBridge,
    memoryCoordinator,
    inferenceAdapter,
    mediaPipeAdapter,
    capacitorLlmAdapter,
    ocrPort,
    pdfPort,
    watermarkPort,
    documentOpener,
    cameraAdapter,
    documentScannerService,
    documentStorageService,
    voiceAdapter,
    siteLogService,
    graphRunner,
    demoSeeder,
    storageMode,
    storagePersisted,
    isStandalonePwa,
    initialStorageError,
    initialRecoveredDrafts: bootResult.recoveredDrafts,
    consumePendingCameraRestores: () => pendingCameraRestores.splice(0, pendingCameraRestores.length),
    onCameraRestoredSubscribe: (cb) => {
      restoredListeners.add(cb);
      return () => {
        restoredListeners.delete(cb);
      };
    },
  };
}

export const appReadyPromise = bootstrapRuntime();

const rootEl = document.getElementById("root");
if (rootEl) {
  const root = createRoot(rootEl);
  root.render(
    <div className="flex h-dvh items-center justify-center bg-slate-100 text-xs font-semibold text-slate-600">
      Inicializando base de datos local...
    </div>
  );

  appReadyPromise
    .then((runtime) => {
      root.render(
        <StrictMode>
          <App runtime={runtime} />
        </StrictMode>
      );
    })
    .catch((err) => {
      root.render(
        <div role="alert" className="p-4 text-sm text-rose-800">
          Error crítico al inicializar Gestor Autónomo:{" "}
          {err instanceof Error ? err.message : String(err)}
        </div>
      );
    });
}
