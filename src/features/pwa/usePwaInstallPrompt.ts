import { Capacitor } from "@capacitor/core";
import { useCallback, useEffect, useState } from "react";
import {
  cleanInstallQueryParam,
  hasInstallQueryParam,
  isIosNonSafariBrowser,
  isIosSafariBrowser,
  isStandaloneDisplayMode,
  resolveDirectInstallSheetMode,
  shouldShowPwaInstallPrompt,
  type DirectInstallSheetMode,
} from "./pwaEnvironment";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const DISMISS_STORAGE_KEY = "gestor_autonomo_pwa_install_dismissed_at";
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

let earlyCaptureInitialized = false;
let capturedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const deferredPromptListeners = new Set<(ev: BeforeInstallPromptEvent | null) => void>();
const appInstalledListeners = new Set<() => void>();

function clearCapturedDeferredPrompt(): void {
  capturedDeferredPrompt = null;
  for (const cb of deferredPromptListeners) {
    cb(null);
  }
}

export function initEarlyPwaInstallCapture(): void {
  if (earlyCaptureInitialized || Capacitor.isNativePlatform() || typeof window === "undefined") {
    return;
  }
  earlyCaptureInitialized = true;

  window.addEventListener("beforeinstallprompt", (ev: Event) => {
    ev.preventDefault();
    capturedDeferredPrompt = ev as BeforeInstallPromptEvent;
    for (const cb of deferredPromptListeners) {
      cb(capturedDeferredPrompt);
    }
  });

  window.addEventListener("appinstalled", () => {
    capturedDeferredPrompt = null;
    for (const cb of deferredPromptListeners) {
      cb(null);
    }
    for (const cb of appInstalledListeners) {
      cb();
    }
  });
}

function readIsDismissed(): boolean {
  try {
    const raw = globalThis.localStorage?.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || ts <= 0) return false;
    return Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

function writeDismissedNow(): void {
  try {
    globalThis.localStorage?.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
  } catch {
    // Ignorar en entornos sin localStorage disponible
  }
}

export interface PwaInstallPromptState {
  visible: boolean;
  mode: "prompt" | "ios_safari" | null;
  directInstallOpen: boolean;
  directInstallMode: DirectInstallSheetMode | null;
  installing: boolean;
  triggerInstall: () => Promise<void>;
  dismiss: () => void;
  closeDirectInstall: () => void;
}

export function usePwaInstallPrompt(): PwaInstallPromptState {
  const isNative = Capacitor.isNativePlatform();
  const [isStandalone, setIsStandalone] = useState<boolean>(() =>
    isNative ? true : isStandaloneDisplayMode()
  );
  const [isIosSafari] = useState<boolean>(() => (isNative ? false : isIosSafariBrowser()));
  const [isIosNonSafari] = useState<boolean>(() => (isNative ? false : isIosNonSafariBrowser()));
  const [dismissed, setDismissed] = useState<boolean>(() => (isNative ? true : readIsDismissed()));
  const [directInstallRequested, setDirectInstallRequested] = useState<boolean>(() =>
    isNative ? false : hasInstallQueryParam()
  );
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    isNative ? null : capturedDeferredPrompt
  );
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (isNative || typeof window === "undefined") {
      return;
    }

    initEarlyPwaInstallCapture();
    setDeferredPrompt(capturedDeferredPrompt);

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: standalone)")
        : null;

    const onDisplayModeChange = () => {
      setIsStandalone(isStandaloneDisplayMode());
    };

    const onDeferredPromptChange = (ev: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(ev);
    };

    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      setDirectInstallRequested(false);
      cleanInstallQueryParam(window);
    };

    deferredPromptListeners.add(onDeferredPromptChange);
    appInstalledListeners.add(onAppInstalled);

    if (mediaQuery) {
      if (typeof mediaQuery.addEventListener === "function") {
        mediaQuery.addEventListener("change", onDisplayModeChange);
      } else if (typeof mediaQuery.addListener === "function") {
        mediaQuery.addListener(onDisplayModeChange);
      }
    }

    return () => {
      deferredPromptListeners.delete(onDeferredPromptChange);
      appInstalledListeners.delete(onAppInstalled);
      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === "function") {
          mediaQuery.removeEventListener("change", onDisplayModeChange);
        } else if (typeof mediaQuery.removeListener === "function") {
          mediaQuery.removeListener(onDisplayModeChange);
        }
      }
    };
  }, [isNative]);

  useEffect(() => {
    if (isNative || !isStandalone || typeof window === "undefined") {
      return;
    }
    if (hasInstallQueryParam(window.location.search)) {
      cleanInstallQueryParam(window);
    }
    setDirectInstallRequested(false);
  }, [isNative, isStandalone]);

  const triggerInstall = useCallback(async () => {
    if (!deferredPrompt || installing) return;
    const promptEvent = deferredPrompt;
    setInstalling(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") {
        setDirectInstallRequested(false);
        if (!isNative && typeof window !== "undefined") {
          cleanInstallQueryParam(window);
        }
      }
    } catch {
      // Ignorar si el navegador canceló el diálogo nativo de instalación
    } finally {
      clearCapturedDeferredPrompt();
      setDeferredPrompt(null);
      setInstalling(false);
    }
  }, [deferredPrompt, installing, isNative]);

  const dismiss = useCallback(() => {
    writeDismissedNow();
    setDismissed(true);
  }, []);

  const closeDirectInstall = useCallback(() => {
    setDirectInstallRequested(false);
    if (!isNative && typeof window !== "undefined") {
      cleanInstallQueryParam(window);
    }
  }, [isNative]);

  const directInstallMode = resolveDirectInstallSheetMode({
    isNative,
    isStandalone,
    installRequested: directInstallRequested,
    hasDeferredPrompt: deferredPrompt !== null,
    isIosSafari,
    isIosNonSafari,
  });

  const directInstallOpen = directInstallMode !== null;

  const visible = shouldShowPwaInstallPrompt({
    isNative,
    isStandalone,
    dismissed,
    hasDeferredPrompt: deferredPrompt !== null,
    isIosSafari,
    suppressForDirectInstallSheet: directInstallOpen,
  });

  const mode: "prompt" | "ios_safari" | null = !visible
    ? null
    : deferredPrompt !== null
      ? "prompt"
      : isIosSafari
        ? "ios_safari"
        : null;

  return {
    visible,
    mode,
    directInstallOpen,
    directInstallMode,
    installing,
    triggerInstall,
    dismiss,
    closeDirectInstall,
  };
}
