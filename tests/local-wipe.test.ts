import { describe, expect, it } from "vitest";
import {
  LOCAL_WIPE_DIRECTORIES,
  wipeAllLocalDeviceFilesAndState,
} from "../src/core/backup/localWipeHelper";
import { CACHE_KEY_PREFIX } from "../src/core/billing/billingCache";
import { MemoryFileBridge } from "../src/core/files/memoryFileBridge";
import { OFFLINE_VOICE_NOTES_STORAGE_KEY } from "../src/features/voice/offlineVoiceQueue";

describe("localWipeHelper — purga completa de archivos y estado local", () => {
  it("incluye los 7 directorios requeridos", () => {
    expect(LOCAL_WIPE_DIRECTORIES).toEqual([
      "documentos",
      "pdfs",
      "tickets",
      "sitelogs",
      "actas",
      "voice_notes",
      "share_cache",
    ]);
  });

  it("elimina todos los archivos de los 7 directorios, temporales y claves de almacenamiento", async () => {
    const fileBridge = new MemoryFileBridge();
    const bytes = new Uint8Array([10, 20, 30, 40]);

    await fileBridge.writeDocumentBytes(bytes, "documentos/doc1.pdf");
    const pdfUri = await fileBridge.savePdf(bytes, "FAC-2026-001.pdf");
    const tmpTicket = await fileBridge.writeTempFile(bytes, "jpg");
    const ticketUri = await fileBridge.commitMedia(tmpTicket, "tickets");
    const tmpLog = await fileBridge.writeTempFile(bytes, "jpg");
    const sitelogUri = await fileBridge.commitMedia(tmpLog, "sitelogs");
    const tmpActa = await fileBridge.writeTempFile(bytes, "jpg");
    const actaUri = await fileBridge.commitMedia(tmpActa, "actas");
    await fileBridge.writeDocumentBytes(bytes, "voice_notes/n1.webm");
    const shareUri = await fileBridge.copyDocumentToShareCache("documentos/doc1.pdf", "export.pdf");
    const orphanTmpUri = await fileBridge.writeTempFile(bytes, "png");

    const store = new Map<string, string>([
      [OFFLINE_VOICE_NOTES_STORAGE_KEY, JSON.stringify([{ id: "vn_1" }])],
      [`${CACHE_KEY_PREFIX}uid_1`, JSON.stringify({ isActive: true, lastSyncedAtMs: Date.now() })],
      ["otra_clave_no_relacionada", "conservar"],
    ]);
    const storage = {
      removeItem: (key: string) => {
        store.delete(key);
      },
    };

    expect(fileBridge.has("mem://documentos/doc1.pdf")).toBe(true);
    expect(fileBridge.has(pdfUri)).toBe(true);
    expect(fileBridge.has(ticketUri!)).toBe(true);
    expect(fileBridge.has(sitelogUri!)).toBe(true);
    expect(fileBridge.has(actaUri!)).toBe(true);
    expect(fileBridge.has("mem://voice_notes/n1.webm")).toBe(true);
    expect(fileBridge.has(shareUri)).toBe(true);
    expect(fileBridge.has(orphanTmpUri)).toBe(true);

    await wipeAllLocalDeviceFilesAndState(fileBridge, {
      appUserId: "uid_1",
      storage,
    });

    expect(fileBridge.has("mem://documentos/doc1.pdf")).toBe(false);
    expect(fileBridge.has(pdfUri)).toBe(false);
    expect(fileBridge.has(ticketUri!)).toBe(false);
    expect(fileBridge.has(sitelogUri!)).toBe(false);
    expect(fileBridge.has(actaUri!)).toBe(false);
    expect(fileBridge.has("mem://voice_notes/n1.webm")).toBe(false);
    expect(fileBridge.has(shareUri)).toBe(false);
    expect(fileBridge.has(orphanTmpUri)).toBe(false);

    expect(store.has(OFFLINE_VOICE_NOTES_STORAGE_KEY)).toBe(false);
    expect(store.has(`${CACHE_KEY_PREFIX}uid_1`)).toBe(false);
    expect(store.get("otra_clave_no_relacionada")).toBe("conservar");
  });

  it("no lanza errores si no hay archivos ni appUserId", async () => {
    const fileBridge = new MemoryFileBridge();
    const store = new Map<string, string>();
    const storage = {
      removeItem: (key: string) => {
        store.delete(key);
      },
    };

    await expect(
      wipeAllLocalDeviceFilesAndState(fileBridge, { appUserId: null, storage })
    ).resolves.toBeUndefined();
  });
});
