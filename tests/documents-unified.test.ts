import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NodeBetterSqliteExecutor } from "../src/core/db/nodeSqliteExecutor";
import { ActasRepository } from "../src/core/db/repositories/actasRepo";
import { ClientsRepository } from "../src/core/db/repositories/clientsRepo";
import { DocumentosRepository } from "../src/core/db/repositories/documentosRepo";
import { JobsRepository } from "../src/core/db/repositories/jobsRepo";
import { initializeSchema } from "../src/core/db/sqliteExecutor";
import {
  categorySupportsGenerated,
  UnifiedDocumentsService,
} from "../src/features/documents/unifiedDocumentsService";

describe("UnifiedDocumentsService — Generados + Archivados en SQLite", () => {
  let executor: NodeBetterSqliteExecutor;
  let service: UnifiedDocumentsService;

  beforeEach(async () => {
    executor = new NodeBetterSqliteExecutor(":memory:");
    await initializeSchema(executor);
    service = new UnifiedDocumentsService(executor);
  });

  afterEach(async () => {
    await executor.close();
  });

  it("identifica correctamente qué categorías admiten documentos generados", () => {
    expect(categorySupportsGenerated("presupuestos")).toBe(true);
    expect(categorySupportsGenerated("facturas")).toBe(true);
    expect(categorySupportsGenerated("actas_tecnicas")).toBe(true);
    expect(categorySupportsGenerated("tickets")).toBe(true);
    expect(categorySupportsGenerated("albaranes")).toBe(false);
    expect(categorySupportsGenerated("otros")).toBe(false);
  });

  it("suma contadores de todas las tablas SQLite, unifica recientes y busca multi-origen", async () => {
    const client = await new ClientsRepository(executor).create({
      name: "Marta Solís",
      nif: "45891234R",
      fiscal_address: "C/ Alcalá 50, Madrid",
      phone: "600112233",
      email: "marta@test.es",
      notes: "",
    });
    const job = await new JobsRepository(executor).createDirectJob({
      title: "Reforma Baño Norte",
      client_id: client.id,
    });

    const baseMs = Date.parse("2026-12-10T10:00:00.000Z");

    // 1. Presupuesto generado (borrador)
    await executor.run(
      `INSERT INTO quotes (
        id, quote_code, job_id, client_id, client_name_snapshot, client_nif_snapshot,
        client_address_snapshot, client_phone_snapshot, vat_rate, subtotal_cents,
        vat_cents, total_cents, status, notes, created_at_ms, updated_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 10, 10000, 1000, 11000, 'borrador', 'Incluye azulejo', ?, ?)`,
      [
        "q_1",
        "PRE-2026-001",
        job.id,
        client.id,
        client.name,
        client.nif,
        client.fiscal_address,
        client.phone,
        baseMs,
        baseMs,
      ]
    );

    // 2. Factura generada (pendiente_cobro)
    await executor.run(
      `INSERT INTO invoices (
        id, invoice_number, series_type, fiscal_year, kind, job_id, quote_id, client_id,
        emitter_nif_snapshot, emitter_name_snapshot, emitter_address_snapshot,
        client_name_snapshot, client_nif_snapshot, client_address_snapshot, client_phone_snapshot,
        issued_at_iso, due_at_iso, quarter, vat_rate, base_cents, vat_cents, total_cents,
        status, notes, created_at_ms, updated_at_ms
      ) VALUES (?, ?, 'FAC', 2026, 'full', ?, 'q_1', ?, '12345678Z', 'Instalador Demo', 'C/ Mayor 1', ?, ?, ?, ?, '2026-12-11', '2027-01-10', '2026-T4', 10, 10000, 1000, 11000, 'pendiente_cobro', '', ?, ?)`,
      [
        "inv_1",
        "FAC-2026-001",
        job.id,
        client.id,
        client.name,
        client.nif,
        client.fiscal_address,
        client.phone,
        baseMs + 86_400_000,
        baseMs + 86_400_000,
      ]
    );

    // 3. Acta técnica generada
    const acta = await new ActasRepository(executor).createDraftFromContext({
      jobId: job.id,
      quoteId: "q_1",
      clientId: client.id,
      fechaEmisionIso: "2026-12-12",
    });
    await executor.run(
      `UPDATE actas_puesta_en_marcha SET created_at_ms = ?, updated_at_ms = ? WHERE id = ?`,
      [baseMs + 2 * 86_400_000, baseMs + 2 * 86_400_000, acta.row.id]
    );

    // 4. Ticket de gasto generado
    await executor.run(
      `INSERT INTO expense_tickets (
        id, job_id, supplier_name, supplier_nif, issue_date_iso, quarter, category,
        vat_rate_label, base_cents, vat_cents, total_cents, ocr_confidence,
        capture_source, created_at_ms, updated_at_ms
      ) VALUES (?, ?, 'Ferretería Norte', 'B12345678', '2026-12-13', '2026-T4', 'materiales', '21', 5000, 1050, 6050, 92, 'document_scanner', ?, ?)`,
      ["tkt_1", job.id, baseMs + 3 * 86_400_000, baseMs + 3 * 86_400_000]
    );

    // 5. Documentos archivados (presupuesto + albarán + otro)
    const docsRepo = new DocumentosRepository(executor);
    await docsRepo.create({
      id: "doc_pre_1",
      titulo: "Presupuesto externo ventana",
      categoria: "presupuestos",
      file_path: "documentos/presupuestos/doc_pre_1.pdf",
      pages_json: null,
      mime_type: "application/pdf",
      thumbnail_path: null,
      cliente_id: client.id,
      obra_id: job.id,
      fecha_documento: "2026-12-14",
      notas: null,
      created_at: "2026-12-14T10:00:00.000Z",
      updated_at: "2026-12-14T10:00:00.000Z",
    });
    await docsRepo.create({
      id: "doc_alb_1",
      titulo: "Albarán Leroy Merlin",
      categoria: "albaranes",
      file_path: "documentos/albaranes/doc_alb_1.jpg",
      pages_json: null,
      mime_type: "image/jpeg",
      thumbnail_path: null,
      cliente_id: null,
      obra_id: job.id,
      fecha_documento: "2026-12-15",
      notas: null,
      created_at: "2026-12-15T10:00:00.000Z",
      updated_at: "2026-12-15T10:00:00.000Z",
    });
    await docsRepo.create({
      id: "doc_oth_1",
      titulo: "Contrato comunidad",
      categoria: "otros",
      file_path: "documentos/otros/doc_oth_1.pdf",
      pages_json: null,
      mime_type: "application/pdf",
      thumbnail_path: null,
      cliente_id: null,
      obra_id: null,
      fecha_documento: "2026-12-09",
      notas: null,
      created_at: "2026-12-09T10:00:00.000Z",
      updated_at: "2026-12-09T10:00:00.000Z",
    });

    // Contadores unificados
    const counts = await service.getUnifiedCountsByCategory();
    expect(counts).toEqual({
      presupuestos: 2, // 1 generado + 1 archivado
      facturas: 1,
      actas_tecnicas: 1,
      tickets: 1,
      albaranes: 1,
      otros: 1,
    });
    expect(await service.getUnifiedTotalCount()).toBe(7);

    // Recientes ordenados por fecha descendente
    const recent = await service.listUnifiedRecent(5);
    expect(recent.length).toBe(5);
    expect(recent[0]?.kind).toBe("archived");
    expect(recent[0]?.title).toBe("Albarán Leroy Merlin");
    expect(recent[1]?.kind).toBe("archived");
    expect(recent[1]?.title).toBe("Presupuesto externo ventana");
    expect(recent[2]?.kind).toBe("ticket");
    expect(recent[3]?.kind).toBe("acta");
    expect(recent[4]?.kind).toBe("invoice");

    // Búsqueda global multi-origen (cliente + código + proveedor)
    expect((await service.searchUnifiedAll("Marta")).length).toBe(4);
    expect((await service.searchUnifiedAll("FAC-2026-001")).length).toBe(1);
    expect((await service.searchUnifiedAll("Ferreteria Norte")).length).toBe(1);
    expect((await service.searchUnifiedAll("Leroy")).length).toBe(1);

    // Filtros por origen dentro de Presupuestos
    const preAll = await service.listUnifiedByCategory("presupuestos", { sourceFilter: "all" });
    expect(preAll.totalAll).toBe(2);
    expect(preAll.totalGenerated).toBe(1);
    expect(preAll.totalArchived).toBe(1);
    expect(preAll.items.length).toBe(2);

    const preGen = await service.listUnifiedByCategory("presupuestos", {
      sourceFilter: "generated",
    });
    expect(preGen.items.length).toBe(1);
    expect(preGen.items[0]?.kind).toBe("quote");

    const preArch = await service.listUnifiedByCategory("presupuestos", {
      sourceFilter: "archived",
    });
    expect(preArch.items.length).toBe(1);
    expect(preArch.items[0]?.kind).toBe("archived");

    // Filtro por estado de generado excluye archivados
    const preDraft = await service.listUnifiedByCategory("presupuestos", {
      sourceFilter: "all",
      quoteStatus: "borrador",
    });
    expect(preDraft.items.length).toBe(1);
    expect(preDraft.items[0]?.kind).toBe("quote");

    const preAccepted = await service.listUnifiedByCategory("presupuestos", {
      sourceFilter: "all",
      quoteStatus: "aceptado",
    });
    expect(preAccepted.items.length).toBe(0);

    // Filtros por estado en Facturas y Actas
    const invPaid = await service.listUnifiedByCategory("facturas", {
      invoiceStatus: "pagado",
    });
    expect(invPaid.items.length).toBe(0);
    const invPending = await service.listUnifiedByCategory("facturas", {
      invoiceStatus: "pendiente_cobro",
    });
    expect(invPending.items.length).toBe(1);

    const actaDraft = await service.listUnifiedByCategory("actas_tecnicas", {
      actaStatus: "borrador",
    });
    expect(actaDraft.items.length).toBe(1);
    const actaSigned = await service.listUnifiedByCategory("actas_tecnicas", {
      actaStatus: "firmada",
    });
    expect(actaSigned.items.length).toBe(0);

    // Categoría de solo archivado (Albaranes)
    const albRes = await service.listUnifiedByCategory("albaranes", { sourceFilter: "all" });
    expect(albRes.totalGenerated).toBe(0);
    expect(albRes.totalArchived).toBe(1);
    expect(albRes.items.length).toBe(1);
  });
});
