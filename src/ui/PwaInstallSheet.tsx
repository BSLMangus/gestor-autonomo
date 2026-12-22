import {
  Check,
  Copy,
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  ShieldCheck,
  Smartphone,
  WifiOff,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { BACK_PRIORITY } from "../core/navigation/routes";
import { DIRECT_INSTALL_CANONICAL_URL } from "../features/pwa/pwaEnvironment";
import type { PwaInstallPromptState } from "../features/pwa/usePwaInstallPrompt";

export interface PwaInstallSheetProps {
  state: PwaInstallPromptState;
  registerBackHandler?: (priority: number, handler: () => boolean) => () => void;
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Continuar con fallback de execCommand para WebViews restringidos
    }
  }
  if (typeof document === "undefined") {
    return false;
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function PwaInstallSheet({ state, registerBackHandler }: PwaInstallSheetProps) {
  const titleId = useId();
  const descId = useId();
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const { directInstallOpen, directInstallMode, installing, triggerInstall, closeDirectInstall } =
    state;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!directInstallOpen || !registerBackHandler) return;
    return registerBackHandler(BACK_PRIORITY.MODAL_SECONDARY + 10, () => {
      if (!installing) {
        closeDirectInstall();
      }
      return true;
    });
  }, [directInstallOpen, installing, registerBackHandler, closeDirectInstall]);

  useEffect(() => {
    if (!directInstallOpen || typeof window === "undefined") return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !installing) {
        ev.preventDefault();
        closeDirectInstall();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [directInstallOpen, installing, closeDirectInstall]);

  const handleCopySafariLink = useCallback(async () => {
    const ok = await copyTextWithFallback(DIRECT_INSTALL_CANONICAL_URL);
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 3500);
    }
  }, []);

  if (!directInstallOpen || !directInstallMode) {
    return null;
  }

  return (
    <div
      data-testid="pwa-install-sheet"
      data-install-mode={directInstallMode}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="fixed inset-0 z-[80] flex flex-col justify-end bg-[#2C2621]/45 backdrop-blur-[1px] sm:items-center sm:justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !installing) {
          closeDirectInstall();
        }
      }}
    >
      <div className="clipboard-panel mx-auto w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-[24px] sm:rounded-[24px] border-t sm:border border-[#DFD9CA] bg-[#F9F7F2] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4">
        <div className="mx-auto h-1.5 w-10 rounded-full bg-[#E5DFD2] sm:hidden" aria-hidden="true" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/icons/icon-192.png"
              alt=""
              className="h-12 w-12 shrink-0 rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] object-cover shadow-sm"
            />
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-[17px] font-bold leading-snug text-[#2C2621] break-words"
              >
                Instalar Gestor Autónomo
              </h2>
              <p
                id={descId}
                className="text-xs leading-snug text-[#6B6860] break-words"
              >
                Tu oficina y obras 100 % offline en tu pantalla de inicio
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="pwa-install-sheet-close-btn"
            disabled={installing}
            onClick={closeDirectInstall}
            aria-label="Cerrar asistente de instalación"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#6B6860] hover:bg-[#EFECE4] disabled:opacity-50 cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {directInstallMode === "prompt" && (
          <div className="space-y-3">
            <div className="rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2.5 text-xs text-[#2C2621]">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#FFD6B0] text-[#4A2500]">
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 break-words">Acceso directo en 1 toque desde tu pantalla</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#D4EDDA] text-[#1B3A24]">
                  <WifiOff className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 break-words">Uso 100 % sin conexión a pie de obra</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#CBE4F9] text-[#143552]">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 break-words">Tus datos guardados solo en tu dispositivo</span>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                data-testid="pwa-sheet-install-btn"
                disabled={installing}
                onClick={() => void triggerInstall()}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#D04B00] px-4 text-sm font-bold text-white shadow-sm hover:bg-[#EA580C] disabled:opacity-60 cursor-pointer transition-colors"
              >
                <Download className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{installing ? "Instalando..." : "Instalar Gestor Autónomo ahora"}</span>
              </button>
              <button
                type="button"
                data-testid="pwa-sheet-continue-btn"
                disabled={installing}
                onClick={closeDirectInstall}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl px-4 text-xs font-semibold text-[#6B6860] hover:bg-[#EFECE4] disabled:opacity-50 cursor-pointer transition-colors"
              >
                Continuar en el navegador
              </button>
            </div>
          </div>
        )}

        {directInstallMode === "manual_fallback" && (
          <div className="space-y-3" data-testid="pwa-sheet-manual-guide">
            <div className="rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-3 text-xs text-[#2C2621]">
              <div className="flex items-start gap-2.5">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FFD6B0] text-[11px] font-bold text-[#4A2500]">
                  1
                </span>
                <p className="min-w-0 pt-0.5 leading-snug break-words">
                  Abre el <strong>menú del navegador</strong> (icono{" "}
                  <MoreVertical className="inline h-3.5 w-3.5 align-text-bottom text-[#6B6860]" aria-hidden="true" />{" "}
                  o el icono de instalar en la barra de direcciones).
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FFD6B0] text-[11px] font-bold text-[#4A2500]">
                  2
                </span>
                <p className="min-w-0 pt-0.5 leading-snug break-words">
                  Pulsa <strong>«Instalar aplicación»</strong> o{" "}
                  <strong>«Añadir a pantalla de inicio»</strong>.
                </p>
              </div>
            </div>

            <p className="px-1 text-[11px] leading-snug text-[#6B6860] break-words">
              Si tu navegador habilita la instalación directa, el botón aparecerá automáticamente aquí.
            </p>

            <button
              type="button"
              data-testid="pwa-sheet-continue-btn"
              onClick={closeDirectInstall}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-4 text-xs font-semibold text-[#2C2621] hover:bg-[#EFECE4] cursor-pointer transition-colors"
            >
              Continuar en el navegador
            </button>
          </div>
        )}

        {directInstallMode === "ios_safari" && (
          <div className="space-y-3" data-testid="pwa-sheet-ios-safari-guide">
            <div className="rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-3 text-xs text-[#2C2621]">
              <div className="flex items-start gap-2.5">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#CBE4F9] text-[#143552]">
                  <Share className="h-4 w-4" aria-hidden="true" />
                </span>
                <p className="min-w-0 pt-0.5 leading-snug break-words">
                  <strong>1.</strong> Pulsa el botón <strong>Compartir</strong> en la barra inferior de Safari.
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#FFD6B0] text-[#4A2500]">
                  <PlusSquare className="h-4 w-4" aria-hidden="true" />
                </span>
                <p className="min-w-0 pt-0.5 leading-snug break-words">
                  <strong>2.</strong> Toca <strong>«Añadir a pantalla de inicio»</strong>{" "}
                  <span className="text-[#6B6860]">
                    (deja activado «Abrir como app web» si aparece en tu iPhone).
                  </span>
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[#E6B84C]/55 bg-[#FFF3A1] px-3 py-2 text-[11px] font-medium leading-snug text-[#3E3300] break-words">
              Instalarla protege tus datos offline frente al borrado de Safari tras 7 días.
            </div>

            <button
              type="button"
              data-testid="pwa-sheet-continue-btn"
              onClick={closeDirectInstall}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-4 text-xs font-semibold text-[#2C2621] hover:bg-[#EFECE4] cursor-pointer transition-colors"
            >
              Continuar en el navegador
            </button>
          </div>
        )}

        {directInstallMode === "ios_non_safari" && (
          <div className="space-y-3" data-testid="pwa-sheet-ios-non-safari-guide">
            <div className="rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2 text-xs text-[#2C2621]">
              <p className="leading-relaxed break-words">
                En iPhone y iPad es necesario abrir este enlace en <strong>Safari</strong> para
                instalar la app en tu pantalla de inicio.
              </p>
              <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-2.5 py-2 font-mono text-[11px] text-[#2C2621] break-all select-all">
                {DIRECT_INSTALL_CANONICAL_URL}
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                data-testid="pwa-sheet-copy-safari-link-btn"
                onClick={() => void handleCopySafariLink()}
                className={`inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold text-white shadow-sm cursor-pointer transition-colors ${
                  copied ? "bg-[#059669]" : "bg-[#D04B00] hover:bg-[#EA580C]"
                }`}
              >
                {copied ? (
                  <>
                    <Check className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span data-testid="pwa-sheet-copy-feedback">
                      ¡Enlace copiado! Ábrelo en Safari
                    </span>
                  </>
                ) : (
                  <>
                    <Copy className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span>Copiar enlace para Safari</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="pwa-sheet-continue-btn"
                onClick={closeDirectInstall}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl px-4 text-xs font-semibold text-[#6B6860] hover:bg-[#EFECE4] cursor-pointer transition-colors"
              >
                Continuar en el navegador
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
