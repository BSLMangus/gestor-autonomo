import { Capacitor } from "@capacitor/core";
import {
  LOG_LEVEL,
  Purchases,
  type CustomerInfo,
  type PurchasesPackage,
} from "@revenuecat/purchases-capacitor";

export const PLAY_STORE_PACKAGE_ID = "es.gestorautonomo.app";
export const LAUNCH_OFFER_PRICING = {
  monthlyPriceLabel: "7,99 €/mes",
  annualPriceLabel: "59,99 €/año",
  annualMonthlyEquivalentLabel: "~5,00 €/mes",
  standardMonthlyPriceLabel: "9,99 €/mes",
  standardAnnualPriceLabel: "79,99 €/año",
  trialDays: 7,
} as const;

export interface SubscriptionStatus {
  isActive: boolean;
  isTrial: boolean;
  isPromotional: boolean;
  willRenew: boolean;
  productIdentifier: string | null;
  expirationDateMs: number | null;
  managementUrl: string | null;
  source: "revenuecat" | "offline_cache" | "unconfigured";
  lastSyncedAtMs: number;
}

export interface PaywallOfferOption {
  id: "annual" | "monthly";
  sku: string;
  title: string;
  priceLabel: string;
  subtitle: string;
  badge?: string;
  rcPackage: PurchasesPackage | null;
}

const OFFLINE_GRACE_MS = 72 * 60 * 60 * 1000; // 72h de margen en obras/sótanos sin cobertura
const CACHE_KEY_PREFIX = "gestor_autonomo_sub_cache_v1:";

export function getRevenueCatConfig() {
  return {
    androidApiKey:
      (import.meta.env.VITE_REVENUECAT_ANDROID_API_KEY as string | undefined)?.trim() || "",
    entitlementId:
      (import.meta.env.VITE_REVENUECAT_ENTITLEMENT_ID as string | undefined)?.trim() || "pro",
    monthlySku:
      (import.meta.env.VITE_REVENUECAT_MONTHLY_SKU as string | undefined)?.trim() ||
      "gestor_autonomo_mensual",
    annualSku:
      (import.meta.env.VITE_REVENUECAT_ANNUAL_SKU as string | undefined)?.trim() ||
      "gestor_autonomo_anual",
    privacyUrl:
      (import.meta.env.VITE_PUBLIC_PRIVACY_URL as string | undefined)?.trim() ||
      "https://gestorautonomo.com/privacidad/",
    termsUrl:
      (import.meta.env.VITE_PUBLIC_TERMS_URL as string | undefined)?.trim() ||
      "https://gestorautonomo.com/terminos/",
    deleteAccountUrl:
      (import.meta.env.VITE_PUBLIC_DELETE_ACCOUNT_URL as string | undefined)?.trim() ||
      "https://gestorautonomo.com/eliminar-cuenta/",
    supportEmail:
      (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined)?.trim() ||
      "soporte@gestorautonomo.com",
  };
}

export function isSubscriptionEnforcementActive(): boolean {
  const cfg = getRevenueCatConfig();
  const isNativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  const forcePreview = import.meta.env.VITE_FORCE_PAYWALL_PREVIEW === "true";
  return (isNativeAndroid && Boolean(cfg.androidApiKey)) || forcePreview;
}

export function buildGooglePlaySubscriptionManageUrl(productIdentifier?: string | null): string {
  const sku = (productIdentifier ?? "").trim();
  if (sku) {
    return `https://play.google.com/store/account/subscriptions?sku=${encodeURIComponent(
      sku
    )}&package=${encodeURIComponent(PLAY_STORE_PACKAGE_ID)}`;
  }
  return "https://play.google.com/store/account/subscriptions";
}

function readCachedStatus(appUserId: string): SubscriptionStatus | null {
  try {
    const raw = globalThis.localStorage?.getItem(`${CACHE_KEY_PREFIX}${appUserId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SubscriptionStatus;
    if (typeof parsed.isActive !== "boolean") return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedStatus(appUserId: string, status: SubscriptionStatus): void {
  try {
    globalThis.localStorage?.setItem(`${CACHE_KEY_PREFIX}${appUserId}`, JSON.stringify(status));
  } catch {
    // Ignorar errores de almacenamiento en entornos sin localStorage
  }
}

export function clearCachedSubscriptionStatus(appUserId?: string): void {
  try {
    if (!globalThis.localStorage) return;
    if (appUserId) {
      globalThis.localStorage.removeItem(`${CACHE_KEY_PREFIX}${appUserId}`);
      return;
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < globalThis.localStorage.length; i += 1) {
      const key = globalThis.localStorage.key(i);
      if (key?.startsWith(CACHE_KEY_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      globalThis.localStorage.removeItem(key);
    }
  } catch {
    // Ignorar
  }
}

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

export class SubscriptionService {
  async syncForUser(appUserId: string): Promise<SubscriptionStatus> {
    if (!isSubscriptionEnforcementActive()) {
      return {
        isActive: true,
        isTrial: false,
        isPromotional: false,
        willRenew: false,
        productIdentifier: null,
        expirationDateMs: null,
        managementUrl: null,
        source: "unconfigured",
        lastSyncedAtMs: Date.now(),
      };
    }

    const cfg = getRevenueCatConfig();
    if (!cfg.androidApiKey) {
      const cached = readCachedStatus(appUserId);
      return (
        cached ?? {
          isActive: false,
          isTrial: false,
          isPromotional: false,
          willRenew: false,
          productIdentifier: null,
          expirationDateMs: null,
          managementUrl: null,
          source: "unconfigured",
          lastSyncedAtMs: Date.now(),
        }
      );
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
      const cached = readCachedStatus(appUserId);
      if (cached && cached.isActive) {
        const stillValidOffline =
          cached.expirationDateMs === null ||
          Date.now() <= cached.expirationDateMs + OFFLINE_GRACE_MS;
        if (stillValidOffline) {
          return { ...cached, source: "offline_cache" };
        }
      }
      return (
        cached ?? {
          isActive: false,
          isTrial: false,
          isPromotional: false,
          willRenew: false,
          productIdentifier: null,
          expirationDateMs: null,
          managementUrl: null,
          source: "offline_cache",
          lastSyncedAtMs: Date.now(),
        }
      );
    }
  }

  async getPaywallOptions(): Promise<PaywallOfferOption[]> {
    const cfg = getRevenueCatConfig();
    const annualDefault: PaywallOfferOption = {
      id: "annual",
      sku: cfg.annualSku,
      title: "Plan Anual · Oferta de Lanzamiento",
      priceLabel: LAUNCH_OFFER_PRICING.annualPriceLabel,
      subtitle: `${LAUNCH_OFFER_PRICING.annualMonthlyEquivalentLabel} · 7 días gratis · Precio fijo de por vida`,
      badge: "Ahorra 37 %",
      rcPackage: null,
    };
    const monthlyDefault: PaywallOfferOption = {
      id: "monthly",
      sku: cfg.monthlySku,
      title: "Plan Mensual · Oferta de Lanzamiento",
      priceLabel: LAUNCH_OFFER_PRICING.monthlyPriceLabel,
      subtitle: "7 días gratis · Cancela cuando quieras",
      rcPackage: null,
    };
    const defaults: PaywallOfferOption[] = [annualDefault, monthlyDefault];

    if (!purchasesConfigured) return defaults;

    try {
      const offerings = await Purchases.getOfferings();
      const current = offerings.current;
      if (!current) return defaults;

      const annualPkg =
        current.annual ??
        current.availablePackages.find(
          (p) =>
            p.packageType === "ANNUAL" ||
            p.product.identifier === cfg.annualSku
        ) ??
        null;

      const monthlyPkg =
        current.monthly ??
        current.availablePackages.find(
          (p) =>
            p.packageType === "MONTHLY" ||
            p.product.identifier === cfg.monthlySku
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

  async purchaseOption(appUserId: string, option: PaywallOfferOption): Promise<SubscriptionStatus> {
    if (!option.rcPackage) {
      throw new Error(
        "No hay conexión con Google Play Store o falta configurar el producto de suscripción en RevenueCat."
      );
    }
    const { customerInfo } = await Purchases.purchasePackage({
      aPackage: option.rcPackage,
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
