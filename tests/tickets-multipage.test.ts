import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraphRunner } from "../src/agent/graphRunner";
import { LocalInferenceAdapterImpl } from "../src/agent/inference/localInferenceAdapter";
import { BackupService } from "../src/core/backup/backupService";
import { ResetService } from "../src/core/backup/resetService";
import { NodeBetterSqliteExecutor } from "../src/core/db/nodeSqliteExecutor";
import { getTicketAllImageUris, TicketsRepository } from "../src/core/db/repositories/ticketsRepo";
import { TracesRepository } from "../src/core/db/repositories/tracesRepo";
import { initializeSchema } from "../src/core/db/sqliteExecutor";
import { MemoryFileBridge } from "../src/core/files/memoryFileBridge";
import { MemoryCoordinatorNoop } from "../src/core/memory/memoryCoordinator";
import type { OcrPort } from "../src/core/ports/mediaPorts";
import { MockFreezerPort, MockOcrPort, MockPdfPort } from "./mocks/ports";

describe("Tickets multipágina: migración, OCR batch, commit/rollback, delete y backup", () => {
  let executor: NodeBetterSqliteExecutor;
  let fileBridge: MemoryFileBridge;
  let ticketsRepo: TicketsRepository;
  let backupService: BackupService;
  let resetService: ResetService;

  beforeEach(async () => {
    executor = new NodeBetterSqliteExecutor(":memory:");
    await initializeSchema(executor);
    fileBridge = new MemoryFileBridge();
    ticketsRepo = new TicketsRepository(executor);
    backupService = new BackupService(executor);
    resetService = new ResetService(executor);
  });

  afterEach(async () => {
    await executor.close();
  });

  it("migra expense_tickets legacy de forma idempotente añadiendo attachment_pages_json y capture_source", async () => {
    const legacyExec = new NodeBetterSqliteExecutor(":memory:");
    try {
      await legacyExec.run(`
        CREATE TABLE expense_tickets (
          id TEXT PRIMARY KEY,
          job_id TEXT,
          supplier_name TEXT NOT NULL DEFAULT 'Proveedor sin identificar',
          supplier_nif TEXT NOT NULL DEFAULT '',
          issue_date_iso TEXT NOT NULL,
          quarter TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'materiales',
          vat_rate_label TEXT NOT NULL DEFAULT '21',
          base_cents INTEGER NOT NULL,
          vat_cents INTEGER NOT NULL,
          total_cents INTEGER NOT NULL,
          ocr_confidence REAL NOT NULL DEFAULT 0,
          image_uri TEXT,
          created_at_ms INTEGER NOT NULL,
          updated_at_ms INTEGER NOT NULL
        );
      `);
      await legacyExec.run(
        `INSERT INTO expense_tickets (
          id, job_id, supplier_name, supplier_nif, issue_date_iso, quarter,
          category, vat_rate_label, base_cents, vat_cents, total_cents,
          ocr_confidence, image_uri, created_at_ms, updated_at_ms
        ) VALUES ('tkt_legacy', NULL, 'Ferretería Antigua', '', '2026-10-05', '2026-T4',
          'materiales', '21', 10000, 2100, 12100, 90, 'mem://tickets/legacy.jpg', 1000, 1000)`
      );

      // Ejecutar dos veces para comprobar idempotencia
      await initializeSchema(legacyExec);
      await initializeSchema(legacyExec);

      const cols = await legacyExec.query<{ name: string }>(`PRAGMA table_info(expense_tickets)`);
      expect(cols.some((c) => c.name === "attachment_pages_json")).toBe(true);
      expect(cols.some((c) => c.name === "capture_source")).toBe(true);

      const legacyRepo = new TicketsRepository(legacyExec);
      const row = await legacyRepo.getById("tkt_legacy");
      expect(row?.attachment_pages_json).toBe("[]");
      expect(row?.capture_source).toBe("camera");
      expect(getTicketAllImageUris(row!)).toEqual(["mem://tickets/legacy.jpg"]);
    } finally {
      await legacyExec.close();
    }
  });

  it("getTicketAllImageUris combina image_uri y attachment_pages_json sin duplicados ni vacíos", () => {
    expect(
      getTicketAllImageUris({
        image_uri: "mem://tickets/p1.jpg",
        attachment_pages_json: JSON.stringify([
          "mem://tickets/p1.jpg",
          "",
          "  ",
          "mem://tickets/p2.jpg",
          "mem://tickets/p2.jpg",
          "mem://tickets/p3.jpg",
        ]),
      })
    ).toEqual([
      "mem://tickets/p1.jpg",
      "mem://tickets/p2.jpg",
      "mem://tickets/p3.jpg",
    ]);

    expect(
      getTicketAllImageUris({
        image_uri: "mem://tickets/cover.jpg",
        attachment_pages_json: "json-corrupto{",
      })
    ).toEqual(["mem://tickets/cover.jpg"]);

    expect(
      getTicketAllImageUris({
        image_uri: "mem://tickets/cover.jpg",
        attachment_pages_json: JSON.stringify(["mem://tickets/p2.jpg"]),
      })
    ).toEqual(["mem://tickets/cover.jpg", "mem://tickets/p2.jpg"]);
  });

  it("OCR multipágina combina proveedor de pág. 1 e importes de pág. 2 con extractRawTextBatch", async () => {
    await resetService.restoreDemoData(new MockFreezerPort());

    const extractTicketTextSpy = vi.fn<OcrPort["extractTicketText"]>();
    const extractRawTextBatchSpy = vi.fn<OcrPort["extractRawTextBatch"]>(async () => [
      {
        rawText: "SUMINISTROS MULTIPAGINA SL\nNIF B85296341\nFECHA 18/11/2026",
        confidence: 88,
      },
      {
        rawText: "DETALLE MATERIAL\nBASE 200,00 EUR\nIVA 21%: 42,00 EUR\nTOTAL 242,00 EUR",
        confidence: 94,
      },
    ]);

    const runner = new GraphRunner(
      {
        executor,
        fileBridge,
        memoryCoordinator: new MemoryCoordinatorNoop(),
        inference: new LocalInferenceAdapterImpl(),
        ocrPort: {
          extractTicketText: extractTicketTextSpy,
          extractRawTextBatch: extractRawTextBatchSpy,
        },
        pdfPort: new MockPdfPort(),
        traceRecorder: new TracesRepository(executor),
      },
      "memory"
    );

    const p1 = await fileBridge.saveTempMedia(new Uint8Array([1, 2, 3]), "jpg");
    const p2 = await fileBridge.saveTempMedia(new Uint8Array([4, 5, 6]), "png");

    const thr = await runner.createThread({ title: "OCR Multipágina", active_job_id: "job_02" });
    const turn = await runner.runTurn(thr.thread_id, {
      client_turn_id: "t_ocr_multi_1",
      text: "",
      action_type: "scan_ticket",
      raw_media_uris: [p1, p2],
      capture_source: "document_scanner",
      media_kind: "ticket_photo",
    });

    expect(extractTicketTextSpy).not.toHaveBeenCalled();
    expect(extractRawTextBatchSpy).toHaveBeenCalledTimes(1);
    expect(extractRawTextBatchSpy.mock.calls[0]?.[0]).toHaveLength(2);

    expect(turn.checkpoint_status).toBe("interrupted");
    expect(turn.active_interrupt?.gate_id).toBe("gate_2_ticket");
    if (turn.active_interrupt?.gate_id !== "gate_2_ticket") throw new Error("Expected gate_2_ticket");

    const draft = turn.active_interrupt.proposed_payload;
    expect(draft.supplier_name).toBe("SUMINISTROS MULTIPAGINA SL");
    expect(draft.supplier_nif).toBe("B85296341");
    expect(draft.issue_date_iso).toBe("2026-11-18");
    expect(draft.base_cents).toBe(20000);
    expect(draft.vat_cents).toBe(4200);
    expect(draft.total_cents).toBe(24200);
    expect(draft.vat_rate).toBe(21);
    expect(draft.ocr_confidence).toBe(91);
    expect(draft.media_uri).toBe(p1);
    expect(draft.media_uris).toEqual([p1, p2]);
    expect(draft.capture_source).toBe("document_scanner");
  });

  it("commit atómico de 3 páginas, rollback si falla SQLite, limpieza en reject y delete físico de las 3 páginas", async () => {
    await resetService.restoreDemoData(new MockFreezerPort());
    const mockOcr = new MockOcrPort();
    const runner = new GraphRunner(
      {
        executor,
        fileBridge,
        memoryCoordinator: new MemoryCoordinatorNoop(),
        inference: new LocalInferenceAdapterImpl(),
        ocrPort: mockOcr,
        pdfPort: new MockPdfPort(),
        traceRecorder: new TracesRepository(executor),
      },
      "memory"
    );

    // 1. Reject limpia las 3 páginas temporales
    const r1 = await fileBridge.saveTempMedia(new Uint8Array([10]), "jpg");
    const r2 = await fileBridge.saveTempMedia(new Uint8Array([20]), "jpg");
    const r3 = await fileBridge.saveTempMedia(new Uint8Array([30]), "jpg");

    const thrReject = await runner.createThread({ title: "Reject 3 págs" });
    await runner.runTurn(thrReject.thread_id, {
      client_turn_id: "t_rej_3p",
      text: "",
      action_type: "scan_ticket",
      raw_media_uris: [r1, r2, r3],
      capture_source: "document_scanner",
    });
    const rejRes = await runner.resumeGate(thrReject.thread_id, {
      gate_id: "gate_2_ticket",
      action: "reject",
      rejection_reason: "Borroso",
      client_validated_at_ms: Date.now(),
    });
    expect(rejRes.checkpoint_status).toBe("idle");
    expect(fileBridge.has(r1)).toBe(false);
    expect(fileBridge.has(r2)).toBe(false);
    expect(fileBridge.has(r3)).toBe(false);

    // 2. Rollback SQLite (obra inexistente) revierte los 3 ficheros de tickets/ a tmp/
    const rb1 = await fileBridge.saveTempMedia(new Uint8Array([11]), "jpg");
    const rb2 = await fileBridge.saveTempMedia(new Uint8Array([22]), "jpg");
    const rb3 = await fileBridge.saveTempMedia(new Uint8Array([33]), "jpg");

    const thrRollback = await runner.createThread({ title: "Rollback 3 págs" });
    const turnRollback = await runner.runTurn(thrRollback.thread_id, {
      client_turn_id: "t_rb_3p",
      text: "",
      action_type: "scan_ticket",
      raw_media_uris: [rb1, rb2, rb3],
      capture_source: "document_scanner",
    });
    if (turnRollback.active_interrupt?.gate_id !== "gate_2_ticket") {
      throw new Error("Expected gate_2_ticket");
    }

    const rollbackRes = await runner.resumeGate(thrRollback.thread_id, {
      gate_id: "gate_2_ticket",
      action: "edit",
      edited_payload: {
        ...turnRollback.active_interrupt.proposed_payload,
        supplier_name: "Obramat Rollback",
        base_cents: 10000,
        vat_cents: 2100,
        total_cents: 12100,
        job_id: "job_no_existe",
      },
      client_validated_at_ms: Date.now(),
    });
    expect(rollbackRes.error_code).toBe("INVALID_STATE_TRANSITION");
    // Los 3 temporales deben haberse restaurado en tmp/
    expect(fileBridge.has(rb1)).toBe(true);
    expect(fileBridge.has(rb2)).toBe(true);
    expect(fileBridge.has(rb3)).toBe(true);

    // 3. Approve de 3 páginas guarda image_uri, attachment_pages_json y capture_source, y delete() borra las 3
    const c1 = await fileBridge.saveTempMedia(new Uint8Array([101]), "jpg");
    const c2 = await fileBridge.saveTempMedia(new Uint8Array([102]), "jpg");
    const c3 = await fileBridge.saveTempMedia(new Uint8Array([103]), "png");

    const thrOk = await runner.createThread({ title: "Approve 3 págs", active_job_id: "job_02" });
    const turnOk = await runner.runTurn(thrOk.thread_id, {
      client_turn_id: "t_ok_3p",
      text: "",
      action_type: "scan_ticket",
      raw_media_uris: [c1, c2, c3],
      capture_source: "document_scanner",
    });
    if (turnOk.active_interrupt?.gate_id !== "gate_2_ticket") {
      throw new Error("Expected gate_2_ticket");
    }

    const okRes = await runner.resumeGate(thrOk.thread_id, {
      gate_id: "gate_2_ticket",
      action: "edit",
      edited_payload: {
        ...turnOk.active_interrupt.proposed_payload,
        supplier_name: "Almacenes Tres Páginas",
        base_cents: 10000,
        vat_cents: 2100,
        total_cents: 12100,
        vat_rate: 21,
      },
      client_validated_at_ms: Date.now(),
    });
    expect(okRes.checkpoint_status).toBe("idle");
    expect(okRes.error_code).toBeNull();
    expect(fileBridge.has(c1)).toBe(false);
    expect(fileBridge.has(c2)).toBe(false);
    expect(fileBridge.has(c3)).toBe(false);

    const allTickets = await ticketsRepo.listAll();
    const saved = allTickets.find((t) => t.supplier_name === "Almacenes Tres Páginas");
    expect(saved).toBeDefined();
    expect(saved?.capture_source).toBe("document_scanner");

    const savedUris = getTicketAllImageUris(saved!);
    expect(savedUris).toHaveLength(3);
    expect(saved?.image_uri).toBe(savedUris[0]);
    expect(JSON.parse(saved!.attachment_pages_json!)).toEqual(savedUris);
    for (const uri of savedUris) {
      expect(fileBridge.has(uri)).toBe(true);
    }

    await ticketsRepo.delete(saved!.id, fileBridge);
    expect(await ticketsRepo.getById(saved!.id)).toBeNull();
    for (const uri of savedUris) {
      expect(fileBridge.has(uri)).toBe(false);
    }
  });

  it("BackupService exporta e importa tickets multipágina y mantiene retrocompatibilidad con backups legacy", async () => {
    await resetService.restoreDemoData(new MockFreezerPort());

    await executor.run(
      `INSERT INTO expense_tickets (
        id, job_id, supplier_name, supplier_nif, issue_date_iso, quarter,
        category, vat_rate_label, base_cents, vat_cents, total_cents,
        ocr_confidence, image_uri, attachment_pages_json, capture_source,
        created_at_ms, updated_at_ms
      ) VALUES (
        'tkt_multi_bk', 'job_02', 'Proveedor Backup Multi', 'B85296341', '2026-11-19', '2026-T4',
        'materiales', '21', 5000, 1050, 6050,
        93, 'mem://tickets/m1.jpg', '["mem://tickets/m1.jpg","mem://tickets/m2.jpg"]', 'document_scanner',
        1700000000000, 1700000000000
      )`
    );

    const exported = await backupService.exportBackupJson();
    expect(exported.encrypted).toBe(false);
    if (exported.encrypted) throw new Error("Expected unencrypted backup");

    const exportedMulti = exported.payload.expense_tickets.find((t) => t.id === "tkt_multi_bk");
    expect(exportedMulti?.attachment_pages_json).toBe(
      '["mem://tickets/m1.jpg","mem://tickets/m2.jpg"]'
    );
    expect(exportedMulti?.capture_source).toBe("document_scanner");

    await resetService.startFromScratch();
    await backupService.importBackupJson(exported);

    const restoredMulti = await ticketsRepo.getById("tkt_multi_bk");
    expect(restoredMulti?.capture_source).toBe("document_scanner");
    expect(getTicketAllImageUris(restoredMulti!)).toEqual([
      "mem://tickets/m1.jpg",
      "mem://tickets/m2.jpg",
    ]);

    // Simular backup legacy sin attachment_pages_json ni capture_source en expense_tickets
    const legacyPayload = structuredClone(exported);
    legacyPayload.payload.expense_tickets = legacyPayload.payload.expense_tickets.map((t) => {
      const { attachment_pages_json: _a, capture_source: _c, ...rest } = t;
      return rest;
    });

    await resetService.startFromScratch();
    await backupService.importBackupJson(legacyPayload);

    const restoredLegacy = await ticketsRepo.getById("tkt_multi_bk");
    expect(restoredLegacy?.attachment_pages_json).toBe("[]");
    expect(restoredLegacy?.capture_source).toBe("camera");
  });
});
