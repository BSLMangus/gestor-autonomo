import {
  createDefaultPaywallOptions,
  createUnconfiguredStatus,
  getRevenueCatConfig,
  type BillingDriver,
  type BillingPurchaseOptions,
  type BillingSyncOptions,
  type PaywallOfferOption,
  type SubscriptionStatus,
} from "./billingTypes";

/**
 * Stub vacío para Capacitor (Android/iOS): garantiza que ninguna dependencia
 * ni pasarela de cobro web entre jamás en el bundle nativo.
 */
class NoopWebBillingDriver implements BillingDriver {
  readonly channel = "web" as const;

  async syncForUser(
    _appUserId: string,
    _options?: BillingSyncOptions
  ): Promise<SubscriptionStatus> {
    return createUnconfiguredStatus(Date.now(), true);
  }

  async getPaywallOptions(): Promise<PaywallOfferOption[]> {
    return createDefaultPaywallOptions(getRevenueCatConfig());
  }

  async purchaseOption(
    _appUserId: string,
    _option: PaywallOfferOption,
    _options?: BillingPurchaseOptions
  ): Promise<SubscriptionStatus> {
    throw new Error("La facturación web no está disponible en la aplicación nativa.");
  }

  async restorePurchases(_appUserId: string): Promise<SubscriptionStatus> {
    return createUnconfiguredStatus(Date.now(), true);
  }

  async logoutUser(): Promise<void> {
    // No-op en nativo
  }

  openManageSubscription(_status?: SubscriptionStatus | null): void {
    // No-op en nativo
  }
}

export function createWebBillingDriver(): BillingDriver {
  return new NoopWebBillingDriver();
}
