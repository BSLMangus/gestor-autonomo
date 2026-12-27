import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Minus,
  Plus,
  PlusCircle,
  RefreshCw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DOCUMENT_SCANNER_UI_ENABLED } from "../../core/config/featureFlags";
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
import { JobsRepository } from "../../core/db/repositories/jobsRepo";
import { getLocalTodayIso } from "../../core/fiscal/dateQuarter";
import { BACK_PRIORITY } from "../../core/navigation/routes";
import { ConfirmDeleteDialog } from "../../ui/ConfirmDeleteDialog";
import { useIsDesktopWeb } from "../../ui/useIsDesktopWeb";
import {
  openPdfCanvasDocument,
  zeroOutCanvas,
  type PdfCanvasSession,
  type PdfPageBaseSize,
} from "../pdf/pdfCanvasRenderer";
import {
  buildDefaultDocumentTitle,
  DOCUMENT_CATEGORIES,
} from "./documentCategories";
import {
  MAX_DOCUMENT_PAGES,
  type DocumentStorageService,
} from "./documentStorageService";

export interface ScannedDocumentDraft {
  tempUris: string[];
  mimeType: string;
  preselectedCategory: DocumentCategory | null;
  suggestedFileName?: string;
}

interface DocumentPreviewModalProps {
  draft: ScannedDocumentDraft | null;
  executor: SqliteExecutor;
  fileBridge: LocalFileBridge;
  documentStorageService: DocumentStorageService;
  memoryCoordinator?: MemoryCoordinator;
  busyCapture?: boolean;
  registerBackHandler?: (priority: number, handler: () => boolean) => () => void;
  onRetake: (currentCategory: DocumentCategory | null) => Promise<void> | void;
  onAddPage: (currentCategory: DocumentCategory | null) => Promise<void> | void;
  onRemovePage: (index: number) => Promise<void> | void;
  onDiscardConfirmed: () => Promise<void> | void;
  onSaved: (savedDoc: DocumentoWithRelations) => Promise<void> | void;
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

export function DocumentPreviewModal({
  draft,
  executor,
  fileBridge,
  documentStorageService,
  memoryCoordinator,
  busyCapture = false,
  registerBackHandler,
  onRetake,
  onAddPage,
  onRemovePage,
  onDiscardConfirmed,
  onSaved,
}: DocumentPreviewModalProps) {
  const isDesktopWeb = useIsDesktopWeb();
  const useUploadCopy = isDesktopWeb || !DOCUMENT_SCANNER_UI_ENABLED;
  const isPdf = Boolean(
    draft &&
      (draft.mimeType === "application/pdf" ||
        draft.tempUris[0]?.toLowerCase().endsWith(".pdf"))
  );

  const [selectedCategory, setSelectedCategory] = useState<DocumentCategory | null>(null);
  const [titulo, setTitulo] = useState("");
  const [titleManuallyEdited, setTitleManuallyEdited] = useState(false);
  const [fechaDocumento, setFechaDocumento] = useState<string>(() => getLocalTodayIso());
  const [clienteId, setClienteId] = useState<string>("");
  const [obraId, setObraId] = useState<string>("");
  const [notas, setNotas] = useState<string>("");

  const [clients, setClients] = useState<ClientRow[]>([]);
  const [jobs, setJobs] = useState<JobRow[]>([]);

  const [imageUrls, setImageUrls] = useState<Array<{ uri: string; url: string; revoke: () => void }>>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [settledZoom, setSettledZoom] = useState(1);

  const [pdfPageSizes, setPdfPageSizes] = useState<PdfPageBaseSize[]>([]);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const pdfSessionRef = useRef<PdfCanvasSession | null>(null);
  const pdfCanvasRefs = useRef<Array<HTMLCanvasElement | null>>([]);
  const pdfViewportRef = useRef<HTMLDivElement | null>(null);
  const [pdfFitWidth, setPdfFitWidth] = useState(320);

  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveLockRef = useRef(false);
  const pinchRef = useRef<{ initialDist: number; initialZoom: number } | null>(null);
  const draftInitSignatureRef = useRef<string | null>(null);

  // Cargar clientes y obras para vinculación opcional
  useEffect(() => {
    if (!draft) return;
    let active = true;
    Promise.all([
      new ClientsRepository(executor).listPaginated({ limit: 100, offset: 0 }),
      new JobsRepository(executor).listAll(),
    ])
      .then(([clientsRes, allJobs]) => {
        if (!active) return;
        setClients(clientsRes.items);
        setJobs(allJobs);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [draft, executor]);

  // Inicializar formulario al abrir un nuevo borrador (sin resetear si solo se añaden/quitan páginas)
  useEffect(() => {
    if (!draft) {
      draftInitSignatureRef.current = null;
      setSelectedCategory(null);
      setTitulo("");
      setTitleManuallyEdited(false);
      setClienteId("");
      setObraId("");
      setNotas("");
      setSaveError(null);
      setDiscardDialogOpen(false);
      setCurrentPage(1);
      setZoom(1);
      setSettledZoom(1);
      return;
    }

    if (draftInitSignatureRef.current === null) {
      draftInitSignatureRef.current = "active";
      const today = getLocalTodayIso();
      setFechaDocumento(today);
      const initialCat = draft.preselectedCategory ?? null;
      setSelectedCategory(initialCat);
      if (draft.suggestedFileName?.trim()) {
        setTitulo(draft.suggestedFileName.trim().slice(0, TEXT_LIMITS.TITLE));
        setTitleManuallyEdited(true);
      } else if (initialCat) {
        setTitulo(buildDefaultDocumentTitle(initialCat, today));
        setTitleManuallyEdited(false);
      } else {
        setTitulo("");
        setTitleManuallyEdited(false);
      }
      setClienteId("");
      setObraId("");
      setNotas("");
      setSaveError(null);
      setCurrentPage(1);
      setZoom(1);
    } else if (
      draft.preselectedCategory &&
      !selectedCategory
    ) {
      setSelectedCategory(draft.preselectedCategory);
      if (!titleManuallyEdited) {
        setTitulo(buildDefaultDocumentTitle(draft.preselectedCategory, fechaDocumento));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  // Mantener currentPage dentro de límites cuando se añaden o quitan páginas
  const totalPages = isPdf
    ? Math.max(1, pdfPageSizes.length)
    : Math.max(1, draft?.tempUris.length ?? 1);

  useEffect(() => {
    if (!draft) return;
    if (!isPdf) {
      setCurrentPage((prev) => Math.max(1, Math.min(prev, Math.max(1, draft.tempUris.length))));
    }
  }, [draft, isPdf]);

  // Resolver URLs de imágenes temporales para previsualización sin base64 en estado
  const tempUrisKey = draft ? draft.tempUris.join("|") : "";
  useEffect(() => {
    if (!draft || isPdf) {
      setImageUrls((prev) => {
        for (const item of prev) item.revoke();
        return [];
      });
      return;
    }
    let cancelled = false;
    const revokers: Array<() => void> = [];

    const load = async () => {
      const next: Array<{ uri: string; url: string; revoke: () => void }> = [];
      for (const uri of draft.tempUris) {
        const resolved = await fileBridge.resolveDisplayUrl(uri).catch(() => null);
        if (cancelled) {
          resolved?.revoke();
          return;
        }
        if (resolved) {
          revokers.push(resolved.revoke);
          next.push({ uri, url: resolved.url, revoke: resolved.revoke });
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
  }, [tempUrisKey, isPdf, fileBridge]);

  // Debounce zoom para re-renderizar PDF con nitidez
  useEffect(() => {
    if (!draft || !isPdf) return;
    const timer = setTimeout(() => setSettledZoom(zoom), 160);
    return () => clearTimeout(timer);
  }, [draft, isPdf, zoom]);

  // Medir ancho disponible del visor PDF
  useEffect(() => {
    if (!draft || !isPdf) return;
    const measure = () => {
      const w = pdfViewportRef.current?.clientWidth ?? 340;
      setPdfFitWidth(Math.max(240, Math.min(680, w - 24)));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [draft, isPdf]);

  // Cargar sesión PDF cuando el archivo seleccionado en web sea PDF
  const pdfTempUri = isPdf ? draft?.tempUris[0] ?? null : null;
  useEffect(() => {
    if (!pdfTempUri) {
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

        const file = await fileBridge.readAsFile(pdfTempUri, "preview.pdf", "application/pdf");
        if (cancelled) return;
        const bytes = new Uint8Array(await file.arrayBuffer());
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
            err instanceof Error ? err.message : "No se pudo previsualizar el archivo PDF."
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
  }, [pdfTempUri, fileBridge, memoryCoordinator]);

  // Renderizar página actual del PDF
  useEffect(() => {
    const session = pdfSessionRef.current;
    if (!isPdf || !session || pdfPageSizes.length === 0) return;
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
  }, [isPdf, pdfPageSizes, currentPage, pdfFitWidth, settledZoom]);

  // Botón físico Atrás en Android
  useEffect(() => {
    if (!draft || !registerBackHandler) return;
    return registerBackHandler(BACK_PRIORITY.DOCUMENT_PREVIEW, () => {
      if (discardDialogOpen || saving || busyCapture) return true;
      setDiscardDialogOpen(true);
      return true;
    });
  }, [draft, registerBackHandler, discardDialogOpen, saving, busyCapture]);

  const handleSelectCategory = useCallback(
    (category: DocumentCategory) => {
      setSelectedCategory(category);
      setSaveError(null);
      if (!titleManuallyEdited || titulo.trim().length === 0) {
        setTitulo(buildDefaultDocumentTitle(category, fechaDocumento));
        setTitleManuallyEdited(false);
      }
    },
    [titleManuallyEdited, titulo, fechaDocumento]
  );

  const handleDateChange = (nextDate: string) => {
    setFechaDocumento(nextDate);
    if (selectedCategory && !titleManuallyEdited) {
      setTitulo(buildDefaultDocumentTitle(selectedCategory, nextDate));
    }
  };

  const handleSelectJob = (nextJobId: string) => {
    setObraId(nextJobId);
    if (nextJobId && !clienteId) {
      const matched = jobs.find((j) => j.id === nextJobId);
      if (matched?.client_id) {
        setClienteId(matched.client_id);
      }
    }
  };

  const handleSave = async () => {
    if (!draft || !selectedCategory || !titulo.trim() || saving || saveLockRef.current) return;
    saveLockRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await documentStorageService.saveScannedDocument({
        tempUris: draft.tempUris,
        mimeType: draft.mimeType,
        titulo: titulo.trim(),
        categoria: selectedCategory,
        fecha_documento: fechaDocumento,
        cliente_id: clienteId || null,
        obra_id: obraId || null,
        notas: notas.trim() || null,
      });
      await onSaved(saved);
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : "No se pudo guardar el documento en el almacenamiento local."
      );
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  };

  const currentImageEntry = useMemo(() => {
    if (isPdf || !draft) return null;
    const uri = draft.tempUris[currentPage - 1];
    if (!uri) return null;
    return imageUrls.find((item) => item.uri === uri) ?? null;
  }, [isPdf, draft, currentPage, imageUrls]);

  if (!draft) return null;

  const canSave = Boolean(selectedCategory && titulo.trim().length > 0 && !saving && !busyCapture);
  const canAddMorePages = !isPdf && draft.tempUris.length < MAX_DOCUMENT_PAGES;

  return (
    <>
      <div
        data-testid="scanned-document-preview-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Vista previa y clasificación del documento"
        className="fixed inset-0 z-[85] flex flex-col bg-[#F9F7F2] text-[#2C2621] font-sans"
      >
        {/* Cabecera */}
        <header className="shrink-0 border-b border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2.5 pt-safe shadow-xs">
          <div className="mx-auto flex max-w-md items-center justify-between gap-2">
            <button
              type="button"
              data-testid="scanned-preview-discard-header-btn"
              disabled={saving || busyCapture}
              onClick={() => setDiscardDialogOpen(true)}
              aria-label={useUploadCopy ? "Descartar documento" : "Descartar escaneo"}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] text-[#2C2621] hover:bg-[#EFECE4] cursor-pointer disabled:opacity-50"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[15px] font-bold text-[#2C2621]">
                Revisar y guardar documento
              </h2>
              <p className="truncate text-[11px] text-[#6B6860]">
                {isPdf
                  ? `Documento PDF · ${totalPages} pág.`
                  : useUploadCopy
                    ? `${draft.tempUris.length} ${draft.tempUris.length === 1 ? "página lista" : "páginas listas"}`
                    : `${draft.tempUris.length} ${draft.tempUris.length === 1 ? "página escaneada" : "páginas escaneadas"}`}
              </p>
            </div>

            <span className="shrink-0 rounded-full border border-[#E5DFD2] bg-[#F5F1E6] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#2C2621]">
              Pág. {Math.min(currentPage, totalPages)} / {totalPages}
            </span>
          </div>
        </header>

        {/* Cuerpo scrollable */}
        <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3 space-y-4">
          <div className="mx-auto max-w-md space-y-4 pb-6">
            {/* Visor grande con zoom y navegación de páginas */}
            <section className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#24201C] overflow-hidden">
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
                className="relative flex min-h-[260px] max-h-[42vh] items-center justify-center overflow-auto p-3"
                style={{ touchAction: "pan-x pan-y" }}
              >
                {isPdf ? (
                  pdfLoading ? (
                    <div className="flex flex-col items-center gap-2 text-[#FFFDF7]">
                      <Loader2 className="h-7 w-7 animate-spin text-[#EA580C]" />
                      <span className="text-xs text-[#EFECE4]">Renderizando PDF...</span>
                    </div>
                  ) : pdfError ? (
                    <div className="rounded-xl bg-[#FFFDF7] p-4 text-center text-xs text-[#DC2626]">
                      {pdfError}
                    </div>
                  ) : (
                    pdfPageSizes[currentPage - 1] && (
                      <div
                        className="shrink-0 overflow-hidden rounded bg-white shadow-lg"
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
                ) : currentImageEntry ? (
                  <img
                    src={currentImageEntry.url}
                    alt={
                      useUploadCopy
                        ? `Página ${currentPage} del documento`
                        : `Página ${currentPage} del documento escaneado`
                    }
                    className="max-w-none rounded-lg object-contain shadow-lg transition-transform duration-150"
                    style={{
                      width: `${Math.round(zoom * 100)}%`,
                      maxHeight: zoom === 1 ? "38vh" : "none",
                    }}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-[#EFECE4]">
                    <Loader2 className="h-6 w-6 animate-spin text-[#EA580C]" />
                    <span className="text-xs">Cargando vista previa...</span>
                  </div>
                )}
              </div>

              {/* Barra inferior del visor: paginación + zoom + eliminar página */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#2C2621] px-3 py-2 text-[#FFFDF7]">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    aria-label="Página anterior"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="px-1.5 text-xs font-semibold tabular-nums">
                    {currentPage}/{totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    aria-label="Página siguiente"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={zoom <= MIN_ZOOM}
                    onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
                    aria-label="Alejar vista previa"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 cursor-pointer"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="min-w-[44px] rounded-lg px-1.5 py-1 text-[11px] font-bold tabular-nums hover:bg-white/15 cursor-pointer"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    disabled={zoom >= MAX_ZOOM}
                    onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
                    aria-label="Acercar vista previa"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                {!isPdf && draft.tempUris.length > 1 && (
                  <button
                    type="button"
                    data-testid="scanned-preview-remove-page-btn"
                    disabled={saving || busyCapture}
                    onClick={() => void onRemovePage(currentPage - 1)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#DC2626]/85 px-2.5 text-[11px] font-semibold text-white hover:bg-[#DC2626] disabled:opacity-40 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Quitar pág.</span>
                  </button>
                )}
              </div>

              {/* Tira de miniaturas si hay varias páginas de imagen */}
              {!isPdf && draft.tempUris.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto border-t border-white/10 bg-[#24201C] px-3 py-2">
                  {draft.tempUris.map((uri, idx) => {
                    const entry = imageUrls.find((item) => item.uri === uri);
                    const isSelected = currentPage === idx + 1;
                    return (
                      <button
                        key={uri}
                        type="button"
                        onClick={() => setCurrentPage(idx + 1)}
                        className={`relative h-12 w-10 shrink-0 overflow-hidden rounded-lg border-2 cursor-pointer ${
                          isSelected ? "border-[#EA580C]" : "border-white/20 opacity-70"
                        }`}
                      >
                        {entry ? (
                          <img
                            src={entry.url}
                            alt={`Miniatura página ${idx + 1}`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-[10px] text-white">
                            {idx + 1}
                          </span>
                        )}
                        <span className="absolute bottom-0 right-0 rounded-tl bg-[#2C2621]/85 px-1 text-[9px] font-bold text-white">
                          {idx + 1}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Botones de revisión: Repetir / Añadir página / Descartar */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                data-testid="scanned-preview-retake-btn"
                disabled={saving || busyCapture}
                onClick={() => void onRetake(selectedCategory)}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2 text-xs font-semibold text-[#2C2621] hover:bg-[#F5F1E6] disabled:opacity-45 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4 shrink-0 text-[#4B7094]" aria-hidden="true" />
                <span>{useUploadCopy ? "Cambiar archivo" : "Repetir"}</span>
              </button>

              <button
                type="button"
                data-testid="scanned-preview-add-page-btn"
                disabled={!canAddMorePages || saving || busyCapture}
                onClick={() => void onAddPage(selectedCategory)}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2 text-xs font-semibold text-[#2C2621] hover:bg-[#F5F1E6] disabled:opacity-40 cursor-pointer"
              >
                <PlusCircle className="h-4 w-4 shrink-0 text-[#EA580C]" aria-hidden="true" />
                <span>Añadir pág.</span>
              </button>

              <button
                type="button"
                data-testid="scanned-preview-discard-btn"
                disabled={saving || busyCapture}
                onClick={() => setDiscardDialogOpen(true)}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DC2626]/25 bg-[#FAD2D8]/70 px-2 text-xs font-semibold text-[#5A121C] hover:bg-[#FAD2D8] disabled:opacity-45 cursor-pointer"
              >
                <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Descartar</span>
              </button>
            </div>

            {/* Selector obligatorio de subcarpeta */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-bold text-[#2C2621]">
                  ¿En qué carpeta lo guardamos? <span className="text-[#DC2626]">*</span>
                </h3>
                {!selectedCategory && (
                  <span className="text-[11px] font-semibold text-[#D04B00]">
                    Elige una carpeta
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {DOCUMENT_CATEGORIES.map((cat) => {
                  const Icon = cat.icon;
                  const active = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      data-testid={`scanned-preview-category-${cat.id}`}
                      aria-pressed={active}
                      onClick={() => handleSelectCategory(cat.id)}
                      className={`relative flex min-h-[58px] items-center gap-2.5 rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                        active
                          ? `${cat.cardClass} border-[#EA580C] ring-2 ring-[#EA580C]/35 shadow-sm`
                          : "border-[#E5DFD2] bg-[#FFFDF7] hover:bg-[#F5F1E6]"
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${cat.badgeClass}`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 text-[13px] font-bold leading-tight text-[#2C2621]">
                        {cat.label}
                      </span>
                      {active && (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EA580C] text-white">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Metadatos del documento */}
            <section className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-4 space-y-3">
              <div>
                <label
                  htmlFor="scanned-doc-title"
                  className="block text-[12px] font-semibold text-[#2C2621] mb-1"
                >
                  Título del documento <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  id="scanned-doc-title"
                  data-testid="scanned-preview-title-input"
                  type="text"
                  maxLength={TEXT_LIMITS.TITLE}
                  value={titulo}
                  onChange={(e) => {
                    setTitulo(e.target.value);
                    setTitleManuallyEdited(e.target.value.trim().length > 0);
                  }}
                  placeholder="Ej. Albarán - 14 dic 2026"
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DFD2] bg-[#FAF9F5] px-3 text-sm text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="scanned-doc-date"
                  className="block text-[12px] font-semibold text-[#2C2621] mb-1"
                >
                  Fecha del documento
                </label>
                <input
                  id="scanned-doc-date"
                  data-testid="scanned-preview-date-input"
                  type="date"
                  value={fechaDocumento}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E5DFD2] bg-[#FAF9F5] px-3 text-sm text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="scanned-doc-client"
                    className="block text-[12px] font-semibold text-[#2C2621] mb-1"
                  >
                    Cliente (opcional)
                  </label>
                  <select
                    id="scanned-doc-client"
                    data-testid="scanned-preview-client-select"
                    value={clienteId}
                    onChange={(e) => setClienteId(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#E5DFD2] bg-[#FAF9F5] px-3 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
                  >
                    <option value="">Sin cliente vinculado</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="scanned-doc-job"
                    className="block text-[12px] font-semibold text-[#2C2621] mb-1"
                  >
                    Obra (opcional)
                  </label>
                  <select
                    id="scanned-doc-job"
                    data-testid="scanned-preview-job-select"
                    value={obraId}
                    onChange={(e) => handleSelectJob(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#E5DFD2] bg-[#FAF9F5] px-3 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
                  >
                    <option value="">Sin obra vinculada</option>
                    {jobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.job_code} · {j.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="scanned-doc-notes"
                  className="block text-[12px] font-semibold text-[#2C2621] mb-1"
                >
                  Notas (opcional)
                </label>
                <textarea
                  id="scanned-doc-notes"
                  data-testid="scanned-preview-notes-input"
                  rows={2}
                  maxLength={TEXT_LIMITS.NOTES}
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  placeholder="Referencia, proveedor o comentario breve..."
                  className="w-full rounded-xl border border-[#E5DFD2] bg-[#FAF9F5] p-2.5 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
                />
              </div>
            </section>

            {saveError && (
              <div
                role="alert"
                className="rounded-2xl border border-[#DC2626]/30 bg-[#FAD2D8] px-3.5 py-2.5 text-xs font-medium text-[#5A121C]"
              >
                {saveError}
              </div>
            )}
          </div>
        </div>

        {/* Pie fijo con CTA principal */}
        <footer className="shrink-0 border-t border-[#E5DFD2] bg-[#FFFDF7] px-4 py-3 pb-safe">
          <div className="mx-auto max-w-md">
            <button
              type="button"
              data-testid="scanned-preview-save-btn"
              disabled={!canSave}
              onClick={() => void handleSave()}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#EA580C] px-4 text-sm font-bold text-white shadow-sm hover:bg-[#D04B00] disabled:bg-[#E5DFD2] disabled:text-[#6B6860] cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Guardando en carpeta...</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>Guardar documento</span>
                </>
              )}
            </button>
          </div>
        </footer>
      </div>

      <ConfirmDeleteDialog
        open={discardDialogOpen}
        dialogTestId="discard-scanned-doc-dialog"
        confirmTestId="confirm-discard-scanned-doc-btn"
        cancelTestId="cancel-discard-scanned-doc-btn"
        zIndexClass="z-[95]"
        backPriority={BACK_PRIORITY.CONFIRM_DIALOG_TOP}
        title={useUploadCopy ? "Descartar documento" : "Descartar escaneo"}
        description={
          useUploadCopy
            ? "¿Seguro que quieres descartar este documento sin guardarlo? Se eliminarán los archivos temporales."
            : "¿Seguro que quieres descartar este documento sin guardarlo? Se eliminarán las páginas capturadas."
        }
        confirmLabel="Sí, descartar"
        busy={saving}
        registerBackHandler={registerBackHandler}
        onCancel={() => setDiscardDialogOpen(false)}
        onConfirm={async () => {
          setDiscardDialogOpen(false);
          await onDiscardConfirmed();
        }}
      />
    </>
  );
}
