import { Download, Share, X } from "lucide-react";
import type { PwaInstallPromptState } from "../features/pwa/usePwaInstallPrompt";

export interface PwaInstallBannerProps {
  state: PwaInstallPromptState;
}

export function PwaInstallBanner({ state }: PwaInstallBannerProps) {
  const { visible, mode, installing, triggerInstall, dismiss } = state;

  if (!visible || !mode) {
    return null;
  }

  return (
    <div
      data-testid="pwa-install-banner"
      role="status"
      className="mx-auto flex w-full max-w-full items-start gap-2.5 rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2.5 text-xs text-[#2C2621] shadow-[0_2px_8px_rgba(44,38,33,0.06)] overflow-hidden"
    >
      <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFD6B0] text-[#4A2500]">
        {mode === "ios_safari" ? (
          <Share className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Download className="h-4 w-4" aria-hidden="true" />
        )}
      </span>

      <div className="min-w-0 flex-1 space-y-1.5">
        {mode === "ios_safari" ? (
          <>
            <div className="font-bold text-[#2C2621]">Instala Gestor Autónomo</div>
            <p className="text-[11px] leading-snug text-[#6B6860] break-words">
              Pulsa <strong>Compartir</strong> → <strong>«Añadir a pantalla de inicio»</strong>{" "}
              para acceso rápido y proteger tus datos frente a la limpieza de 7 días de Safari.
            </p>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="font-bold text-[#2C2621]">Instala Gestor Autónomo</div>
              <div className="text-[11px] leading-snug text-[#6B6860]">
                Acceso directo en tu pantalla y uso sin conexión.
              </div>
            </div>
            <button
              type="button"
              data-testid="pwa-install-btn"
              disabled={installing}
              onClick={() => void triggerInstall()}
              className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#D04B00] px-3 text-[11px] font-bold text-white hover:bg-[#EA580C] disabled:opacity-50 cursor-pointer transition-colors"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {installing ? "Instalando..." : "Instalar app"}
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        data-testid="pwa-install-dismiss-btn"
        aria-label="Ocultar aviso de instalación"
        onClick={dismiss}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#6B6860] hover:bg-[#EFECE4] cursor-pointer"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
