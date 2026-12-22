import { Capacitor } from "@capacitor/core";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createWebWhisperEngine } from "@web-whisper-engine";
import type { LocalFileBridge, MemoryCoordinator } from "../../core/contracts/types";
import type { AudioNoteExtension } from "./audioRecorder";
import { decodeAudioBlobToPcm16k } from "./audioDecoder";
import {
  OfflineVoiceNoteQueue,
  type OfflineVoiceNoteRecord,
  type VoiceNoteContext,
} from "./offlineVoiceQueue";
import {
  WhisperEngineCancelledError,
  type WebWhisperEngine,
  type WhisperModelStatus,
} from "./whisperEngineTypes";

export interface SaveRecordedNoteInput {
  bytes: Uint8Array;
  mimeType: string;
  ext: AudioNoteExtension;
  durationMs: number;
  context: VoiceNoteContext;
  contextLabel?: string;
}

export interface OfflineVoiceContextValue {
  enabled: boolean;
  isOnline: boolean;
  notes: OfflineVoiceNoteRecord[];
  pendingCount: number;
  modelStatus: WhisperModelStatus;
  downloading: boolean;
  downloadProgress: number | null;
  downloadPhaseLabel: string | null;
  activeTranscribingId: string | null;
  transcribeStatusMessage: string | null;
  errorMsg: string | null;
  clearError: () => void;
  refreshStatus: () => Promise<void>;
  saveRecordedNote: (input: SaveRecordedNoteInput) => Promise<OfflineVoiceNoteRecord | null>;
  downloadModel: () => Promise<boolean>;
  cancelDownload: () => void;
  deleteModelCache: () => Promise<void>;
  setPreferLocalWhenOnline: (value: boolean) => void;
  transcribeNote: (id: string) => Promise<string | null>;
  transcribePendingNotes: () => Promise<void>;
  downloadAndTranscribePending: () => Promise<void>;
  cancelTranscription: () => void;
  deleteNote: (id: string) => Promise<void>;
  clearAllNotes: () => Promise<void>;
  loadNoteAudioUrl: (id: string) => Promise<{ url: string; revoke: () => void } | null>;
}

const DISABLED_STATUS: WhisperModelStatus = {
  supported: false,
  downloaded: false,
  estimatedSizeBytes: 0,
  preferLocalWhenOnline: false,
  modelId: "",
};

const DISABLED_CONTEXT: OfflineVoiceContextValue = {
  enabled: false,
  isOnline: true,
  notes: [],
  pendingCount: 0,
  modelStatus: DISABLED_STATUS,
  downloading: false,
  downloadProgress: null,
  downloadPhaseLabel: null,
  activeTranscribingId: null,
  transcribeStatusMessage: null,
  errorMsg: null,
  clearError: () => undefined,
  refreshStatus: async () => undefined,
  saveRecordedNote: async () => null,
  downloadModel: async () => false,
  cancelDownload: () => undefined,
  deleteModelCache: async () => undefined,
  setPreferLocalWhenOnline: () => undefined,
  transcribeNote: async () => null,
  transcribePendingNotes: async () => undefined,
  downloadAndTranscribePending: async () => undefined,
  cancelTranscription: () => undefined,
  deleteNote: async () => undefined,
  clearAllNotes: async () => undefined,
  loadNoteAudioUrl: async () => null,
};

const OfflineVoiceContext = createContext<OfflineVoiceContextValue>(DISABLED_CONTEXT);

export function OfflineVoiceProvider({
  fileBridge,
  memoryCoordinator,
  children,
}: {
  fileBridge: LocalFileBridge;
  memoryCoordinator?: MemoryCoordinator;
  children: React.ReactNode;
}) {
  const isWeb = !Capacitor.isNativePlatform();
  if (!isWeb) {
    return (
      <OfflineVoiceContext.Provider value={DISABLED_CONTEXT}>
        {children}
      </OfflineVoiceContext.Provider>
    );
  }
  return (
    <WebOfflineVoiceProvider fileBridge={fileBridge} memoryCoordinator={memoryCoordinator}>
      {children}
    </WebOfflineVoiceProvider>
  );
}

function WebOfflineVoiceProvider({
  fileBridge,
  memoryCoordinator,
  children,
}: {
  fileBridge: LocalFileBridge;
  memoryCoordinator?: MemoryCoordinator;
  children: React.ReactNode;
}) {
  const engineRef = useRef<WebWhisperEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = createWebWhisperEngine();
  }
  const queueRef = useRef<OfflineVoiceNoteQueue | null>(null);
  if (!queueRef.current) {
    queueRef.current = new OfflineVoiceNoteQueue(fileBridge);
  }

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [notes, setNotes] = useState<OfflineVoiceNoteRecord[]>(() => queueRef.current?.list() ?? []);
  const [modelStatus, setModelStatus] = useState<WhisperModelStatus>(() => ({
    supported: engineRef.current?.isSupported() ?? false,
    downloaded: false,
    estimatedSizeBytes: 0,
    preferLocalWhenOnline: false,
    modelId: "",
  }));
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [downloadPhaseLabel, setDownloadPhaseLabel] = useState<string | null>(null);
  const [activeTranscribingId, setActiveTranscribingId] = useState<string | null>(null);
  const [transcribeStatusMessage, setTranscribeStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const downloadingRef = useRef(false);
  const transcribingRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  const syncNotes = useCallback(() => {
    if (!mountedRef.current || !queueRef.current) return;
    setNotes(queueRef.current.list());
  }, []);

  const refreshStatus = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    const next = await engine.getStatus();
    if (mountedRef.current) {
      setModelStatus(next);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void refreshStatus();

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      mountedRef.current = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [refreshStatus]);

  const clearError = useCallback(() => setErrorMsg(null), []);

  const saveRecordedNote = useCallback(
    async (input: SaveRecordedNoteInput): Promise<OfflineVoiceNoteRecord | null> => {
      const queue = queueRef.current;
      if (!queue) return null;
      setErrorMsg(null);
      const record = await queue.addNote(input);
      syncNotes();
      return record;
    },
    [syncNotes]
  );

  const downloadModel = useCallback(async (): Promise<boolean> => {
    const engine = engineRef.current;
    if (!engine || !engine.isSupported()) {
      setErrorMsg("Este navegador no soporta el motor de voz offline.");
      return false;
    }
    if (downloadingRef.current) return false;
    downloadingRef.current = true;
    setErrorMsg(null);
    setDownloading(true);
    setDownloadProgress(0);
    setDownloadPhaseLabel("Preparando runtime local...");

    try {
      const status = await engine.downloadModel((ev) => {
        if (!mountedRef.current) return;
        setDownloadProgress(ev.percent);
        if (ev.phase === "runtime") {
          setDownloadPhaseLabel("Preparando runtime WASM...");
        } else if (ev.phase === "model") {
          setDownloadPhaseLabel(`Descargando Whisper Tiny (${ev.percent}%)...`);
        } else if (ev.phase === "loading") {
          setDownloadPhaseLabel("Validando archivos en caché...");
        } else {
          setDownloadPhaseLabel("Motor listo offline");
        }
      });
      if (mountedRef.current) {
        setModelStatus(status);
        setDownloadProgress(100);
        setDownloadPhaseLabel("Motor listo offline");
      }
      return true;
    } catch (err) {
      if (err instanceof WhisperEngineCancelledError) {
        if (mountedRef.current) {
          setDownloadPhaseLabel(null);
        }
        return false;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (mountedRef.current) {
        setErrorMsg(msg);
      }
      return false;
    } finally {
      downloadingRef.current = false;
      if (mountedRef.current) {
        setDownloading(false);
        setDownloadProgress(null);
        setDownloadPhaseLabel(null);
      }
    }
  }, []);

  const cancelDownload = useCallback(() => {
    engineRef.current?.cancelActiveOperation();
  }, []);

  const deleteModelCache = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    setErrorMsg(null);
    await engine.deleteCache();
    await refreshStatus();
  }, [refreshStatus]);

  const setPreferLocalWhenOnline = useCallback((value: boolean) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setPreferLocalWhenOnline(value);
    setModelStatus((prev) => ({ ...prev, preferLocalWhenOnline: value }));
  }, []);

  const transcribeNote = useCallback(
    async (id: string): Promise<string | null> => {
      const engine = engineRef.current;
      const queue = queueRef.current;
      if (!engine || !queue) return null;
      if (transcribingRef.current) {
        return null;
      }

      const blob = await queue.readAudioBlob(id);
      if (!blob) {
        queue.markError(id, "No se encontró el archivo de audio guardado en este dispositivo.");
        syncNotes();
        return null;
      }

      transcribingRef.current = id;
      setErrorMsg(null);
      setActiveTranscribingId(id);
      setTranscribeStatusMessage("Decodificando audio a 16 kHz...");
      queue.markTranscribing(id);
      syncNotes();

      const releaseTask = memoryCoordinator
        ? await memoryCoordinator.acquireHeavyTask("llm")
        : async () => undefined;

      try {
        const pcm16k = await decodeAudioBlobToPcm16k(blob);
        if (transcribingRef.current !== id) {
          queue.resetToPending(id);
          syncNotes();
          return null;
        }
        const res = await engine.transcribePcm16k(pcm16k, (statusText) => {
          if (mountedRef.current) {
            setTranscribeStatusMessage(statusText);
          }
        });
        const cleanText = res.text.trim();
        queue.markDone(id, cleanText);
        syncNotes();
        return cleanText;
      } catch (err) {
        if (err instanceof WhisperEngineCancelledError) {
          queue.resetToPending(id);
          syncNotes();
          return null;
        }
        const msg = err instanceof Error ? err.message : String(err);
        queue.markError(id, msg);
        syncNotes();
        if (mountedRef.current) {
          setErrorMsg(msg);
        }
        return null;
      } finally {
        await releaseTask().catch(() => undefined);
        transcribingRef.current = null;
        if (mountedRef.current) {
          setActiveTranscribingId(null);
          setTranscribeStatusMessage(null);
        }
      }
    },
    [memoryCoordinator, syncNotes]
  );

  const transcribePendingNotes = useCallback(async () => {
    const queue = queueRef.current;
    if (!queue) return;
    const targets = queue
      .list()
      .filter((n) => n.status === "pending_model" || n.status === "error")
      .reverse();
    for (const note of targets) {
      if (!mountedRef.current) break;
      await transcribeNote(note.id);
    }
  }, [transcribeNote]);

  const downloadAndTranscribePending = useCallback(async () => {
    const status = await engineRef.current?.getStatus();
    if (!status?.downloaded) {
      const ok = await downloadModel();
      if (!ok) return;
    }
    await transcribePendingNotes();
  }, [downloadModel, transcribePendingNotes]);

  const cancelTranscription = useCallback(() => {
    engineRef.current?.cancelActiveOperation();
  }, []);

  const deleteNote = useCallback(
    async (id: string) => {
      const queue = queueRef.current;
      if (!queue) return;
      if (transcribingRef.current === id) {
        engineRef.current?.cancelActiveOperation();
      }
      await queue.deleteNote(id);
      syncNotes();
    },
    [syncNotes]
  );

  const clearAllNotes = useCallback(async () => {
    const queue = queueRef.current;
    if (!queue) return;
    if (transcribingRef.current) {
      engineRef.current?.cancelActiveOperation();
    }
    await queue.clearAll();
    syncNotes();
  }, [syncNotes]);

  const loadNoteAudioUrl = useCallback(
    async (id: string): Promise<{ url: string; revoke: () => void } | null> => {
      const queue = queueRef.current;
      if (!queue) return null;
      const blob = await queue.readAudioBlob(id);
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      return {
        url,
        revoke: () => URL.revokeObjectURL(url),
      };
    },
    []
  );

  const pendingCount = useMemo(
    () => notes.filter((n) => n.status === "pending_model" || n.status === "error").length,
    [notes]
  );

  const value = useMemo<OfflineVoiceContextValue>(
    () => ({
      enabled: true,
      isOnline,
      notes,
      pendingCount,
      modelStatus,
      downloading,
      downloadProgress,
      downloadPhaseLabel,
      activeTranscribingId,
      transcribeStatusMessage,
      errorMsg,
      clearError,
      refreshStatus,
      saveRecordedNote,
      downloadModel,
      cancelDownload,
      deleteModelCache,
      setPreferLocalWhenOnline,
      transcribeNote,
      transcribePendingNotes,
      downloadAndTranscribePending,
      cancelTranscription,
      deleteNote,
      clearAllNotes,
      loadNoteAudioUrl,
    }),
    [
      isOnline,
      notes,
      pendingCount,
      modelStatus,
      downloading,
      downloadProgress,
      downloadPhaseLabel,
      activeTranscribingId,
      transcribeStatusMessage,
      errorMsg,
      clearError,
      refreshStatus,
      saveRecordedNote,
      downloadModel,
      cancelDownload,
      deleteModelCache,
      setPreferLocalWhenOnline,
      transcribeNote,
      transcribePendingNotes,
      downloadAndTranscribePending,
      cancelTranscription,
      deleteNote,
      clearAllNotes,
      loadNoteAudioUrl,
    ]
  );

  return (
    <OfflineVoiceContext.Provider value={value}>{children}</OfflineVoiceContext.Provider>
  );
}

export function useOfflineVoice(): OfflineVoiceContextValue {
  return useContext(OfflineVoiceContext);
}
