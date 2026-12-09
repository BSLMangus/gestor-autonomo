import { Menu } from "lucide-react";
import type { ReactNode } from "react";
import type { AppRoute } from "../core/navigation/routes";
import { CameraScannerSplitIcon } from "./CameraScannerSplitIcon";
import { GlobalBottomNav } from "./GlobalBottomNav";

interface MobileShellProps {
  currentRoute: AppRoute;
  headerTitle: string;
  isSubmitting: boolean;
  canGoBack: boolean;
  onOpenDrawer: () => void;
  onNavigateHome: () => void;
  onOpenVoice: () => void;
  onTriggerCamera: () => void;
  onNavigateBack: () => void;
  children: ReactNode;
  banners?: ReactNode;
  bottomComposer?: ReactNode;
}

export function MobileShell({
  currentRoute,
  headerTitle,
  isSubmitting,
  canGoBack,
  onOpenDrawer,
  onNavigateHome,
  onOpenVoice,
  onTriggerCamera,
  onNavigateBack,
  children,
  banners,
  bottomComposer,
}: MobileShellProps) {
  return (
    <div className="mx-auto flex h-dvh w-full max-w-full sm:max-w-md flex-col cotton-paper bg-[#F9F7F2] text-[#2C2621] sm:my-2 sm:h-[calc(100dvh-1rem)] sm:rounded-[28px] sm:border sm:border-[#E5DFD2] sm:shadow-[0_24px_64px_rgba(44,38,33,0.12)] overflow-hidden overflow-x-hidden">
      {/* Franja superior mínima segura para notch/status bar */}
      <header className="relative z-20 shrink-0 cotton-paper border-b border-[#E5DFD2]/70 pt-safe">
        <div className="flex h-11 items-center justify-between px-3 text-[#2C2621]">
          <button
            type="button"
            data-testid="open-threads-drawer-btn"
            aria-label="Abrir menú lateral"
            onClick={onOpenDrawer}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E5DFD2] bg-[#FFFDF7] text-[#2C2621] shadow-[0_2px_6px_rgba(44,38,33,0.08)] hover:bg-[#F5F1E6] active:scale-95 transition-colors cursor-pointer"
          >
            <Menu className="h-5 w-5 shrink-0" strokeWidth={2.25} aria-hidden="true" />
          </button>

          <h1 data-testid="shell-header-title" className="sr-only">
            {headerTitle}
          </h1>

          <button
            type="button"
            data-testid="global-header-capture-btn"
            aria-label="Capturar documento o foto de obra"
            disabled={isSubmitting}
            onClick={onTriggerCamera}
            className="flex h-10 min-w-[44px] items-center justify-center px-2.5 rounded-full bg-[#CBE4F9]/85 text-[#143552] border border-[#4B7094]/30 hover:bg-[#CBE4F9] active:scale-95 transition-colors disabled:opacity-45 cursor-pointer"
          >
            <CameraScannerSplitIcon className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Banners persistentes */}
      {banners && <div className="shrink-0">{banners}</div>}

      {/* Área central scrollable */}
      <main className="flex min-h-0 w-full max-w-full flex-1 flex-col overflow-hidden overflow-x-hidden bg-transparent">
        {children}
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
  );
}
