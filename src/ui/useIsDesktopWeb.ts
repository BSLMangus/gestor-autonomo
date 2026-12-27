import { Capacitor } from "@capacitor/core";
import { useSyncExternalStore } from "react";

const DESKTOP_MEDIA_QUERY = "(min-width: 768px)";

function getSnapshot(): boolean {
  if (Capacitor.isNativePlatform()) {
    return false;
  }
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
}

function getServerSnapshot(): boolean {
  return false;
}

function subscribe(onStoreChange: () => void): () => void {
  if (
    Capacitor.isNativePlatform() ||
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return () => undefined;
  }
  const mql = window.matchMedia(DESKTOP_MEDIA_QUERY);
  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", onStoreChange);
    return () => {
      mql.removeEventListener("change", onStoreChange);
    };
  }
  // Fallback for older browsers
  const legacyMql = mql as MediaQueryList & {
    addListener?: (listener: () => void) => void;
    removeListener?: (listener: () => void) => void;
  };
  if (typeof legacyMql.addListener === "function") {
    legacyMql.addListener(onStoreChange);
    return () => {
      legacyMql.removeListener?.(onStoreChange);
    };
  }
  return () => undefined;
}

/**
 * Devuelve true únicamente en Web de escritorio (!Capacitor.isNativePlatform() && viewport >= 768px).
 * Usa useSyncExternalStore para evitar parpadeos iniciales entre móvil y escritorio.
 */
export function useIsDesktopWeb(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
