import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GraphRunner } from "../src/agent/graphRunner";
import { LocalInferenceAdapterImpl } from "../src/agent/inference/localInferenceAdapter";
import { BackupService } from "../src/core/backup/backupService";
import { ResetService } from "../src/core/backup/resetService";
import { NodeBetterSqliteExecutor } from "../src/core/db/nodeSqliteExecutor";
import { CatalogRepository } from "../src/core/db/repositories/catalogRepo";
import { ClientsRepository } from "../src/core/db/repositories/clientsRepo";
import { MaterialsRepository } from "../src/core/db/repositories/materialsRepo";
import { QuotesRepository } from "../src/core/db/repositories/quotesRepo";
import { SettingsRepository } from "../src/core/db/repositories/settingsRepo";
import { TracesRepository } from "../src/core/db/repositories/tracesRepo";
import { initializeSchema } from "../src/core/db/sqliteExecutor";
import { MemoryFileBridge } from "../src/core/files/memoryFileBridge";
import { MemoryCoordinatorNoop } from "../src/core/memory/memoryCoordinator";
import { PREDEFINED_CATALOG_TEMPLATES } from "../src/core/pricing/predefinedCatalog";
import { PREDEFINED_MATERIALS } from "../src/core/pricing/predefinedMaterials";
import type {
  PdfInvoiceDocumentInput,
  PdfQuoteDocumentInput,
} from "../src/core/ports/mediaPorts";
import {
  PdfMakeAdapter,
  buildInvoiceDocDefinition,
  buildQuoteDocDefinition,
} from "../src/features/pdf/pdfMakeAdapter";
import { MockFreezerPort, MockOcrPort, MockPdfPort } from "./mocks/ports";

function collectTextTokens(node: unknown, out: string[] = []): string[] {
  if (typeof node === "string") {
    out.push(node);
    return out;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectTextTokens(item, out);
    return out;
  }
  if (node && typeof node === "object") {
    for (const val of Object.values(node as Record<string, unknown>)) {
      collectTextTokens(val, out);
    }
  }
  return out;
}

function collectTables(node: unknown, out: Array<Record<string, unknown>> = []): Array<Record<string, unknown>> {
  if (Array.isArray(node)) {
    for (const item of node) collectTables(item, out);
    return out;
  }
  if (node && typeof node === "object") {
    const rec = node as Record<string, unknown>;
    if (rec.table && typeof rec.table === "object") {
      out.push(rec.table as Record<string, unknown>);
    }
    for (const val of Object.values(rec)) {
      collectTables(val, out);
    }
  }
  return out;
}

describe("Materiales, Unidades Opcionales (show_units), Bloques Separados y Asistente/PDF", () => {
  let executor: NodeBetterSqliteExecutor;
  let materialsRepo: MaterialsRepository;
  let catalogRepo: CatalogRepository;
  let quotesRepo: QuotesRepository;
  let clientsRepo: ClientsRepository;
  let settingsRepo: SettingsRepository;

  beforeEach(async () => {
    executor = new NodeBetterSqliteExecutor(":memory:");
    await initializeSchema(executor);
    materialsRepo = new MaterialsRepository(executor);
    catalogRepo = new CatalogRepository(executor);
    quotesRepo = new QuotesRepository(executor);
    clientsRepo = new ClientsRepository(executor);
    settingsRepo = new SettingsRepository(executor);
  });

  afterEach(async () => {
    await executor.close();
  });

  it("migra de forma idempotente BD legacy sin show_units/item_type/materials preservando datos previos", async () => {
    const legacyDb = new NodeBetterSqliteExecutor(":memory:");
    try {
      await initializeSchema(legacyDb);
      await new ResetService(legacyDb).restoreDemoData(new MockFreezerPort());

      await legacyDb.run("PRAGMA foreign_keys = OFF;");
      await legacyDb.inTransaction(async (tx) => {
        await tx.run(
          `CREATE TABLE catalog_items_legacy (
            id TEXT PRIMARY KEY,
            description TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'General',
            unit TEXT NOT NULL DEFAULT 'ud',
            unit_price_cents INTEGER NOT NULL DEFAULT 0,
            pricing_mode TEXT NOT NULL DEFAULT 'fixed',
            estimated_hours_thousandths INTEGER NOT NULL DEFAULT 0,
            materials_cents INTEGER NOT NULL DEFAULT 0,
            default_vat_rate REAL NOT NULL DEFAULT 21,
            active INTEGER NOT NULL DEFAULT 1,
            created_at_ms INTEGER NOT NULL DEFAULT 0,
            updated_at_ms INTEGER NOT NULL DEFAULT 0
          );`
        );
        await tx.run(
          `INSERT INTO catalog_items_legacy
           SELECT id, description, category, unit, unit_price_cents, pricing_mode,
                  estimated_hours_thousandths, materials_cents, default_vat_rate,
                  active, created_at_ms, updated_at_ms
           FROM catalog_items;`
        );
        await tx.run(`DROP TABLE catalog_items;`);
        await tx.run(`ALTER TABLE catalog_items_legacy RENAME TO catalog_items;`);

        await tx.run(
          `CREATE TABLE quote_items_legacy (
            id TEXT PRIMARY KEY,
            quote_id TEXT NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
            catalog_item_id TEXT REFERENCES catalog_items(id) ON DELETE SET NULL,
            description TEXT NOT NULL,
            category TEXT NOT NULL,
            unit TEXT NOT NULL,
            quantity_thousandths INTEGER NOT NULL,
            unit_price_cents INTEGER NOT NULL,
            line_subtotal_cents INTEGER NOT NULL
          );`
        );
        await tx.run(
          `INSERT INTO quote_items_legacy
           SELECT id, quote_id, catalog_item_id, description, category, unit,
                  quantity_thousandths, unit_price_cents, line_subtotal_cents
           FROM quote_items;`
        );
        await tx.run(`DROP TABLE quote_items;`);
        await tx.run(`ALTER TABLE quote_items_legacy RENAME TO quote_items;`);
        await tx.run(`DROP TABLE IF EXISTS materials_fts;`);
        await tx.run(`DROP TABLE IF EXISTS materials;`);
      });
      await legacyDb.run("PRAGMA foreign_keys = ON;");

      const preItems = await legacyDb.query<{ id: string }>(`SELECT id FROM quote_items`);
      const preCatalog = await legacyDb.query<{ id: string }>(`SELECT id FROM catalog_items`);
      expect(preItems.length).toBeGreaterThan(0);
      expect(preCatalog.length).toBeGreaterThan(0);

      // Ejecutar dos veces initializeSchema (idempotencia)
      await initializeSchema(legacyDb);
      await initializeSchema(legacyDb);

      const postCatalog = await legacyDb.query<{ id: string; show_units_default: number }>(
        `SELECT id, show_units_default FROM catalog_items`
      );
      const postItems = await legacyDb.query<{
        id: string;
        show_units: number;
        item_type: string;
      }>(`SELECT id, show_units, item_type FROM quote_items`);

      expect(postCatalog).toHaveLength(preCatalog.length);
      expect(postItems).toHaveLength(preItems.length);
      expect(postCatalog.every((r) => r.show_units_default === 1)).toBe(true);
      expect(postItems.every((r) => r.show_units === 1 && r.item_type === "service")).toBe(true);

      const seededMaterials = await legacyDb.query<{ id: string }>(
        `SELECT id FROM materials WHERE is_predefined = 1`
      );
      expect(seededMaterials).toHaveLength(PREDEFINED_MATERIALS.length);
    } finally {
      await legacyDb.close();
    }
  });

  it("siembra los 26 materiales predefinidos idempotentes y soporta CRUD + FTS5 + show_units_default", async () => {
    await initializeSchema(executor);
    const predefined = await materialsRepo.listPredefined();
    expect(predefined).toHaveLength(26);
    expect(predefined.every((m) => m.is_predefined === 1 && m.is_active === 0)).toBe(true);

    const noUnitsNames = predefined
      .filter((m) => m.show_units_default === 0)
      .map((m) => m.name)
      .sort();
    expect(noUnitsNames).toEqual(
      [
        "Caldera mural de condensación",
        "Cinta de carrocero y papel protector",
        "Silicona, teflón y pequeño material",
        "Termostato digital",
      ].sort()
    );

    const caldera = predefined.find((m) => m.name === "Caldera mural de condensación")!;
    const activated = await materialsRepo.activatePredefined(caldera.id, {
      unit_price: 1450,
      unit_label: "ud.",
      show_units_default: false,
    });
    expect(activated.is_active).toBe(1);
    expect(activated.unit_price).toBe(1450);
    expect(activated.show_units_default).toBe(0);

    const custom = await materialsRepo.createCustom({
      name: "Válvula termostática escuadra",
      category: "calefaccion",
      unit_price: 24.5,
      unit_label: "ud.",
      show_units_default: true,
    });
    expect(custom.is_active).toBe(1);
    expect(custom.is_predefined).toBe(0);
    expect(custom.show_units_default).toBe(1);

    const updated = await materialsRepo.update(custom.id, {
      unit_price: 27.9,
      show_units_default: false,
    });
    expect(updated.unit_price).toBe(27.9);
    expect(updated.show_units_default).toBe(0);

    const ftsHits = await materialsRepo.searchFts5ActiveWithScore("caldera condensacion");
    expect(ftsHits.some((m) => m.id === caldera.id)).toBe(true);

    await materialsRepo.deactivate(caldera.id);
    const activeAfter = await materialsRepo.listAllActive();
    expect(activeAfter.some((m) => m.id === caldera.id)).toBe(false);
    expect(activeAfter.some((m) => m.id === custom.id)).toBe(true);
  });

  it("persiste show_units_default en Tarifario, materials y quote_items en Backup/Reset round-trip", async () => {
    await new ResetService(executor).startFromScratch({ PRE: 1, FAC: 1 });
    await settingsRepo.getAppSettings();
    const tpl = PREDEFINED_CATALOG_TEMPLATES[0]!;
    const activatedTpl = await catalogRepo.activatePredefinedTemplate(tpl, 12000, {
      customUnitPriceCents: 12000,
      showUnitsDefault: false,
    });
    expect(activatedTpl.item.show_units_default).toBe(0);

    const customCat = await catalogRepo.create({
      description: "Revisión completa caldera",
      category: "Fontanería",
      unit: "ud",
      pricing_mode: "fixed",
      unit_price_cents: 9500,
      default_vat_rate: 21,
      show_units_default: false,
    });
    expect(customCat.show_units_default).toBe(0);

    const mat = await materialsRepo.createCustom({
      name: "Cable unipolar 2,5mm",
      category: "electricidad",
      unit_price: 1.85,
      unit_label: "m",
      show_units_default: true,
    });

    const backupService = new BackupService(executor);
    const backup = await backupService.exportBackupJson();

    await new ResetService(executor).startFromScratch({ PRE: 1, FAC: 1 });
    expect((await materialsRepo.listAllActive()).length).toBe(0);

    const restored = await backupService.importBackupJson(backup);
    expect(restored.ok).toBe(true);

    const reloadedCat = await catalogRepo.getById(customCat.id);
    const reloadedMat = await materialsRepo.getById(mat.id);
    expect(reloadedCat?.show_units_default).toBe(0);
    expect(reloadedMat?.unit_price).toBe(1.85);
    expect(reloadedMat?.is_active).toBe(1);
  });

  it("inyecta Materiales activos al LLM, respeta reglas show_units/item_type y persiste bloques en SQLite", async () => {
    await new ResetService(executor).restoreDemoData(new MockFreezerPort());
    await settingsRepo.getAppSettings();
    const calderaMat = (await materialsRepo.listPredefined()).find(
      (m) => m.name === "Caldera mural de condensación"
    )!;
    await materialsRepo.activatePredefined(calderaMat.id, {
      unit_price: 1450,
      show_units_default: false,
    });

    // 1) Verifica inyección de Materiales activos y validación Zod en LocalInferenceAdapterImpl
    let capturedPrompt = "";
    const inferenceWithMockLlm = new LocalInferenceAdapterImpl(async (prompt) => {
      capturedPrompt = prompt;
      return JSON.stringify({
        intent: "quote_specialist",
        confidence: 0.92,
        entities: {
          client_query: "Elena",
          quote_lines: [
            {
              description: "Instalación caldera",
              quantity_thousandths: 1000,
              unit: "ud",
              explicit_price_cents: 35000,
              item_type: "service",
              show_units: false,
            },
            {
              description: "Caldera mural de condensación",
              quantity_thousandths: 1000,
              unit: "ud.",
              explicit_price_cents: 145000,
              item_type: "material",
              show_units: false,
            },
          ],
        },
      });
    });

    const llmOut = await inferenceWithMockLlm.classifyAndExtract({
      text: "ofrécele a Elena la opción cerrada de calefacción",
      activeJobId: null,
      activeQuoteId: null,
      pendingDisambiguation: null,
      catalogCandidates: [],
      activeMaterials: await materialsRepo.listAllActive(),
      activeCatalogItems: (await catalogRepo.listPaginated({ limit: 10, offset: 0 })).items,
    });

    expect(capturedPrompt).toContain("Materiales activos del usuario:");
    expect(capturedPrompt).toContain("Caldera mural de condensación | cat:calefaccion | 1450.00€/ud. | show_units_default:false");
    const parsedLines = llmOut.entities.quote_lines as Array<Record<string, unknown>>;
    expect(parsedLines).toHaveLength(2);
    expect(parsedLines[0]).toMatchObject({ item_type: "service", show_units: false });
    expect(parsedLines[1]).toMatchObject({ item_type: "material", show_units: false });

    // 2) Verifica parser determinista y GraphRunner end-to-end para trabajo a precio cerrado + material
    const pdfPort = new MockPdfPort();
    const runner = new GraphRunner(
      {
        executor,
        fileBridge: new MemoryFileBridge(),
        memoryCoordinator: new MemoryCoordinatorNoop(),
        inference: new LocalInferenceAdapterImpl(),
        ocrPort: new MockOcrPort(),
        pdfPort,
        traceRecorder: new TracesRepository(executor),
      },
      "memory"
    );

    const thr = await runner.createThread({ title: "Caldera Elena" });
    const draftRes = await runner.runTurn(thr.thread_id, {
      client_turn_id: "t_caldera_1",
      text: "Presupuesto para Elena: cambio de caldera 1.800 €",
      action_type: "free_text_or_voice",
    });

    expect(draftRes.checkpoint_status).toBe("interrupted");
    const draftPayload = draftRes.active_widget?.widget_payload as {
      lines: Array<{
        description: string;
        item_type?: string;
        show_units?: boolean;
        quantity_thousandths: number;
        unit_price_cents: number;
      }>;
    };
    expect(draftPayload.lines[0]).toMatchObject({
      item_type: "service",
      show_units: false,
      quantity_thousandths: 1000,
      unit_price_cents: 180000,
    });

    const elenaRows = await executor.query<{ id: string }>(
      `SELECT id FROM clients WHERE name LIKE '%Elena%' LIMIT 1`
    );
    const elenaId = elenaRows[0]
      ? elenaRows[0].id
      : (
          await clientsRepo.create({
            name: "Elena García",
            nif: "12345678Z",
            fiscal_address: "C/ Mayor 1, Madrid",
            phone: "600000001",
            email: "",
            notes: "",
          })
        ).id;
    const approved = await runner.resumeGate(thr.thread_id, {
      gate_id: "gate_1_quote",
      action: "edit",
      edited_payload: {
        quote_id: null,
        client_id: elenaId,
        job_id: null,
        job_title: "Cambio completo de caldera",
        vat_rate: 21,
        notes: "",
        lines: [
          {
            catalog_item_id: null,
            material_id: null,
            item_type: "service",
            show_units: false,
            description: "Cambio e instalación de caldera mural",
            category: "Fontanería",
            unit: "ud",
            quantity_thousandths: 1000,
            unit_price_cents: 35000,
            original_unit_price_cents: 35000,
            save_to_catalog: false,
          },
          {
            catalog_item_id: null,
            material_id: calderaMat.id,
            item_type: "material",
            show_units: false,
            description: "Caldera mural de condensación",
            category: "Fontanería",
            unit: "ud.",
            quantity_thousandths: 1000,
            unit_price_cents: 145000,
            original_unit_price_cents: 145000,
            save_to_catalog: false,
          },
          {
            catalog_item_id: null,
            material_id: null,
            item_type: "material",
            show_units: true,
            description: "Tubería multicapa",
            category: "Fontanería",
            unit: "m",
            quantity_thousandths: 6000,
            unit_price_cents: 800,
            original_unit_price_cents: 800,
            save_to_catalog: false,
          },
        ],
      },
      client_validated_at_ms: Date.now(),
    });

    expect(approved.checkpoint_status).toBe("idle");
    const quoteRows = await executor.query<{ id: string; subtotal_cents: number; vat_cents: number }>(
      `SELECT id, subtotal_cents, vat_cents FROM quotes ORDER BY created_at_ms DESC LIMIT 1`
    );
    const persistedQuote = quoteRows[0]!;
    const persistedItems = await quotesRepo.getItems(persistedQuote.id);
    expect(persistedItems).toHaveLength(3);
    expect(persistedItems[0]).toMatchObject({
      item_type: "service",
      show_units: 0,
      quantity_thousandths: 1000,
      line_subtotal_cents: 35000,
    });
    expect(persistedItems[1]).toMatchObject({
      item_type: "material",
      show_units: 0,
      quantity_thousandths: 1000,
      line_subtotal_cents: 145000,
    });
    expect(persistedItems[2]).toMatchObject({
      item_type: "material",
      show_units: 1,
      quantity_thousandths: 6000,
      line_subtotal_cents: 4800,
    });
    // Base total: 35000 + 145000 + 4800 = 184800
    expect(persistedQuote.subtotal_cents).toBe(184800);
    expect(persistedQuote.vat_cents).toBe(Math.round(184800 * 0.21));
  });

  it("genera PDFs de Presupuesto y Factura con bloques alineados, subtotales y celdas Cant./Precio vacías cuando showUnits=false", async () => {
    const baseQuoteInput: PdfQuoteDocumentInput = {
      kind: "quote",
      quoteCode: "PRE-2026-099",
      issuedDateIso: "2026-10-01",
      emitter: {
        name: "Instalaciones Norte SL",
        nif: "B12345678",
        fiscalAddress: "C/ Mayor 10, Bilbao",
        phone: "600111222",
      },
      client: {
        name: "Carlos Ruiz",
        nif: "12345678Z",
        fiscalAddress: "Av. Libertad 4, Bilbao",
        phone: "611222333",
      },
      jobTitle: "Reforma caldera y circuito",
      vatRate: 21,
      subtotalCents: 184800,
      vatCents: 38808,
      totalCents: 223608,
      notes: "",
      lines: [
        {
          description: "Cambio e instalación de caldera",
          unit: "ud",
          quantityThousandths: 1000,
          unitPriceCents: 35000,
          lineSubtotalCents: 35000,
          itemType: "service",
          showUnits: false,
        },
        {
          description: "Caldera mural de condensación",
          unit: "ud.",
          quantityThousandths: 1000,
          unitPriceCents: 145000,
          lineSubtotalCents: 145000,
          itemType: "material",
          showUnits: false,
        },
        {
          description: "Tubería multicapa",
          unit: "m",
          quantityThousandths: 6000,
          unitPriceCents: 800,
          lineSubtotalCents: 4800,
          itemType: "material",
          showUnits: true,
        },
      ],
    };

    const docDefMixed = buildQuoteDocDefinition(baseQuoteInput);
    const tokensMixed = collectTextTokens(docDefMixed.content);
    expect(tokensMixed).toContain("Trabajos / Mano de obra");
    expect(tokensMixed).toContain("Materiales");
    expect(tokensMixed).toContain("Subtotal Trabajos / Mano de obra");
    expect(tokensMixed).toContain("Subtotal Materiales");

    const tablesMixed = collectTables(docDefMixed.content);
    // Ambas tablas de bloques tienen exactamente el mismo ancho de columnas alineadas
    const blockTables = tablesMixed.filter(
      (t) => Array.isArray(t.widths) && JSON.stringify(t.widths) === JSON.stringify(["*", 68, 74, 78])
    );
    expect(blockTables).toHaveLength(2);

    const serviceBody = blockTables[0]!.body as Array<Array<{ text?: string }>>;
    // Fila con showUnits=false deja Cant. [1] y Precio unit. [2] completamente vacíos ("")
    expect(serviceBody[1]![0]?.text).toBe("Cambio e instalación de caldera");
    expect(serviceBody[1]![1]?.text).toBe("");
    expect(serviceBody[1]![2]?.text).toBe("");
    expect(serviceBody[1]![3]?.text).toContain("350,00");

    const materialBody = blockTables[1]!.body as Array<Array<{ text?: string }>>;
    // Fila 1 material con showUnits=false -> Cant. y Precio vacíos
    expect(materialBody[1]![1]?.text).toBe("");
    expect(materialBody[1]![2]?.text).toBe("");
    // Fila 2 material con showUnits=true -> Cant. "6 m" y Precio "8,00 €"
    expect(materialBody[2]![1]?.text).toBe("6 m");
    expect(materialBody[2]![2]?.text).toContain("8,00");

    // Solo materiales -> oculta bloque vacío de Trabajos y no muestra doble subtotal
    const onlyMaterialsDef = buildQuoteDocDefinition({
      ...baseQuoteInput,
      subtotalCents: 149800,
      vatCents: 31458,
      totalCents: 181258,
      lines: baseQuoteInput.lines.filter((l) => l.itemType === "material"),
    });
    const tokensOnlyMat = collectTextTokens(onlyMaterialsDef.content);
    expect(tokensOnlyMat).not.toContain("Trabajos / Mano de obra");
    expect(tokensOnlyMat).toContain("Materiales");
    expect(tokensOnlyMat).not.toContain("Subtotal Trabajos / Mano de obra");
    expect(tokensOnlyMat).not.toContain("Subtotal Materiales");

    // Generación PDF real con PdfMakeAdapter (Presupuesto + Factura con bloques mixtos)
    const adapter = new PdfMakeAdapter(new MemoryCoordinatorNoop());
    const quotePdf = await adapter.buildDocumentPdf(baseQuoteInput);
    expect(new TextDecoder().decode(quotePdf.pdfBytes.slice(0, 5))).toBe("%PDF-");

    const invoiceInput: PdfInvoiceDocumentInput = {
      kind: "invoice",
      invoiceNumber: "FAC-2026-099",
      invoiceKind: "full",
      issuedAtIso: "2026-10-02",
      dueAtIso: "2026-11-01",
      emitter: baseQuoteInput.emitter,
      client: baseQuoteInput.client,
      jobCode: "OBR-2026-099",
      jobTitle: baseQuoteInput.jobTitle,
      quoteCode: baseQuoteInput.quoteCode,
      vatRate: 21,
      baseCents: 184800,
      vatCents: 38808,
      totalCents: 223608,
      advanceDeductedBaseCents: 0,
      advanceDeductedVatCents: 0,
      notes: "",
      lines: baseQuoteInput.lines,
    };
    const invoiceDef = buildInvoiceDocDefinition(invoiceInput);
    const invTokens = collectTextTokens(invoiceDef.content);
    expect(invTokens).toContain("Trabajos / Mano de obra");
    expect(invTokens).toContain("Materiales");
    expect(invTokens).toContain("Subtotal Trabajos / Mano de obra");
    expect(invTokens).toContain("Subtotal Materiales");

    const invoicePdf = await adapter.buildDocumentPdf(invoiceInput);
    expect(new TextDecoder().decode(invoicePdf.pdfBytes.slice(0, 5))).toBe("%PDF-");
  });
});
