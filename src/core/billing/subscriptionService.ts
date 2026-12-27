import { Capacitor } from "@capacitor/core";
import { createWebBillingDriver } from "@web-billing-driver";
import { isFirebaseAuthConfigured } from "../auth/firebaseAuthService";
import {
  getRevenueCatConfig,
  type BillingDriver,
  type BillingPurchaseOptions,
  type BillingSyncOptions,
  type PaywallOfferOption,
  type SubscriptionStatus,
} from "./billingTypes";
import { createNativeBillingDriver } from "./nativeBillingDriver";

export { clearCachedSubscriptionStatus } from "./billingCache";
export {
  BillingUserCancelledError,
  buildGooglePlaySubscriptionManageUrl,
  getRevenueCatConfig,
  isUserCancelledError,
  LAUNCH_OFFER_PRICING,
  PLAY_STORE_PACKAGE_ID,
  type BillingDriver,
  type BillingPurchaseOptions,
  type BillingSyncOptions,
  type PaywallOfferOption,
  type RevenueCatConfig,
  type SubscriptionStatus,
} from "./billingTypes";

export function isSubscriptionEnforcementActive(options?: { hasFirebaseUid?: boolean }): boolean {
  const cfg = getRevenueCatConfig();
  const forcePreview = import.meta.env.VITE_FORCE_PAYWALL_PREVIEW === "true";
  if (forcePreview) return true;

  if (Capacitor.isNativePlatform()) {
    const isNativeAndroid = Capacitor.getPlatform() === "android";
    return isNativeAndroid && Boolean(cfg.androidApiKey);
  }

  if (!cfg.webApiKey) return false;
  if (!isFirebaseAuthConfigured()) return false;
  if (options && typeof options.hasFirebaseUid === "boolean") {
    return options.hasFirebaseUid;
  }
  return true;
}

export interface SubscriptionServiceOptions {
  nativeDriver?: BillingDriver;
  webDriver?: BillingDriver;
  isNative?: () => boolean;
}

export class SubscriptionService {
  private readonly nativeDriver: BillingDriver;
  private readonly webDriver: BillingDriver;
  private readonly isNative: () => boolean;

  constructor(options: SubscriptionServiceOptions = {}) {
    this.nativeDriver = options.nativeDriver ?? createNativeBillingDriver();
    this.webDriver = options.webDriver ?? createWebBillingDriver();
    this.isNative = options.isNative ?? (() => Capacitor.isNativePlatform());
  }

  private getActiveDriver(): BillingDriver {
    return this.isNative() ? this.nativeDriver : this.webDriver;
  }

  getChannel(): "native" | "web" {
    return this.getActiveDriver().channel;
  }

  async syncForUser(appUserId: string, options?: BillingSyncOptions): Promise<SubscriptionStatus> {
    if (!isSubscriptionEnforcementActive({ hasFirebaseUid: options?.isFirebaseSession })) {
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
    return this.getActiveDriver().syncForUser(appUserId, options);
  }

  async getPaywallOptions(): Promise<PaywallOfferOption[]> {
    return this.getActiveDriver().getPaywallOptions();
  }

  async purchaseOption(
    appUserId: string,
    option: PaywallOfferOption,
    options?: BillingPurchaseOptions
  ): Promise<SubscriptionStatus> {
    return this.getActiveDriver().purchaseOption(appUserId, option, options);
  }

  async restorePurchases(appUserId: string): Promise<SubscriptionStatus> {
    return this.getActiveDriver().restorePurchases(appUserId);
  }

  async logoutUser(): Promise<void> {
    await this.getActiveDriver().logoutUser();
  }

  openManageSubscription(status?: SubscriptionStatus | null): void {
    this.getActiveDriver().openManageSubscription(status);
  }
}
