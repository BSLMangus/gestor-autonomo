import {
  Camera,
  ChevronRight,
  FileScan,
  FileUp,
  ImagePlus,
  ReceiptText,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useState, type DragEvent } from "react";
import { DOCUMENT_SCANNER_UI_ENABLED } from "../core/config/featureFlags";
import { useIsDesktopWeb } from "./useIsDesktopWeb";

interface GlobalCameraChoiceSheetProps {
  open: boolean;
  isSubmitting: boolean;
  onChooseArchiveDocument?: () => Promise<void> | void;
  onDropArchiveFiles?: (files: File[]) => Promise<string | null | void> | string | null | void;
  onChooseScanDocument: () => Promise<void> | void;
  onChooseSitePhoto: () => Promise<void> | void;
  onClose: () => void;
}

const UNSUPPORTED_DROP_MESSAGE =
  "Formato no compatible. Sube un archivo PDF o una imagen (JPG, PNG o WebP).";

function isAcceptedDropFile(file: File): boolean {
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) {
    return true;
  }
  if (
    file.type.startsWith("image/") ||
    /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(name)
  ) {
    return true;
  }
  return false;
}

export function GlobalCameraChoiceSheet({
  open,
  isSubmitting,
  onChooseArchiveDocument,
  onDropArchiveFiles,
  onChooseScanDocument,
  onChooseSitePhoto,
  onClose,
}: GlobalCameraChoiceSheetProps) {
  const isDesktopWeb = useIsDesktopWeb();
  const showArchiveOption =
    Boolean(onChooseArchiveDocument) && (DOCUMENT_SCANNER_UI_ENABLED || isDesktopWeb);
  const showTicketScanOption = DOCUMENT_SCANNER_UI_ENABLED;
  const singleSitePhotoMobile = !isDesktopWeb && !DOCUMENT_SCANNER_UI_ENABLED;
  const [isDragging, setIsDragging] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  useEffect(() => {
    setIsDragging(false);
    setDropError(null);
  }, [open]);

  if (!open) return null;

  const handleDragEnter = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isSubmitting) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = isSubmitting ? "none" : "copy";
    }
    if (!isSubmitting) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) {
      return;
    }
    setIsDragging(false);
  };

  const handleDrop = async (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isSubmitting) return;

    const droppedFiles = Array.from(e.dataTransfer?.files ?? []);
    if (droppedFiles.length === 0) {
      setDropError(
        "No se detectó ningún archivo al soltar. Selecciona un PDF o una imagen desde tu equipo."
      );
      return;
    }

    if (droppedFiles.some((file) => !isAcceptedDropFile(file))) {
      setDropError(UNSUPPORTED_DROP_MESSAGE);
      return;
    }

    setDropError(null);
    if (onDropArchiveFiles) {
      const err = await onDropArchiveFiles(droppedFiles);
      if (typeof err === "string" && err.trim().length > 0) {
        setDropError(err);
      }
      return;
    }

    if (onChooseArchiveDocument) {
      await onChooseArchiveDocument();
    }
  };

  return (
    <div
      data-testid="global-camera-choice-sheet"
      role="dialog"
      aria-modal="true"
      aria-label={
        isDesktopWeb
          ? "¿Qué quieres subir?"
          : singleSitePhotoMobile
            ? "Diario de Obra"
            : "¿Qué quieres capturar?"
      }
      className="fixed inset-0 z-50 flex flex-col justify-end md:items-center md:justify-center md:p-4 bg-[#2C2621]/45 backdrop-blur-[1px]"
    >
      <div className="clipboard-panel mx-auto w-full max-w-md md:max-w-lg rounded-t-[24px] md:rounded-[24px] border-t md:border border-[#DFD9CA] bg-[#FFFDF7] p-4 pb-6 space-y-4">
        <div className="mx-auto h-1.5 w-10 rounded-full bg-[#E5DFD2] md:hidden" />

        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[16px] font-semibold text-[#2C2621]">
              {isDesktopWeb
                ? "¿Qué quieres subir?"
                : singleSitePhotoMobile
                  ? "Diario de Obra"
                  : "¿Qué quieres capturar?"}
            </h3>
            <p className="text-[13px] text-[#6B6860]">
              {isDesktopWeb
                ? "Todo se procesa y guarda en local en tu ordenador"
                : singleSitePhotoMobile
                  ? "Las fotos se guardan en local en tu teléfono"
                  : "Todo se procesa y guarda en tu teléfono"}
            </p>
          </div>
          <button
            type="button"
            data-testid="camera-choice-cancel-btn"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label={isDesktopWeb ? "Cerrar selector de subida" : "Cerrar selector de captura"}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#6B6860] hover:bg-[#EFECE4] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isDesktopWeb && onChooseArchiveDocument && (
          <div className="space-y-2">
            <button
              type="button"
              data-testid="camera-choice-dropzone"
              disabled={isSubmitting}
              aria-label="Arrastra aquí un PDF o imagen, o pulsa para buscarlo en tu ordenador"
              onClick={() => {
                if (isSubmitting) return;
                setDropError(null);
                void onChooseArchiveDocument();
              }}
              onDragEnter={handleDragEnter}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={(e) => void handleDrop(e)}
              className={`flex w-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed px-4 py-4 text-center transition-colors disabled:opacity-50 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/50 ${
                isDragging
                  ? "border-[#EA580C] bg-[#FFD6B0]/35 ring-2 ring-[#EA580C]/25"
                  : "border-[#4B7094]/35 bg-[#CBE4F9]/25 hover:border-[#EA580C]/60 hover:bg-[#CBE4F9]/40"
              }`}
            >
              <Upload
                className={`h-5 w-5 ${isDragging ? "text-[#D04B00]" : "text-[#143552]"}`}
                aria-hidden="true"
              />
              <span className="text-[13px] font-semibold text-[#2C2621]">
                {isDragging
                  ? "Suelta aquí tu PDF o imagen"
                  : "Arrastra aquí un PDF o imagen, o haz clic para buscarlo"}
              </span>
              <span className="text-[11px] text-[#6B6860]">
                Se abrirá la vista previa para archivarlo en Documentos (PDF, JPG, PNG · máx. 25 MB)
              </span>
            </button>

            {dropError && (
              <div
                role="alert"
                data-testid="camera-choice-drop-error"
                className="rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8] px-3 py-2 text-[12px] font-medium text-[#5A121C]"
              >
                {dropError}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col gap-3">
          {showArchiveOption && onChooseArchiveDocument && (
            <button
              type="button"
              data-testid="camera-choice-document-btn"
              disabled={isSubmitting}
              onClick={() => void onChooseArchiveDocument()}
              className="paper-sheet flex min-h-[76px] items-center justify-between gap-3 rounded-2xl border border-[#EA580C]/35 bg-[#FFFDF7] p-4 text-left hover:border-terracotta transition-colors disabled:opacity-50 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#CBE4F9] text-[#143552]">
                  {isDesktopWeb ? (
                    <FileUp className="h-6 w-6" />
                  ) : (
                    <FileScan className="h-6 w-6" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-[#2C2621]">
                    {isDesktopWeb ? "Subir documento o factura" : "Escanear documento"}
                  </div>
                  <div className="text-[12px] text-[#6B6860]">
                    {isDesktopWeb
                      ? "Archiva PDF o imágenes en tus carpetas (Facturas, Albaranes, Actas...)"
                      : "Vista previa y archivo en carpetas (Facturas, Albaranes, Actas...)"}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-[#6B6860]" />
            </button>
          )}

          {showTicketScanOption && (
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
                    {isDesktopWeb
                      ? "Subir ticket o factura de gasto (OCR)"
                      : "Escanear ticket o factura"}
                  </div>
                  <div className="text-[12px] text-[#6B6860]">
                    {isDesktopWeb
                      ? "Importa una imagen (JPG o PNG) para extraer importes con OCR en tu Hucha Fiscal"
                      : "Registra un gasto con OCR directamente en tu Hucha Fiscal"}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-[#6B6860]" />
            </button>
          )}

          <button
            type="button"
            data-testid="camera-choice-sitelog-btn"
            disabled={isSubmitting}
            onClick={() => void onChooseSitePhoto()}
            className="paper-sheet flex min-h-[76px] items-center justify-between gap-3 rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-4 text-left hover:border-terracotta transition-colors disabled:opacity-50 cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#D4EDDA] text-[#1B3A24]">
                {isDesktopWeb ? (
                  <ImagePlus className="h-6 w-6" />
                ) : (
                  <Camera className="h-6 w-6" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-[#2C2621]">
                  {isDesktopWeb
                    ? "Subir imagen para Diario de Obra"
                    : "Foto para Diario de Obra"}
                </div>
                <div className="text-[12px] text-[#6B6860]">
                  {isDesktopWeb
                    ? "Adjunta una imagen desde tu equipo con sello de fecha y obra vinculada"
                    : "Cámara normal sin filtros con sello de fecha y obra vinculada"}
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
