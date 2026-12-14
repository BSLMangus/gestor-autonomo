import { Plus, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  DocumentCategory,
  DocumentoWithRelations,
  LocalFileBridge,
  SqliteExecutor,
} from "../../core/contracts/types";
import { DocumentosRepository } from "../../core/db/repositories/documentosRepo";
import { DOCUMENT_CATEGORIES } from "./documentCategories";
import { DocumentListItem } from "./DocumentListItem";

interface DocumentosPageProps {
  executor: SqliteExecutor;
  fileBridge: LocalFileBridge;
  refreshTick: number;
  busyCapture?: boolean;
  onOpenFolder: (categoria: DocumentCategory) => void;
  onOpenDocument: (docId: string) => void;
  onScanNew: () => void;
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
  onOpenFolder,
  onOpenDocument,
  onScanNew,
}: DocumentosPageProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [counts, setCounts] = useState<Record<DocumentCategory, number>>(EMPTY_COUNTS);
  const [recentDocs, setRecentDocs] = useState<DocumentoWithRelations[]>([]);
  const [searchResults, setSearchResults] = useState<DocumentoWithRelations[]>([]);
  const [loading, setLoading] = useState(true);

  const trimmedQuery = searchQuery.trim();

  useEffect(() => {
    let active = true;
    const repo = new DocumentosRepository(executor);

    const load = async () => {
      if (trimmedQuery.length > 0) {
        const matches = await repo.searchAll(trimmedQuery);
        if (!active) return;
        setSearchResults(matches);
        setLoading(false);
        return;
      }

      const [nextCounts, nextRecent] = await Promise.all([
        repo.getCountsByCategory(),
        repo.listRecent(5),
      ]);
      if (!active) return;
      setCounts(nextCounts);
      setRecentDocs(nextRecent);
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
      className="relative flex-1 overflow-y-auto no-scrollbar px-4 pt-3 pb-24 cotton-paper text-[#2C2621]"
    >
      <div className="space-y-4">
        {/* Cabecera y buscador en tiempo real */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[20px] font-bold tracking-[-0.3px] text-[#2C2621]">
                Documentos
              </h2>
              <p className="text-[12px] text-[#6B6860]">
                {totalDocs} {totalDocs === 1 ? "documento archivado" : "documentos archivados"} en local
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
              placeholder="Buscar por título, carpeta, fecha, cliente u obra..."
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
                  Prueba con otro título, fecha, cliente, obra o nombre de carpeta.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {searchResults.map((doc) => (
                  <DocumentListItem
                    key={doc.id}
                    doc={doc}
                    fileBridge={fileBridge}
                    onOpen={onOpenDocument}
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

            {/* Bloque «Recientes» (últimos 5 documentos escaneados) */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-bold text-[#2C2621]">Recientes</h3>
                <span className="text-[11px] font-semibold text-[#6B6860]">
                  Últimos {Math.min(5, recentDocs.length)}
                </span>
              </div>

              {loading ? (
                <div className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-4 text-center text-xs text-[#6B6860]">
                  Cargando documentos...
                </div>
              ) : recentDocs.length === 0 ? (
                <div className="paper-sheet rounded-2xl border border-dashed border-[#E5DFD2] bg-[#FFFDF7] p-5 text-center space-y-2">
                  <p className="text-sm font-semibold text-[#2C2621]">
                    Todavía no has escaneado ningún documento
                  </p>
                  <p className="text-xs text-[#6B6860]">
                    Usa el botón «+ Escanear» para digitalizar facturas, albaranes, actas o tickets.
                  </p>
                </div>
              ) : (
                <div data-testid="documents-recent-list" className="space-y-2">
                  {recentDocs.map((doc) => (
                    <DocumentListItem
                      key={doc.id}
                      doc={doc}
                      fileBridge={fileBridge}
                      onOpen={onOpenDocument}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Botón flotante + Escanear */}
      <div className="pointer-events-none fixed bottom-20 left-0 right-0 z-20 mx-auto flex max-w-md justify-end px-4">
        <button
          type="button"
          data-testid="documents-fab-scan-btn"
          disabled={busyCapture}
          onClick={onScanNew}
          className="pointer-events-auto inline-flex min-h-[50px] items-center gap-2 rounded-full bg-[#EA580C] px-5 text-sm font-bold text-white shadow-[0_8px_22px_rgba(234,88,12,0.38)] hover:bg-[#D04B00] active:scale-[0.97] disabled:opacity-50 cursor-pointer transition-transform"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
          <span>Escanear</span>
        </button>
      </div>
    </div>
  );
}
