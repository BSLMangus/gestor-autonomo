import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FolderInput,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Save,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TEXT_LIMITS } from "../../core/contracts/textLimits";
import type {
  ClientRow,
  DocumentCategory,
  DocumentoWithRelations,
  JobRow,
  LocalFileBridge,
  MemoryCoordinator,
  SqliteExecutor,
} from "../../core/contracts/types";
import { ClientsRepository } from "../../core/db/repositories/clientsRepo";
import { DocumentosRepository } from "../../core/db/repositories/documentosRepo";
import { JobsRepository } from "../../core/db/repositories/jobsRepo";
import { BACK_PRIORITY } from "../../core/navigation/routes";
import { ConfirmDeleteDialog } from "../../ui/ConfirmDeleteDialog";
import {
  openPdfCanvasDocument,
  zeroOutCanvas,
  type PdfCanvasSession,
  type PdfPageBaseSize,
} from "../pdf/pdfCanvasRenderer";
import {
  DOCUMENT_CATEGORIES,
  formatDocumentDateShortEs,
  getDocumentCategoryMeta,
  parseDocumentPages,
} from "./documentCategories";
import type { DocumentStorageService } from "./documentStorageService";

interface DocumentViewerModalProps {
  documentId: string | null;
  executor: SqliteExecutor;
  fileBridge: LocalFileBridge;
  documentStorageService: DocumentStorageService;
  memoryCoordinator?: MemoryCoordinator;
  registerBackHandler?: (priority: number, handler: () => boolean) => () => void;
  onClose: () => void;
  onDocumentUpdated: (updated: DocumentoWithRelations) => Promise<void> | void;
  onDocumentDeleted: (deletedId: string) => Promise<void> | void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.5;

function clampZoom(val: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(val * 100) / 100));
}

function getTouchDistance(touches: React.TouchList): number {
  if (touches.length < 2) return 0;
  const a = touches[0]!;
  const b = touches[1]!;
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

export function DocumentViewerModal({
  documentId,
  executor,
  fileBridge,
  documentStorageService,
  memoryCoordinator,
  registerBackHandler,
  onClose,
  onDocumentUpdated,
  onDocumentDeleted,
}: DocumentViewerModalProps) {
  const [doc, setDoc] = useState<DocumentoWithRelations | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [imageUrls, setImageUrls] = useState<Array<{ path: string; url: string; revoke: () => void }>>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [settledZoom, setSettledZoom] = useState(1);

  const [pdfPageSizes, setPdfPageSizes] = useState<PdfPageBaseSize[]>([]);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const pdfSessionRef = useRef<PdfCanvasSession | null>(null);
  const pdfCanvasRefs = useRef<Array<HTMLCanvasElement | null>>([]);
  const pdfViewportRef = useRef<HTMLDivElement | null>(null);
  const [pdfFitWidth, setPdfFitWidth] = useState(340);

  const [editing, setEditing] = useState(false);
  const [editTitulo, setEditTitulo] = useState("");
  const [editCategoria, setEditCategoria] = useState<DocumentCategory>("otros");
  const [editFecha, setEditFecha] = useState("");
  const [editClienteId, setEditClienteId] = useState("");
  const [editObraId, setEditObraId] = useState("");
  const [editNotas, setEditNotas] = useState("");
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [jobs, setJobs] = useState<JobRow[]>([]);

  const [savingEdit, setSavingEdit] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const pinchRef = useRef<{ initialDist: number; initialZoom: number } | null>(null);

  // Cargar documento desde SQLite
  useEffect(() => {
    if (!documentId) {
      setDoc(null);
      setLoadError(null);
      setActionError(null);
      setEditing(false);
      setDeleteDialogOpen(false);
      setZoom(1);
      setSettledZoom(1);
      setCurrentPage(1);
      return;
    }

    let active = true;
    setLoadingDoc(true);
    setLoadError(null);
    setActionError(null);
    setEditing(false);
    setCurrentPage(1);
    setZoom(1);
    setSettledZoom(1);

    new DocumentosRepository(executor)
      .getById(documentId)
      .then((loaded) => {
        if (!active) return;
        if (!loaded) {
          setLoadError("El documento ya no existe en la base de datos.");
          setDoc(null);
          return;
        }
        setDoc(loaded);
        setEditTitulo(loaded.titulo);
        setEditCategoria(loaded.categoria);
        setEditFecha(loaded.fecha_documento);
        setEditClienteId(loaded.cliente_id ?? "");
        setEditObraId(loaded.obra_id ?? "");
        setEditNotas(loaded.notas ?? "");
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : "No se pudo abrir el documento.");
      })
      .finally(() => {
        if (active) setLoadingDoc(false);
      });

    return () => {
      active = false;
    };
  }, [documentId, executor]);

  // Cargar clientes y obras al abrir edición
  useEffect(() => {
    if (!editing) return;
    let active = true;
    Promise.all([
      new ClientsRepository(executor).listPaginated({ limit: 100, offset: 0 }),
      new JobsRepository(executor).listAll(),
    ])
      .then(([cRes, allJobs]) => {
        if (!active) return;
        setClients(cRes.items);
        setJobs(allJobs);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [editing, executor]);

  const isPdf = Boolean(
    doc &&
      (doc.mime_type === "application/pdf" ||
        doc.file_path.toLowerCase().endsWith(".pdf"))
  );

  const pagePaths = useMemo(() => (doc ? parseDocumentPages(doc) : []), [doc]);
  const pagePathsKey = pagePaths.join("|");

  // Resolver URLs de imágenes almacenadas en Directory.Data sin base64
  useEffect(() => {
    if (!doc || isPdf) {
      setImageUrls((prev) => {
        for (const item of prev) item.revoke();
        return [];
      });
      return;
    }

    let cancelled = false;
    const revokers: Array<() => void> = [];

    const load = async () => {
      const next: Array<{ path: string; url: string; revoke: () => void }> = [];
      for (const relPath of pagePaths) {
        const resolved = await fileBridge.resolveDocumentDisplayUrl(relPath).catch(() => null);
        if (cancelled) {
          resolved?.revoke();
          return;
        }
        if (resolved) {
          revokers.push(resolved.revoke);
          next.push({ path: relPath, url: resolved.url, revoke: resolved.revoke });
        }
      }
      if (!cancelled) {
        setImageUrls(next);
      } else {
        for (const r of revokers) r();
      }
    };

    void load();

    return () => {
      cancelled = true;
      for (const r of revokers) r();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, pagePathsKey, isPdf, fileBridge]);

  // Medir ancho del visor PDF
  useEffect(() => {
    if (!doc || !isPdf) return;
    const measure = () => {
      const w = pdfViewportRef.current?.clientWidth ?? 340;
      setPdfFitWidth(Math.max(240, Math.min(760, w - 24)));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [doc, isPdf]);

  useEffect(() => {
    if (!doc || !isPdf) return;
    const timer = setTimeout(() => setSettledZoom(zoom), 160);
    return () => clearTimeout(timer);
  }, [doc, isPdf, zoom]);

  const docFilePath = doc?.file_path ?? null;

  // Cargar PDF desde Directory.Data mediante pdfjs-dist (cero pantalla en blanco)
  useEffect(() => {
    if (!docFilePath || !isPdf) {
      setPdfPageSizes([]);
      setPdfError(null);
      return;
    }
    let cancelled = false;
    setPdfLoading(true);
    setPdfError(null);
    setPdfPageSizes([]);

    const loadPdf = async () => {
      try {
        const prev = pdfSessionRef.current;
        pdfSessionRef.current = null;
        if (prev) await prev.destroy();
        for (const c of pdfCanvasRefs.current) zeroOutCanvas(c);
        pdfCanvasRefs.current = [];

        const bytes = await fileBridge.readDocumentBytes(docFilePath);
        if (cancelled) return;
        const session = await openPdfCanvasDocument(bytes, memoryCoordinator);
        if (cancelled) {
          await session.destroy();
          return;
        }
        pdfSessionRef.current = session;
        const sizes: PdfPageBaseSize[] = [];
        for (let p = 1; p <= session.numPages; p += 1) {
          if (cancelled) return;
          sizes.push(await session.getPageBaseSize(p));
        }
        if (!cancelled) {
          setPdfPageSizes(sizes);
          setCurrentPage(1);
        }
      } catch (err) {
        if (!cancelled) {
          setPdfError(
            err instanceof Error ? err.message : "No se pudo cargar el documento PDF."
          );
        }
      } finally {
        if (!cancelled) setPdfLoading(false);
      }
    };

    void loadPdf();

    return () => {
      cancelled = true;
      const activeSession = pdfSessionRef.current;
      pdfSessionRef.current = null;
      if (activeSession) {
        void activeSession.destroy();
      }
      for (const c of pdfCanvasRefs.current) zeroOutCanvas(c);
      pdfCanvasRefs.current = [];
    };
  }, [doc?.id, docFilePath, isPdf, fileBridge, memoryCoordinator]);

  useEffect(() => {
    const session = pdfSessionRef.current;
    if (!doc || !isPdf || !session || pdfPageSizes.length === 0) return;
    const canvas = pdfCanvasRefs.current[currentPage - 1];
    if (!canvas) return;
    const controller = new AbortController();
    void session
      .renderPageToCanvas({
        pageNumber: currentPage,
        canvas,
        targetWidthPx: Math.round(pdfFitWidth * settledZoom),
        signal: controller.signal,
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [doc, isPdf, pdfPageSizes, currentPage, pdfFitWidth, settledZoom]);

  // Botón Atrás Android y Escape
  useEffect(() => {
    if (!documentId || !registerBackHandler) return;
    return registerBackHandler(BACK_PRIORITY.DOCUMENT_VIEWER, () => {
      if (deleteDialogOpen || deleting || savingEdit) return true;
      if (editing) {
        setEditing(false);
        return true;
      }
      onClose();
      return true;
    });
  }, [documentId, registerBackHandler, deleteDialogOpen, deleting, savingEdit, editing, onClose]);

  useEffect(() => {
    if (!documentId || typeof window === "undefined") return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !deleteDialogOpen && !deleting) {
        ev.preventDefault();
        if (editing) setEditing(false);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [documentId, deleteDialogOpen, deleting, editing, onClose]);

  const handleShare = useCallback(async () => {
    if (!doc || sharing) return;
    setActionError(null);
    setSharing(true);
    try {
      await documentStorageService.shareDocument(doc);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "No se pudo compartir el documento."
      );
    } finally {
      setSharing(false);
    }
  }, [doc, sharing, documentStorageService]);

  const handleSaveEdit = async () => {
    if (!doc || !editTitulo.trim() || savingEdit) return;
    setActionError(null);
    setSavingEdit(true);
    try {
      const updated = await documentStorageService.updateAndMoveDocument(doc, {
        titulo: editTitulo.trim(),
        categoria: editCategoria,
        fecha_documento: editFecha,
        cliente_id: editClienteId || null,
        obra_id: editObraId || null,
        notas: editNotas.trim() || null,
      });
      setDoc(updated);
      setEditing(false);
      await onDocumentUpdated(updated);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "No se pudieron guardar los cambios."
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!doc || deleting) return;
    setDeleting(true);
    setActionError(null);
    try {
      await documentStorageService.deleteDocument(doc);
      setDeleteDialogOpen(false);
      await onDocumentDeleted(doc.id);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "No se pudo eliminar el documento."
      );
      setDeleteDialogOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  if (!documentId) return null;

  const catMeta = doc ? getDocumentCategoryMeta(doc.categoria) : null;
  const totalPages = isPdf
    ? Math.max(1, pdfPageSizes.length)
    : Math.max(1, pagePaths.length);
  const currentRelPath = pagePaths[currentPage - 1];
  const currentImageEntry = currentRelPath
    ? imageUrls.find((item) => item.path === currentRelPath)
    : undefined;

  return (
    <>
      <div
        data-testid="document-viewer-modal"
        role="dialog"
        aria-modal="true"
        aria-label={doc ? `Visor: ${doc.titulo}` : "Visor de documento"}
        className="fixed inset-0 z-[85] flex flex-col bg-[#24201C] text-[#2C2621] font-sans"
      >
        {/* Barra superior */}
        <header className="shrink-0 border-b border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2.5 pt-safe shadow-sm">
          <div className="mx-auto max-w-4xl space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="doc-viewer-close-btn"
                onClick={onClose}
                aria-label="Cerrar visor"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] text-[#2C2621] hover:bg-[#EFECE4] cursor-pointer"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </button>

              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-bold text-[#2C2621]">
                  {doc?.titulo ?? "Cargando documento..."}
                </h2>
                {doc && catMeta && (
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-[#6B6860]">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${catMeta.badgeClass}`}>
                      {catMeta.label}
                    </span>
                    <span>{formatDocumentDateShortEs(doc.fecha_documento)}</span>
                    {doc.cliente_name && <span>· {doc.cliente_name}</span>}
                    {doc.obra_code && <span>· {doc.obra_code}</span>}
                  </div>
                )}
              </div>

              {doc && (
                <span className="shrink-0 rounded-lg border border-[#E5DFD2] bg-[#F5F1E6] px-2 py-1 text-[11px] font-semibold tabular-nums text-[#2C2621]">
                  Pág. {Math.min(currentPage, totalPages)}/{totalPages}
                </span>
              )}
            </div>

            {doc && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="doc-viewer-share-btn"
                  disabled={sharing}
                  onClick={() => void handleShare()}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] px-3 text-xs font-semibold text-white hover:bg-[#D04B00] disabled:opacity-50 cursor-pointer"
                >
                  <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{sharing ? "Preparando..." : "Compartir"}</span>
                </button>

                <button
                  type="button"
                  data-testid="doc-viewer-edit-btn"
                  onClick={() => setEditing((prev) => !prev)}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold cursor-pointer ${
                    editing
                      ? "border-[#EA580C] bg-[#FFD6B0] text-[#4A2500]"
                      : "border-[#E5DFD2] bg-[#F5F1E6] text-[#2C2621] hover:bg-[#EFECE4]"
                  }`}
                >
                  {editing ? (
                    <>
                      <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Cerrar edición</span>
                    </>
                  ) : (
                    <>
                      <Pencil className="h-4 w-4 shrink-0 text-[#4B7094]" aria-hidden="true" />
                      <span>Editar / Mover</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  data-testid="doc-viewer-delete-btn"
                  onClick={() => setDeleteDialogOpen(true)}
                  aria-label="Eliminar documento"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DC2626]/25 bg-[#FAD2D8]/75 text-[#DC2626] hover:bg-[#FAD2D8] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {actionError && (
              <div
                role="alert"
                className="rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8] px-3 py-2 text-[11px] font-medium text-[#5A121C]"
              >
                {actionError}
              </div>
            )}
          </div>
        </header>

        {/* Panel de edición y cambio de subcarpeta */}
        {doc && editing && (
          <div className="shrink-0 max-h-[55vh] overflow-y-auto border-b border-[#E5DFD2] bg-[#FFFDF7] px-4 py-3 shadow-md">
            <div className="mx-auto max-w-md space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#2C2621]">
                <FolderInput className="h-4 w-4 text-[#EA580C]" aria-hidden="true" />
                <span>Editar datos y mover de carpeta</span>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#6B6860] mb-1">
                  Subcarpeta
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {DOCUMENT_CATEGORIES.map((cat) => {
                    const active = editCategoria === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        data-testid={`doc-viewer-move-cat-${cat.id}`}
                        onClick={() => setEditCategoria(cat.id)}
                        className={`min-h-[38px] rounded-xl border px-2 text-[11px] font-semibold truncate cursor-pointer ${
                          active
                            ? `${cat.cardClass} border-[#EA580C] text-[#2C2621]`
                            : "border-[#E5DFD2] bg-[#FAF9F5] text-[#6B6860]"
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-semibold text-[#6B6860] mb-1">
                    Título
                  </label>
                  <input
                    type="text"
                    data-testid="doc-viewer-edit-title-input"
                    maxLength={TEXT_LIMITS.TITLE}
                    value={editTitulo}
                    onChange={(e) => setEditTitulo(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl border border-[#E5DFD2] bg-[#FAF9F5] px-3 text-xs text-[#2C2621]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#6B6860] mb-1">
                    Fecha
                  </label>
                  <input
                    type="date"
                    value={editFecha}
                    onChange={(e) => setEditFecha(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl border border-[#E5DFD2] bg-[#FAF9F5] px-3 text-xs text-[#2C2621]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-semibold text-[#6B6860] mb-1">
                    Cliente
                  </label>
                  <select
                    value={editClienteId}
                    onChange={(e) => setEditClienteId(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl border border-[#E5DFD2] bg-[#FAF9F5] px-2.5 text-xs text-[#2C2621]"
                  >
                    <option value="">Sin cliente</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#6B6860] mb-1">
                    Obra
                  </label>
                  <select
                    value={editObraId}
                    onChange={(e) => setEditObraId(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl border border-[#E5DFD2] bg-[#FAF9F5] px-2.5 text-xs text-[#2C2621]"
                  >
                    <option value="">Sin obra</option>
                    {jobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.job_code} · {j.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#6B6860] mb-1">
                  Notas
                </label>
                <textarea
                  rows={2}
                  maxLength={TEXT_LIMITS.NOTES}
                  value={editNotas}
                  onChange={(e) => setEditNotas(e.target.value)}
                  className="w-full rounded-xl border border-[#E5DFD2] bg-[#FAF9F5] p-2 text-xs text-[#2C2621]"
                />
              </div>

              <button
                type="button"
                data-testid="doc-viewer-save-edit-btn"
                disabled={!editTitulo.trim() || savingEdit}
                onClick={() => void handleSaveEdit()}
                className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#059669] px-4 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>{savingEdit ? "Guardando cambios..." : "Guardar cambios"}</span>
              </button>
            </div>
          </div>
        )}

        {/* Visor principal a pantalla completa */}
        <div
          ref={pdfViewportRef}
          onTouchStart={(e) => {
            if (e.touches.length === 2) {
              pinchRef.current = {
                initialDist: getTouchDistance(e.touches),
                initialZoom: zoom,
              };
            }
          }}
          onTouchMove={(e) => {
            if (e.touches.length === 2 && pinchRef.current && pinchRef.current.initialDist > 0) {
              const dist = getTouchDistance(e.touches);
              if (dist > 0) {
                setZoom(
                  clampZoom(pinchRef.current.initialZoom * (dist / pinchRef.current.initialDist))
                );
              }
            }
          }}
          onTouchEnd={(e) => {
            if (e.touches.length < 2) pinchRef.current = null;
          }}
          onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2))}
          className="relative flex-1 overflow-auto p-3 flex items-center justify-center"
          style={{ touchAction: "pan-x pan-y" }}
        >
          {loadingDoc && (
            <div className="flex flex-col items-center gap-2 text-[#FFFDF7]">
              <Loader2 className="h-8 w-8 animate-spin text-[#EA580C]" />
              <span className="text-xs text-[#EFECE4]">Abriendo documento...</span>
            </div>
          )}

          {!loadingDoc && loadError && (
            <div className="max-w-sm rounded-2xl bg-[#FFFDF7] p-5 text-center space-y-2">
              <p className="text-sm font-bold text-[#DC2626]">No se pudo abrir</p>
              <p className="text-xs text-[#6B6860]">{loadError}</p>
            </div>
          )}

          {!loadingDoc && doc && isPdf && (
            pdfLoading ? (
              <div className="flex flex-col items-center gap-2 text-[#FFFDF7]">
                <Loader2 className="h-8 w-8 animate-spin text-[#EA580C]" />
                <span className="text-xs text-[#EFECE4]">Renderizando PDF...</span>
              </div>
            ) : pdfError ? (
              <div className="max-w-sm rounded-2xl bg-[#FFFDF7] p-5 text-center space-y-2">
                <p className="text-sm font-bold text-[#DC2626]">Error al renderizar PDF</p>
                <p className="text-xs text-[#6B6860]">{pdfError}</p>
              </div>
            ) : (
              pdfPageSizes[currentPage - 1] && (
                <div
                  className="shrink-0 overflow-hidden rounded bg-white shadow-2xl"
                  style={{
                    width: `${Math.round(pdfFitWidth * zoom)}px`,
                    height: `${Math.round(
                      pdfFitWidth *
                        zoom *
                        (pdfPageSizes[currentPage - 1]!.height /
                          Math.max(1, pdfPageSizes[currentPage - 1]!.width))
                    )}px`,
                  }}
                >
                  <canvas
                    ref={(el) => {
                      pdfCanvasRefs.current[currentPage - 1] = el;
                    }}
                    className="block h-full w-full"
                  />
                </div>
              )
            )
          )}

          {!loadingDoc && doc && !isPdf && (
            currentImageEntry ? (
              <img
                src={currentImageEntry.url}
                alt={`${doc.titulo} - página ${currentPage}`}
                className="max-w-none rounded-lg object-contain shadow-2xl transition-transform duration-150"
                style={{
                  width: `${Math.round(zoom * 100)}%`,
                  maxHeight: zoom === 1 ? "72vh" : "none",
                }}
              />
            ) : (
              <div className="flex flex-col items-center gap-2 text-[#EFECE4]">
                <Loader2 className="h-7 w-7 animate-spin text-[#EA580C]" />
                <span className="text-xs">Cargando imagen...</span>
              </div>
            )
          )}
        </div>

        {/* Controles flotantes inferiores de página y zoom */}
        {doc && !loadingDoc && !loadError && (
          <div className="shrink-0 border-t border-white/10 bg-[#2C2621] px-4 py-2.5 pb-safe text-[#FFFDF7]">
            <div className="mx-auto flex max-w-md items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  aria-label="Página anterior"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-1 text-xs font-semibold tabular-nums">
                  {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Página siguiente"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={zoom <= MIN_ZOOM}
                  onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
                  aria-label="Alejar"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 cursor-pointer"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="min-w-[48px] rounded-xl px-2 py-1 text-xs font-bold tabular-nums hover:bg-white/15 cursor-pointer"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  disabled={zoom >= MAX_ZOOM}
                  onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
                  aria-label="Acercar"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <ConfirmDeleteDialog
        open={deleteDialogOpen}
        dialogTestId="confirm-delete-document-dialog"
        confirmTestId="confirm-delete-document-btn"
        cancelTestId="cancel-delete-document-btn"
        zIndexClass="z-[95]"
        backPriority={BACK_PRIORITY.CONFIRM_DIALOG_TOP}
        title="Eliminar documento"
        description={`¿Seguro que quieres eliminar «${doc?.titulo ?? "este documento"}»? Se borrarán el registro y los archivos guardados en el dispositivo.`}
        confirmLabel="Sí, eliminar"
        busy={deleting}
        registerBackHandler={registerBackHandler}
        onCancel={() => {
          if (!deleting) setDeleteDialogOpen(false);
        }}
        onConfirm={handleConfirmDelete}
      />
    </>
  );
}
