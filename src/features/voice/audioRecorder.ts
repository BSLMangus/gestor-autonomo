export const MAX_VOICE_NOTE_DURATION_SEC = 180;
export const WARN_VOICE_NOTE_DURATION_SEC = 150;

export type AudioNoteExtension = "webm" | "m4a" | "ogg";

export interface SelectedAudioMime {
  mimeType: string;
  ext: AudioNoteExtension;
}

const MIME_CANDIDATES: SelectedAudioMime[] = [
  { mimeType: "audio/webm;codecs=opus", ext: "webm" },
  { mimeType: "audio/webm", ext: "webm" },
  { mimeType: "audio/mp4;codecs=mp4a.40.2", ext: "m4a" },
  { mimeType: "audio/mp4", ext: "m4a" },
  { mimeType: "audio/ogg;codecs=opus", ext: "ogg" },
];

export function selectSupportedAudioMimeType(
  isTypeSupported?: (mime: string) => boolean
): SelectedAudioMime {
  const checker =
    isTypeSupported ??
    (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
      ? (mime: string) => MediaRecorder.isTypeSupported(mime)
      : null);

  if (checker) {
    for (const candidate of MIME_CANDIDATES) {
      try {
        if (checker(candidate.mimeType)) {
          return candidate;
        }
      } catch {
        // Ignorar excepciones puntuales del navegador y probar el siguiente candidato
      }
    }
  }

  return { mimeType: "", ext: "webm" };
}

export function inferAudioExtensionFromMime(mimeType: string): AudioNoteExtension {
  const lower = mimeType.toLowerCase();
  if (lower.includes("mp4") || lower.includes("aac") || lower.includes("m4a")) {
    return "m4a";
  }
  if (lower.includes("ogg")) {
    return "ogg";
  }
  return "webm";
}

export function isMediaRecorderSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

export interface RecordedAudioResult {
  blob: Blob;
  bytes: Uint8Array;
  mimeType: string;
  ext: AudioNoteExtension;
  durationMs: number;
}

export class OfflineAudioRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private mediaStream: MediaStream | null = null;
  private chunks: BlobPart[] = [];
  private timerId: ReturnType<typeof setInterval> | null = null;
  private startedAtMs = 0;
  private selectedMime: SelectedAudioMime = { mimeType: "", ext: "webm" };
  private stopResolver: ((result: RecordedAudioResult | null) => void) | null = null;
  private cancelling = false;

  get isRecording(): boolean {
    return this.mediaRecorder !== null && this.mediaRecorder.state === "recording";
  }

  private clearTimer(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private releaseStream(): void {
    const stream = this.mediaStream;
    this.mediaStream = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore track cleanup error
        }
      }
    }
  }

  private finalizeRecorder(): void {
    this.clearTimer();
    this.releaseStream();
    this.mediaRecorder = null;
  }

  async start(options?: {
    maxDurationSec?: number;
    onTick?: (elapsedSec: number) => void;
    onAutoStop?: (result: RecordedAudioResult) => void;
  }): Promise<void> {
    this.cancel();

    if (!isMediaRecorderSupported()) {
      throw new Error("Este navegador no permite grabar notas de voz.");
    }

    const maxDurationSec = options?.maxDurationSec ?? MAX_VOICE_NOTE_DURATION_SEC;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.mediaStream = stream;
    this.chunks = [];
    this.cancelling = false;
    this.selectedMime = selectSupportedAudioMimeType();

    let recorder: MediaRecorder;
    try {
      recorder = this.selectedMime.mimeType
        ? new MediaRecorder(stream, { mimeType: this.selectedMime.mimeType })
        : new MediaRecorder(stream);
    } catch {
      try {
        recorder = new MediaRecorder(stream);
        this.selectedMime = { mimeType: recorder.mimeType || "", ext: "webm" };
      } catch (err) {
        this.releaseStream();
        throw err;
      }
    }

    this.mediaRecorder = recorder;
    this.startedAtMs = Date.now();

    recorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    recorder.onstop = () => {
      const durationMs = Math.max(0, Date.now() - this.startedAtMs);
      const chunks = this.chunks.slice();
      this.chunks = [];
      const wasCancelled = this.cancelling;
      const resolvedMime =
        recorder.mimeType || this.selectedMime.mimeType || "audio/webm";
      const resolvedExt = inferAudioExtensionFromMime(resolvedMime);
      const resolveStop = this.stopResolver;
      this.stopResolver = null;
      this.finalizeRecorder();

      if (wasCancelled || chunks.length === 0) {
        resolveStop?.(null);
        return;
      }

      const blob = new Blob(chunks, { type: resolvedMime });
      void blob
        .arrayBuffer()
        .then((buf) => {
          const result: RecordedAudioResult = {
            blob,
            bytes: new Uint8Array(buf),
            mimeType: resolvedMime,
            ext: resolvedExt,
            durationMs,
          };
          if (resolveStop) {
            resolveStop(result);
          } else {
            options?.onAutoStop?.(result);
          }
        })
        .catch(() => {
          resolveStop?.(null);
        });
    };

    recorder.onerror = () => {
      const resolveStop = this.stopResolver;
      this.stopResolver = null;
      this.chunks = [];
      this.finalizeRecorder();
      resolveStop?.(null);
    };

    recorder.start(250);
    options?.onTick?.(0);

    this.timerId = setInterval(() => {
      const elapsedSec = Math.floor((Date.now() - this.startedAtMs) / 1000);
      options?.onTick?.(Math.min(elapsedSec, maxDurationSec));
      if (elapsedSec >= maxDurationSec && this.mediaRecorder?.state === "recording") {
        this.clearTimer();
        try {
          this.mediaRecorder.stop();
        } catch {
          this.finalizeRecorder();
        }
      }
    }, 500);
  }

  async stop(): Promise<RecordedAudioResult | null> {
    const recorder = this.mediaRecorder;
    if (!recorder || recorder.state === "inactive") {
      this.finalizeRecorder();
      return null;
    }

    return new Promise((resolve) => {
      this.stopResolver = resolve;
      this.clearTimer();
      try {
        recorder.stop();
      } catch {
        this.stopResolver = null;
        this.finalizeRecorder();
        resolve(null);
      }
    });
  }

  cancel(): void {
    this.cancelling = true;
    const resolveStop = this.stopResolver;
    this.stopResolver = null;
    this.clearTimer();

    const recorder = this.mediaRecorder;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        recorder.stop();
      } catch {
        // ignore stop errors on cancel
      }
    }
    this.chunks = [];
    this.finalizeRecorder();
    resolveStop?.(null);
  }
}

export function formatDurationMmSs(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
