import {
  LOG_LEVEL,
  Purchases,
  type CustomerInfo,
  type PurchasesPackage,
} from "@revenuecat/purchases-capacitor";
import {
  isNativeOfflineCacheValid,
  readCachedStatus,
  writeCachedStatus,
} from "./billingCache";
import {
  buildGooglePlaySubscriptionManageUrl,
  createDefaultPaywallOptions,
  createUnconfiguredStatus,
  getRevenueCatConfig,
  type BillingDriver,
  type BillingPurchaseOptions,
  type BillingSyncOptions,
  type PaywallOfferOption,
  type SubscriptionStatus,
} from "./billingTypes";

function mapCustomerInfoToStatus(customerInfo: CustomerInfo): SubscriptionStatus {
  const { entitlementId } = getRevenueCatConfig();
  const entitlement = customerInfo.entitlements.active[entitlementId];
  const now = Date.now();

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
      lastSyncedAtMs: now,
    };
  }

  const expirationMs = entitlement.expirationDate
    ? Date.parse(entitlement.expirationDate)
    : null;

  return {
    isActive: true,
    isTrial: entitlement.periodType === "TRIAL",
    isPromotional: entitlement.store === "PROMOTIONAL",
    willRenew: entitlement.willRenew,
    productIdentifier: entitlement.productIdentifier || null,
    expirationDateMs: Number.isFinite(expirationMs) ? expirationMs : null,
    managementUrl: customerInfo.managementURL ?? null,
    source: "revenuecat",
    lastSyncedAtMs: now,
  };
}

let configuredUserId: string | null = null;
let purchasesConfigured = false;

export class NativeBillingDriver implements BillingDriver {
  readonly channel = "native" as const;

  async syncForUser(appUserId: string, _options?: BillingSyncOptions): Promise<SubscriptionStatus> {
    const cfg = getRevenueCatConfig();
    if (!cfg.androidApiKey) {
      const cached = readCachedStatus(appUserId);
      return cached ?? createUnconfiguredStatus(Date.now(), false);
    }

    try {
      if (!purchasesConfigured) {
        if (import.meta.env.DEV) {
          await Purchases.setLogLevel({ level: LOG_LEVEL.DEBUG }).catch(() => undefined);
        }
        await Purchases.configure({
          apiKey: cfg.androidApiKey,
          appUserID: appUserId,
        });
        purchasesConfigured = true;
        configuredUserId = appUserId;
      } else if (configuredUserId !== appUserId) {
        await Purchases.logIn({ appUserID: appUserId });
        configuredUserId = appUserId;
      }

      const { customerInfo } = await Purchases.getCustomerInfo();
      const status = mapCustomerInfoToStatus(customerInfo);
      writeCachedStatus(appUserId, status);
      return status;
    } catch {
      const nowMs = Date.now();
      const cached = readCachedStatus(appUserId);
      if (isNativeOfflineCacheValid(cached, nowMs)) {
        return { ...cached!, source: "offline_cache" };
      }
      if (cached && !cached.isActive) {
        return { ...cached, source: "offline_cache" };
      }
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
  }

  async getPaywallOptions(): Promise<PaywallOfferOption[]> {
    const cfg = getRevenueCatConfig();
    const defaults = createDefaultPaywallOptions(cfg);
    const [annualDefault, monthlyDefault] = defaults;
    if (!annualDefault || !monthlyDefault) return defaults;

    if (!purchasesConfigured) return defaults;

    try {
      const offerings = await Purchases.getOfferings();
      const current = offerings.current;
      if (!current) return defaults;

      const annualPkg =
        current.annual ??
        current.availablePackages.find(
          (p) => p.packageType === "ANNUAL" || p.product.identifier === cfg.annualSku
        ) ??
        null;

      const monthlyPkg =
        current.monthly ??
        current.availablePackages.find(
          (p) => p.packageType === "MONTHLY" || p.product.identifier === cfg.monthlySku
        ) ??
        null;

      return [
        {
          ...annualDefault,
          sku: annualPkg?.product.identifier ?? cfg.annualSku,
          priceLabel: annualPkg?.product.priceString
            ? `${annualPkg.product.priceString}/año`
            : annualDefault.priceLabel,
          rcPackage: annualPkg,
        },
        {
          ...monthlyDefault,
          sku: monthlyPkg?.product.identifier ?? cfg.monthlySku,
          priceLabel: monthlyPkg?.product.priceString
            ? `${monthlyPkg.product.priceString}/mes`
            : monthlyDefault.priceLabel,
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
    _options?: BillingPurchaseOptions
  ): Promise<SubscriptionStatus> {
    if (!option.rcPackage) {
      throw new Error(
        "No hay conexión con Google Play Store o falta configurar el producto de suscripción en RevenueCat."
      );
    }
    const { customerInfo } = await Purchases.purchasePackage({
      aPackage: option.rcPackage as PurchasesPackage,
    });
    const status = mapCustomerInfoToStatus(customerInfo);
    writeCachedStatus(appUserId, status);
    return status;
  }

  async restorePurchases(appUserId: string): Promise<SubscriptionStatus> {
    if (!purchasesConfigured) {
      throw new Error("Servicio de suscripciones no inicializado en este dispositivo.");
    }
    const { customerInfo } = await Purchases.restorePurchases();
    const status = mapCustomerInfoToStatus(customerInfo);
    writeCachedStatus(appUserId, status);
    return status;
  }

  async logoutUser(): Promise<void> {
    if (!purchasesConfigured) return;
    try {
      await Purchases.logOut();
      configuredUserId = null;
    } catch {
      // Ignorar si ya es usuario anónimo en RevenueCat
    }
  }

  openManageSubscription(status?: SubscriptionStatus | null): void {
    const url =
      status?.managementUrl?.trim() ||
      buildGooglePlaySubscriptionManageUrl(status?.productIdentifier);
    globalThis.open(url, "_blank", "noopener,noreferrer");
  }
}

export function createNativeBillingDriver(): BillingDriver {
  return new NativeBillingDriver();
}
