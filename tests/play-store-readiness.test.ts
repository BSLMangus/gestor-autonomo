import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildGooglePlaySubscriptionManageUrl } from "../src/core/billing/subscriptionService";
import { NodeBetterSqliteExecutor } from "../src/core/db/nodeSqliteExecutor";
import { AiReportsRepository } from "../src/core/db/repositories/aiReportsRepo";
import { AuthRepository } from "../src/core/db/repositories/authRepo";
import { ClientsRepository } from "../src/core/db/repositories/clientsRepo";
import { initializeSchema } from "../src/core/db/sqliteExecutor";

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

  it("sincroniza cuenta externa Firebase y permite borrarla con o sin borrado de datos locales", async () => {
    const synced = await authRepo.syncExternalAccount({
      firebase_uid: "fb_uid_123",
      email: "Facundo@Ejemplo.es",
      display_name: "Facundo Prado",
      password: "ClaveSegura2026",
    });

    expect(synced.firebase_uid).toBe("fb_uid_123");
    expect(synced.email).toBe("facundo@ejemplo.es");
    expect((await authRepo.getActiveAccount())?.id).toBe(synced.id);

    // Resincronización idempotente por UID conserva la misma cuenta local
    const resynced = await authRepo.syncExternalAccount({
      firebase_uid: "fb_uid_123",
      email: "facundo@ejemplo.es",
      display_name: "Facundo Instalaciones",
    });
    expect(resynced.id).toBe(synced.id);
    expect(resynced.display_name).toBe("Facundo Instalaciones");

    // Crear un cliente local para probar borrado conservando vs limpiando datos locales
    await clientsRepo.create({ name: "Cliente Prueba", phone: "600000000" });

    await authRepo.deleteAccount(synced.id, { wipeLocalBusinessData: false });
    expect(await authRepo.getActiveAccount()).toBeNull();
    expect(await authRepo.hasAnyAccount()).toBe(false);
    expect((await clientsRepo.listPaginated()).items.length).toBe(1);

    // Nuevo registro y borrado completo de datos locales
    const second = await authRepo.syncExternalAccount({
      firebase_uid: "fb_uid_456",
      email: "otro@ejemplo.es",
      display_name: "Otro Autónomo",
    });
    await authRepo.deleteAccount(second.id, { wipeLocalBusinessData: true });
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
});
