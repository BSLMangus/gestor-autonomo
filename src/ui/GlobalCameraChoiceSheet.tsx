import { Camera, ChevronRight, FileScan, ReceiptText, X } from "lucide-react";

interface GlobalCameraChoiceSheetProps {
  open: boolean;
  isSubmitting: boolean;
  onChooseArchiveDocument?: () => Promise<void> | void;
  onChooseScanDocument: () => Promise<void> | void;
  onChooseSitePhoto: () => Promise<void> | void;
  onClose: () => void;
}

export function GlobalCameraChoiceSheet({
  open,
  isSubmitting,
  onChooseArchiveDocument,
  onChooseScanDocument,
  onChooseSitePhoto,
  onClose,
}: GlobalCameraChoiceSheetProps) {
  if (!open) return null;

  return (
    <div
      data-testid="global-camera-choice-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="¿Qué quieres capturar?"
      className="fixed inset-0 z-50 flex flex-col justify-end bg-[#2C2621]/45 backdrop-blur-[1px]"
    >
      <div className="clipboard-panel mx-auto w-full max-w-md rounded-t-[24px] border-t border-[#DFD9CA] bg-[#FFFDF7] p-4 pb-6 space-y-4">
        <div className="mx-auto h-1.5 w-10 rounded-full bg-[#E5DFD2]" />

        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[16px] font-semibold text-[#2C2621]">¿Qué quieres capturar?</h3>
            <p className="text-[13px] text-[#6B6860]">
              Todo se procesa y guarda en tu teléfono
            </p>
          </div>
          <button
            type="button"
            data-testid="camera-choice-cancel-btn"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Cerrar selector de captura"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#6B6860] hover:bg-[#EFECE4] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col gap-3">
          {onChooseArchiveDocument && (
            <button
              type="button"
              data-testid="camera-choice-document-btn"
              disabled={isSubmitting}
              onClick={() => void onChooseArchiveDocument()}
              className="paper-sheet flex min-h-[76px] items-center justify-between gap-3 rounded-2xl border border-[#EA580C]/35 bg-[#FFFDF7] p-4 text-left hover:border-terracotta transition-colors disabled:opacity-50 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#CBE4F9] text-[#143552]">
                  <FileScan className="h-6 w-6" />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-[#2C2621]">
                    Escanear documento
                  </div>
                  <div className="text-[12px] text-[#6B6860]">
                    Vista previa y archivo en carpetas (Facturas, Albaranes, Actas...)
                  </div>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-[#6B6860]" />
            </button>
          )}

          <button
            type="button"
            data-testid="camera-choice-ticket-btn"
            disabled={isSubmitting}
            onClick={() => void onChooseScanDocument()}
            className="paper-sheet flex min-h-[76px] items-center justify-between gap-3 rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-4 text-left hover:border-terracotta transition-colors disabled:opacity-50 cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#FFD6B0] text-[#4A2500]">
                <ReceiptText className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-[#2C2621]">
                  Escanear ticket o factura
                </div>
                <div className="text-[12px] text-[#6B6860]">
                  Registra un gasto con OCR directamente en tu Hucha Fiscal
                </div>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-[#6B6860]" />
          </button>

          <button
            type="button"
            data-testid="camera-choice-sitelog-btn"
            disabled={isSubmitting}
            onClick={() => void onChooseSitePhoto()}
            className="paper-sheet flex min-h-[76px] items-center justify-between gap-3 rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-4 text-left hover:border-terracotta transition-colors disabled:opacity-50 cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#D4EDDA] text-[#1B3A24]">
                <Camera className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-[#2C2621]">
                  Foto para Diario de Obra
                </div>
                <div className="text-[12px] text-[#6B6860]">
                  Cámara normal sin filtros con sello de fecha y obra vinculada
                </div>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-[#6B6860]" />
          </button>
        </div>
      </div>
    </div>
  );
}
