import { afterEach, describe, expect, it, vi } from "vitest";
import { WebVoiceInputAdapter } from "../src/core/hardware/voiceAdapter";
import { LocalMemoryCoordinator } from "../src/core/memory/memoryCoordinator";
import { MediaPipeLlmAdapter } from "../src/features/llm/mediaPipeAdapter";
import {
  cleanInstallQueryParam,
  DIRECT_INSTALL_CANONICAL_URL,
  hasInstallQueryParam,
  isIosMobileBrowser,
  isIosNonSafariBrowser,
  isIosSafariBrowser,
  resolveDirectInstallSheetMode,
  shouldShowPwaInstallPrompt,
  stripInstallParamFromUrl,
} from "../src/features/pwa/pwaEnvironment";
import { requestPersistentWebStorage } from "../src/features/pwa/storagePersistence";

const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");

function stubNavigator(props: Record<string, unknown>) {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: props,
  });
}

afterEach(() => {
  if (originalNavigatorDescriptor) {
    Object.defineProperty(globalThis, "navigator", originalNavigatorDescriptor);
  }
});

describe("PWA Fase 1 y Fase 2: persistencia, entorno de instalación, voz web y blindaje WebGPU", () => {
  it("requestPersistentWebStorage no vuelve a pedir persist() si persisted() ya es true", async () => {
    const persisted = vi.fn(async () => true);
    const persist = vi.fn(async () => true);

    const res = await requestPersistentWebStorage({ persisted, persist });

    expect(res).toEqual({
      supported: true,
      persisted: true,
      alreadyPersisted: true,
    });
    expect(persisted).toHaveBeenCalledTimes(1);
    expect(persist).not.toHaveBeenCalled();
  });

  it("requestPersistentWebStorage solicita persist() cuando persisted() es false y maneja false o error sin romper", async () => {
    const grantedRes = await requestPersistentWebStorage({
      persisted: async () => false,
      persist: async () => true,
    });
    expect(grantedRes).toEqual({
      supported: true,
      persisted: true,
      alreadyPersisted: false,
    });

    const deniedRes = await requestPersistentWebStorage({
      persisted: async () => false,
      persist: async () => false,
    });
    expect(deniedRes).toEqual({
      supported: true,
      persisted: false,
      alreadyPersisted: false,
    });

    const errorRes = await requestPersistentWebStorage({
      persisted: async () => false,
      persist: async () => {
        throw new Error("Permission blocked");
      },
    });
    expect(errorRes).toEqual({
      supported: true,
      persisted: false,
      alreadyPersisted: false,
    });

    const unsupportedRes = await requestPersistentWebStorage(null);
    expect(unsupportedRes).toEqual({
      supported: false,
      persisted: false,
      alreadyPersisted: false,
    });
  });

  it("detecta Safari iOS correctamente y oculta siempre el banner en nativo o standalone", () => {
    const iphoneSafariUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
    const iphoneChromeUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1";
    const ipadDesktopUa =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
    const androidChromeUa =
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";

    expect(isIosSafariBrowser(iphoneSafariUa, 5)).toBe(true);
    expect(isIosMobileBrowser(iphoneSafariUa, 5)).toBe(true);

    expect(isIosSafariBrowser(iphoneChromeUa, 5)).toBe(false);
    expect(isIosMobileBrowser(iphoneChromeUa, 5)).toBe(true);

    expect(isIosSafariBrowser(ipadDesktopUa, 5)).toBe(true);
    expect(isIosSafariBrowser(ipadDesktopUa, 0)).toBe(false);

    expect(isIosSafariBrowser(androidChromeUa, 5)).toBe(false);
    expect(isIosMobileBrowser(androidChromeUa, 5)).toBe(false);

    expect(
      shouldShowPwaInstallPrompt({
        isNative: true,
        isStandalone: false,
        dismissed: false,
        hasDeferredPrompt: true,
        isIosSafari: true,
      })
    ).toBe(false);

    expect(
      shouldShowPwaInstallPrompt({
        isNative: false,
        isStandalone: true,
        dismissed: false,
        hasDeferredPrompt: true,
        isIosSafari: true,
      })
    ).toBe(false);

    expect(
      shouldShowPwaInstallPrompt({
        isNative: false,
        isStandalone: false,
        dismissed: true,
        hasDeferredPrompt: true,
        isIosSafari: true,
      })
    ).toBe(false);

    expect(
      shouldShowPwaInstallPrompt({
        isNative: false,
        isStandalone: false,
        dismissed: false,
        hasDeferredPrompt: false,
        isIosSafari: true,
      })
    ).toBe(true);

    expect(
      shouldShowPwaInstallPrompt({
        isNative: false,
        isStandalone: false,
        dismissed: false,
        hasDeferredPrompt: true,
        isIosSafari: false,
      })
    ).toBe(true);
  });

  it("MediaPipeLlmAdapter.checkWebGpuCapabilities bloquea iOS móvil, RAM insuficiente y ausencia de adapter", async () => {
    const adapter = new MediaPipeLlmAdapter(new LocalMemoryCoordinator());

    stubNavigator({
      userAgent: "Mozilla/5.0 (Linux; Android 14)",
      maxTouchPoints: 5,
    });
    expect(await adapter.checkWebGpuCapabilities()).toEqual({
      supported: false,
      reason: "no_webgpu_api",
    });

    stubNavigator({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      maxTouchPoints: 5,
      deviceMemory: 8,
      gpu: { requestAdapter: async () => ({}) },
    });
    expect(await adapter.checkWebGpuCapabilities()).toEqual({
      supported: false,
      reason: "ios_mobile_restricted",
    });

    stubNavigator({
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 6a)",
      maxTouchPoints: 5,
      deviceMemory: 4,
      gpu: { requestAdapter: async () => ({}) },
    });
    expect(await adapter.checkWebGpuCapabilities()).toEqual({
      supported: false,
      reason: "insufficient_ram",
      deviceMemoryGb: 4,
    });

    stubNavigator({
      userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
      maxTouchPoints: 0,
      deviceMemory: 8,
      gpu: { requestAdapter: async () => null },
    });
    expect(await adapter.checkWebGpuCapabilities()).toEqual({
      supported: false,
      reason: "no_gpu_adapter",
      deviceMemoryGb: 8,
    });

    stubNavigator({
      userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
      maxTouchPoints: 0,
      deviceMemory: 8,
      gpu: { requestAdapter: async () => ({ name: "mock-gpu" }) },
    });
    expect(await adapter.checkWebGpuCapabilities()).toEqual({
      supported: true,
      reason: "ok",
      deviceMemoryGb: 8,
    });
  });

  it("WebVoiceInputAdapter reporta offlineSupported en false", async () => {
    const voice = new WebVoiceInputAdapter();
    const avail = await voice.isAvailable();
    expect(avail.offlineSupported).toBe(false);
  });

  it("limpia ?install=1 preservando otros query params y el hash sin tocar history si no existe", () => {
    expect(DIRECT_INSTALL_CANONICAL_URL).toBe("https://app.gestorautonomo.com/?install=1");
    expect(hasInstallQueryParam("?install=1")).toBe(true);
    expect(hasInstallQueryParam("?utm_source=web&install=1&ref=qr")).toBe(true);
    expect(hasInstallQueryParam("?install=0")).toBe(false);
    expect(hasInstallQueryParam("?utm_source=web")).toBe(false);
    expect(hasInstallQueryParam("")).toBe(false);

    expect(
      stripInstallParamFromUrl({
        pathname: "/",
        search: "?utm_source=web&install=1&ref=qr",
        hash: "#/obras",
      })
    ).toBe("/?utm_source=web&ref=qr#/obras");

    expect(
      stripInstallParamFromUrl({
        pathname: "/",
        search: "?install=1",
        hash: "#/inicio",
      })
    ).toBe("/#/inicio");

    expect(
      stripInstallParamFromUrl({
        pathname: "/",
        search: "?install=1",
        hash: "",
      })
    ).toBe("/");

    expect(
      stripInstallParamFromUrl({
        pathname: "/app",
        search: "?utm_source=web",
        hash: "#/inicio",
      })
    ).toBeNull();

    const replaceState = vi.fn();
    const existingState = { idx: 2 };
    const winWithInstall = {
      location: { pathname: "/", search: "?utm_source=web&install=1&ref=qr", hash: "#/obras" },
      history: { state: existingState, replaceState },
    } as unknown as Window;

    expect(cleanInstallQueryParam(winWithInstall)).toBe(true);
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState).toHaveBeenCalledWith(existingState, "", "/?utm_source=web&ref=qr#/obras");

    const replaceStateNoop = vi.fn();
    const winWithoutInstall = {
      location: { pathname: "/", search: "?ref=qr", hash: "#/inicio" },
      history: { state: null, replaceState: replaceStateNoop },
    } as unknown as Window;

    expect(cleanInstallQueryParam(winWithoutInstall)).toBe(false);
    expect(replaceStateNoop).not.toHaveBeenCalled();
  });

  it("distingue Safari iOS de navegadores terceros/embebidos en iOS", () => {
    const iphoneSafariUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
    const ipadDesktopUa =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
    const iphoneChromeUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1";
    const iphoneFirefoxUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/131.0 Mobile/15E148 Safari/605.1.15";
    const iphoneWhatsappUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/2.24.20";
    const iphoneInstagramUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 352.0.0.29.96";
    const iphoneFacebookUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/485.0.0.0]";
    const iphoneGoogleAppUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/340.0.0 Mobile/15E148 Safari/604.1";
    const iphoneWkWebViewUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
    const androidChromeUa =
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";

    expect(isIosSafariBrowser(iphoneSafariUa, 5)).toBe(true);
    expect(isIosNonSafariBrowser(iphoneSafariUa, 5)).toBe(false);

    expect(isIosSafariBrowser(ipadDesktopUa, 5)).toBe(true);
    expect(isIosNonSafariBrowser(ipadDesktopUa, 5)).toBe(false);

    for (const nonSafariUa of [
      iphoneChromeUa,
      iphoneFirefoxUa,
      iphoneWhatsappUa,
      iphoneInstagramUa,
      iphoneFacebookUa,
      iphoneGoogleAppUa,
      iphoneWkWebViewUa,
    ]) {
      expect(isIosSafariBrowser(nonSafariUa, 5)).toBe(false);
      expect(isIosNonSafariBrowser(nonSafariUa, 5)).toBe(true);
    }

    expect(isIosSafariBrowser(androidChromeUa, 5)).toBe(false);
    expect(isIosNonSafariBrowser(androidChromeUa, 5)).toBe(false);
    expect(isIosSafariBrowser(ipadDesktopUa, 0)).toBe(false);
    expect(isIosNonSafariBrowser(ipadDesktopUa, 0)).toBe(false);
  });

  it("resolveDirectInstallSheetMode respeta Capacitor, standalone y suprime el banner cuando la hoja está abierta", () => {
    expect(
      resolveDirectInstallSheetMode({
        isNative: true,
        isStandalone: false,
        installRequested: true,
        hasDeferredPrompt: true,
        isIosSafari: false,
        isIosNonSafari: false,
      })
    ).toBeNull();

    expect(
      resolveDirectInstallSheetMode({
        isNative: false,
        isStandalone: true,
        installRequested: true,
        hasDeferredPrompt: true,
        isIosSafari: true,
        isIosNonSafari: false,
      })
    ).toBeNull();

    expect(
      resolveDirectInstallSheetMode({
        isNative: false,
        isStandalone: false,
        installRequested: false,
        hasDeferredPrompt: true,
        isIosSafari: false,
        isIosNonSafari: false,
      })
    ).toBeNull();

    expect(
      resolveDirectInstallSheetMode({
        isNative: false,
        isStandalone: false,
        installRequested: true,
        hasDeferredPrompt: true,
        isIosSafari: false,
        isIosNonSafari: false,
      })
    ).toBe("prompt");

    expect(
      resolveDirectInstallSheetMode({
        isNative: false,
        isStandalone: false,
        installRequested: true,
        hasDeferredPrompt: false,
        isIosSafari: false,
        isIosNonSafari: false,
      })
    ).toBe("manual_fallback");

    expect(
      resolveDirectInstallSheetMode({
        isNative: false,
        isStandalone: false,
        installRequested: true,
        hasDeferredPrompt: false,
        isIosSafari: true,
        isIosNonSafari: false,
      })
    ).toBe("ios_safari");

    expect(
      resolveDirectInstallSheetMode({
        isNative: false,
        isStandalone: false,
        installRequested: true,
        hasDeferredPrompt: false,
        isIosSafari: false,
        isIosNonSafari: true,
      })
    ).toBe("ios_non_safari");

    expect(
      shouldShowPwaInstallPrompt({
        isNative: false,
        isStandalone: false,
        dismissed: false,
        hasDeferredPrompt: true,
        isIosSafari: false,
        suppressForDirectInstallSheet: true,
      })
    ).toBe(false);
  });
});
