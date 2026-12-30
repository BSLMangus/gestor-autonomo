import fs from "node:fs";
import path from "node:path";
import { Capacitor } from "@capacitor/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWebBillingDriver as createNoopWebBillingDriver } from "../src/core/billing/noopWebBillingDriver";
import {
  buildGooglePlaySubscriptionManageUrl,
  SubscriptionService,
  type BillingDriver,
  type SubscriptionStatus,
} from "../src/core/billing/subscriptionService";
import type { LocalAccountRecord } from "../src/core/contracts/types";
import { NodeBetterSqliteExecutor } from "../src/core/db/nodeSqliteExecutor";
import { AiReportsRepository } from "../src/core/db/repositories/aiReportsRepo";
import { AuthRepository } from "../src/core/db/repositories/authRepo";
import { ClientsRepository } from "../src/core/db/repositories/clientsRepo";
import { SettingsRepository } from "../src/core/db/repositories/settingsRepo";
import { initializeSchema } from "../src/core/db/sqliteExecutor";
import { AuthScreen } from "../src/features/auth/AuthScreen";
import { PaywallScreen, runPaywallAccountDeletion } from "../src/features/billing/PaywallScreen";
import { SettingsSheet } from "../src/features/settings/SettingsSheet";
import { OfflineVoiceProvider } from "../src/features/voice/offlineVoiceContext";
import { ZoomTextEditorProvider } from "../src/ui/ZoomTextEditorProvider";

function createFakeDriver(channel: "native" | "web"): BillingDriver {
  const status: SubscriptionStatus = {
    isActive: true,
    isTrial: false,
    isPromotional: false,
    willRenew: true,
    productIdentifier: channel === "native" ? "gestor_autonomo_anual" : "web_anual",
    expirationDateMs: Date.now() + 30 * 24 * 60 * 60 * 1000,
    managementUrl:
      channel === "web" ? "https://billing.stripe.com/p/session/test_123" : null,
    source: "revenuecat",
    lastSyncedAtMs: Date.now(),
  };

  return {
    channel,
    syncForUser: vi.fn(async () => status),
    getPaywallOptions: vi.fn(async () => []),
    purchaseOption: vi.fn(async () => status),
    restorePurchases: vi.fn(async () => status),
    logoutUser: vi.fn(async () => undefined),
    openManageSubscription: vi.fn(),
  };
}

const sampleAccount: LocalAccountRecord = {
  id: "acc_test_1",
  firebase_uid: "fb_uid_play_test",
  email: "autonomo@ejemplo.es",
  display_name: "Instalaciones Prado",
  onboarding_completed: true,
  created_at_ms: 1700000000000,
  updated_at_ms: 1700000000000,
};

describe("Preparación Google Play Store: Auth sync/borrado, Deep Link suscripción y Reportes IA", () => {
  let executor: NodeBetterSqliteExecutor;
  let authRepo: AuthRepository;
  let aiReportsRepo: AiReportsRepository;
  let clientsRepo: ClientsRepository;

  beforeEach(async () => {
    executor = new NodeBetterSqliteExecutor(":memory:");
    await initializeSchema(executor);
    authRepo = new AuthRepository(executor);
    aiReportsRepo = new AiReportsRepository(executor);
    clientsRepo = new ClientsRepository(executor);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await executor.close();
  });

  it("genera el deep link oficial de Google Play para gestionar o cancelar suscripción", () => {
    expect(buildGooglePlaySubscriptionManageUrl("gestor_autonomo_anual")).toBe(
      "https://play.google.com/store/account/subscriptions?sku=gestor_autonomo_anual&package=es.gestorautonomo.app"
    );
    expect(buildGooglePlaySubscriptionManageUrl(null)).toBe(
      "https://play.google.com/store/account/subscriptions"
    );
  });

  it("sincroniza cuenta externa Firebase y borra obligatoriamente todos los datos locales al eliminarla", async () => {
    const synced = await authRepo.syncExternalAccount({
      firebase_uid: "fb_uid_123",
      email: "Facundo@Ejemplo.es",
      display_name: "Facundo Prado",
      password: "ClaveSegura2026",
    });

    expect(synced.firebase_uid).toBe("fb_uid_123");
    expect(synced.email).toBe("facundo@ejemplo.es");
    expect((await authRepo.getActiveAccount())?.id).toBe(synced.id);

    const resynced = await authRepo.syncExternalAccount({
      firebase_uid: "fb_uid_123",
      email: "facundo@ejemplo.es",
      display_name: "Facundo Instalaciones",
    });
    expect(resynced.id).toBe(synced.id);
    expect(resynced.display_name).toBe("Facundo Instalaciones");

    const settingsRepo = new SettingsRepository(executor);
    await clientsRepo.create({ name: "Cliente Prueba", phone: "600000000" });
    await aiReportsRepo.createReport({
      thread_id: "thr_del",
      message_id: "msg_del",
      reason: "incorrect_or_fabricated",
      details: "Reporte antes de borrar cuenta",
      message_excerpt: "Extracto",
    });
    await settingsRepo.updateAdminLlmConfig({
      strategy_override: "force_1b",
      android_270m_url: "https://cdn.example.com/270m.task",
      android_270m_companion_url: "",
      android_1b_url: "https://cdn.example.com/1b.task",
      android_1b_companion_url: "",
      custom_model_uri: "",
      max_tokens: 1024,
      temperature_thousandths: 200,
      topk: 16,
    });
    await executor.run(`UPDATE app_settings SET emitter_bank_name = 'Banco Demo' WHERE id = 1`);

    // Incluso pasando wipeLocalBusinessData: false, el borrado local es obligatorio
    await authRepo.deleteAccount(synced.id, { wipeLocalBusinessData: false });
    expect(await authRepo.getActiveAccount()).toBeNull();
    expect(await authRepo.hasAnyAccount()).toBe(false);
    expect((await clientsRepo.listPaginated()).items.length).toBe(0);
    expect((await executor.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM ai_content_reports`))[0]?.cnt).toBe(0);
    expect((await executor.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM admin_llm_config`))[0]?.cnt).toBe(0);
    expect((await settingsRepo.getAppSettings()).emitter_bank_name).toBe("");

    const second = await authRepo.syncExternalAccount({
      firebase_uid: "fb_uid_456",
      email: "otro@ejemplo.es",
      display_name: "Otro Autónomo",
    });
    await clientsRepo.create({ name: "Cliente Segundo", phone: "611111111" });
    await authRepo.deleteAccount(second.id);
    expect(await authRepo.hasAnyAccount()).toBe(false);
    expect((await clientsRepo.listPaginated()).items.length).toBe(0);
  });

  it("persiste reportes de respuestas de IA en ai_content_reports", async () => {
    const report = await aiReportsRepo.createReport({
      thread_id: "thr_1",
      message_id: "msg_ai_1",
      reason: "incorrect_or_fabricated",
      details: "Calculó mal un concepto del presupuesto.",
      message_excerpt: "Texto generado por la IA local...",
    });

    expect(report.id).toMatch(/^airpt_/);
    expect(report.reason).toBe("incorrect_or_fabricated");

    const reportedIds = await aiReportsRepo.listReportedMessageIds("thr_1");
    expect(reportedIds).toEqual(["msg_ai_1"]);

    const allReports = await aiReportsRepo.listReports();
    expect(allReports).toHaveLength(1);
    expect(allReports[0]?.details).toBe("Calculó mal un concepto del presupuesto.");
  });

  it("en Capacitor nativo enruta exclusivamente al driver nativo y noopWebBillingDriver es inerte", async () => {
    vi.stubEnv("VITE_REVENUECAT_ANDROID_API_KEY", "goog_test_key");
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);
    vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");

    const nativeDriver = createFakeDriver("native");
    const webDriver = createFakeDriver("web");
    const service = new SubscriptionService({ nativeDriver, webDriver });

    expect(service.getChannel()).toBe("native");

    await service.syncForUser("fb_uid_native");
    await service.getPaywallOptions();
    await service.restorePurchases("fb_uid_native");
    await service.logoutUser();
    service.openManageSubscription(null);

    expect(nativeDriver.syncForUser).toHaveBeenCalledTimes(1);
    expect(nativeDriver.getPaywallOptions).toHaveBeenCalledTimes(1);
    expect(nativeDriver.restorePurchases).toHaveBeenCalledTimes(1);
    expect(nativeDriver.logoutUser).toHaveBeenCalledTimes(1);
    expect(nativeDriver.openManageSubscription).toHaveBeenCalledTimes(1);

    expect(webDriver.syncForUser).not.toHaveBeenCalled();
    expect(webDriver.getPaywallOptions).not.toHaveBeenCalled();
    expect(webDriver.purchaseOption).not.toHaveBeenCalled();
    expect(webDriver.restorePurchases).not.toHaveBeenCalled();
    expect(webDriver.logoutUser).not.toHaveBeenCalled();
    expect(webDriver.openManageSubscription).not.toHaveBeenCalled();

    // El stub usado en Capacitor no contiene lógica ni referencias a Stripe/purchases-js
    const noop = createNoopWebBillingDriver();
    expect((await noop.syncForUser("u1")).source).toBe("unconfigured");
    expect((await noop.getPaywallOptions()).length).toBe(2);
    await expect(noop.purchaseOption("u1", (await noop.getPaywallOptions())[0]!)).rejects.toThrow();
    await expect(noop.restorePurchases("u1")).resolves.toMatchObject({ source: "unconfigured" });
    await expect(noop.logoutUser()).resolves.toBeUndefined();
    expect(() => noop.openManageSubscription({ managementUrl: "https://example.com" } as SubscriptionStatus)).not.toThrow();

    const stubSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/core/billing/noopWebBillingDriver.ts"),
      "utf8"
    );
    expect(stubSource.toLowerCase()).not.toContain("purchases-js");
    expect(stubSource.toLowerCase()).not.toContain("stripe");
  });

  it("mantiene index.html blindado con frame-src 'none' y sin referencias a Stripe ni Link", () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(html).toContain("frame-src 'none'");
    expect(html.toLowerCase()).not.toContain("stripe");
    expect(html.toLowerCase()).not.toContain("link.com");
  });

  it("PaywallScreen y SettingsSheet aíslan textos entre Android (Google Play) y Web (sin Google Play)", () => {
    const noopService = new SubscriptionService({
      nativeDriver: createFakeDriver("native"),
      webDriver: createFakeDriver("web"),
    });

    const renderSettings = (subStatus: SubscriptionStatus | null, onManage?: () => void) =>
      renderToStaticMarkup(
        createElement(ZoomTextEditorProvider, {
          executor,
          refreshTick: 0,
          children: createElement(
            OfflineVoiceProvider,
            null,
            createElement(SettingsSheet, {
              executor,
              inferenceAdapter: {} as never,
              mediaPipeAdapter: {} as never,
              capacitorLlmAdapter: {} as never,
              memoryCoordinator: {} as never,
              ocrPort: {} as never,
              refreshTick: 0,
              activeSection: "general",
              activeAccount: sampleAccount,
              onSelectSection: () => undefined,
              onOpenDocumentImport: () => undefined,
              superAdminUnlocked: false,
              onSetSuperAdminUnlocked: () => undefined,
              onDataRebuilt: async () => undefined,
              onReopenOnboarding: async () => undefined,
              onLogout: async () => undefined,
              subscriptionStatus: subStatus,
              onManageSubscription: onManage,
            })
          ),
        })
      );

    // 1) Android nativo: Google Play presente, cero menciones a Stripe / gestión web
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);
    vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");

    const nativePaywallHtml = renderToStaticMarkup(
      createElement(PaywallScreen, {
        account: sampleAccount,
        subscriptionService: noopService,
        onSubscribed: () => undefined,
        onLogout: async () => undefined,
      })
    );
    expect(nativePaywallHtml).toContain("Google Play");
    expect(nativePaywallHtml).toContain("Ya estoy suscrito · Restaurar compra");
    expect(nativePaywallHtml.toLowerCase()).not.toContain("stripe");

    const nativeSettingsHtml = renderSettings(
      {
        isActive: true,
        isTrial: false,
        isPromotional: false,
        willRenew: true,
        productIdentifier: "gestor_autonomo_anual",
        expirationDateMs: Date.now() + 86400_000,
        managementUrl: null,
        source: "revenuecat",
        lastSyncedAtMs: Date.now(),
      },
      () => undefined
    );
    expect(nativeSettingsHtml).toContain("Gestionar o cancelar suscripción en Google Play");
    expect(nativeSettingsHtml.toLowerCase()).not.toContain("stripe");

    // 2) Web: cero menciones a Google Play, enlace managementURL con noopener noreferrer
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(false);
    vi.spyOn(Capacitor, "getPlatform").mockReturnValue("web");

    const webPaywallHtml = renderToStaticMarkup(
      createElement(PaywallScreen, {
        account: sampleAccount,
        subscriptionService: noopService,
        onSubscribed: () => undefined,
        onLogout: async () => undefined,
      })
    );
    expect(webPaywallHtml).toContain("Ya soy suscriptor · Sincronizar cuenta");
    expect(webPaywallHtml.toLowerCase()).not.toContain("google play");

    const webManageUrl = "https://billing.stripe.com/p/session/test_portal";
    const webSettingsWithPortalHtml = renderSettings({
      isActive: true,
      isTrial: false,
      isPromotional: false,
      willRenew: true,
      productIdentifier: "web_anual",
      expirationDateMs: Date.now() + 86400_000,
      managementUrl: webManageUrl,
      source: "revenuecat",
      lastSyncedAtMs: Date.now(),
    });
    expect(webSettingsWithPortalHtml).toContain(`href="${webManageUrl}"`);
    expect(webSettingsWithPortalHtml).toContain('target="_blank"');
    expect(webSettingsWithPortalHtml).toContain('rel="noopener noreferrer"');
    expect(webSettingsWithPortalHtml).toContain("Gestionar o cancelar suscripción");
    expect(webSettingsWithPortalHtml.toLowerCase()).not.toContain("google play");

    // 3) Web sin managementURL (ej. suscrito originalmente en Android)
    const webSettingsExternalHtml = renderSettings({
      isActive: true,
      isTrial: false,
      isPromotional: false,
      willRenew: true,
      productIdentifier: "gestor_autonomo_anual",
      expirationDateMs: Date.now() + 86400_000,
      managementUrl: null,
      source: "revenuecat",
      lastSyncedAtMs: Date.now(),
    });
    expect(webSettingsExternalHtml).toContain("su tienda original");
    expect(webSettingsExternalHtml.toLowerCase()).not.toContain("google play");
  });

  it("PaywallScreen expone acceso directo a eliminar cuenta en Android y Web manteniendo aislamiento de textos", () => {
    const noopService = new SubscriptionService({
      nativeDriver: createFakeDriver("native"),
      webDriver: createFakeDriver("web"),
    });
    const onDeleteAccount = vi.fn(async () => undefined);

    // 1) Android nativo: botón visible, Google Play presente, cero menciones a Stripe
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);
    vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");

    const nativeHtml = renderToStaticMarkup(
      createElement(PaywallScreen, {
        account: sampleAccount,
        subscriptionService: noopService,
        onSubscribed: () => undefined,
        onLogout: async () => undefined,
        onDeleteAccount,
      })
    );
    expect(nativeHtml).toContain('data-testid="paywall-delete-account-btn"');
    expect(nativeHtml).toContain("Eliminar cuenta");
    expect(nativeHtml).toContain("Google Play");
    expect(nativeHtml.toLowerCase()).not.toContain("stripe");

    // 2) Web: botón visible, cero menciones a Google Play
    vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(false);
    vi.spyOn(Capacitor, "getPlatform").mockReturnValue("web");

    const webHtml = renderToStaticMarkup(
      createElement(PaywallScreen, {
        account: sampleAccount,
        subscriptionService: noopService,
        onSubscribed: () => undefined,
        onLogout: async () => undefined,
        onDeleteAccount,
      })
    );
    expect(webHtml).toContain('data-testid="paywall-delete-account-btn"');
    expect(webHtml).toContain("Eliminar cuenta");
    expect(webHtml.toLowerCase()).not.toContain("google play");

    // 3) Sin prop onDeleteAccount: no renderiza el botón (compatibilidad retroactiva)
    const withoutDeleteHtml = renderToStaticMarkup(
      createElement(PaywallScreen, {
        account: sampleAccount,
        subscriptionService: noopService,
        onSubscribed: () => undefined,
        onLogout: async () => undefined,
      })
    );
    expect(withoutDeleteHtml).not.toContain('data-testid="paywall-delete-account-btn"');
  });

  it("runPaywallAccountDeletion ejecuta el borrado real y gestiona REAUTH_REQUIRED sin romper el paywall", async () => {
    const deleteOk = vi.fn(async () => undefined);

    const resEmptyPwd = await runPaywallAccountDeletion(deleteOk, {
      password: "   ",
      wipeLocalBusinessData: false,
    });
    expect(resEmptyPwd).toEqual({ status: "deleted" });
    expect(deleteOk).toHaveBeenNthCalledWith(1, {
      password: undefined,
      wipeLocalBusinessData: true,
    });

    const resWithPwd = await runPaywallAccountDeletion(deleteOk, {
      password: "  MiClave2026  ",
      wipeLocalBusinessData: true,
    });
    expect(resWithPwd).toEqual({ status: "deleted" });
    expect(deleteOk).toHaveBeenNthCalledWith(2, {
      password: "MiClave2026",
      wipeLocalBusinessData: true,
    });

    const deleteReauth = vi.fn(async () => {
      throw new Error(
        "REAUTH_REQUIRED: Por seguridad, introduce tu contraseña actual para confirmar la eliminación de la cuenta."
      );
    });
    const resReauth = await runPaywallAccountDeletion(deleteReauth, {
      password: "",
      wipeLocalBusinessData: false,
    });
    expect(resReauth).toEqual({
      status: "reauth_required",
      errorMessage:
        "Por seguridad, introduce tu contraseña actual para confirmar la eliminación de la cuenta.",
    });

    const deleteErr = vi.fn(async () => {
      throw new Error("Sin conexión a internet.");
    });
    const resErr = await runPaywallAccountDeletion(deleteErr, {
      password: "",
      wipeLocalBusinessData: false,
    });
    expect(resErr).toEqual({
      status: "error",
      errorMessage: "Sin conexión a internet.",
    });
  });

  it("App conecta PaywallScreen con handleDeleteAccount y registerBackHandler sin abrir otras vistas", () => {
    const appSource = fs.readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf8");
    const paywallMatch = appSource.match(/<PaywallScreen[\s\S]*?\/>/);
    expect(paywallMatch).not.toBeNull();
    const paywallBlock = paywallMatch![0];
    expect(paywallBlock).toContain("onDeleteAccount={handleDeleteAccount}");
    expect(paywallBlock).toContain("registerBackHandler={registerBackHandler}");
  });

  it("PaywallScreen evita salto de línea en el badge de ahorro y normaliza precios EUR a es-ES", () => {
    const noopService = new SubscriptionService({
      nativeDriver: createFakeDriver("native"),
      webDriver: createFakeDriver("web"),
    });
    const initialOptions = [
      {
        id: "annual" as const,
        sku: "gestor_autonomo_anual",
        title: "Plan Anual · Oferta de Lanzamiento",
        priceLabel: "€59.99/año",
        subtitle: "~5,00 €/mes · 7 días gratis · Precio fijo de por vida",
        badge: "Ahorra 37 %",
        trialDays: 7,
        rcPackage: null,
      },
      {
        id: "monthly" as const,
        sku: "gestor_autonomo_mensual",
        title: "Plan Mensual · Oferta de Lanzamiento",
        priceLabel: "€7.99/mes",
        subtitle: "7 días gratis · Cancela cuando quieras",
        trialDays: 7,
        rcPackage: null,
      },
    ];

    for (const platform of ["android", "web"] as const) {
      vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(platform === "android");
      vi.spyOn(Capacitor, "getPlatform").mockReturnValue(platform);

      const html = renderToStaticMarkup(
        createElement(PaywallScreen, {
          account: sampleAccount,
          subscriptionService: noopService,
          initialOptions,
          onSubscribed: () => undefined,
          onLogout: async () => undefined,
        } as never)
      );

      expect(html).toMatch(
        /<span[^>]*class="[^"]*\bshrink-0\b[^"]*\bwhitespace-nowrap\b[^"]*"[^>]*>Ahorra 37 %<\/span>/
      );
      expect(html).toContain("59,99 €/año");
      expect(html).toContain("7,99 €/mes");
      expect(html).not.toContain("€59.99");
      expect(html).not.toContain("€7.99");
    }
  });

  it("AuthScreen mantiene el encabezado semántico h1 de Gestor Autónomo", () => {
    const html = renderToStaticMarkup(
      createElement(AuthScreen, {
        executor,
        hasExistingAccounts: false,
        onAuthenticated: async () => undefined,
      })
    );
    expect(html).toMatch(/<h1[^>]*>Gestor Autónomo<\/h1>/);
  });
});
