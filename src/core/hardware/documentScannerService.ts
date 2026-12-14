import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type {
  DocumentCategory,
  LocalFileBridge,
  MemoryCoordinator,
  PendingCameraContext,
} from "../contracts/types";
import type { SettingsRepository } from "../db/repositories/settingsRepo";
import type { CameraAdapter } from "./cameraAdapter";

export type DocumentScannerModuleState =
  | "idle"
  | "checking"
  | "downloading"
  | "ready"
  | "unsupported"
  | "offline_unavailable"
  | "web_fallback";

export interface DocumentScannerStateSnapshot {
  state: DocumentScannerModuleState;
  downloadProgressPercent: number | null;
}

export interface NativeDocumentScannerScanOptions {
  galleryImportAllowed?: boolean;
  pageLimit?: number;
  resultFormats?: "JPEG" | "PDF" | "JPEG_PDF";
  scannerMode?: "FULL" | "BASE" | "BASE_WITH_FILTER";
}

export interface NativeDocumentScannerScanResult {
  scannedImages: string[];
  pdf?: { uri: string; pageCount: number };
}

export interface NativeDocumentScannerAvailabilityResult {
  available: boolean;
  playServicesAvailable: boolean;
  reason?: string;
}

export interface NativeDocumentScannerInstallResult {
  alreadyInstalled: boolean;
}

export interface NativeDocumentScannerInstallProgressEvent {
  state: number;
  progress?: number;
}

export type NativeRestoredScanPayload =
  | {
      status: "ok";
      scannedImages: string[];
      pdf?: { uri: string; pageCount: number };
      restoredAtMs: number;
    }
  | {
      status: "cancelled";
      restoredAtMs: number;
    }
  | {
      status: "error";
      code: string;
      message: string;
      restoredAtMs: number;
    };

export interface NativeDocumentScannerPlugin {
  isGoogleDocumentScannerModuleAvailable(): Promise<NativeDocumentScannerAvailabilityResult>;
  installGoogleDocumentScannerModule(): Promise<NativeDocumentScannerInstallResult>;
  scanDocument(
    options?: NativeDocumentScannerScanOptions
  ): Promise<NativeDocumentScannerScanResult>;
  consumePendingScanResult(): Promise<{ result: NativeRestoredScanPayload | null }>;
  addListener(
    eventName: "googleDocumentScannerModuleInstallProgress",
    listenerFunc: (event: NativeDocumentScannerInstallProgressEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "scanRestoredResult",
    listenerFunc: (payload: NativeRestoredScanPayload) => void
  ): Promise<PluginListenerHandle>;
}

const NativeDocumentScanner = registerPlugin<NativeDocumentScannerPlugin>("DocumentScanner");

// Google Play Services ModuleInstallStatusUpdate.InstallState terminal constants
const INSTALL_STATE_CANCELED = 3;
const INSTALL_STATE_COMPLETED = 4;
const INSTALL_STATE_FAILED = 5;

export interface DocumentScannerServiceDeps {
  plugin?: NativeDocumentScannerPlugin;
  platform?: string | (() => string);
  isOnline?: boolean | (() => boolean);
  addOnlineListener?: (cb: () => void) => () => void;
}

export interface DocumentScanRequest {
  source: PendingCameraContext["source"];
  threadId?: string | null;
  activeJobId?: string | null;
  actaId?: string | null;
  preselectedCategory?: DocumentCategory | null;
  appendTempUris?: string[];
  returnRouteHash?: string | null;
  galleryImportAllowed?: boolean;
  pageLimit?: number;
  resultFormats?: "JPEG" | "PDF" | "JPEG_PDF";
  scannerMode?: "FULL" | "BASE" | "BASE_WITH_FILTER";
}

export type DocumentScanResult =
  | {
      status: "ok";
      media_uris: string[];
      pdf_uri?: string | null;
      engine: "document_scanner" | "camera";
      usedFallback: boolean;
      fallbackReason?: string;
    }
  | {
      status: "cancelled";
      engine: "document_scanner" | "camera";
      usedFallback: boolean;
      fallbackReason?: string;
    }
  | {
      status: "permission_denied";
      engine: "camera";
      usedFallback: true;
      fallbackReason: string;
    }
  | {
      status: "error";
      reason: string;
      engine: "document_scanner" | "camera";
      usedFallback: boolean;
      fallbackReason?: string;
    };

export type IngestRestoredScanResult =
  | {
      status: "ok";
      mediaUris: string[];
      pdfUri: string | null;
      restoredAtMs: number;
    }
  | {
      status: "cancelled";
      restoredAtMs: number;
    }
  | {
      status: "error";
      code: string;
      message: string;
      restoredAtMs: number;
    };

function extractPluginError(err: unknown): { code: string; message: string } {
  if (err && typeof err === "object") {
    const record = err as { code?: unknown; message?: unknown };
    const message =
      typeof record.message === "string"
        ? record.message
        : err instanceof Error
          ? err.message
          : String(err);
    const code = typeof record.code === "string" ? record.code.trim().toUpperCase() : "";
    return { code, message };
  }
  return { code: "", message: String(err) };
}

function defaultAddOnlineListener(cb: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  const handler = () => {
    window.removeEventListener("online", handler);
    cb();
  };
  window.addEventListener("online", handler);
  return () => {
    window.removeEventListener("online", handler);
  };
}

/**
 * Orquesta Google ML Kit Document Scanner en Android con descarga silenciosa,
 * liberación previa de LLM en RAM, recuperación Process Death y fallback a CameraAdapter.
 */
export class DocumentScannerService {
  private readonly plugin: NativeDocumentScannerPlugin;
  private readonly resolvePlatform: () => string;
  private readonly resolveIsOnline: () => boolean;
  private readonly addOnlineListener: (cb: () => void) => () => void;

  private stateSnapshot: DocumentScannerStateSnapshot = {
    state: "idle",
    downloadProgressPercent: null,
  };
  private readonly listeners = new Set<(snapshot: DocumentScannerStateSnapshot) => void>();
  private warmupInFlight: Promise<DocumentScannerModuleState> | null = null;
  private removeOnlineRetryListener: (() => void) | null = null;
  private installProgressHandle: PluginListenerHandle | null = null;

  constructor(
    private readonly fileBridge: LocalFileBridge,
    private readonly settingsRepo: SettingsRepository,
    private readonly cameraAdapter: CameraAdapter,
    private readonly memoryCoordinator?: MemoryCoordinator,
    deps: DocumentScannerServiceDeps = {}
  ) {
    this.plugin = deps.plugin ?? NativeDocumentScanner;
    const platformDep = deps.platform;
    this.resolvePlatform =
      typeof platformDep === "function"
        ? platformDep
        : typeof platformDep === "string"
          ? () => platformDep
          : () => Capacitor.getPlatform();
    const onlineDep = deps.isOnline;
    this.resolveIsOnline =
      typeof onlineDep === "function"
        ? onlineDep
        : typeof onlineDep === "boolean"
          ? () => onlineDep
          : () => (typeof navigator !== "undefined" ? navigator.onLine : true);
    this.addOnlineListener = deps.addOnlineListener ?? defaultAddOnlineListener;
  }

  get downloadProgressPercent(): number | null {
    return this.stateSnapshot.downloadProgressPercent;
  }

  getState(): DocumentScannerStateSnapshot {
    return this.stateSnapshot;
  }

  subscribe(cb: (snapshot: DocumentScannerStateSnapshot) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private setState(
    state: DocumentScannerModuleState,
    downloadProgressPercent: number | null = null
  ): void {
    if (
      this.stateSnapshot.state === state &&
      this.stateSnapshot.downloadProgressPercent === downloadProgressPercent
    ) {
      return;
    }
    this.stateSnapshot = { state, downloadProgressPercent };
    for (const cb of this.listeners) {
      try {
        cb(this.stateSnapshot);
      } catch {
        // Ignore subscriber failure
      }
    }
  }

  private isAndroid(): boolean {
    return this.resolvePlatform() === "android";
  }

  private clearOnlineRetryListener(): void {
    if (this.removeOnlineRetryListener) {
      try {
        this.removeOnlineRetryListener();
      } catch {
        // Ignore cleanup failure
      }
      this.removeOnlineRetryListener = null;
    }
  }

  private registerSingleOnlineRetry(): void {
    if (this.removeOnlineRetryListener) {
      return;
    }
    this.removeOnlineRetryListener = this.addOnlineListener(() => {
      this.clearOnlineRetryListener();
      void this.warmupScannerModuleInBackground();
    });
  }

  private async clearInstallProgressHandle(): Promise<void> {
    const handle = this.installProgressHandle;
    this.installProgressHandle = null;
    if (handle) {
      await handle.remove().catch(() => undefined);
    }
  }

  /**
   * Comprueba disponibilidad del módulo ML Kit en Android y dispara su descarga en segundo plano.
   * No bloquea el arranque ni lanza excepciones no capturadas.
   */
  warmupScannerModuleInBackground(): Promise<DocumentScannerModuleState> {
    if (this.warmupInFlight) {
      return this.warmupInFlight;
    }

    const current = this.stateSnapshot.state;
    if (
      current === "ready" ||
      current === "unsupported" ||
      current === "web_fallback" ||
      current === "downloading"
    ) {
      return Promise.resolve(current);
    }

    const run = this.executeWarmup().finally(() => {
      this.warmupInFlight = null;
    });
    this.warmupInFlight = run;
    return run;
  }

  private async executeWarmup(): Promise<DocumentScannerModuleState> {
    try {
      if (!this.isAndroid()) {
        this.setState("web_fallback", null);
        return "web_fallback";
      }

      this.setState("checking", null);
      const avail = await this.plugin.isGoogleDocumentScannerModuleAvailable();

      if (avail.available) {
        this.clearOnlineRetryListener();
        this.setState("ready", null);
        return "ready";
      }

      if (!avail.playServicesAvailable || avail.reason === "UNSUPPORTED") {
        this.clearOnlineRetryListener();
        this.setState("unsupported", null);
        return "unsupported";
      }

      if (!this.resolveIsOnline()) {
        this.setState("offline_unavailable", null);
        this.registerSingleOnlineRetry();
        return "offline_unavailable";
      }

      await this.clearInstallProgressHandle();
      this.setState("downloading", null);

      let listenerDetached = false;
      const handle = await this.plugin.addListener(
        "googleDocumentScannerModuleInstallProgress",
        (event) => {
          if (listenerDetached) return;
          if (event.state === INSTALL_STATE_COMPLETED) {
            listenerDetached = true;
            this.clearOnlineRetryListener();
            this.setState("ready", null);
            void this.clearInstallProgressHandle();
            return;
          }
          if (
            event.state === INSTALL_STATE_CANCELED ||
            event.state === INSTALL_STATE_FAILED
          ) {
            listenerDetached = true;
            this.setState("offline_unavailable", null);
            this.registerSingleOnlineRetry();
            void this.clearInstallProgressHandle();
            return;
          }
          if (typeof event.progress === "number" && Number.isFinite(event.progress)) {
            const clamped = Math.max(0, Math.min(100, Math.round(event.progress)));
            if (this.stateSnapshot.state === "downloading") {
              this.setState("downloading", clamped);
            }
          }
        }
      );

      if (listenerDetached) {
        await handle.remove().catch(() => undefined);
      } else {
        this.installProgressHandle = handle;
      }

      const installRes = await this.plugin.installGoogleDocumentScannerModule();
      if (installRes.alreadyInstalled) {
        listenerDetached = true;
        await this.clearInstallProgressHandle();
        this.clearOnlineRetryListener();
        this.setState("ready", null);
        return "ready";
      }

      return this.stateSnapshot.state;
    } catch (err) {
      await this.clearInstallProgressHandle();
      const { code } = extractPluginError(err);
      if (code === "UNSUPPORTED" || code === "PLAY_SERVICES_UNAVAILABLE") {
        this.clearOnlineRetryListener();
        this.setState("unsupported", null);
        return "unsupported";
      }
      this.setState("offline_unavailable", null);
      this.registerSingleOnlineRetry();
      return "offline_unavailable";
    }
  }

  private async importScannedAssets(
    scannedImages: string[],
    pdf?: { uri: string; pageCount: number }
  ): Promise<{ mediaUris: string[]; pdfUri: string | null }> {
    const importedMediaUris: string[] = [];
    let importedPdfUri: string | null = null;
    try {
      for (const uri of scannedImages) {
        if (!uri) continue;
        const imported = await this.fileBridge.importExternalTempFile(uri, "jpg");
        importedMediaUris.push(imported);
      }
      if (pdf?.uri) {
        importedPdfUri = await this.fileBridge.importExternalTempFile(pdf.uri, "pdf");
      }
      return { mediaUris: importedMediaUris, pdfUri: importedPdfUri };
    } catch (err) {
      await this.fileBridge
        .deleteTempMediaBatch([...importedMediaUris, importedPdfUri])
        .catch(() => undefined);
      throw err;
    }
  }

  private async fallbackToCamera(
    request: DocumentScanRequest,
    fallbackReason: string
  ): Promise<DocumentScanResult> {
    const hasArchiveExtra =
      Boolean(request.preselectedCategory) ||
      Boolean(request.appendTempUris && request.appendTempUris.length > 0);
    const capture = hasArchiveExtra
      ? await this.cameraAdapter.captureOrPick(
          request.source,
          request.threadId ?? null,
          request.activeJobId ?? null,
          request.actaId ?? null,
          request.returnRouteHash ?? null,
          {
            preselectedCategory: request.preselectedCategory ?? null,
            appendTempUris: request.appendTempUris,
          }
        )
      : await this.cameraAdapter.captureOrPick(
          request.source,
          request.threadId ?? null,
          request.activeJobId ?? null,
          request.actaId ?? null,
          request.returnRouteHash ?? null
        );
    if (capture.status === "ok") {
      return {
        status: "ok",
        media_uris: [capture.media_uri],
        engine: "camera",
        usedFallback: true,
        fallbackReason,
      };
    }
    if (capture.status === "cancelled") {
      return {
        status: "cancelled",
        engine: "camera",
        usedFallback: true,
        fallbackReason,
      };
    }
    if (capture.status === "permission_denied") {
      return {
        status: "permission_denied",
        engine: "camera",
        usedFallback: true,
        fallbackReason,
      };
    }
    return {
      status: "error",
      reason: capture.reason,
      engine: "camera",
      usedFallback: true,
      fallbackReason,
    };
  }

  /**
   * Lanza el escáner documental ML Kit si está disponible en Android; de lo contrario,
   * realiza fallback automático e inmediato a CameraAdapter.
   */
  async scanDocument(request: DocumentScanRequest): Promise<DocumentScanResult> {
    const currentState = this.stateSnapshot.state;

    if (!this.isAndroid()) {
      return this.fallbackToCamera(request, "web_fallback");
    }
    if (currentState === "unsupported") {
      return this.fallbackToCamera(request, "unsupported");
    }
    if (currentState === "downloading") {
      return this.fallbackToCamera(request, "module_downloading");
    }
    if (
      currentState === "offline_unavailable" ||
      (!this.resolveIsOnline() && (currentState === "idle" || currentState === "checking"))
    ) {
      return this.fallbackToCamera(request, "offline_unavailable");
    }

    if (this.memoryCoordinator) {
      await this.memoryCoordinator.releaseLlmIfLoaded().catch(() => undefined);
    }

    const returnRouteHash =
      request.returnRouteHash ??
      (typeof window !== "undefined" ? window.location.hash || null : null);

    const pendingContext: PendingCameraContext = {
      source: request.source,
      engine: "document_scanner",
      thread_id: request.threadId ?? null,
      active_job_id: request.activeJobId ?? null,
      ...(request.actaId ? { acta_id: request.actaId } : {}),
      ...(request.preselectedCategory
        ? { preselected_category: request.preselectedCategory }
        : {}),
      ...(request.appendTempUris && request.appendTempUris.length > 0
        ? { append_temp_uris: request.appendTempUris }
        : {}),
      return_route_hash: returnRouteHash,
      started_at_ms: Date.now(),
    };

    let scanResult: NativeDocumentScannerScanResult;
    let pluginFallbackReason: string | null = null;

    await this.settingsRepo.setPendingCameraContext(pendingContext);
    try {
      scanResult = await this.plugin.scanDocument({
        galleryImportAllowed: request.galleryImportAllowed ?? true,
        pageLimit: request.pageLimit ?? 5,
        resultFormats: request.resultFormats ?? "JPEG",
        scannerMode: request.scannerMode ?? "FULL",
      });
    } catch (err) {
      const { code } = extractPluginError(err);
      if (code === "SCAN_CANCELLED") {
        return {
          status: "cancelled",
          engine: "document_scanner",
          usedFallback: false,
        };
      }
      if (code === "UNSUPPORTED" || code === "PLAY_SERVICES_UNAVAILABLE") {
        this.clearOnlineRetryListener();
        this.setState("unsupported", null);
        pluginFallbackReason = code;
      } else if (
        code === "MODULE_NOT_AVAILABLE" ||
        code === "SCAN_START_FAILED" ||
        code === "SCAN_FAILED"
      ) {
        pluginFallbackReason = code;
      } else {
        pluginFallbackReason = code || "SCAN_FAILED";
      }
      scanResult = { scannedImages: [] };
    } finally {
      await this.settingsRepo.setPendingCameraContext(null).catch(() => undefined);
    }

    if (pluginFallbackReason !== null) {
      return this.fallbackToCamera(request, pluginFallbackReason);
    }

    try {
      const imported = await this.importScannedAssets(scanResult.scannedImages ?? [], scanResult.pdf);
      if (imported.mediaUris.length === 0 && !imported.pdfUri) {
        return this.fallbackToCamera(request, "SCAN_FAILED");
      }
      return {
        status: "ok",
        media_uris: imported.mediaUris,
        ...(imported.pdfUri ? { pdf_uri: imported.pdfUri } : {}),
        engine: "document_scanner",
        usedFallback: false,
      };
    } catch (err) {
      return {
        status: "error",
        reason: err instanceof Error ? err.message : String(err),
        engine: "document_scanner",
        usedFallback: false,
      };
    }
  }

  /**
   * Consulta y consume de forma atómica un resultado de escaneo pendiente tras Process Death.
   */
  async consumePendingScanResult(): Promise<NativeRestoredScanPayload | null> {
    if (!this.isAndroid()) {
      return null;
    }
    try {
      const res = await this.plugin.consumePendingScanResult();
      return res?.result ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Suscribe al evento nativo `scanRestoredResult` emitido tras Android Process Death.
   */
  addRestoredScanListener(cb: (payload: NativeRestoredScanPayload) => void): () => void {
    if (!this.isAndroid()) {
      return () => undefined;
    }
    let active = true;
    let resolvedHandle: PluginListenerHandle | null = null;
    void this.plugin
      .addListener("scanRestoredResult", (payload) => {
        if (active) {
          cb(payload);
        }
      })
      .then((handle) => {
        if (!active) {
          void handle.remove().catch(() => undefined);
          return;
        }
        resolvedHandle = handle;
      })
      .catch(() => undefined);

    return () => {
      active = false;
      if (resolvedHandle) {
        void resolvedHandle.remove().catch(() => undefined);
        resolvedHandle = null;
      }
    };
  }

  /**
   * Normaliza e importa todas las páginas/PDF de un payload restaurado tras Process Death,
   * limpiando los temporales ya importados si falla algún archivo intermedio.
   */
  async ingestRestoredScanPayload(
    payload: NativeRestoredScanPayload
  ): Promise<IngestRestoredScanResult> {
    if (payload.status === "cancelled") {
      return {
        status: "cancelled",
        restoredAtMs: payload.restoredAtMs,
      };
    }
    if (payload.status === "error") {
      return {
        status: "error",
        code: payload.code,
        message: payload.message,
        restoredAtMs: payload.restoredAtMs,
      };
    }

    try {
      const imported = await this.importScannedAssets(payload.scannedImages ?? [], payload.pdf);
      if (imported.mediaUris.length === 0 && !imported.pdfUri) {
        return {
          status: "error",
          code: "EMPTY_SCAN_RESULT",
          message: "El escaneo restaurado no contenía imágenes ni PDF.",
          restoredAtMs: payload.restoredAtMs,
        };
      }
      return {
        status: "ok",
        mediaUris: imported.mediaUris,
        pdfUri: imported.pdfUri,
        restoredAtMs: payload.restoredAtMs,
      };
    } catch (err) {
      return {
        status: "error",
        code: "SCAN_RESTORE_IMPORT_FAILED",
        message: err instanceof Error ? err.message : String(err),
        restoredAtMs: payload.restoredAtMs,
      };
    }
  }
}
