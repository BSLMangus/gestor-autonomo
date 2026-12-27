import { Check } from "lucide-react";
import type { PdfColorPaletteId } from "../../core/contracts/types";
import { PDF_PALETTES } from "./pdfSharedStyles";

export interface PdfPalettePickerProps {
  value: PdfColorPaletteId;
  onChange: (next: PdfColorPaletteId) => void;
  disabled?: boolean;
  compact?: boolean;
  testIdPrefix?: string;
}

export function PdfPalettePicker({
  value,
  onChange,
  disabled = false,
  compact = false,
  testIdPrefix = "pdf-palette",
}: PdfPalettePickerProps) {
  return (
    <div
      role="group"
      aria-label="Selector de paleta de colores para PDF"
      className="grid grid-cols-2 sm:grid-cols-3 gap-2"
    >
      {PDF_PALETTES.map((palette) => {
        const isSelected = value === palette.id;
        return (
          <button
            key={palette.id}
            type="button"
            data-testid={`${testIdPrefix}-${palette.id}`}
            aria-pressed={isSelected}
            disabled={disabled}
            onClick={() => onChange(palette.id)}
            className={`flex flex-col justify-between rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-50 ${
              compact ? "min-h-[52px] gap-1.5 p-2" : "gap-2 p-2.5"
            } ${
              isSelected
                ? "border-[#EA580C] bg-[#FFD6B0]/35 ring-1 ring-[#EA580C]"
                : "border-[#E5DFD2] bg-[#FFFDF7] hover:border-[#4B7094]/60"
            }`}
          >
            <div className={compact ? "" : "space-y-1"}>
              <div className="flex items-start justify-between gap-1.5">
                <span className="text-[11px] leading-tight font-bold text-[#2C2621]">
                  {palette.label}
                </span>
                {isSelected && (
                  <span
                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EA580C] text-[#FFFDF9]"
                    aria-hidden="true"
                  >
                    <Check className="h-2.5 w-2.5" />
                  </span>
                )}
              </div>
              {!compact && (
                <p className="text-[10px] leading-snug text-[#6B6860]">
                  {palette.description}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1 pt-0.5" aria-hidden="true">
              {palette.swatches.map((swatch, idx) => (
                <span
                  key={`${palette.id}-swatch-${idx}`}
                  className="h-3.5 flex-1 rounded-sm border border-[#2C2621]/15"
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
          </button>
        );
      })}
    </div>
  );
}
