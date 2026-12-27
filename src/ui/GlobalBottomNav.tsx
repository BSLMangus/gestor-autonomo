import { ArrowLeft, Home, Mic } from "lucide-react";
import type { AppRoute } from "../core/navigation/routes";

interface GlobalBottomNavProps {
  currentRoute: AppRoute;
  isSubmitting: boolean;
  canGoBack: boolean;
  onNavigateHome: () => void;
  onOpenVoice: () => void;
  onNavigateBack: () => void;
}

export function GlobalBottomNav({
  currentRoute,
  isSubmitting,
  canGoBack,
  onNavigateHome,
  onOpenVoice,
  onNavigateBack,
}: GlobalBottomNavProps) {
  const isHome = currentRoute.name === "home";

  return (
    <nav
      data-testid="global-bottom-nav"
      aria-label="Acciones globales"
      className="nav-cream flex md:hidden h-16 shrink-0 items-center justify-between border-t border-[#E2DDD0] bg-[#F5F1E6] px-6 pb-safe z-30"
    >
      <button
        type="button"
        data-testid="global-nav-home-btn"
        aria-current={isHome ? "page" : undefined}
        onClick={onNavigateHome}
        className="flex min-w-[64px] min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl px-3 bg-[#FFF3A1]/75 text-[#4A2500] border border-[#E5DFD2] shadow-[0_1px_3px_rgba(44,38,33,0.06)] hover:bg-[#FFF3A1] transition-colors cursor-pointer"
      >
        <Home
          className="h-[22px] w-[22px]"
          strokeWidth={2.1}
          aria-hidden="true"
        />
        <span className="text-[11px] leading-[14px] font-semibold tracking-[0.2px]">
          Inicio
        </span>
      </button>

      <button
        type="button"
        data-testid="global-nav-voice-btn"
        disabled={isSubmitting}
        onClick={onOpenVoice}
        className="-mt-5 inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-terracotta px-6 text-[14px] font-semibold text-white shadow-[0_6px_18px_rgba(234,88,12,0.32)] transition-transform hover:bg-primary active:scale-[0.97] disabled:opacity-45 cursor-pointer"
      >
        <Mic className="h-[20px] w-[20px]" strokeWidth={2.2} aria-hidden="true" />
        <span>Voz</span>
      </button>

      <button
        type="button"
        data-testid="global-nav-back-btn"
        disabled={!canGoBack}
        onClick={onNavigateBack}
        className="flex min-w-[64px] min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl px-3 border border-[#E5DFD2] bg-[#FFFDF7] text-[#2C2621] shadow-[0_1px_3px_rgba(44,38,33,0.06)] hover:bg-[#EFECE4] transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-default"
      >
        <ArrowLeft className="h-[22px] w-[22px]" strokeWidth={2.1} aria-hidden="true" />
        <span className="text-[11px] leading-[14px] font-semibold tracking-[0.2px]">
          Volver
        </span>
      </button>
    </nav>
  );
}
