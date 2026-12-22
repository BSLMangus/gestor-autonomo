import type {
  WebWhisperEngine,
  WhisperModelStatus,
  WhisperProgressEvent,
  WhisperTranscribeResult,
} from "./whisperEngineTypes";

const UNSUPPORTED_STATUS: WhisperModelStatus = {
  supported: false,
  downloaded: false,
  estimatedSizeBytes: 0,
  preferLocalWhenOnline: false,
  modelId: "",
};

/**
 * Stub vacío para Capacitor (Android/iOS): garantiza que ni @huggingface/transformers
 * ni onnxruntime-web ni whisper.worker entren jamás en el bundle nativo.
 */
class NoopWhisperEngine implements WebWhisperEngine {
  isSupported(): boolean {
    return false;
  }

  async getStatus(): Promise<WhisperModelStatus> {
    return { ...UNSUPPORTED_STATUS };
  }

  setPreferLocalWhenOnline(_value: boolean): void {
    // No-op en nativo
  }

  async downloadModel(
    _onProgress?: (event: WhisperProgressEvent) => void
  ): Promise<WhisperModelStatus> {
    throw new Error("El motor de voz local Whisper solo está disponible en la PWA Web.");
  }

  cancelActiveOperation(): void {
    // No-op en nativo
  }

  async transcribePcm16k(
    _pcm: Float32Array,
    _onStatus?: (message: string) => void
  ): Promise<WhisperTranscribeResult> {
    throw new Error("El motor de voz local Whisper solo está disponible en la PWA Web.");
  }

  async deleteCache(): Promise<void> {
    // No-op en nativo
  }

  async releaseWorker(): Promise<void> {
    // No-op en nativo
  }
}

export function createWebWhisperEngine(): WebWhisperEngine {
  return new NoopWhisperEngine();
}
