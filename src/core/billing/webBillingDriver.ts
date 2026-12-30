import { Capacitor } from "@capacitor/core";
import {
  isWebOfflineCacheValid,
  readCachedStatus,
  writeCachedStatus,
  type StorageLike,
} from "./billingCache";
import {
  BillingUserCancelledError,
  createDefaultPaywallOptions,
  createUnconfiguredStatus,
  getRevenueCatConfig,
  LAUNCH_OFFER_PRICING,
  normalizeEuroPriceLabelEs,
  type BillingDriver,
  type BillingPurchaseOptions,
  type BillingSyncOptions,
  type PaywallOfferOption,
  type RevenueCatConfig,
  type SubscriptionStatus,
} from "./billingTypes";

export interface WebBillingPriceLike {
  formattedPrice: string;
}

export interface WebBillingPricingPhaseLike {
  periodDuration?: string | null;
}

export interface WebBillingProductLike {
  identifier: string;
  price?: WebBillingPriceLike;
  currentPrice?: WebBillingPriceLike;
  defaultSubscriptionOption?: {
    trial?: WebBillingPricingPhaseLike | null;
  } | null;
}

export interface WebBillingPackageLike {
  identifier: string;
  packageType: string;
  product?: WebBillingProductLike;
  rcBillingProduct?: WebBillingProductLike;
  webBillingProduct?: WebBillingProductLike;
}

export interface WebBillingOfferingLike {
  identifier: string;
  annual?: WebBillingPackageLike | null;
  monthly?: WebBillingPackageLike | null;
  availablePackages: readonly WebBillingPackageLike[];
}

export interface WebBillingOfferingsLike {
  all: Record<string, WebBillingOfferingLike | undefined>;
  current: WebBillingOfferingLike | null;
}

export interface WebBillingEntitlementLike {
  isActive: boolean;
  willRenew: boolean;
  productIdentifier: string;
  expirationDate: Date | string | null;
  periodType?: string;
  store?: string;
}

export interface WebBillingCustomerInfoLike {
  entitlements: {
    active: Record<string, WebBillingEntitlementLike | undefined>;
  };
  managementURL: string | null;
}

export interface PurchasesJsInstanceLike {
  getCustomerInfo(): Promise<WebBillingCustomerInfoLike>;
  changeUser(newAppUserId: string): Promise<WebBillingCustomerInfoLike>;
  getOfferings(params?: { currency?: string }): Promise<WebBillingOfferingsLike>;
  purchase(params: {
    rcPackage: unknown;
    customerEmail?: string;
    selectedLocale?: string;
    defaultLocale?: string;
  }): Promise<{ customerInfo: WebBillingCustomerInfoLike }>;
  close(): void;
}

export interface PurchasesJsSdkLike {
  Purchases: {
    isConfigured(): boolean;
    configure(config: { apiKey: string; appUserId: string }): PurchasesJsInstanceLike;
    getSharedInstance(): PurchasesJsInstanceLike;
  };
  ErrorCode: {
    UserCancelledError: number;
  };
}

export interface WebBillingDriverDeps {
  loadSdk?: () => Promise<PurchasesJsSdkLike>;
  getConfig?: () => RevenueCatConfig;
  isNative?: () => boolean;
  isOnline?: () => boolean;
  now?: () => number;
  storage?: StorageLike;
  openUrl?: (url: string) => void;
}

function defaultLoadSdk(): Promise<PurchasesJsSdkLike> {
  return import("@revenuecat/purchases-js") as unknown as Promise<PurchasesJsSdkLike>;
}

function parseExpirationMs(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function parseTrialDays(isoDuration: string | null | undefined): number | undefined {
  if (!isoDuration) return undefined;
  const trimmed = isoDuration.trim().toUpperCase();
  const daysMatch = /^P(\d+)D$/.exec(trimmed);
  if (daysMatch?.[1]) {
    const days = Number.parseInt(daysMatch[1], 10);
    return Number.isFinite(days) && days > 0 ? days : undefined;
  }
  const weeksMatch = /^P(\d+)W$/.exec(trimmed);
  if (weeksMatch?.[1]) {
    const weeks = Number.parseInt(weeksMatch[1], 10);
    return Number.isFinite(weeks) && weeks > 0 ? weeks * 7 : undefined;
  }
  return undefined;
}

function formatRecurringPriceLabel(
  rawFormatted: string | undefined,
  suffix: "/año" | "/mes",
  fallback: string
): string {
  const cleaned = rawFormatted?.trim();
  if (!cleaned) return fallback;
  if (cleaned.includes("/")) return normalizeEuroPriceLabelEs(cleaned);
  return normalizeEuroPriceLabelEs(`${cleaned}${suffix}`);
}

function getPackageProduct(pkg: WebBillingPackageLike | null): WebBillingProductLike | undefined {
  if (!pkg) return undefined;
  return pkg.product ?? pkg.rcBillingProduct ?? pkg.webBillingProduct;
}

function mapCustomerInfoToStatus(
  customerInfo: WebBillingCustomerInfoLike,
  entitlementId: string,
  nowMs: number
): SubscriptionStatus {
  const entitlement = customerInfo.entitlements.active[entitlementId];
  if (!entitlement || !entitlement.isActive) {
    return {
      isActive: false,
      isTrial: false,
      isPromotional: false,
      willRenew: false,
      productIdentifier: null,
      expirationDateMs: null,
      managementUrl: customerInfo.managementURL ?? null,
      source: "revenuecat",
      lastSyncedAtMs: nowMs,
    };
  }

  return {
    isActive: true,
    isTrial: String(entitlement.periodType ?? "").toUpperCase() === "TRIAL",
    isPromotional: String(entitlement.store ?? "").toUpperCase() === "PROMOTIONAL",
    willRenew: entitlement.willRenew,
    productIdentifier: entitlement.productIdentifier || null,
    expirationDateMs: parseExpirationMs(entitlement.expirationDate),
    managementUrl: customerInfo.managementURL ?? null,
    source: "revenuecat",
    lastSyncedAtMs: nowMs,
  };
}

function createOfflineInactiveStatus(nowMs: number): SubscriptionStatus {
  return {
    isActive: false,
    isTrial: false,
    isPromotional: false,
    willRenew: false,
    productIdentifier: null,
    expirationDateMs: null,
    managementUrl: null,
    source: "offline_cache",
    lastSyncedAtMs: nowMs,
  };
}

function resolveOfflineFallback(
  appUserId: string,
  nowMs: number,
  storage?: StorageLike
): SubscriptionStatus {
  const cached = readCachedStatus(appUserId, storage);
  if (isWebOfflineCacheValid(cached, nowMs)) {
    return { ...cached!, source: "offline_cache" };
  }
  if (cached && !cached.isActive) {
    return { ...cached, source: "offline_cache" };
  }
  return createOfflineInactiveStatus(nowMs);
}

/**
 * Driver de suscripciones Web basado en @revenuecat/purchases-js.
 * - Solo se activa fuera de Capacitor (!isNative).
 * - Carga @revenuecat/purchases-js mediante import dinámico para mantener el arranque offline ligero.
 * - Este módulo se sustituye por noopWebBillingDriver.ts en el build de Capacitor mediante alias de Vite.
 */
export class WebBillingDriver implements BillingDriver {
  readonly channel = "web" as const;

  private readonly loadSdk: () => Promise<PurchasesJsSdkLike>;
  private readonly getConfig: () => RevenueCatConfig;
  private readonly isNative: () => boolean;
  private readonly isOnline: () => boolean;
  private readonly now: () => number;
  private readonly storage?: StorageLike;
  private readonly openUrl: (url: string) => void;

  private sdk: PurchasesJsSdkLike | null = null;
  private instance: PurchasesJsInstanceLike | null = null;
  private configuredUserId: string | null = null;

  constructor(deps: WebBillingDriverDeps = {}) {
    this.loadSdk = deps.loadSdk ?? defaultLoadSdk;
    this.getConfig = deps.getConfig ?? getRevenueCatConfig;
    this.isNative = deps.isNative ?? (() => Capacitor.isNativePlatform());
    this.isOnline =
      deps.isOnline ??
      (() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
    this.now = deps.now ?? (() => Date.now());
    this.storage = deps.storage;
    this.openUrl =
      deps.openUrl ?? ((url) => globalThis.open(url, "_blank", "noopener,noreferrer"));
  }

  private async ensureInstanceForUser(
    appUserId: string,
    apiKey: string
  ): Promise<{ instance: PurchasesJsInstanceLike; changedUserInfo: WebBillingCustomerInfoLike | null }> {
    if (!this.sdk) {
      this.sdk = await this.loadSdk();
    }

    const { Purchases } = this.sdk;
    if (!this.instance && !Purchases.isConfigured()) {
      this.instance = Purchases.configure({
        apiKey,
        appUserId,
      });
      this.configuredUserId = appUserId;
      return { instance: this.instance, changedUserInfo: null };
    }

    if (!this.instance) {
      this.instance = Purchases.getSharedInstance();
    }

    if (this.configuredUserId !== appUserId) {
      const info = await this.instance.changeUser(appUserId);
      this.configuredUserId = appUserId;
      return { instance: this.instance, changedUserInfo: info };
    }

    return { instance: this.instance, changedUserInfo: null };
  }

  async syncForUser(appUserId: string, options?: BillingSyncOptions): Promise<SubscriptionStatus> {
    const nowMs = this.now();
    if (this.isNative()) {
      return createUnconfiguredStatus(nowMs, true);
    }

    const cfg = this.getConfig();
    if (!cfg.webApiKey || options?.isFirebaseSession === false || !appUserId.trim()) {
      return createUnconfiguredStatus(nowMs, true);
    }

    if (!this.isOnline()) {
      return resolveOfflineFallback(appUserId, nowMs, this.storage);
    }

    try {
      const { instance, changedUserInfo } = await this.ensureInstanceForUser(
        appUserId,
        cfg.webApiKey
      );
      const customerInfo = changedUserInfo ?? (await instance.getCustomerInfo());
      const status = mapCustomerInfoToStatus(customerInfo, cfg.entitlementId, this.now());
      writeCachedStatus(appUserId, status, this.storage);
      return status;
    } catch {
      return resolveOfflineFallback(appUserId, this.now(), this.storage);
    }
  }

  async getPaywallOptions(): Promise<PaywallOfferOption[]> {
    const cfg = this.getConfig();
    const defaults = createDefaultPaywallOptions(cfg);
    if (this.isNative() || !cfg.webApiKey || !this.instance || !this.isOnline()) {
      return defaults;
    }

    const [annualDefault, monthlyDefault] = defaults;
    if (!annualDefault || !monthlyDefault) return defaults;

    try {
      const offerings = await this.instance.getOfferings({ currency: "EUR" });
      const selectedOffering =
        (cfg.webOfferingId ? offerings.all[cfg.webOfferingId] : undefined) ?? offerings.current;
      if (!selectedOffering) return defaults;

      const annualPkg =
        selectedOffering.annual ??
        selectedOffering.availablePackages.find(
          (p) =>
            p.identifier === "$rc_annual" || String(p.packageType).toUpperCase() === "$RC_ANNUAL"
        ) ??
        null;

      const monthlyPkg =
        selectedOffering.monthly ??
        selectedOffering.availablePackages.find(
          (p) =>
            p.identifier === "$rc_monthly" || String(p.packageType).toUpperCase() === "$RC_MONTHLY"
        ) ??
        null;

      const annualProd = getPackageProduct(annualPkg);
      const monthlyProd = getPackageProduct(monthlyPkg);

      const annualTrialDays =
        parseTrialDays(annualProd?.defaultSubscriptionOption?.trial?.periodDuration) ??
        LAUNCH_OFFER_PRICING.trialDays;
      const monthlyTrialDays =
        parseTrialDays(monthlyProd?.defaultSubscriptionOption?.trial?.periodDuration) ??
        LAUNCH_OFFER_PRICING.trialDays;

      const annualPriceLabel = formatRecurringPriceLabel(
        annualProd?.price?.formattedPrice ?? annualProd?.currentPrice?.formattedPrice,
        "/año",
        annualDefault.priceLabel
      );
      const monthlyPriceLabel = formatRecurringPriceLabel(
        monthlyProd?.price?.formattedPrice ?? monthlyProd?.currentPrice?.formattedPrice,
        "/mes",
        monthlyDefault.priceLabel
      );

      return [
        {
          ...annualDefault,
          sku: annualProd?.identifier ?? cfg.annualSku,
          priceLabel: annualPriceLabel,
          subtitle: `${LAUNCH_OFFER_PRICING.annualMonthlyEquivalentLabel} · ${annualTrialDays} días gratis · Precio fijo de por vida`,
          trialDays: annualTrialDays,
          rcPackage: annualPkg,
        },
        {
          ...monthlyDefault,
          sku: monthlyProd?.identifier ?? cfg.monthlySku,
          priceLabel: monthlyPriceLabel,
          subtitle: `${monthlyTrialDays} días gratis · Cancela cuando quieras`,
          trialDays: monthlyTrialDays,
          rcPackage: monthlyPkg,
        },
      ];
    } catch {
      return defaults;
    }
  }

  async purchaseOption(
    appUserId: string,
    option: PaywallOfferOption,
    options?: BillingPurchaseOptions
  ): Promise<SubscriptionStatus> {
    if (this.isNative()) {
      throw new Error("El checkout web no está disponible en la app nativa.");
    }
    if (!option.rcPackage) {
      throw new Error(
        "No se pudo conectar con el servicio de suscripciones web. Comprueba tu conexión e inténtalo de nuevo."
      );
    }
    if (!this.instance) {
      const cfg = this.getConfig();
      if (!cfg.webApiKey) {
        throw new Error("La facturación web no está configurada en este entorno.");
      }
      await this.ensureInstanceForUser(appUserId, cfg.webApiKey);
    }

    const cfg = this.getConfig();
    const customerEmail = options?.customerEmail?.trim();
    try {
      const { customerInfo } = await this.instance!.purchase({
        rcPackage: option.rcPackage,
        ...(customerEmail ? { customerEmail } : {}),
        selectedLocale: "es",
        defaultLocale: "es",
      });
      const status = mapCustomerInfoToStatus(customerInfo, cfg.entitlementId, this.now());
      writeCachedStatus(appUserId, status, this.storage);
      return status;
    } catch (err) {
      const userCancelledCode = this.sdk?.ErrorCode.UserCancelledError ?? 1;
      const errCode =
        err && typeof err === "object" && "errorCode" in err
          ? (err as { errorCode?: unknown }).errorCode
          : undefined;
      if (errCode === userCancelledCode) {
        throw new BillingUserCancelledError();
      }
      throw err;
    }
  }

  async restorePurchases(appUserId: string): Promise<SubscriptionStatus> {
    if (this.isNative()) {
      throw new Error("La sincronización web no está disponible en la app nativa.");
    }
    const cfg = this.getConfig();
    if (!cfg.webApiKey) {
      return createUnconfiguredStatus(this.now(), true);
    }

    const { instance, changedUserInfo } = await this.ensureInstanceForUser(
      appUserId,
      cfg.webApiKey
    );
    const customerInfo = changedUserInfo ?? (await instance.getCustomerInfo());
    const status = mapCustomerInfoToStatus(customerInfo, cfg.entitlementId, this.now());
    writeCachedStatus(appUserId, status, this.storage);
    return status;
  }

  async logoutUser(): Promise<void> {
    if (this.isNative()) return;
    try {
      this.instance?.close();
    } catch {
      // Ignorar errores al cerrar instancia SDK
    } finally {
      this.instance = null;
      this.configuredUserId = null;
    }
  }

  openManageSubscription(status?: SubscriptionStatus | null): void {
    if (this.isNative()) return;
    const url = status?.managementUrl?.trim();
    if (!url || !/^https:\/\//i.test(url)) {
      return;
    }
    this.openUrl(url);
  }
}

export function createWebBillingDriver(): BillingDriver {
  return new WebBillingDriver();
}
