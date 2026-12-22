export const DIRECT_INSTALL_CANONICAL_URL = "https://app.gestorautonomo.com/?install=1";

export type DirectInstallSheetMode =
  | "prompt"
  | "manual_fallback"
  | "ios_safari"
  | "ios_non_safari";

export function isStandaloneDisplayMode(
  win: Window | undefined = typeof window !== "undefined" ? window : undefined,
  nav: Navigator | undefined = typeof navigator !== "undefined" ? navigator : undefined
): boolean {
  const matchStandalone =
    typeof win?.matchMedia === "function" &&
    win.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = Boolean((nav as { standalone?: boolean } | undefined)?.standalone);
  return matchStandalone || iosStandalone;
}

export function isIosMobileBrowser(
  userAgent: string = typeof navigator !== "undefined" ? navigator.userAgent : "",
  maxTouchPoints: number = typeof navigator !== "undefined" ? navigator.maxTouchPoints ?? 0 : 0
): boolean {
  if (!userAgent) return false;
  const isIosDevice = /iPhone|iPad|iPod/i.test(userAgent);
  const isIpadOsDesktopUa = /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
  return isIosDevice || isIpadOsDesktopUa;
}

export function isIosSafariBrowser(
  userAgent: string = typeof navigator !== "undefined" ? navigator.userAgent : "",
  maxTouchPoints: number = typeof navigator !== "undefined" ? navigator.maxTouchPoints ?? 0 : 0
): boolean {
  if (!isIosMobileBrowser(userAgent, maxTouchPoints)) return false;
  const isThirdPartyOrInAppIosBrowser =
    /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA\/|FBAN|FBAV|FBIOS|Instagram|WhatsApp|LinkedInApp|Line\/|TikTok|BytedanceWebview|musical_ly|Twitter|MicroMessenger|Snapchat|Pinterest/i.test(
      userAgent
    );
  if (isThirdPartyOrInAppIosBrowser) return false;
  return /Version\//i.test(userAgent) && /Safari/i.test(userAgent) && /WebKit/i.test(userAgent);
}

export function isIosNonSafariBrowser(
  userAgent: string = typeof navigator !== "undefined" ? navigator.userAgent : "",
  maxTouchPoints: number = typeof navigator !== "undefined" ? navigator.maxTouchPoints ?? 0 : 0
): boolean {
  return isIosMobileBrowser(userAgent, maxTouchPoints) && !isIosSafariBrowser(userAgent, maxTouchPoints);
}

export function hasInstallQueryParam(
  search: string = typeof window !== "undefined" ? window.location.search : ""
): boolean {
  return new URLSearchParams(search).get("install") === "1";
}

export function stripInstallParamFromUrl(urlParts: {
  pathname: string;
  search: string;
  hash: string;
}): string | null {
  const params = new URLSearchParams(urlParts.search);
  if (!params.has("install")) {
    return null;
  }
  params.delete("install");
  const nextSearch = params.toString();
  return `${urlParts.pathname}${nextSearch ? `?${nextSearch}` : ""}${urlParts.hash}`;
}

export function cleanInstallQueryParam(
  win: Window | undefined = typeof window !== "undefined" ? window : undefined
): boolean {
  if (!win?.location || typeof win.history?.replaceState !== "function") {
    return false;
  }
  const nextUrl = stripInstallParamFromUrl(win.location);
  if (nextUrl === null) {
    return false;
  }
  win.history.replaceState(win.history.state, "", nextUrl);
  return true;
}

export function resolveDirectInstallSheetMode(params: {
  isNative: boolean;
  isStandalone: boolean;
  installRequested: boolean;
  hasDeferredPrompt: boolean;
  isIosSafari: boolean;
  isIosNonSafari: boolean;
}): DirectInstallSheetMode | null {
  if (params.isNative || params.isStandalone || !params.installRequested) {
    return null;
  }
  if (params.isIosSafari) {
    return "ios_safari";
  }
  if (params.isIosNonSafari) {
    return "ios_non_safari";
  }
  return params.hasDeferredPrompt ? "prompt" : "manual_fallback";
}

export function shouldShowPwaInstallPrompt(params: {
  isNative: boolean;
  isStandalone: boolean;
  dismissed: boolean;
  hasDeferredPrompt: boolean;
  isIosSafari: boolean;
  suppressForDirectInstallSheet?: boolean;
}): boolean {
  if (
    params.isNative ||
    params.isStandalone ||
    params.dismissed ||
    params.suppressForDirectInstallSheet
  ) {
    return false;
  }
  return params.hasDeferredPrompt || params.isIosSafari;
}
