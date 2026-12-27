import { Capacitor } from "@capacitor/core";
import { Download, Loader2, Mic, Pause, Send, Sparkles, Square, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TEXT_LIMITS } from "../core/contracts/textLimits";
import {
  joinTranscriptSegments,
  type ContinuousVoiceSession,
  type VoiceInputAdapter,
  type VoicePauseReason,
} from "../core/hardware/voiceAdapter";
import {
  formatDurationMmSs,
  isMediaRecorderSupported,
  MAX_VOICE_NOTE_DURATION_SEC,
  OfflineAudioRecorder,
  WARN_VOICE_NOTE_DURATION_SEC,
  type RecordedAudioResult,
} from "../features/voice/audioRecorder";
import { useOfflineVoice } from "../features/voice/offlineVoiceContext";
import type { VoiceNoteContext } from "../features/voice/offlineVoiceQueue";

interface GlobalVoiceOverlayProps {
  open: boolean;
  voiceAdapter: VoiceInputAdapter;
  isSubmitting: boolean;
  onSubmitTranscript: (text: string) => Promise<void>;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  examples?: string[];
  placeholder?: string;
  zIndexClass?: string;
  testIdPrefix?: string;
  voiceContext?: VoiceNoteContext;
}

const VOICE_EXAMPLES = [
  "¿Qué puedo hacer con la app?",
  "Planifica una obra del 22 al 30 de este mes",
  "Presupuesto para reforma de baño: 1 plato de ducha",
];

function hasBrowserSpeechRecognition(): boolean {
  if (typeof window === "undefined") return false;
  const win = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
}

function pauseReasonToMessage(reason: VoicePauseReason, fallbackMessage?: string): string {
  if (fallbackMessage && fallbackMessage.trim().length > 0) {
    return fallbackMessage;
  }
  switch (reason) {
    case "app_backgrounded":
      return "Dictado en pausa al salir de la app. Tu texto está guardado: pulsa Seguir o Enviar.";
    case "audio_focus_lost":
      return "Dictado pausado por otra fuente de audio. Tu texto está a salvo.";
    case "inactivity_timeout":
      return "Dictado pausado tras un silencio largo. Pulsa Seguir para continuar o Enviar.";
    case "error":
      return "Se pausó el micrófono. Puedes seguir editando el texto o reintentar.";
    case "user":
    default:
      return "Dictado en pausa. Edita el texto libremente, pulsa Seguir o pulsa Enviar.";
  }
}

export function GlobalVoiceOverlay({
  open,
  voiceAdapter,
  isSubmitting,
  onSubmitTranscript,
  onClose,
  title = "Asistente por voz",
  subtitle,
  examples = VOICE_EXAMPLES,
  placeholder = "Ej: Presupuesto para reforma de baño: 1 plato de ducha",
  zIndexClass = "z-50",
  testIdPrefix,
  voiceContext = "global",
}: GlobalVoiceOverlayProps) {
  const offlineVoice = useOfflineVoice();
  const isNative = Capacitor.isNativePlatform();
  const webOfflineEnabled = !isNative && offlineVoice.enabled;

  const [mode, setMode] = useState<"speech" | "offline_note">("speech");
  const [phase, setPhase] = useState<"listening" | "paused" | "processing">("listening");
  const [committedText, setCommittedText] = useState("");
  const [interimText, setInterimText] = useState("");
  const [statusMessage, setStatusMessage] = useState<string>(
    "Escuchando en español... Habla con calma, nada se envía hasta pulsar Enviar."
  );
  const [maxSheetHeightPx, setMaxSheetHeightPx] = useState<number | null>(null);

  // Estado exclusivo del modo nota offline (PWA Web)
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null);
  const [savedNoteAudioUrl, setSavedNoteAudioUrl] = useState<string | null>(null);
  const [savedNotePendingModel, setSavedNotePendingModel] = useState(false);
  const [localTranscribing, setLocalTranscribing] = useState(false);

  const sessionTokenRef = useRef(0);
  const activeSessionRef = useRef<ContinuousVoiceSession | null>(null);
  const recorderRef = useRef<OfflineAudioRecorder | null>(null);
  const audioRevokeRef = useRef<(() => void) | null>(null);
  const committedRef = useRef("");
  const interimRef = useRef("");
  const hadExplicitErrorRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const savedNoteIdRef = useRef<string | null>(null);

  committedRef.current = committedText;
  interimRef.current = interimText;
  savedNoteIdRef.current = savedNoteId;

  const rootTestId = testIdPrefix ?? "global-voice-overlay";
  const prefix = testIdPrefix ?? "voice-overlay";

  const effectiveSubtitle =
    subtitle ??
    (isNative
      ? "100% Local · Funciona sin cobertura"
      : mode === "offline_note"
        ? offlineVoice.modelStatus.downloaded
          ? "100 % Local · Whisper Tiny listo sin cobertura"
          : "Nota de voz offline · Guardada en tu dispositivo"
        : "Dictado del navegador · Modo offline disponible");

  const combinedText =
    phase === "listening" && mode === "speech"
      ? joinTranscriptSegments(committedText, interimText)
      : committedText;

  const revokePreviewAudio = useCallback(() => {
    if (audioRevokeRef.current) {
      audioRevokeRef.current();
      audioRevokeRef.current = null;
    }
    setSavedNoteAudioUrl(null);
  }, []);

  const stopOfflineRecorderOnly = useCallback(() => {
    if (recorderRef.current) {
      recorderRef.current.cancel();
      recorderRef.current = null;
    }
    setRecording(false);
    setElapsedSec(0);
  }, []);

  const stopActiveSessionAndConsolidate = useCallback(
    (nextPhase: "paused" | "processing", nextStatus?: string) => {
      sessionTokenRef.current += 1;
      const merged = joinTranscriptSegments(committedRef.current, interimRef.current);
      committedRef.current = merged;
      interimRef.current = "";
      setCommittedText(merged);
      setInterimText("");
      setPhase(nextPhase);
      if (nextStatus !== undefined) {
        setStatusMessage(nextStatus);
      }

      const active = activeSessionRef.current;
      activeSessionRef.current = null;
      if (active) {
        void active.stop();
      } else {
        void voiceAdapter.stop?.();
      }
      return merged;
    },
    [voiceAdapter]
  );

  const handleRecordedAudio = useCallback(
    async (recorded: RecordedAudioResult | null) => {
      setRecording(false);
      setElapsedSec(0);
      if (!recorded || recorded.bytes.byteLength === 0) {
        setPhase("paused");
        setStatusMessage("No se captó audio. Pulsa Grabar para intentarlo de nuevo o escribe tu orden.");
        return;
      }

      try {
        setPhase("processing");
        setStatusMessage("Guardando nota de voz en tu dispositivo...");
        const contextLabel =
          voiceContext === "acta"
            ? "Acta técnica"
            : voiceContext === "contextual"
              ? title
              : "Asistente global";
        const note = await offlineVoice.saveRecordedNote({
          bytes: recorded.bytes,
          mimeType: recorded.mimeType,
          ext: recorded.ext,
          durationMs: recorded.durationMs,
          context: voiceContext,
          contextLabel,
        });
        if (!note) {
          throw new Error("No se pudo guardar la nota de voz en almacenamiento local.");
        }

        revokePreviewAudio();
        setSavedNoteId(note.id);
        const blobUrl = URL.createObjectURL(recorded.blob);
        audioRevokeRef.current = () => URL.revokeObjectURL(blobUrl);
        setSavedNoteAudioUrl(blobUrl);

        if (offlineVoice.modelStatus.downloaded && offlineVoice.modelStatus.supported) {
          setSavedNotePendingModel(false);
          setLocalTranscribing(true);
          setStatusMessage("Transcribiendo en tu dispositivo (100 % offline)...");
          const text = await offlineVoice.transcribeNote(note.id);
          setLocalTranscribing(false);
          setPhase("paused");
          if (text !== null) {
            const merged = joinTranscriptSegments(committedRef.current, text);
            committedRef.current = merged;
            setCommittedText(merged);
            setStatusMessage(
              merged.trim()
                ? "Nota transcrita en local. Revísala o pulsa Enviar."
                : "No se detectó voz clara en la nota. Puedes escucharla, regrabar o escribir."
            );
          } else {
            setSavedNotePendingModel(true);
            setStatusMessage(
              "La nota sigue guardada en tu dispositivo. Puedes escucharla o reintentar la transcripción."
            );
          }
        } else {
          setSavedNotePendingModel(true);
          setPhase("paused");
          setStatusMessage(
            offlineVoice.isOnline && offlineVoice.modelStatus.supported
              ? "Nota guardada en tu dispositivo. Descarga el motor de voz offline una sola vez (~65 MB) para transcribirla aquí."
              : "Nota guardada en tu dispositivo. Al recuperar cobertura podrás descargar el motor de voz offline una sola vez y transcribirla."
          );
        }
      } catch (err) {
        setLocalTranscribing(false);
        setPhase("paused");
        setStatusMessage(
          err instanceof Error ? err.message : "No se pudo guardar la nota de voz offline."
        );
      }
    },
    [offlineVoice, revokePreviewAudio, title, voiceContext]
  );

  const startOfflineRecording = useCallback(async () => {
    stopActiveSessionAndConsolidate("paused");
    if (!isMediaRecorderSupported()) {
      setPhase("paused");
      setStatusMessage("Este navegador no permite grabar audio. Escribe tu orden directamente aquí:");
      return;
    }

    setMode("offline_note");
    setSavedNotePendingModel(false);
    setElapsedSec(0);
    setRecording(false);

    const recorder = new OfflineAudioRecorder();
    recorderRef.current = recorder;

    try {
      await recorder.start({
        maxDurationSec: MAX_VOICE_NOTE_DURATION_SEC,
        onTick: (sec) => setElapsedSec(sec),
        onAutoStop: (result) => {
          recorderRef.current = null;
          void handleRecordedAudio(result);
        },
      });
      setRecording(true);
      setPhase("listening");
      setStatusMessage(
        `Grabando nota de voz offline (máx. ${formatDurationMmSs(MAX_VOICE_NOTE_DURATION_SEC)}). Pulsa Detener al terminar.`
      );
    } catch (err) {
      recorderRef.current = null;
      setRecording(false);
      setPhase("paused");
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setStatusMessage("Permiso de micrófono denegado. Puedes escribir tu orden directamente aquí.");
      } else {
        setStatusMessage("No se pudo iniciar la grabación de audio. Escribe tu orden o reintenta.");
      }
    }
  }, [handleRecordedAudio, stopActiveSessionAndConsolidate]);

  const stopOfflineRecording = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorderRef.current = null;
    setRecording(false);
    const result = await recorder.stop();
    await handleRecordedAudio(result);
  }, [handleRecordedAudio]);

  const switchToOfflineNoteMode = useCallback(
    (reasonMessage?: string) => {
      stopActiveSessionAndConsolidate("paused");
      setMode("offline_note");
      setStatusMessage(
        reasonMessage ??
          (offlineVoice.modelStatus.downloaded
            ? "Modo local (Whisper Tiny · 100 % offline). Pulsa Grabar nota para empezar."
            : "Modo nota de voz offline. Graba tu nota y quedará guardada en tu dispositivo.")
      );
    },
    [offlineVoice.modelStatus.downloaded, stopActiveSessionAndConsolidate]
  );

  const startListeningSession = useCallback(async () => {
    stopOfflineRecorderOnly();
    const token = (sessionTokenRef.current += 1);
    hadExplicitErrorRef.current = false;

    const prev = activeSessionRef.current;
    activeSessionRef.current = null;
    if (prev) {
      await prev.stop().catch(() => undefined);
    }
    if (sessionTokenRef.current !== token) return;

    setMode("speech");
    setPhase("listening");
    setInterimText("");
    setStatusMessage(
      "Escuchando en español... Haz pausas sin miedo, nada se envía hasta pulsar Enviar."
    );

    if (typeof voiceAdapter.startContinuousEsEs === "function") {
      try {
        const session = await voiceAdapter.startContinuousEsEs((ev) => {
          if (sessionTokenRef.current !== token) return;
          if (ev.type === "listening") {
            setPhase("listening");
            return;
          }
          if (ev.type === "partial") {
            setInterimText(ev.text);
            return;
          }
          if (ev.type === "final") {
            const next = joinTranscriptSegments(committedRef.current, ev.text);
            committedRef.current = next;
            interimRef.current = "";
            setCommittedText(next);
            setInterimText("");
            return;
          }
          if (ev.type === "permission_denied") {
            sessionTokenRef.current += 1;
            activeSessionRef.current = null;
            setPhase("paused");
            setInterimText("");
            setStatusMessage(
              "Permiso de micrófono denegado. Puedes escribir tu orden directamente aquí."
            );
            return;
          }
          if (ev.type === "unavailable") {
            if (webOfflineEnabled) {
              switchToOfflineNoteMode(
                "Dictado directo no disponible en este navegador. Graba una nota de voz offline:"
              );
              return;
            }
            sessionTokenRef.current += 1;
            activeSessionRef.current = null;
            setPhase("paused");
            setInterimText("");
            setStatusMessage(
              "Dictado por voz no disponible en este contexto. Escribe tu orden aquí:"
            );
            return;
          }
          if (ev.type === "error") {
            hadExplicitErrorRef.current = true;
            setStatusMessage(ev.reason || "Incidencia de audio.");
            if (ev.fatal) {
              sessionTokenRef.current += 1;
              activeSessionRef.current = null;
              const merged = joinTranscriptSegments(committedRef.current, interimRef.current);
              committedRef.current = merged;
              interimRef.current = "";
              setCommittedText(merged);
              setInterimText("");
              setPhase("paused");
            }
            return;
          }
          if (ev.type === "paused") {
            const msg = ev.message ?? "";
            if (
              webOfflineEnabled &&
              ev.reason === "error" &&
              msg.toLowerCase().includes("requiere conexión")
            ) {
              switchToOfflineNoteMode(
                "Sin cobertura para el dictado del navegador. Graba tu nota de voz offline:"
              );
              return;
            }
            sessionTokenRef.current += 1;
            activeSessionRef.current = null;
            const merged = joinTranscriptSegments(committedRef.current, interimRef.current);
            committedRef.current = merged;
            interimRef.current = "";
            setCommittedText(merged);
            setInterimText("");
            setPhase("paused");
            if (!(ev.reason === "error" && hadExplicitErrorRef.current && !ev.message)) {
              setStatusMessage(pauseReasonToMessage(ev.reason, ev.message));
            }
          }
        });

        if (sessionTokenRef.current !== token) {
          await session?.stop().catch(() => undefined);
          return;
        }
        activeSessionRef.current = session;
      } catch (err) {
        if (sessionTokenRef.current !== token) return;
        if (webOfflineEnabled) {
          switchToOfflineNoteMode(
            "No se pudo iniciar el dictado del navegador. Graba una nota de voz offline:"
          );
          return;
        }
        setPhase("paused");
        setStatusMessage(err instanceof Error ? err.message : "No se pudo iniciar el micrófono.");
      }
      return;
    }

    try {
      const res = await voiceAdapter.listenOnceEsEs();
      if (sessionTokenRef.current !== token) return;
      if (res.status === "ok" && res.text.trim()) {
        const next = joinTranscriptSegments(committedRef.current, res.text.trim());
        committedRef.current = next;
        setCommittedText(next);
        setPhase("paused");
        setStatusMessage("Texto dictado listo. Edítalo, sigue dictando o pulsa Enviar.");
        return;
      }
      if (res.status === "unavailable" && webOfflineEnabled) {
        switchToOfflineNoteMode(
          "Dictado directo no disponible en este navegador. Graba una nota de voz offline:"
        );
        return;
      }
      setPhase("paused");
      if (res.status === "permission_denied") {
        setStatusMessage(
          "Permiso de micrófono denegado. Puedes escribir tu orden directamente aquí."
        );
      } else if (res.status === "unavailable") {
        setStatusMessage(
          "Reconocimiento de voz offline no disponible en este dispositivo. Escribe tu orden aquí:"
        );
      } else if (res.status === "error") {
        setStatusMessage(`Incidencia de audio (${res.reason}). Escribe o reintenta:`);
      } else {
        setStatusMessage("Dictado en pausa. Escribe o pulsa Seguir cuando quieras.");
      }
    } catch (err) {
      if (sessionTokenRef.current !== token) return;
      setPhase("paused");
      setStatusMessage(err instanceof Error ? err.message : "No se pudo iniciar el micrófono.");
    }
  }, [stopOfflineRecorderOnly, switchToOfflineNoteMode, voiceAdapter, webOfflineEnabled]);

  useEffect(() => {
    if (!open) {
      sessionTokenRef.current += 1;
      stopOfflineRecorderOnly();
      revokePreviewAudio();
      setSavedNoteId(null);
      setSavedNotePendingModel(false);
      setLocalTranscribing(false);
      const active = activeSessionRef.current;
      activeSessionRef.current = null;
      if (active) {
        void active.stop();
      } else {
        void voiceAdapter.stop?.();
      }
      return;
    }

    committedRef.current = "";
    interimRef.current = "";
    setCommittedText("");
    setInterimText("");
    setSavedNoteId(null);
    setSavedNotePendingModel(false);
    setLocalTranscribing(false);
    revokePreviewAudio();

    if (webOfflineEnabled) {
      const preferLocal =
        offlineVoice.modelStatus.downloaded && offlineVoice.modelStatus.preferLocalWhenOnline;
      const shouldStartOffline =
        !offlineVoice.isOnline || !hasBrowserSpeechRecognition() || preferLocal;
      if (shouldStartOffline) {
        switchToOfflineNoteMode(
          !offlineVoice.isOnline
            ? "Sin cobertura: graba una nota de voz offline. Se guarda en tu dispositivo."
            : preferLocal
              ? "Modo local (Whisper Tiny · sin cortes por silencio). Pulsa Grabar nota."
              : "Dictado directo no disponible en este navegador. Graba una nota de voz offline:"
        );
        return;
      }
    }

    void startListeningSession();

    return () => {
      sessionTokenRef.current += 1;
      stopOfflineRecorderOnly();
      revokePreviewAudio();
      const active = activeSessionRef.current;
      activeSessionRef.current = null;
      if (active) {
        void active.stop();
      } else {
        void voiceAdapter.stop?.();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || typeof window === "undefined") {
      setMaxSheetHeightPx(null);
      return;
    }
    const updateViewport = () => {
      const vpHeight = window.visualViewport?.height ?? window.innerHeight;
      setMaxSheetHeightPx(Math.max(260, Math.floor(vpHeight - 16)));
    };
    updateViewport();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", updateViewport);
    window.addEventListener("resize", updateViewport);
    return () => {
      vv?.removeEventListener("resize", updateViewport);
      window.removeEventListener("resize", updateViewport);
    };
  }, [open]);

  useEffect(() => {
    if (phase !== "listening" || mode !== "speech" || !textareaRef.current) return;
    textareaRef.current.scrollTop = textareaRef.current.scrollHeight;
  }, [phase, mode, combinedText]);

  if (!open) return null;

  const handleClose = () => {
    stopOfflineRecorderOnly();
    if (localTranscribing) {
      offlineVoice.cancelTranscription();
      setLocalTranscribing(false);
    }
    stopActiveSessionAndConsolidate("paused");
    onClose();
  };

  const handleManualSubmit = async () => {
    if (phase === "processing" || isSubmitting || recording || localTranscribing) return;
    const candidate = joinTranscriptSegments(committedRef.current, interimRef.current).trim();
    if (!candidate) return;

    const finalText = stopActiveSessionAndConsolidate(
      "processing",
      `Procesando: «${candidate}»`
    ).trim();
    const noteIdToClean = savedNoteIdRef.current;
    try {
      await onSubmitTranscript(finalText);
      if (noteIdToClean) {
        await offlineVoice.deleteNote(noteIdToClean).catch(() => undefined);
      }
    } catch (err) {
      setPhase("paused");
      setStatusMessage(
        err instanceof Error ? err.message : "No se pudo procesar el mensaje. Reintenta Enviar."
      );
    }
  };

  const handleToggleMic = () => {
    if (phase === "processing" || isSubmitting || localTranscribing) return;
    if (mode === "offline_note") {
      if (recording) {
        void stopOfflineRecording();
      } else {
        void startOfflineRecording();
      }
      return;
    }
    if (phase === "listening") {
      stopActiveSessionAndConsolidate(
        "paused",
        "Dictado en pausa. Puedes editar el texto, pulsar Seguir o Enviar."
      );
    } else {
      void startListeningSession();
    }
  };

  const handleClear = () => {
    if (phase === "processing" || isSubmitting || recording || localTranscribing) return;
    committedRef.current = "";
    interimRef.current = "";
    setCommittedText("");
    setInterimText("");
    if (phase === "paused") {
      setStatusMessage(
        mode === "offline_note"
          ? "Texto borrado. Pulsa Grabar nota o escribe de nuevo."
          : "Texto borrado. Pulsa Seguir dictando o escribe de nuevo."
      );
    }
  };

  const handleExampleClick = async (ex: string) => {
    if (phase === "processing" || isSubmitting || recording || localTranscribing) return;
    stopActiveSessionAndConsolidate("processing", `Procesando: «${ex}»`);
    try {
      await onSubmitTranscript(ex);
    } catch (err) {
      setPhase("paused");
      setStatusMessage(err instanceof Error ? err.message : "No se pudo enviar el ejemplo.");
    }
  };

  const handleDownloadAndTranscribeSaved = async () => {
    const noteId = savedNoteIdRef.current;
    if (!noteId || offlineVoice.downloading || localTranscribing) return;
    const ok = await offlineVoice.downloadModel();
    if (!ok) return;
    setSavedNotePendingModel(false);
    setLocalTranscribing(true);
    setPhase("processing");
    setStatusMessage("Transcribiendo nota en tu dispositivo...");
    const text = await offlineVoice.transcribeNote(noteId);
    setLocalTranscribing(false);
    setPhase("paused");
    if (text !== null) {
      const merged = joinTranscriptSegments(committedRef.current, text);
      committedRef.current = merged;
      setCommittedText(merged);
      setStatusMessage(
        merged.trim()
          ? "Nota transcrita en local. Revísala o pulsa Enviar."
          : "No se detectó voz clara en la nota."
      );
    } else {
      setSavedNotePendingModel(true);
      setStatusMessage("No se pudo transcribir la nota. Sigue guardada en tu dispositivo.");
    }
  };

  const handleDeleteSavedNote = async () => {
    const noteId = savedNoteIdRef.current;
    revokePreviewAudio();
    setSavedNoteId(null);
    setSavedNotePendingModel(false);
    if (noteId) {
      await offlineVoice.deleteNote(noteId);
    }
    setStatusMessage("Nota eliminada. Pulsa Grabar nota para grabar otra.");
  };

  const hasText = combinedText.trim().length > 0;
  const locked = phase === "processing" || isSubmitting || localTranscribing;
  const isActivelyCapturing = mode === "offline_note" ? recording : phase === "listening";
  const nearLimit = recording && elapsedSec >= WARN_VOICE_NOTE_DURATION_SEC;

  const dialog = (
    <div
      data-testid={rootTestId}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className={`fixed inset-0 ${zIndexClass} flex flex-col justify-end md:items-center md:justify-center md:p-4 bg-[#2C2621]/45 backdrop-blur-[1px]`}
    >
      <div
        style={maxSheetHeightPx ? { maxHeight: `${maxSheetHeightPx}px` } : undefined}
        className="clipboard-panel mx-auto w-full max-w-md md:max-w-lg max-h-[calc(100dvh-1rem)] md:max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-t-[24px] md:rounded-[24px] border-t md:border border-[#DFD9CA] bg-[#FFFDF7] p-4 pb-6 space-y-3"
      >
        <div className="mx-auto h-1.5 w-10 rounded-full bg-[#E5DFD2] md:hidden" />

        <div className="flex items-center justify-between border-b border-[#E5DFD2] pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                isActivelyCapturing
                  ? "animate-pulse bg-terracotta text-white shadow-sm"
                  : "bg-[#4B7094] text-[#FFFDF9]"
              }`}
            >
              {isActivelyCapturing ? (
                <Mic className="h-5 w-5" />
              ) : (
                <Sparkles className="h-5 w-5" />
              )}
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-[16px] font-semibold text-[#2C2621]">{title}</h3>
              <p className="truncate text-[12px] font-semibold text-[#1B3A24]">
                {effectiveSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid={`${prefix}-close-btn`}
            aria-label="Cerrar micrófono"
            onClick={handleClose}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#6B6860] hover:bg-[#EFECE4] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {webOfflineEnabled && !recording && !localTranscribing && (
          <div className="flex items-center justify-center gap-1.5">
            {mode === "speech" && (
              <button
                type="button"
                data-testid={`${prefix}-switch-offline-btn`}
                onClick={() => switchToOfflineNoteMode()}
                className="rounded-full border border-[#E5DFD2] bg-[#F5F1E6] px-3 py-1 text-[11px] font-semibold text-[#2C2621] hover:border-terracotta cursor-pointer"
              >
                {offlineVoice.modelStatus.downloaded
                  ? "Usar modo local (sin cortes)"
                  : "Grabar nota offline"}
              </button>
            )}
            {mode === "offline_note" && offlineVoice.isOnline && hasBrowserSpeechRecognition() && (
              <button
                type="button"
                data-testid={`${prefix}-switch-speech-btn`}
                onClick={() => void startListeningSession()}
                className="rounded-full border border-[#E5DFD2] bg-[#F5F1E6] px-3 py-1 text-[11px] font-semibold text-[#2C2621] hover:border-terracotta cursor-pointer"
              >
                Volver a dictado rápido
              </button>
            )}
          </div>
        )}

        <div
          className={`rounded-2xl border px-3.5 py-2.5 text-center space-y-1.5 ${
            nearLimit
              ? "border-[#D97706]/50 bg-[#FFF3A1]"
              : "border-[#E5DFD2] bg-[#F5F1E6]"
          }`}
        >
          <p data-testid={`${prefix}-status`} className="text-[12px] leading-relaxed text-[#2C2621]">
            {localTranscribing
              ? offlineVoice.transcribeStatusMessage ?? "Transcribiendo en tu dispositivo..."
              : statusMessage}
          </p>

          {mode === "offline_note" && recording && (
            <div
              data-testid={`${prefix}-recording-timer`}
              className={`font-mono-nums text-[15px] font-bold ${
                nearLimit ? "text-[#9A3412]" : "text-[#EA580C]"
              }`}
            >
              {formatDurationMmSs(elapsedSec)} / {formatDurationMmSs(MAX_VOICE_NOTE_DURATION_SEC)}
            </div>
          )}

          {localTranscribing && (
            <div className="flex items-center justify-center gap-2 pt-0.5">
              <Loader2 className="h-4 w-4 animate-spin text-[#EA580C]" />
              <button
                type="button"
                data-testid={`${prefix}-cancel-transcribe-btn`}
                onClick={() => {
                  offlineVoice.cancelTranscription();
                  setLocalTranscribing(false);
                  setSavedNotePendingModel(true);
                  setPhase("paused");
                  setStatusMessage("Transcripción cancelada. La nota sigue guardada en tu dispositivo.");
                }}
                className="text-[11px] font-bold text-[#9A3412] underline cursor-pointer"
              >
                Cancelar transcripción
              </button>
            </div>
          )}
        </div>

        {webOfflineEnabled && savedNoteAudioUrl && savedNoteId && (
          <div
            data-testid={`${prefix}-saved-note-panel`}
            className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#2C2621]">
              <span>Nota guardada en este dispositivo</span>
              <button
                type="button"
                data-testid={`${prefix}-delete-note-btn`}
                onClick={() => void handleDeleteSavedNote()}
                className="inline-flex items-center gap-1 text-[#DC2626] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Eliminar</span>
              </button>
            </div>
            <audio
              controls
              preload="metadata"
              src={savedNoteAudioUrl}
              data-testid={`${prefix}-audio-player`}
              className="h-9 w-full rounded-lg"
            />

            {offlineVoice.downloading && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#2C2621]">
                  <span>{offlineVoice.downloadPhaseLabel ?? "Descargando motor..."}</span>
                  <span className="font-mono-nums">{offlineVoice.downloadProgress ?? 0}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#E5DFD2]">
                  <div
                    className="h-full rounded-full bg-[#EA580C] transition-all"
                    style={{ width: `${Math.max(4, offlineVoice.downloadProgress ?? 0)}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={offlineVoice.cancelDownload}
                  className="text-[11px] font-bold text-[#9A3412] underline cursor-pointer"
                >
                  Cancelar descarga
                </button>
              </div>
            )}

            {savedNotePendingModel &&
              !offlineVoice.downloading &&
              !localTranscribing &&
              offlineVoice.isOnline &&
              offlineVoice.modelStatus.supported && (
                <button
                  type="button"
                  data-testid={`${prefix}-download-and-transcribe-btn`}
                  onClick={() => void handleDownloadAndTranscribeSaved()}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] px-3 text-[12px] font-bold text-white hover:bg-[#D04B00] cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  <span>
                    {offlineVoice.modelStatus.downloaded
                      ? "Transcribir nota ahora"
                      : "Descargar motor (~65 MB) y transcribir"}
                  </span>
                </button>
              )}
          </div>
        )}

        {examples.length > 0 && !hasText && !recording && !savedNoteAudioUrl && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[#6B6860]">Ejemplos rápidos</div>
            <div className="flex flex-col gap-1.5">
              {examples.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  disabled={locked}
                  onClick={() => void handleExampleClick(ex)}
                  className="min-h-[40px] rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-left text-[12px] font-medium text-[#2C2621] hover:border-terracotta transition-colors cursor-pointer disabled:opacity-50"
                >
                  “{ex}”
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2.5">
          <textarea
            ref={textareaRef}
            rows={3}
            maxLength={TEXT_LIMITS.CHAT_INPUT}
            data-testid={`${prefix}-manual-input`}
            disabled={locked || recording}
            value={combinedText}
            onFocus={() => {
              if (mode === "speech" && phase === "listening") {
                stopActiveSessionAndConsolidate(
                  "paused",
                  "Dictado en pausa para editar. Pulsa Seguir para dictar más o Enviar."
                );
              }
            }}
            onChange={(e) => {
              const next = e.target.value;
              if (mode === "speech" && phase === "listening") {
                stopActiveSessionAndConsolidate(
                  "paused",
                  "Dictado en pausa para editar. Pulsa Seguir para dictar más o Enviar."
                );
              }
              committedRef.current = next;
              interimRef.current = "";
              setCommittedText(next);
              setInterimText("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                e.stopPropagation();
                void handleManualSubmit();
              }
            }}
            placeholder={placeholder}
            className="w-full min-h-[88px] resize-y rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3.5 py-2.5 text-[14px] leading-relaxed text-[#2C2621] placeholder:text-[#6B6860] focus:border-terracotta focus:outline-none disabled:opacity-60"
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid={`${prefix}-toggle-mic-btn`}
              data-state={mode === "offline_note" ? (recording ? "recording" : "idle") : phase}
              aria-label={
                mode === "offline_note"
                  ? recording
                    ? "Detener grabación"
                    : "Grabar nota de voz offline"
                  : phase === "listening"
                    ? "Pausar dictado"
                    : "Seguir dictando"
              }
              disabled={locked}
              onClick={handleToggleMic}
              className={`inline-flex min-h-[46px] shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-45 ${
                isActivelyCapturing
                  ? "border-terracotta bg-[#FFD6B0] text-[#4A2500]"
                  : "border-[#E5DFD2] bg-[#F5F1E6] text-[#2C2621] hover:border-terracotta"
              }`}
            >
              {mode === "offline_note" ? (
                recording ? (
                  <>
                    <Square className="h-4 w-4 shrink-0 fill-current" />
                    <span>Detener</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4 shrink-0" />
                    <span>Grabar nota</span>
                  </>
                )
              ) : phase === "listening" ? (
                <>
                  <Pause className="h-4 w-4 shrink-0" />
                  <span>Pausar</span>
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4 shrink-0" />
                  <span>{hasText ? "Seguir" : "Dictar"}</span>
                </>
              )}
            </button>

            {mode === "offline_note" && recording ? (
              <button
                type="button"
                data-testid={`${prefix}-cancel-recording-btn`}
                onClick={() => {
                  stopOfflineRecorderOnly();
                  setPhase("paused");
                  setStatusMessage("Grabación cancelada. Pulsa Grabar nota cuando quieras.");
                }}
                className="inline-flex min-h-[46px] min-w-0 flex-1 items-center justify-center gap-1 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-3 text-[12px] font-semibold text-[#6B6860] hover:text-[#2C2621] cursor-pointer"
              >
                <X className="h-4 w-4 shrink-0" />
                <span>Cancelar</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  data-testid={`${prefix}-clear-btn`}
                  aria-label="Limpiar texto dictado"
                  disabled={locked || !hasText}
                  onClick={handleClear}
                  className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-1 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-3 text-[12px] font-semibold text-[#6B6860] hover:text-[#2C2621] disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4 shrink-0" />
                  <span>Limpiar</span>
                </button>

                <button
                  type="button"
                  data-testid={`${prefix}-submit-btn`}
                  disabled={locked || !hasText}
                  onClick={() => void handleManualSubmit()}
                  className="inline-flex min-h-[46px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-[13px] font-semibold text-white hover:bg-terracotta disabled:opacity-45 cursor-pointer"
                >
                  <Send className="h-4 w-4 shrink-0" />
                  <span>Enviar</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(dialog, document.body) : dialog;
}
