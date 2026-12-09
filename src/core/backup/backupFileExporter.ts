import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

export type BackupFileExportResult =
  | {
      channel: "native_share";
      fileName: string;
      uri: string;
      canceled: boolean;
    }
  | {
      channel: "web_download";
      fileName: string;
    };

export interface BackupFileExportDeps {
  isNativePlatform: () => boolean;
  writeCacheUtf8File: (relPath: string, data: string) => Promise<{ uri: string }>;
  shareFile: (opts: {
    title: string;
    text: string;
    uri: string;
    dialogTitle: string;
  }) => Promise<void>;
  downloadWebBlob: (jsonText: string, fileName: string) => void;
}

/**
 * Normaliza el nombre de archivo de la copia de seguridad conservando solo caracteres seguros.
 */
export function sanitizeBackupFileName(fileName: string): string {
  const cleaned = fileName
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^_+/, "");
  const base = cleaned.length > 0 ? cleaned : "gestor-autonomo-backup";
  return base.toLowerCase().endsWith(".json") ? base : `${base}.json`;
}

function isUserCanceledShareError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /cancel|abort/i.test(msg);
}

const defaultDeps: BackupFileExportDeps = {
  isNativePlatform: () => Capacitor.isNativePlatform(),
  writeCacheUtf8File: async (relPath: string, data: string) => {
    await Filesystem.mkdir({
      path: "share_cache",
      directory: Directory.Cache,
      recursive: true,
    }).catch(() => undefined);
    const res = await Filesystem.writeFile({
      path: relPath,
      data,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    return { uri: res.uri };
  },
  shareFile: async ({ title, text, uri, dialogTitle }) => {
    await Share.share({
      title,
      text,
      files: [uri],
      dialogTitle,
    });
  },
  downloadWebBlob: (jsonText: string, fileName: string) => {
    const blob = new Blob([jsonText], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },
};

/**
 * Exporta una copia de seguridad JSON adaptándose a la plataforma:
 * - En Android/iOS nativo escribe el archivo en caché compartible y abre la hoja nativa de compartir/guardar.
 * - En navegador web/PWA realiza una descarga directa mediante Blob.
 */
export async function exportBackupFile(
  jsonText: string,
  fileName: string,
  deps?: Partial<BackupFileExportDeps>
): Promise<BackupFileExportResult> {
  const resolved: BackupFileExportDeps = { ...defaultDeps, ...deps };
  const safeName = sanitizeBackupFileName(fileName);

  if (resolved.isNativePlatform()) {
    const relPath = `share_cache/${safeName}`;
    const { uri } = await resolved.writeCacheUtf8File(relPath, jsonText);
    try {
      await resolved.shareFile({
        title: safeName,
        text: "Copia de seguridad de Gestor Autónomo",
        uri,
        dialogTitle: "Guardar o compartir copia de seguridad",
      });
      return {
        channel: "native_share",
        fileName: safeName,
        uri,
        canceled: false,
      };
    } catch (err) {
      if (isUserCanceledShareError(err)) {
        return {
          channel: "native_share",
          fileName: safeName,
          uri,
          canceled: true,
        };
      }
      throw err;
    }
  }

  resolved.downloadWebBlob(jsonText, safeName);
  return {
    channel: "web_download",
    fileName: safeName,
  };
}
