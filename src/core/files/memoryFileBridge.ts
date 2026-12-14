import type { LocalFileBridge } from "../contracts/types";
import { extractTempTimestampMs, isSeedVirtualUri } from "./fileBridge";

function inferMediaExt(uri: string, explicitExt?: "jpg" | "png" | "pdf"): "jpg" | "png" | "pdf" {
  if (explicitExt) return explicitExt;
  const clean = uri.toLowerCase().split("?")[0]?.split("#")[0] ?? "";
  if (clean.endsWith(".pdf")) return "pdf";
  if (clean.endsWith(".png")) return "png";
  return "jpg";
}

/**
 * Implementación en memoria de LocalFileBridge para Vitest y evals.worker.ts.
 */
export class MemoryFileBridge implements LocalFileBridge {
  private readonly files = new Map<string, { bytes: Uint8Array; createdAtMs: number }>();

  async saveTempMedia(bytes: Uint8Array, ext: "jpg" | "png"): Promise<string> {
    return this.writeTempFile(bytes, ext);
  }

  async writeTempFile(bytes: Uint8Array, ext: "jpg" | "png" | "pdf"): Promise<string> {
    const now = Date.now();
    const uri = `mem://tmp/tmp_${now}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
    this.files.set(uri, { bytes: new Uint8Array(bytes), createdAtMs: now });
    return uri;
  }

  async importExternalTempFile(
    externalUri: string,
    ext?: "jpg" | "png" | "pdf"
  ): Promise<string> {
    if (externalUri.startsWith("mem://tmp/") && this.files.has(externalUri)) {
      return externalUri;
    }
    const resolvedExt = inferMediaExt(externalUri, ext);
    const existing = this.files.get(externalUri);
    let bytes: Uint8Array;
    if (existing) {
      bytes = new Uint8Array(existing.bytes);
    } else {
      const response = await fetch(externalUri);
      if (!response.ok) {
        throw new Error(`No se pudo leer el archivo externo (${response.status})`);
      }
      bytes = new Uint8Array(await response.arrayBuffer());
    }
    const now = Date.now();
    const uri = `mem://tmp/tmp_${now}_${crypto.randomUUID().slice(0, 8)}.${resolvedExt}`;
    this.files.set(uri, { bytes, createdAtMs: now });
    return uri;
  }

  async commitMedia(
    tempUri: string,
    folder: "tickets" | "sitelogs" | "actas"
  ): Promise<string | null> {
    if (isSeedVirtualUri(tempUri)) {
      return null;
    }
    const existing = this.files.get(tempUri);
    if (!existing) {
      return null;
    }
    const ext = inferMediaExt(tempUri);
    const destUri = `mem://${folder}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
    this.files.set(destUri, { bytes: existing.bytes, createdAtMs: Date.now() });
    if (tempUri.startsWith("mem://tmp/")) {
      this.files.delete(tempUri);
    }
    return destUri;
  }

  async commitMediaBatch(
    tempUris: string[],
    folder: "tickets" | "sitelogs" | "actas"
  ): Promise<string[]> {
    const committed: Array<{ committedUri: string; originalTempUri: string }> = [];
    try {
      for (const tempUri of tempUris) {
        const committedUri = await this.commitMedia(tempUri, folder);
        if (committedUri === null) {
          if (!isSeedVirtualUri(tempUri)) {
            throw new Error(`No se pudo confirmar el archivo temporal: ${tempUri}`);
          }
          continue;
        }
        committed.push({ committedUri, originalTempUri: tempUri });
      }
      return committed.map((item) => item.committedUri);
    } catch (err) {
      for (let i = committed.length - 1; i >= 0; i -= 1) {
        const item = committed[i];
        if (!item) continue;
        await this.rollbackCommittedMedia(item.committedUri, item.originalTempUri).catch(
          () => undefined
        );
      }
      throw err;
    }
  }

  async rollbackCommittedMedia(committedUri: string, restoreTempUri?: string): Promise<void> {
    const entry = this.files.get(committedUri);
    if (entry && restoreTempUri) {
      this.files.set(restoreTempUri, { bytes: entry.bytes, createdAtMs: Date.now() });
    }
    this.files.delete(committedUri);
  }

  async rollbackCommittedMediaBatch(
    committedUris: string[],
    restoreTempUris?: Array<string | undefined>
  ): Promise<void> {
    for (let i = 0; i < committedUris.length; i += 1) {
      const committedUri = committedUris[i];
      if (!committedUri) continue;
      await this.rollbackCommittedMedia(committedUri, restoreTempUris?.[i]).catch(() => undefined);
    }
  }

  async deleteCommittedMedia(uri: string | null): Promise<void> {
    if (!uri || isSeedVirtualUri(uri)) return;
    this.files.delete(uri);
  }

  async deleteCommittedMediaBatch(uris: Array<string | null | undefined>): Promise<void> {
    for (const uri of uris) {
      if (!uri) continue;
      await this.deleteCommittedMedia(uri).catch(() => undefined);
    }
  }

  async resolveDisplayUrl(
    uri: string | null
  ): Promise<{ url: string; revoke: () => void } | null> {
    if (!uri || isSeedVirtualUri(uri)) return null;
    const entry = this.files.get(uri);
    if (!entry) return null;
    const lower = uri.toLowerCase();
    const mime = lower.endsWith(".png")
      ? "image/png"
      : lower.endsWith(".pdf")
        ? "application/pdf"
        : "image/jpeg";
    const blob = new Blob([new Uint8Array(entry.bytes)], { type: mime });
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      const url = URL.createObjectURL(blob);
      return { url, revoke: () => URL.revokeObjectURL(url) };
    }
    return { url: uri, revoke: () => undefined };
  }

  private toMemDocUri(relativePath: string): string {
    const clean = relativePath.replace(/^mem:\/\//, "").replace(/^\/+/, "");
    return `mem://${clean}`;
  }

  async saveDocumentFile(sourceUri: string, relativeDestPath: string): Promise<void> {
    const existing = this.files.get(sourceUri);
    let bytes: Uint8Array;
    if (existing) {
      bytes = new Uint8Array(existing.bytes);
    } else {
      const response = await fetch(sourceUri);
      if (!response.ok) {
        throw new Error(`No se pudo leer el archivo temporal (${response.status})`);
      }
      bytes = new Uint8Array(await response.arrayBuffer());
    }
    this.files.set(this.toMemDocUri(relativeDestPath), {
      bytes,
      createdAtMs: Date.now(),
    });
  }

  async writeDocumentBytes(bytes: Uint8Array, relativeDestPath: string): Promise<void> {
    this.files.set(this.toMemDocUri(relativeDestPath), {
      bytes: new Uint8Array(bytes),
      createdAtMs: Date.now(),
    });
  }

  async copyDocumentFile(fromRelativePath: string, toRelativePath: string): Promise<void> {
    const fromUri = this.toMemDocUri(fromRelativePath);
    const existing = this.files.get(fromUri);
    if (!existing) {
      throw new Error(`FILE_IO_ERROR: Archivo de documento no encontrado '${fromRelativePath}'`);
    }
    this.files.set(this.toMemDocUri(toRelativePath), {
      bytes: new Uint8Array(existing.bytes),
      createdAtMs: Date.now(),
    });
  }

  async deleteDocumentFile(relativePath: string): Promise<void> {
    if (!relativePath) return;
    this.files.delete(this.toMemDocUri(relativePath));
  }

  async deleteDocumentDirectory(relativeDirPath: string): Promise<void> {
    if (!relativeDirPath) return;
    const prefix = `${this.toMemDocUri(relativeDirPath).replace(/\/+$/, "")}/`;
    for (const key of [...this.files.keys()]) {
      if (key.startsWith(prefix)) {
        this.files.delete(key);
      }
    }
  }

  async resolveDocumentDisplayUrl(
    relativePath: string | null
  ): Promise<{ url: string; revoke: () => void } | null> {
    if (!relativePath || isSeedVirtualUri(relativePath)) return null;
    return this.resolveDisplayUrl(this.toMemDocUri(relativePath));
  }

  async readDocumentBytes(relativePath: string): Promise<Uint8Array> {
    const entry = this.files.get(this.toMemDocUri(relativePath));
    if (!entry) {
      throw new Error(`FILE_IO_ERROR: Archivo de documento no encontrado '${relativePath}'`);
    }
    return new Uint8Array(entry.bytes);
  }

  async copyDocumentToShareCache(relativePath: string, exportFileName: string): Promise<string> {
    const bytes = await this.readDocumentBytes(relativePath);
    const safeName = exportFileName.replace(/[^a-zA-Z0-9._-]/g, "_") || "documento.jpg";
    const now = Date.now();
    const cacheUri = `mem://share_cache/${now}_${safeName}`;
    this.files.set(cacheUri, { bytes, createdAtMs: now });
    return cacheUri;
  }

  async savePdf(bytes: Uint8Array, fileName: string): Promise<string> {
    const uri = `mem://pdfs/${fileName}`;
    this.files.set(uri, { bytes: new Uint8Array(bytes), createdAtMs: Date.now() });
    return uri;
  }

  async deletePdf(uri: string | null): Promise<void> {
    if (!uri || isSeedVirtualUri(uri)) return;
    this.files.delete(uri);
  }

  async toShareableNativeUri(uri: string): Promise<string> {
    return uri;
  }

  async readAsFile(uri: string, fileName: string, mimeType: string): Promise<File> {
    const entry = this.files.get(uri);
    if (!entry) {
      throw new Error(`SQLITE_QUERY_ERROR: Archivo en memoria no encontrado '${uri}'`);
    }
    return new File([new Uint8Array(entry.bytes)], fileName, { type: mimeType });
  }

  async deleteIfTemp(uri: string | null): Promise<void> {
    if (!uri || !uri.startsWith("mem://tmp/")) return;
    this.files.delete(uri);
  }

  async deleteTempMediaBatch(uris: Array<string | null | undefined>): Promise<void> {
    for (const uri of uris) {
      if (!uri) continue;
      await this.deleteIfTemp(uri).catch(() => undefined);
    }
  }

  async sweepOrphanTempFiles(activeInterruptUris: Set<string>, maxAgeMs: number): Promise<number> {
    const now = Date.now();
    let deleted = 0;
    for (const [uri, entry] of this.files.entries()) {
      if (uri.startsWith("mem://tmp/")) {
        if (activeInterruptUris.has(uri)) continue;
        const ts = extractTempTimestampMs(uri) ?? entry.createdAtMs;
        if (now - ts >= maxAgeMs) {
          this.files.delete(uri);
          deleted += 1;
        }
      } else if (uri.startsWith("mem://share_cache/")) {
        const name = uri.slice("mem://share_cache/".length);
        const match = /^(\d{10,})_/.exec(name);
        const ts = match ? Number(match[1]) : entry.createdAtMs;
        if (now - ts >= maxAgeMs) {
          this.files.delete(uri);
          deleted += 1;
        }
      }
    }
    return deleted;
  }

  /** Helper solo para tests Vitest */
  has(uri: string): boolean {
    return this.files.has(uri);
  }
}
