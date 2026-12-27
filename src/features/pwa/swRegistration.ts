import { Capacitor } from "@capacitor/core";
import { registerSW } from "virtual:pwa-register";

export async function setupServiceWorker(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }

  if (Capacitor.isNativePlatform()) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.allSettled(registrations.map((reg) => reg.unregister()));
    } catch {
      // Limpieza defensiva silenciosa dentro del WebView nativo
    }
    return;
  }

  if (import.meta.env.DEV || import.meta.env.MODE === "capacitor") {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.allSettled(registrations.map((reg) => reg.unregister()));
    } catch {
      // Limpieza defensiva silenciosa en desarrollo
    }
    return;
  }

  try {
    registerSW({
      immediate: true,
      onRegisterError() {
        // No bloquear el arranque si el navegador rechaza el registro del SW
      },
    });
  } catch {
    // Fallback silencioso en contextos sin soporte completo de SW
  }
}
