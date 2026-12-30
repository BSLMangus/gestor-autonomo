import type { SubscriptionStatus } from "./billingTypes";

export const NATIVE_OFFLINE_GRACE_MS = 72 * 60 * 60 * 1000; // 72h en obras/sótanos sin cobertura
export const WEB_OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1000; // 7 días en PWA sin cobertura
export const CACHE_KEY_PREFIX = "gestor_autonomo_sub_cache_v1:";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length?: number;
  key?: (index: number) => string | null;
}

function getDefaultStorage(): StorageLike | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function readCachedStatus(
  appUserId: string,
  storage: StorageLike | undefined = getDefaultStorage()
): SubscriptionStatus | null {
  try {
    const raw = storage?.getItem(`${CACHE_KEY_PREFIX}${appUserId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SubscriptionStatus;
    if (typeof parsed.isActive !== "boolean") return null;
    if (typeof parsed.lastSyncedAtMs !== "number" || !Number.isFinite(parsed.lastSyncedAtMs)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeCachedStatus(
  appUserId: string,
  status: SubscriptionStatus,
  storage: StorageLike | undefined = getDefaultStorage()
): void {
  try {
    storage?.setItem(`${CACHE_KEY_PREFIX}${appUserId}`, JSON.stringify(status));
  } catch {
    // Ignorar errores de almacenamiento en entornos sin localStorage o cuota llena
  }
}

export function clearCachedSubscriptionStatus(
  appUserId?: string,
  storage: StorageLike | undefined = getDefaultStorage()
): void {
  try {
    if (!storage) return;
    if (appUserId) {
      storage.removeItem(`${CACHE_KEY_PREFIX}${appUserId}`);
      return;
    }
    if (typeof storage.length !== "number" || typeof storage.key !== "function") {
      return;
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key?.startsWith(CACHE_KEY_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {
    // Ignorar
  }
}

export function isNativeOfflineCacheValid(
  cached: SubscriptionStatus | null,
  nowMs = Date.now()
): boolean {
  if (!cached || !cached.isActive) return false;
  if (!Number.isFinite(nowMs) || !Number.isFinite(cached.lastSyncedAtMs)) return false;
  if (cached.lastSyncedAtMs > nowMs) return false;
  if (cached.expirationDateMs === null) {
    return nowMs <= cached.lastSyncedAtMs + NATIVE_OFFLINE_GRACE_MS;
  }
  if (!Number.isFinite(cached.expirationDateMs)) return false;
  return nowMs <= cached.expirationDateMs + NATIVE_OFFLINE_GRACE_MS;
}

/**
 * Regla de gracia offline para la PWA Web:
 * - Si no hay suscripción activa en caché, no es válida.
 * - El margen de gracia es de 7 días desde la última verificación (`lastSyncedAtMs`).
 * - Si existe `expirationDateMs`, nunca se extiende más allá de dicha fecha de expiración.
 * - Si `expirationDateMs === null` (p. ej. acceso promocional/manual sin fecha de fin),
 *   aplica igualmente el margen de 7 días desde `lastSyncedAtMs`.
 */
export function isWebOfflineCacheValid(
  cached: SubscriptionStatus | null,
  nowMs = Date.now()
): boolean {
  if (!cached || !cached.isActive) return false;
  if (
    !Number.isFinite(nowMs) ||
    !Number.isFinite(cached.lastSyncedAtMs) ||
    cached.lastSyncedAtMs > nowMs
  ) {
    return false;
  }

  const syncDeadlineMs = cached.lastSyncedAtMs + WEB_OFFLINE_GRACE_MS;
  const effectiveDeadlineMs =
    cached.expirationDateMs !== null && Number.isFinite(cached.expirationDateMs)
      ? Math.min(syncDeadlineMs, cached.expirationDateMs)
      : syncDeadlineMs;

  return nowMs <= effectiveDeadlineMs;
}
