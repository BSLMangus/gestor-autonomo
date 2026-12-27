import {
  ArrowLeft,
  ArrowUpDown,
  Plus,
  ScanLine,
  Search,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DOCUMENT_SCANNER_UI_ENABLED } from "../../core/config/featureFlags";
import type {
  ClientRow,
  DocumentCategory,
  EspecialidadActa,
  EstadoActa,
  InvoiceRow,
  InvoiceStatus,
  JobRow,
  LocalFileBridge,
  QuoteStatus,
  SqliteExecutor,
} from "../../core/contracts/types";
import { ClientsRepository } from "../../core/db/repositories/clientsRepo";
import { type DocumentSortOrder } from "../../core/db/repositories/documentosRepo";
import { InvoicesRepository } from "../../core/db/repositories/invoicesRepo";
import { JobsRepository } from "../../core/db/repositories/jobsRepo";
import { QuotesRepository, type QuoteWithJobSummary } from "../../core/db/repositories/quotesRepo";
import { TicketsRepository } from "../../core/db/repositories/ticketsRepo";
import { formatCentsEs } from "../../core/fiscal/fiscalEngine";
import { ConfirmDeleteDialog } from "../../ui/ConfirmDeleteDialog";
import { useIsDesktopWeb } from "../../ui/useIsDesktopWeb";
import { getDocumentCategoryMeta } from "./documentCategories";
import { UnifiedDocumentListItem } from "./UnifiedDocumentListItem";
import {
  categorySupportsGenerated,
  UnifiedDocumentsService,
  type TicketWithJobSummary,
  type UnifiedDocumentItem,
  type UnifiedSourceFilter,
} from "./unifiedDocumentsService";

interface CarpetaDocumentosPageProps {
  categoria: DocumentCategory;
  executor: SqliteExecutor;
  fileBridge: LocalFileBridge;
  refreshTick: number;
  busyCapture?: boolean;
  registerBackHandler?: (priority: number, handler: () => boolean) => () => void;
  onBack: () => void;
  onOpenDocument: (docId: string) => void;
  onOpenQuote: (quote: QuoteWithJobSummary) => void;
  onOpenInvoice: (invoiceId: string) => void;
  onOpenActa: (actaId: string, estado: EstadoActa) => void;
  onOpenTicket: (ticketId: string) => void;
  onScanInFolder: (categoria: DocumentCategory) => void;
  onStartNewQuote: () => Promise<void> | void;
  onStartNewInvoice: () => void;
  onCreateActa: (params?: {
    jobId?: string | null;
    quoteId?: string | null;
    clientId?: string | null;
    especialidad?: EspecialidadActa;
  }) => Promise<void>;
  onScanTicketOcr: () => Promise<void> | void;
  onQuickManualTicket: () => Promise<void> | void;
  onDataChanged: () => Promise<void> | void;
}

const QUOTE_STATUS_FILTERS: Array<{ value: "" | QuoteStatus; label: string }> = [
  { value: "", label: "Todos" },
  { value: "borrador", label: "Borradores" },
  { value: "enviado", label: "Enviados" },
  { value: "aceptado", label: "Aceptados" },
  { value: "rechazado", label: "Rechazados" },
];

const INVOICE_STATUS_FILTERS: Array<{ value: "" | InvoiceStatus; label: string }> = [
  { value: "", label: "Todas" },
  { value: "pendiente_cobro", label: "Pendientes" },
  { value: "pagado", label: "Cobradas" },
  { value: "vencido", label: "Vencidas" },
];

const ACTA_STATUS_FILTERS: Array<{ value: "" | EstadoActa; label: string }> = [
  { value: "", label: "Todas" },
  { value: "borrador", label: "Borradores" },
  { value: "completada", label: "Completadas" },
  { value: "firmada", label: "Firmadas" },
];

const ESPECIALIDAD_LABELS: Record<EspecialidadActa, string> = {
  electricidad: "Electricidad",
  fontaneria: "Fontanería",
  mixta: "Mixta",
};

const SOURCE_FILTERS: Array<{ value: UnifiedSourceFilter; label: string }> = [
  { value: "all", label: "Todos" },
  { value: "generated", label: "Generados" },
  { value: "archived", label: "Archivados" },
];

export function CarpetaDocumentosPage({
  categoria,
  executor,
  fileBridge,
  refreshTick,
  busyCapture = false,
  registerBackHandler,
  onBack,
  onOpenDocument,
  onOpenQuote,
  onOpenInvoice,
  onOpenActa,
  onOpenTicket,
  onScanInFolder,
  onStartNewQuote,
  onStartNewInvoice,
  onCreateActa,
  onScanTicketOcr,
  onQuickManualTicket,
  onDataChanged,
}: CarpetaDocumentosPageProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sort, setSort] = useState<DocumentSortOrder>("newest");
  const [sourceFilter, setSourceFilter] = useState<UnifiedSourceFilter>("all");
  const [quoteStatusFilter, setQuoteStatusFilter] = useState<"" | QuoteStatus>("");
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<"" | InvoiceStatus>("");
  const [actaStatusFilter, setActaStatusFilter] = useState<"" | EstadoActa>("");

  const [items, setItems] = useState<UnifiedDocumentItem[]>([]);
  const [totalGenerated, setTotalGenerated] = useState(0);
  const [totalArchived, setTotalArchived] = useState(0);
  const [totalAll, setTotalAll] = useState(0);
  const [loading, setLoading] = useState(true);
  const [localRefresh, setLocalRefresh] = useState(0);

  // Panel de creación de acta inline (solo carpeta actas_tecnicas)
  const [showActaCreatePanel, setShowActaCreatePanel] = useState(false);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [selectedEsp, setSelectedEsp] = useState<EspecialidadActa>("electricidad");
  const [selectedJobId, setSelectedJobId] = useState("");
  const [selectedClientId, setSelectedClientId] = useState("");
  const [creatingActa, setCreatingActa] = useState(false);

  // Diálogos de borrado para generados
  const [deleteQuoteTarget, setDeleteQuoteTarget] = useState<QuoteWithJobSummary | null>(null);
  const [deleteInvoiceTarget, setDeleteInvoiceTarget] = useState<InvoiceRow | null>(null);
  const [deleteTicketTarget, setDeleteTicketTarget] = useState<TicketWithJobSummary | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isDesktopWeb = useIsDesktopWeb();
  const useUploadOnlyMode = isDesktopWeb || !DOCUMENT_SCANNER_UI_ENABLED;
  const showTicketOcrScan = DOCUMENT_SCANNER_UI_ENABLED;
  const meta = getDocumentCategoryMeta(categoria);
  const Icon = meta.icon;
  const supportsGenerated = categorySupportsGenerated(categoria);

  // Reset de filtros y panel inline al cambiar de carpeta
  useEffect(() => {
    setSearchQuery("");
    setSourceFilter("all");
    setQuoteStatusFilter("");
    setInvoiceStatusFilter("");
    setActaStatusFilter("");
    setShowActaCreatePanel(false);
    setDeleteQuoteTarget(null);
    setDeleteInvoiceTarget(null);
    setDeleteTicketTarget(null);
    setDeleteError(null);
  }, [categoria]);

  useEffect(() => {
    let active = true;
    const service = new UnifiedDocumentsService(executor);
    service
      .listUnifiedByCategory(categoria, {
        search: searchQuery,
        sort,
        sourceFilter: supportsGenerated ? sourceFilter : "archived",
        quoteStatus: categoria === "presupuestos" ? quoteStatusFilter : "",
        invoiceStatus: categoria === "facturas" ? invoiceStatusFilter : "",
        actaStatus: categoria === "actas_tecnicas" ? actaStatusFilter : "",
      })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotalGenerated(res.totalGenerated);
        setTotalArchived(res.totalArchived);
        setTotalAll(res.totalAll);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    executor,
    categoria,
    supportsGenerated,
    searchQuery,
    sort,
    sourceFilter,
    quoteStatusFilter,
    invoiceStatusFilter,
    actaStatusFilter,
    refreshTick,
    localRefresh,
  ]);

  useEffect(() => {
    if (!showActaCreatePanel || categoria !== "actas_tecnicas") return;
    let active = true;
    Promise.all([
      new JobsRepository(executor).listPaginated({ limit: 80, offset: 0 }),
      new ClientsRepository(executor).listPaginated({ limit: 80, offset: 0 }),
    ])
      .then(([jobsRes, clientsRes]) => {
        if (!active) return;
        setJobs(jobsRes.items);
        setClients(clientsRes.items);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [executor, showActaCreatePanel, categoria]);

  const toggleActaCreatePanel = () => {
    setShowActaCreatePanel((prev) => {
      const next = !prev;
      if (next) {
        scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
      }
      return next;
    });
  };

  const handleConfirmCreateActa = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingActa(true);
    try {
      await onCreateActa({
        jobId: selectedJobId || null,
        clientId: selectedClientId || null,
        especialidad: selectedEsp,
      });
    } finally {
      setCreatingActa(false);
    }
  };

  const handleConfirmDelete = async () => {
    setDeleteError(null);
    setDeleteBusy(true);
    try {
      if (deleteQuoteTarget) {
        await new QuotesRepository(executor).delete(deleteQuoteTarget.id, fileBridge);
        setDeleteQuoteTarget(null);
      } else if (deleteInvoiceTarget) {
        await new InvoicesRepository(executor).delete(deleteInvoiceTarget.id, fileBridge);
        setDeleteInvoiceTarget(null);
      } else if (deleteTicketTarget) {
        await new TicketsRepository(executor).delete(deleteTicketTarget.id, fileBridge);
        setDeleteTicketTarget(null);
      } else {
        return;
      }
      setLocalRefresh((n) => n + 1);
      await onDataChanged();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const hasActiveFilter =
    Boolean(searchQuery.trim()) ||
    sourceFilter !== "all" ||
    Boolean(quoteStatusFilter) ||
    Boolean(invoiceStatusFilter) ||
    Boolean(actaStatusFilter);

  const secondaryArchiveLabel =
    categoria === "albaranes"
      ? useUploadOnlyMode
        ? "Subir albarán"
        : "Escanear albarán"
      : categoria === "otros"
        ? useUploadOnlyMode
          ? "Subir documento"
          : "Escanear documento"
        : categoria === "tickets"
          ? useUploadOnlyMode
            ? "Subir archivo"
            : "Archivar"
          : useUploadOnlyMode
            ? "Subir archivo"
            : "Escanear";

  const deleteDialogTitle = deleteQuoteTarget
    ? `¿Eliminar presupuesto ${deleteQuoteTarget.quote_code}?`
    : deleteInvoiceTarget
      ? `¿Eliminar factura ${deleteInvoiceTarget.invoice_number}?`
      : deleteTicketTarget
        ? `¿Eliminar ticket ${deleteTicketTarget.supplier_name}?`
        : "¿Eliminar documento?";

  const deleteDialogDescription = deleteQuoteTarget
    ? `Se eliminará el presupuesto de ${deleteQuoteTarget.client_name_snapshot || "cliente sin asignar"} (${formatCentsEs(deleteQuoteTarget.total_cents)}), todas sus partidas y su PDF generado. Esta acción no se puede deshacer.`
    : deleteInvoiceTarget
      ? `Se eliminará el registro de esta factura (${formatCentsEs(deleteInvoiceTarget.total_cents)}) y su archivo PDF. Esta acción no se puede deshacer.`
      : deleteTicketTarget
        ? `Se eliminará el ticket de gasto de ${deleteTicketTarget.supplier_name} (${formatCentsEs(deleteTicketTarget.total_cents)}) y sus imágenes asociadas. Esta acción no se puede deshacer.`
        : "";

  const deleteDialogWarning = deleteInvoiceTarget
    ? deleteInvoiceTarget.status === "pagado" || deleteInvoiceTarget.sent_at_iso
      ? `Atención: esta factura ya figura como ${deleteInvoiceTarget.status === "pagado" ? "cobrada" : "enviada"}. Se borrará el PDF generado y se recalcularán los totales de tu Hucha Fiscal.`
      : "Se borrará el PDF generado y se recalcularán los totales de tu Hucha Fiscal."
    : null;

  const confirmDeleteTestId = deleteQuoteTarget
    ? "quotes-confirm-delete-btn"
    : deleteInvoiceTarget
      ? "folder-invoice-confirm-delete-btn"
      : "folder-ticket-confirm-delete-btn";

  const renderPrimaryEmptyAction = () => {
    switch (categoria) {
      case "presupuestos":
        return (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              data-testid="folder-empty-primary-btn"
              onClick={() => void onStartNewQuote()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] px-4 text-xs font-bold text-white hover:bg-[#D04B00] cursor-pointer"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Nuevo presupuesto</span>
            </button>
            <button
              type="button"
              data-testid="folder-empty-scan-btn"
              disabled={busyCapture}
              onClick={() => onScanInFolder(categoria)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-4 text-xs font-bold text-[#2C2621] hover:border-[#EA580C] disabled:opacity-50 cursor-pointer"
            >
              {useUploadOnlyMode ? (
                <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ScanLine className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{secondaryArchiveLabel}</span>
            </button>
          </div>
        );

      case "facturas":
        return (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              data-testid="folder-empty-primary-btn"
              onClick={onStartNewInvoice}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] px-4 text-xs font-bold text-white hover:bg-[#D04B00] cursor-pointer"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Nueva factura</span>
            </button>
            <button
              type="button"
              data-testid="folder-empty-scan-btn"
              disabled={busyCapture}
              onClick={() => onScanInFolder(categoria)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-4 text-xs font-bold text-[#2C2621] hover:border-[#EA580C] disabled:opacity-50 cursor-pointer"
            >
              {useUploadOnlyMode ? (
                <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ScanLine className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{secondaryArchiveLabel}</span>
            </button>
          </div>
        );

      case "actas_tecnicas":
        return (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              data-testid="folder-empty-primary-btn"
              onClick={toggleActaCreatePanel}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] px-4 text-xs font-bold text-white hover:bg-[#D04B00] cursor-pointer"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Nueva acta técnica</span>
            </button>
            <button
              type="button"
              data-testid="folder-empty-scan-btn"
              disabled={busyCapture}
              onClick={() => onScanInFolder(categoria)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-4 text-xs font-bold text-[#2C2621] hover:border-[#EA580C] disabled:opacity-50 cursor-pointer"
            >
              {useUploadOnlyMode ? (
                <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ScanLine className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{secondaryArchiveLabel}</span>
            </button>
          </div>
        );

      case "tickets":
        if (!showTicketOcrScan) {
          return (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                data-testid="folder-empty-manual-ticket-btn"
                onClick={() => void onQuickManualTicket()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] px-4 text-xs font-bold text-white hover:bg-[#D04B00] cursor-pointer"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Añadir ticket</span>
              </button>
              <button
                type="button"
                data-testid="folder-empty-scan-btn"
                disabled={busyCapture}
                onClick={() => onScanInFolder(categoria)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-4 text-xs font-bold text-[#2C2621] hover:border-[#EA580C] disabled:opacity-50 cursor-pointer"
              >
                <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{secondaryArchiveLabel}</span>
              </button>
            </div>
          );
        }
        return (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              data-testid="folder-empty-primary-btn"
              onClick={() => void onScanTicketOcr()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] px-4 text-xs font-bold text-white hover:bg-[#D04B00] cursor-pointer"
            >
              {useUploadOnlyMode ? (
                <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ScanLine className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{useUploadOnlyMode ? "Subir ticket" : "Escanear ticket"}</span>
            </button>
            <button
              type="button"
              data-testid="folder-empty-manual-ticket-btn"
              onClick={() => void onQuickManualTicket()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3.5 text-xs font-bold text-[#2C2621] hover:border-[#EA580C] cursor-pointer"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Manual</span>
            </button>
            <button
              type="button"
              data-testid="folder-empty-scan-btn"
              disabled={busyCapture}
              onClick={() => onScanInFolder(categoria)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3.5 text-xs font-semibold text-[#6B6860] hover:border-[#EA580C] disabled:opacity-50 cursor-pointer"
            >
              <span>{secondaryArchiveLabel}</span>
            </button>
          </div>
        );

      case "albaranes":
      case "otros":
        return (
          <button
            type="button"
            data-testid="folder-empty-scan-btn"
            disabled={busyCapture}
            onClick={() => onScanInFolder(categoria)}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#EA580C] px-4 text-xs font-bold text-white hover:bg-[#D04B00] disabled:opacity-50 cursor-pointer"
          >
            {useUploadOnlyMode ? (
              <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ScanLine className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{secondaryArchiveLabel}</span>
          </button>
        );
    }
  };

  return (
    <div
      ref={scrollContainerRef}
      data-testid={`documents-folder-page-${categoria}`}
      className="relative flex-1 overflow-y-auto no-scrollbar px-4 pt-3 pb-6 cotton-paper text-[#2C2621]"
    >
      <div className="space-y-3">
        {/* Cabecera de subcarpeta con acciones principales arriba (sin doble barra inferior) */}
        <section className={`postit-note ${meta.cardClass} p-3 pt-4 space-y-2.5`}>
          <span className={`washi-tape ${meta.washiClass}`} aria-hidden="true" />
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="folder-back-to-documents-btn"
              onClick={onBack}
              aria-label="Volver a Documentos"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFFDF7]/90 border border-[#E5DFD2] text-[#2C2621] hover:bg-[#FFFDF7] cursor-pointer"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2C2621]/10 text-[#2C2621]">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </div>

            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[17px] leading-tight font-bold text-[#2C2621]">
                {meta.label}
              </h2>
              <p className={`text-[11px] font-medium truncate ${meta.accentTextClass}`}>
                {totalAll} {totalAll === 1 ? "doc." : "docs."}
                {supportsGenerated && totalAll > 0
                  ? ` · ${totalGenerated} gen. · ${totalArchived} arch.`
                  : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {categoria === "presupuestos" && (
              <>
                <button
                  type="button"
                  data-testid="quotes-new-btn"
                  onClick={() => void onStartNewQuote()}
                  className="inline-flex min-h-[44px] max-h-[48px] flex-1 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] hover:bg-[#D04B00] px-3 text-xs font-bold text-white shadow-xs whitespace-nowrap cursor-pointer"
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Nuevo presupuesto</span>
                </button>
                <button
                  type="button"
                  data-testid="folder-fab-scan-btn"
                  disabled={busyCapture}
                  onClick={() => onScanInFolder(categoria)}
                  className="inline-flex min-h-[44px] max-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 text-xs font-semibold text-[#2C2621] whitespace-nowrap hover:border-[#EA580C] disabled:opacity-50 cursor-pointer"
                >
                  {useUploadOnlyMode ? (
                    <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ScanLine className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{secondaryArchiveLabel}</span>
                </button>
              </>
            )}

            {categoria === "facturas" && (
              <>
                <button
                  type="button"
                  data-testid="folder-primary-action-btn"
                  onClick={onStartNewInvoice}
                  className="inline-flex min-h-[44px] max-h-[48px] flex-1 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] hover:bg-[#D04B00] px-3 text-xs font-bold text-white shadow-xs whitespace-nowrap cursor-pointer"
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Nueva factura</span>
                </button>
                <button
                  type="button"
                  data-testid="folder-fab-scan-btn"
                  disabled={busyCapture}
                  onClick={() => onScanInFolder(categoria)}
                  className="inline-flex min-h-[44px] max-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 text-xs font-semibold text-[#2C2621] whitespace-nowrap hover:border-[#EA580C] disabled:opacity-50 cursor-pointer"
                >
                  {useUploadOnlyMode ? (
                    <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ScanLine className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{secondaryArchiveLabel}</span>
                </button>
              </>
            )}

            {categoria === "actas_tecnicas" && (
              <>
                <button
                  type="button"
                  data-testid="actas-new-btn"
                  onClick={toggleActaCreatePanel}
                  className="inline-flex min-h-[44px] max-h-[48px] flex-1 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] hover:bg-[#D04B00] px-3 text-xs font-bold text-white shadow-xs whitespace-nowrap cursor-pointer"
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Nueva acta técnica</span>
                </button>
                <button
                  type="button"
                  data-testid="folder-fab-scan-btn"
                  disabled={busyCapture}
                  onClick={() => onScanInFolder(categoria)}
                  className="inline-flex min-h-[44px] max-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 text-xs font-semibold text-[#2C2621] whitespace-nowrap hover:border-[#EA580C] disabled:opacity-50 cursor-pointer"
                >
                  {useUploadOnlyMode ? (
                    <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ScanLine className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{secondaryArchiveLabel}</span>
                </button>
              </>
            )}

            {categoria === "tickets" && (
              showTicketOcrScan ? (
                <>
                  <button
                    type="button"
                    data-testid="folder-primary-action-btn"
                    onClick={() => void onScanTicketOcr()}
                    className="inline-flex min-h-[44px] max-h-[48px] flex-1 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] hover:bg-[#D04B00] px-3 text-xs font-bold text-white shadow-xs whitespace-nowrap cursor-pointer"
                  >
                    {useUploadOnlyMode ? (
                      <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <ScanLine className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{useUploadOnlyMode ? "Subir ticket" : "Escanear"}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="folder-ticket-manual-btn"
                    onClick={() => void onQuickManualTicket()}
                    className="inline-flex min-h-[44px] max-h-[48px] shrink-0 items-center justify-center gap-1 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 text-xs font-semibold text-[#2C2621] whitespace-nowrap hover:border-[#EA580C] cursor-pointer"
                  >
                    <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Manual</span>
                  </button>
                  <button
                    type="button"
                    data-testid="folder-fab-scan-btn"
                    disabled={busyCapture}
                    onClick={() => onScanInFolder(categoria)}
                    className="inline-flex min-h-[44px] max-h-[48px] shrink-0 items-center justify-center rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 text-xs font-semibold text-[#6B6860] whitespace-nowrap hover:border-[#EA580C] disabled:opacity-50 cursor-pointer"
                  >
                    <span>{secondaryArchiveLabel}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="folder-ticket-manual-btn"
                    onClick={() => void onQuickManualTicket()}
                    className="inline-flex min-h-[44px] max-h-[48px] flex-1 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] hover:bg-[#D04B00] px-3 text-xs font-bold text-white shadow-xs whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Añadir ticket</span>
                  </button>
                  <button
                    type="button"
                    data-testid="folder-fab-scan-btn"
                    disabled={busyCapture}
                    onClick={() => onScanInFolder(categoria)}
                    className="inline-flex min-h-[44px] max-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 text-xs font-semibold text-[#2C2621] whitespace-nowrap hover:border-[#EA580C] disabled:opacity-50 cursor-pointer"
                  >
                    <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{secondaryArchiveLabel}</span>
                  </button>
                </>
              )
            )}

            {(categoria === "albaranes" || categoria === "otros") && (
              <button
                type="button"
                data-testid="folder-fab-scan-btn"
                disabled={busyCapture}
                onClick={() => onScanInFolder(categoria)}
                className="inline-flex min-h-[44px] max-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] hover:bg-[#D04B00] px-4 text-xs font-bold text-white shadow-xs whitespace-nowrap disabled:opacity-50 cursor-pointer"
              >
                {useUploadOnlyMode ? (
                  <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ScanLine className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{secondaryArchiveLabel}</span>
              </button>
            )}
          </div>
        </section>

        {/* Panel inline de creación de Acta técnica */}
        {categoria === "actas_tecnicas" && showActaCreatePanel && (
          <form
            onSubmit={(e) => void handleConfirmCreateActa(e)}
            data-testid="actas-create-panel"
            className="ruled-notebook rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-3"
          >
            <div className="text-[13px] font-bold text-[#2C2621]">
              Preparar nueva acta (pre-rellenado automático)
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] font-semibold text-[#6B6860]">
                Especialidad técnica
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(["electricidad", "fontaneria", "mixta"] as const).map((esp) => (
                  <button
                    key={esp}
                    type="button"
                    data-testid={`actas-new-esp-${esp}`}
                    onClick={() => setSelectedEsp(esp)}
                    className={`min-h-[44px] max-h-[48px] rounded-xl border px-2 text-[12px] font-semibold cursor-pointer ${
                      selectedEsp === esp
                        ? "border-[#EA580C] bg-[#FFD6B0] text-[#4A2500]"
                        : "border-[#E5DFD2] bg-[#F5F1E6] text-[#2C2621]"
                    }`}
                  >
                    {ESPECIALIDAD_LABELS[esp]}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="block text-[11px] font-semibold text-[#6B6860]">
                  Vincular a Obra (opcional)
                </span>
                <select
                  data-testid="actas-new-job-select"
                  value={selectedJobId}
                  onChange={(e) => {
                    const nextJobId = e.target.value;
                    setSelectedJobId(nextJobId);
                    const found = jobs.find((j) => j.id === nextJobId);
                    if (found?.client_id) {
                      setSelectedClientId(found.client_id);
                    }
                  }}
                  className="min-h-[42px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
                >
                  <option value="">Sin obra vinculada</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.job_code} · {j.title}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-semibold text-[#6B6860]">
                  Titular / Cliente (opcional)
                </span>
                <select
                  data-testid="actas-new-client-select"
                  value={selectedClientId}
                  onChange={(e) => setSelectedClientId(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
                >
                  <option value="">Sin cliente (podrás crearlo dentro)</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.nif ? ` (${c.nif})` : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowActaCreatePanel(false)}
                className="min-h-[44px] flex-1 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] text-xs font-semibold text-[#2C2621] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="actas-confirm-create-btn"
                disabled={creatingActa}
                className="min-h-[44px] flex-[2] rounded-xl bg-[#4B7094] text-xs font-semibold text-[#FFFDF9] disabled:opacity-50 cursor-pointer"
              >
                {creatingActa ? "Creando acta..." : "Crear y rellenar acta"}
              </button>
            </div>
          </form>
        )}

        {/* Filtro y ordenación */}
        <section className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6860]"
              aria-hidden="true"
            />
            <input
              type="search"
              data-testid="folder-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Filtrar ${meta.label}…`}
              className="w-full min-h-[44px] rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] pl-9 pr-11 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Limpiar filtro"
                onClick={() => setSearchQuery("")}
                className="absolute right-0.5 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full text-[#6B6860] hover:bg-[#EFECE4] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="relative shrink-0">
            <ArrowUpDown
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B6860]"
              aria-hidden="true"
            />
            <select
              aria-label="Ordenar documentos"
              data-testid="folder-sort-select"
              value={sort}
              onChange={(e) => setSort(e.target.value as DocumentSortOrder)}
              className="min-h-[44px] rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] pl-8 pr-2.5 text-xs font-semibold text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
            >
              <option value="newest">Más recientes</option>
              <option value="oldest">Más antiguos</option>
              <option value="title">Título A–Z</option>
            </select>
          </div>
        </section>

        {/* Fila única unificada de filtros (Origen + Estado) */}
        {(supportsGenerated ||
          (sourceFilter !== "archived" &&
            (categoria === "presupuestos" ||
              categoria === "facturas" ||
              categoria === "actas_tecnicas"))) && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
            {supportsGenerated && (
              <div
                data-testid="folder-source-filter"
                className="flex shrink-0 items-center gap-2"
              >
                {SOURCE_FILTERS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    data-testid={`folder-source-filter-${f.value}`}
                    onClick={() => {
                      setSourceFilter(f.value);
                      if (f.value === "archived") {
                        setQuoteStatusFilter("");
                        setInvoiceStatusFilter("");
                        setActaStatusFilter("");
                      }
                    }}
                    className={`min-h-[44px] max-h-[48px] shrink-0 rounded-full px-3.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      sourceFilter === f.value
                        ? "bg-[#2C2621] text-[#FFFDF7]"
                        : "bg-[#FFFDF7] border border-[#E5DFD2] text-[#6B6860] hover:bg-[#EFECE4]"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}

            {supportsGenerated &&
              sourceFilter !== "archived" &&
              (categoria === "presupuestos" ||
                categoria === "facturas" ||
                categoria === "actas_tecnicas") && (
                <span className="h-5 w-px shrink-0 bg-[#E5DFD2]" aria-hidden="true" />
              )}

            {sourceFilter !== "archived" &&
              categoria === "presupuestos" &&
              QUOTE_STATUS_FILTERS.map((st) => (
                <button
                  key={st.value || "all"}
                  type="button"
                  onClick={() => setQuoteStatusFilter(st.value)}
                  className={`min-h-[44px] max-h-[48px] shrink-0 rounded-full px-3.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    quoteStatusFilter === st.value
                      ? "bg-[#4B7094] text-[#FFFDF9] shadow-xs"
                      : "bg-[#EAE5D9] border border-[#E5DFD2] text-[#3D352E]"
                  }`}
                >
                  {st.label}
                </button>
              ))}

            {sourceFilter !== "archived" &&
              categoria === "facturas" &&
              INVOICE_STATUS_FILTERS.map((st) => (
                <button
                  key={st.value || "all"}
                  type="button"
                  onClick={() => setInvoiceStatusFilter(st.value)}
                  className={`min-h-[44px] max-h-[48px] shrink-0 rounded-full px-3.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    invoiceStatusFilter === st.value
                      ? "bg-[#4B7094] text-[#FFFDF9] shadow-xs"
                      : "bg-[#EAE5D9] border border-[#E5DFD2] text-[#3D352E]"
                  }`}
                >
                  {st.label}
                </button>
              ))}

            {sourceFilter !== "archived" &&
              categoria === "actas_tecnicas" &&
              ACTA_STATUS_FILTERS.map((st) => (
                <button
                  key={st.value || "all"}
                  type="button"
                  onClick={() => setActaStatusFilter(st.value)}
                  className={`min-h-[44px] max-h-[48px] shrink-0 rounded-full px-3.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    actaStatusFilter === st.value
                      ? "bg-[#4B7094] text-[#FFFDF9] shadow-xs"
                      : "bg-[#EAE5D9] border border-[#E5DFD2] text-[#3D352E]"
                  }`}
                >
                  {st.label}
                </button>
              ))}
          </div>
        )}

        {/* Lista de documentos o estado vacío */}
        {loading ? (
          <div className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-6 text-center text-xs text-[#6B6860]">
            Cargando carpeta...
          </div>
        ) : items.length === 0 ? (
          <div
            data-testid="folder-empty-state"
            className="paper-sheet rounded-2xl border border-dashed border-[#E5DFD2] bg-[#FFFDF7] p-6 text-center space-y-3"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F5F1E6] text-[#6B6860]">
              <Icon className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-[#2C2621]">
                {hasActiveFilter
                  ? "No hay coincidencias con ese filtro"
                  : `Carpeta «${meta.label}» vacía`}
              </p>
              <p className="text-xs text-[#6B6860]">
                {hasActiveFilter
                  ? "Prueba con otro texto o limpia los filtros activos."
                  : supportsGenerated
                    ? useUploadOnlyMode
                      ? `Crea un nuevo registro o sube un archivo (PDF o imagen) para guardarlo en ${meta.label}.`
                      : `Crea un nuevo registro o escanea el primer papel para guardarlo en ${meta.label}.`
                    : useUploadOnlyMode
                      ? `Sube el primer archivo (PDF o imagen) para guardarlo directamente en ${meta.label}.`
                      : `Escanea o sube el primer documento para guardarlo directamente en ${meta.label}.`}
              </p>
            </div>
            {!hasActiveFilter && (
              <div className="hidden md:flex justify-center">{renderPrimaryEmptyAction()}</div>
            )}
          </div>
        ) : (
          <div data-testid="folder-documents-list" className="space-y-3.5 pt-1">
            {items.map((item) => (
              <UnifiedDocumentListItem
                key={item.id}
                item={item}
                fileBridge={fileBridge}
                showCategoryBadge={false}
                onOpenArchived={onOpenDocument}
                onOpenQuote={onOpenQuote}
                onOpenInvoice={onOpenInvoice}
                onOpenActa={onOpenActa}
                onOpenTicket={onOpenTicket}
                onDeleteQuote={(q) => {
                  setDeleteError(null);
                  setDeleteInvoiceTarget(null);
                  setDeleteTicketTarget(null);
                  setDeleteQuoteTarget(q);
                }}
                onDeleteInvoice={(inv) => {
                  setDeleteError(null);
                  setDeleteQuoteTarget(null);
                  setDeleteTicketTarget(null);
                  setDeleteInvoiceTarget(inv);
                }}
                onDeleteTicket={(t) => {
                  setDeleteError(null);
                  setDeleteQuoteTarget(null);
                  setDeleteInvoiceTarget(null);
                  setDeleteTicketTarget(t);
                }}
              />
            ))}
          </div>
        )}
      </div>

      <ConfirmDeleteDialog
        open={
          deleteQuoteTarget !== null ||
          deleteInvoiceTarget !== null ||
          deleteTicketTarget !== null
        }
        title={deleteDialogTitle}
        description={deleteDialogDescription}
        warningNote={deleteDialogWarning}
        errorMsg={deleteError}
        busy={deleteBusy}
        confirmTestId={confirmDeleteTestId}
        registerBackHandler={registerBackHandler}
        onCancel={() => {
          if (!deleteBusy) {
            setDeleteQuoteTarget(null);
            setDeleteInvoiceTarget(null);
            setDeleteTicketTarget(null);
            setDeleteError(null);
          }
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
