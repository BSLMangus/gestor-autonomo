import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GraphRunner } from "../src/agent/graphRunner";
import { LocalInferenceAdapterImpl } from "../src/agent/inference/localInferenceAdapter";
import { BackupService } from "../src/core/backup/backupService";
import { ResetService } from "../src/core/backup/resetService";
import { Gate1QuoteCommitPayloadSchema } from "../src/core/contracts/schemas";
import { NodeBetterSqliteExecutor } from "../src/core/db/nodeSqliteExecutor";
import { JobsRepository } from "../src/core/db/repositories/jobsRepo";
import { SettingsRepository } from "../src/core/db/repositories/settingsRepo";
import { SiteLogsRepository } from "../src/core/db/repositories/siteLogsRepo";
import { TracesRepository } from "../src/core/db/repositories/tracesRepo";
import { initializeSchema } from "../src/core/db/sqliteExecutor";
import { MemoryFileBridge } from "../src/core/files/memoryFileBridge";
import { computeQuoteTotalsByBillingMode } from "../src/core/fiscal/fiscalEngine";
import { MemoryCoordinatorNoop } from "../src/core/memory/memoryCoordinator";
import { buildQuoteDocDefinition } from "../src/features/pdf/pdfMakeAdapter";
import { MockFreezerPort, MockOcrPort, MockPdfPort } from "./mocks/ports";

describe("Preferencias globales de estructura de presupuestos, herencia y cajas vacías", () => {
  let executor: NodeBetterSqliteExecutor;
  let fileBridge: MemoryFileBridge;
  let pdfPort: MockPdfPort;
  let settingsRepo: SettingsRepository;
  let jobsRepo: JobsRepository;
  let siteLogsRepo: SiteLogsRepository;
  let runner: GraphRunner;

  beforeEach(async () => {
    executor = new NodeBetterSqliteExecutor(":memory:");
    await initializeSchema(executor);
    fileBridge = new MemoryFileBridge();
    pdfPort = new MockPdfPort();
    settingsRepo = new SettingsRepository(executor);
    jobsRepo = new JobsRepository(executor);
    siteLogsRepo = new SiteLogsRepository(executor);

    await new ResetService(executor).restoreDemoData(new MockFreezerPort());

    runner = new GraphRunner(
      {
        executor,
        fileBridge,
        memoryCoordinator: new MemoryCoordinatorNoop(),
        inference: new LocalInferenceAdapterImpl(),
        ocrPort: new MockOcrPort(),
        pdfPort,
        traceRecorder: new TracesRepository(executor),
      },
      "memory"
    );
  });

  afterEach(async () => {
    await executor.close();
  });

  it("migra app_settings legado de forma idempotente añadiendo las 3 columnas nuevas", async () => {
    const legacyDb = new NodeBetterSqliteExecutor(":memory:");
    try {
      await legacyDb.run(
        `CREATE TABLE app_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          emitter_name TEXT NOT NULL DEFAULT '',
          emitter_nif TEXT NOT NULL DEFAULT '',
          emitter_fiscal_address TEXT NOT NULL DEFAULT '',
          emitter_phone TEXT NOT NULL DEFAULT '',
          last_active_thread_id TEXT,
          pending_camera_context_json TEXT,
          llm_enabled INTEGER NOT NULL DEFAULT 1,
          llm_model_uri TEXT,
          boot_mode TEXT NOT NULL DEFAULT 'clean',
          updated_at_ms INTEGER NOT NULL DEFAULT 0
        );`
      );
      await legacyDb.run(
        `INSERT INTO app_settings (id, emitter_name, updated_at_ms) VALUES (1, 'Taller Legacy', 100);`
      );

      await initializeSchema(legacyDb);
      await initializeSchema(legacyDb);

      const settings = await new SettingsRepository(legacyDb).getAppSettings();
      expect(settings.default_billing_mode).toBe("solo_partidas");
      expect(settings.default_labor_submode).toBe("por_horas");
      expect(settings.default_include_materials).toBe(true);
    } finally {
      await legacyDb.close();
    }
  });

  it("persiste updateQuoteStructureDefaults y sobrevive a backup/restore y reset", async () => {
    const updated = await settingsRepo.updateQuoteStructureDefaults({
      default_billing_mode: "partidas_mas_horas",
      default_labor_submode: "precio_cerrado",
      default_include_materials: false,
    });
    expect(updated.default_billing_mode).toBe("partidas_mas_horas");
    expect(updated.default_labor_submode).toBe("precio_cerrado");
    expect(updated.default_include_materials).toBe(false);

    const backupSvc = new BackupService(executor);
    const exported = await backupSvc.exportBackupJson();
    expect(exported.encrypted).toBe(false);
    if (!exported.encrypted) {
      expect(exported.payload.app_settings_quote_structure).toEqual({
        default_billing_mode: "partidas_mas_horas",
        default_labor_submode: "precio_cerrado",
        default_include_materials: false,
      });
    }

    await new ResetService(executor).startFromScratch();
    const afterReset = await settingsRepo.getAppSettings();
    expect(afterReset.default_billing_mode).toBe("solo_partidas");
    expect(afterReset.default_labor_submode).toBe("por_horas");
    expect(afterReset.default_include_materials).toBe(true);

    await backupSvc.importBackupJson(exported);
    const afterImport = await settingsRepo.getAppSettings();
    expect(afterImport.default_billing_mode).toBe("partidas_mas_horas");
    expect(afterImport.default_labor_submode).toBe("precio_cerrado");
    expect(afterImport.default_include_materials).toBe(false);

    // Retrocompatibilidad con backups anteriores sin app_settings_quote_structure
    if (!exported.encrypted) {
      const legacyPayload = { ...exported.payload };
      delete legacyPayload.app_settings_quote_structure;
      await backupSvc.importBackupJson({
        ...exported,
        payload: legacyPayload,
      });
      const afterLegacyImport = await settingsRepo.getAppSettings();
      expect(afterLegacyImport.default_billing_mode).toBe("solo_partidas");
      expect(afterLegacyImport.default_labor_submode).toBe("por_horas");
      expect(afterLegacyImport.default_include_materials).toBe(true);
    }
  });

  it("hereda default_billing_mode y default_labor_submode al crear presupuestos y obras nuevas", async () => {
    await settingsRepo.updateQuoteStructureDefaults({
      default_billing_mode: "solo_mano_obra",
      default_labor_submode: "precio_cerrado",
      default_include_materials: false,
    });

    const thr = await runner.createThread({ title: "Heredar defaults" });
    const turn = await runner.runTurn(thr.thread_id, {
      client_turn_id: "turn_inherit_quote",
      action_type: "start_empty_quote",
      text: "",
    });
    expect(turn.active_widget?.ui_widget_type).toBe("QuoteBuilderWidget");
    if (turn.active_widget?.ui_widget_type === "QuoteBuilderWidget") {
      expect(turn.active_widget.widget_payload.modalidad_cobro).toBe("solo_mano_obra");
      expect(turn.active_widget.widget_payload.solo_mano_obra_submodo).toBe("precio_cerrado");
    }

    const directJob = await jobsRepo.createDirectJob({ title: "Obra directa heredada" });
    expect(directJob.modalidad_cobro).toBe("solo_mano_obra");
    expect(directJob.solo_mano_obra_submodo).toBe("precio_cerrado");

    const siteLog = await siteLogsRepo.insertWithOptionalNewJob({
      input: {
        job_id: null,
        new_job: { title: "Obra desde diario", address: "" },
        category: "nota",
        note_text: "Inicio de trabajo",
        raw_media_uri: null,
      },
      committedPhotoUri: null,
    });
    const logJob = await jobsRepo.getById(siteLog.job_id);
    expect(logJob?.modalidad_cobro).toBe("solo_mano_obra");
    expect(logJob?.solo_mano_obra_submodo).toBe("precio_cerrado");
  });

  it("valida cálculos, schema de commit y PDF cuando alguna Box activa queda vacía", () => {
    // Caso A: solo Materiales (Box Partidas vacía) en modo solo_partidas
    const materialOnlyPayload = Gate1QuoteCommitPayloadSchema.parse({
      quote_id: null,
      client_id: null,
      job_id: null,
      job_title: "Suministro grifería",
      vat_rate: 21,
      notes: "",
      modalidad_cobro: "solo_partidas",
      lines: [
        {
          catalog_item_id: null,
          material_id: "mat_1",
          item_type: "material",
          show_units: true,
          description: "Grifo termostático",
          category: "Fontanería",
          unit: "ud.",
          quantity_thousandths: 1000,
          unit_price_cents: 12000,
          original_unit_price_cents: 12000,
          save_to_catalog: false,
        },
      ],
    });
    const totalsMat = computeQuoteTotalsByBillingMode({
      billingMode: "solo_partidas",
      lines: materialOnlyPayload.lines,
      vatRate: 21,
    });
    expect(totalsMat.subtotalCents).toBe(12000);
    expect(totalsMat.totalCents).toBe(14520);

    const docMat = buildQuoteDocDefinition({
      kind: "quote",
      quoteCode: "PRE-2026-901",
      issuedDateIso: "2026-12-06",
      emitter: { name: "Instalador", nif: "12345678Z", fiscalAddress: "Calle 1", phone: "" },
      client: { name: "", nif: "", fiscalAddress: "", phone: "" },
      jobTitle: materialOnlyPayload.job_title,
      vatRate: 21,
      billingMode: "solo_partidas",
      laborSubMode: "por_horas",
      laborCents: 0,
      itemsSubtotalCents: totalsMat.itemsSubtotalCents,
      subtotalCents: totalsMat.subtotalCents,
      vatCents: totalsMat.vatCents,
      totalCents: totalsMat.totalCents,
      notes: "",
      lines: materialOnlyPayload.lines.map((l) => ({
        description: l.description,
        unit: l.unit,
        quantityThousandths: l.quantity_thousandths,
        unitPriceCents: l.unit_price_cents,
        lineSubtotalCents: 12000,
        itemType: l.item_type,
        showUnits: l.show_units,
      })),
    });
    expect(docMat.content).toBeTruthy();

    // Caso B: partidas_mas_horas con Partidas y Materiales vacíos (solo mano de obra > 0)
    const hoursOnlyInHybrid = Gate1QuoteCommitPayloadSchema.parse({
      quote_id: null,
      client_id: null,
      job_id: null,
      job_title: "Revisión de caldera",
      vat_rate: 21,
      notes: "",
      modalidad_cobro: "partidas_mas_horas",
      horas_estimadas_thousandths: 2000,
      tarifa_hora_cents: 4000,
      lines: [],
    });
    const totalsHours = computeQuoteTotalsByBillingMode({
      billingMode: "partidas_mas_horas",
      lines: hoursOnlyInHybrid.lines,
      vatRate: 21,
      horasEstimadasThousandths: 2000,
      tarifaHoraCents: 4000,
    });
    expect(totalsHours.itemsSubtotalCents).toBe(0);
    expect(totalsHours.laborCents).toBe(8000);
    expect(totalsHours.totalCents).toBe(9680);

    const docHours = buildQuoteDocDefinition({
      kind: "quote",
      quoteCode: "PRE-2026-902",
      issuedDateIso: "2026-12-06",
      emitter: { name: "Instalador", nif: "12345678Z", fiscalAddress: "Calle 1", phone: "" },
      client: { name: "", nif: "", fiscalAddress: "", phone: "" },
      jobTitle: hoursOnlyInHybrid.job_title,
      vatRate: 21,
      billingMode: "partidas_mas_horas",
      laborSubMode: "por_horas",
      laborHoursThousandths: 2000,
      hourlyRateCents: 4000,
      laborCents: totalsHours.laborCents,
      itemsSubtotalCents: 0,
      subtotalCents: totalsHours.subtotalCents,
      vatCents: totalsHours.vatCents,
      totalCents: totalsHours.totalCents,
      notes: "",
      lines: [],
    });
    expect(docHours.content).toBeTruthy();
  });
});
