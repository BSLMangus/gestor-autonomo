import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isNativeOfflineCacheValid,
  isWebOfflineCacheValid,
  NATIVE_OFFLINE_GRACE_MS,
  writeCachedStatus,
  type StorageLike,
} from "../src/core/billing/billingCache";
import type { SubscriptionStatus } from "../src/core/billing/billingTypes";

const mockPurchases = vi.hoisted(() => ({
  setLogLevel: vi.fn(async () => undefined),
  configure: vi.fn(async () => undefined),
  logIn: vi.fn(async () => undefined),
  getCustomerInfo: vi.fn(async () => {
    throw new Error("Network offline");
  }),
  getOfferings: vi.fn(async () => ({ current: null })),
  purchasePackage: vi.fn(async () => {
    throw new Error("Not implemented in test");
  }),
  restorePurchases: vi.fn(async () => {
    throw new Error("Not implemented in test");
  }),
  logOut: vi.fn(async () => undefined),
}));

vi.mock("@revenuecat/purchases-capacitor", () => ({
  LOG_LEVEL: { DEBUG: "DEBUG" },
  Purchases: mockPurchases,
}));

import { NativeBillingDriver } from "../src/core/billing/nativeBillingDriver";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    get length() {
      return map.size;
    },
    key: (index) => Array.from(map.keys())[index] ?? null,
  };
}

function createStatus(overrides: Partial<SubscriptionStatus> = {}): SubscriptionStatus {
  const baseTime = Date.parse("2026-12-01T10:00:00.000Z");
  return {
    isActive: true,
    isTrial: false,
    isPromotional: false,
    willRenew: true,
    productIdentifier: "gestor_autonomo_anual",
    expirationDateMs: baseTime + 24 * HOUR_MS,
    managementUrl: "https://play.google.com/store/account/subscriptions",
    source: "revenuecat",
    lastSyncedAtMs: baseTime,
    ...overrides,
  };
}

describe("Native & Web offline cache validation (P1-1)", () => {
  let storage: StorageLike;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.useFakeTimers();
    vi.stubGlobal("localStorage", storage);
    vi.stubEnv("VITE_REVENUECAT_ANDROID_API_KEY", "goog_test_key");
    mockPurchases.getCustomerInfo.mockRejectedValue(new Error("Network offline"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("isNativeOfflineCacheValid respeta la frontera exacta de 72 h con expirationDateMs !== null", () => {
    const baseTime = Date.parse("2026-12-01T10:00:00.000Z");
    const expirationDateMs = baseTime + DAY_MS;
    const cached = createStatus({ lastSyncedAtMs: baseTime, expirationDateMs });

    expect(isNativeOfflineCacheValid(cached, expirationDateMs + NATIVE_OFFLINE_GRACE_MS)).toBe(true);
    expect(isNativeOfflineCacheValid(cached, expirationDateMs + NATIVE_OFFLINE_GRACE_MS + 1)).toBe(
      false
    );
    expect(
      isNativeOfflineCacheValid(
        createStatus({ lastSyncedAtMs: baseTime, expirationDateMs: Number.NaN }),
        baseTime + HOUR_MS
      )
    ).toBe(false);
  });

  it("isNativeOfflineCacheValid aplica 72 h desde lastSyncedAtMs cuando expirationDateMs === null", () => {
    const baseTime = Date.parse("2026-12-01T10:00:00.000Z");
    const cached = createStatus({
      isPromotional: true,
      lastSyncedAtMs: baseTime,
      expirationDateMs: null,
    });

    expect(isNativeOfflineCacheValid(cached, baseTime + NATIVE_OFFLINE_GRACE_MS)).toBe(true);
    expect(isNativeOfflineCacheValid(cached, baseTime + NATIVE_OFFLINE_GRACE_MS + 1)).toBe(false);
  });

  it("rechaza timestamps futuros (lastSyncedAtMs > nowMs) y valores no finitos en web y nativo", () => {
    const nowMs = Date.parse("2026-12-10T12:00:00.000Z");

    const futureBy1Ms = createStatus({
      lastSyncedAtMs: nowMs + 1,
      expirationDateMs: nowMs + 30 * DAY_MS,
    });
    const futureBy10Days = createStatus({
      lastSyncedAtMs: nowMs + 10 * DAY_MS,
      expirationDateMs: nowMs + 40 * DAY_MS,
    });
    const nanLastSynced = createStatus({
      lastSyncedAtMs: Number.NaN,
      expirationDateMs: nowMs + 30 * DAY_MS,
    });

    expect(isWebOfflineCacheValid(futureBy1Ms, nowMs)).toBe(false);
    expect(isWebOfflineCacheValid(futureBy10Days, nowMs)).toBe(false);
    expect(isWebOfflineCacheValid(createStatus({ lastSyncedAtMs: nowMs - HOUR_MS }), Number.NaN)).toBe(
      false
    );

    expect(isNativeOfflineCacheValid(futureBy1Ms, nowMs)).toBe(false);
    expect(isNativeOfflineCacheValid(futureBy10Days, nowMs)).toBe(false);
    expect(isNativeOfflineCacheValid(nanLastSynced, nowMs)).toBe(false);
    expect(
      isNativeOfflineCacheValid(createStatus({ lastSyncedAtMs: nowMs - HOUR_MS }), Number.NaN)
    ).toBe(false);
  });

  it("NativeBillingDriver.syncForUser permite caché activa dentro de 72 h y en la frontera exacta", async () => {
    const baseTime = Date.parse("2026-12-01T10:00:00.000Z");
    const expirationDateMs = baseTime + DAY_MS;
    const cached = createStatus({ lastSyncedAtMs: baseTime, expirationDateMs });
    writeCachedStatus("user_within_grace", cached, storage);

    const driver = new NativeBillingDriver();

    const withinGraceNow = expirationDateMs + 71 * HOUR_MS;
    vi.setSystemTime(withinGraceNow);
    const withinStatus = await driver.syncForUser("user_within_grace");
    expect(withinStatus).toEqual({ ...cached, source: "offline_cache" });

    const exactGraceNow = expirationDateMs + NATIVE_OFFLINE_GRACE_MS;
    vi.setSystemTime(exactGraceNow);
    const exactStatus = await driver.syncForUser("user_within_grace");
    expect(exactStatus).toEqual({ ...cached, source: "offline_cache" });
  });

  it("NativeBillingDriver.syncForUser devuelve estado inactivo nuevo si la caché activa superó las 72 h", async () => {
    const baseTime = Date.parse("2026-12-01T10:00:00.000Z");
    const expirationDateMs = baseTime + DAY_MS;
    const cached = createStatus({ lastSyncedAtMs: baseTime, expirationDateMs });
    writeCachedStatus("user_expired_72h", cached, storage);

    const expiredNow = expirationDateMs + NATIVE_OFFLINE_GRACE_MS + 1;
    vi.setSystemTime(expiredNow);

    const driver = new NativeBillingDriver();
    const result = await driver.syncForUser("user_expired_72h");

    expect(result).toEqual({
      isActive: false,
      isTrial: false,
      isPromotional: false,
      willRenew: false,
      productIdentifier: null,
      expirationDateMs: null,
      managementUrl: null,
      source: "offline_cache",
      lastSyncedAtMs: expiredNow,
    });
  });

  it("NativeBillingDriver.syncForUser expira tras 72 h cuando expirationDateMs === null", async () => {
    const baseTime = Date.parse("2026-12-01T10:00:00.000Z");
    const cached = createStatus({
      isPromotional: true,
      lastSyncedAtMs: baseTime,
      expirationDateMs: null,
    });
    writeCachedStatus("user_null_expiry", cached, storage);

    const expiredNow = baseTime + NATIVE_OFFLINE_GRACE_MS + 1;
    vi.setSystemTime(expiredNow);

    const driver = new NativeBillingDriver();
    const result = await driver.syncForUser("user_null_expiry");

    expect(result).toEqual({
      isActive: false,
      isTrial: false,
      isPromotional: false,
      willRenew: false,
      productIdentifier: null,
      expirationDateMs: null,
      managementUrl: null,
      source: "offline_cache",
      lastSyncedAtMs: expiredNow,
    });
  });

  it("NativeBillingDriver.syncForUser rechaza caché activa con lastSyncedAtMs en el futuro", async () => {
    const nowMs = Date.parse("2026-12-10T12:00:00.000Z");
    const cached = createStatus({
      lastSyncedAtMs: nowMs + 2 * DAY_MS,
      expirationDateMs: nowMs + 30 * DAY_MS,
    });
    writeCachedStatus("user_future_clock", cached, storage);

    vi.setSystemTime(nowMs);
    const driver = new NativeBillingDriver();
    const result = await driver.syncForUser("user_future_clock");

    expect(result).toEqual({
      isActive: false,
      isTrial: false,
      isPromotional: false,
      willRenew: false,
      productIdentifier: null,
      expirationDateMs: null,
      managementUrl: null,
      source: "offline_cache",
      lastSyncedAtMs: nowMs,
    });
  });

  it("NativeBillingDriver.syncForUser preserva metadatos si la caché ya era inactiva y devuelve inactivo si no hay caché", async () => {
    const baseTime = Date.parse("2026-12-01T10:00:00.000Z");
    const inactiveCached = createStatus({
      isActive: false,
      willRenew: false,
      productIdentifier: null,
      expirationDateMs: null,
      managementUrl: "https://play.google.com/store/account/subscriptions?saved=1",
      source: "revenuecat",
      lastSyncedAtMs: baseTime,
    });
    writeCachedStatus("user_inactive_cached", inactiveCached, storage);

    const nowMs = baseTime + 5 * DAY_MS;
    vi.setSystemTime(nowMs);
    const driver = new NativeBillingDriver();

    const inactiveResult = await driver.syncForUser("user_inactive_cached");
    expect(inactiveResult).toEqual({ ...inactiveCached, source: "offline_cache" });

    const missingResult = await driver.syncForUser("user_no_cache");
    expect(missingResult).toEqual({
      isActive: false,
      isTrial: false,
      isPromotional: false,
      willRenew: false,
      productIdentifier: null,
      expirationDateMs: null,
      managementUrl: null,
      source: "offline_cache",
      lastSyncedAtMs: nowMs,
    });
  });
});
