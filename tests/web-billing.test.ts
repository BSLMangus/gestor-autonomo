import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  isWebOfflineCacheValid,
  readCachedStatus,
  WEB_OFFLINE_GRACE_MS,
  writeCachedStatus,
  type StorageLike,
} from "../src/core/billing/billingCache";
import {
  BillingUserCancelledError,
  isUserCancelledError,
  normalizeEuroPriceLabelEs,
  type RevenueCatConfig,
  type SubscriptionStatus,
} from "../src/core/billing/billingTypes";
import { applyWebBillingCspToHtml } from "../src/core/billing/webBillingCsp";
import {
  WebBillingDriver,
  type PurchasesJsInstanceLike,
  type PurchasesJsSdkLike,
  type WebBillingCustomerInfoLike,
  type WebBillingOfferingsLike,
} from "../src/core/billing/webBillingDriver";
// @ts-expect-error ESM script without .d.ts
import { findSandboxFindings } from "../scripts/guard-web-deploy.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    get length() {
      return map.size;
    },
    key: (index) => Array.from(map.keys())[index] ?? null,
  };
}

function createConfig(overrides: Partial<RevenueCatConfig> = {}): RevenueCatConfig {
  return {
    androidApiKey: "",
    webApiKey: "rcb_sb_test_web_key",
    webOfferingId: "",
    entitlementId: "pro",
    monthlySku: "gestor_autonomo_mensual",
    annualSku: "gestor_autonomo_anual",
    privacyUrl: "https://gestorautonomo.com/privacidad/",
    termsUrl: "https://gestorautonomo.com/terminos/",
    deleteAccountUrl: "https://gestorautonomo.com/eliminar-cuenta/",
    supportEmail: "soporte@gestorautonomo.com",
    ...overrides,
  };
}

function createActiveCustomerInfo(overrides?: Partial<{
  expirationDate: Date | string | null;
  managementURL: string | null;
  periodType: string;
  store: string;
  productIdentifier: string;
}>): WebBillingCustomerInfoLike {
  return {
    entitlements: {
      active: {
        pro: {
          isActive: true,
          willRenew: true,
          productIdentifier: overrides?.productIdentifier ?? "web_annual_pro",
          expirationDate:
            overrides && "expirationDate" in overrides
              ? overrides.expirationDate!
              : new Date("2027-01-15T00:00:00.000Z"),
          periodType: overrides?.periodType ?? "TRIAL",
          store: overrides?.store ?? "RC_BILLING",
        },
      },
    },
    managementURL:
      overrides && "managementURL" in overrides
        ? overrides.managementURL!
        : "https://billing.stripe.com/p/session/manage_pro",
  };
}

function createInactiveCustomerInfo(): WebBillingCustomerInfoLike {
  return {
    entitlements: { active: {} },
    managementURL: null,
  };
}

function createMockOfferings(offeringId = "default"): WebBillingOfferingsLike {
  const annualPkg = {
    identifier: "$rc_annual",
    packageType: "$rc_annual",
    product: {
      identifier: "web_annual_pro",
      price: { formattedPrice: "59,99 €" },
      defaultSubscriptionOption: { trial: { periodDuration: "P7D" } },
    },
  };
  const monthlyPkg = {
    identifier: "$rc_monthly",
    packageType: "$rc_monthly",
    product: {
      identifier: "web_monthly_pro",
      price: { formattedPrice: "7,99 €" },
      defaultSubscriptionOption: { trial: { periodDuration: "P7D" } },
    },
  };
  const offering = {
    identifier: offeringId,
    annual: annualPkg,
    monthly: monthlyPkg,
    availablePackages: [annualPkg, monthlyPkg],
  };
  return {
    all: { [offeringId]: offering },
    current: offering,
  };
}

function createMockSdk(
  instanceOverrides: Partial<PurchasesJsInstanceLike> = {}
) {
  let configured = false;
  const instance: PurchasesJsInstanceLike = {
    getCustomerInfo: vi.fn(async () => createActiveCustomerInfo()),
    changeUser: vi.fn(async () => createActiveCustomerInfo()),
    getOfferings: vi.fn(async () => createMockOfferings()),
    purchase: vi.fn(async () => ({ customerInfo: createActiveCustomerInfo() })),
    close: vi.fn(() => {
      configured = false;
    }),
    ...instanceOverrides,
  };

  const sdk: PurchasesJsSdkLike = {
    Purchases: {
      isConfigured: vi.fn(() => configured),
      configure: vi.fn(() => {
        configured = true;
        return instance;
      }),
      getSharedInstance: vi.fn(() => instance),
    },
    ErrorCode: {
      UserCancelledError: 1,
    },
  };

  return { sdk, instance };
}

describe("RevenueCat Web Billing driver, caché offline, CSP Web y guarda Sandbox", () => {
  it("configura una sola vez con firebase_uid, llama changeUser al cambiar sesión y close al salir", async () => {
    const { sdk, instance } = createMockSdk();
    const loadSdk = vi.fn(async () => sdk);
    const storage = createMemoryStorage();
    const driver = new WebBillingDriver({
      loadSdk,
      getConfig: () => createConfig(),
      isNative: () => false,
      isOnline: () => true,
      now: () => Date.parse("2026-12-22T12:00:00.000Z"),
      storage,
    });

    const first = await driver.syncForUser("fb_uid_A", { isFirebaseSession: true });
    expect(first.isActive).toBe(true);
    expect(first.isTrial).toBe(true);
    expect(first.source).toBe("revenuecat");
    expect(sdk.Purchases.configure).toHaveBeenCalledTimes(1);
    expect(sdk.Purchases.configure).toHaveBeenCalledWith({
      apiKey: "rcb_sb_test_web_key",
      appUserId: "fb_uid_A",
    });

    // Mismo usuario -> solo getCustomerInfo, no vuelve a configurar
    await driver.syncForUser("fb_uid_A", { isFirebaseSession: true });
    expect(sdk.Purchases.configure).toHaveBeenCalledTimes(1);
    expect(instance.getCustomerInfo).toHaveBeenCalledTimes(2);

    // Otro usuario -> changeUser
    await driver.syncForUser("fb_uid_B", { isFirebaseSession: true });
    expect(instance.changeUser).toHaveBeenCalledTimes(1);
    expect(instance.changeUser).toHaveBeenCalledWith("fb_uid_B");

    // Logout -> close()
    await driver.logoutUser();
    expect(instance.close).toHaveBeenCalledTimes(1);
  });

  it("mantiene la app abierta sin inicializar SDK si falta VITE_REVENUECAT_WEB_API_KEY o sesión Firebase", async () => {
    const loadSdk = vi.fn();
    const driverNoKey = new WebBillingDriver({
      loadSdk,
      getConfig: () => createConfig({ webApiKey: "" }),
      isNative: () => false,
    });

    const statusNoKey = await driverNoKey.syncForUser("fb_uid_A", { isFirebaseSession: true });
    expect(statusNoKey.isActive).toBe(true);
    expect(statusNoKey.source).toBe("unconfigured");
    expect(loadSdk).not.toHaveBeenCalled();

    const driverNoFb = new WebBillingDriver({
      loadSdk,
      getConfig: () => createConfig({ webApiKey: "rcb_sb_test_web_key" }),
      isNative: () => false,
    });
    const statusNoFb = await driverNoFb.syncForUser("local_only_id", { isFirebaseSession: false });
    expect(statusNoFb.isActive).toBe(true);
    expect(statusNoFb.source).toBe("unconfigured");
    expect(loadSdk).not.toHaveBeenCalled();
  });

  it("solicita ofertas en EUR y usa VITE_REVENUECAT_WEB_OFFERING_ID cuando está definido", async () => {
    const offerings: WebBillingOfferingsLike = {
      all: {
        default: createMockOfferings("default").current!,
        promo_navidad: {
          identifier: "promo_navidad",
          annual: {
            identifier: "$rc_annual",
            packageType: "$rc_annual",
            product: {
              identifier: "web_annual_promo",
              price: { formattedPrice: "49,99 €" },
              defaultSubscriptionOption: { trial: { periodDuration: "P14D" } },
            },
          },
          monthly: {
            identifier: "$rc_monthly",
            packageType: "$rc_monthly",
            product: {
              identifier: "web_monthly_promo",
              price: { formattedPrice: "6,99 €" },
              defaultSubscriptionOption: { trial: { periodDuration: "P7D" } },
            },
          },
          availablePackages: [],
        },
      },
      current: createMockOfferings("default").current,
    };

    const { sdk, instance } = createMockSdk({
      getOfferings: vi.fn(async () => offerings),
    });

    const driver = new WebBillingDriver({
      loadSdk: async () => sdk,
      getConfig: () => createConfig({ webOfferingId: "promo_navidad" }),
      isNative: () => false,
      isOnline: () => true,
      storage: createMemoryStorage(),
    });

    await driver.syncForUser("fb_uid_A", { isFirebaseSession: true });
    const options = await driver.getPaywallOptions();

    expect(instance.getOfferings).toHaveBeenCalledWith({ currency: "EUR" });
    expect(options[0]?.priceLabel).toBe("49,99 €/año");
    expect(options[0]?.trialDays).toBe(14);
    expect(options[1]?.priceLabel).toBe("6,99 €/mes");
    expect(options[1]?.trialDays).toBe(7);
  });

  it("normaliza a formato es-ES los precios EUR devueltos por RevenueCat y deja intactas otras monedas", async () => {
    const createOfferingsWithPrices = (annualPrice: string, monthlyPrice: string): WebBillingOfferingsLike => {
      const annualPkg = {
        identifier: "$rc_annual",
        packageType: "$rc_annual",
        product: {
          identifier: "web_annual_pro",
          price: { formattedPrice: annualPrice },
          defaultSubscriptionOption: { trial: { periodDuration: "P7D" } },
        },
      };
      const monthlyPkg = {
        identifier: "$rc_monthly",
        packageType: "$rc_monthly",
        product: {
          identifier: "web_monthly_pro",
          price: { formattedPrice: monthlyPrice },
          defaultSubscriptionOption: { trial: { periodDuration: "P7D" } },
        },
      };
      const offering = {
        identifier: "default",
        annual: annualPkg,
        monthly: monthlyPkg,
        availablePackages: [annualPkg, monthlyPkg],
      };
      return {
        all: { default: offering },
        current: offering,
      };
    };

    const getOfferings = vi
      .fn()
      .mockResolvedValueOnce(createOfferingsWithPrices("€59.99", "€7.99"))
      .mockResolvedValueOnce(createOfferingsWithPrices("€ 59.99/año", "59.99 €/mes"))
      .mockResolvedValueOnce(createOfferingsWithPrices("$59.99", "$7.99"));

    const { sdk } = createMockSdk({ getOfferings });
    const driver = new WebBillingDriver({
      loadSdk: async () => sdk,
      getConfig: () => createConfig(),
      isNative: () => false,
      isOnline: () => true,
      storage: createMemoryStorage(),
    });

    await driver.syncForUser("fb_uid_locale", { isFirebaseSession: true });

    const englishEur = await driver.getPaywallOptions();
    expect(englishEur[0]?.priceLabel).toBe("59,99 €/año");
    expect(englishEur[1]?.priceLabel).toBe("7,99 €/mes");

    const spacedAndSuffixEur = await driver.getPaywallOptions();
    expect(spacedAndSuffixEur[0]?.priceLabel).toBe("59,99 €/año");
    expect(spacedAndSuffixEur[1]?.priceLabel).toBe("59,99 €/mes");

    const nonEur = await driver.getPaywallOptions();
    expect(nonEur[0]?.priceLabel).toBe("$59.99/año");
    expect(nonEur[1]?.priceLabel).toBe("$7.99/mes");

    // Aserciones directas sobre el helper puro
    expect(normalizeEuroPriceLabelEs("€59.99")).toBe("59,99 €");
    expect(normalizeEuroPriceLabelEs("€59.99/año")).toBe("59,99 €/año");
    expect(normalizeEuroPriceLabelEs("€ 7.99/mes")).toBe("7,99 €/mes");
    expect(normalizeEuroPriceLabelEs("59.99 €/año")).toBe("59,99 €/año");
    expect(normalizeEuroPriceLabelEs("€1,299.99/año")).toBe("1.299,99 €/año");
    expect(normalizeEuroPriceLabelEs("49,99 €/año")).toBe("49,99 €/año");
    expect(normalizeEuroPriceLabelEs("6,99 €/mes")).toBe("6,99 €/mes");
    expect(normalizeEuroPriceLabelEs("$7.99/mes")).toBe("$7.99/mes");
  });

  it("compra con email e idioma español y traduce UserCancelledError sin falsos errores", async () => {
    const cancelledError = Object.assign(new Error("Checkout closed"), { errorCode: 1 });
    const purchaseMock = vi
      .fn()
      .mockRejectedValueOnce(cancelledError)
      .mockResolvedValueOnce({ customerInfo: createActiveCustomerInfo() });

    const { sdk } = createMockSdk({ purchase: purchaseMock });
    const storage = createMemoryStorage();
    const driver = new WebBillingDriver({
      loadSdk: async () => sdk,
      getConfig: () => createConfig(),
      isNative: () => false,
      isOnline: () => true,
      now: () => Date.parse("2026-12-22T12:00:00.000Z"),
      storage,
    });

    await driver.syncForUser("fb_uid_A", { isFirebaseSession: true });
    const options = await driver.getPaywallOptions();
    const annual = options[0]!;

    // 1) Cancelación del usuario -> BillingUserCancelledError
    await expect(
      driver.purchaseOption("fb_uid_A", annual, { customerEmail: "cliente@ejemplo.es" })
    ).rejects.toBeInstanceOf(BillingUserCancelledError);

    expect(isUserCancelledError(new BillingUserCancelledError())).toBe(true);
    expect(purchaseMock).toHaveBeenNthCalledWith(1, {
      rcPackage: annual.rcPackage,
      customerEmail: "cliente@ejemplo.es",
      selectedLocale: "es",
      defaultLocale: "es",
    });

    // 2) Compra exitosa -> guarda caché offline
    const bought = await driver.purchaseOption("fb_uid_A", annual, {
      customerEmail: "cliente@ejemplo.es",
    });
    expect(bought.isActive).toBe(true);
    expect(readCachedStatus("fb_uid_A", storage)?.isActive).toBe(true);
  });

  it("sincroniza/restaura suscripción en Web refrescando getCustomerInfo con firebase_uid", async () => {
    const getCustomerInfo = vi
      .fn()
      .mockResolvedValueOnce(createInactiveCustomerInfo())
      .mockResolvedValueOnce(createActiveCustomerInfo({ managementURL: null }));
    const { sdk } = createMockSdk({ getCustomerInfo });
    const storage = createMemoryStorage();

    const driver = new WebBillingDriver({
      loadSdk: async () => sdk,
      getConfig: () => createConfig(),
      isNative: () => false,
      isOnline: () => true,
      storage,
    });

    const initial = await driver.syncForUser("fb_uid_cross", { isFirebaseSession: true });
    expect(initial.isActive).toBe(false);

    // Usuario compra en Android y pulsa "Sincronizar cuenta" en Web
    const synced = await driver.restorePurchases("fb_uid_cross");
    expect(synced.isActive).toBe(true);
    expect(synced.managementUrl).toBeNull();
    expect(getCustomerInfo).toHaveBeenCalledTimes(2);
    expect(readCachedStatus("fb_uid_cross", storage)?.isActive).toBe(true);
  });

  it("aplica caché offline y periodo de gracia de 7 días acotado por expirationDate (y soporta expirationDate === null)", async () => {
    const baseNow = Date.parse("2026-12-01T10:00:00.000Z");

    const baseStatus: SubscriptionStatus = {
      isActive: true,
      isTrial: false,
      isPromotional: false,
      willRenew: true,
      productIdentifier: "web_annual_pro",
      expirationDateMs: baseNow + 30 * DAY_MS,
      managementUrl: "https://billing.stripe.com/p/session/1",
      source: "revenuecat",
      lastSyncedAtMs: baseNow,
    };

    // Dentro de los 7 días y antes de expiración -> válida
    expect(isWebOfflineCacheValid(baseStatus, baseNow + 6 * DAY_MS)).toBe(true);
    expect(isWebOfflineCacheValid(baseStatus, baseNow + WEB_OFFLINE_GRACE_MS)).toBe(true);
    // Superados los 7 días sin conexión -> inválida aunque no haya expirado aún
    expect(isWebOfflineCacheValid(baseStatus, baseNow + WEB_OFFLINE_GRACE_MS + 1)).toBe(false);

    // Expiración más corta que los 7 días -> vence en expirationDateMs
    const shortExpiry: SubscriptionStatus = { ...baseStatus, expirationDateMs: baseNow + 2 * DAY_MS };
    expect(isWebOfflineCacheValid(shortExpiry, baseNow + 2 * DAY_MS)).toBe(true);
    expect(isWebOfflineCacheValid(shortExpiry, baseNow + 2 * DAY_MS + 1)).toBe(false);

    // Edge case: acceso promocional/manual con expirationDate === null -> 7 días desde lastSyncedAtMs
    const nullExpiry: SubscriptionStatus = {
      ...baseStatus,
      isPromotional: true,
      expirationDateMs: null,
    };
    expect(isWebOfflineCacheValid(nullExpiry, baseNow + 5 * DAY_MS)).toBe(true);
    expect(isWebOfflineCacheValid(nullExpiry, baseNow + WEB_OFFLINE_GRACE_MS)).toBe(true);
    expect(isWebOfflineCacheValid(nullExpiry, baseNow + WEB_OFFLINE_GRACE_MS + 1)).toBe(false);

    // Prueba integrada con WebBillingDriver sin conexión: NO importa el SDK
    const storage = createMemoryStorage();
    writeCachedStatus("fb_uid_offline", nullExpiry, storage);
    const loadSdk = vi.fn();

    const offlineDriver = new WebBillingDriver({
      loadSdk,
      getConfig: () => createConfig(),
      isNative: () => false,
      isOnline: () => false,
      now: () => baseNow + 3 * DAY_MS,
      storage,
    });

    const offlineStatus = await offlineDriver.syncForUser("fb_uid_offline", {
      isFirebaseSession: true,
    });
    expect(offlineStatus.isActive).toBe(true);
    expect(offlineStatus.source).toBe("offline_cache");
    expect(loadSdk).not.toHaveBeenCalled();

    // Tras 8 días offline -> bloquea
    const expiredOfflineDriver = new WebBillingDriver({
      loadSdk,
      getConfig: () => createConfig(),
      isNative: () => false,
      isOnline: () => false,
      now: () => baseNow + 8 * DAY_MS,
      storage,
    });
    const expiredStatus = await expiredOfflineDriver.syncForUser("fb_uid_offline", {
      isFirebaseSession: true,
    });
    expect(expiredStatus.isActive).toBe(false);
    expect(expiredStatus.source).toBe("offline_cache");
    expect(loadSdk).not.toHaveBeenCalled();
  });

  it("openManageSubscription en Web abre solo managementURL https y nunca Google Play", () => {
    const openUrl = vi.fn();
    const driver = new WebBillingDriver({
      getConfig: () => createConfig(),
      isNative: () => false,
      openUrl,
    });

    driver.openManageSubscription({
      isActive: true,
      isTrial: false,
      isPromotional: false,
      willRenew: true,
      productIdentifier: "web_annual_pro",
      expirationDateMs: null,
      managementUrl: "https://billing.stripe.com/p/session/abc",
      source: "revenuecat",
      lastSyncedAtMs: Date.now(),
    });
    expect(openUrl).toHaveBeenCalledWith("https://billing.stripe.com/p/session/abc");

    openUrl.mockClear();
    driver.openManageSubscription({
      isActive: true,
      isTrial: false,
      isPromotional: false,
      willRenew: true,
      productIdentifier: "gestor_autonomo_anual",
      expirationDateMs: null,
      managementUrl: null,
      source: "revenuecat",
      lastSyncedAtMs: Date.now(),
    });
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("applyWebBillingCspToHtml amplía CSP Web con Stripe + Link + RevenueCat sin tocar index.html", () => {
    const baseHtml = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(baseHtml).toContain("frame-src 'none'");

    const webHtml = applyWebBillingCspToHtml(baseHtml);
    expect(webHtml).not.toContain("frame-src 'none'");

    // script-src
    expect(webHtml).toContain("https://js.stripe.com");
    expect(webHtml).toContain("https://*.js.stripe.com");
    // frame-src
    expect(webHtml).toMatch(/frame-src[^;]*https:\/\/hooks\.stripe\.com/);
    expect(webHtml).toMatch(/frame-src[^;]*https:\/\/link\.com/);
    expect(webHtml).toMatch(/frame-src[^;]*https:\/\/\*\.link\.com/);
    // connect-src
    expect(webHtml).toMatch(/connect-src[^;]*https:\/\/api\.revenuecat\.com/);
    expect(webHtml).toMatch(/connect-src[^;]*https:\/\/api\.stripe\.com/);
    expect(webHtml).toMatch(/connect-src[^;]*https:\/\/link\.com/);
    expect(webHtml).toMatch(/connect-src[^;]*https:\/\/\*\.link\.com/);
    // img-src
    expect(webHtml).toMatch(/img-src[^;]*https:\/\/\*\.stripe\.com/);
    expect(webHtml).toMatch(/img-src[^;]*https:\/\/\*\.revenuecat\.com/);
    expect(webHtml).toMatch(/img-src[^;]*https:\/\/link\.com/);
    expect(webHtml).toMatch(/img-src[^;]*https:\/\/\*\.link\.com/);
    // style-src
    expect(webHtml).toMatch(/style-src[^;]*https:\/\/js\.stripe\.com/);
  });

  it("guard-web-deploy detecta claves Sandbox rcb_sb_ en env y dist y permite claves rcb_ de producción", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rc-guard-test-"));
    try {
      fs.writeFileSync(
        path.join(tmpDir, ".env.local"),
        "VITE_REVENUECAT_WEB_API_KEY=rcb_sb_secret_test\n",
        "utf8"
      );
      fs.mkdirSync(path.join(tmpDir, "dist", "assets"), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, "dist", "assets", "index-abc.js"),
        'const key = "rcb_sb_secret_test";',
        "utf8"
      );

      const sandboxFindings = findSandboxFindings({
        rootDir: tmpDir,
        env: { VITE_REVENUECAT_WEB_API_KEY: "rcb_sb_env" },
        checkDist: true,
      });
      expect(sandboxFindings.length).toBeGreaterThanOrEqual(3);

      // Con clave de producción limpia
      fs.writeFileSync(
        path.join(tmpDir, ".env.local"),
        "VITE_REVENUECAT_WEB_API_KEY=rcb_live_prod_key\n",
        "utf8"
      );
      fs.writeFileSync(
        path.join(tmpDir, "dist", "assets", "index-abc.js"),
        'const key = "rcb_live_prod_key";',
        "utf8"
      );
      fs.writeFileSync(
        path.join(tmpDir, "dist", "assets", "chunk-web-billing-sdk.js"),
        'function cl(r){return r?r.startsWith("rcb_sb_"):!1}',
        "utf8"
      );
      const liveFindings = findSandboxFindings({
        rootDir: tmpDir,
        env: { VITE_REVENUECAT_WEB_API_KEY: "rcb_live_prod_key" },
        checkDist: true,
      });
      expect(liveFindings).toEqual([]);

      // Override explícito para despliegue abierto (" ") ignora rcb_sb_ en .env.local
      // pero sigue bloqueando si rcb_sb_ se filtra en dist/assets/
      fs.writeFileSync(
        path.join(tmpDir, ".env.local"),
        "VITE_REVENUECAT_WEB_API_KEY=rcb_sb_secret_local\n",
        "utf8"
      );
      fs.writeFileSync(
        path.join(tmpDir, "dist", "assets", "index-abc.js"),
        'const key = "";',
        "utf8"
      );
      expect(
        findSandboxFindings({
          rootDir: tmpDir,
          env: { VITE_REVENUECAT_WEB_API_KEY: " " },
          checkDist: true,
        })
      ).toEqual([]);

      fs.writeFileSync(
        path.join(tmpDir, "dist", "assets", "index-abc.js"),
        'const key = "rcb_sb_leaked";',
        "utf8"
      );
      const leakedWithOverride = findSandboxFindings({
        rootDir: tmpDir,
        env: { VITE_REVENUECAT_WEB_API_KEY: " " },
        checkDist: true,
      });
      expect(leakedWithOverride.length).toBe(1);
      expect(leakedWithOverride[0]).toContain("dist/assets/index-abc.js");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
