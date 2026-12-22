import type { AudioNoteExtension } from "./audioRecorder";

export const OFFLINE_VOICE_NOTES_STORAGE_KEY = "obralocal_web_voice_notes_v1";
export const OFFLINE_VOICE_NOTES_DIR = "voice_notes";

export type VoiceNoteStatus = "pending_model" | "transcribing" | "done" | "error";
export type VoiceNoteContext = "global" | "contextual" | "acta";

export interface OfflineVoiceNoteRecord {
  id: string;
  createdAtMs: number;
  durationMs: number;
  mimeType: string;
  ext: AudioNoteExtension;
  audioRelPath: string;
  sizeBytes: number;
  context: VoiceNoteContext;
  contextLabel: string;
  status: VoiceNoteStatus;
  transcriptText: string;
  errorMessage: string | null;
}

export interface VoiceAudioFileStore {
  writeDocumentBytes(bytes: Uint8Array, relativeDestPath: string): Promise<void>;
  readDocumentBytes(relativePath: string): Promise<Uint8Array>;
  deleteDocumentFile(relativePath: string): Promise<void>;
  deleteDocumentDirectory(relativeDirPath: string): Promise<void>;
}

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): KeyValueStorageLike | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore storage access errors
  }
  return null;
}

function defaultContextLabel(context: VoiceNoteContext): string {
  switch (context) {
    case "acta":
      return "Acta técnica";
    case "contextual":
      return "Formulario";
    case "global":
    default:
      return "Asistente global";
  }
}

export interface AddVoiceNoteInput {
  bytes: Uint8Array;
  mimeType: string;
  ext: AudioNoteExtension;
  durationMs: number;
  context: VoiceNoteContext;
  contextLabel?: string;
}

export class OfflineVoiceNoteQueue {
  private readonly storage: KeyValueStorageLike | null;
  private notes: OfflineVoiceNoteRecord[] = [];

  constructor(
    private readonly fileStore: VoiceAudioFileStore,
    storage?: KeyValueStorageLike | null
  ) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
    this.notes = this.loadFromStorage();
  }

  private loadFromStorage(): OfflineVoiceNoteRecord[] {
    if (!this.storage) return [];
    try {
      const raw = this.storage.getItem(OFFLINE_VOICE_NOTES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      const recovered: OfflineVoiceNoteRecord[] = [];
      let changed = false;
      for (const item of parsed) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Partial<OfflineVoiceNoteRecord>;
        if (typeof rec.id !== "string" || typeof rec.audioRelPath !== "string") continue;
        const rawStatus = rec.status;
        const status: VoiceNoteStatus =
          rawStatus === "transcribing"
            ? ((changed = true), "pending_model")
            : rawStatus === "done" || rawStatus === "error" || rawStatus === "pending_model"
              ? rawStatus
              : "pending_model";
        recovered.push({
          id: rec.id,
          createdAtMs: typeof rec.createdAtMs === "number" ? rec.createdAtMs : Date.now(),
          durationMs: typeof rec.durationMs === "number" ? rec.durationMs : 0,
          mimeType: typeof rec.mimeType === "string" ? rec.mimeType : "audio/webm",
          ext: rec.ext === "m4a" || rec.ext === "ogg" || rec.ext === "webm" ? rec.ext : "webm",
          audioRelPath: rec.audioRelPath,
          sizeBytes: typeof rec.sizeBytes === "number" ? rec.sizeBytes : 0,
          context:
            rec.context === "acta" || rec.context === "contextual" || rec.context === "global"
              ? rec.context
              : "global",
          contextLabel:
            typeof rec.contextLabel === "string"
              ? rec.contextLabel
              : defaultContextLabel(rec.context ?? "global"),
          status,
          transcriptText: typeof rec.transcriptText === "string" ? rec.transcriptText : "",
          errorMessage: typeof rec.errorMessage === "string" ? rec.errorMessage : null,
        });
      }
      if (changed) {
        this.saveToStorage(recovered);
      }
      return recovered;
    } catch {
      return [];
    }
  }

  private saveToStorage(list: OfflineVoiceNoteRecord[]): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(OFFLINE_VOICE_NOTES_STORAGE_KEY, JSON.stringify(list));
    } catch {
      // ignore quota errors on metadata write
    }
  }

  list(): OfflineVoiceNoteRecord[] {
    return this.notes.map((n) => ({ ...n }));
  }

  getById(id: string): OfflineVoiceNoteRecord | null {
    const found = this.notes.find((n) => n.id === id);
    return found ? { ...found } : null;
  }

  async addNote(input: AddVoiceNoteInput): Promise<OfflineVoiceNoteRecord> {
    const id = `vn_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const audioRelPath = `${OFFLINE_VOICE_NOTES_DIR}/${id}.${input.ext}`;

    await this.fileStore.writeDocumentBytes(input.bytes, audioRelPath);

    const record: OfflineVoiceNoteRecord = {
      id,
      createdAtMs: Date.now(),
      durationMs: Math.max(0, Math.round(input.durationMs)),
      mimeType: input.mimeType || "audio/webm",
      ext: input.ext,
      audioRelPath,
      sizeBytes: input.bytes.byteLength,
      context: input.context,
      contextLabel: input.contextLabel ?? defaultContextLabel(input.context),
      status: "pending_model",
      transcriptText: "",
      errorMessage: null,
    };

    this.notes = [record, ...this.notes];
    this.saveToStorage(this.notes);
    return { ...record };
  }

  private updateNote(
    id: string,
    patch: Partial<Pick<OfflineVoiceNoteRecord, "status" | "transcriptText" | "errorMessage">>
  ): OfflineVoiceNoteRecord | null {
    const idx = this.notes.findIndex((n) => n.id === id);
    if (idx === -1) return null;
    const current = this.notes[idx];
    if (!current) return null;
    const updated: OfflineVoiceNoteRecord = {
      ...current,
      ...patch,
    };
    this.notes = this.notes.map((n, i) => (i === idx ? updated : n));
    this.saveToStorage(this.notes);
    return { ...updated };
  }

  markTranscribing(id: string): OfflineVoiceNoteRecord | null {
    return this.updateNote(id, { status: "transcribing", errorMessage: null });
  }

  markDone(id: string, transcriptText: string): OfflineVoiceNoteRecord | null {
    return this.updateNote(id, {
      status: "done",
      transcriptText: transcriptText.trim(),
      errorMessage: null,
    });
  }

  markError(id: string, message: string): OfflineVoiceNoteRecord | null {
    return this.updateNote(id, {
      status: "error",
      errorMessage: message.trim() || "No se pudo transcribir la nota de voz.",
    });
  }

  resetToPending(id: string): OfflineVoiceNoteRecord | null {
    return this.updateNote(id, {
      status: "pending_model",
      errorMessage: null,
    });
  }

  async readAudioBlob(id: string): Promise<Blob | null> {
    const found = this.notes.find((n) => n.id === id);
    if (!found) return null;
    try {
      const bytes = await this.fileStore.readDocumentBytes(found.audioRelPath);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return new Blob([copy.buffer], { type: found.mimeType || "audio/webm" });
    } catch {
      return null;
    }
  }

  async deleteNote(id: string): Promise<void> {
    const found = this.notes.find((n) => n.id === id);
    this.notes = this.notes.filter((n) => n.id !== id);
    this.saveToStorage(this.notes);
    if (found) {
      await this.fileStore.deleteDocumentFile(found.audioRelPath).catch(() => undefined);
    }
  }

  async clearAll(): Promise<void> {
    this.notes = [];
    if (this.storage) {
      try {
        this.storage.removeItem(OFFLINE_VOICE_NOTES_STORAGE_KEY);
      } catch {
        // ignore storage error
      }
    }
    await this.fileStore.deleteDocumentDirectory(OFFLINE_VOICE_NOTES_DIR).catch(() => undefined);
  }
}
