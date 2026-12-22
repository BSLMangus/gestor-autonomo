import { ChevronDown, ChevronUp, Download, Loader2, Mic, Send, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { formatDurationMmSs } from "./audioRecorder";
import { useOfflineVoice } from "./offlineVoiceContext";
import type { OfflineVoiceNoteRecord } from "./offlineVoiceQueue";

function VoiceNoteAudioPlayer({
  noteId,
  loadNoteAudioUrl,
}: {
  noteId: string;
  loadNoteAudioUrl: (id: string) => Promise<{ url: string; revoke: () => void } | null>;
}) {
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let revoke: (() => void) | null = null;
    void loadNoteAudioUrl(noteId).then((res) => {
      if (!active) {
        res?.revoke();
        return;
      }
      if (res) {
        revoke = res.revoke;
        setAudioUrl(res.url);
      }
    });
    return () => {
      active = false;
      revoke?.();
    };
  }, [noteId, loadNoteAudioUrl]);

  if (!audioUrl) return null;
  return (
    <audio
      controls
      preload="metadata"
      src={audioUrl}
      className="h-9 w-full rounded-lg"
      data-testid={`offline-voice-player-${noteId}`}
    />
  );
}

function formatNoteDate(ms: number): string {
  try {
    return new Date(ms).toLocaleString("es-ES", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function OfflineVoiceNotesBanner({
  onSendTranscript,
}: {
  onSendTranscript: (text: string) => Promise<void>;
}) {
  const voice = useOfflineVoice();
  const [expanded, setExpanded] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);

  if (!voice.enabled || voice.notes.length === 0) {
    return null;
  }

  const pendingNotes = voice.notes.filter(
    (n) => n.status === "pending_model" || n.status === "error"
  );
  const doneNotes = voice.notes.filter((n) => n.status === "done");
  const modelDownloaded = voice.modelStatus.downloaded;

  const handleSendDone = async (note: OfflineVoiceNoteRecord) => {
    const text = note.transcriptText.trim();
    if (!text || sendingId) return;
    setSendingId(note.id);
    try {
      await onSendTranscript(text);
      await voice.deleteNote(note.id);
    } finally {
      setSendingId(null);
    }
  };

  return (
    <div
      data-testid="offline-voice-notes-banner"
      className="rounded-2xl border border-[#E6B84C]/60 bg-[#FFF8DC] px-3.5 py-2.5 text-xs text-[#3E3300] space-y-2"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <Mic className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
          <div className="min-w-0">
            <div className="font-bold leading-snug">
              {pendingNotes.length > 0
                ? `${pendingNotes.length} nota${pendingNotes.length === 1 ? "" : "s"} de voz pendiente${pendingNotes.length === 1 ? "" : "s"} de transcribir`
                : `${doneNotes.length} nota${doneNotes.length === 1 ? "" : "s"} de voz transcrita${doneNotes.length === 1 ? "" : "s"} lista${doneNotes.length === 1 ? "" : "s"}`}
            </div>
            <p className="mt-0.5 text-[11px] leading-snug opacity-90">
              {pendingNotes.length > 0
                ? voice.isOnline && !modelDownloaded
                  ? "Tienes cobertura. Descarga el motor de voz offline una sola vez (~65 MB) para transcribirlas en tu dispositivo."
                  : !voice.isOnline && !modelDownloaded
                    ? "Guardada en tu dispositivo. Al recuperar cobertura podrás descargar el motor una sola vez y transcribirla."
                    : "Lista para transcribir 100 % en tu dispositivo."
                : "Revisa el texto o envíalo directamente al asistente."}
            </p>
          </div>
        </div>
        <button
          type="button"
          data-testid="offline-voice-banner-toggle"
          aria-label={expanded ? "Ocultar notas de voz" : "Ver notas de voz"}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-[#F3E6B0] cursor-pointer"
        >
          {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
      </div>

      {voice.downloading && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold">
            <span className="truncate">{voice.downloadPhaseLabel ?? "Descargando motor..."}</span>
            <span className="font-mono-nums">{voice.downloadProgress ?? 0}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#E5DFD2]">
            <div
              className="h-full rounded-full bg-[#EA580C] transition-all"
              style={{ width: `${Math.max(4, voice.downloadProgress ?? 0)}%` }}
            />
          </div>
          <button
            type="button"
            onClick={voice.cancelDownload}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#9A3412] underline cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            Cancelar descarga
          </button>
        </div>
      )}

      {!voice.downloading && pendingNotes.length > 0 && (voice.isOnline || modelDownloaded) && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="offline-voice-process-all-btn"
            disabled={voice.activeTranscribingId !== null || !voice.modelStatus.supported}
            onClick={() => void voice.downloadAndTranscribePending()}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] px-3 text-[11px] font-bold text-white hover:bg-[#D04B00] disabled:opacity-50 cursor-pointer"
          >
            {voice.activeTranscribingId ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{voice.transcribeStatusMessage ?? "Transcribiendo..."}</span>
              </>
            ) : modelDownloaded ? (
              <>
                <Mic className="h-3.5 w-3.5" />
                <span>Transcribir ahora</span>
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                <span>Descargar motor (~65 MB) y transcribir</span>
              </>
            )}
          </button>
          {voice.activeTranscribingId && (
            <button
              type="button"
              onClick={voice.cancelTranscription}
              className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 text-[11px] font-bold text-[#3E3300] cursor-pointer"
            >
              Cancelar
            </button>
          )}
        </div>
      )}

      {voice.errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8] px-2.5 py-1.5 text-[11px] font-semibold text-[#5A121C]"
        >
          {voice.errorMsg}
        </div>
      )}

      {expanded && (
        <div className="space-y-2 pt-1 border-t border-[#E6B84C]/40">
          {voice.notes.map((note) => (
            <div
              key={note.id}
              data-testid={`offline-voice-note-card-${note.id}`}
              className="rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] p-2.5 space-y-2 text-[#2C2621]"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold">
                  {note.contextLabel} · {formatDurationMmSs(note.durationMs / 1000)}
                </span>
                <span className="text-[10px] text-[#6B6860]">{formatNoteDate(note.createdAtMs)}</span>
              </div>

              <VoiceNoteAudioPlayer noteId={note.id} loadNoteAudioUrl={voice.loadNoteAudioUrl} />

              {note.status === "transcribing" && (
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#9A3412]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{voice.transcribeStatusMessage ?? "Transcribiendo..."}</span>
                </div>
              )}

              {note.status === "error" && note.errorMessage && (
                <div className="text-[11px] font-semibold text-[#991B1B]">{note.errorMessage}</div>
              )}

              {note.status === "done" && (
                <div className="rounded-lg bg-[#F5F1E6] px-2.5 py-1.5 text-[12px] text-[#2C2621]">
                  {note.transcriptText || "(Sin texto detectado en el audio)"}
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                {note.status === "done" && note.transcriptText.trim() && (
                  <button
                    type="button"
                    disabled={sendingId === note.id}
                    onClick={() => void handleSendDone(note)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#4B7094] px-2.5 text-[11px] font-bold text-[#FFFDF9] cursor-pointer disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Enviar</span>
                  </button>
                )}
                {(note.status === "pending_model" || note.status === "error") &&
                  modelDownloaded &&
                  !voice.activeTranscribingId && (
                    <button
                      type="button"
                      onClick={() => void voice.transcribeNote(note.id)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#EA580C] px-2.5 text-[11px] font-bold text-white cursor-pointer"
                    >
                      <Mic className="h-3.5 w-3.5" />
                      <span>Transcribir</span>
                    </button>
                  )}
                <button
                  type="button"
                  aria-label="Eliminar nota de voz"
                  onClick={() => void voice.deleteNote(note.id)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E5DFD2] bg-[#F5F1E6] px-2.5 text-[11px] font-semibold text-[#6B6860] hover:text-[#DC2626] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Borrar</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
