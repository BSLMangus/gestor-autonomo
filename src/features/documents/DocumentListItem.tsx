import { ChevronRight, FileText, Layers } from "lucide-react";
import { useEffect, useState } from "react";
import type { DocumentoWithRelations, LocalFileBridge } from "../../core/contracts/types";
import { useIsDesktopWeb } from "../../ui/useIsDesktopWeb";
import {
  formatDocumentDateShortEs,
  getDocumentCategoryMeta,
  parseDocumentPages,
} from "./documentCategories";

interface DocumentListItemProps {
  doc: DocumentoWithRelations;
  fileBridge: LocalFileBridge;
  showCategoryBadge?: boolean;
  showOriginBadge?: boolean;
  onOpen: (docId: string) => void;
}

export function DocumentListItem({
  doc,
  fileBridge,
  showCategoryBadge = true,
  showOriginBadge = true,
  onOpen,
}: DocumentListItemProps) {
  const isDesktopWeb = useIsDesktopWeb();
  const isPdf =
    doc.mime_type === "application/pdf" || doc.file_path.toLowerCase().endsWith(".pdf");
  const pages = parseDocumentPages(doc);
  const catMeta = getDocumentCategoryMeta(doc.categoria);
  const originLabel = isDesktopWeb || isPdf ? "Subido" : "Escaneado";
  const thumbSource = doc.thumbnail_path ?? (!isPdf ? doc.file_path : null);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!thumbSource) {
      setThumbUrl(null);
      return;
    }
    let cancelled = false;
    let revokeFn: (() => void) | null = null;
    void fileBridge
      .resolveDocumentDisplayUrl(thumbSource)
      .then((res) => {
        if (cancelled) {
          res?.revoke();
          return;
        }
        if (res) {
          revokeFn = res.revoke;
          setThumbUrl(res.url);
        } else {
          setThumbUrl(null);
        }
      })
      .catch(() => {
        if (!cancelled) setThumbUrl(null);
      });

    return () => {
      cancelled = true;
      revokeFn?.();
    };
  }, [thumbSource, fileBridge]);

  const Icon = catMeta.icon;

  return (
    <button
      type="button"
      data-testid={`document-item-${doc.id}`}
      onClick={() => onOpen(doc.id)}
      className="paper-sheet flex w-full items-center gap-3 rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3 text-left hover:border-[#EA580C] active:scale-[0.99] transition-all cursor-pointer"
    >
      <div className="relative flex h-14 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E5DFD2] bg-[#F5F1E6]">
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={doc.titulo}
            className="h-full w-full object-cover"
          />
        ) : isPdf ? (
          <FileText className="h-6 w-6 text-[#D04B00]" aria-hidden="true" />
        ) : (
          <Icon className="h-6 w-6 text-[#6B6860]" aria-hidden="true" />
        )}
        {isPdf && (
          <span className="absolute bottom-0.5 right-0.5 rounded bg-[#D04B00] px-1 text-[8px] font-bold text-white">
            PDF
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="truncate text-[14px] font-semibold text-[#2C2621]">
          {doc.titulo}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-[#6B6860]">
          {showOriginBadge && (
            <span
              data-testid={`document-origin-badge-${doc.id}`}
              className="rounded-full border border-[#4B7094]/25 bg-[#CBE4F9]/70 px-2 py-0.5 text-[10px] font-bold text-[#143552]"
            >
              {originLabel}
            </span>
          )}
          {showCategoryBadge && (
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${catMeta.badgeClass}`}>
              {catMeta.label}
            </span>
          )}
          <span>{formatDocumentDateShortEs(doc.fecha_documento)}</span>
          {pages.length > 1 && (
            <span className="inline-flex items-center gap-0.5 font-semibold text-[#4B7094]">
              <Layers className="h-3 w-3" aria-hidden="true" />
              {pages.length} págs.
            </span>
          )}
        </div>
        {(doc.cliente_name || doc.obra_code) && (
          <div className="truncate text-[11px] font-medium text-[#4B7094]">
            {[doc.cliente_name, doc.obra_code].filter(Boolean).join(" · ")}
          </div>
        )}
      </div>

      <ChevronRight className="h-4 w-4 shrink-0 text-[#6B6860]" aria-hidden="true" />
    </button>
  );
}
