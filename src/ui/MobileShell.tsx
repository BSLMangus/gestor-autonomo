import { ArrowLeft, Camera, Menu, Mic, Upload } from "lucide-react";
import type { ReactNode } from "react";
import { DOCUMENT_SCANNER_UI_ENABLED } from "../core/config/featureFlags";
import type { AppRoute } from "../core/navigation/routes";
import { CameraScannerSplitIcon } from "./CameraScannerSplitIcon";
import { GlobalBottomNav } from "./GlobalBottomNav";
import { useIsDesktopWeb } from "./useIsDesktopWeb";

interface MobileShellProps {
  currentRoute: AppRoute;
  headerTitle: string;
  isSubmitting: boolean;
  canGoBack: boolean;
  desktopSidebar?: ReactNode;
  onOpenDrawer: () => void;
  onNavigateHome: () => void;
  onOpenVoice: () => void;
  onTriggerCamera: () => void;
  onNavigateBack: () => void;
  children: ReactNode;
  banners?: ReactNode;
  bottomComposer?: ReactNode;
}

function getContentMaxWidthClass(routeName: AppRoute["name"]): string {
  if (routeName === "chat") return "max-w-3xl";
  if (routeName === "settings") return "max-w-4xl";
  if (routeName === "home") return "max-w-6xl";
  return "max-w-5xl";
}

export function MobileShell({
  currentRoute,
  headerTitle,
  isSubmitting,
  canGoBack,
  desktopSidebar,
  onOpenDrawer,
  onNavigateHome,
  onOpenVoice,
  onTriggerCamera,
  onNavigateBack,
  children,
  banners,
  bottomComposer,
}: MobileShellProps) {
  const contentMaxWidthClass = getContentMaxWidthClass(currentRoute.name);
  const isDesktopWeb = useIsDesktopWeb();

  return (
    <div
      data-testid="app-shell-root"
      className="flex h-dvh w-full max-w-full flex-col md:flex-row cotton-paper bg-[#F9F7F2] text-[#2C2621] overflow-hidden overflow-x-hidden"
    >
      {desktopSidebar}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden cotton-paper bg-[#F9F7F2]">
        {/* Franja superior mínima segura para notch/status bar; cabecera desktop en >= 768px */}
        <header className="relative z-20 shrink-0 cotton-paper border-b border-[#E5DFD2]/70 pt-safe">
          <div className="flex h-11 md:h-14 items-center justify-between gap-2 px-3 md:px-6 text-[#2C2621]">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                data-testid="open-threads-drawer-btn"
                aria-label="Abrir menú lateral"
                onClick={onOpenDrawer}
                className="flex md:hidden h-10 w-10 items-center justify-center rounded-full border border-[#E5DFD2] bg-[#FFFDF7] text-[#2C2621] shadow-[0_2px_6px_rgba(44,38,33,0.08)] hover:bg-[#F5F1E6] active:scale-95 transition-colors cursor-pointer"
              >
                <Menu className="h-5 w-5 shrink-0" strokeWidth={2.25} aria-hidden="true" />
              </button>

              {canGoBack && (
                <button
                  type="button"
                  data-testid="desktop-header-back-btn"
                  onClick={onNavigateBack}
                  className="hidden md:inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E5DFD2] bg-[#FFFDF7] px-3 text-[12px] font-semibold text-[#2C2621] shadow-xs hover:bg-[#F5F1E6] active:scale-95 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={2.1} aria-hidden="true" />
                  <span>Volver</span>
                </button>
              )}

              <h1
                data-testid="shell-header-title"
                className="sr-only md:not-sr-only md:text-[16px] md:font-bold md:tracking-[-0.2px] md:text-[#2C2621] md:truncate"
              >
                {headerTitle}
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="desktop-header-voice-btn"
                disabled={isSubmitting}
                onClick={onOpenVoice}
                className="hidden md:inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-terracotta px-4 text-[13px] font-semibold text-white shadow-xs hover:bg-primary active:scale-95 transition-colors disabled:opacity-45 cursor-pointer"
              >
                <Mic className="h-4 w-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
                <span>Voz</span>
              </button>

              <button
                type="button"
                data-testid="global-header-capture-btn"
                aria-label={
                  isDesktopWeb
                    ? "Subir documento o imagen"
                    : DOCUMENT_SCANNER_UI_ENABLED
                      ? "Capturar documento o foto de obra"
                      : "Foto para Diario de Obra"
                }
                disabled={isSubmitting}
                onClick={onTriggerCamera}
                className="flex h-10 min-w-[44px] items-center justify-center px-2.5 md:gap-1.5 md:px-3.5 rounded-full bg-[#CBE4F9]/85 text-[#143552] border border-[#4B7094]/30 hover:bg-[#CBE4F9] active:scale-95 transition-colors disabled:opacity-45 cursor-pointer"
              >
                {isDesktopWeb ? (
                  <>
                    <Upload className="h-4 w-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
                    <span className="text-[13px] font-semibold">Subir documento</span>
                  </>
                ) : DOCUMENT_SCANNER_UI_ENABLED ? (
                  <>
                    <CameraScannerSplitIcon className="h-5 w-5 shrink-0" />
                    <span className="hidden md:inline text-[13px] font-semibold">Capturar</span>
                  </>
                ) : (
                  <>
                    <Camera className="h-5 w-5 shrink-0" strokeWidth={2.1} aria-hidden="true" />
                    <span className="hidden md:inline text-[13px] font-semibold">Foto de obra</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Banners persistentes */}
        {banners && (
          <div className="shrink-0">
            <div className={`mx-auto w-full ${contentMaxWidthClass}`}>{banners}</div>
          </div>
        )}

        {/* Área central scrollable */}
        <main className="flex min-h-0 w-full max-w-full flex-1 flex-col overflow-hidden overflow-x-hidden bg-transparent">
          <div
            className={`mx-auto flex min-h-0 w-full flex-1 flex-col overflow-hidden ${contentMaxWidthClass}`}
          >
            {children}
          </div>
        </main>

        {/* Compositor limpio (solo en Asistente / Chat) */}
        {bottomComposer && <div className="shrink-0">{bottomComposer}</div>}

        {/* Barra inferior minimalista de 3 acciones globales: Inicio | Voz | Volver */}
        <GlobalBottomNav
          currentRoute={currentRoute}
          isSubmitting={isSubmitting}
          canGoBack={canGoBack}
          onNavigateHome={onNavigateHome}
          onOpenVoice={onOpenVoice}
          onNavigateBack={onNavigateBack}
        />
      </div>
    </div>
  );
}
