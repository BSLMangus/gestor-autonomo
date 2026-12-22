import { Download, Loader2, Mic, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useOfflineVoice } from "./offlineVoiceContext";

function formatMegabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${Math.max(1, Math.round(mb))} MB`;
}

export function OfflineVoiceSettingsCard() {
  const voice = useOfflineVoice();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  if (!voice.enabled) {
    return null;
  }

  const downloaded = voice.modelStatus.downloaded;
  const supported = voice.modelStatus.supported;
  const sizeLabel = formatMegabytes(voice.modelStatus.estimatedSizeBytes);

  return (
    <div
      data-testid="settings-offline-voice-card"
      className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-sm font-bold text-[#2C2621]">
            <Mic className="h-4 w-4 text-[#EA580C]" />
            <span>Voz offline (Whisper Tiny · Español)</span>
          </div>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[#6B6860]">
            Graba notas de voz sin cobertura en tu dispositivo y transcríbelas en local sin enviar
            audio a servidores externos.
          </p>
        </div>
        <span
          data-testid="settings-offline-voice-badge"
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
            downloaded ? "status-emerald" : "bg-[#EFECE4] text-[#6B6860]"
          }`}
        >
          {downloaded ? "Descargado" : "No descargado"}
        </span>
      </div>

      {!supported && (
        <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5 text-[11px] text-[#6B6860]">
          Este navegador no soporta WebAssembly / Cache API para ejecutar Whisper localmente.
        </div>
      )}

      {supported && (
        <>
          <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-3 py-2 text-[11px] text-[#2C2621] flex items-center justify-between gap-2">
            <span>
              Estado:{" "}
              <strong>{downloaded ? `Listo 100 % offline (~${sizeLabel})` : `Descarga única (~${sizeLabel})`}</strong>
            </span>
            {voice.pendingCount > 0 && (
              <span className="rounded-full bg-[#FFF3A1] px-2 py-0.5 text-[10px] font-bold text-[#3E3300]">
                {voice.pendingCount} pendiente{voice.pendingCount === 1 ? "" : "s"}
              </span>
            )}
          </div>

          {voice.downloading && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#2C2621]">
                <span className="truncate">{voice.downloadPhaseLabel ?? "Descargando..."}</span>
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
                data-testid="settings-offline-voice-cancel-btn"
                onClick={voice.cancelDownload}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] font-bold text-[#2C2621] cursor-pointer"
              >
                <X className="h-4 w-4" />
                <span>Cancelar descarga</span>
              </button>
            </div>
          )}

          {!voice.downloading && !downloaded && (
            <button
              type="button"
              data-testid="settings-offline-voice-download-btn"
              disabled={!voice.isOnline}
              onClick={() => void voice.downloadModel()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#4B7094] font-bold text-[#FFFDF9] cursor-pointer disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              <span>
                {voice.isOnline
                  ? `Descargar paquete de voz offline (~${sizeLabel})`
                  : "Conéctate para descargar el paquete"}
              </span>
            </button>
          )}

          {!voice.downloading && downloaded && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] p-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-[#2C2621]">
                    Preferir dictado local con cobertura
                  </div>
                  <p className="mt-0.5 text-[10px] text-[#6B6860]">
                    Usa Whisper local en lugar del dictado del navegador para evitar cortes por silencio.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={voice.modelStatus.preferLocalWhenOnline}
                  aria-label="Preferir dictado local con cobertura"
                  data-testid="settings-offline-voice-prefer-local-toggle"
                  onClick={() =>
                    voice.setPreferLocalWhenOnline(!voice.modelStatus.preferLocalWhenOnline)
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    voice.modelStatus.preferLocalWhenOnline ? "bg-[#EA580C]" : "bg-[#E5DFD2]"
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-[#FFFDF7] shadow transition-transform ${
                      voice.modelStatus.preferLocalWhenOnline ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              {confirmingDelete ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(false)}
                    className="min-h-[40px] flex-1 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] font-bold text-[#2C2621] cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    data-testid="settings-offline-voice-confirm-delete-btn"
                    onClick={async () => {
                      setConfirmingDelete(false);
                      await voice.deleteModelCache();
                    }}
                    className="min-h-[40px] flex-1 rounded-xl bg-[#DC2626] font-bold text-white cursor-pointer"
                  >
                    Sí, eliminar caché
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="settings-offline-voice-delete-btn"
                  disabled={voice.activeTranscribingId !== null}
                  onClick={() => setConfirmingDelete(true)}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8]/40 font-bold text-[#5A121C] cursor-pointer disabled:opacity-50"
                >
                  {voice.activeTranscribingId ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Transcribiendo nota...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-4 w-4" />
                      <span>Eliminar motor de caché</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {voice.errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8] p-2.5 text-[11px] font-semibold text-[#5A121C]"
            >
              {voice.errorMsg}
            </div>
          )}
        </>
      )}
    </div>
  );
}
