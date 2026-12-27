import { Package, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type {
  MaterialCategory,
  MaterialRow,
  SqliteExecutor,
} from "../../core/contracts/types";
import { MaterialsRepository } from "../../core/db/repositories/materialsRepo";
import { formatCentsEs } from "../../core/fiscal/fiscalEngine";
import {
  getMaterialCategoryMeta,
  MATERIAL_CATEGORIES,
  MATERIAL_UNIT_PRESETS,
  materialUnitPriceToCents,
} from "../../core/pricing/predefinedMaterials";
import { ZoomableTextField } from "../../ui/ZoomableTextField";
import { ActivateMaterialModal } from "./ActivateMaterialModal";

interface MaterialsCatalogViewProps {
  executor: SqliteExecutor;
  refreshTick: number;
  registerBackHandler?: (priority: number, handler: () => boolean) => () => void;
  onDataChanged: () => Promise<void>;
}

export function MaterialsCatalogView({
  executor,
  refreshTick,
  registerBackHandler,
  onDataChanged,
}: MaterialsCatalogViewProps) {
  const [activeMaterials, setActiveMaterials] = useState<MaterialRow[]>([]);
  const [predefinedMaterials, setPredefinedMaterials] = useState<MaterialRow[]>([]);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<MaterialCategory | "all">("all");
  const [showPredefined, setShowPredefined] = useState(true);
  const [showCustomForm, setShowCustomForm] = useState(false);

  // Formulario crear / editar material
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState("");
  const [formCategory, setFormCategory] = useState<MaterialCategory>("fontaneria");
  const [formPriceInput, setFormPriceInput] = useState("");
  const [formUnitLabel, setFormUnitLabel] = useState("ud.");
  const [formShowUnitsDefault, setFormShowUnitsDefault] = useState(true);

  const [materialPendingActivate, setMaterialPendingActivate] = useState<MaterialRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = async () => {
    const repo = new MaterialsRepository(executor);
    const [activeRes, predefinedRes] = await Promise.all([
      repo.listActive({
        search: search.trim() || undefined,
        category: categoryFilter === "all" ? undefined : categoryFilter,
        limit: 200,
        offset: 0,
      }),
      repo.listPredefined({
        category: categoryFilter === "all" ? undefined : categoryFilter,
        search: search.trim() || undefined,
      }),
    ]);
    setActiveMaterials(activeRes.items);
    setPredefinedMaterials(predefinedRes);
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [executor, search, categoryFilter, refreshTick]);

  const resetCustomForm = () => {
    setEditingId(null);
    setFormName("");
    setFormCategory(categoryFilter === "all" ? "fontaneria" : categoryFilter);
    setFormPriceInput("");
    setFormUnitLabel("ud.");
    setFormShowUnitsDefault(true);
    setShowCustomForm(false);
  };

  const handleEditMaterial = (mat: MaterialRow) => {
    setEditingId(mat.id);
    setFormName(mat.name);
    setFormCategory(mat.category);
    setFormPriceInput(mat.unit_price > 0 ? mat.unit_price.toFixed(2) : "");
    setFormUnitLabel(mat.unit_label || "ud.");
    setFormShowUnitsDefault(Number(mat.show_units_default ?? 1) !== 0);
    setShowCustomForm(true);
  };

  const handleSaveCustomMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    const parsedPrice = Number.parseFloat(formPriceInput.replace(",", ".").trim());
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setErrorMsg("Introduce un precio de venta válido mayor que 0,00 €.");
      return;
    }
    setBusy(true);
    try {
      const repo = new MaterialsRepository(executor);
      const payload = {
        name: formName.trim(),
        category: formCategory,
        unit_price: Math.round(parsedPrice * 100) / 100,
        unit_label: formUnitLabel.trim() || "ud.",
        show_units_default: formShowUnitsDefault,
      };
      if (editingId) {
        await repo.update(editingId, payload);
        setStatusMsg("Material actualizado.");
      } else {
        await repo.createCustom(payload);
        setStatusMsg("Material personalizado guardado en tu catálogo.");
      }
      resetCustomForm();
      await loadData();
      await onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmActivate = async (params: {
    unit_price: number;
    unit_label: string;
    show_units_default: boolean;
  }) => {
    if (!materialPendingActivate) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const activated = await new MaterialsRepository(executor).activatePredefined(
        materialPendingActivate.id,
        params
      );
      setMaterialPendingActivate(null);
      await loadData();
      await onDataChanged();
      setStatusMsg(
        `Material «${activated.name}» activado (${formatCentsEs(materialUnitPriceToCents(activated.unit_price))}${activated.show_units_default === 1 ? ` / ${activated.unit_label}` : ""}).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeactivateMaterial = async (id: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      await new MaterialsRepository(executor).deactivate(id);
      await loadData();
      await onDataChanged();
      setStatusMsg("Material desactivado de tu lista activa.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const activeCountLabel = useMemo(() => activeMaterials.length, [activeMaterials]);

  return (
    <div
      data-testid="materials-catalog-view"
      className="cotton-paper flex flex-1 flex-col overflow-y-auto overflow-x-hidden no-scrollbar p-4 bg-[#F9F7F2] text-[#2C2621] font-sans"
    >
      <div className="w-full max-w-full space-y-4 text-xs">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-2xl border border-[#DC2626]/30 bg-[#FAD2D8] p-3 text-[#5A121C] break-words"
          >
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div
            data-testid="materials-status-banner"
            className="rounded-2xl border border-[#059669]/30 bg-[#D4EDDA] p-3 font-semibold text-[#1B3A24] break-words"
          >
            {statusMsg}
          </div>
        )}

        {/* Cabecera estilo nota Post-it con acción primaria */}
        <section className="postit-note postit-blue p-3.5 text-[#143552]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <Package className="h-4 w-4 shrink-0 text-[#4B7094]" />
                <h2 className="text-[16px] font-bold leading-tight text-[#143552]">
                  Materiales
                </h2>
              </div>
              <p className="mt-0.5 text-[11px] text-[#143552]/85">
                Precios de venta al cliente
              </p>
            </div>
            <button
              type="button"
              data-testid="materials-new-custom-btn"
              onClick={() => {
                if (showCustomForm && !editingId) {
                  resetCustomForm();
                } else {
                  resetCustomForm();
                  setShowCustomForm(true);
                }
              }}
              className="inline-flex min-h-[44px] max-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#EA580C] hover:bg-[#D04B00] px-3 text-xs font-bold text-[#FFFDF9] cursor-pointer transition-colors whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Nuevo material</span>
            </button>
          </div>
        </section>

        {/* Buscador y filtro por gremio */}
        <section className="paper-sheet rounded-[20px] border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2.5">
          <input
            type="search"
            data-testid="materials-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar material por nombre o unidad..."
            className="min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-3 text-xs text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none"
          />

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              data-testid="materials-filter-all"
              onClick={() => setCategoryFilter("all")}
              className={`inline-flex min-h-[44px] max-h-[48px] shrink-0 items-center justify-center rounded-full px-3.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                categoryFilter === "all"
                  ? "bg-[#4B7094] text-[#FFFDF9]"
                  : "border border-[#E5DFD2] bg-[#F5F1E6] text-[#2C2621]"
              }`}
            >
              Todos
            </button>
            {MATERIAL_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                data-testid={`materials-filter-${cat.id}`}
                onClick={() => setCategoryFilter(cat.id)}
                className={`inline-flex min-h-[44px] max-h-[48px] shrink-0 items-center justify-center rounded-full px-3.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  categoryFilter === cat.id
                    ? "bg-[#4B7094] text-[#FFFDF9]"
                    : "border border-[#E5DFD2] bg-[#F5F1E6] text-[#2C2621]"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </section>

        {/* Mis Materiales activos + Alta personalizada */}
        <section className="paper-sheet rounded-[20px] border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-3">
          <div className="flex items-center gap-1.5">
            <Package className="h-4 w-4 text-[#6B6860]" />
            <h3 className="text-sm font-bold text-[#2C2621]">
              Mis Materiales ({activeCountLabel})
            </h3>
          </div>

          {showCustomForm && (
            <form
              data-testid="materials-custom-form"
              onSubmit={(e) => void handleSaveCustomMaterial(e)}
              className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-3 space-y-2.5"
            >
              <div className="font-bold text-[#2C2621]">
                {editingId ? "Editar material" : "Nuevo material personalizado"}
              </div>

              <ZoomableTextField
                as="input"
                multiline={false}
                maxLength={160}
                zoomLabel="Nombre del material"
                data-testid="materials-custom-name-input"
                placeholder="Nombre del material (ej. Tubo cobre 18 mm) *"
                value={formName}
                onValueChange={setFormName}
                className="min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
              />

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-[#6B6860]">Gremio / Categoría</label>
                  <select
                    data-testid="materials-custom-category-select"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as MaterialCategory)}
                    className="mt-0.5 min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2 py-2 text-xs text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
                  >
                    {MATERIAL_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-[#6B6860]">Precio de venta (€) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    inputMode="decimal"
                    data-testid="materials-custom-price-input"
                    placeholder="0.00"
                    value={formPriceInput}
                    onChange={(e) => setFormPriceInput(e.target.value)}
                    className="mt-0.5 min-h-[44px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 font-mono tabular-nums text-xs font-bold text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 cursor-pointer">
                <span className="text-[11px] font-semibold text-[#2C2621]">
                  Mostrar unidades
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  data-testid="materials-custom-show-units-toggle"
                  checked={formShowUnitsDefault}
                  onChange={(e) => setFormShowUnitsDefault(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-[#EA580C] cursor-pointer"
                />
              </label>

              {formShowUnitsDefault && (
                <div className="space-y-1.5">
                  <label className="block text-[10px] text-[#6B6860]">Unidad</label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      data-testid="materials-custom-unit-input"
                      placeholder="ud., m, m², saco..."
                      value={formUnitLabel}
                      onChange={(e) => setFormUnitLabel(e.target.value)}
                      className="min-h-[44px] w-24 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-1.5 text-xs font-semibold text-[#2C2621] focus:border-[#EA580C] focus:outline-none"
                    />
                    {MATERIAL_UNIT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setFormUnitLabel(preset)}
                        className={`inline-flex min-h-[44px] max-h-[48px] min-w-[44px] items-center justify-center rounded-xl px-3 text-xs font-semibold cursor-pointer ${
                          formUnitLabel === preset
                            ? "bg-[#4B7094] text-[#FFFDF9]"
                            : "border border-[#E5DFD2] bg-[#FFFDF7] text-[#2C2621]"
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={resetCustomForm}
                  className="min-h-[44px] max-h-[48px] rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 font-semibold text-[#6B6860] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="materials-custom-save-btn"
                  disabled={busy}
                  className="min-h-[44px] max-h-[48px] flex-1 rounded-xl bg-[#4B7094] font-bold text-[#FFFDF9] cursor-pointer disabled:opacity-50"
                >
                  {editingId ? "Guardar cambios" : "Guardar material"}
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2.5">
            {activeMaterials.map((mat) => {
              const catMeta = getMaterialCategoryMeta(mat.category);
              const priceCents = materialUnitPriceToCents(mat.unit_price);
              const showUnits = Number(mat.show_units_default ?? 1) !== 0;

              return (
                <div
                  key={mat.id}
                  data-testid={`active-material-${mat.id}`}
                  className="ruled-index rounded-xl border border-[#E5DFD2] overflow-hidden flex"
                >
                  <div
                    className={`w-7 ${catMeta.tabBg} border-r border-[#E5DFD2] flex items-center justify-center shrink-0`}
                  >
                    <span className="font-mono text-[10px] font-bold -rotate-90 whitespace-nowrap">
                      {catMeta.shortCode}
                    </span>
                  </div>
                  <div className="flex-1 p-2.5 space-y-1.5 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="break-words [overflow-wrap:anywhere] font-bold text-[#2C2621]">
                          {mat.name}
                        </div>
                        <div className="break-words text-[11px] text-[#6B6860]">
                          {catMeta.label}
                          {showUnits ? ` · ${mat.unit_label}` : " · Sin unidades (importe directo)"}
                        </div>
                      </div>
                      <div className="highlighter-yellow shrink-0 font-mono font-mono-nums text-sm font-bold text-[#2C2621] tabular-nums">
                        {formatCentsEs(priceCents)}
                        {showUnits ? `/${mat.unit_label}` : ""}
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        data-testid={`edit-material-${mat.id}`}
                        onClick={() => handleEditMaterial(mat)}
                        className="inline-flex min-h-[44px] max-h-[48px] items-center justify-center rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3.5 text-xs font-semibold text-[#2C2621] hover:border-[#EA580C] cursor-pointer"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        data-testid={`deactivate-material-${mat.id}`}
                        disabled={busy}
                        onClick={() => void handleDeactivateMaterial(mat.id)}
                        className="inline-flex min-h-[44px] max-h-[48px] items-center justify-center rounded-xl border border-[#DC2626]/30 bg-[#FFFDF7] px-3.5 text-xs font-semibold text-[#DC2626] hover:bg-[#FAD2D8] cursor-pointer"
                      >
                        Desactivar
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            {activeMaterials.length === 0 && (
              <div className="ruled-index rounded-xl border border-dashed border-[#E5DFD2] p-4 text-center text-xs text-[#6B6860]">
                Aún no tienes materiales activos. Activa alguno del catálogo predefinido inferior o crea uno nuevo.
              </div>
            )}
          </div>
        </section>

        {/* Catálogo Predefinido de Materiales */}
        <section className="paper-sheet rounded-[20px] border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#2C2621]">
                Catálogo Predefinido de Materiales
              </h3>
              <p className="text-[11px] text-[#6B6860]">
                Materiales habituales por gremio listos para activar con tu precio de venta.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPredefined((v) => !v)}
              className="inline-flex min-h-[44px] max-h-[48px] shrink-0 items-center justify-center rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-3.5 text-xs font-bold text-[#3D352E] cursor-pointer"
            >
              {showPredefined ? "Ocultar" : "Mostrar"}
            </button>
          </div>

          {showPredefined && (
            <div className="space-y-2">
              {predefinedMaterials.map((mat) => {
                const catMeta = getMaterialCategoryMeta(mat.category);
                const isActive = mat.is_active === 1;
                const showUnits = Number(mat.show_units_default ?? 1) !== 0;

                return (
                  <div
                    key={mat.id}
                    data-testid={`predefined-material-${mat.id}`}
                    className="ruled-index flex items-center justify-between gap-2 rounded-xl border border-[#E5DFD2] px-2.5 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="break-words [overflow-wrap:anywhere] font-bold text-[#2C2621]">
                        {mat.name}
                      </div>
                      <div className="break-words text-[10px] text-[#6B6860]">
                        {catMeta.label} · {showUnits ? mat.unit_label : "Sin unidades (importe directo)"}
                        {isActive && mat.unit_price > 0
                          ? ` · ${formatCentsEs(materialUnitPriceToCents(mat.unit_price))}`
                          : ""}
                      </div>
                    </div>
                    {isActive ? (
                      <button
                        type="button"
                        data-testid={`deactivate-predefined-material-${mat.id}`}
                        aria-label={`Desactivar ${mat.name}`}
                        title="Pulsa para desactivar"
                        disabled={busy}
                        onClick={() => void handleDeactivateMaterial(mat.id)}
                        className="status-emerald inline-flex min-h-[44px] max-h-[48px] min-w-[76px] shrink-0 items-center justify-center rounded-xl px-3.5 text-xs font-bold cursor-pointer hover:opacity-85 transition-opacity"
                      >
                        Activo
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid={`activate-predefined-material-${mat.id}`}
                        disabled={busy}
                        onClick={() => setMaterialPendingActivate(mat)}
                        className="inline-flex min-h-[44px] max-h-[48px] min-w-[76px] shrink-0 items-center justify-center rounded-xl border border-[#4B7094]/35 bg-[#F5F1E6] hover:bg-[#EBF2F7] px-3.5 text-xs font-bold text-[#143552] cursor-pointer transition-colors"
                      >
                        Activar
                      </button>
                    )}
                  </div>
                );
              })}
              {predefinedMaterials.length === 0 && (
                <div className="rounded-xl border border-dashed border-[#E5DFD2] p-3 text-center text-[11px] text-[#6B6860]">
                  No hay materiales predefinidos que coincidan con el filtro actual.
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <ActivateMaterialModal
        open={materialPendingActivate !== null}
        material={materialPendingActivate}
        busy={busy}
        registerBackHandler={registerBackHandler}
        onCancel={() => {
          if (!busy) setMaterialPendingActivate(null);
        }}
        onConfirm={handleConfirmActivate}
      />
    </div>
  );
}
