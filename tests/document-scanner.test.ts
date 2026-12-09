import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginListenerHandle } from "@capacitor/core";
import { NodeBetterSqliteExecutor } from "../src/core/db/nodeSqliteExecutor";
import { SettingsRepository } from "../src/core/db/repositories/settingsRepo";
import { initializeSchema } from "../src/core/db/sqliteExecutor";
import { MemoryFileBridge } from "../src/core/files/memoryFileBridge";
import type { CameraAdapter } from "../src/core/hardware/cameraAdapter";
import {
  DocumentScannerService,
  type DocumentScannerStateSnapshot,
  type NativeDocumentScannerInstallProgressEvent,
  type NativeDocumentScannerPlugin,
  type NativeRestoredScanPayload,
} from "../src/core/hardware/documentScannerService";
import { LocalMemoryCoordinator } from "../src/core/memory/memoryCoordinator";
import type { CameraCaptureResult, PendingCameraContext } from "../src/core/contracts/types";

class MockDocumentScannerPlugin implements NativeDocumentScannerPlugin {
  isAvailableImpl = vi.fn<() => Promise<{ available: boolean; playServicesAvailable: boolean; reason?: string }>>(
    async () => ({ available: true, playServicesAvailable: true })
  );
  installImpl = vi.fn<() => Promise<{ alreadyInstalled: boolean }>>(async () => ({
    alreadyInstalled: false,
  }));
  scanImpl = vi.fn<
    (options?: {
      galleryImportAllowed?: boolean;
      pageLimit?: number;
      resultFormats?: "JPEG" | "PDF" | "JPEG_PDF";
      scannerMode?: "FULL" | "BASE" | "BASE_WITH_FILTER";
    }) => Promise<{ scannedImages: string[]; pdf?: { uri: string; pageCount: number } }>
  >(async () => ({
    scannedImages: ["file:///cache/obralocal_tmp/tmp_1_a.jpg"],
  }));
  consumePendingImpl = vi.fn<() => Promise<{ result: NativeRestoredScanPayload | null }>>(
    async () => ({ result: null })
  );

  installProgressListeners = new Set<(ev: NativeDocumentScannerInstallProgressEvent) => void>();
  restoredListeners = new Set<(payload: NativeRestoredScanPayload) => void>();
  removedListenerCount = 0;

  isGoogleDocumentScannerModuleAvailable() {
    return this.isAvailableImpl();
  }

  installGoogleDocumentScannerModule() {
    return this.installImpl();
  }

  scanDocument(options?: {
    galleryImportAllowed?: boolean;
    pageLimit?: number;
    resultFormats?: "JPEG" | "PDF" | "JPEG_PDF";
    scannerMode?: "FULL" | "BASE" | "BASE_WITH_FILTER";
  }) {
    return this.scanImpl(options);
  }

  consumePendingScanResult() {
    return this.consumePendingImpl();
  }

  async addListener(
    eventName: "googleDocumentScannerModuleInstallProgress" | "scanRestoredResult",
    listenerFunc: ((ev: NativeDocumentScannerInstallProgressEvent) => void) | ((payload: NativeRestoredScanPayload) => void)
  ): Promise<PluginListenerHandle> {
    if (eventName === "googleDocumentScannerModuleInstallProgress") {
      const fn = listenerFunc as (ev: NativeDocumentScannerInstallProgressEvent) => void;
      this.installProgressListeners.add(fn);
      return {
        remove: async () => {
          this.installProgressListeners.delete(fn);
          this.removedListenerCount += 1;
        },
      };
    }
    const fn = listenerFunc as (payload: NativeRestoredScanPayload) => void;
    this.restoredListeners.add(fn);
    return {
      remove: async () => {
        this.restoredListeners.delete(fn);
        this.removedListenerCount += 1;
      },
    };
  }

  emitInstallProgress(ev: NativeDocumentScannerInstallProgressEvent): void {
    for (const cb of [...this.installProgressListeners]) {
      cb(ev);
    }
  }

  emitRestoredScan(payload: NativeRestoredScanPayload): void {
    for (const cb of [...this.restoredListeners]) {
      cb(payload);
    }
  }
}

function makeCameraAdapterMock(result: CameraCaptureResult = { status: "ok", media_uri: "mem://tmp/cam.jpg" }) {
  return {
    captureOrPick: vi.fn(async () => result),
  } as unknown as CameraAdapter & { captureOrPick: ReturnType<typeof vi.fn> };
}

function pluginError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

describe("DocumentScannerService", () => {
  let executor: NodeBetterSqliteExecutor;
  let settingsRepo: SettingsRepository;
  let fileBridge: MemoryFileBridge;
  let memoryCoordinator: LocalMemoryCoordinator;
  let plugin: MockDocumentScannerPlugin;

  beforeEach(async () => {
    executor = new NodeBetterSqliteExecutor(":memory:");
    await initializeSchema(executor);
    settingsRepo = new SettingsRepository(executor);
    fileBridge = new MemoryFileBridge();
    memoryCoordinator = new LocalMemoryCoordinator();
    plugin = new MockDocumentScannerPlugin();
  });

  afterEach(async () => {
    await executor.close();
  });

  it("en Web e iOS pasa a web_fallback y hace fallback inmediato a CameraAdapter propagando resultado", async () => {
    for (const platform of ["web", "ios"] as const) {
      const cam = makeCameraAdapterMock({ status: "ok", media_uri: `mem://tmp/${platform}.jpg` });
      const service = new DocumentScannerService(fileBridge, settingsRepo, cam, memoryCoordinator, {
        plugin,
        platform,
      });

      const warmupState = await service.warmupScannerModuleInBackground();
      expect(warmupState).toBe("web_fallback");
      expect(service.getState()).toEqual({ state: "web_fallback", downloadProgressPercent: null });
      expect(plugin.isAvailableImpl).not.toHaveBeenCalled();

      const res = await service.scanDocument({
        source: "scan_ticket",
        threadId: "thr_1",
        activeJobId: "job_1",
        returnRouteHash: "#/chat",
      });
      expect(res).toEqual({
        status: "ok",
        media_uris: [`mem://tmp/${platform}.jpg`],
        engine: "camera",
        usedFallback: true,
        fallbackReason: "web_fallback",
      });
      expect(cam.captureOrPick).toHaveBeenCalledWith("scan_ticket", "thr_1", "job_1", null, "#/chat");
      expect(plugin.scanImpl).not.toHaveBeenCalled();
    }

    for (const camRes of [
      { status: "cancelled" } as const,
      { status: "permission_denied" } as const,
      { status: "error", reason: "camera boom" } as const,
    ]) {
      const cam = makeCameraAdapterMock(camRes);
      const service = new DocumentScannerService(fileBridge, settingsRepo, cam, memoryCoordinator, {
        plugin,
        platform: "web",
      });
      const res = await service.scanDocument({ source: "global_camera" });
      expect(res.status).toBe(camRes.status);
      expect(res.usedFallback).toBe(true);
      expect(res.engine).toBe("camera");
    }
  });

  it("warmup en Android: deduplica llamadas concurrentes y marca ready si ya está disponible", async () => {
    const cam = makeCameraAdapterMock();
    const service = new DocumentScannerService(fileBridge, settingsRepo, cam, memoryCoordinator, {
      plugin,
      platform: "android",
      isOnline: true,
    });

    const [s1, s2] = await Promise.all([
      service.warmupScannerModuleInBackground(),
      service.warmupScannerModuleInBackground(),
    ]);
    expect(s1).toBe("ready");
    expect(s2).toBe("ready");
    expect(plugin.isAvailableImpl).toHaveBeenCalledTimes(1);
    expect(plugin.installImpl).not.toHaveBeenCalled();
  });

  it("warmup en Android: descarga en segundo plano con progreso y pasa a ready en state=4", async () => {
    plugin.isAvailableImpl.mockResolvedValueOnce({ available: false, playServicesAvailable: true });
    plugin.installImpl.mockResolvedValueOnce({ alreadyInstalled: false });

    const snapshots: DocumentScannerStateSnapshot[] = [];
    const cam = makeCameraAdapterMock();
    const service = new DocumentScannerService(fileBridge, settingsRepo, cam, memoryCoordinator, {
      plugin,
      platform: "android",
      isOnline: true,
    });
    const unsub = service.subscribe((s) => snapshots.push(s));

    const warmupState = await service.warmupScannerModuleInBackground();
    expect(warmupState).toBe("downloading");
    expect(service.getState().state).toBe("downloading");

    // Mientras descarga, scanDocument hace fallback inmediato sin bloquear
    const fallbackWhileDownloading = await service.scanDocument({ source: "scan_ticket" });
    expect(fallbackWhileDownloading.usedFallback).toBe(true);
    expect(fallbackWhileDownloading.fallbackReason).toBe("module_downloading");

    plugin.emitInstallProgress({ state: 2, progress: 42 });
    expect(service.getState()).toEqual({ state: "downloading", downloadProgressPercent: 42 });
    expect(service.downloadProgressPercent).toBe(42);

    plugin.emitInstallProgress({ state: 4, progress: 100 });
    expect(service.getState()).toEqual({ state: "ready", downloadProgressPercent: null });
    expect(plugin.installProgressListeners.size).toBe(0);
    unsub();

    expect(snapshots.map((s) => `${s.state}:${s.downloadProgressPercent}`)).toEqual([
      "checking:null",
      "downloading:null",
      "downloading:42",
      "ready:null",
    ]);
  });

  it("warmup en Android: gestiona offline_unavailable con reintento único al evento online", async () => {
    let online = false;
    const onlineRef: { cb: (() => void) | null } = { cb: null };
    const addOnlineListener = vi.fn((cb: () => void) => {
      onlineRef.cb = cb;
      return () => {
        if (onlineRef.cb === cb) onlineRef.cb = null;
      };
    });

    plugin.isAvailableImpl
      .mockResolvedValueOnce({ available: false, playServicesAvailable: true })
      .mockResolvedValueOnce({ available: true, playServicesAvailable: true });

    const cam = makeCameraAdapterMock();
    const service = new DocumentScannerService(fileBridge, settingsRepo, cam, memoryCoordinator, {
      plugin,
      platform: "android",
      isOnline: () => online,
      addOnlineListener,
    });

    const first = await service.warmupScannerModuleInBackground();
    expect(first).toBe("offline_unavailable");
    expect(addOnlineListener).toHaveBeenCalledTimes(1);

    // Segundo warmup offline no duplica listener online
    await service.warmupScannerModuleInBackground();
    expect(addOnlineListener).toHaveBeenCalledTimes(1);

    online = true;
    onlineRef.cb?.();
    await new Promise((r) => setTimeout(r, 0));
    expect(service.getState().state).toBe("ready");
  });

  it("warmup en Android: detecta unsupported por falta de Play Services o reason UNSUPPORTED", async () => {
    plugin.isAvailableImpl.mockResolvedValueOnce({
      available: false,
      playServicesAvailable: false,
      reason: "PLAY_SERVICES_UNAVAILABLE",
    });
    const service1 = new DocumentScannerService(
      fileBridge,
      settingsRepo,
      makeCameraAdapterMock(),
      memoryCoordinator,
      { plugin, platform: "android", isOnline: true }
    );
    expect(await service1.warmupScannerModuleInBackground()).toBe("unsupported");

    plugin.isAvailableImpl.mockResolvedValueOnce({
      available: false,
      playServicesAvailable: true,
      reason: "UNSUPPORTED",
    });
    const service2 = new DocumentScannerService(
      fileBridge,
      settingsRepo,
      makeCameraAdapterMock(),
      memoryCoordinator,
      { plugin, platform: "android", isOnline: true }
    );
    expect(await service2.warmupScannerModuleInBackground()).toBe("unsupported");
  });

  it("scanDocument multipágina en Android: libera LLM, persiste PendingCameraContext, importa páginas+PDF y limpia contexto", async () => {
    const callOrder: string[] = [];
    memoryCoordinator.registerLlmReleaser(async () => {
      callOrder.push("release_llm");
    });

    let persistedContextDuringScan: PendingCameraContext | null = null;
    plugin.scanImpl.mockImplementationOnce(async () => {
      callOrder.push("scan_document");
      persistedContextDuringScan = (await settingsRepo.getAppSettings()).pending_camera_context;
      return {
        scannedImages: ["file:///cache/obralocal_tmp/page1.jpg", "file:///cache/obralocal_tmp/page2.jpg"],
        pdf: { uri: "file:///cache/obralocal_tmp/doc.pdf", pageCount: 2 },
      };
    });

    const importSpy = vi
      .spyOn(fileBridge, "importExternalTempFile")
      .mockResolvedValueOnce("mem://tmp/imported_p1.jpg")
      .mockResolvedValueOnce("mem://tmp/imported_p2.jpg")
      .mockResolvedValueOnce("mem://tmp/imported_doc.pdf");

    const cam = makeCameraAdapterMock();
    const service = new DocumentScannerService(fileBridge, settingsRepo, cam, memoryCoordinator, {
      plugin,
      platform: "android",
      isOnline: true,
    });
    await service.warmupScannerModuleInBackground();

    const res = await service.scanDocument({
      source: "quote_attachment",
      threadId: "thr_9",
      activeJobId: "job_9",
      actaId: "act_9",
      returnRouteHash: "#/quotes/1",
      pageLimit: 8,
      resultFormats: "JPEG_PDF",
      scannerMode: "BASE_WITH_FILTER",
    });

    expect(callOrder).toEqual(["release_llm", "scan_document"]);
    expect(persistedContextDuringScan).toMatchObject({
      source: "quote_attachment",
      engine: "document_scanner",
      thread_id: "thr_9",
      active_job_id: "job_9",
      acta_id: "act_9",
      return_route_hash: "#/quotes/1",
    });
    expect((await settingsRepo.getAppSettings()).pending_camera_context).toBeNull();
    expect(importSpy).toHaveBeenNthCalledWith(1, "file:///cache/obralocal_tmp/page1.jpg", "jpg");
    expect(importSpy).toHaveBeenNthCalledWith(2, "file:///cache/obralocal_tmp/page2.jpg", "jpg");
    expect(importSpy).toHaveBeenNthCalledWith(3, "file:///cache/obralocal_tmp/doc.pdf", "pdf");
    expect(res).toEqual({
      status: "ok",
      media_uris: ["mem://tmp/imported_p1.jpg", "mem://tmp/imported_p2.jpg"],
      pdf_uri: "mem://tmp/imported_doc.pdf",
      engine: "document_scanner",
      usedFallback: false,
    });
    expect(cam.captureOrPick).not.toHaveBeenCalled();
  });

  it("scanDocument con SCAN_CANCELLED devuelve cancelled SIN hacer fallback a CameraAdapter", async () => {
    plugin.scanImpl.mockRejectedValueOnce(pluginError("SCAN_CANCELLED", "Cancelado por el usuario"));
    const cam = makeCameraAdapterMock();
    const service = new DocumentScannerService(fileBridge, settingsRepo, cam, memoryCoordinator, {
      plugin,
      platform: "android",
      isOnline: true,
    });
    await service.warmupScannerModuleInBackground();

    const res = await service.scanDocument({ source: "scan_ticket" });
    expect(res).toEqual({
      status: "cancelled",
      engine: "document_scanner",
      usedFallback: false,
    });
    expect(cam.captureOrPick).not.toHaveBeenCalled();
    expect((await settingsRepo.getAppSettings()).pending_camera_context).toBeNull();
  });

  it("scanDocument hace fallback automático ante UNSUPPORTED, PLAY_SERVICES_UNAVAILABLE, MODULE_NOT_AVAILABLE, SCAN_FAILED y offline", async () => {
    for (const errCode of [
      "UNSUPPORTED",
      "PLAY_SERVICES_UNAVAILABLE",
      "MODULE_NOT_AVAILABLE",
      "SCAN_FAILED",
    ] as const) {
      const localPlugin = new MockDocumentScannerPlugin();
      localPlugin.scanImpl.mockRejectedValueOnce(pluginError(errCode, `Fallo ${errCode}`));
      const cam = makeCameraAdapterMock({ status: "ok", media_uri: `mem://tmp/fb_${errCode}.jpg` });
      const service = new DocumentScannerService(fileBridge, settingsRepo, cam, memoryCoordinator, {
        plugin: localPlugin,
        platform: "android",
        isOnline: true,
      });
      await service.warmupScannerModuleInBackground();

      const res = await service.scanDocument({ source: "scan_ticket" });
      expect(res).toEqual({
        status: "ok",
        media_uris: [`mem://tmp/fb_${errCode}.jpg`],
        engine: "camera",
        usedFallback: true,
        fallbackReason: errCode,
      });
      if (errCode === "UNSUPPORTED" || errCode === "PLAY_SERVICES_UNAVAILABLE") {
        expect(service.getState().state).toBe("unsupported");
      } else {
        expect(service.getState().state).toBe("ready");
      }
      expect((await settingsRepo.getAppSettings()).pending_camera_context).toBeNull();
    }

    // Offline sin módulo -> fallback inmediato sin llamar al plugin
    const camOffline = makeCameraAdapterMock({ status: "ok", media_uri: "mem://tmp/fb_offline.jpg" });
    const serviceOffline = new DocumentScannerService(
      fileBridge,
      settingsRepo,
      camOffline,
      memoryCoordinator,
      { plugin, platform: "android", isOnline: false }
    );
    plugin.scanImpl.mockClear();
    const offlineRes = await serviceOffline.scanDocument({ source: "fiscal_scan_ticket" });
    expect(offlineRes.usedFallback).toBe(true);
    expect(offlineRes.fallbackReason).toBe("offline_unavailable");
    expect(plugin.scanImpl).not.toHaveBeenCalled();
  });

  it("ingestRestoredScanPayload gestiona éxito multipágina, cancelado y limpieza parcial ante error", async () => {
    const cam = makeCameraAdapterMock();
    const service = new DocumentScannerService(fileBridge, settingsRepo, cam, memoryCoordinator, {
      plugin,
      platform: "android",
    });

    const importSpy = vi
      .spyOn(fileBridge, "importExternalTempFile")
      .mockResolvedValueOnce("mem://tmp/restored_1.jpg")
      .mockResolvedValueOnce("mem://tmp/restored_2.jpg")
      .mockResolvedValueOnce("mem://tmp/restored.pdf");

    const okRes = await service.ingestRestoredScanPayload({
      status: "ok",
      scannedImages: ["file:///tmp/1.jpg", "file:///tmp/2.jpg"],
      pdf: { uri: "file:///tmp/doc.pdf", pageCount: 2 },
      restoredAtMs: 12345,
    });
    expect(okRes).toEqual({
      status: "ok",
      mediaUris: ["mem://tmp/restored_1.jpg", "mem://tmp/restored_2.jpg"],
      pdfUri: "mem://tmp/restored.pdf",
      restoredAtMs: 12345,
    });

    const cancelRes = await service.ingestRestoredScanPayload({
      status: "cancelled",
      restoredAtMs: 12346,
    });
    expect(cancelRes).toEqual({ status: "cancelled", restoredAtMs: 12346 });

    // Error en la 2.ª página -> limpia la 1.ª importada con deleteTempMediaBatch
    importSpy.mockReset();
    importSpy
      .mockResolvedValueOnce("mem://tmp/partial_1.jpg")
      .mockRejectedValueOnce(new Error("DISK_FULL"));
    const deleteBatchSpy = vi.spyOn(fileBridge, "deleteTempMediaBatch");

    const errRes = await service.ingestRestoredScanPayload({
      status: "ok",
      scannedImages: ["file:///tmp/p1.jpg", "file:///tmp/p2.jpg"],
      restoredAtMs: 12347,
    });
    expect(errRes.status).toBe("error");
    expect(deleteBatchSpy).toHaveBeenCalledWith(["mem://tmp/partial_1.jpg", null]);
  });

  it("consumePendingScanResult y addRestoredScanListener delegan en Android y son no-op en Web", async () => {
    const webService = new DocumentScannerService(
      fileBridge,
      settingsRepo,
      makeCameraAdapterMock(),
      memoryCoordinator,
      { plugin, platform: "web" }
    );
    expect(await webService.consumePendingScanResult()).toBeNull();
    const webUnsub = webService.addRestoredScanListener(() => undefined);
    webUnsub();
    expect(plugin.consumePendingImpl).not.toHaveBeenCalled();

    const restoredPayload: NativeRestoredScanPayload = {
      status: "ok",
      scannedImages: ["file:///tmp/restored.jpg"],
      restoredAtMs: 99999,
    };
    plugin.consumePendingImpl.mockResolvedValueOnce({ result: restoredPayload });

    const androidService = new DocumentScannerService(
      fileBridge,
      settingsRepo,
      makeCameraAdapterMock(),
      memoryCoordinator,
      { plugin, platform: "android" }
    );
    expect(await androidService.consumePendingScanResult()).toEqual(restoredPayload);

    const received: NativeRestoredScanPayload[] = [];
    const unsub = androidService.addRestoredScanListener((p) => received.push(p));
    await new Promise((r) => setTimeout(r, 0));
    plugin.emitRestoredScan(restoredPayload);
    expect(received).toEqual([restoredPayload]);
    unsub();
    await new Promise((r) => setTimeout(r, 0));
    expect(plugin.restoredListeners.size).toBe(0);
  });
});
