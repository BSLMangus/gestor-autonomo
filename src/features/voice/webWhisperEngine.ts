import {
  WHISPER_CACHE_NAME,
  WHISPER_ESTIMATED_BYTES,
  WHISPER_MODEL_ID,
  WHISPER_MODEL_READY_STORAGE_KEY,
  WHISPER_PREFER_LOCAL_STORAGE_KEY,
  WHISPER_RUNTIME_CACHE_NAME,
  WhisperEngineCancelledError,
  type WebWhisperEngine,
  type WhisperModelStatus,
  type WhisperProgressEvent,
  type WhisperTranscribeResult,
} from "./whisperEngineTypes";

const IDLE_RELEASE_MS = 120_000;
const TRANSCRIBE_TIMEOUT_MS = 120_000;
const RUNTIME_WASM_URLS = [
  "/assets/whisper/wasm/ort-wasm-simd-threaded.mjs",
  "/assets/whisper/wasm/ort-wasm-simd-threaded.wasm",
];

type WorkerResponse =
  | { id: number; type: "progress"; payload: WhisperProgressEvent }
  | { id: number; type: "status"; message: string }
  | { id: number; type: "result"; ok: true; result: unknown }
  | { id: number; type: "result"; ok: false; code: string; message: string };

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  onProgress?: (event: WhisperProgressEvent) => void;
  onStatus?: (message: string) => void;
  timeoutId?: ReturnType<typeof setTimeout>;
}

function safeGetLocalStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore storage access errors
  }
  return null;
}

class BrowserWhisperEngine implements WebWhisperEngine {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingCall>();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  isSupported(): boolean {
    return (
      typeof window !== "undefined" &&
      typeof Worker !== "undefined" &&
      typeof WebAssembly !== "undefined" &&
      typeof caches !== "undefined"
    );
  }

  private getPreferLocal(): boolean {
    return safeGetLocalStorage()?.getItem(WHISPER_PREFER_LOCAL_STORAGE_KEY) === "1";
  }

  setPreferLocalWhenOnline(value: boolean): void {
    const store = safeGetLocalStorage();
    if (!store) return;
    if (value) {
      store.setItem(WHISPER_PREFER_LOCAL_STORAGE_KEY, "1");
    } else {
      store.removeItem(WHISPER_PREFER_LOCAL_STORAGE_KEY);
    }
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleRelease(): void {
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.pending.size === 0) {
        this.terminateWorker(null);
      }
    }, IDLE_RELEASE_MS);
  }

  private terminateWorker(rejectReason: Error | null): void {
    this.clearIdleTimer();
    const active = this.worker;
    this.worker = null;
    if (active) {
      active.onmessage = null;
      active.onerror = null;
      active.onmessageerror = null;
      try {
        active.terminate();
      } catch {
        // ignore terminate error
      }
    }

    const calls = Array.from(this.pending.values());
    this.pending.clear();
    for (const call of calls) {
      if (call.timeoutId !== undefined) {
        clearTimeout(call.timeoutId);
      }
      if (rejectReason) {
        call.reject(rejectReason);
      } else {
        call.reject(new WhisperEngineCancelledError("Motor de voz liberado por inactividad."));
      }
    }
  }

  private ensureWorker(): Worker {
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(new URL("../../workers/whisper.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (!msg || typeof msg.id !== "number") return;
      const call = this.pending.get(msg.id);
      if (!call) return;

      if (msg.type === "progress") {
        call.onProgress?.(msg.payload);
        return;
      }
      if (msg.type === "status") {
        call.onStatus?.(msg.message);
        return;
      }
      if (msg.type === "result") {
        this.pending.delete(msg.id);
        if (call.timeoutId !== undefined) {
          clearTimeout(call.timeoutId);
        }
        if (msg.ok) {
          call.resolve(msg.result);
        } else {
          call.reject(new Error(msg.message || "Error en el motor de voz local."));
        }
        if (this.pending.size === 0) {
          this.scheduleIdleRelease();
        }
      }
    };
    worker.onerror = () => {
      this.terminateWorker(
        new Error(
          "El motor de voz local se detuvo inesperadamente (posible falta de memoria). Puedes reintentar."
        )
      );
    };
    worker.onmessageerror = () => {
      this.terminateWorker(
        new Error("Error de comunicación con el motor de voz local. Inténtalo de nuevo.")
      );
    };
    this.worker = worker;
    return worker;
  }

  private callWorker(
    payload: Record<string, unknown>,
    options?: {
      transfer?: Transferable[];
      onProgress?: (event: WhisperProgressEvent) => void;
      onStatus?: (message: string) => void;
      timeoutMs?: number;
    }
  ): Promise<unknown> {
    this.clearIdleTimer();
    const worker = this.ensureWorker();
    const id = this.nextId++;

    return new Promise((resolve, reject) => {
      const entry: PendingCall = {
        resolve,
        reject,
        onProgress: options?.onProgress,
        onStatus: options?.onStatus,
      };
      if (options?.timeoutMs && options.timeoutMs > 0) {
        entry.timeoutId = setTimeout(() => {
          if (!this.pending.has(id)) return;
          this.terminateWorker(
            new Error("La transcripción tardó demasiado y se canceló para proteger el dispositivo.")
          );
        }, options.timeoutMs);
      }
      this.pending.set(id, entry);
      try {
        worker.postMessage({ id, ...payload }, options?.transfer ?? []);
      } catch (err) {
        this.pending.delete(id);
        if (entry.timeoutId !== undefined) {
          clearTimeout(entry.timeoutId);
        }
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private async inspectCache(): Promise<{ hasModelOnnx: boolean; measuredBytes: number }> {
    if (typeof caches === "undefined") {
      return { hasModelOnnx: false, measuredBytes: 0 };
    }
    try {
      const cache = await caches.open(WHISPER_CACHE_NAME);
      const keys = await cache.keys();
      let hasEncoder = false;
      let hasDecoder = false;
      let measuredBytes = 0;

      for (const req of keys) {
        const url = req.url.toLowerCase();
        if (!url.includes("whisper-tiny")) continue;
        if (url.includes("encoder_model") && url.endsWith(".onnx")) {
          hasEncoder = true;
        }
        if (url.includes("decoder_model_merged") && url.endsWith(".onnx")) {
          hasDecoder = true;
        }
        const res = await cache.match(req);
        const contentLength = Number(res?.headers.get("content-length") ?? "0");
        if (Number.isFinite(contentLength) && contentLength > 0) {
          measuredBytes += contentLength;
        }
      }

      return {
        hasModelOnnx: hasEncoder && hasDecoder,
        measuredBytes,
      };
    } catch {
      return { hasModelOnnx: false, measuredBytes: 0 };
    }
  }

  async getStatus(): Promise<WhisperModelStatus> {
    if (!this.isSupported()) {
      return {
        supported: false,
        downloaded: false,
        estimatedSizeBytes: WHISPER_ESTIMATED_BYTES,
        preferLocalWhenOnline: false,
        modelId: WHISPER_MODEL_ID,
      };
    }

    const flagReady = safeGetLocalStorage()?.getItem(WHISPER_MODEL_READY_STORAGE_KEY) === "1";
    const { hasModelOnnx, measuredBytes } = await this.inspectCache();

    // Protege contra purga silenciosa de caché en Safari iOS
    if (flagReady && !hasModelOnnx) {
      safeGetLocalStorage()?.removeItem(WHISPER_MODEL_READY_STORAGE_KEY);
    } else if (!flagReady && hasModelOnnx) {
      safeGetLocalStorage()?.setItem(WHISPER_MODEL_READY_STORAGE_KEY, "1");
    }

    return {
      supported: true,
      downloaded: hasModelOnnx,
      estimatedSizeBytes: measuredBytes > 0 ? measuredBytes : WHISPER_ESTIMATED_BYTES,
      preferLocalWhenOnline: this.getPreferLocal(),
      modelId: WHISPER_MODEL_ID,
    };
  }

  private async warmRuntimeWasmCache(
    onProgress?: (event: WhisperProgressEvent) => void
  ): Promise<void> {
    if (typeof caches === "undefined") return;
    try {
      const cache = await caches.open(WHISPER_RUNTIME_CACHE_NAME);
      for (const url of RUNTIME_WASM_URLS) {
        const existing = await cache.match(url);
        if (existing) continue;
        onProgress?.({
          percent: 0,
          loadedBytes: 0,
          totalBytes: 0,
          file: url.split("/").pop(),
          phase: "runtime",
        });
        const response = await fetch(url);
        if (response.ok) {
          await cache.put(url, response.clone());
        }
      }
    } catch {
      // El runtime se cacheará igualmente vía runtimeCaching o env.useWasmCache
    }
  }

  async downloadModel(
    onProgress?: (event: WhisperProgressEvent) => void
  ): Promise<WhisperModelStatus> {
    if (!this.isSupported()) {
      throw new Error("Este navegador no soporta el motor de voz offline.");
    }

    await this.warmRuntimeWasmCache(onProgress);
    await this.callWorker(
      { op: "init_download" },
      {
        onProgress,
      }
    );

    safeGetLocalStorage()?.setItem(WHISPER_MODEL_READY_STORAGE_KEY, "1");
    return this.getStatus();
  }

  cancelActiveOperation(): void {
    this.terminateWorker(new WhisperEngineCancelledError());
  }

  async transcribePcm16k(
    pcm: Float32Array,
    onStatus?: (message: string) => void
  ): Promise<WhisperTranscribeResult> {
    if (!this.isSupported()) {
      throw new Error("Este navegador no soporta la transcripción local Whisper.");
    }

    const transferable = pcm.slice();
    const result = (await this.callWorker(
      { op: "transcribe", pcm: transferable.buffer },
      {
        transfer: [transferable.buffer],
        onStatus,
        timeoutMs: TRANSCRIBE_TIMEOUT_MS,
      }
    )) as WhisperTranscribeResult;

    return {
      text: result?.text ?? "",
      durationMs: result?.durationMs ?? 0,
    };
  }

  async deleteCache(): Promise<void> {
    this.terminateWorker(new WhisperEngineCancelledError("Caché del motor de voz eliminada."));
    safeGetLocalStorage()?.removeItem(WHISPER_MODEL_READY_STORAGE_KEY);
    if (typeof caches !== "undefined") {
      try {
        const cache = await caches.open(WHISPER_CACHE_NAME);
        const keys = await cache.keys();
        let remaining = 0;
        for (const req of keys) {
          const url = req.url.toLowerCase();
          if (url.includes("whisper-tiny") || url.includes("ort-wasm")) {
            await cache.delete(req);
          } else {
            remaining += 1;
          }
        }
        if (remaining === 0) {
          await caches.delete(WHISPER_CACHE_NAME);
        }
      } catch {
        // ignore cache deletion errors
      }
      try {
        await caches.delete(WHISPER_RUNTIME_CACHE_NAME);
      } catch {
        // ignore runtime cache deletion errors
      }
    }
  }

  async releaseWorker(): Promise<void> {
    this.terminateWorker(null);
  }
}

export function createWebWhisperEngine(): WebWhisperEngine {
  return new BrowserWhisperEngine();
}
