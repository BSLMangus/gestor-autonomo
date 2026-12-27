import { Flag, Trash2 } from "lucide-react";
import { useState } from "react";
import { DOCUMENT_SCANNER_UI_ENABLED } from "../../core/config/featureFlags";
import type {
  ActiveWidgetEnvelope,
  AiContentReportReason,
  ChatMessageRecord,
  InterruptPayload,
  PendingGate,
  QuickAction,
} from "../../core/contracts/types";
import { useIsDesktopWeb } from "../../ui/useIsDesktopWeb";
import { getOverlayMetaForWidget } from "./widgets/widgetTypes";

interface ChatTimelineViewProps {
  threadTitle: string;
  messages: ChatMessageRecord[];
  checkpointStatus: "idle" | "interrupted";
  activeInterrupt: InterruptPayload | null;
  isSubmitting: boolean;
  canDeleteThread?: boolean;
  reportedMessageIds?: Set<string>;
  onRequestDeleteThread?: () => void;
  onReportMessage?: (input: {
    threadId: string;
    messageId: string;
    reason: AiContentReportReason;
    details: string;
    messageExcerpt: string;
  }) => Promise<void>;
  onQuickAction: (action: QuickAction) => Promise<void>;
  onOpenWidget: (params: {
    widget: ActiveWidgetEnvelope;
    isActiveGate: boolean;
    activePendingGate: PendingGate | null;
  }) => void;
}

export function ChatTimelineView({
  threadTitle,
  messages,
  checkpointStatus,
  activeInterrupt,
  isSubmitting,
  canDeleteThread = false,
  reportedMessageIds,
  onRequestDeleteThread,
  onReportMessage,
  onQuickAction,
  onOpenWidget,
}: ChatTimelineViewProps) {
  const isDesktopWeb = useIsDesktopWeb();
  const [reportTarget, setReportTarget] = useState<ChatMessageRecord | null>(null);
  const [reportReason, setReportReason] = useState<AiContentReportReason>("offensive_or_inappropriate");
  const [reportDetails, setReportDetails] = useState("");
  const [reportingBusy, setReportingBusy] = useState(false);

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget || !onReportMessage || reportingBusy) return;
    setReportingBusy(true);
    try {
      await onReportMessage({
        threadId: reportTarget.thread_id,
        messageId: reportTarget.id,
        reason: reportReason,
        details: reportDetails,
        messageExcerpt: reportTarget.content,
      });
      setReportTarget(null);
      setReportDetails("");
      setReportReason("offensive_or_inappropriate");
    } finally {
      setReportingBusy(false);
    }
  };
  const activeGateId: PendingGate | null =
    checkpointStatus === "interrupted" && activeInterrupt ? activeInterrupt.gate_id : null;

  let lastMatchingWidgetMsgId: string | null = null;
  if (activeInterrupt) {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m?.widget_json?.ui_widget_type === activeInterrupt.ui_widget_type) {
        lastMatchingWidgetMsgId = m.id;
        break;
      }
    }
  }

  return (
    <div
      data-testid="chat-timeline"
      className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-3 bg-[#F9F7F2] cotton-paper text-[#2C2621] font-sans"
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="min-w-0 truncate text-[12px] font-semibold uppercase tracking-wide text-[#6B6860]">
          {threadTitle}
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          {checkpointStatus === "interrupted" && activeInterrupt && (
            <span
              data-testid="active-hitl-pill"
              className="rounded-full status-tangerine px-2.5 py-0.5 text-[11px] font-semibold"
            >
              Pendiente de tu confirmación
            </span>
          )}
          {canDeleteThread && onRequestDeleteThread && (
            <button
              type="button"
              data-testid="chat-header-delete-thread-btn"
              aria-label="Eliminar conversación actual"
              title="Eliminar conversación"
              disabled={isSubmitting}
              onClick={onRequestDeleteThread}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#DC2626]/25 bg-[#FAD2D8]/55 text-[#DC2626] hover:bg-[#FAD2D8] transition-colors cursor-pointer disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {messages.length === 0 ? (
        <article
          data-testid="assistant-empty-state"
          className="paper-sheet rounded-[20px] border border-[#E5DFD2] bg-[#FFFDF7] p-4 text-[14px] leading-relaxed text-[#2C2621]"
        >
          <p className="font-semibold text-[#2C2621]">
            {isDesktopWeb
              ? "Conversación lista. Escribe abajo, pulsa el micrófono para dictar o usa «Subir documento» para importar un archivo."
              : DOCUMENT_SCANNER_UI_ENABLED
                ? "Conversación lista. Escribe abajo, pulsa el micrófono para dictar o usa la cámara para escanear un documento."
                : "Conversación lista. Escribe abajo o pulsa el micrófono para dictar."}
          </p>
          <p className="mt-1.5 text-[12px] text-[#6B6860]">
            Cuando generes un presupuesto, parte de agenda, ticket, ficha de cliente o entrada de diario se abrirá directamente en pantalla completa para que lo revises y confirmes.
          </p>
        </article>
      ) : (
        messages.map((msg, msgIdx) => {
          const isUser = msg.role === "user";
          const isLatestMessage = msgIdx === messages.length - 1;
          const isThisActiveGate =
            activeGateId !== null && msg.id === lastMatchingWidgetMsgId;
          const contextualActions = (msg.quick_actions_json ?? []).filter((qa) => {
            if (qa.action_type === "resolve_disambiguation") return true;
            if (!isLatestMessage || isUser) return false;
            return (
              qa.action_type === "start_empty_quote" ||
              qa.action_type === "manual_ticket_entry" ||
              qa.action_type === "start_empty_client" ||
              qa.action_type === "open_fiscal_piggybank" ||
              qa.action_type === "open_schedule_log"
            );
          });
          const widgetMeta = msg.widget_json
            ? getOverlayMetaForWidget(msg.widget_json)
            : null;

          return (
            <article
              key={msg.id}
              data-testid={`chat-msg-${msg.role}`}
              className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[92%] rounded-[20px] px-4 py-3 text-[14px] leading-relaxed ${
                  isUser
                    ? "bg-[#FFD6B0] border border-[#E5DFD2] text-[#2C2621] rounded-br-sm shadow-[0_2px_8px_rgba(44,38,33,0.06)]"
                    : "paper-sheet bg-[#FFFDF7] border border-[#E5DFD2] text-[#2C2621] rounded-bl-sm w-full"
                }`}
              >
                <p className="whitespace-pre-wrap">{msg.content}</p>

                {/* Resumen compacto clicable en el historial: despliega la tarjeta en vista protagonista */}
                {msg.widget_json && widgetMeta && (
                  <div className="mt-3 flex items-center justify-between gap-2.5 rounded-2xl border border-[#E5DFD2] bg-[#F5F1E6] px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div
                        className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                          isThisActiveGate ? "status-tangerine" : "status-cobalt"
                        }`}
                      >
                        {widgetMeta.badge}
                      </div>
                      <div className="mt-0.5 truncate text-[13px] font-semibold text-[#2C2621]">
                        {widgetMeta.title}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid={`open-msg-widget-${msg.id}`}
                      onClick={() =>
                        onOpenWidget({
                          widget: msg.widget_json!,
                          isActiveGate: isThisActiveGate,
                          activePendingGate: isThisActiveGate ? activeGateId : null,
                        })
                      }
                      className="min-h-[40px] shrink-0 rounded-xl bg-[#EA580C] hover:bg-[#D04B00] px-3.5 text-xs font-semibold text-white cursor-pointer transition-colors"
                    >
                      {isThisActiveGate ? "Revisar" : "Abrir"}
                    </button>
                  </div>
                )}

                {/* Chips de desambiguación y acciones contextuales del último turno */}
                {contextualActions.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {contextualActions.map((qa) => (
                      <button
                        key={qa.id}
                        type="button"
                        data-testid={`quick-action-${qa.id}`}
                        disabled={isSubmitting || checkpointStatus === "interrupted"}
                        onClick={() => void onQuickAction(qa)}
                        className="min-h-[42px] rounded-xl border border-[#E5DFD2] bg-[#FFD6B0] px-3.5 py-1.5 text-xs font-semibold text-[#2C2621] hover:border-[#EA580C] disabled:opacity-50 cursor-pointer transition-colors"
                      >
                        {qa.label}
                      </button>
                    ))}
                  </div>
                )}

                {!isUser && onReportMessage && (
                  <div className="mt-2.5 flex items-center justify-end border-t border-[#E5DFD2]/70 pt-2">
                    {reportedMessageIds?.has(msg.id) ? (
                      <span
                        data-testid={`reported-ai-badge-${msg.id}`}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6B6860]"
                      >
                        <Flag className="h-3 w-3 text-[#D04B00]" aria-hidden="true" />
                        Respuesta reportada
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-testid={`report-ai-msg-${msg.id}`}
                        onClick={() => {
                          setReportTarget(msg);
                          setReportReason("offensive_or_inappropriate");
                          setReportDetails("");
                        }}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#6B6860] hover:bg-[#F5F1E6] hover:text-[#2C2621] cursor-pointer transition-colors"
                      >
                        <Flag className="h-3 w-3" aria-hidden="true" />
                        Reportar respuesta
                      </button>
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })
      )}

      {reportTarget && (
        <div
          data-testid="ai-report-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-report-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C2621]/55 p-4"
        >
          <form
            onSubmit={(e) => void handleSubmitReport(e)}
            className="clipboard-panel w-full max-w-sm rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-4 space-y-3"
          >
            <h3 id="ai-report-title" className="text-sm font-bold text-[#2C2621]">
              Reportar respuesta del asistente
            </h3>
            <p className="text-xs text-[#6B6860]">
              Ayúdanos a mejorar la seguridad y precisión de la IA local marcando esta respuesta.
            </p>
            <div className="space-y-1.5">
              {[
                { id: "offensive_or_inappropriate" as const, label: "Contenido ofensivo o inadecuado" },
                { id: "incorrect_or_fabricated" as const, label: "Información incorrecta o inventada" },
                { id: "privacy_or_legal" as const, label: "Contenido ilegal o de riesgo" },
                { id: "other" as const, label: "Otro motivo" },
              ].map((opt) => (
                <label
                  key={opt.id}
                  className="flex items-center gap-2 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-3 py-2 text-xs font-medium text-[#2C2621] cursor-pointer"
                >
                  <input
                    type="radio"
                    name="ai-report-reason"
                    checked={reportReason === opt.id}
                    onChange={() => setReportReason(opt.id)}
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
            <textarea
              rows={2}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Detalles adicionales (opcional)..."
              className="w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-xs text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={reportingBusy}
                onClick={() => setReportTarget(null)}
                className="min-h-[42px] flex-1 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] text-xs font-bold text-[#2C2621] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="ai-report-submit-btn"
                disabled={reportingBusy}
                className="min-h-[42px] flex-1 rounded-xl bg-[#D04B00] hover:bg-[#EA580C] text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {reportingBusy ? "Enviando..." : "Enviar reporte"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
