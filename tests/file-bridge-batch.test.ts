import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PendingCameraContextSchema,
  PendingCameraRestoreSchema,
} from "../src/core/contracts/schemas";
import type { PendingCameraContext, RestoredCaptureEvent } from "../src/core/contracts/types";
import { MemoryFileBridge } from "../src/core/files/memoryFileBridge";

const { mockFilesystem, mockCapacitor } = vi.hoisted(() => ({
  mockFilesystem: {
    mkdir: vi.fn(async () => undefined),
    stat: vi.fn(async () => ({
      name: "tmp.jpg",
      type: "file" as const,
      size: 4,
      mtime: Date.now(),
      uri: "file:///cache/obralocal_tmp/tmp.jpg",
    })),
    copy: vi.fn(async (opts: { from: string; to: string; toDirectory?: string }) => ({
      uri: `file:///${(opts.toDirectory ?? "DATA").toLowerCase()}/${opts.to}`,
    })),
    writeFile: vi.fn(async (opts: { path: string; directory?: string }) => ({
      uri: opts.directory
        ? `file:///${opts.directory.toLowerCase()}/${opts.path}`
        : opts.path,
    })),
    readFile: vi.fn(async () => ({ data: "AQID" })),
    deleteFile: vi.fn(async () => undefined),
    readdir: vi.fn(async () => ({ files: [] })),
  },
  mockCapacitor: {
    convertFileSrc: vi.fn((uri: string) => `https://localhost/_capacitor_file_/${encodeURIComponent(uri)}`),
    isNativePlatform: vi.fn(() => true),
  },
}));

vi.mock("@capacitor/filesystem", () => ({
  Directory: {
    Cache: "CACHE",
    Data: "DATA",
  },
  Filesystem: mockFilesystem,
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: mockCapacitor,
}));

import { NativeFileBridge } from "../src/core/files/nativeFileBridge";

describe("Contratos PendingCameraContext / RestoredCaptureEvent", () => {
  it("mantiene retrocompatibilidad sin engine y acepta nuevas fuentes multipágina", () => {
    const legacyCtx: PendingCameraContext = PendingCameraContextSchema.parse({
      source: "scan_ticket",
      thread_id: "thr_1",
      active_job_id: null,
      started_at_ms: 1700000000000,
    });
    expect(legacyCtx.engine).toBeUndefined();
    expect(legacyCtx.return_route_hash).toBeUndefined();

    const scannerCtx = PendingCameraContextSchema.parse({
      source: "fiscal_scan_ticket",
      engine: "document_scanner",
      thread_id: null,
      active_job_id: "job_9",
      return_route_hash: "#/fiscal",
      started_at_ms: 1700000000100,
    });
    expect(scannerCtx.engine).toBe("document_scanner");
    expect(scannerCtx.return_route_hash).toBe("#/fiscal");

    for (const source of [
      "pricing_import",
      "onboarding_import",
      "quote_attachment",
    ] as const) {
      expect(
        PendingCameraContextSchema.parse({
          source,
          thread_id: null,
          active_job_id: null,
          started_at_ms: 1,
        }).source
      ).toBe(source);
    }

    const restored = PendingCameraRestoreSchema.parse({
      media_uri: "file:///cache/obralocal_tmp/p1.jpg",
      media_uris: [
        "file:///cache/obralocal_tmp/p1.jpg",
        "file:///cache/obralocal_tmp/p2.jpg",
      ],
      pdf_uri: "file:///cache/obralocal_tmp/doc.pdf",
      engine: "document_scanner",
      context: scannerCtx,
    });
    expect(restored.media_uris).toHaveLength(2);
    expect(restored.pdf_uri).toContain(".pdf");

    const event: RestoredCaptureEvent = {
      mediaUri: restored.media_uri,
      mediaUris: restored.media_uris,
      pdfUri: restored.pdf_uri,
      engine: restored.engine,
      context: restored.context,
    };
    expect(event.mediaUris).toHaveLength(2);
  });
});

describe("MemoryFileBridge batch y importExternalTempFile", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("reutiliza temporales en mem://tmp/, importa desde fetch con extensión inferida y commitea .pdf", async () => {
    const bridge = new MemoryFileBridge();
    const existingTemp = await bridge.saveTempMedia(new Uint8Array([1, 2, 3]), "png");

    expect(await bridge.importExternalTempFile(existingTemp)).toBe(existingTemp);

    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([37, 80, 68, 70]).buffer,
    })) as unknown as typeof fetch;

    const importedPdf = await bridge.importExternalTempFile("blob:https://app.local/doc.pdf");
    expect(importedPdf).toMatch(/^mem:\/\/tmp\/.*\.pdf$/);
    expect(bridge.has(importedPdf)).toBe(true);

    const committedPdf = await bridge.commitMedia(importedPdf, "tickets");
    expect(committedPdf).toMatch(/^mem:\/\/tickets\/.*\.pdf$/);
    expect(bridge.has(importedPdf)).toBe(false);
    expect(bridge.has(committedPdf!)).toBe(true);
  });

  it("commitMediaBatch confirma en orden y hace rollback atómico si falla el 2.º archivo", async () => {
    const bridge = new MemoryFileBridge();
    const t1 = await bridge.saveTempMedia(new Uint8Array([1, 2]), "jpg");
    const t2 = await bridge.saveTempMedia(new Uint8Array([3, 4]), "png");

    const committed = await bridge.commitMediaBatch([t1, t2], "sitelogs");
    expect(committed).toHaveLength(2);
    expect(committed[0]).toMatch(/^mem:\/\/sitelogs\/.*\.jpg$/);
    expect(committed[1]).toMatch(/^mem:\/\/sitelogs\/.*\.png$/);
    expect(bridge.has(t1)).toBe(false);
    expect(bridge.has(t2)).toBe(false);

    const goodTemp = await bridge.saveTempMedia(new Uint8Array([9, 8, 7]), "jpg");
    const missingTemp = "mem://tmp/tmp_missing_999.jpg";

    await expect(bridge.commitMediaBatch([goodTemp, missingTemp], "tickets")).rejects.toThrow(
      /No se pudo confirmar/
    );

    // El primer archivo se restaura en temp y no queda huérfano en tickets/
    expect(bridge.has(goodTemp)).toBe(true);
    const restoredFile = await bridge.readAsFile(goodTemp, "page1.jpg", "image/jpeg");
    expect(new Uint8Array(await restoredFile.arrayBuffer())).toEqual(new Uint8Array([9, 8, 7]));
  });

  it("deleteTempMediaBatch y deleteCommittedMediaBatch limpian múltiples URIs e ignoran nulos", async () => {
    const bridge = new MemoryFileBridge();
    const t1 = await bridge.saveTempMedia(new Uint8Array([1]), "jpg");
    const t2 = await bridge.saveTempMedia(new Uint8Array([2]), "jpg");
    const t3 = await bridge.saveTempMedia(new Uint8Array([3]), "jpg");

    const [c1, c2] = await bridge.commitMediaBatch([t1, t2], "actas");
    expect(c1).toBeDefined();
    expect(c2).toBeDefined();
    await bridge.deleteTempMediaBatch([t3, null, undefined]);
    expect(bridge.has(t3)).toBe(false);

    await bridge.deleteCommittedMediaBatch([c1, null, "seed://demo/photo.jpg", c2]);
    expect(bridge.has(c1!)).toBe(false);
    expect(bridge.has(c2!)).toBe(false);
  });
});

describe("NativeFileBridge batch, importExternalTempFile y rollback", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("importExternalTempFile reutiliza URI en obralocal_tmp cuando stat tiene éxito", async () => {
    const bridge = new NativeFileBridge();
    const tempUri = "file:///data/user/0/es.obralocal.app/cache/obralocal_tmp/tmp_1_abc.jpg";

    const result = await bridge.importExternalTempFile(tempUri);
    expect(result).toBe(tempUri);
    expect(mockFilesystem.stat).toHaveBeenCalledWith({ path: tempUri });
    expect(mockFilesystem.copy).not.toHaveBeenCalled();
    expect(mockFilesystem.writeFile).not.toHaveBeenCalled();
  });

  it("importExternalTempFile copia con Filesystem.copy e infiere extensión .pdf / .png / .jpg", async () => {
    const bridge = new NativeFileBridge();
    const externalPdf = "file:///cache/mlkit_doc_123.pdf";

    const result = await bridge.importExternalTempFile(externalPdf);
    expect(result).toMatch(/^file:\/\/\/cache\/obralocal_tmp\/tmp_.*\.pdf$/);
    expect(mockFilesystem.copy).toHaveBeenCalledWith({
      from: externalPdf,
      to: expect.stringMatching(/^obralocal_tmp\/tmp_.*\.pdf$/),
      toDirectory: "CACHE",
    });
    expect(mockFilesystem.writeFile).not.toHaveBeenCalled();
  });

  it("importExternalTempFile hace fallback a fetch(convertFileSrc) + writeFile en content://", async () => {
    const bridge = new NativeFileBridge();
    const contentUri = "content://com.google.android.gms.fileprovider/scans/page_1.png";

    mockFilesystem.copy.mockRejectedValueOnce(new Error("Cannot copy content:// URI"));
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([137, 80, 78, 71]).buffer,
    })) as unknown as typeof fetch;

    const result = await bridge.importExternalTempFile(contentUri);
    expect(mockCapacitor.convertFileSrc).toHaveBeenCalledWith(contentUri);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      `https://localhost/_capacitor_file_/${encodeURIComponent(contentUri)}`
    );
    expect(mockFilesystem.writeFile).toHaveBeenCalledWith({
      path: expect.stringMatching(/^obralocal_tmp\/tmp_.*\.png$/),
      data: "iVBORw==",
      directory: "CACHE",
      recursive: true,
    });
    expect(result).toMatch(/^file:\/\/\/cache\/obralocal_tmp\/tmp_.*\.png$/);
  });

  it("commitMediaBatch confirma en orden y hace rollback atómico al fallar el 2.º archivo", async () => {
    const bridge = new NativeFileBridge();
    const t1 = "file:///cache/obralocal_tmp/tmp_1_a.jpg";
    const t2 = "file:///cache/obralocal_tmp/tmp_2_b.pdf";

    const okBatch = await bridge.commitMediaBatch([t1, t2], "tickets");
    expect(okBatch).toHaveLength(2);
    expect(okBatch[0]).toMatch(/^file:\/\/\/data\/tickets\/.*\.jpg$/);
    expect(okBatch[1]).toMatch(/^file:\/\/\/data\/tickets\/.*\.pdf$/);
    expect(mockFilesystem.deleteFile).toHaveBeenCalledWith({ path: t1 });
    expect(mockFilesystem.deleteFile).toHaveBeenCalledWith({ path: t2 });

    vi.clearAllMocks();

    // El 1.er archivo commitea OK; el 2.º falla tanto en copy como en readFile
    mockFilesystem.copy
      .mockResolvedValueOnce({ uri: "file:///data/tickets/committed_1.jpg" })
      .mockRejectedValueOnce(new Error("copy failed"))
      .mockResolvedValueOnce({ uri: t1 }); // copy de rollbackCommittedMedia
    mockFilesystem.readFile.mockRejectedValueOnce(new Error("readFile failed"));

    await expect(bridge.commitMediaBatch([t1, t2], "tickets")).rejects.toThrow("readFile failed");

    // Se restaura t1 y se borra el archivo ya confirmado
    expect(mockFilesystem.copy).toHaveBeenCalledWith({
      from: "file:///data/tickets/committed_1.jpg",
      to: t1,
    });
    expect(mockFilesystem.deleteFile).toHaveBeenCalledWith({
      path: "file:///data/tickets/committed_1.jpg",
    });
  });

  it("deleteTempMediaBatch y deleteCommittedMediaBatch limpian best-effort todas las URIs válidas", async () => {
    const bridge = new NativeFileBridge();
    mockFilesystem.deleteFile.mockRejectedValueOnce(new Error("ENOENT"));

    await bridge.deleteTempMediaBatch([
      "file:///cache/obralocal_tmp/tmp_1.jpg",
      "file:///data/tickets/not_temp.jpg",
      null,
      undefined,
      "file:///cache/obralocal_tmp/tmp_2.pdf",
    ]);

    expect(mockFilesystem.deleteFile).toHaveBeenCalledTimes(2);
    expect(mockFilesystem.deleteFile).toHaveBeenCalledWith({
      path: "file:///cache/obralocal_tmp/tmp_1.jpg",
    });
    expect(mockFilesystem.deleteFile).toHaveBeenCalledWith({
      path: "file:///cache/obralocal_tmp/tmp_2.pdf",
    });

    vi.clearAllMocks();

    await bridge.deleteCommittedMediaBatch([
      "file:///data/tickets/a.jpg",
      null,
      "seed://demo/x.jpg",
      "file:///data/tickets/b.pdf",
    ]);

    expect(mockFilesystem.deleteFile).toHaveBeenCalledTimes(2);
    expect(mockFilesystem.deleteFile).toHaveBeenCalledWith({ path: "file:///data/tickets/a.jpg" });
    expect(mockFilesystem.deleteFile).toHaveBeenCalledWith({ path: "file:///data/tickets/b.pdf" });
  });
});
