export interface StoragePersistenceResult {
  supported: boolean;
  persisted: boolean;
  alreadyPersisted: boolean;
}

export interface StorageManagerLike {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

export async function requestPersistentWebStorage(
  storageLike: StorageManagerLike | null | undefined = typeof navigator !== "undefined"
    ? navigator.storage
    : undefined
): Promise<StoragePersistenceResult> {
  if (!storageLike || typeof storageLike.persist !== "function") {
    return {
      supported: false,
      persisted: false,
      alreadyPersisted: false,
    };
  }

  let alreadyPersisted = false;
  try {
    if (typeof storageLike.persisted === "function") {
      alreadyPersisted = Boolean(await storageLike.persisted());
    }
  } catch {
    alreadyPersisted = false;
  }

  if (alreadyPersisted) {
    return {
      supported: true,
      persisted: true,
      alreadyPersisted: true,
    };
  }

  try {
    const granted = Boolean(await storageLike.persist());
    return {
      supported: true,
      persisted: granted,
      alreadyPersisted: false,
    };
  } catch {
    return {
      supported: true,
      persisted: false,
      alreadyPersisted: false,
    };
  }
}

export async function setupWebStoragePersistence(
  onStatusChange?: (res: StoragePersistenceResult) => void
): Promise<StoragePersistenceResult> {
  const initial = await requestPersistentWebStorage();
  if (initial.persisted || !initial.supported || typeof window === "undefined") {
    return initial;
  }

  let settled = false;
  const retryPersist = async () => {
    if (settled) return;
    const next = await requestPersistentWebStorage();
    if (next.persisted) {
      settled = true;
      cleanup();
    }
    onStatusChange?.(next);
  };

  const mediaQuery =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(display-mode: standalone)")
      : null;

  const onDisplayModeChange = (ev: MediaQueryListEvent) => {
    if (ev.matches) {
      void retryPersist();
    }
  };
  const onAppInstalled = () => {
    void retryPersist();
  };

  const cleanup = () => {
    if (mediaQuery) {
      if (typeof mediaQuery.removeEventListener === "function") {
        mediaQuery.removeEventListener("change", onDisplayModeChange);
      } else if (typeof mediaQuery.removeListener === "function") {
        mediaQuery.removeListener(onDisplayModeChange);
      }
    }
    window.removeEventListener("appinstalled", onAppInstalled);
  };

  if (mediaQuery) {
    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", onDisplayModeChange);
    } else if (typeof mediaQuery.addListener === "function") {
      mediaQuery.addListener(onDisplayModeChange);
    }
  }
  window.addEventListener("appinstalled", onAppInstalled);

  return initial;
}
