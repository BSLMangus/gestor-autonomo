import { Package } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { MaterialRow } from "../../core/contracts/types";
import { BACK_PRIORITY } from "../../core/navigation/routes";
import {
  getMaterialCategoryMeta,
  MATERIAL_UNIT_PRESETS,
} from "../../core/pricing/predefinedMaterials";

export interface ActivateMaterialModalProps {
  open: boolean;
  material: MaterialRow | null;
  busy?: boolean;
  registerBackHandler?: (priority: number, handler: () => boolean) => () => void;
  onCancel: () => void;
  onConfirm: (params: {
    unit_price: number;
    unit_label: string;
    show_units_default: boolean;
  }) => void | Promise<void>;
}

export function ActivateMaterialModal({
  open,
  material,
  busy = false,
  registerBackHandler,
  onCancel,
  onConfirm,
}: ActivateMaterialModalProps) {
  const titleId = useId();
  const descId = useId();
  const priceInputId = useId();
  const unitInputId = useId();

  const [priceInput, setPriceInput] = useState("");
  const [unitLabel, setUnitLabel] = useState("ud.");
  const [showUnitsDefault, setShowUnitsDefault] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !material) return;
    setPriceInput(material.unit_price > 0 ? material.unit_price.toFixed(2) : "");
    setUnitLabel(material.unit_label || "ud.");
    setShowUnitsDefault(Number(material.show_units_default ?? 1) !== 0);
    setValidationError(null);
  }, [open, material]);

  useEffect(() => {
    if (!open || !registerBackHandler) return;
    return registerBackHandler(BACK_PRIORITY.MODAL_SECONDARY + 10, () => {
      if (!busy) {
        onCancel();
      }
      return true;
    });
  }, [open, busy, registerBackHandler, onCancel]);

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !busy) {
        ev.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, busy, onCancel]);

  if (!open || !material) return null;

  const categoryMeta = getMaterialCategoryMeta(material.category);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const normalized = priceInput.replace(",", ".").trim();
    const parsed = Number.parseFloat(normalized);
    const rounded = Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
    if (!Number.isFinite(parsed) || rounded <= 0) {
      setValidationError("Introduce un precio de venta válido mayor que 0,00 €.");
      return;
    }
    const cleanUnit = unitLabel.trim() || material.unit_label || "ud.";
    setValidationError(null);
    void onConfirm({
      unit_price: rounded,
      unit_label: cleanUnit,
      show_units_default: showUnitsDefault,
    });
  };

  return (
    <div
      data-testid="activate-material-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#2C2621]/45 p-4 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <form
        noValidate
        onSubmit={handleSubmit}
        className="clipboard-panel w-full max-w-sm rounded-[24px] border border-[#DFD9CA] bg-[#FFFDF7] p-5 space-y-3.5 text-xs"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#CBE4F9] text-[#143552]">
            <Package className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <h3 id={titleId} className="text-[15px] font-bold leading-snug text-[#2C2621]">
              Activar material
            </h3>
            <p
              id={descId}
              className="text-xs leading-relaxed text-[#6B6860] break-words [overflow-wrap:anywhere]"
            >
              {material.name} · <span className="font-semibold">{categoryMeta.label}</span>
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor={priceInputId} className="block text-[12px] font-semibold text-[#2C2621]">
            Precio de venta al cliente (€)
          </label>
          <div className="flex items-center gap-2 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-3 py-2 focus-within:border-[#EA580C]">
            <input
              id={priceInputId}
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              placeholder="0.00"
              data-testid="activate-material-price-input"
              disabled={busy}
              value={priceInput}
              onChange={(e) => {
                setPriceInput(e.target.value);
                if (validationError) setValidationError(null);
              }}
              className="w-full min-w-0 bg-transparent font-mono font-mono-nums text-[16px] font-bold text-[#2C2621] tabular-nums focus:outline-none"
            />
            <span className="shrink-0 font-mono text-sm font-bold text-[#6B6860]">€</span>
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-3 py-2.5 cursor-pointer">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-semibold text-[#2C2621]">Mostrar unidades</div>
            <div className="text-[10px] text-[#6B6860]">
              Desactívalo para líneas a importe directo (sin cantidad ni precio unitario).
            </div>
          </div>
          <input
            type="checkbox"
            role="switch"
            data-testid="activate-material-show-units-toggle"
            disabled={busy}
            checked={showUnitsDefault}
            onChange={(e) => setShowUnitsDefault(e.target.checked)}
            className="h-5 w-5 shrink-0 accent-[#EA580C] cursor-pointer"
          />
        </label>

        {showUnitsDefault && (
          <div className="space-y-1.5">
            <label htmlFor={unitInputId} className="block text-[11px] font-semibold text-[#2C2621]">
              Unidad de medida
            </label>
            <input
              id={unitInputId}
              type="text"
              data-testid="activate-material-unit-input"
              disabled={busy}
              value={unitLabel}
              onChange={(e) => setUnitLabel(e.target.value)}
              placeholder="ud., m, m², saco..."
              className="w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-xs font-semibold text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {MATERIAL_UNIT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={busy}
                  onClick={() => setUnitLabel(preset)}
                  className={`rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                    unitLabel === preset
                      ? "bg-[#4B7094] text-[#FFFDF9]"
                      : "border border-[#E5DFD2] bg-[#F5F1E6] text-[#2C2621]"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        )}

        {validationError && (
          <div
            role="alert"
            className="rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8] p-2.5 text-[11px] leading-relaxed text-[#5A121C] break-words"
          >
            {validationError}
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            data-testid="activate-material-cancel-btn"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[44px] flex-1 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-3 text-xs font-semibold text-[#2C2621] hover:bg-[#EFECE4] cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            data-testid="activate-material-confirm-btn"
            disabled={busy}
            className="min-h-[44px] flex-1 rounded-xl bg-[#4B7094] hover:bg-[#3d5d7c] px-3 text-xs font-semibold text-[#FFFDF9] cursor-pointer disabled:opacity-50"
          >
            {busy ? "Activando..." : "Activar material"}
          </button>
        </div>
      </form>
    </div>
  );
}
