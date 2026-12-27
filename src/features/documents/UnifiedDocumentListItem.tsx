import { ChevronRight, Trash2 } from "lucide-react";
import type {
  ActaPuestaEnMarchaData,
  EspecialidadActa,
  EstadoActa,
  InvoiceRow,
  LocalFileBridge,
  QuoteStatus,
} from "../../core/contracts/types";
import type { QuoteWithJobSummary } from "../../core/db/repositories/quotesRepo";
import { getLocalTodayIso } from "../../core/fiscal/dateQuarter";
import { computeQuoteValidUntilIso, formatCentsEs } from "../../core/fiscal/fiscalEngine";
import { useIsDesktopWeb } from "../../ui/useIsDesktopWeb";
import { computeActaCompletion } from "../actas/actaTemplates";
import { getDocumentCategoryMeta } from "./documentCategories";
import { DocumentListItem } from "./DocumentListItem";
import type { TicketWithJobSummary, UnifiedDocumentItem } from "./unifiedDocumentsService";

interface UnifiedDocumentListItemProps {
  item: UnifiedDocumentItem;
  fileBridge: LocalFileBridge;
  showCategoryBadge?: boolean;
  onOpenArchived: (docId: string) => void;
  onOpenQuote: (quote: QuoteWithJobSummary) => void;
  onOpenInvoice: (invoiceId: string) => void;
  onOpenActa: (actaId: string, estado: EstadoActa) => void;
  onOpenTicket: (ticketId: string) => void;
  onDeleteQuote?: (quote: QuoteWithJobSummary) => void;
  onDeleteInvoice?: (invoice: InvoiceRow) => void;
  onDeleteTicket?: (ticket: TicketWithJobSummary) => void;
}

const QUOTE_STATUS_BADGES: Record<QuoteStatus, { label: string; cls: string }> = {
  borrador: { label: "Borrador", cls: "paper-stamp status-violet" },
  enviado: { label: "Enviado", cls: "paper-stamp status-cobalt" },
  aceptado: { label: "Aceptado", cls: "paper-stamp status-emerald" },
  rechazado: { label: "Rechazado", cls: "paper-stamp status-tangerine" },
};

const ACTA_STATUS_BADGES: Record<EstadoActa, { label: string; cls: string }> = {
  borrador: { label: "Borrador", cls: "paper-stamp status-tangerine" },
  completada: { label: "Completada", cls: "paper-stamp status-cobalt" },
  firmada: { label: "Firmada", cls: "paper-stamp status-emerald" },
};

const ESPECIALIDAD_LABELS: Record<EspecialidadActa, string> = {
  electricidad: "Electricidad",
  fontaneria: "Fontanería",
  mixta: "Mixta",
};

function invoiceKindShort(kind: InvoiceRow["kind"]): string {
  switch (kind) {
    case "advance_40":
      return "Anticipo";
    case "final":
      return "Final";
    case "full":
      return "Completa";
  }
}

function GeneratedOriginBadge() {
  return (
    <span className="rounded-full border border-[#059669]/25 bg-[#D4EDDA] px-2 py-0.5 text-[10px] font-bold text-[#1B3A24]">
      Generado
    </span>
  );
}

export function UnifiedDocumentListItem({
  item,
  fileBridge,
  showCategoryBadge = true,
  onOpenArchived,
  onOpenQuote,
  onOpenInvoice,
  onOpenActa,
  onOpenTicket,
  onDeleteQuote,
  onDeleteInvoice,
  onDeleteTicket,
}: UnifiedDocumentListItemProps) {
  const isDesktopWeb = useIsDesktopWeb();

  if (item.kind === "archived") {
    return (
      <DocumentListItem
        doc={item.doc}
        fileBridge={fileBridge}
        showCategoryBadge={showCategoryBadge}
        showOriginBadge
        onOpen={onOpenArchived}
      />
    );
  }

  if (item.kind === "quote") {
    const q = item.quote;
    const badge = QUOTE_STATUS_BADGES[q.status];
    const catMeta = getDocumentCategoryMeta("presupuestos");
    const validUntilIso = computeQuoteValidUntilIso(q.created_at_ms, q.validity_days);
    const isExpired =
      (q.status === "borrador" || q.status === "enviado") &&
      Boolean(validUntilIso && validUntilIso < getLocalTodayIso());

    return (
      <div className="receipt-slip w-full max-w-full border-x border-[#E5DFD2] hover:border-[#EA580C] transition-colors text-xs">
        <button
          type="button"
          data-testid={`quote-card-${q.id}`}
          onClick={() => onOpenQuote(q)}
          className="w-full p-4 pb-2.5 text-left cursor-pointer space-y-2"
        >
          <div className="flex w-full min-w-0 items-start justify-between gap-2">
            <div className="min-w-0 flex-1 flex flex-wrap items-center gap-1.5">
              <span className="font-mono font-mono-nums text-[12px] font-semibold text-[#6B6860] tabular-nums">
                {q.quote_code}
              </span>
              <span className={`rounded-sm px-2 py-0.5 text-[10px] font-semibold uppercase ${badge.cls}`}>
                {badge.label}
              </span>
              <GeneratedOriginBadge />
              {showCategoryBadge && (
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${catMeta.badgeClass}`}>
                  {catMeta.label}
                </span>
              )}
              {!q.client_id && (
                <span className="rounded-full border border-[#E5DFD2] bg-[#EAE5D9] px-2 py-0.5 text-[10px] font-semibold text-[#3D352E]">
                  Sin cliente
                </span>
              )}
              {isExpired && (
                <span
                  data-testid={`quote-expired-badge-${q.id}`}
                  className="status-gold rounded-full px-2 py-0.5 text-[10px] font-semibold"
                >
                  Caducado
                </span>
              )}
            </div>

            <div className="shrink-0 text-right">
              <div className="highlighter-yellow font-mono font-mono-nums text-[15px] font-bold text-[#2C2621] tabular-nums">
                {formatCentsEs(q.total_cents)}
              </div>
              <div className="text-[11px] text-[#6B6860]">IVA {q.vat_rate} %</div>
            </div>
          </div>

          <div className="line-clamp-2 break-words [overflow-wrap:anywhere] text-[15px] font-semibold leading-snug text-[#2C2621]">
            {q.job_code} · {q.job_title}
          </div>
          {item.dateIso && (
            <div className="font-mono text-[11px] text-[#6B6860] tabular-nums">{item.dateIso}</div>
          )}
        </button>

        <div className="flex w-full min-w-0 items-center justify-between gap-2 px-4 py-2 border-t border-dashed border-[#E5DFD2]">
          <button
            type="button"
            onClick={() => onOpenQuote(q)}
            className="flex min-w-0 flex-1 items-center justify-between gap-2 py-1 text-left cursor-pointer"
          >
            <span className="min-w-0 flex-1 truncate text-[12px] text-[#6B6860]">
              {q.client_name_snapshot || "Sin datos de cliente"}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#6B6860]" aria-hidden="true" />
          </button>
          {onDeleteQuote && (
            <button
              type="button"
              data-testid={`quote-card-delete-${q.id}`}
              aria-label={`Eliminar presupuesto ${q.quote_code}`}
              onClick={() => onDeleteQuote(q)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DC2626]/25 bg-[#FFFDF7] text-[#DC2626] hover:bg-[#FAD2D8] cursor-pointer"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  }

  if (item.kind === "invoice") {
    const inv = item.invoice;
    const isPaid = inv.status === "pagado";
    const isOverdue = inv.status === "vencido";
    const catMeta = getDocumentCategoryMeta("facturas");

    return (
      <div className="paper-sheet flex w-full max-w-full items-center gap-2 rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] pr-3 hover:border-[#EA580C] transition-colors">
        <button
          type="button"
          data-testid={`invoice-card-${inv.id}`}
          onClick={() => onOpenInvoice(inv.id)}
          className="flex min-w-0 flex-1 items-center justify-between gap-3 p-3.5 text-left cursor-pointer"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono font-mono-nums text-[13px] font-bold text-[#2C2621] tabular-nums">
                {inv.invoice_number}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  isPaid ? "status-emerald" : isOverdue ? "status-tangerine" : "status-mustard"
                }`}
              >
                {isPaid ? "Cobrada" : isOverdue ? "Vencida" : "Pendiente"}
              </span>
              <GeneratedOriginBadge />
              {showCategoryBadge && (
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${catMeta.badgeClass}`}>
                  {catMeta.label}
                </span>
              )}
              <span className="rounded-full border border-[#E5DFD2] bg-[#EFECE4] px-2 py-0.5 text-[10px] font-semibold text-[#6B6860]">
                {invoiceKindShort(inv.kind)}
              </span>
            </div>
            <div className="truncate text-[13px] font-semibold text-[#2C2621]">
              {inv.client_name_snapshot}
            </div>
            <div className="truncate font-mono text-[11px] text-[#6B6860] tabular-nums">
              {inv.issued_at_iso}
              {inv.job_code ? ` · ${inv.job_code}` : ""}
            </div>
          </div>

          <div className="shrink-0 text-right space-y-0.5">
            <div className="font-mono font-mono-nums text-[15px] font-bold text-[#2C2621] tabular-nums">
              {formatCentsEs(inv.total_cents)}
            </div>
            <div className="text-[11px] font-semibold text-[#D04B00]">Vista previa →</div>
          </div>
        </button>

        {onDeleteInvoice && (
          <button
            type="button"
            data-testid={`invoice-card-delete-${inv.id}`}
            aria-label={`Eliminar factura ${inv.invoice_number}`}
            onClick={() => onDeleteInvoice(inv)}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DC2626]/25 bg-[#FFFDF7] text-[#DC2626] hover:bg-[#FAD2D8] cursor-pointer"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  if (item.kind === "acta") {
    const acta = item.acta;
    const badge = ACTA_STATUS_BADGES[acta.estado];
    const catMeta = getDocumentCategoryMeta("actas_tecnicas");
    let progressLabel = "";
    try {
      const parsed = JSON.parse(acta.datos_json) as ActaPuestaEnMarchaData;
      const comp = computeActaCompletion(parsed, {
        cliente: acta.firma_cliente_base64,
        instalador: acta.firma_instalador_base64,
      });
      progressLabel = `${comp.completedBlocks}/${comp.totalBlocks} bloques`;
    } catch {
      progressLabel = "";
    }

    return (
      <button
        type="button"
        data-testid={`acta-list-item-${acta.id}`}
        onClick={() => onOpenActa(acta.id, acta.estado)}
        className="paper-sheet w-full rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 text-left hover:border-[#EA580C] transition-colors cursor-pointer space-y-1.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="font-mono-nums text-[13px] font-bold text-[#2C2621]">
              {acta.codigo_acta}
            </span>
            <span className="rounded-full border border-[#E5DFD2] bg-[#EFECE4] px-2 py-0.5 text-[10px] font-semibold text-[#6B6860]">
              {ESPECIALIDAD_LABELS[acta.especialidad]}
            </span>
            <GeneratedOriginBadge />
            {showCategoryBadge && (
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${catMeta.badgeClass}`}>
                {catMeta.label}
              </span>
            )}
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
            {badge.label}
          </span>
        </div>

        <div className="truncate text-[13px] font-semibold text-[#2C2621]">
          {acta.client_name || acta.job_title || "Sin cliente ni obra asignada"}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B6860]">
          <span className="font-mono-nums truncate">
            {acta.fecha_emision_iso}
            {acta.job_code ? ` · ${acta.job_code}` : ""}
          </span>
          {progressLabel && (
            <span className="shrink-0 font-mono-nums font-semibold text-[#4A2500]">
              {progressLabel}
            </span>
          )}
        </div>
      </button>
    );
  }

  const t = item.ticket;
  const catMeta = getDocumentCategoryMeta("tickets");
  const captureOriginLabel =
    t.capture_source === "manual"
      ? "Manual"
      : isDesktopWeb
        ? "OCR"
        : t.capture_source === "document_scanner"
          ? "OCR · Escáner"
          : "OCR";

  return (
    <div className="receipt-slip flex w-full max-w-full items-center gap-2 border-x border-[#E5DFD2] pr-3 hover:border-[#EA580C] transition-colors">
      <button
        type="button"
        data-testid={`ticket-card-${t.id}`}
        onClick={() => onOpenTicket(t.id)}
        className="flex min-w-0 flex-1 items-center justify-between gap-3 p-3.5 text-left cursor-pointer"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="truncate text-[14px] font-semibold text-[#2C2621]">
            {t.supplier_name}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#6B6860]">
            <GeneratedOriginBadge />
            {showCategoryBadge && (
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${catMeta.badgeClass}`}>
                {catMeta.label}
              </span>
            )}
            <span className="badge-expense rounded-full px-2 py-0.5 capitalize">{t.category}</span>
            <span className="rounded-full border border-[#E5DFD2] bg-[#F5F1E6] px-2 py-0.5 text-[10px] text-[#4A433C]">
              {captureOriginLabel}
            </span>
          </div>
          <div className="truncate font-mono text-[11px] text-[#6B6860] tabular-nums">
            {t.issue_date_iso} · Base {formatCentsEs(t.base_cents)}
            {t.job_code ? ` · ${t.job_code}` : ""}
          </div>
        </div>

        <div className="shrink-0 text-right space-y-0.5">
          <div className="font-mono text-[15px] font-bold text-[#2C2621] tabular-nums">
            {formatCentsEs(t.total_cents)}
          </div>
          <div className="text-[11px] font-semibold text-[#D04B00]">Ver ficha →</div>
        </div>
      </button>

      {onDeleteTicket && (
        <button
          type="button"
          data-testid={`ticket-card-delete-${t.id}`}
          aria-label={`Eliminar ticket ${t.supplier_name}`}
          onClick={() => onDeleteTicket(t)}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DC2626]/25 bg-[#FFFDF7] text-[#DC2626] hover:bg-[#FAD2D8] cursor-pointer"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
