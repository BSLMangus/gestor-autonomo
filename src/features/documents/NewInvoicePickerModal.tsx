import { FileSpreadsheet, FileText, Plus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { InvoiceRow, SqliteExecutor } from "../../core/contracts/types";
import { InvoicesRepository } from "../../core/db/repositories/invoicesRepo";
import { QuotesRepository, type QuoteWithJobSummary } from "../../core/db/repositories/quotesRepo";
import {
  formatCentsEs,
  formatPercentEs,
  parseQuotePaymentScheduleJson,
  resolveQuoteAdvancePolicy,
} from "../../core/fiscal/fiscalEngine";
import { BACK_PRIORITY } from "../../core/navigation/routes";

interface NewInvoicePickerModalProps {
  open: boolean;
  executor: SqliteExecutor;
  refreshTick: number;
  registerBackHandler?: (priority: number, handler: () => boolean) => () => void;
  onClose: () => void;
  onEmitInvoice: (params: {
    action_type: "request_advance_gate" | "request_invoice_gate";
    job_id: string;
    quote_id: string;
    billing_sub_intent: "advance_40" | "final_invoice";
  }) => Promise<void> | void;
  onOpenQuoteDetail: (quoteId: string) => void;
  onCreateNewQuote: () => Promise<void> | void;
}

export function NewInvoicePickerModal({
  open,
  executor,
  refreshTick,
  registerBackHandler,
  onClose,
  onEmitInvoice,
  onOpenQuoteDetail,
  onCreateNewQuote,
}: NewInvoicePickerModalProps) {
  const [loading, setLoading] = useState(false);
  const [quotes, setQuotes] = useState<QuoteWithJobSummary[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);

  useEffect(() => {
    if (!open || !registerBackHandler) return;
    return registerBackHandler(BACK_PRIORITY.MODAL_SECONDARY, () => {
      onClose();
      return true;
    });
  }, [open, registerBackHandler, onClose]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    Promise.all([
      new QuotesRepository(executor).listPaginated({ limit: 100, offset: 0 }),
      new InvoicesRepository(executor).listAll(),
    ])
      .then(([quotesRes, invs]) => {
        if (!active) return;
        setQuotes(quotesRes.items);
        setInvoices(invs);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, executor, refreshTick]);

  const eligibleQuotes = useMemo(() => {
    return quotes.filter((q) => {
      if (q.status === "rechazado") return false;
      if (q.job_status === "cancelado") return false;
      const hasFinal = invoices.some(
        (inv) =>
          inv.series_type === "FAC" && (inv.quote_id === q.id || inv.job_id === q.job_id)
      );
      return !hasFinal;
    });
  }, [quotes, invoices]);

  if (!open) return null;

  return (
    <div
      data-testid="new-invoice-picker-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Emitir nueva factura"
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center bg-[#4B7094]/45 backdrop-blur-[1px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="clipboard-panel relative flex max-h-[86dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-[#E5DFD2] bg-[#FFFDF7] shadow-2xl text-[#2C2621]">
        {/* Cabecera */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5DFD2] bg-[#F5F1E6] px-4 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFD6B0] text-[#4A2500]">
              <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-[16px] font-bold text-[#2C2621]">Nueva factura</h3>
              <p className="truncate text-[11px] text-[#6B6860]">
                Emisión legal vinculada a presupuesto y obra (RD 1619/2012)
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="new-invoice-picker-close-btn"
            aria-label="Cerrar selector de factura"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#6B6860] hover:bg-[#E5DFD2]/70 cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Contenido */}
        <div className="min-h-0 flex-1 overflow-y-auto no-scrollbar p-4 space-y-3">
          {loading ? (
            <div className="rounded-2xl border border-[#E5DFD2] bg-[#F5F1E6]/50 p-6 text-center text-xs text-[#6B6860]">
              Buscando presupuestos pendientes de facturar...
            </div>
          ) : eligibleQuotes.length === 0 ? (
            <div
              data-testid="new-invoice-picker-empty"
              className="paper-sheet rounded-2xl border border-dashed border-[#E5DFD2] bg-[#FFFDF7] p-6 text-center space-y-3"
            >
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFD6B0]/60 text-[#4A2500]">
                <FileText className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-[#2C2621]">
                  No hay presupuestos pendientes de facturar
                </p>
                <p className="text-xs text-[#6B6860]">
                  Para emitir una factura legal correlativa necesitas un presupuesto activo asociado a
                  una obra y un cliente con datos fiscales.
                </p>
              </div>
              <button
                type="button"
                data-testid="new-invoice-create-quote-btn"
                onClick={() => {
                  onClose();
                  void onCreateNewQuote();
                }}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#EA580C] px-4 text-sm font-bold text-white shadow-xs hover:bg-[#D04B00] cursor-pointer"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>+ Crear presupuesto nuevo para facturar</span>
              </button>
            </div>
          ) : (
            <>
              <p className="text-xs text-[#6B6860]">
                Elige el presupuesto que quieres facturar para abrir la validación fiscal:
              </p>
              <div className="space-y-2.5">
                {eligibleQuotes.map((q) => {
                  const hasAdvance = invoices.some(
                    (inv) =>
                      inv.series_type === "ANT" &&
                      (inv.quote_id === q.id || inv.job_id === q.job_id)
                  );
                  const advancePolicy = resolveQuoteAdvancePolicy(
                    parseQuotePaymentScheduleJson(q.payment_schedule_json)
                  );
                  const canAdvance = Boolean(q.client_id) && advancePolicy.allowAdvance && !hasAdvance;

                  return (
                    <div
                      key={q.id}
                      data-testid={`new-invoice-quote-option-${q.id}`}
                      className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[12px] font-bold text-[#6B6860] tabular-nums">
                              {q.quote_code}
                            </span>
                            {hasAdvance && (
                              <span className="rounded-full bg-[#CBE4F9] px-2 py-0.5 text-[10px] font-semibold text-[#143552]">
                                Anticipo emitido
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[14px] font-semibold text-[#2C2621]">
                            {q.job_code} · {q.job_title}
                          </div>
                          <div className="truncate text-[11px] text-[#6B6860]">
                            {q.client_name_snapshot || "Sin cliente asignado"}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-mono text-[14px] font-bold text-[#2C2621] tabular-nums">
                            {formatCentsEs(q.total_cents)}
                          </div>
                          <div className="text-[10px] text-[#6B6860]">IVA {q.vat_rate} %</div>
                        </div>
                      </div>

                      {!q.client_id ? (
                        <div className="space-y-2 rounded-xl border border-[#D97706]/25 bg-[#FEF9C3]/60 p-2.5">
                          <p className="text-[11px] text-[#713F12]">
                            Falta asignar un cliente con NIF y domicilio fiscal (RD 1619/2012).
                          </p>
                          <button
                            type="button"
                            data-testid={`new-invoice-assign-client-${q.id}`}
                            onClick={() => {
                              onClose();
                              onOpenQuoteDetail(q.id);
                            }}
                            className="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl bg-[#D97706] px-3 text-xs font-bold text-white hover:bg-[#B45309] cursor-pointer"
                          >
                            Asignar cliente en presupuesto
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {canAdvance && (
                            <button
                              type="button"
                              data-testid={`new-invoice-advance-btn-${q.id}`}
                              onClick={() => {
                                onClose();
                                void onEmitInvoice({
                                  action_type: "request_advance_gate",
                                  job_id: q.job_id,
                                  quote_id: q.id,
                                  billing_sub_intent: "advance_40",
                                });
                              }}
                              className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-xl bg-[#D04B00] px-3 text-xs font-bold text-white hover:bg-[#EA580C] cursor-pointer"
                            >
                              Anticipo {formatPercentEs(advancePolicy.advancePercent)}
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid={`new-invoice-emit-btn-${q.id}`}
                            onClick={() => {
                              onClose();
                              void onEmitInvoice({
                                action_type: "request_invoice_gate",
                                job_id: q.job_id,
                                quote_id: q.id,
                                billing_sub_intent: "final_invoice",
                              });
                            }}
                            className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-xl bg-[#4B7094] px-3 text-xs font-bold text-[#FFFDF9] hover:bg-[#3F6080] cursor-pointer"
                          >
                            {hasAdvance
                              ? "Factura final"
                              : !advancePolicy.allowAdvance
                                ? "Factura completa"
                                : "Facturar"}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Pie */}
        {!loading && eligibleQuotes.length > 0 && (
          <div className="shrink-0 border-t border-[#E5DFD2] bg-[#F5F1E6] px-4 py-3">
            <button
              type="button"
              data-testid="new-invoice-create-quote-btn"
              onClick={() => {
                onClose();
                void onCreateNewQuote();
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#EA580C]/40 bg-[#FFFDF7] px-3 text-xs font-bold text-[#D04B00] hover:bg-[#FFD6B0]/50 cursor-pointer"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>+ Crear presupuesto nuevo para facturar</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
