import {
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  PackageCheck,
  ReceiptText,
} from "lucide-react";
import { DocumentCategorySchema } from "../../core/contracts/schemas";
import type { DocumentCategory, DocumentoRow } from "../../core/contracts/types";

export interface DocumentCategoryMeta {
  id: DocumentCategory;
  label: string;
  titlePrefix: string;
  description: string;
  cardClass: string;
  washiClass: string;
  badgeClass: string;
  accentTextClass: string;
  icon: typeof FileText;
}

export const DOCUMENT_CATEGORIES: readonly DocumentCategoryMeta[] = [
  {
    id: "facturas",
    label: "Facturas",
    titlePrefix: "Factura",
    description: "Emitidas y recibidas",
    cardClass: "postit-peach",
    washiClass: "washi-peach",
    badgeClass: "bg-[#FFD6B0] text-[#4A2500] border border-[#EA580C]/25",
    accentTextClass: "text-[#4A2500]",
    icon: FileSpreadsheet,
  },
  {
    id: "presupuestos",
    label: "Presupuestos",
    titlePrefix: "Presupuesto",
    description: "Ofertas y valoraciones",
    cardClass: "postit-yellow",
    washiClass: "washi-amber",
    badgeClass: "bg-[#FFF3A1] text-[#3E3300] border border-[#D97706]/25",
    accentTextClass: "text-[#3E3300]",
    icon: FileText,
  },
  {
    id: "albaranes",
    label: "Albaranes",
    titlePrefix: "Albarán",
    description: "Entregas y materiales",
    cardClass: "postit-blue",
    washiClass: "washi-blue",
    badgeClass: "bg-[#CBE4F9] text-[#143552] border border-[#4B7094]/25",
    accentTextClass: "text-[#143552]",
    icon: PackageCheck,
  },
  {
    id: "actas_tecnicas",
    label: "Actas técnicas",
    titlePrefix: "Acta técnica",
    description: "Certificados y boletines",
    cardClass: "postit-green",
    washiClass: "washi-green",
    badgeClass: "bg-[#D4EDDA] text-[#1B3A24] border border-[#1E8E5A]/25",
    accentTextClass: "text-[#1B3A24]",
    icon: ClipboardCheck,
  },
  {
    id: "tickets",
    label: "Tickets y gastos",
    titlePrefix: "Ticket",
    description: "Comprobantes de compra",
    cardClass: "postit-rose",
    washiClass: "washi-rose",
    badgeClass: "bg-[#FAD2D8] text-[#5A121C] border border-[#DC2626]/20",
    accentTextClass: "text-[#5A121C]",
    icon: ReceiptText,
  },
  {
    id: "otros",
    label: "Otros",
    titlePrefix: "Documento",
    description: "Contratos, licencias y varios",
    cardClass: "postit-lavender",
    washiClass: "washi-lavender",
    badgeClass: "bg-[#E5D4F3] text-[#4C1D95] border border-[#8B5CF6]/25",
    accentTextClass: "text-[#463D52]",
    icon: FolderOpen,
  },
] as const;

const MONTHS_SHORT_ES = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
] as const;

export function isDocumentCategory(value: unknown): value is DocumentCategory {
  return DocumentCategorySchema.safeParse(value).success;
}

export function getDocumentCategoryMeta(category: DocumentCategory): DocumentCategoryMeta {
  return (
    DOCUMENT_CATEGORIES.find((item) => item.id === category) ?? DOCUMENT_CATEGORIES[5]!
  );
}

export function formatDocumentDateShortEs(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthLabel = MONTHS_SHORT_ES[monthIdx];
  if (!monthLabel || !Number.isFinite(day) || !Number.isFinite(year)) {
    return isoDate;
  }
  return `${day} ${monthLabel} ${year}`;
}

export function buildDefaultDocumentTitle(
  category: DocumentCategory,
  isoDate: string
): string {
  const meta = getDocumentCategoryMeta(category);
  return `${meta.titlePrefix} - ${formatDocumentDateShortEs(isoDate)}`;
}

export function parseDocumentPages(
  doc: Pick<DocumentoRow, "file_path" | "pages_json">
): string[] {
  if (doc.pages_json) {
    try {
      const parsed = JSON.parse(doc.pages_json);
      if (Array.isArray(parsed)) {
        const clean = parsed
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.trim());
        if (clean.length > 0) return clean;
      }
    } catch {
      // fallback to file_path
    }
  }
  return doc.file_path ? [doc.file_path] : [];
}
