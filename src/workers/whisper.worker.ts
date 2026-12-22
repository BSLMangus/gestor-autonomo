/// <reference lib="webworker" />
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";
import { WHISPER_CACHE_NAME, WHISPER_MODEL_ID } from "../features/voice/whisperEngineTypes";

/**
 * Dedicated Web Worker para Whisper Tiny en español (100 % local, WASM single-thread).
 * - CERO COOP/COEP y CERO SharedArrayBuffer (`numThreads = 1`, `proxy = false`).
 * - Runtime ONNX auto-hospedado en `/assets/whisper/wasm/ort-wasm-simd-threaded.{mjs,wasm}` (~14 MB).
 * - Cuantización confirmada: `{ encoder_model: "fp32", decoder_model_merged: "q4" }` (~65 MB).
 */

type WorkerRequest =
  | { id: number; op: "init_download" }
  | { id: number; op: "transcribe"; pcm: ArrayBuffer }
  | { id: number; op: "unload" };

type ProgressPayload = {
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  file?: string;
  phase: "model" | "loading" | "ready";
};

type WorkerResponse =
  | { id: number; type: "progress"; payload: ProgressPayload }
  | { id: number; type: "status"; message: string }
  | { id: number; type: "result"; ok: true; result: unknown }
  | { id: number; type: "result"; ok: false; code: string; message: string };

interface HfProgressEvent {
  status?: string;
  file?: string;
  loaded?: number;
  total?: number;
  progress?: number;
}

const WHISPER_DTYPE = {
  encoder_model: "fp32" as const,
  decoder_model_merged: "q4" as const,
};

let configured = false;
let transcriber: AutomaticSpeechRecognitionPipeline | null = null;
let loadingPromise: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function configureTransformersEnv(): void {
  if (configured) return;
  configured = true;

  env.allowLocalModels = false;
  env.allowRemoteModels = true;
  env.useBrowserCache = true;
  env.useWasmCache = true;
  env.cacheKey = WHISPER_CACHE_NAME;

  const customBaseUrl = import.meta.env.VITE_WHISPER_MODEL_BASE_URL?.trim();
  if (customBaseUrl) {
    env.remoteHost = customBaseUrl.endsWith("/") ? customBaseUrl : `${customBaseUrl}/`;
  }

  const wasmCfg = env.backends.onnx.wasm;
  if (wasmCfg) {
    wasmCfg.numThreads = 1;
    wasmCfg.proxy = false;
    const baseHref = self.location.href;
    wasmCfg.wasmPaths = {
      mjs: new URL("/assets/whisper/wasm/ort-wasm-simd-threaded.mjs", baseHref).toString(),
      wasm: new URL("/assets/whisper/wasm/ort-wasm-simd-threaded.wasm", baseHref).toString(),
    };
  }
}

function post(msg: WorkerResponse): void {
  self.postMessage(msg);
}

function formatWorkerError(err: unknown): { code: string; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (lower.includes("out of memory") || lower.includes("oom") || lower.includes("cannot allocate")) {
    return {
      code: "OOM",
      message: "Memoria insuficiente en el dispositivo para cargar el motor de voz local.",
    };
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror") || lower.includes("load failed")) {
    return {
      code: "NETWORK_ERROR",
      message: "No se pudo descargar el motor de voz offline. Comprueba tu conexión e inténtalo de nuevo.",
    };
  }
  if (lower.includes("webassembly") || lower.includes("wasm")) {
    return {
      code: "WASM_ERROR",
      message: "Este navegador no pudo inicializar WebAssembly para el motor de voz local.",
    };
  }
  return {
    code: "WHISPER_ERROR",
    message: raw || "Error inesperado en el motor de voz local.",
  };
}

async function ensurePipeline(requestId: number): Promise<AutomaticSpeechRecognitionPipeline> {
  if (transcriber) {
    return transcriber;
  }
  if (loadingPromise) {
    return loadingPromise;
  }

  configureTransformersEnv();

  const fileProgress = new Map<string, { loaded: number; total: number }>();

  const emitProgress = (file: string | undefined, phase: "model" | "loading" | "ready") => {
    let loadedBytes = 0;
    let totalBytes = 0;
    for (const entry of fileProgress.values()) {
      loadedBytes += entry.loaded;
      totalBytes += entry.total;
    }
    const percent =
      phase === "ready"
        ? 100
        : totalBytes > 0
          ? Math.min(99, Math.max(0, Math.round((loadedBytes / totalBytes) * 100)))
          : 0;
    post({
      id: requestId,
      type: "progress",
      payload: {
        percent,
        loadedBytes,
        totalBytes,
        file,
        phase,
      },
    });
  };

  loadingPromise = (async () => {
    const createPipeline = pipeline as unknown as (
      task: "automatic-speech-recognition",
      model: string,
      options: Record<string, unknown>
    ) => Promise<AutomaticSpeechRecognitionPipeline>;

    const instance = await createPipeline("automatic-speech-recognition", WHISPER_MODEL_ID, {
      device: "wasm",
      dtype: WHISPER_DTYPE,
      progress_callback: (ev: HfProgressEvent) => {
        const key = ev.file ?? "__default__";
        if (ev.status === "progress") {
          const total = typeof ev.total === "number" && ev.total > 0 ? ev.total : 0;
          const loaded = typeof ev.loaded === "number" && ev.loaded >= 0 ? ev.loaded : 0;
          if (total > 0) {
            fileProgress.set(key, { loaded: Math.min(loaded, total), total });
          }
          emitProgress(ev.file, "model");
        } else if (ev.status === "done") {
          const prev = fileProgress.get(key);
          if (prev && prev.total > 0) {
            fileProgress.set(key, { loaded: prev.total, total: prev.total });
          }
          emitProgress(ev.file, "loading");
        } else if (ev.status === "ready") {
          emitProgress(ev.file, "ready");
        }
      },
    });

    transcriber = instance;
    return instance;
  })();

  try {
    return await loadingPromise;
  } catch (err) {
    loadingPromise = null;
    throw err;
  }
}

async function disposePipeline(): Promise<void> {
  const current = transcriber;
  transcriber = null;
  loadingPromise = null;
  if (current && typeof current.dispose === "function") {
    await current.dispose().catch(() => undefined);
  }
}

let queue: Promise<void> = Promise.resolve();

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  queue = queue.then(async () => {
    try {
      if (req.op === "init_download") {
        post({ id: req.id, type: "status", message: "Preparando motor de voz offline..." });
        await ensurePipeline(req.id);
        post({
          id: req.id,
          type: "progress",
          payload: {
            percent: 100,
            loadedBytes: 0,
            totalBytes: 0,
            phase: "ready",
          },
        });
        post({ id: req.id, type: "result", ok: true, result: { ready: true } });
        return;
      }

      if (req.op === "transcribe") {
        const startedAt = Date.now();
        post({ id: req.id, type: "status", message: "Cargando motor de voz local..." });
        const pipe = await ensurePipeline(req.id);
        post({ id: req.id, type: "status", message: "Transcribiendo en tu dispositivo..." });
        const pcm = new Float32Array(req.pcm);
        if (pcm.length === 0) {
          post({
            id: req.id,
            type: "result",
            ok: true,
            result: { text: "", durationMs: Date.now() - startedAt },
          });
          return;
        }
        const output = await pipe(pcm, {
          language: "spanish",
          task: "transcribe",
          chunk_length_s: 30,
          stride_length_s: 5,
          return_timestamps: false,
        });
        const text = Array.isArray(output)
          ? output.map((item) => item.text ?? "").join(" ").trim()
          : (output?.text ?? "").trim();
        post({
          id: req.id,
          type: "result",
          ok: true,
          result: {
            text,
            durationMs: Date.now() - startedAt,
          },
        });
        return;
      }

      if (req.op === "unload") {
        await disposePipeline();
        post({ id: req.id, type: "result", ok: true, result: true });
      }
    } catch (err) {
      const formatted = formatWorkerError(err);
      post({
        id: req.id,
        type: "result",
        ok: false,
        code: formatted.code,
        message: formatted.message,
      });
    }
  });
};
