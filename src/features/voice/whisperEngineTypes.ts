export const WHISPER_MODEL_ID = "onnx-community/whisper-tiny";
export const WHISPER_ESTIMATED_BYTES = 65 * 1024 * 1024;
export const WHISPER_CACHE_NAME = "transformers-cache";
export const WHISPER_RUNTIME_CACHE_NAME = "obralocal-whisper-runtime-v1";

export const WHISPER_MODEL_READY_STORAGE_KEY = "obralocal_whisper_model_ready_v1";
export const WHISPER_PREFER_LOCAL_STORAGE_KEY = "obralocal_whisper_prefer_local_v1";

export interface WhisperModelStatus {
  supported: boolean;
  downloaded: boolean;
  estimatedSizeBytes: number;
  preferLocalWhenOnline: boolean;
  modelId: string;
}

export interface WhisperProgressEvent {
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  file?: string;
  phase: "runtime" | "model" | "loading" | "ready";
}

export interface WhisperTranscribeResult {
  text: string;
  durationMs: number;
}

export class WhisperEngineCancelledError extends Error {
  readonly code = "CANCELLED";

  constructor(message = "Operación cancelada por el usuario.") {
    super(message);
    this.name = "WhisperEngineCancelledError";
  }
}

export interface WebWhisperEngine {
  isSupported(): boolean;
  getStatus(): Promise<WhisperModelStatus>;
  setPreferLocalWhenOnline(value: boolean): void;
  downloadModel(onProgress?: (event: WhisperProgressEvent) => void): Promise<WhisperModelStatus>;
  cancelActiveOperation(): void;
  transcribePcm16k(
    pcm: Float32Array,
    onStatus?: (message: string) => void
  ): Promise<WhisperTranscribeResult>;
  deleteCache(): Promise<void>;
  releaseWorker(): Promise<void>;
}
