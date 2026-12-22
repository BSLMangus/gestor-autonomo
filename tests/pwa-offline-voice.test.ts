import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CapacitorVoiceInputAdapter } from "../src/core/hardware/voiceAdapter";
import { resampleChannelsTo16kMono } from "../src/features/voice/audioDecoder";
import {
  formatDurationMmSs,
  selectSupportedAudioMimeType,
} from "../src/features/voice/audioRecorder";
import { createWebWhisperEngine as createNoopWhisperEngine } from "../src/features/voice/noopWhisperEngine";
import {
  OFFLINE_VOICE_NOTES_STORAGE_KEY,
  OfflineVoiceNoteQueue,
  type KeyValueStorageLike,
  type VoiceAudioFileStore,
} from "../src/features/voice/offlineVoiceQueue";
import { applyWebVoiceCspToHtml } from "../src/features/voice/webVoiceCsp";

function createMemoryStorage(): KeyValueStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function createMemoryFileStore(): VoiceAudioFileStore & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    async writeDocumentBytes(bytes, relativeDestPath) {
      files.set(relativeDestPath, bytes.slice());
    },
    async readDocumentBytes(relativePath) {
      const data = files.get(relativePath);
      if (!data) throw new Error(`File not found: ${relativePath}`);
      return data.slice();
    },
    async deleteDocumentFile(relativePath) {
      files.delete(relativePath);
    },
    async deleteDocumentDirectory(relativeDirPath) {
      const prefix = `${relativeDirPath}/`;
      for (const key of Array.from(files.keys())) {
        if (key === relativeDirPath || key.startsWith(prefix)) {
          files.delete(key);
        }
      }
    },
  };
}

describe("PWA Voz Offline (OPFS + Whisper Tiny): MIME, PCM, cola, CSP y aislamiento Capacitor", () => {
  it("selectSupportedAudioMimeType elige opus/webm en Android Chrome, mp4 en Safari iOS y ogg en Firefox", () => {
    // Android Chrome
    expect(
      selectSupportedAudioMimeType((mime) => mime === "audio/webm;codecs=opus" || mime === "audio/webm")
    ).toEqual({ mimeType: "audio/webm;codecs=opus", ext: "webm" });

    // Safari iOS
    expect(
      selectSupportedAudioMimeType((mime) => mime === "audio/mp4;codecs=mp4a.40.2" || mime === "audio/mp4")
    ).toEqual({ mimeType: "audio/mp4;codecs=mp4a.40.2", ext: "m4a" });

    expect(selectSupportedAudioMimeType((mime) => mime === "audio/mp4")).toEqual({
      mimeType: "audio/mp4",
      ext: "m4a",
    });

    // Firefox fallback
    expect(selectSupportedAudioMimeType((mime) => mime === "audio/ogg;codecs=opus")).toEqual({
      mimeType: "audio/ogg;codecs=opus",
      ext: "ogg",
    });

    // Sin soporte explícito
    expect(selectSupportedAudioMimeType(() => false)).toEqual({
      mimeType: "",
      ext: "webm",
    });

    expect(formatDurationMmSs(0)).toBe("00:00");
    expect(formatDurationMmSs(65)).toBe("01:05");
    expect(formatDurationMmSs(180)).toBe("03:00");
  });

  it("resampleChannelsTo16kMono mezcla estéreo a mono y remuestrea 48 kHz / 44.1 kHz a 16 kHz", () => {
    // 1 segundo de 48 kHz estéreo (L = 1.0, R = 0.0 -> mono 0.5)
    const left = new Float32Array(48000).fill(1.0);
    const right = new Float32Array(48000).fill(0.0);
    const res48 = resampleChannelsTo16kMono([left, right], 48000);
    expect(res48.length).toBe(16000);
    expect(res48[0]).toBeCloseTo(0.5, 4);
    expect(res48[8000]).toBeCloseTo(0.5, 4);
    expect(res48[15999]).toBeCloseTo(0.5, 4);

    // 1 segundo de 44.1 kHz mono
    const mono44 = new Float32Array(44100);
    for (let i = 0; i < mono44.length; i += 1) {
      mono44[i] = i / 44100;
    }
    const res44 = resampleChannelsTo16kMono([mono44], 44100);
    expect(res44.length).toBe(16000);
    expect(res44[0]).toBeCloseTo(0, 3);
    expect(res44[8000]).toBeCloseTo(0.5, 2);

    // Canal vacío
    expect(resampleChannelsTo16kMono([], 48000).length).toBe(0);
  });

  it("OfflineVoiceNoteQueue gestiona persistencia OPFS, recuperación de estados y transiciones pending_model -> transcribing -> error -> done", async () => {
    const storage = createMemoryStorage();
    const fileStore = createMemoryFileStore();
    const queue = new OfflineVoiceNoteQueue(fileStore, storage);

    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    const added = await queue.addNote({
      bytes: payload,
      mimeType: "audio/mp4",
      ext: "m4a",
      durationMs: 4200,
      context: "global",
    });

    expect(added.status).toBe("pending_model");
    expect(added.ext).toBe("m4a");
    expect(fileStore.files.has(added.audioRelPath)).toBe(true);

    // pending_model -> transcribing
    const transcribing = queue.markTranscribing(added.id);
    expect(transcribing?.status).toBe("transcribing");

    // Simular recarga de app mientras estaba en "transcribing": debe recuperarse a "pending_model"
    const reloaded = new OfflineVoiceNoteQueue(fileStore, storage);
    expect(reloaded.getById(added.id)?.status).toBe("pending_model");

    // transcribing -> error -> transcribing -> done
    reloaded.markTranscribing(added.id);
    const errored = reloaded.markError(added.id, "OOM temporal");
    expect(errored?.status).toBe("error");
    expect(errored?.errorMessage).toBe("OOM temporal");

    reloaded.markTranscribing(added.id);
    const done = reloaded.markDone(added.id, "  Presupuesto para reforma de baño  ");
    expect(done?.status).toBe("done");
    expect(done?.transcriptText).toBe("Presupuesto para reforma de baño");
    expect(done?.errorMessage).toBeNull();

    // Leer audio guardado
    const blob = await reloaded.readAudioBlob(added.id);
    expect(blob?.size).toBe(5);
    expect(blob?.type).toBe("audio/mp4");

    // Eliminar borra metadata y archivo OPFS
    await reloaded.deleteNote(added.id);
    expect(reloaded.list()).toHaveLength(0);
    expect(fileStore.files.has(added.audioRelPath)).toBe(false);

    // clearAll vacía directorio y localStorage
    await reloaded.addNote({
      bytes: new Uint8Array([9, 8]),
      mimeType: "audio/webm",
      ext: "webm",
      durationMs: 1000,
      context: "acta",
    });
    expect(fileStore.files.size).toBe(1);
    await reloaded.clearAll();
    expect(fileStore.files.size).toBe(0);
    expect(storage.getItem(OFFLINE_VOICE_NOTES_STORAGE_KEY)).toBeNull();
  });

  it("Aislamiento Capacitor: noopWhisperEngine no habilita nada y CapacitorVoiceInputAdapter permanece intacto", async () => {
    const noopEngine = createNoopWhisperEngine();
    expect(noopEngine.isSupported()).toBe(false);
    const status = await noopEngine.getStatus();
    expect(status.supported).toBe(false);
    expect(status.downloaded).toBe(false);
    await expect(noopEngine.downloadModel()).rejects.toThrow();
    await expect(noopEngine.transcribePcm16k(new Float32Array(16))).rejects.toThrow();
    await expect(noopEngine.deleteCache()).resolves.toBeUndefined();
    await expect(noopEngine.releaseWorker()).resolves.toBeUndefined();

    const nativePlugin = {
      available: vi.fn(async () => ({ available: true })),
      checkPermissions: vi.fn(async () => ({ speechRecognition: "granted" })),
      requestPermissions: vi.fn(async () => ({ speechRecognition: "granted" })),
      start: vi.fn(async () => ({ matches: ["hola mundo"] })),
      stop: vi.fn(async () => undefined),
      isListening: vi.fn(async () => ({ listening: false })),
    };
    const nativeAdapter = new CapacitorVoiceInputAdapter({
      plugin: nativePlugin,
      continuousPlugin: null,
      isNative: () => true,
      getPlatform: () => "android",
    });
    expect(await nativeAdapter.isAvailable()).toEqual({
      available: true,
      offlineSupported: true,
      permissionDenied: false,
    });
    expect(await nativeAdapter.listenOnceEsEs()).toEqual({
      status: "ok",
      text: "hola mundo",
    });
  });

  it("applyWebVoiceCspToHtml añade media-src y orígenes Whisper solo en Web, dejando index.html y _headers intactos", () => {
    const indexHtmlPath = path.resolve(process.cwd(), "index.html");
    const baseHtml = fs.readFileSync(indexHtmlPath, "utf8");

    // index.html base (usado por Capacitor) NO contiene Hugging Face
    expect(baseHtml).not.toContain("huggingface.co");
    expect(baseHtml).not.toContain("hf.co");

    // Build Web con origen por defecto (Hugging Face)
    const webHtmlHf = applyWebVoiceCspToHtml(baseHtml);
    expect(webHtmlHf).toContain("default-src 'self';");
    expect(webHtmlHf).toContain("media-src 'self' blob:");
    expect(webHtmlHf).toContain("https://huggingface.co");
    expect(webHtmlHf).toContain("https://hf.co");
    expect(webHtmlHf).toContain("https://*.hf.co");
    expect(webHtmlHf).toContain("https://*.huggingface.co");
    expect(webHtmlHf.match(/\bconnect-src\b/g)).toHaveLength(1);
    expect(webHtmlHf).toContain("https://identitytoolkit.googleapis.com");

    // Build Web con bucket R2 propio
    const webHtmlR2 = applyWebVoiceCspToHtml(baseHtml, "https://models.gestorautonomo.com/whisper/");
    expect(webHtmlR2).toContain("default-src 'self';");
    expect(webHtmlR2).toContain("media-src 'self' blob:");
    expect(webHtmlR2).toContain("https://models.gestorautonomo.com");
    expect(webHtmlR2).not.toContain("https://huggingface.co");
    expect(webHtmlR2.match(/\bconnect-src\b/g)).toHaveLength(1);

    // _headers no contiene COOP/COEP
    const headersPath = path.resolve(process.cwd(), "public/_headers");
    const headersContent = fs.readFileSync(headersPath, "utf8");
    expect(headersContent.toLowerCase()).not.toContain("cross-origin-opener-policy");
    expect(headersContent.toLowerCase()).not.toContain("cross-origin-embedder-policy");
  });
});
