import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import type { LocalFileBridge } from "../contracts/types";
import {
  extractTempTimestampMs,
  isQuotaExceededError,
  isSeedVirtualUri,
} from "./fileBridge";

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(""));
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

const TEMP_DIR = "obralocal_tmp";
const SHARE_CACHE_DIR = "share_cache";

function getParentDir(relPath: string): string {
  const clean = relPath.replace(/^\/+/, "");
  const lastSlash = clean.lastIndexOf("/");
  return lastSlash > 0 ? clean.slice(0, lastSlash) : "";
}

function sanitizeExportFileName(fileName: string): string {
  const clean = fileName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return clean || `doc_${Date.now()}.jpg`;
}

function extractLeadingTimestampMs(fileName: string): number | null {
  const match = /^(\d{10,})_/.exec(fileName);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) ? val : null;
}

function inferMediaExt(uri: string, explicitExt?: "jpg" | "png" | "pdf"): "jpg" | "png" | "pdf" {
  if (explicitExt) return explicitExt;
  const clean = uri.toLowerCase().split("?")[0]?.split("#")[0] ?? "";
  if (clean.endsWith(".pdf")) return "pdf";
  if (clean.endsWith(".png")) return "png";
  return "jpg";
}

export class NativeFileBridge implements LocalFileBridge {
  private async ensureDir(path: string, directory: Directory): Promise<void> {
    try {
      await Filesystem.mkdir({ path, directory, recursive: true });
    } catch {
      // Directory may already exist
    }
  }

  async saveTempMedia(bytes: Uint8Array, ext: "jpg" | "png"): Promise<string> {
    return this.writeTempFile(bytes, ext);
  }

  async writeTempFile(bytes: Uint8Array, ext: "jpg" | "png" | "pdf"): Promise<string> {
    try {
      await this.ensureDir(TEMP_DIR, Directory.Cache);
      const name = `tmp_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
      const relPath = `${TEMP_DIR}/${name}`;
      const res = await Filesystem.writeFile({
        path: relPath,
        data: uint8ToBase64(bytes),
        directory: Directory.Cache,
        recursive: true,
      });
      return res.uri;
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Espacio insuficiente en caché temporal");
      }
      throw err;
    }
  }

  async importExternalTempFile(
    externalUri: string,
    ext?: "jpg" | "png" | "pdf"
  ): Promise<string> {
    if (externalUri.includes(TEMP_DIR)) {
      try {
        await Filesystem.stat({ path: externalUri });
        return externalUri;
      } catch {
        // Si stat falla, continuamos importando una copia temporal válida
      }
    }
    try {
      await this.ensureDir(TEMP_DIR, Directory.Cache);
      const resolvedExt = inferMediaExt(externalUri, ext);
      const name = `tmp_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${resolvedExt}`;
      const relPath = `${TEMP_DIR}/${name}`;
      try {
        const copyRes = await Filesystem.copy({
          from: externalUri,
          to: relPath,
          toDirectory: Directory.Cache,
        });
        return copyRes.uri;
      } catch (copyErr) {
        if (isQuotaExceededError(copyErr)) {
          throw copyErr;
        }
        const response = await fetch(Capacitor.convertFileSrc(externalUri));
        if (!response.ok) {
          throw new Error(`No se pudo leer el archivo externo (${response.status})`);
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        const writeRes = await Filesystem.writeFile({
          path: relPath,
          data: uint8ToBase64(bytes),
          directory: Directory.Cache,
          recursive: true,
        });
        return writeRes.uri;
      }
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Espacio insuficiente en caché temporal");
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
    try {
      await this.ensureDir(folder, Directory.Data);
      const ext = inferMediaExt(tempUri);
      const destPath = `${folder}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
      let committedUri: string;
      try {
        const copyRes = await Filesystem.copy({
          from: tempUri,
          to: destPath,
          toDirectory: Directory.Data,
        });
        committedUri = copyRes.uri;
      } catch (copyErr) {
        if (isQuotaExceededError(copyErr)) {
          throw copyErr;
        }
        const readRes = await Filesystem.readFile({ path: tempUri });
        const dataStr = typeof readRes.data === "string" ? readRes.data : "";
        const writeRes = await Filesystem.writeFile({
          path: destPath,
          data: dataStr,
          directory: Directory.Data,
          recursive: true,
        });
        committedUri = writeRes.uri;
      }
      await this.deleteIfTemp(tempUri);
      return committedUri;
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Espacio insuficiente para guardar media");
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
        try {
          await Filesystem.copy({ from: committedUri, to: restoreTempUri });
        } catch {
          const readRes = await Filesystem.readFile({ path: committedUri });
          const dataStr = typeof readRes.data === "string" ? readRes.data : "";
          await Filesystem.writeFile({
            path: restoreTempUri,
            data: dataStr,
            recursive: true,
          });
        }
      }
    } catch {
      // best-effort restore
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
    try {
      await Filesystem.deleteFile({ path: uri });
    } catch {
      // ignore missing file
    }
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
    return {
      url: Capacitor.convertFileSrc(uri),
      revoke: () => undefined,
    };
  }

  async saveDocumentFile(sourceUri: string, relativeDestPath: string): Promise<void> {
    try {
      const parentDir = getParentDir(relativeDestPath);
      if (parentDir) {
        await this.ensureDir(parentDir, Directory.Data);
      }
      try {
        await Filesystem.copy({
          from: sourceUri,
          to: relativeDestPath,
          toDirectory: Directory.Data,
        });
        return;
      } catch (copyErr) {
        if (isQuotaExceededError(copyErr)) {
          throw copyErr;
        }
        try {
          const response = await fetch(Capacitor.convertFileSrc(sourceUri));
          if (response.ok) {
            const bytes = new Uint8Array(await response.arrayBuffer());
            await Filesystem.writeFile({
              path: relativeDestPath,
              data: uint8ToBase64(bytes),
              directory: Directory.Data,
              recursive: true,
            });
            return;
          }
        } catch {
          // Fallback to Filesystem.readFile
        }
        const readRes = await Filesystem.readFile({ path: sourceUri });
        const dataStr = typeof readRes.data === "string" ? readRes.data : "";
        await Filesystem.writeFile({
          path: relativeDestPath,
          data: dataStr,
          directory: Directory.Data,
          recursive: true,
        });
      }
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Espacio insuficiente para guardar el documento");
      }
      throw err;
    }
  }

  async writeDocumentBytes(bytes: Uint8Array, relativeDestPath: string): Promise<void> {
    try {
      const parentDir = getParentDir(relativeDestPath);
      if (parentDir) {
        await this.ensureDir(parentDir, Directory.Data);
      }
      await Filesystem.writeFile({
        path: relativeDestPath,
        data: uint8ToBase64(bytes),
        directory: Directory.Data,
        recursive: true,
      });
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Espacio insuficiente para guardar el documento");
      }
      throw err;
    }
  }

  async copyDocumentFile(fromRelativePath: string, toRelativePath: string): Promise<void> {
    try {
      const parentDir = getParentDir(toRelativePath);
      if (parentDir) {
        await this.ensureDir(parentDir, Directory.Data);
      }
      try {
        await Filesystem.copy({
          from: fromRelativePath,
          directory: Directory.Data,
          to: toRelativePath,
          toDirectory: Directory.Data,
        });
        return;
      } catch (copyErr) {
        if (isQuotaExceededError(copyErr)) {
          throw copyErr;
        }
        const readRes = await Filesystem.readFile({
          path: fromRelativePath,
          directory: Directory.Data,
        });
        const dataStr = typeof readRes.data === "string" ? readRes.data : "";
        await Filesystem.writeFile({
          path: toRelativePath,
          data: dataStr,
          directory: Directory.Data,
          recursive: true,
        });
      }
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Espacio insuficiente para mover el documento");
      }
      throw err;
    }
  }

  async deleteDocumentFile(relativePath: string): Promise<void> {
    if (!relativePath) return;
    try {
      await Filesystem.deleteFile({ path: relativePath, directory: Directory.Data });
    } catch {
      // ignore missing file
    }
  }

  async deleteDocumentDirectory(relativeDirPath: string): Promise<void> {
    if (!relativeDirPath) return;
    try {
      await Filesystem.rmdir({
        path: relativeDirPath,
        directory: Directory.Data,
        recursive: true,
      });
    } catch {
      // ignore missing directory
    }
    if (relativeDirPath === SHARE_CACHE_DIR) {
      try {
        await Filesystem.rmdir({
          path: SHARE_CACHE_DIR,
          directory: Directory.Cache,
          recursive: true,
        });
      } catch {
        // ignore missing cache directory
      }
    }
  }

  async resolveDocumentDisplayUrl(
    relativePath: string | null
  ): Promise<{ url: string; revoke: () => void } | null> {
    if (!relativePath || isSeedVirtualUri(relativePath)) return null;
    try {
      const res = await Filesystem.getUri({ path: relativePath, directory: Directory.Data });
      return {
        url: Capacitor.convertFileSrc(res.uri),
        revoke: () => undefined,
      };
    } catch {
      return null;
    }
  }

  async readDocumentBytes(relativePath: string): Promise<Uint8Array> {
    try {
      const res = await Filesystem.getUri({ path: relativePath, directory: Directory.Data });
      const response = await fetch(Capacitor.convertFileSrc(res.uri));
      if (response.ok) {
        return new Uint8Array(await response.arrayBuffer());
      }
    } catch {
      // fallback to Filesystem.readFile
    }
    const readRes = await Filesystem.readFile({
      path: relativePath,
      directory: Directory.Data,
    });
    return typeof readRes.data === "string"
      ? base64ToUint8(readRes.data)
      : new Uint8Array(await readRes.data.arrayBuffer());
  }

  async copyDocumentToShareCache(relativePath: string, exportFileName: string): Promise<string> {
    await this.ensureDir(SHARE_CACHE_DIR, Directory.Cache);
    const safeName = sanitizeExportFileName(exportFileName);
    const cacheRelPath = `${SHARE_CACHE_DIR}/${Date.now()}_${safeName}`;
    try {
      const copyRes = await Filesystem.copy({
        from: relativePath,
        directory: Directory.Data,
        to: cacheRelPath,
        toDirectory: Directory.Cache,
      });
      return copyRes.uri;
    } catch {
      const readRes = await Filesystem.readFile({
        path: relativePath,
        directory: Directory.Data,
      });
      const writeRes = await Filesystem.writeFile({
        path: cacheRelPath,
        data: typeof readRes.data === "string" ? readRes.data : "",
        directory: Directory.Cache,
        recursive: true,
      });
      return writeRes.uri;
    }
  }

  async savePdf(bytes: Uint8Array, fileName: string): Promise<string> {
    try {
      await this.ensureDir("pdfs", Directory.Data);
      const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
      const res = await Filesystem.writeFile({
        path: `pdfs/${safeName}`,
        data: uint8ToBase64(bytes),
        directory: Directory.Data,
        recursive: true,
      });
      return res.uri;
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: Espacio insuficiente para guardar PDF");
      }
      throw err;
    }
  }

  async deletePdf(uri: string | null): Promise<void> {
    if (!uri || isSeedVirtualUri(uri)) return;
    try {
      await Filesystem.deleteFile({ path: uri });
    } catch {
      // ignore missing PDF
    }
  }

  async toShareableNativeUri(uri: string): Promise<string> {
    const readRes = await Filesystem.readFile({ path: uri });
    const baseName = uri.split("/").pop() || `doc_${Date.now()}.pdf`;
    await this.ensureDir("share_cache", Directory.Cache);
    const cacheRes = await Filesystem.writeFile({
      path: `share_cache/${baseName}`,
      data: typeof readRes.data === "string" ? readRes.data : "",
      directory: Directory.Cache,
      recursive: true,
    });
    return cacheRes.uri;
  }

  async readAsFile(uri: string, fileName: string, mimeType: string): Promise<File> {
    const readRes = await Filesystem.readFile({ path: uri });
    const bytes =
      typeof readRes.data === "string"
        ? base64ToUint8(readRes.data)
        : new Uint8Array(await readRes.data.arrayBuffer());
    return new File([new Uint8Array(bytes)], fileName, { type: mimeType });
  }

  async deleteIfTemp(uri: string | null): Promise<void> {
    if (!uri || !uri.includes(TEMP_DIR)) return;
    try {
      await Filesystem.deleteFile({ path: uri });
    } catch {
      // ignore missing temp
    }
  }

  async deleteTempMediaBatch(uris: Array<string | null | undefined>): Promise<void> {
    for (const uri of uris) {
      if (!uri) continue;
      await this.deleteIfTemp(uri).catch(() => undefined);
    }
  }

  async sweepOrphanTempFiles(activeInterruptUris: Set<string>, maxAgeMs: number): Promise<number> {
    let deleted = 0;
    const now = Date.now();
    try {
      const listed = await Filesystem.readdir({ path: TEMP_DIR, directory: Directory.Cache });
      for (const fileInfo of listed.files) {
        const uri = fileInfo.uri ?? `${TEMP_DIR}/${fileInfo.name}`;
        if (activeInterruptUris.has(uri)) continue;
        const ts = extractTempTimestampMs(fileInfo.name) ?? fileInfo.mtime ?? now;
        if (now - ts >= maxAgeMs) {
          try {
            await Filesystem.deleteFile({ path: `${TEMP_DIR}/${fileInfo.name}`, directory: Directory.Cache });
            deleted += 1;
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // temp dir may not exist yet
    }

    try {
      const shared = await Filesystem.readdir({ path: SHARE_CACHE_DIR, directory: Directory.Cache });
      for (const fileInfo of shared.files) {
        const ts = extractLeadingTimestampMs(fileInfo.name) ?? fileInfo.mtime ?? now;
        if (now - ts >= maxAgeMs) {
          try {
            await Filesystem.deleteFile({
              path: `${SHARE_CACHE_DIR}/${fileInfo.name}`,
              directory: Directory.Cache,
            });
            deleted += 1;
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // share_cache dir may not exist yet
    }
    return deleted;
  }
}
