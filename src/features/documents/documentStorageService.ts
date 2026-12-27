import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { DOCUMENT_SCANNER_UI_ENABLED } from "../../core/config/featureFlags";
import { DocumentCategorySchema, IsoDateSchema } from "../../core/contracts/schemas";
import { TEXT_LIMITS } from "../../core/contracts/textLimits";
import type {
  DocumentCategory,
  DocumentoRow,
  DocumentoWithRelations,
  LocalFileBridge,
  MemoryCoordinator,
  SqliteExecutor,
} from "../../core/contracts/types";
import { DocumentosRepository } from "../../core/db/repositories/documentosRepo";
import type { DocumentScannerService } from "../../core/hardware/documentScannerService";
import { openPdfCanvasDocument, zeroOutCanvas } from "../pdf/pdfCanvasRenderer";
import { parseDocumentPages } from "./documentCategories";

export const MAX_DOCUMENT_PAGES = 10;
export const MAX_WEB_DOCUMENT_FILE_BYTES = 25 * 1024 * 1024;

export type DocumentArchiveCaptureResult =
  | {
      status: "ok";
      tempUris: string[];
      mimeType: "image/jpeg" | "application/pdf";
      usedFallback: boolean;
      suggestedFileName?: string;
    }
  | { status: "cancelled" }
  | { status: "permission_denied" }
  | { status: "error"; reason: string };

export interface SaveScannedDocumentInput {
  tempUris: string[];
  mimeType: string;
  titulo: string;
  categoria: DocumentCategory;
  fecha_documento: string;
  cliente_id?: string | null;
  obra_id?: string | null;
  notas?: string | null;
}

export interface UpdateAndMoveDocumentInput {
  titulo: string;
  categoria: DocumentCategory;
  fecha_documento: string;
  cliente_id: string | null;
  obra_id: string | null;
  notas: string | null;
}

function pickDocumentsViaBrowserInput(): Promise<File[] | null> {
  if (typeof document === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,application/pdf,image/*";
    input.multiple = true;
    input.removeAttribute("capture");
    input.style.display = "none";

    let settled = false;
    const finalize = (files: File[] | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("focus", onWindowFocus);
      input.remove();
      resolve(files);
    };

    const onWindowFocus = () => {
      setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finalize(null);
        }
      }, 1200);
    };

    input.onchange = () => {
      const list = input.files ? Array.from(input.files) : [];
      finalize(list.length > 0 ? list : null);
    };
    input.oncancel = () => finalize(null);

    window.addEventListener("focus", onWindowFocus, { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

function isPdfFile(file: File): boolean {
  return (
    file.type === "application/pdf" ||
    file.name.toLowerCase().endsWith(".pdf")
  );
}

function isSupportedImageFile(file: File): boolean {
  return (
    file.type.startsWith("image/") ||
    /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(file.name)
  );
}

function inferImageExt(uriOrName: string): "jpg" | "png" {
  const clean = uriOrName.toLowerCase().split("?")[0]?.split("#")[0] ?? "";
  return clean.endsWith(".png") ? "png" : "jpg";
}

function replaceCategoryPrefix(
  relPath: string,
  fromCategory: DocumentCategory,
  toCategory: DocumentCategory
): string {
  const prefix = `documentos/${fromCategory}/`;
  if (relPath.startsWith(prefix)) {
    return `documentos/${toCategory}/${relPath.slice(prefix.length)}`;
  }
  const segments = relPath.split("/");
  if (segments.length >= 3 && segments[0] === "documentos") {
    segments[1] = toCategory;
    return segments.join("/");
  }
  return `documentos/${toCategory}/${relPath}`;
}

function buildExportFileName(
  title: string,
  relPath: string,
  pageIndex: number,
  totalPages: number
): string {
  const ext = relPath.toLowerCase().endsWith(".pdf")
    ? "pdf"
    : relPath.toLowerCase().endsWith(".png")
      ? "png"
      : "jpg";
  const base = title
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64) || "documento";
  return totalPages > 1 ? `${base}_p${pageIndex + 1}.${ext}` : `${base}.${ext}`;
}

export class DocumentStorageService {
  private readonly repo: DocumentosRepository;

  constructor(
    private readonly executor: SqliteExecutor,
    private readonly fileBridge: LocalFileBridge,
    private readonly documentScannerService?: DocumentScannerService,
    private readonly memoryCoordinator?: MemoryCoordinator
  ) {
    this.repo = new DocumentosRepository(executor);
  }

  async ingestWebDocumentFiles(
    picked: File[],
    opts?: { appendTempUris?: string[] }
  ): Promise<DocumentArchiveCaptureResult> {
    const existingCount = opts?.appendTempUris?.length ?? 0;
    const remainingPages = Math.max(0, MAX_DOCUMENT_PAGES - existingCount);
    if (remainingPages <= 0) {
      return {
        status: "error",
        reason: `Has alcanzado el máximo de ${MAX_DOCUMENT_PAGES} páginas por documento.`,
      };
    }

    if (!picked || picked.length === 0) {
      return { status: "cancelled" };
    }

    try {
      const hasUnsupported = picked.some((f) => !isPdfFile(f) && !isSupportedImageFile(f));
      if (hasUnsupported) {
        return {
          status: "error",
          reason:
            "Formato no compatible. Sube un archivo PDF o una imagen (JPG, PNG o WebP).",
        };
      }

      const pdfFiles = picked.filter(isPdfFile);
      const imageFiles = picked.filter((f) => !isPdfFile(f) && isSupportedImageFile(f));

      if (existingCount > 0 && pdfFiles.length > 0) {
        return {
          status: "error",
          reason:
            "No se puede añadir un PDF a un documento de imágenes. Guarda primero o inicia uno nuevo.",
        };
      }
      if (pdfFiles.length > 1 || (pdfFiles.length === 1 && imageFiles.length > 0)) {
        return {
          status: "error",
          reason: "Selecciona un único archivo PDF o una o varias imágenes.",
        };
      }

      if (pdfFiles.length === 1) {
        const pdfFile = pdfFiles[0]!;
        if (pdfFile.size > MAX_WEB_DOCUMENT_FILE_BYTES) {
          return {
            status: "error",
            reason: "El archivo PDF supera el límite de 25 MB.",
          };
        }
        const bytes = new Uint8Array(await pdfFile.arrayBuffer());
        const uri = await this.fileBridge.writeTempFile(bytes, "pdf");
        return {
          status: "ok",
          tempUris: [uri],
          mimeType: "application/pdf",
          usedFallback: true,
          suggestedFileName: pdfFile.name.replace(/\.pdf$/i, ""),
        };
      }

      const selectedImages = imageFiles.slice(0, remainingPages);
      if (selectedImages.length === 0) {
        return {
          status: "error",
          reason: "No se seleccionaron imágenes o PDFs válidos.",
        };
      }

      const writtenTempUris: string[] = [];
      try {
        for (const file of selectedImages) {
          if (file.size > MAX_WEB_DOCUMENT_FILE_BYTES) {
            throw new Error(`La imagen «${file.name}» supera el límite de 25 MB.`);
          }
          const bytes = new Uint8Array(await file.arrayBuffer());
          const ext = file.type.includes("png") || file.name.toLowerCase().endsWith(".png")
            ? "png"
            : "jpg";
          const uri = await this.fileBridge.writeTempFile(bytes, ext);
          writtenTempUris.push(uri);
        }
      } catch (err) {
        await this.fileBridge.deleteTempMediaBatch(writtenTempUris).catch(() => undefined);
        throw err;
      }

      return {
        status: "ok",
        tempUris: writtenTempUris,
        mimeType: "image/jpeg",
        usedFallback: true,
      };
    } catch (err) {
      return {
        status: "error",
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async captureForDocumentArchive(opts?: {
    preselectedCategory?: DocumentCategory | null;
    appendTempUris?: string[];
    returnRouteHash?: string | null;
  }): Promise<DocumentArchiveCaptureResult> {
    const existingCount = opts?.appendTempUris?.length ?? 0;
    const remainingPages = Math.max(0, MAX_DOCUMENT_PAGES - existingCount);
    if (remainingPages <= 0) {
      return {
        status: "error",
        reason: `Has alcanzado el máximo de ${MAX_DOCUMENT_PAGES} páginas por documento.`,
      };
    }

    if (!DOCUMENT_SCANNER_UI_ENABLED || !Capacitor.isNativePlatform()) {
      try {
        const picked = await pickDocumentsViaBrowserInput();
        if (!picked || picked.length === 0) {
          return { status: "cancelled" };
        }
        return this.ingestWebDocumentFiles(picked, { appendTempUris: opts?.appendTempUris });
      } catch (err) {
        return {
          status: "error",
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    }

    if (!this.documentScannerService) {
      return {
        status: "error",
        reason: "El servicio de escáner documental no está inicializado.",
      };
    }

    const scanRes = await this.documentScannerService.scanDocument({
      source: "document_archive",
      preselectedCategory: opts?.preselectedCategory ?? null,
      appendTempUris: opts?.appendTempUris,
      returnRouteHash: opts?.returnRouteHash ?? null,
      galleryImportAllowed: true,
      pageLimit: remainingPages,
      resultFormats: "JPEG",
      scannerMode: "FULL",
    });

    if (scanRes.status === "cancelled") {
      return { status: "cancelled" };
    }
    if (scanRes.status === "permission_denied") {
      return { status: "permission_denied" };
    }
    if (scanRes.status === "error") {
      return { status: "error", reason: scanRes.reason };
    }

    return {
      status: "ok",
      tempUris: scanRes.media_uris,
      mimeType: "image/jpeg",
      usedFallback: scanRes.usedFallback,
    };
  }

  private async generateThumbnailBytes(
    firstTempUri: string,
    mimeType: string
  ): Promise<Uint8Array | null> {
    if (typeof document === "undefined") {
      return null;
    }

    if (mimeType === "application/pdf") {
      let session: Awaited<ReturnType<typeof openPdfCanvasDocument>> | null = null;
      const canvas = document.createElement("canvas");
      try {
        const file = await this.fileBridge.readAsFile(
          firstTempUri,
          "preview.pdf",
          "application/pdf"
        );
        const bytes = new Uint8Array(await file.arrayBuffer());
        session = await openPdfCanvasDocument(bytes, this.memoryCoordinator);
        if (session.numPages < 1) return null;
        await session.renderPageToCanvas({
          pageNumber: 1,
          canvas,
          targetWidthPx: 320,
        });
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), "image/jpeg", 0.72)
        );
        if (!blob) return null;
        return new Uint8Array(await blob.arrayBuffer());
      } catch {
        return null;
      } finally {
        zeroOutCanvas(canvas);
        if (session) {
          await session.destroy().catch(() => undefined);
        }
      }
    }

    const resolved = await this.fileBridge.resolveDisplayUrl(firstTempUri).catch(() => null);
    if (!resolved) return null;
    const canvas = document.createElement("canvas");
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("No se pudo generar miniatura"));
        el.src = resolved.url;
      });
      const srcW = Math.max(1, img.naturalWidth || img.width);
      const srcH = Math.max(1, img.naturalHeight || img.height);
      const scale = Math.min(1, 320 / srcW);
      const w = Math.max(1, Math.round(srcW * scale));
      const h = Math.max(1, Math.round(srcH * scale));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/jpeg", 0.72)
      );
      if (!blob) return null;
      return new Uint8Array(await blob.arrayBuffer());
    } catch {
      return null;
    } finally {
      zeroOutCanvas(canvas);
      resolved.revoke();
    }
  }

  async saveScannedDocument(input: SaveScannedDocumentInput): Promise<DocumentoWithRelations> {
    const cleanUris = input.tempUris.map((u) => u.trim()).filter(Boolean);
    if (cleanUris.length === 0) {
      throw new Error("SCHEMA_VALIDATION_ERROR: No hay páginas o archivos para guardar.");
    }

    const cleanTitle = input.titulo.trim().slice(0, TEXT_LIMITS.TITLE);
    if (!cleanTitle) {
      throw new Error("SCHEMA_VALIDATION_ERROR: El título del documento es obligatorio.");
    }

    const categoria = DocumentCategorySchema.parse(input.categoria);
    const fechaDocumento = IsoDateSchema.parse(input.fecha_documento);
    const docId = `doc_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const nowIso = new Date().toISOString();

    const isPdf =
      input.mimeType === "application/pdf" ||
      (cleanUris.length === 1 && cleanUris[0]!.toLowerCase().endsWith(".pdf"));

    const targetPaths: string[] = [];
    let filePath: string;
    let pagesJson: string | null = null;
    let multipageDir: string | null = null;

    if (isPdf) {
      filePath = `documentos/${categoria}/${docId}.pdf`;
      targetPaths.push(filePath);
    } else if (cleanUris.length === 1) {
      const ext = inferImageExt(cleanUris[0]!);
      filePath = `documentos/${categoria}/${docId}.${ext}`;
      targetPaths.push(filePath);
    } else {
      multipageDir = `documentos/${categoria}/${docId}`;
      for (let i = 0; i < cleanUris.length; i += 1) {
        const ext = inferImageExt(cleanUris[i]!);
        targetPaths.push(`${multipageDir}/page_${i + 1}.${ext}`);
      }
      filePath = targetPaths[0]!;
      pagesJson = JSON.stringify(targetPaths);
    }

    const writtenPaths: string[] = [];
    let thumbnailPath: string | null = null;

    try {
      for (let i = 0; i < cleanUris.length; i += 1) {
        const srcUri = cleanUris[i]!;
        const destPath = targetPaths[i]!;
        await this.fileBridge.saveDocumentFile(srcUri, destPath);
        writtenPaths.push(destPath);
      }

      const thumbBytes = await this.generateThumbnailBytes(
        cleanUris[0]!,
        isPdf ? "application/pdf" : "image/jpeg"
      ).catch(() => null);
      if (thumbBytes && thumbBytes.byteLength > 0) {
        const candidateThumbPath = `documentos/${categoria}/${docId}_thumb.jpg`;
        try {
          await this.fileBridge.writeDocumentBytes(thumbBytes, candidateThumbPath);
          writtenPaths.push(candidateThumbPath);
          thumbnailPath = candidateThumbPath;
        } catch {
          thumbnailPath = null;
        }
      }

      const row: DocumentoRow = {
        id: docId,
        titulo: cleanTitle,
        categoria,
        file_path: filePath,
        pages_json: pagesJson,
        mime_type: isPdf ? "application/pdf" : "image/jpeg",
        thumbnail_path: thumbnailPath,
        cliente_id: input.cliente_id?.trim() || null,
        obra_id: input.obra_id?.trim() || null,
        fecha_documento: fechaDocumento,
        notas: input.notas?.trim() ? input.notas.trim().slice(0, TEXT_LIMITS.NOTES) : null,
        created_at: nowIso,
        updated_at: nowIso,
      };

      await this.repo.create(row);
    } catch (err) {
      for (let i = writtenPaths.length - 1; i >= 0; i -= 1) {
        await this.fileBridge.deleteDocumentFile(writtenPaths[i]!).catch(() => undefined);
      }
      if (multipageDir) {
        await this.fileBridge.deleteDocumentDirectory(multipageDir).catch(() => undefined);
      }
      throw err;
    }

    await this.fileBridge.deleteTempMediaBatch(cleanUris).catch(() => undefined);

    const saved = await this.repo.getById(docId);
    if (!saved) {
      throw new Error("SQLITE_QUERY_ERROR: No se pudo recuperar el documento guardado.");
    }
    return saved;
  }

  async updateAndMoveDocument(
    doc: DocumentoWithRelations,
    patch: UpdateAndMoveDocumentInput
  ): Promise<DocumentoWithRelations> {
    const cleanTitle = patch.titulo.trim().slice(0, TEXT_LIMITS.TITLE);
    if (!cleanTitle) {
      throw new Error("SCHEMA_VALIDATION_ERROR: El título del documento es obligatorio.");
    }

    const nextCategory = DocumentCategorySchema.parse(patch.categoria);
    const fechaDocumento = IsoDateSchema.parse(patch.fecha_documento);
    const nowIso = new Date().toISOString();
    const cleanNotas = patch.notas?.trim() ? patch.notas.trim().slice(0, TEXT_LIMITS.NOTES) : null;

    if (nextCategory === doc.categoria) {
      return this.repo.update(doc.id, {
        titulo: cleanTitle,
        fecha_documento: fechaDocumento,
        cliente_id: patch.cliente_id?.trim() || null,
        obra_id: patch.obra_id?.trim() || null,
        notas: cleanNotas,
        updated_at: nowIso,
      });
    }

    const oldPages = parseDocumentPages(doc);
    const newPages = oldPages.map((p) => replaceCategoryPrefix(p, doc.categoria, nextCategory));
    const newFilePath = replaceCategoryPrefix(doc.file_path, doc.categoria, nextCategory);
    const newPagesJson = doc.pages_json ? JSON.stringify(newPages) : null;
    const newThumbnailPath = doc.thumbnail_path
      ? replaceCategoryPrefix(doc.thumbnail_path, doc.categoria, nextCategory)
      : null;

    const copiedDestPaths: string[] = [];
    const oldMultipageDir = doc.pages_json ? `documentos/${doc.categoria}/${doc.id}` : null;
    const newMultipageDir = doc.pages_json ? `documentos/${nextCategory}/${doc.id}` : null;

    try {
      for (let i = 0; i < oldPages.length; i += 1) {
        const src = oldPages[i]!;
        const dest = newPages[i]!;
        await this.fileBridge.copyDocumentFile(src, dest);
        copiedDestPaths.push(dest);
      }

      if (doc.thumbnail_path && newThumbnailPath) {
        try {
          await this.fileBridge.copyDocumentFile(doc.thumbnail_path, newThumbnailPath);
          copiedDestPaths.push(newThumbnailPath);
        } catch {
          // Si faltase la miniatura, no bloqueamos el movimiento del documento
        }
      }

      const updated = await this.repo.update(doc.id, {
        titulo: cleanTitle,
        categoria: nextCategory,
        file_path: newFilePath,
        pages_json: newPagesJson,
        thumbnail_path: newThumbnailPath,
        fecha_documento: fechaDocumento,
        cliente_id: patch.cliente_id?.trim() || null,
        obra_id: patch.obra_id?.trim() || null,
        notas: cleanNotas,
        updated_at: nowIso,
      });

      // Borrado best-effort de origen tras commit SQLite exitoso
      for (const oldPath of oldPages) {
        await this.fileBridge.deleteDocumentFile(oldPath).catch(() => undefined);
      }
      if (doc.thumbnail_path) {
        await this.fileBridge.deleteDocumentFile(doc.thumbnail_path).catch(() => undefined);
      }
      if (oldMultipageDir) {
        await this.fileBridge.deleteDocumentDirectory(oldMultipageDir).catch(() => undefined);
      }

      return updated;
    } catch (err) {
      for (let i = copiedDestPaths.length - 1; i >= 0; i -= 1) {
        await this.fileBridge.deleteDocumentFile(copiedDestPaths[i]!).catch(() => undefined);
      }
      if (newMultipageDir) {
        await this.fileBridge.deleteDocumentDirectory(newMultipageDir).catch(() => undefined);
      }
      throw err;
    }
  }

  async deleteDocument(doc: Pick<DocumentoRow, "id" | "categoria" | "file_path" | "pages_json" | "thumbnail_path">): Promise<void> {
    await this.repo.deleteById(doc.id);

    const pages = parseDocumentPages(doc);
    for (const p of pages) {
      await this.fileBridge.deleteDocumentFile(p).catch(() => undefined);
    }
    if (doc.thumbnail_path) {
      await this.fileBridge.deleteDocumentFile(doc.thumbnail_path).catch(() => undefined);
    }
    if (doc.pages_json) {
      await this.fileBridge
        .deleteDocumentDirectory(`documentos/${doc.categoria}/${doc.id}`)
        .catch(() => undefined);
    }
  }

  async shareDocument(doc: Pick<DocumentoRow, "id" | "titulo" | "file_path" | "pages_json" | "mime_type">): Promise<void> {
    const pages = parseDocumentPages(doc);
    if (pages.length === 0) {
      throw new Error("FILE_IO_ERROR: El documento no tiene archivos disponibles para compartir.");
    }

    if (Capacitor.isNativePlatform()) {
      const shareUris: string[] = [];
      for (let i = 0; i < pages.length; i += 1) {
        const relPath = pages[i]!;
        const exportName = buildExportFileName(doc.titulo, relPath, i, pages.length);
        const cacheUri = await this.fileBridge.copyDocumentToShareCache(relPath, exportName);
        shareUris.push(cacheUri);
      }
      await Share.share({
        title: doc.titulo,
        dialogTitle: "Compartir documento",
        files: shareUris,
      });
      return;
    }

    const files: File[] = [];
    for (let i = 0; i < pages.length; i += 1) {
      const relPath = pages[i]!;
      const bytes = await this.fileBridge.readDocumentBytes(relPath);
      const exportName = buildExportFileName(doc.titulo, relPath, i, pages.length);
      const mime = relPath.toLowerCase().endsWith(".pdf")
        ? "application/pdf"
        : relPath.toLowerCase().endsWith(".png")
          ? "image/png"
          : "image/jpeg";
      files.push(new File([new Uint8Array(bytes)], exportName, { type: mime }));
    }

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files })
    ) {
      try {
        await navigator.share({
          title: doc.titulo,
          files,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
      }
    }

    if (typeof document !== "undefined" && typeof URL.createObjectURL === "function") {
      for (const file of files) {
        const url = URL.createObjectURL(file);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = file.name;
        anchor.rel = "noopener";
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    }
  }
}
