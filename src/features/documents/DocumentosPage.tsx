import {
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  Plus,
  ScanLine,
  Search,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { DOCUMENT_SCANNER_UI_ENABLED } from "../../core/config/featureFlags";
import type {
  DocumentCategory,
  EstadoActa,
  LocalFileBridge,
  SqliteExecutor,
} from "../../core/contracts/types";
import type { QuoteWithJobSummary } from "../../core/db/repositories/quotesRepo";
import { BACK_PRIORITY } from "../../core/navigation/routes";
import { useIsDesktopWeb } from "../../ui/useIsDesktopWeb";
import { DOCUMENT_CATEGORIES } from "./documentCategories";
import { UnifiedDocumentListItem } from "./UnifiedDocumentListItem";
import {
  UnifiedDocumentsService,
  type UnifiedDocumentItem,
} from "./unifiedDocumentsService";

interface DocumentosPageProps {
  executor: SqliteExecutor;
  fileBridge: LocalFileBridge;
  refreshTick: number;
  busyCapture?: boolean;
  registerBackHandler?: (priority: number, handler: () => boolean) => () => void;
  onOpenFolder: (categoria: DocumentCategory) => void;
  onOpenDocument: (docId: string) => void;
  onOpenQuote: (quote: QuoteWithJobSummary) => void;
  onOpenInvoice: (invoiceId: string) => void;
  onOpenActa: (actaId: string, estado: EstadoActa) => void;
  onOpenTicket: (ticketId: string) => void;
  onScanNew: () => void;
  onStartNewQuote: () => void;
  onStartNewInvoice: () => void;
  onStartNewActa: () => void;
}

const EMPTY_COUNTS: Record<DocumentCategory, number> = {
  facturas: 0,
  presupuestos: 0,
  albaranes: 0,
  actas_tecnicas: 0,
  tickets: 0,
  otros: 0,
};

export function DocumentosPage({
  executor,
  fileBridge,
  refreshTick,
  busyCapture = false,
  registerBackHandler,
  onOpenFolder,
  onOpenDocument,
  onOpenQuote,
  onOpenInvoice,
  onOpenActa,
  onOpenTicket,
  onScanNew,
  onStartNewQuote,
  onStartNewInvoice,
  onStartNewActa,
}: DocumentosPageProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [counts, setCounts] = useState<Record<DocumentCategory, number>>(EMPTY_COUNTS);
  const [recentItems, setRecentItems] = useState<UnifiedDocumentItem[]>([]);
  const [searchResults, setSearchResults] = useState<UnifiedDocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const isDesktopWeb = useIsDesktopWeb();
  const showArchiveFab = DOCUMENT_SCANNER_UI_ENABLED || isDesktopWeb;

  const trimmedQuery = searchQuery.trim();

  useEffect(() => {
    if (!newMenuOpen || !registerBackHandler) return;
    return registerBackHandler(BACK_PRIORITY.MODAL_SECONDARY, () => {
      setNewMenuOpen(false);
      return true;
    });
  }, [newMenuOpen, registerBackHandler]);

  useEffect(() => {
    let active = true;
    const service = new UnifiedDocumentsService(executor);

    const load = async () => {
      if (trimmedQuery.length > 0) {
        const matches = await service.searchUnifiedAll(trimmedQuery);
        if (!active) return;
        setSearchResults(matches);
        setLoading(false);
        return;
      }

      const [nextCounts, nextRecent] = await Promise.all([
        service.getUnifiedCountsByCategory(),
        service.listUnifiedRecent(6),
      ]);
      if (!active) return;
      setCounts(nextCounts);
      setRecentItems(nextRecent);
      setLoading(false);
    };

    void load();
    return () => {
      active = false;
    };
  }, [executor, refreshTick, trimmedQuery]);

  const totalDocs = Object.values(counts).reduce((sum, n) => sum + n, 0);

  return (
    <div
      data-testid="documents-page"
      className="relative flex-1 overflow-y-auto no-scrollbar px-4 pt-3 pb-28 cotton-paper text-[#2C2621]"
    >
      <div className="space-y-4">
        {/* Cabecera y buscador en tiempo real */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[20px] font-bold tracking-[-0.3px] text-[#2C2621]">
                Documentos
              </h2>
              <p data-testid="documents-total-count" className="text-[12px] text-[#6B6860]">
                {totalDocs} {totalDocs === 1 ? "documento" : "documentos"} en local
              </p>
            </div>
          </div>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6860]"
              aria-hidden="true"
            />
            <input
              type="search"
              data-testid="documents-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por código, título, cliente, obra, fecha..."
              className="w-full min-h-[46px] rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] pl-10 pr-10 text-sm text-[#2C2621] shadow-xs focus:border-[#EA580C] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Limpiar búsqueda"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full text-[#6B6860] hover:bg-[#EFECE4] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </section>

        {trimmedQuery.length > 0 ? (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-bold text-[#2C2621]">
                Resultados ({searchResults.length})
              </h3>
            </div>

            {searchResults.length === 0 ? (
              <div className="paper-sheet rounded-2xl border border-dashed border-[#E5DFD2] bg-[#FFFDF7] p-6 text-center space-y-2">
                <p className="text-sm font-semibold text-[#2C2621]">
                  Sin documentos para «{trimmedQuery}»
                </p>
                <p className="text-xs text-[#6B6860]">
                  Prueba con otro código, título, fecha, cliente, obra o carpeta.
                </p>
              </div>
            ) : (
              <div data-testid="documents-search-results" className="space-y-2.5">
                {searchResults.map((item) => (
                  <UnifiedDocumentListItem
                    key={item.id}
                    item={item}
                    fileBridge={fileBridge}
                    showCategoryBadge
                    onOpenArchived={onOpenDocument}
                    onOpenQuote={onOpenQuote}
                    onOpenInvoice={onOpenInvoice}
                    onOpenActa={onOpenActa}
                    onOpenTicket={onOpenTicket}
                  />
                ))}
              </div>
            )}
          </section>
        ) : (
          <>
            {/* Cuadrícula de 2 columnas con las 6 subcarpetas */}
            <section className="space-y-2.5">
              <h3 className="text-[14px] font-bold text-[#2C2621]">Carpetas</h3>
              <div className="grid grid-cols-2 gap-3.5 pt-1">
                {DOCUMENT_CATEGORIES.map((cat, idx) => {
                  const Icon = cat.icon;
                  const count = counts[cat.id] ?? 0;
                  const tiltClass = idx % 2 === 0 ? "tilt-subtle-left" : "tilt-subtle-right";
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      data-testid={`documents-folder-card-${cat.id}`}
                      onClick={() => onOpenFolder(cat.id)}
                      className={`postit-note ${cat.cardClass} ${tiltClass} min-h-[118px] p-3.5 pt-5 flex flex-col justify-between gap-2 text-left active:scale-[0.98] transition-transform cursor-pointer`}
                    >
                      <span className={`washi-tape ${cat.washiClass}`} aria-hidden="true" />
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#2C2621]/10 text-[#2C2621]">
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span
                          data-testid={`documents-folder-count-${cat.id}`}
                          className={`font-mono text-[13px] font-bold tabular-nums ${cat.accentTextClass}`}
                        >
                          {count}
                        </span>
                      </div>
                      <div className="space-y-0.5 min-w-0">
                        <h4 className="text-[15px] font-bold leading-tight text-[#2C2621]">
                          {cat.label}
                        </h4>
                        <p className={`text-[11px] font-medium truncate ${cat.accentTextClass}`}>
                          {count === 0
                            ? "Vacía"
                            : count === 1
                              ? "1 documento"
                              : `${count} documentos`}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Bloque «Recientes» (generados + archivados ordenados por fecha) */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-bold text-[#2C2621]">Recientes</h3>
                <span className="text-[11px] font-semibold text-[#6B6860]">
                  Últimos {recentItems.length}
                </span>
              </div>

              {loading ? (
                <div className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-4 text-center text-xs text-[#6B6860]">
                  Cargando documentos...
                </div>
              ) : recentItems.length === 0 ? (
                <div className="paper-sheet rounded-2xl border border-dashed border-[#E5DFD2] bg-[#FFFDF7] p-5 text-center space-y-2">
                  <p className="text-sm font-semibold text-[#2C2621]">
                    {isDesktopWeb
                      ? "Todavía no tienes documentos registrados"
                      : "Todavía no tienes documentos registrados"}
                  </p>
                  <p className="text-xs text-[#6B6860]">
                    {isDesktopWeb
                      ? "Crea un presupuesto, factura o acta con «+ Nuevo documento», o usa «Subir documento» para archivar archivos."
                      : DOCUMENT_SCANNER_UI_ENABLED
                        ? "Crea un presupuesto, factura o acta con «+ Nuevo documento», o usa «Escanear» para digitalizar papeles."
                        : "Crea un presupuesto, factura o acta con «+ Nuevo documento», o entra en una carpeta para subir un archivo."}
                  </p>
                </div>
              ) : (
                <div data-testid="documents-recent-list" className="space-y-2.5">
                  {recentItems.map((item) => (
                    <UnifiedDocumentListItem
                      key={item.id}
                      item={item}
                      fileBridge={fileBridge}
                      showCategoryBadge
                      onOpenArchived={onOpenDocument}
                      onOpenQuote={onOpenQuote}
                      onOpenInvoice={onOpenInvoice}
                      onOpenActa={onOpenActa}
                      onOpenTicket={onOpenTicket}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Selector rápido de nuevo documento */}
      {newMenuOpen && (
        <div
          className="fixed inset-0 z-30"
          onClick={() => setNewMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Acciones flotantes: Nuevo documento (selector rápido) + Escanear/Subir */}
      <div className="pointer-events-none fixed bottom-20 left-0 right-0 z-40 mx-auto flex max-w-md flex-col items-end gap-2 px-4 md:bottom-6 md:left-64 lg:left-[272px] md:mx-0 md:max-w-none md:px-6">
        {newMenuOpen && (
          <div
            data-testid="documents-new-menu"
            role="menu"
            aria-label="Crear nuevo documento"
            className="pointer-events-auto paper-sheet w-56 rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-1.5 shadow-xl space-y-1"
          >
            <button
              type="button"
              role="menuitem"
              data-testid="documents-new-quote-btn"
              onClick={() => {
                setNewMenuOpen(false);
                onStartNewQuote();
              }}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-bold text-[#2C2621] hover:bg-[#FFF3A1]/70 cursor-pointer"
            >
              <FileText className="h-4 w-4 shrink-0 text-[#3E3300]" aria-hidden="true" />
              <span>Presupuesto</span>
            </button>
            <button
              type="button"
              role="menuitem"
              data-testid="documents-new-invoice-btn"
              onClick={() => {
                setNewMenuOpen(false);
                onStartNewInvoice();
              }}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-bold text-[#2C2621] hover:bg-[#FFD6B0]/70 cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#4A2500]" aria-hidden="true" />
              <span>Factura</span>
            </button>
            <button
              type="button"
              role="menuitem"
              data-testid="documents-new-acta-btn"
              onClick={() => {
                setNewMenuOpen(false);
                onStartNewActa();
              }}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-bold text-[#2C2621] hover:bg-[#D4EDDA]/70 cursor-pointer"
            >
              <ClipboardCheck className="h-4 w-4 shrink-0 text-[#1B3A24]" aria-hidden="true" />
              <span>Acta técnica</span>
            </button>
          </div>
        )}

        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            data-testid="documents-fab-new-btn"
            aria-expanded={newMenuOpen}
            onClick={() => setNewMenuOpen((v) => !v)}
            className={
              showArchiveFab
                ? "inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[#E5DFD2] bg-[#FFFDF7] px-4 text-xs sm:text-sm font-bold text-[#2C2621] shadow-[0_6px_18px_rgba(44,38,33,0.16)] hover:border-[#EA580C] active:scale-[0.97] cursor-pointer transition-transform"
                : "inline-flex min-h-[48px] items-center gap-1.5 rounded-full bg-[#EA580C] px-4 sm:px-5 text-xs sm:text-sm font-bold text-white shadow-[0_8px_22px_rgba(234,88,12,0.38)] hover:bg-[#D04B00] active:scale-[0.97] cursor-pointer transition-transform"
            }
          >
            <Plus
              className={`h-4 w-4 shrink-0 ${showArchiveFab ? "text-[#D04B00]" : "text-white"}`}
              aria-hidden="true"
            />
            <span>Nuevo documento</span>
          </button>

          {showArchiveFab && (
            <button
              type="button"
              data-testid="documents-fab-scan-btn"
              disabled={busyCapture}
              onClick={() => {
                setNewMenuOpen(false);
                onScanNew();
              }}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full bg-[#EA580C] px-4 sm:px-5 text-xs sm:text-sm font-bold text-white shadow-[0_8px_22px_rgba(234,88,12,0.38)] hover:bg-[#D04B00] active:scale-[0.97] disabled:opacity-50 cursor-pointer transition-transform"
            >
              {isDesktopWeb ? (
                <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ScanLine className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{isDesktopWeb ? "Subir documento" : "Escanear"}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
