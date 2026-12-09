import { ArrowLeft, Pencil, Save, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { LocalInferenceAdapterImpl } from "../../agent/inference/localInferenceAdapter";
import {
  patchTicketDraftByVoice,
  type VoiceDisambiguationPayload,
} from "../../agent/voiceFormPatcher";
import type {
  ExpenseTicketRow,
  Gate2TicketDraftPayload,
  JobRow,
  LocalFileBridge,
  SqliteExecutor,
  TicketVatRate,
} from "../../core/contracts/types";
import { JobsRepository } from "../../core/db/repositories/jobsRepo";
import { getTicketAllImageUris, TicketsRepository } from "../../core/db/repositories/ticketsRepo";
import { deriveFiscalQuarter, isValidIsoDate } from "../../core/fiscal/dateQuarter";
import { computeInverseVat21, formatCentsEs } from "../../core/fiscal/fiscalEngine";
import type { VoiceInputAdapter } from "../../core/hardware/voiceAdapter";
import { ConfirmDeleteDialog } from "../../ui/ConfirmDeleteDialog";
import { InlineVoiceFormTrigger } from "../../ui/ContextualVoiceDock";

interface TicketDetailViewProps {
  ticketId: string;
  executor: SqliteExecutor;
  fileBridge: LocalFileBridge;
  refreshTick: number;
  voiceAdapter?: VoiceInputAdapter;
  inferenceAdapter?: LocalInferenceAdapterImpl;
  registerBackHandler?: (priority: number, handler: () => boolean) => () => void;
  onBack: () => void;
  onOpenJob: (jobId: string) => void;
  onDataChanged: () => Promise<void>;
}

const TICKET_CATEGORIES = ["materiales", "herramientas", "transporte", "subcontrata", "otros"];
const VAT_OPTIONS: TicketVatRate[] = [21, 10, 4, 0, "mixed"];

function centsToEur(cents: number): string {
  return (cents / 100).toFixed(2);
}

function eurToCents(raw: string): number {
  const parsed = Number.parseFloat(raw.replace(",", ".").trim());
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

function formatTicketCaptureOrigin(ticket: ExpenseTicketRow): string {
  if (ticket.capture_source === "document_scanner") {
    return ticket.ocr_confidence > 0
      ? `Escáner documental · OCR ${ticket.ocr_confidence} %`
      : "Escáner documental";
  }
  if (ticket.capture_source === "manual") {
    return "Entrada manual";
  }
  if (ticket.capture_source === "camera") {
    return ticket.ocr_confidence > 0 ? `Cámara · OCR ${ticket.ocr_confidence} %` : "Cámara";
  }
  return ticket.ocr_confidence > 0 ? `OCR ${ticket.ocr_confidence} %` : "Entrada manual";
}

export function TicketDetailView({
  ticketId,
  executor,
  fileBridge,
  refreshTick,
  voiceAdapter,
  inferenceAdapter,
  registerBackHandler,
  onBack,
  onOpenJob,
  onDataChanged,
}: TicketDetailViewProps) {
  const [loading, setLoading] = useState(true);
  const [ticket, setTicket] = useState<ExpenseTicketRow | null>(null);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [resolvedPages, setResolvedPages] = useState<Array<{ uri: string; url: string }>>([]);
  const [activePageIndex, setActivePageIndex] = useState(0);

  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [supplierName, setSupplierName] = useState("");
  const [supplierNif, setSupplierNif] = useState("");
  const [issueDateIso, setIssueDateIso] = useState("");
  const [category, setCategory] = useState("materiales");
  const [jobId, setJobId] = useState<string | null>(null);
  const [vatRate, setVatRate] = useState<TicketVatRate>(21);
  const [baseCents, setBaseCents] = useState(0);
  const [vatCents, setVatCents] = useState(0);
  const [totalCents, setTotalCents] = useState(0);
  const [voiceUndoStack, setVoiceUndoStack] = useState<Gate2TicketDraftPayload[]>([]);
  const [voiceChanges, setVoiceChanges] = useState<string[]>([]);
  const [voiceWarnings, setVoiceWarnings] = useState<string[]>([]);
  const [voiceDisambig, setVoiceDisambig] = useState<VoiceDisambiguationPayload | null>(null);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const hydrateForm = (t: ExpenseTicketRow) => {
    setSupplierName(t.supplier_name);
    setSupplierNif(t.supplier_nif);
    setIssueDateIso(t.issue_date_iso);
    setCategory(t.category);
    setJobId(t.job_id);
    setVatRate(
      t.vat_rate_label === "mixed"
        ? "mixed"
        : (Number(t.vat_rate_label) as TicketVatRate)
    );
    setBaseCents(t.base_cents);
    setVatCents(t.vat_cents);
    setTotalCents(t.total_cents);
  };

  const loadTicket = async () => {
    setLoading(true);
    try {
      const [t, jobList] = await Promise.all([
        new TicketsRepository(executor).getById(ticketId),
        new JobsRepository(executor).listAll(),
      ]);
      setTicket(t);
      setJobs(jobList.filter((j) => j.status !== "cancelado"));
      if (t) hydrateForm(t);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setEditing(false);
    setConfirmDelete(false);
    setDeleteError(null);
    setErrorMsg(null);
    setStatusMsg(null);
    void loadTicket();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId, executor, refreshTick]);

  const ticketPageUris = useMemo(
    () => (ticket ? getTicketAllImageUris(ticket) : []),
    [ticket]
  );
  const ticketPageUrisKey = ticketPageUris.join("\0");

  useEffect(() => {
    setActivePageIndex(0);
  }, [ticketPageUrisKey]);

  useEffect(() => {
    let active = true;
    const revokers: Array<() => void> = [];
    if (ticketPageUris.length === 0) {
      setResolvedPages([]);
      return;
    }
    Promise.all(
      ticketPageUris.map(async (uri) => {
        try {
          const res = await fileBridge.resolveDisplayUrl(uri);
          if (!res) return null;
          revokers.push(res.revoke);
          return { uri, url: res.url };
        } catch {
          return null;
        }
      })
    )
      .then((pages) => {
        if (!active) {
          for (const rev of revokers) rev();
          return;
        }
        setResolvedPages(pages.filter((p): p is { uri: string; url: string } => p !== null));
      })
      .catch(() => {
        if (active) setResolvedPages([]);
      });
    return () => {
      active = false;
      for (const rev of revokers) rev();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileBridge, ticketPageUrisKey]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const updated = await new TicketsRepository(executor).updateWithin2Cents(ticket.id, {
        supplier_name: supplierName,
        supplier_nif: supplierNif,
        issue_date_iso: issueDateIso,
        category,
        job_id: jobId,
        vat_rate: vatRate,
        base_cents: baseCents,
        vat_cents: vatCents,
        total_cents: totalCents,
      });
      setTicket(updated);
      hydrateForm(updated);
      setEditing(false);
      await onDataChanged();
      setStatusMsg("Ticket actualizado correctamente.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!ticket) return;
    setDeleteError(null);
    setBusy(true);
    try {
      await new TicketsRepository(executor).delete(ticket.id, fileBridge);
      await onDataChanged();
      setConfirmDelete(false);
      onBack();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  if (loading && !ticket) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-xs text-[#6B6860] cotton-paper">
        Cargando detalle de ticket...
      </div>
    );
  }

  if (!ticket) {
    return (
      <div
        data-testid="ticket-not-found-view"
        className="flex flex-1 flex-col items-center justify-center p-6 text-center space-y-3 cotton-paper"
      >
        <p className="text-sm font-bold text-[#2C2621]">Ticket no encontrado</p>
        <button
          type="button"
          onClick={onBack}
          className="min-h-11 rounded-xl bg-[#4B7094] px-4 text-xs font-semibold text-[#FFFDF9] cursor-pointer"
        >
          Volver
        </button>
      </div>
    );
  }

  const linkedJob = ticket.job_id ? jobs.find((j) => j.id === ticket.job_id) ?? null : null;
  const computedQuarter = isValidIsoDate(issueDateIso)
    ? deriveFiscalQuarter(issueDateIso)
    : ticket.quarter;
  const diffCents = Math.abs(baseCents + vatCents - totalCents);

  return (
    <div
      data-testid="ticket-detail-view"
      className="flex flex-1 flex-col overflow-y-auto overflow-x-hidden no-scrollbar p-4 pb-8 space-y-4 cotton-paper text-[#2C2621] text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          data-testid="back-from-ticket-btn"
          onClick={onBack}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[#E5DFD2] bg-[#FFFDF7] px-3.5 text-[12px] font-semibold text-[#2C2621] shadow-xs cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Volver</span>
        </button>

        {!editing && (
          <button
            type="button"
            data-testid="ticket-detail-edit-btn"
            onClick={() => {
              hydrateForm(ticket);
              setEditing(true);
            }}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#4B7094] hover:bg-[#3F5F7E] px-4 text-[12px] font-semibold text-[#FFFDF9] cursor-pointer transition-colors"
          >
            <Pencil className="h-4 w-4 shrink-0" />
            <span>Editar ticket</span>
          </button>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="paper-sheet rounded-2xl border border-[#DC2626]/30 bg-[#FAD2D8] p-3 text-xs text-[#5A121C] break-words"
        >
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div
          role="status"
          className="paper-sheet rounded-2xl border border-[#1E8E5A]/30 bg-[#D4EDDA] p-3 font-semibold text-[#1B3A24] break-words"
        >
          {statusMsg}
        </div>
      )}

      {resolvedPages.length > 0 && (() => {
        const totalPages = resolvedPages.length;
        const safeIdx = Math.min(activePageIndex, totalPages - 1);
        const activePage = resolvedPages[safeIdx];
        if (!activePage) return null;
        return (
          <div className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#6B6860]">
              <span>Imagen del ticket</span>
              {totalPages > 1 && (
                <span data-testid="ticket-page-indicator" className="font-mono tabular-nums text-[#2C2621]">
                  Página {safeIdx + 1} de {totalPages}
                </span>
              )}
            </div>
            <img
              src={activePage.url}
              alt={
                totalPages > 1
                  ? `Ticket ${ticket.supplier_name} (página ${safeIdx + 1} de ${totalPages})`
                  : `Ticket ${ticket.supplier_name}`
              }
              className="max-h-56 w-full rounded-xl object-contain bg-[#F5F1E6]"
            />
            {totalPages > 1 && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="ticket-page-prev-btn"
                    disabled={safeIdx === 0}
                    onClick={() => setActivePageIndex((i) => Math.max(0, i - 1))}
                    className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-3 py-1.5 text-[11px] font-semibold text-[#2C2621] disabled:opacity-40 cursor-pointer"
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    data-testid="ticket-page-next-btn"
                    disabled={safeIdx >= totalPages - 1}
                    onClick={() => setActivePageIndex((i) => Math.min(totalPages - 1, i + 1))}
                    className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-3 py-1.5 text-[11px] font-semibold text-[#2C2621] disabled:opacity-40 cursor-pointer"
                  >
                    Siguiente
                  </button>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {resolvedPages.map((page, idx) => (
                    <button
                      key={page.uri}
                      type="button"
                      data-testid={`ticket-page-thumb-${idx}`}
                      aria-label={`Ver página ${idx + 1}`}
                      onClick={() => setActivePageIndex(idx)}
                      className={`h-12 w-12 shrink-0 overflow-hidden rounded-lg border-2 cursor-pointer ${
                        idx === safeIdx ? "border-[#EA580C]" : "border-[#E5DFD2] opacity-75"
                      }`}
                    >
                      <img
                        src={page.url}
                        alt={`Miniatura página ${idx + 1}`}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        );
      })()}

      {!editing ? (
        <>
          <section className="receipt-slip my-2 border-x border-[#E5DFD2] p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <span className="badge-expense inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase">
                  {ticket.category}
                </span>
                <h2 className="break-words [overflow-wrap:anywhere] text-[16px] font-bold text-[#2C2621]">
                  {ticket.supplier_name}
                </h2>
                <div className="font-mono text-[11px] text-[#6B6860] tabular-nums">
                  NIF/CIF: <strong className="text-[#2C2621]">{ticket.supplier_nif || "No especificado"}</strong>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-[11px] text-[#6B6860]">Total ticket</div>
                <div className="font-mono text-[18px] font-bold text-[#2C2621] tabular-nums">
                  {formatCentsEs(ticket.total_cents)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5">
                <div className="text-[10px] text-[#6B6860]">Base imponible</div>
                <div className="font-mono text-[13px] font-bold text-[#2C2621] tabular-nums">
                  {formatCentsEs(ticket.base_cents)}
                </div>
              </div>
              <div className="rounded-xl border border-[#1E8E5A]/30 bg-[#D4EDDA] p-2.5">
                <div className="text-[10px] text-[#1B3A24]">
                  IVA (
                  {ticket.vat_rate_label === "mixed" ? "Mixto" : `${ticket.vat_rate_label} %`})
                </div>
                <div className="font-mono text-[13px] font-bold text-[#14532D] tabular-nums">
                  {formatCentsEs(ticket.vat_cents)}
                </div>
              </div>
              <div className="rounded-xl bg-[#4B7094] p-2.5 text-[#FFFDF9]">
                <div className="text-[10px] opacity-85">Total pagado</div>
                <div className="font-mono text-[13px] font-bold tabular-nums">
                  {formatCentsEs(ticket.total_cents)}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 border-t border-dashed border-[#E5DFD2] pt-3 text-[#6B6860]">
              <div className="flex justify-between gap-2">
                <span>Fecha del ticket</span>
                <span className="font-mono font-semibold text-[#2C2621] tabular-nums">
                  {ticket.issue_date_iso}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Trimestre fiscal</span>
                <span className="font-mono font-semibold text-[#2C2621] tabular-nums">
                  {ticket.quarter}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Origen lectura</span>
                <span data-testid="ticket-capture-source" className="font-semibold text-[#2C2621]">
                  {formatTicketCaptureOrigin(ticket)}
                </span>
              </div>
              <div className="flex items-start justify-between gap-2">
                <span className="shrink-0">Obra vinculada</span>
                {linkedJob ? (
                  <button
                    type="button"
                    onClick={() => onOpenJob(linkedJob.id)}
                    className="text-right font-semibold text-[#D04B00] hover:underline break-words cursor-pointer"
                  >
                    <span className="font-mono">{linkedJob.job_code}</span> · {linkedJob.title} →
                  </button>
                ) : (
                  <span className="text-right font-semibold text-[#2C2621]">
                    Gasto general de empresa
                  </span>
                )}
              </div>
            </div>
          </section>

          <section className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-4">
            <button
              type="button"
              data-testid="ticket-detail-delete-btn"
              disabled={busy}
              onClick={() => {
                setDeleteError(null);
                setConfirmDelete(true);
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#DC2626]/30 bg-[#FFFDF7] font-semibold text-[#DC2626] hover:bg-[#FAD2D8] cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              <span>Eliminar ticket</span>
            </button>
          </section>

          <ConfirmDeleteDialog
            open={confirmDelete}
            title={`¿Eliminar ticket de ${ticket.supplier_name}?`}
            description={`Se eliminará este ticket de gasto (${formatCentsEs(ticket.total_cents)}) y su imagen asociada. Esta acción no se puede deshacer.`}
            warningNote="Se recalculará el IVA soportado y el beneficio neto en tu Hucha Fiscal."
            errorMsg={deleteError}
            busy={busy}
            confirmTestId="ticket-detail-confirm-delete-btn"
            registerBackHandler={registerBackHandler}
            onCancel={() => {
              if (!busy) {
                setConfirmDelete(false);
                setDeleteError(null);
              }
            }}
            onConfirm={handleDelete}
          />
        </>
      ) : (
        <form
          data-testid="ticket-detail-edit-form"
          onSubmit={(e) => void handleSave(e)}
          className="paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-4 space-y-3"
        >
          <div className="text-[14px] font-bold text-[#2C2621]">Editar ticket de gasto</div>

          <InlineVoiceFormTrigger
            voiceAdapter={voiceAdapter}
            registerBackHandler={registerBackHandler}
            testId="ticket-edit-voice-btn"
            title="Dictar cambios del ticket"
            placeholder="Ej: Proveedor Obramat, total 84,70 euros, categoría herramientas"
            examples={[
              "Total 145 euros con IVA al 21 %",
              "Categoría transporte, fecha de ayer",
            ]}
            buttonLabel="Dictar cambios"
            disabled={busy}
            lastChanges={voiceChanges}
            lastWarnings={voiceWarnings}
            canUndo={voiceUndoStack.length > 0}
            onUndo={() => {
              const prev = voiceUndoStack[voiceUndoStack.length - 1];
              if (!prev) return;
              setVoiceUndoStack((s) => s.slice(0, -1));
              setSupplierName(prev.supplier_name);
              setSupplierNif(prev.supplier_nif);
              setIssueDateIso(prev.issue_date_iso);
              setCategory(prev.category);
              setJobId(prev.job_id);
              setVatRate(prev.vat_rate ?? 21);
              setBaseCents(prev.base_cents);
              setVatCents(prev.vat_cents);
              setTotalCents(prev.total_cents);
              setVoiceChanges(["Último dictado deshecho"]);
              setVoiceWarnings([]);
              setVoiceDisambig(null);
            }}
            disambiguation={
              voiceDisambig
                ? {
                    prompt: voiceDisambig.prompt,
                    options: voiceDisambig.options,
                    onSelect: (id) => {
                      setJobId(id);
                      const hit = jobs.find((j) => j.id === id);
                      setVoiceChanges([hit ? `Obra: ${hit.job_code}` : "Obra vinculada"]);
                      setVoiceWarnings([]);
                      setVoiceDisambig(null);
                    },
                    onDismiss: () => setVoiceDisambig(null),
                  }
                : null
            }
            onTranscript={async (text) => {
              const currentDraft: Gate2TicketDraftPayload = {
                supplier_name: supplierName,
                supplier_nif: supplierNif,
                issue_date_iso: issueDateIso,
                quarter: computedQuarter,
                base_cents: baseCents,
                vat_rate: vatRate,
                vat_cents: vatCents,
                total_cents: totalCents,
                ocr_confidence: ticket.ocr_confidence,
                job_id: jobId,
                category,
                media_uri: ticket.image_uri,
                ...(ticketPageUris.length > 0 ? { media_uris: ticketPageUris } : {}),
                ...(ticket.capture_source ? { capture_source: ticket.capture_source } : {}),
              };
              const res = await patchTicketDraftByVoice(currentDraft, text, {
                executor,
                inferenceAdapter,
              });
              if (res.changed) {
                setVoiceUndoStack((s) => [...s.slice(-9), currentDraft]);
                setSupplierName(res.nextState.supplier_name);
                setSupplierNif(res.nextState.supplier_nif);
                setIssueDateIso(res.nextState.issue_date_iso);
                setCategory(res.nextState.category);
                setJobId(res.nextState.job_id);
                if (res.nextState.vat_rate !== undefined) setVatRate(res.nextState.vat_rate);
                setBaseCents(res.nextState.base_cents);
                setVatCents(res.nextState.vat_cents);
                setTotalCents(res.nextState.total_cents);
                setVoiceChanges(res.appliedChanges);
                setVoiceWarnings(res.warnings);
              } else if (!res.disambiguation) {
                setVoiceChanges([]);
                setVoiceWarnings(["No detecté cambios claros para el ticket."]);
              }
              setVoiceDisambig(res.disambiguation ?? null);
            }}
          />

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-semibold text-[#6B6860]" htmlFor="td-supplier">
                Proveedor *
              </label>
              <input
                id="td-supplier"
                data-testid="ticket-detail-supplier-input"
                type="text"
                disabled={busy}
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#6B6860]" htmlFor="td-nif">
                NIF/CIF proveedor
              </label>
              <input
                id="td-nif"
                type="text"
                disabled={busy}
                value={supplierNif}
                onChange={(e) => setSupplierNif(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 font-mono text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-[#6B6860]" htmlFor="td-date">
                Fecha ticket
              </label>
              <input
                id="td-date"
                type="date"
                disabled={busy}
                value={issueDateIso}
                onChange={(e) => setIssueDateIso(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 font-mono text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#6B6860]" htmlFor="td-cat">
                Categoría
              </label>
              <select
                id="td-cat"
                disabled={busy}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
              >
                {TICKET_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#6B6860]" htmlFor="td-job">
              Obra vinculada
            </label>
            <select
              id="td-job"
              disabled={busy}
              value={jobId ?? ""}
              onChange={(e) => setJobId(e.target.value || null)}
              className="mt-1 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
            >
              <option value="">Gasto general de empresa (sin obra)</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.job_code} · {j.title}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-[#6B6860]" htmlFor="td-base">
                Base (€)
              </label>
              <input
                id="td-base"
                data-testid="ticket-detail-base-input"
                type="number"
                step="0.01"
                min="0"
                disabled={busy}
                value={centsToEur(baseCents)}
                onChange={(e) => setBaseCents(eurToCents(e.target.value))}
                className="mt-1 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 font-mono text-xs text-[#2C2621] tabular-nums focus:border-[#EA580C] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#6B6860]" htmlFor="td-vat">
                IVA (€)
              </label>
              <input
                id="td-vat"
                data-testid="ticket-detail-vat-input"
                type="number"
                step="0.01"
                min="0"
                disabled={busy}
                value={centsToEur(vatCents)}
                onChange={(e) => setVatCents(eurToCents(e.target.value))}
                className="mt-1 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 font-mono text-xs text-[#2C2621] tabular-nums focus:border-[#EA580C] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#6B6860]" htmlFor="td-total">
                Total (€)
              </label>
              <input
                id="td-total"
                data-testid="ticket-detail-total-input"
                type="number"
                step="0.01"
                min="0"
                disabled={busy}
                value={centsToEur(totalCents)}
                onChange={(e) => setTotalCents(eurToCents(e.target.value))}
                className="mt-1 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 font-mono text-xs font-bold text-[#2C2621] tabular-nums focus:border-[#EA580C] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {VAT_OPTIONS.map((rate) => (
                <button
                  key={String(rate)}
                  type="button"
                  disabled={busy}
                  onClick={() => setVatRate(rate)}
                  className={`rounded-lg px-2 py-1 font-mono text-[11px] font-semibold cursor-pointer ${
                    vatRate === rate
                      ? "bg-[#4B7094] text-[#FFFDF9]"
                      : "bg-[#EFECE4] text-[#6B6860]"
                  }`}
                >
                  {rate === "mixed" ? "Mixto" : `${rate}%`}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={busy || totalCents <= 0}
              onClick={() => {
                const inv = computeInverseVat21(totalCents);
                setVatRate(21);
                setBaseCents(inv.baseCents);
                setVatCents(inv.vatCents);
              }}
              className="rounded-lg border border-[#E5DFD2] bg-[#FFD6B0] px-2.5 py-1 text-[11px] font-semibold text-[#4A2500] cursor-pointer"
            >
              Desglose inverso 21 %
            </button>
          </div>

          <div className="text-[11px] text-[#6B6860]">
            Trimestre: <strong className="font-mono text-[#2C2621]">{computedQuarter}</strong> · Diferencia:{" "}
            <strong
              className={`font-mono tabular-nums ${
                diffCents > 2 ? "text-[#DC2626]" : "text-[#1E8E5A]"
              }`}
            >
              {formatCentsEs(diffCents)}
            </strong>{" "}
            (máx. ±0,02 €)
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                hydrateForm(ticket);
                setEditing(false);
              }}
              className="min-h-[44px] rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-4 font-semibold text-[#2C2621] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="ticket-detail-save-btn"
              disabled={busy}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#D04B00] hover:bg-[#EA580C] px-4 font-semibold text-[#FFFDF9] cursor-pointer disabled:opacity-50 transition-colors"
            >
              <Save className="h-4 w-4" />
              <span>{busy ? "Guardando..." : "Guardar cambios"}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
