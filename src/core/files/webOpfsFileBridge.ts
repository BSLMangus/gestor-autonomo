import type { LocalFileBridge } from "../contracts/types";
import {
  extractTempTimestampMs,
  isQuotaExceededError,
  isSeedVirtualUri,
} from "./fileBridge";

interface FileWorkerResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  code?: string;
  message?: string;
}

function inferMediaExt(uri: string, explicitExt?: "jpg" | "png" | "pdf"): "jpg" | "png" | "pdf" {
  if (explicitExt) return explicitExt;
  const clean = uri.toLowerCase().split("?")[0]?.split("#")[0] ?? "";
  if (clean.endsWith(".pdf")) return "pdf";
  if (clean.endsWith(".png")) return "png";
  return "jpg";
}

export class WebOpfsFileBridge implements LocalFileBridge {
  private readonly worker: Worker;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (val: unknown) => void; reject: (err: Error) => void }
  >();

  constructor() {
    this.worker = new Worker(new URL("../../workers/opfsFile.worker.ts", import.meta.url), {
      type: "module",
    });
    this.worker.onmessage = (ev: MessageEvent<FileWorkerResponse>) => {
      const msg = ev.data;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        const prefix = msg.code === "STORAGE_QUOTA_EXCEEDED" ? "STORAGE_QUOTA_EXCEEDED: " : "";
        entry.reject(new Error(`${prefix}${msg.message ?? "OPFS I/O error"}`));
      }
    };
  }

  private call(
    payload: Record<string, unknown>,
    transfer: Transferable[] = []
  ): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, ...payload }, transfer);
    });
  }

  async saveTempMedia(bytes: Uint8Array, ext: "jpg" | "png"): Promise<string> {
    return this.writeTempFile(bytes, ext);
  }

  async writeTempFile(bytes: Uint8Array, ext: "jpg" | "png" | "pdf"): Promise<string> {
    const name = `tmp_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const relPath = `tmp/${name}`;
    const copyBuf = bytes.slice().buffer;
    try {
      await this.call({ op: "write", relPath, bytes: copyBuf }, [copyBuf]);
      return `opfs://${relPath}`;
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Almacenamiento OPFS lleno");
      }
      throw err;
    }
  }

  async importExternalTempFile(
    externalUri: string,
    ext?: "jpg" | "png" | "pdf"
  ): Promise<string> {
    if (externalUri.startsWith("opfs://tmp/")) {
      try {
        await this.call({ op: "read", relPath: externalUri });
        return externalUri;
      } catch {
        // Si no existe en OPFS temporal, continuamos importándolo
      }
    }
    const resolvedExt = inferMediaExt(externalUri, ext);
    const name = `tmp_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${resolvedExt}`;
    const relPath = `tmp/${name}`;
    try {
      if (externalUri.startsWith("opfs://")) {
        await this.call({ op: "copy", srcPath: externalUri, destPath: relPath });
        return `opfs://${relPath}`;
      }
      const response = await fetch(externalUri);
      if (!response.ok) {
        throw new Error(`No se pudo leer el archivo externo (${response.status})`);
      }
      const buf = await response.arrayBuffer();
      await this.call({ op: "write", relPath, bytes: buf }, [buf]);
      return `opfs://${relPath}`;
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Almacenamiento OPFS lleno");
      }
      throw err;
    }
  }

  async commitMedia(
    tempUri: string,
    folder: "tickets" | "sitelogs" | "actas"
  ): Promise<string | null> {
    if (isSeedVirtualUri(tempUri)) {
      return null;
    }
    const ext = inferMediaExt(tempUri);
    const destPath = `${folder}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
    try {
      await this.call({ op: "copy", srcPath: tempUri, destPath });
      await this.deleteIfTemp(tempUri);
      return `opfs://${destPath}`;
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Almacenamiento OPFS lleno");
      }
      throw err;
    }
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
    try {
      if (restoreTempUri) {
        await this.call({ op: "copy", srcPath: committedUri, destPath: restoreTempUri });
      }
    } catch {
      // ignore restore failure
    }
    await this.deleteCommittedMedia(committedUri);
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
    await this.call({ op: "delete", relPath: uri });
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
    try {
      const buf = (await this.call({ op: "read", relPath: uri })) as ArrayBuffer;
      const lower = uri.toLowerCase();
      const mime = lower.endsWith(".png")
        ? "image/png"
        : lower.endsWith(".pdf")
          ? "application/pdf"
          : "image/jpeg";
      const blob = new Blob([buf], { type: mime });
      const url = URL.createObjectURL(blob);
      return {
        url,
        revoke: () => URL.revokeObjectURL(url),
      };
    } catch {
      return null;
    }
  }

  async saveDocumentFile(sourceUri: string, relativeDestPath: string): Promise<void> {
    try {
      if (sourceUri.startsWith("opfs://")) {
        await this.call({ op: "copy", srcPath: sourceUri, destPath: relativeDestPath });
        return;
      }
      const response = await fetch(sourceUri);
      if (!response.ok) {
        throw new Error(`No se pudo leer el archivo temporal (${response.status})`);
      }
      const buf = await response.arrayBuffer();
      await this.call({ op: "write", relPath: relativeDestPath, bytes: buf }, [buf]);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Almacenamiento OPFS lleno");
      }
      throw err;
    }
  }

  async writeDocumentBytes(bytes: Uint8Array, relativeDestPath: string): Promise<void> {
    const copyBuf = bytes.slice().buffer;
    try {
      await this.call({ op: "write", relPath: relativeDestPath, bytes: copyBuf }, [copyBuf]);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Almacenamiento OPFS lleno");
      }
      throw err;
    }
  }

  async copyDocumentFile(fromRelativePath: string, toRelativePath: string): Promise<void> {
    try {
      await this.call({ op: "copy", srcPath: fromRelativePath, destPath: toRelativePath });
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Almacenamiento OPFS lleno");
      }
      throw err;
    }
  }

  async deleteDocumentFile(relativePath: string): Promise<void> {
    if (!relativePath) return;
    await this.call({ op: "delete", relPath: relativePath });
  }

  async deleteDocumentDirectory(relativeDirPath: string): Promise<void> {
    if (!relativeDirPath) return;
    await this.call({ op: "deleteDir", relPath: relativeDirPath });
  }

  async resolveDocumentDisplayUrl(
    relativePath: string | null
  ): Promise<{ url: string; revoke: () => void } | null> {
    if (!relativePath || isSeedVirtualUri(relativePath)) return null;
    return this.resolveDisplayUrl(`opfs://${relativePath.replace(/^opfs:\/\//, "")}`);
  }

  async readDocumentBytes(relativePath: string): Promise<Uint8Array> {
    const buf = (await this.call({ op: "read", relPath: relativePath })) as ArrayBuffer;
    return new Uint8Array(buf);
  }

  async copyDocumentToShareCache(relativePath: string, _exportFileName: string): Promise<string> {
    return `opfs://${relativePath.replace(/^opfs:\/\//, "")}`;
  }

  async savePdf(bytes: Uint8Array, fileName: string): Promise<string> {
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const relPath = `pdfs/${safeName}`;
    const copyBuf = bytes.slice().buffer;
    try {
      await this.call({ op: "write", relPath, bytes: copyBuf }, [copyBuf]);
      return `opfs://${relPath}`;
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Almacenamiento OPFS lleno al guardar PDF");
      }
      throw err;
    }
  }

  async deletePdf(uri: string | null): Promise<void> {
    if (!uri || isSeedVirtualUri(uri)) return;
    await this.call({ op: "delete", relPath: uri });
  }

  async toShareableNativeUri(uri: string): Promise<string> {
    return uri;
  }

  async readAsFile(uri: string, fileName: string, mimeType: string): Promise<File> {
    const buf = (await this.call({ op: "read", relPath: uri })) as ArrayBuffer;
    return new File([buf], fileName, { type: mimeType });
  }

  async deleteIfTemp(uri: string | null): Promise<void> {
    if (!uri || !uri.startsWith("opfs://tmp/")) return;
    await this.call({ op: "delete", relPath: uri });
  }

  async deleteTempMediaBatch(uris: Array<string | null | undefined>): Promise<void> {
    for (const uri of uris) {
      if (!uri) continue;
      await this.deleteIfTemp(uri).catch(() => undefined);
    }
  }

  async sweepOrphanTempFiles(activeInterruptUris: Set<string>, maxAgeMs: number): Promise<number> {
    const files = (await this.call({ op: "list", dirPath: "tmp" })) as string[];
    const now = Date.now();
    let deleted = 0;
    for (const fileName of files) {
      const uri = `opfs://tmp/${fileName}`;
      if (activeInterruptUris.has(uri)) continue;
      const ts = extractTempTimestampMs(fileName) ?? now;
      if (now - ts >= maxAgeMs) {
        await this.call({ op: "delete", relPath: uri });
        deleted += 1;
      }
    }
    return deleted;
  }

  close(): void {
    this.worker.terminate();
  }
}
