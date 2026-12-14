import { ArrowLeft, ArrowUpDown, Plus, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  DocumentCategory,
  DocumentoWithRelations,
  LocalFileBridge,
  SqliteExecutor,
} from "../../core/contracts/types";
import {
  DocumentosRepository,
  type DocumentSortOrder,
} from "../../core/db/repositories/documentosRepo";
import { getDocumentCategoryMeta } from "./documentCategories";
import { DocumentListItem } from "./DocumentListItem";

interface CarpetaDocumentosPageProps {
  categoria: DocumentCategory;
  executor: SqliteExecutor;
  fileBridge: LocalFileBridge;
  refreshTick: number;
  busyCapture?: boolean;
  onBack: () => void;
  onOpenDocument: (docId: string) => void;
  onScanInFolder: (categoria: DocumentCategory) => void;
}

export function CarpetaDocumentosPage({
  categoria,
  executor,
  fileBridge,
  refreshTick,
  busyCapture = false,
  onBack,
  onOpenDocument,
  onScanInFolder,
}: CarpetaDocumentosPageProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sort, setSort] = useState<DocumentSortOrder>("newest");
  const [docs, setDocs] = useState<DocumentoWithRelations[]>([]);
  const [loading, setLoading] = useState(true);

  const meta = getDocumentCategoryMeta(categoria);
  const Icon = meta.icon;

  useEffect(() => {
    let active = true;
    const repo = new DocumentosRepository(executor);
    repo
      .listByCategory(categoria, { search: searchQuery, sort })
      .then((items) => {
        if (!active) return;
        setDocs(items);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [executor, categoria, searchQuery, sort, refreshTick]);

  return (
    <div
      data-testid={`documents-folder-page-${categoria}`}
      className="relative flex-1 overflow-y-auto no-scrollbar px-4 pt-3 pb-24 cotton-paper text-[#2C2621]"
    >
      <div className="space-y-3.5">
        {/* Cabecera de subcarpeta */}
        <section className={`postit-note ${meta.cardClass} p-4 pt-5 flex items-center gap-3`}>
          <span className={`washi-tape ${meta.washiClass}`} aria-hidden="true" />
          <button
            type="button"
            data-testid="folder-back-to-documents-btn"
            onClick={onBack}
            aria-label="Volver a Documentos"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFFDF7]/90 border border-[#E5DFD2] text-[#2C2621] hover:bg-[#FFFDF7] cursor-pointer"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2C2621]/10 text-[#2C2621]">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>

          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[18px] font-bold text-[#2C2621]">{meta.label}</h2>
            <p className={`text-[12px] font-medium ${meta.accentTextClass}`}>
              {docs.length} {docs.length === 1 ? "documento" : "documentos"}
            </p>
          </div>
        </section>

        {/* Filtro y ordenación */}
        <section className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6860]"
              aria-hidden="true"
            />
            <input
              type="search"
              data-testid="folder-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Filtrar en ${meta.label}...`}
              className="w-full min-h-[42px] rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] pl-9 pr-8 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Limpiar filtro"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full text-[#6B6860] hover:bg-[#EFECE4] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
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
              className="min-h-[42px] rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] pl-8 pr-2.5 text-xs font-semibold text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
            >
              <option value="newest">Más recientes</option>
              <option value="oldest">Más antiguos</option>
              <option value="title">Título A–Z</option>
            </select>
          </div>
        </section>

        {/* Lista de documentos o estado vacío */}
        {loading ? (
          <div className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-6 text-center text-xs text-[#6B6860]">
            Cargando carpeta...
          </div>
        ) : docs.length === 0 ? (
          <div
            data-testid="folder-empty-state"
            className="paper-sheet rounded-2xl border border-dashed border-[#E5DFD2] bg-[#FFFDF7] p-6 text-center space-y-3"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F5F1E6] text-[#6B6860]">
              <Icon className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-[#2C2621]">
                {searchQuery.trim()
                  ? "No hay coincidencias con ese filtro"
                  : `Carpeta «${meta.label}» vacía`}
              </p>
              <p className="text-xs text-[#6B6860]">
                {searchQuery.trim()
                  ? "Prueba con otro texto o limpia el filtro."
                  : `Escanea o sube el primer documento para guardarlo directamente en ${meta.label}.`}
              </p>
            </div>
            {!searchQuery.trim() && (
              <button
                type="button"
                data-testid="folder-empty-scan-btn"
                disabled={busyCapture}
                onClick={() => onScanInFolder(categoria)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#EA580C] px-4 text-xs font-bold text-white hover:bg-[#D04B00] disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Escanear en {meta.label}</span>
              </button>
            )}
          </div>
        ) : (
          <div data-testid="folder-documents-list" className="space-y-2">
            {docs.map((doc) => (
              <DocumentListItem
                key={doc.id}
                doc={doc}
                fileBridge={fileBridge}
                showCategoryBadge={false}
                onOpen={onOpenDocument}
              />
            ))}
          </div>
        )}
      </div>

      {/* Botón flotante + Escanear preseleccionando esta subcarpeta */}
      <div className="pointer-events-none fixed bottom-20 left-0 right-0 z-20 mx-auto flex max-w-md justify-end px-4">
        <button
          type="button"
          data-testid="folder-fab-scan-btn"
          disabled={busyCapture}
          onClick={() => onScanInFolder(categoria)}
          className="pointer-events-auto inline-flex min-h-[50px] items-center gap-2 rounded-full bg-[#EA580C] px-5 text-sm font-bold text-white shadow-[0_8px_22px_rgba(234,88,12,0.38)] hover:bg-[#D04B00] active:scale-[0.97] disabled:opacity-50 cursor-pointer transition-transform"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
          <span>Escanear</span>
        </button>
      </div>
    </div>
  );
}
