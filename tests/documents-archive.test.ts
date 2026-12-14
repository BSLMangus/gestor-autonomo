import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupService } from "../src/core/backup/backupService";
import { ResetService } from "../src/core/backup/resetService";
import { PendingCameraContextSchema } from "../src/core/contracts/schemas";
import { NodeBetterSqliteExecutor } from "../src/core/db/nodeSqliteExecutor";
import { ClientsRepository } from "../src/core/db/repositories/clientsRepo";
import { DocumentosRepository } from "../src/core/db/repositories/documentosRepo";
import { JobsRepository } from "../src/core/db/repositories/jobsRepo";
import { initializeSchema } from "../src/core/db/sqliteExecutor";
import { MemoryFileBridge } from "../src/core/files/memoryFileBridge";
import { buildDefaultDocumentTitle } from "../src/features/documents/documentCategories";
import { DocumentStorageService } from "../src/features/documents/documentStorageService";
import { MockFreezerPort } from "./mocks/ports";

describe("Documentos Archive, SQLite Migration, Atomic Storage & Backup Safety", () => {
  let executor: NodeBetterSqliteExecutor;
  let fileBridge: MemoryFileBridge;
  let repo: DocumentosRepository;
  let storage: DocumentStorageService;

  beforeEach(async () => {
    executor = new NodeBetterSqliteExecutor(":memory:");
    await initializeSchema(executor);
    fileBridge = new MemoryFileBridge();
    repo = new DocumentosRepository(executor);
    storage = new DocumentStorageService(executor, fileBridge);
  });

  afterEach(async () => {
    await executor.close();
  });

  it("crea la tabla documentos, sus índices y aplica CHECK de categoría", async () => {
    const indexes = await executor.query<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'documentos'`
    );
    const indexNames = indexes.map((r) => r.name);
    expect(indexNames).toContain("idx_documentos_categoria");
    expect(indexNames).toContain("idx_documentos_created_at");

    await expect(
      executor.run(
        `INSERT INTO documentos (
          id, titulo, categoria, file_path, mime_type, fecha_documento, created_at, updated_at
        ) VALUES ('bad1', 'Test', 'invalida', 'documentos/invalida/bad1.jpg', 'image/jpeg', '2026-12-14', '2026-12-14T10:00:00Z', '2026-12-14T10:00:00Z')`
      )
    ).rejects.toThrow(/SQLITE_QUERY_ERROR/);
  });

  it("genera títulos por defecto en español con fecha corta", () => {
    expect(buildDefaultDocumentTitle("albaranes", "2026-12-14")).toBe("Albarán - 14 dic 2026");
    expect(buildDefaultDocumentTitle("actas_tecnicas", "2026-01-05")).toBe(
      "Acta técnica - 5 ene 2026"
    );
  });

  it("guarda documento simple y PDF atómicamente en Directory.Data y limpia temporales", async () => {
    const tmpImg = await fileBridge.writeTempFile(new Uint8Array([1, 2, 3, 4]), "jpg");
    const tmpPdf = await fileBridge.writeTempFile(new Uint8Array([37, 80, 68, 70]), "pdf");

    const savedImg = await storage.saveScannedDocument({
      tempUris: [tmpImg],
      mimeType: "image/jpeg",
      titulo: "Albarán Leroy",
      categoria: "albaranes",
      fecha_documento: "2026-12-14",
    });

    expect(savedImg.file_path).toMatch(/^documentos\/albaranes\/doc_[a-f0-9]+\.jpg$/);
    expect(savedImg.pages_json).toBeNull();
    expect(fileBridge.has(tmpImg)).toBe(false);
    expect(fileBridge.has(`mem://${savedImg.file_path}`)).toBe(true);

    const savedPdf = await storage.saveScannedDocument({
      tempUris: [tmpPdf],
      mimeType: "application/pdf",
      titulo: "Factura Eléctrica",
      categoria: "facturas",
      fecha_documento: "2026-12-14",
    });

    expect(savedPdf.file_path).toMatch(/^documentos\/facturas\/doc_[a-f0-9]+\.pdf$/);
    expect(savedPdf.mime_type).toBe("application/pdf");
    expect(fileBridge.has(tmpPdf)).toBe(false);
    expect(fileBridge.has(`mem://${savedPdf.file_path}`)).toBe(true);
  });

  it("guarda documento multipágina en carpeta propia con pages_json", async () => {
    const p1 = await fileBridge.writeTempFile(new Uint8Array([10, 11]), "jpg");
    const p2 = await fileBridge.writeTempFile(new Uint8Array([20, 21]), "jpg");

    const saved = await storage.saveScannedDocument({
      tempUris: [p1, p2],
      mimeType: "image/jpeg",
      titulo: "Presupuesto Reforma Cocina",
      categoria: "presupuestos",
      fecha_documento: "2026-12-14",
    });

    expect(saved.file_path).toBe(`documentos/presupuestos/${saved.id}/page_1.jpg`);
    expect(saved.pages_json).toBe(
      JSON.stringify([
        `documentos/presupuestos/${saved.id}/page_1.jpg`,
        `documentos/presupuestos/${saved.id}/page_2.jpg`,
      ])
    );
    expect(fileBridge.has(`mem://documentos/presupuestos/${saved.id}/page_1.jpg`)).toBe(true);
    expect(fileBridge.has(`mem://documentos/presupuestos/${saved.id}/page_2.jpg`)).toBe(true);
    expect(fileBridge.has(p1)).toBe(false);
    expect(fileBridge.has(p2)).toBe(false);
  });

  it("no inserta en SQLite si falla escritura en disco y revierte archivos si falla SQLite", async () => {
    const tmpA = await fileBridge.writeTempFile(new Uint8Array([1, 2]), "jpg");
    const saveSpy = vi
      .spyOn(fileBridge, "saveDocumentFile")
      .mockRejectedValueOnce(new Error("STORAGE_QUOTA_EXCEEDED: Disco lleno"));

    await expect(
      storage.saveScannedDocument({
        tempUris: [tmpA],
        mimeType: "image/jpeg",
        titulo: "Fallo disco",
        categoria: "tickets",
        fecha_documento: "2026-12-14",
      })
    ).rejects.toThrow(/STORAGE_QUOTA_EXCEEDED/);

    expect(await repo.getTotalCount()).toBe(0);
    expect(fileBridge.has(tmpA)).toBe(true);
    saveSpy.mockRestore();

    // Fallo en SQLite tras escribir páginas en disco -> rollback físico
    const p1 = await fileBridge.writeTempFile(new Uint8Array([5, 6]), "jpg");
    const p2 = await fileBridge.writeTempFile(new Uint8Array([7, 8]), "jpg");
    const createSpy = vi
      .spyOn(DocumentosRepository.prototype, "create")
      .mockRejectedValueOnce(new Error("SQLITE_QUERY_ERROR: Constraint simulated"));

    await expect(
      storage.saveScannedDocument({
        tempUris: [p1, p2],
        mimeType: "image/jpeg",
        titulo: "Fallo SQLite",
        categoria: "otros",
        fecha_documento: "2026-12-14",
      })
    ).rejects.toThrow(/Constraint simulated/);

    createSpy.mockRestore();
    expect(await repo.getTotalCount()).toBe(0);
    expect(fileBridge.has(p1)).toBe(true);
    expect(fileBridge.has(p2)).toBe(true);
    // No queda ningún archivo en mem://documentos/otros/
    const leaked = await fileBridge.resolveDocumentDisplayUrl("documentos/otros/");
    expect(leaked).toBeNull();
  });

  it("mueve documento multipágina entre subcarpetas con rollback y borra sin huérfanos", async () => {
    const p1 = await fileBridge.writeTempFile(new Uint8Array([1, 2]), "jpg");
    const p2 = await fileBridge.writeTempFile(new Uint8Array([3, 4]), "jpg");
    const saved = await storage.saveScannedDocument({
      tempUris: [p1, p2],
      mimeType: "image/jpeg",
      titulo: "Boletín Eléctrico",
      categoria: "otros",
      fecha_documento: "2026-12-14",
    });

    // Añadir miniatura sintética para comprobar movimiento y borrado completo
    const thumbPath = `documentos/otros/${saved.id}_thumb.jpg`;
    await fileBridge.writeDocumentBytes(new Uint8Array([9, 9]), thumbPath);
    const withThumb = await repo.update(saved.id, {
      thumbnail_path: thumbPath,
      updated_at: new Date().toISOString(),
    });

    // Simular fallo de SQLite durante movimiento -> archivos originales intactos, copias borradas
    const updateSpy = vi
      .spyOn(DocumentosRepository.prototype, "update")
      .mockRejectedValueOnce(new Error("SQLITE_QUERY_ERROR: Update fail"));

    await expect(
      storage.updateAndMoveDocument(withThumb, {
        titulo: "Boletín Eléctrico Movido",
        categoria: "actas_tecnicas",
        fecha_documento: "2026-12-14",
        cliente_id: null,
        obra_id: null,
        notas: "Actualizado",
      })
    ).rejects.toThrow(/Update fail/);

    updateSpy.mockRestore();
    expect(fileBridge.has(`mem://documentos/otros/${saved.id}/page_1.jpg`)).toBe(true);
    expect(fileBridge.has(`mem://documentos/actas_tecnicas/${saved.id}/page_1.jpg`)).toBe(false);

    // Movimiento real exitoso
    const moved = await storage.updateAndMoveDocument(withThumb, {
      titulo: "Boletín Eléctrico Movido",
      categoria: "actas_tecnicas",
      fecha_documento: "2026-12-14",
      cliente_id: null,
      obra_id: null,
      notas: "En actas",
    });

    expect(moved.categoria).toBe("actas_tecnicas");
    expect(moved.file_path).toBe(`documentos/actas_tecnicas/${saved.id}/page_1.jpg`);
    expect(moved.thumbnail_path).toBe(`documentos/actas_tecnicas/${saved.id}_thumb.jpg`);
    expect(fileBridge.has(`mem://documentos/actas_tecnicas/${saved.id}/page_1.jpg`)).toBe(true);
    expect(fileBridge.has(`mem://documentos/actas_tecnicas/${saved.id}/page_2.jpg`)).toBe(true);
    expect(fileBridge.has(`mem://documentos/actas_tecnicas/${saved.id}_thumb.jpg`)).toBe(true);
    expect(fileBridge.has(`mem://documentos/otros/${saved.id}/page_1.jpg`)).toBe(false);
    expect(fileBridge.has(`mem://documentos/otros/${saved.id}_thumb.jpg`)).toBe(false);

    // Copia a caché al compartir + purga de share_cache antiguos
    const shareUri = await fileBridge.copyDocumentToShareCache(moved.file_path, "Boletin.jpg");
    expect(shareUri.startsWith("mem://share_cache/")).toBe(true);
    expect(fileBridge.has(shareUri)).toBe(true);
    const purged = await fileBridge.sweepOrphanTempFiles(new Set(), 0);
    expect(purged).toBeGreaterThanOrEqual(1);
    expect(fileBridge.has(shareUri)).toBe(false);

    // Eliminación total sin dejar archivos huérfanos
    await storage.deleteDocument(moved);
    expect(await repo.getById(moved.id)).toBeNull();
    expect(fileBridge.has(`mem://documentos/actas_tecnicas/${saved.id}/page_1.jpg`)).toBe(false);
    expect(fileBridge.has(`mem://documentos/actas_tecnicas/${saved.id}/page_2.jpg`)).toBe(false);
    expect(fileBridge.has(`mem://documentos/actas_tecnicas/${saved.id}_thumb.jpg`)).toBe(false);
  });

  it("busca por título, categoría, fecha, cliente y obra vinculados y cuenta por subcarpeta", async () => {
    const client = await new ClientsRepository(executor).create({
      name: "Carlos Martínez",
      nif: "",
      fiscal_address: "",
      phone: "",
      email: "",
      notes: "",
    });
    const job = await new JobsRepository(executor).createDirectJob({
      title: "Reforma Baño Norte",
      client_id: client.id,
    });

    const tmp1 = await fileBridge.writeTempFile(new Uint8Array([1]), "jpg");
    const tmp2 = await fileBridge.writeTempFile(new Uint8Array([2]), "jpg");

    await storage.saveScannedDocument({
      tempUris: [tmp1],
      mimeType: "image/jpeg",
      titulo: "Albarán azulejos",
      categoria: "albaranes",
      fecha_documento: "2026-12-10",
      cliente_id: client.id,
      obra_id: job.id,
    });
    await storage.saveScannedDocument({
      tempUris: [tmp2],
      mimeType: "image/jpeg",
      titulo: "Gasoil furgoneta",
      categoria: "tickets",
      fecha_documento: "2026-12-14",
    });

    const counts = await repo.getCountsByCategory();
    expect(counts.albaranes).toBe(1);
    expect(counts.tickets).toBe(1);
    expect(counts.facturas).toBe(0);

    expect((await repo.searchAll("Carlos")).length).toBe(1);
    expect((await repo.searchAll("Reforma Baño")).length).toBe(1);
    expect((await repo.searchAll("tickets y gastos")).length).toBe(1);
    expect((await repo.searchAll("2026-12-10")).length).toBe(1);
    expect((await repo.listRecent(5)).length).toBe(2);
  });

  it("valida PendingCameraContext con document_archive y preserva documentos al importar backup", async () => {
    const parsedCtx = PendingCameraContextSchema.parse({
      source: "document_archive",
      engine: "document_scanner",
      thread_id: null,
      active_job_id: null,
      preselected_category: "facturas",
      append_temp_uris: ["file:///cache/obralocal_tmp/tmp_1.jpg"],
      return_route_hash: "#/documentos/facturas",
      started_at_ms: Date.now(),
    });
    expect(parsedCtx.source).toBe("document_archive");
    expect(parsedCtx.preselected_category).toBe("facturas");

    const client = await new ClientsRepository(executor).create({
      name: "Cliente Pre-Backup",
      nif: "",
      fiscal_address: "",
      phone: "",
      email: "",
      notes: "",
    });
    const tmp = await fileBridge.writeTempFile(new Uint8Array([1, 2]), "jpg");
    const doc = await storage.saveScannedDocument({
      tempUris: [tmp],
      mimeType: "image/jpeg",
      titulo: "Factura conservada",
      categoria: "facturas",
      fecha_documento: "2026-12-14",
      cliente_id: client.id,
    });

    const backupService = new BackupService(executor);
    const resetService = new ResetService(executor);
    const emptyBackup = await backupService.exportBackupJson();
    // Simular backup sin ese cliente para verificar que se conservan los documentos pero se limpia cliente_id huérfano
    if (!emptyBackup.encrypted) {
      emptyBackup.payload.clients = [];
      emptyBackup.payload.jobs = [];
      emptyBackup.payload.quotes = [];
      emptyBackup.payload.quote_items = [];
      emptyBackup.payload.invoices = [];
      emptyBackup.payload.actas_puesta_en_marcha = [];
      emptyBackup.payload.expense_tickets = [];
      emptyBackup.payload.site_logs = [];
      emptyBackup.payload.schedule_entries = [];
    }
    await backupService.importBackupJson(emptyBackup);

    const preserved = await repo.getById(doc.id);
    expect(preserved).not.toBeNull();
    expect(preserved?.cliente_id).toBeNull();

    // Reset completo sí purga documentos
    await resetService.restoreDemoData(new MockFreezerPort());
    expect(await repo.getTotalCount()).toBe(0);
  });
});
