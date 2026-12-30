export const PLAY_STORE_PACKAGE_ID = "es.gestorautonomo.app";

export const LAUNCH_OFFER_PRICING = {
  monthlyPriceLabel: "7,99 €/mes",
  annualPriceLabel: "59,99 €/año",
  annualMonthlyEquivalentLabel: "~5,00 €/mes",
  standardMonthlyPriceLabel: "9,99 €/mes",
  standardAnnualPriceLabel: "79,99 €/año",
  trialDays: 7,
} as const;

export function normalizeEuroPriceLabelEs(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;

  const prefixMatch = /^€\s*(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})(\s*\/.+)?$/.exec(trimmed);
  const suffixMatch = /^(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})\s*€(\s*\/.+)?$/.exec(trimmed);
  const match = prefixMatch ?? suffixMatch;
  if (!match || !match[1] || !match[2]) return raw;

  const integerPart = match[1].replace(/,/g, ".");
  const decimalPart = match[2];
  const periodSuffix = match[3] ? match[3].trim() : "";
  return `${integerPart},${decimalPart} €${periodSuffix}`;
}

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
  trialDays?: number;
  rcPackage: unknown | null;
}

export interface RevenueCatConfig {
  androidApiKey: string;
  webApiKey: string;
  webOfferingId: string;
  entitlementId: string;
  monthlySku: string;
  annualSku: string;
  privacyUrl: string;
  termsUrl: string;
  deleteAccountUrl: string;
  supportEmail: string;
}

export interface BillingSyncOptions {
  email?: string | null;
  isFirebaseSession?: boolean;
}

export interface BillingPurchaseOptions {
  customerEmail?: string | null;
}

export interface BillingDriver {
  readonly channel: "native" | "web";
  syncForUser(appUserId: string, options?: BillingSyncOptions): Promise<SubscriptionStatus>;
  getPaywallOptions(): Promise<PaywallOfferOption[]>;
  purchaseOption(
    appUserId: string,
    option: PaywallOfferOption,
    options?: BillingPurchaseOptions
  ): Promise<SubscriptionStatus>;
  restorePurchases(appUserId: string): Promise<SubscriptionStatus>;
  logoutUser(): Promise<void>;
  openManageSubscription(status?: SubscriptionStatus | null): void;
}

export function getRevenueCatConfig(): RevenueCatConfig {
  return {
    androidApiKey:
      (import.meta.env.VITE_REVENUECAT_ANDROID_API_KEY as string | undefined)?.trim() || "",
    webApiKey: (import.meta.env.VITE_REVENUECAT_WEB_API_KEY as string | undefined)?.trim() || "",
    webOfferingId:
      (import.meta.env.VITE_REVENUECAT_WEB_OFFERING_ID as string | undefined)?.trim() || "",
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

export function buildGooglePlaySubscriptionManageUrl(productIdentifier?: string | null): string {
  const sku = (productIdentifier ?? "").trim();
  if (sku) {
    return `https://play.google.com/store/account/subscriptions?sku=${encodeURIComponent(
      sku
    )}&package=${encodeURIComponent(PLAY_STORE_PACKAGE_ID)}`;
  }
  return "https://play.google.com/store/account/subscriptions";
}

export function createUnconfiguredStatus(nowMs = Date.now(), isActive = true): SubscriptionStatus {
  return {
    isActive,
    isTrial: false,
    isPromotional: false,
    willRenew: false,
    productIdentifier: null,
    expirationDateMs: null,
    managementUrl: null,
    source: "unconfigured",
    lastSyncedAtMs: nowMs,
  };
}

export function createDefaultPaywallOptions(cfg: RevenueCatConfig): PaywallOfferOption[] {
  const trialDays = LAUNCH_OFFER_PRICING.trialDays;
  return [
    {
      id: "annual",
      sku: cfg.annualSku,
      title: "Plan Anual · Oferta de Lanzamiento",
      priceLabel: LAUNCH_OFFER_PRICING.annualPriceLabel,
      subtitle: `${LAUNCH_OFFER_PRICING.annualMonthlyEquivalentLabel} · ${trialDays} días gratis · Precio fijo de por vida`,
      badge: "Ahorra 37 %",
      trialDays,
      rcPackage: null,
    },
    {
      id: "monthly",
      sku: cfg.monthlySku,
      title: "Plan Mensual · Oferta de Lanzamiento",
      priceLabel: LAUNCH_OFFER_PRICING.monthlyPriceLabel,
      subtitle: `${trialDays} días gratis · Cancela cuando quieras`,
      trialDays,
      rcPackage: null,
    },
  ];
}

export class BillingUserCancelledError extends Error {
  readonly isUserCancelled = true;

  constructor(message = "Compra cancelada por el usuario.") {
    super(message);
    this.name = "BillingUserCancelledError";
  }
}

export function isUserCancelledError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof BillingUserCancelledError) return true;
  if (typeof err === "object") {
    const obj = err as {
      isUserCancelled?: unknown;
      userCancelled?: unknown;
      errorCode?: unknown;
      code?: unknown;
      name?: unknown;
      message?: unknown;
    };
    if (obj.isUserCancelled === true || obj.userCancelled === true) return true;
    // RevenueCat ErrorCode.UserCancelledError === 1
    if (obj.errorCode === 1 || obj.code === 1 || obj.code === "PURCHASE_CANCELLED") return true;
    if (typeof obj.name === "string" && obj.name === "BillingUserCancelledError") return true;
    if (typeof obj.message === "string" && /cancel/i.test(obj.message)) return true;
  }
  return false;
}
