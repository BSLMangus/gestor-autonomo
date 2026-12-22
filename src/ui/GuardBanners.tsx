import type { RecoveredDraft } from "../core/contracts/types";

interface GuardBannersProps {
  storageError: string | null;
  storageMode?: "capacitor_wal" | "web_opfs_worker" | "memory";
  isWeb?: boolean;
  onOpenBackupSettings?: () => void;
  recoveredDrafts: RecoveredDraft[];
  onReopenDraft: (draftId: string) => Promise<void>;
  onDismissDraft: (draftId: string) => Promise<void>;
}

export function GuardBanners({
  storageError,
  storageMode,
  isWeb,
  onOpenBackupSettings,
  recoveredDrafts,
  onReopenDraft,
  onDismissDraft,
}: GuardBannersProps) {
  if (!storageError && recoveredDrafts.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2 bg-transparent px-4 pt-2">
      {storageError && (
        <div
          role="alert"
          data-testid="storage-error-banner"
          className="rounded-2xl border border-[#DC2626]/30 bg-[#FAD2D8] px-3.5 py-2.5 text-xs font-semibold text-[#5A121C] space-y-2"
        >
          <div>{storageError}</div>
          {isWeb && storageMode === "memory" && onOpenBackupSettings && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium">
              <span className="min-w-0 flex-1">
                Puedes exportar una copia cifrada de los datos de la base de datos (sin los archivos adjuntos de Documentos).
              </span>
              <button
                type="button"
                data-testid="storage-error-backup-btn"
                onClick={onOpenBackupSettings}
                className="shrink-0 rounded-xl bg-[#5A121C] px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
              >
                Ir a copias
              </button>
            </div>
          )}
        </div>
      )}

      {recoveredDrafts.map((draft) => (
        <div
          key={draft.id}
          data-testid={`recovered-draft-banner-${draft.id}`}
          className="postit-note postit-yellow border border-[#E6B84C]/50 p-3 text-xs text-[#3E3300]"
        >
          <div className="font-bold">
            Borrador pendiente recuperado ({draft.pending_gate === "gate_1_quote" ? "Presupuesto" : "Ticket de gasto"})
          </div>
          <div className="mt-0.5 text-[11px] opacity-90">
            Hilo: {draft.thread_id} · Versión previa: {draft.original_schema_version}
          </div>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              data-testid={`reopen-draft-${draft.id}`}
              onClick={() => void onReopenDraft(draft.id)}
              className="min-h-[40px] rounded-xl bg-[#D97706] px-3.5 text-xs font-semibold text-white cursor-pointer"
            >
              Reabrir borrador
            </button>
            <button
              type="button"
              data-testid={`dismiss-draft-${draft.id}`}
              onClick={() => void onDismissDraft(draft.id)}
              className="min-h-[40px] rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3.5 text-xs font-semibold text-[#3E3300] cursor-pointer"
            >
              Descartar
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
