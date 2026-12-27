import { describe, expect, it, vi } from "vitest";
import type { LocalFileBridge, SqliteExecutor } from "../src/core/contracts/types";
import { DocumentStorageService } from "../src/features/documents/documentStorageService";

function makeMockExecutor(): SqliteExecutor {
  return {
    query: vi.fn(async () => []),
    execute: vi.fn(async () => ({ changes: 0 })),
    transaction: vi.fn(async (fn) => fn()),
  } as unknown as SqliteExecutor;
}

function makeMockFileBridge(): LocalFileBridge & {
  writeTempFile: ReturnType<typeof vi.fn>;
  deleteTempMediaBatch: ReturnType<typeof vi.fn>;
} {
  let seq = 0;
  return {
    writeTempFile: vi.fn(async (_bytes: Uint8Array, ext: string) => {
      seq += 1;
      return `mem://tmp/doc_${seq}.${ext}`;
    }),
    deleteTempMediaBatch: vi.fn(async () => undefined),
  } as unknown as LocalFileBridge & {
    writeTempFile: ReturnType<typeof vi.fn>;
    deleteTempMediaBatch: ReturnType<typeof vi.fn>;
  };
}

describe("DocumentStorageService.ingestWebDocumentFiles", () => {
  it("rechaza formatos no soportados (p. ej. .txt) con mensaje claro sin escribir temporales", async () => {
    const fileBridge = makeMockFileBridge();
    const service = new DocumentStorageService(makeMockExecutor(), fileBridge);

    const unsupported = new File(["contenido"], "notas.txt", { type: "text/plain" });
    const res = await service.ingestWebDocumentFiles([unsupported]);

    expect(res.status).toBe("error");
    if (res.status === "error") {
      expect(res.reason).toContain("Formato no compatible");
    }
    expect(fileBridge.writeTempFile).not.toHaveBeenCalled();
  });

  it("acepta un PDF válido y sugiere su nombre sin extensión", async () => {
    const fileBridge = makeMockFileBridge();
    const service = new DocumentStorageService(makeMockExecutor(), fileBridge);

    const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "Factura_2026.pdf", {
      type: "application/pdf",
    });
    const res = await service.ingestWebDocumentFiles([pdf]);

    expect(res.status).toBe("ok");
    if (res.status === "ok") {
      expect(res.mimeType).toBe("application/pdf");
      expect(res.suggestedFileName).toBe("Factura_2026");
      expect(res.tempUris).toEqual(["mem://tmp/doc_1.pdf"]);
    }
    expect(fileBridge.writeTempFile).toHaveBeenCalledTimes(1);
  });

  it("acepta varias imágenes JPG/PNG y rechaza mezclar PDF con imagen", async () => {
    const fileBridge = makeMockFileBridge();
    const service = new DocumentStorageService(makeMockExecutor(), fileBridge);

    const img1 = new File([new Uint8Array([1, 2, 3])], "hoja1.jpg", { type: "image/jpeg" });
    const img2 = new File([new Uint8Array([4, 5, 6])], "hoja2.png", { type: "image/png" });
    const okRes = await service.ingestWebDocumentFiles([img1, img2]);

    expect(okRes.status).toBe("ok");
    if (okRes.status === "ok") {
      expect(okRes.mimeType).toBe("image/jpeg");
      expect(okRes.tempUris).toEqual(["mem://tmp/doc_1.jpg", "mem://tmp/doc_2.png"]);
    }

    const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "doc.pdf", {
      type: "application/pdf",
    });
    const mixedRes = await service.ingestWebDocumentFiles([pdf, img1]);
    expect(mixedRes.status).toBe("error");
  });
});
