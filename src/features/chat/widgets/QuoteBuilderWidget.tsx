import { Capacitor } from "@capacitor/core";
import { ChevronDown, ChevronUp, Eye, Info, Paperclip, ScanLine, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  patchQuoteDraftByVoice,
  type QuoteBuilderFormState,
  type VoiceDisambiguationPayload,
} from "../../../agent/voiceFormPatcher";
import { DOCUMENT_SCANNER_UI_ENABLED } from "../../../core/config/featureFlags";
import {
  Gate1QuoteCommitPayloadSchema,
} from "../../../core/contracts/schemas";
import { TEXT_LIMITS } from "../../../core/contracts/textLimits";
import { useRegisterOverlayVoice } from "../../../ui/overlayVoiceContext";
import { ZoomableTextField } from "../../../ui/ZoomableTextField";
import type {
  ActiveWidgetEnvelope,
  AppSettingsRecord,
  BillingMode,
  BillingModeConfig,
  CatalogCategory,
  CatalogItemRow,
  ClientRow,
  Gate1QuoteDraftPayload,
  LaborOnlySubMode,
  MaterialRow,
  QuoteAttachment,
  QuoteDurationUnit,
  QuoteLineItemType,
  QuoteVatRate,
} from "../../../core/contracts/types";
import { CatalogRepository } from "../../../core/db/repositories/catalogRepo";
import { ClientsRepository } from "../../../core/db/repositories/clientsRepo";
import { MaterialsRepository } from "../../../core/db/repositories/materialsRepo";
import { SettingsRepository } from "../../../core/db/repositories/settingsRepo";
import { getLocalTodayIso } from "../../../core/fiscal/dateQuarter";
import {
  computeLineSubtotalCents,
  computeQuoteTotalsByBillingMode,
  computeQuoteValidUntilIso,
  formatCentsEs,
} from "../../../core/fiscal/fiscalEngine";
import type { PdfQuoteDocumentInput } from "../../../core/ports/mediaPorts";
import {
  getMaterialCategoryMeta,
  mapMaterialCategoryToCatalogCategory,
  materialUnitPriceToCents,
} from "../../../core/pricing/predefinedMaterials";
import { formatPricingBreakdown } from "../../../core/pricing/pricingEngine";
import { sanitizeQuoteItemDescription } from "../../../core/text/quoteDescriptionSanitizer";
import { normalizeSpanishText } from "../../../core/text/spanishText";
import {
  BillingHoursInput,
  BillingModeSelector,
  BillingPriceInput,
  getBillingModeBadgeLabel,
} from "../../jobs/BillingModeSelector";
import {
  centsToInitialPriceText,
  eurInputToCents,
  formatPriceInputOnBlur,
  sanitizeDecimalPriceInput,
  shouldClearPriceOnFocus,
} from "./priceInputUtils";
import {
  extractQuoteAttachment,
  formatAttachmentSummaryForNotes,
} from "../../quotes/quoteAttachmentExtractor";
import {
  isScheduleSumValid,
  QuotePaymentValidityEditor,
} from "../../quotes/QuotePaymentValidityEditor";
import type { WidgetCommonProps } from "./widgetTypes";

type QuoteWidget = Extract<ActiveWidgetEnvelope, { ui_widget_type: "QuoteBuilderWidget" }>;

const CATEGORIES: CatalogCategory[] = [
  "Fontanería",
  "Electricidad",
  "Albañilería",
  "Pintura",
  "General",
];

function stripComputedTotals(payload: QuoteWidget["widget_payload"]): Gate1QuoteDraftPayload {
  const { subtotal_cents: _s, vat_cents: _v, total_cents: _t, ...draft } = payload;
  return draft;
}

function thousandthsToQtyInput(t: number): string {
  return String(t / 1000);
}

function qtyInputToThousandths(raw: string): number {
  const normalized = raw.replace(",", ".").trim();
  const val = Number.parseFloat(normalized);
  if (!Number.isFinite(val) || val < 0) return 0;
  return Math.round(val * 1000);
}

function PriceInput({
  valueCents,
  disabled,
  testId,
  ariaLabel,
  onChangeCents,
}: {
  valueCents: number;
  disabled: boolean;
  testId: string;
  ariaLabel: string;
  onChangeCents: (cents: number) => void;
}) {
  const [text, setText] = useState<string>(() => centsToInitialPriceText(valueCents));
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (isFocusedRef.current) return;
    if (valueCents === 0) {
      if (eurInputToCents(text) !== 0) {
        setText("");
      }
      return;
    }
    if (eurInputToCents(text) !== valueCents || text.trim() === "") {
      setText((valueCents / 100).toFixed(2));
    }
  }, [valueCents, text]);

  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      placeholder="0.00"
      data-testid={testId}
      aria-label={ariaLabel}
      disabled={disabled}
      value={text}
      onFocus={() => {
        isFocusedRef.current = true;
        if (shouldClearPriceOnFocus(text)) {
          setText("");
        }
      }}
      onChange={(e) => {
        const cleaned = sanitizeDecimalPriceInput(e.target.value);
        setText(cleaned);
        onChangeCents(eurInputToCents(cleaned));
      }}
      onBlur={() => {
        isFocusedRef.current = false;
        const { display, cents } = formatPriceInputOnBlur(text);
        setText(display);
        onChangeCents(cents);
      }}
      className="min-w-0 w-full rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2 py-1 text-xs font-mono-nums tabular-nums text-[#2C2621] disabled:bg-[#F5F1E6]"
    />
  );
}

export function QuoteBuilderWidget({
  widget,
  isActiveGate,
  activePendingGate,
  isSubmitting,
  runtime,
  onResumeDecision,
}: WidgetCommonProps) {
  const quoteWidget = widget as QuoteWidget;
  const initialDraft = useMemo(
    () => stripComputedTotals(quoteWidget.widget_payload),
    [quoteWidget]
  );
  const initialJson = useMemo(() => JSON.stringify(initialDraft), [initialDraft]);

  const [draft, setDraft] = useState<Gate1QuoteDraftPayload>(initialDraft);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [catalogItems, setCatalogItems] = useState<CatalogItemRow[]>([]);
  const [activeMaterials, setActiveMaterials] = useState<MaterialRow[]>([]);
  const [hourlyRateCents, setHourlyRateCents] = useState(3800);
  const [defaultSettings, setDefaultSettings] = useState<AppSettingsRecord | null>(null);
  const [showCatalogPicker, setShowCatalogPicker] = useState(false);
  const [showMaterialsPicker, setShowMaterialsPicker] = useState(false);
  const [showDocumentConditions, setShowDocumentConditions] = useState(false);
  const [showStructureOverride, setShowStructureOverride] = useState(false);
  const [includeMaterialsOverride, setIncludeMaterialsOverride] = useState<boolean | null>(null);
  const [showPaymentOptions, setShowPaymentOptions] = useState(false);
  const [extractingAttachment, setExtractingAttachment] = useState(false);
  const [attachmentNotice, setAttachmentNotice] = useState<string | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const [catalogFilter, setCatalogFilter] = useState("");
  const [materialsFilter, setMaterialsFilter] = useState("");
  const [useNewClient, setUseNewClient] = useState<boolean>(
    Boolean(initialDraft.new_client && !initialDraft.client_id)
  );
  const [clientSelectorMode, setClientSelectorMode] = useState<"none" | "existing" | "new">(
    initialDraft.new_client && !initialDraft.client_id
      ? "new"
      : initialDraft.client_id
        ? "existing"
        : "none"
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [voiceUndoStack, setVoiceUndoStack] = useState<QuoteBuilderFormState[]>([]);
  const [voiceChanges, setVoiceChanges] = useState<string[]>([]);
  const [voiceWarnings, setVoiceWarnings] = useState<string[]>([]);
  const [voiceDisambig, setVoiceDisambig] = useState<VoiceDisambiguationPayload | null>(null);

  useEffect(() => {
    setDraft(initialDraft);
    const nextNew = Boolean(initialDraft.new_client && !initialDraft.client_id);
    setUseNewClient(nextNew);
    setClientSelectorMode(nextNew ? "new" : initialDraft.client_id ? "existing" : "none");
    setValidationError(null);
    setShowCatalogPicker(false);
    setShowMaterialsPicker(false);
    setShowStructureOverride(false);
    setIncludeMaterialsOverride(null);
    setAttachmentNotice(null);
    setCatalogFilter("");
    setMaterialsFilter("");
    setVoiceUndoStack([]);
    setVoiceChanges([]);
    setVoiceWarnings([]);
    setVoiceDisambig(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialJson]);

  useEffect(() => {
    let active = true;
    Promise.all([
      new ClientsRepository(runtime.executor).listPaginated({ limit: 100, offset: 0 }),
      new CatalogRepository(runtime.executor).listPaginated({ limit: 100, offset: 0 }),
      new MaterialsRepository(runtime.executor).listAllActive(),
      new SettingsRepository(runtime.executor).getAppSettings(),
    ])
      .then(([clRes, catRes, matList, settingsRes]) => {
        if (!active) return;
        setClients(clRes.items);
        setCatalogItems(catRes.items);
        setActiveMaterials(matList);
        setHourlyRateCents(settingsRes.hourly_rate_cents);
        setDefaultSettings(settingsRes);
      })
      .catch(() => {
        // ignore secondary load error
      });
    return () => {
      active = false;
    };
  }, [runtime.executor]);

  const canAct = isActiveGate && activePendingGate === "gate_1_quote";

  useRegisterOverlayVoice({
    enabled: canAct && !isSubmitting,
    title: "Dictar datos del presupuesto",
    placeholder: "Ej: Para Marta, añade 1 plato de ducha y cambia el IVA al 10%",
    examples: [
      "Para Marta Ruiz, título Reforma de baño",
      "Añade 1 plato de ducha y 12 m2 de alicatado",
      "Cambia el IVA al 10 % y añade en notas garantía 2 años",
    ],
    buttonLabel: "Dictar presupuesto",
    lastChanges: voiceChanges,
    lastWarnings: voiceWarnings,
    canUndo: voiceUndoStack.length > 0,
    onUndo: () => {
      const prev = voiceUndoStack[voiceUndoStack.length - 1];
      if (!prev) return;
      setVoiceUndoStack((s) => s.slice(0, -1));
      setDraft(prev.draft);
      setUseNewClient(prev.useNewClient);
      setClientSelectorMode(prev.useNewClient ? "new" : prev.draft.client_id ? "existing" : "none");
      setVoiceChanges(["Último dictado deshecho"]);
      setVoiceWarnings([]);
      setVoiceDisambig(null);
    },
    disambiguation: voiceDisambig
      ? {
          prompt: voiceDisambig.prompt,
          options: voiceDisambig.options,
          onSelect: (id) => {
            const snapshot: QuoteBuilderFormState = { draft, useNewClient };
            setVoiceUndoStack((s) => [...s.slice(-9), snapshot]);
            const cl = clients.find((c) => c.id === id);
            setUseNewClient(false);
            setClientSelectorMode("existing");
            setDraft((prev) => ({
              ...prev,
              client_id: id,
              new_client: undefined,
              job_title: prev.job_title.trim()
                ? prev.job_title
                : cl
                  ? `Presupuesto trabajos ${cl.name}`
                  : prev.job_title,
            }));
            setVoiceChanges([cl ? `Cliente: ${cl.name}` : "Cliente seleccionado"]);
            setVoiceWarnings([]);
            setVoiceDisambig(null);
          },
          onDismiss: () => setVoiceDisambig(null),
        }
      : null,
    onTranscript: async (text) => {
      const snapshot: QuoteBuilderFormState = { draft, useNewClient };
      const res = await patchQuoteDraftByVoice(snapshot, text, {
        executor: runtime.executor,
        inferenceAdapter: runtime.inferenceAdapter,
      });
      if (res.changed) {
        setVoiceUndoStack((s) => [...s.slice(-9), snapshot]);
        setDraft(res.nextState.draft);
        setUseNewClient(res.nextState.useNewClient);
        setClientSelectorMode(
          res.nextState.useNewClient ? "new" : res.nextState.draft.client_id ? "existing" : "none"
        );
        setVoiceChanges(res.appliedChanges);
        setVoiceWarnings(res.warnings);
      } else if (!res.disambiguation) {
        setVoiceChanges([]);
        setVoiceWarnings([
          "No detecté cambios claros. Prueba: «Añade 1 plato de ducha» o «IVA al 10 %».",
        ]);
      }
      setVoiceDisambig(res.disambiguation ?? null);
    },
  });
  const billingMode: BillingMode = draft.modalidad_cobro ?? "solo_partidas";
  const laborSubMode: LaborOnlySubMode = draft.solo_mano_obra_submodo ?? "por_horas";
  const laborHoursThousandths = draft.horas_estimadas_thousandths ?? 0;
  const effectiveHourlyRateCents = draft.tarifa_hora_cents ?? hourlyRateCents;
  const fixedLaborCents = draft.mano_obra_fija_cents ?? 0;
  const isLaborOnly = billingMode === "solo_mano_obra";
  const usesHours =
    billingMode === "partidas_mas_horas" ||
    (billingMode === "solo_mano_obra" && laborSubMode === "por_horas");
  const usesFixedLabor =
    billingMode === "partidas_mas_fijo_mano_obra" ||
    (billingMode === "solo_mano_obra" && laborSubMode === "precio_cerrado");

  const billingConfig: BillingModeConfig = {
    modalidad_cobro: billingMode,
    solo_mano_obra_submodo: laborSubMode,
    horas_estimadas_thousandths: laborHoursThousandths,
    tarifa_hora_cents:
      draft.tarifa_hora_cents !== undefined ? draft.tarifa_hora_cents : hourlyRateCents,
    mano_obra_fija_cents: fixedLaborCents,
  };

  const totals = useMemo(() => {
    const normalizedLines = draft.lines.map((line) => ({
      ...line,
      quantity_thousandths: line.show_units === false ? 1000 : line.quantity_thousandths,
    }));
    const summary = computeQuoteTotalsByBillingMode({
      billingMode,
      laborSubMode,
      lines: normalizedLines,
      vatRate: draft.vat_rate,
      horasEstimadasThousandths: laborHoursThousandths,
      tarifaHoraCents: effectiveHourlyRateCents,
      manoObraFijaCents: fixedLaborCents,
    });
    const lineSubtotals = normalizedLines.map((line) =>
      billingMode === "solo_mano_obra"
        ? 0
        : computeLineSubtotalCents(line.quantity_thousandths, line.unit_price_cents)
    );
    const serviceSubtotalCents = normalizedLines.reduce((acc, line, i) => {
      if ((line.item_type ?? "service") === "material") return acc;
      return acc + (lineSubtotals[i] ?? 0);
    }, 0);
    const materialSubtotalCents = normalizedLines.reduce((acc, line, i) => {
      if (line.item_type !== "material") return acc;
      return acc + (lineSubtotals[i] ?? 0);
    }, 0);
    return {
      ...summary,
      lineSubtotals,
      serviceSubtotalCents,
      materialSubtotalCents,
    };
  }, [
    billingMode,
    laborSubMode,
    draft.lines,
    draft.vat_rate,
    laborHoursThousandths,
    effectiveHourlyRateCents,
    fixedLaborCents,
  ]);

  const hasEmbeddedHoursCatalogItem = useMemo(() => {
    if (billingMode !== "partidas_mas_horas") return false;
    return draft.lines.some((line) => {
      if (!line.catalog_item_id) return false;
      const item = catalogItems.find((ci) => ci.id === line.catalog_item_id);
      return Boolean(
        item &&
          (item.pricing_mode === "hourly_plus_materials" || item.estimated_hours_thousandths > 0)
      );
    });
  }, [billingMode, draft.lines, catalogItems]);

  const isDirty = useMemo(() => JSON.stringify(draft) !== initialJson, [draft, initialJson]);

  const updateLine = (
    idx: number,
    patch: Partial<Gate1QuoteDraftPayload["lines"][number]>
  ) => {
    setDraft((prev) => ({
      ...prev,
      lines: prev.lines.map((line, i) => (i === idx ? { ...line, ...patch } : line)),
    }));
  };

  const sanitizeLineDescription = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      lines: prev.lines.map((line, i) => {
        if (i !== idx) return line;
        const cleaned = sanitizeQuoteItemDescription(line.description, {
          knownPricesCents: line.unit_price_cents > 0 ? [line.unit_price_cents] : [],
        });
        return cleaned !== line.description ? { ...line, description: cleaned } : line;
      }),
    }));
  };

  const addEmptyLine = (itemType: QuoteLineItemType = "service") => {
    setDraft((prev) => ({
      ...prev,
      lines: [
        ...prev.lines,
        {
          catalog_item_id: null,
          material_id: null,
          item_type: itemType,
          show_units: true,
          description: "",
          category: "General",
          unit: itemType === "material" ? "ud." : "ud",
          quantity_thousandths: 1000,
          unit_price_cents: 0,
          original_unit_price_cents: 0,
          save_to_catalog: false,
        },
      ],
    }));
  };

  const removeLine = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      lines: prev.lines.filter((_, i) => i !== idx),
    }));
  };

  const addLineFromCatalog = (item: CatalogItemRow) => {
    const cleanDesc = sanitizeQuoteItemDescription(item.description, {
      knownPricesCents: [item.unit_price_cents],
    });
    const showUnits = Number(item.show_units_default ?? 1) !== 0;
    const newLine: Gate1QuoteDraftPayload["lines"][number] = {
      catalog_item_id: item.id,
      material_id: null,
      item_type: "service",
      show_units: showUnits,
      description: cleanDesc || item.description,
      category: item.category,
      unit: item.unit,
      quantity_thousandths: 1000,
      unit_price_cents: item.unit_price_cents,
      original_unit_price_cents: item.unit_price_cents,
      save_to_catalog: false,
    };
    setDraft((prev) => {
      const emptyIdx = prev.lines.findIndex(
        (l) =>
          (l.item_type ?? "service") === "service" &&
          !l.description.trim() &&
          l.unit_price_cents === 0
      );
      return {
        ...prev,
        lines:
          emptyIdx >= 0
            ? prev.lines.map((l, i) => (i === emptyIdx ? newLine : l))
            : [...prev.lines, newLine],
      };
    });
    setShowCatalogPicker(false);
    setCatalogFilter("");
  };

  const addLineFromMaterial = (mat: MaterialRow) => {
    const priceCents = materialUnitPriceToCents(mat.unit_price);
    const showUnits = Number(mat.show_units_default ?? 1) !== 0;
    const newLine: Gate1QuoteDraftPayload["lines"][number] = {
      catalog_item_id: null,
      material_id: mat.id,
      item_type: "material",
      show_units: showUnits,
      description: mat.name,
      category: mapMaterialCategoryToCatalogCategory(mat.category),
      unit: mat.unit_label || "ud.",
      quantity_thousandths: 1000,
      unit_price_cents: priceCents,
      original_unit_price_cents: priceCents,
      save_to_catalog: false,
    };
    setDraft((prev) => {
      const emptyIdx = prev.lines.findIndex(
        (l) =>
          l.item_type === "material" &&
          !l.description.trim() &&
          l.unit_price_cents === 0
      );
      return {
        ...prev,
        lines:
          emptyIdx >= 0
            ? prev.lines.map((l, i) => (i === emptyIdx ? newLine : l))
            : [...prev.lines, newLine],
      };
    });
    setShowMaterialsPicker(false);
    setMaterialsFilter("");
  };

  const filteredCatalog = useMemo(() => {
    const q = normalizeSpanishText(catalogFilter);
    if (!q) return catalogItems;
    return catalogItems.filter((c) =>
      normalizeSpanishText(`${c.description} ${c.category}`).includes(q)
    );
  }, [catalogItems, catalogFilter]);

  const filteredMaterials = useMemo(() => {
    const q = normalizeSpanishText(materialsFilter);
    if (!q) return activeMaterials;
    return activeMaterials.filter((m) =>
      normalizeSpanishText(`${m.name} ${m.category} ${m.unit_label}`).includes(q)
    );
  }, [activeMaterials, materialsFilter]);

  const effectiveGeneralDescription = draft.general_description ?? "";
  const effectiveDurationValue = draft.estimated_duration_value ?? null;
  const effectiveDurationUnit: QuoteDurationUnit =
    draft.estimated_duration_unit ?? "dias_laborables";
  const effectiveValidityDays =
    draft.validity_days ?? defaultSettings?.default_quote_validity_days ?? 30;
  const effectivePaymentMethods =
    draft.payment_methods ?? defaultSettings?.default_payment_methods ?? ["transferencia"];
  const effectivePaymentSchedule =
    draft.payment_schedule ?? defaultSettings?.default_payment_schedule ?? [];
  const effectivePaymentTermsText = draft.payment_terms_text ?? "";
  const effectiveIban =
    draft.iban_override !== undefined
      ? draft.iban_override
      : (defaultSettings?.emitter_iban ?? "");
  const effectiveBankName =
    draft.bank_name !== undefined
      ? draft.bank_name
      : (defaultSettings?.emitter_bank_name ?? "");
  const effectiveShowIban =
    draft.show_iban !== undefined ? draft.show_iban : Boolean(effectiveIban.trim());
  const effectiveAttachments: QuoteAttachment[] = draft.attachments ?? [];

  const attachDocumentFiles = async (files: File[]) => {
    if (files.length === 0) return;
    const currentCount = (draft.attachments ?? []).length;
    const remainingSlots = Math.max(0, 10 - currentCount);
    if (remainingSlots === 0) {
      setAttachmentNotice("Máximo de 10 anexos alcanzado en este presupuesto.");
      return;
    }

    setAttachmentNotice(null);
    setExtractingAttachment(true);
    try {
      const filesToProcess = files.slice(0, remainingSlots);
      const extractedResults: Array<{
        attachment: QuoteAttachment;
        warning?: string;
      }> = [];

      for (const file of filesToProcess) {
        const extracted = await extractQuoteAttachment(file);
        extractedResults.push({
          attachment: {
            name: extracted.name,
            mimeType: extracted.mimeType,
            ...(extracted.extractedText ? { extractedText: extracted.extractedText } : {}),
          },
          warning: extracted.warning,
        });
      }

      setDraft((prev) => {
        const currentAttachments = prev.attachments ?? [];
        const available = Math.max(0, 10 - currentAttachments.length);
        const accepted = extractedResults.slice(0, available);
        const updatedAttachments = [
          ...currentAttachments,
          ...accepted.map((item) => item.attachment),
        ].slice(0, 10);
        let nextNotes = prev.notes;
        for (const item of accepted) {
          if (item.attachment.extractedText) {
            const formatted = formatAttachmentSummaryForNotes(item.attachment);
            const joined = nextNotes.trim()
              ? `${nextNotes.trimEnd()}\n\n${formatted}`
              : formatted;
            nextNotes = joined.slice(0, TEXT_LIMITS.NOTES);
          }
        }
        return {
          ...prev,
          attachments: updatedAttachments,
          notes: nextNotes,
        };
      });

      if (extractedResults.length === 1) {
        const only = extractedResults[0]!;
        if (only.warning) {
          setAttachmentNotice(only.warning);
        } else if (only.attachment.extractedText) {
          setAttachmentNotice(
            `Texto extraído de «${only.attachment.name}» incorporado a las notas técnicas.`
          );
        } else {
          setAttachmentNotice(
            `Documento «${only.attachment.name}» adjuntado como referencia.`
          );
        }
      } else {
        const extractedCount = extractedResults.filter((r) => Boolean(r.attachment.extractedText)).length;
        const truncatedSuffix =
          files.length > filesToProcess.length
            ? " (límite máximo de 10 anexos alcanzado)"
            : "";
        setAttachmentNotice(
          `${extractedResults.length} páginas adjuntadas${
            extractedCount > 0 ? ` (${extractedCount} con texto añadido a notas técnicas)` : ""
          }${truncatedSuffix}.`
        );
      }
    } catch (err) {
      setAttachmentNotice(
        `Error al leer el documento: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setExtractingAttachment(false);
    }
  };

  const handleAttachDocument = async (file: File | undefined) => {
    if (!file) return;
    await attachDocumentFiles([file]);
  };

  const handleScanAttachment = async () => {
    const scanner = runtime.documentScannerService;
    if (!scanner) return;
    setAttachmentNotice(null);
    setExtractingAttachment(true);
    let tempUris: string[] = [];
    try {
      const res = await scanner.scanDocument({
        source: "quote_attachment",
        activeJobId: draft.job_id,
        pageLimit: 8,
        galleryImportAllowed: true,
        resultFormats: "JPEG",
        scannerMode: "FULL",
      });
      if (res.status !== "ok") {
        if (res.status === "permission_denied") {
          setAttachmentNotice("Permiso de cámara denegado para escanear documentos.");
        } else if (res.status === "error") {
          setAttachmentNotice(`Error al escanear el documento: ${res.reason}`);
        }
        return;
      }
      tempUris = res.media_uris;
      if (tempUris.length === 0) return;
      const files = await Promise.all(
        tempUris.map((uri, idx) =>
          runtime.fileBridge.readAsFile(uri, `anexo_pag_${idx + 1}.jpg`, "image/jpeg")
        )
      );
      await attachDocumentFiles(files);
    } catch (err) {
      setAttachmentNotice(
        `Error al escanear el documento: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      if (tempUris.length > 0) {
        await runtime.fileBridge.deleteTempMediaBatch(tempUris).catch(() => undefined);
      }
      setExtractingAttachment(false);
    }
  };

  const handleRemoveAttachment = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      attachments: (prev.attachments ?? []).filter((_, i) => i !== idx),
    }));
  };

  const getSanitizedLines = () =>
    draft.lines.map((line) => {
      const cleaned = sanitizeQuoteItemDescription(line.description, {
        knownPricesCents: line.unit_price_cents > 0 ? [line.unit_price_cents] : [],
      });
      const showUnits = line.show_units !== false;
      return {
        ...line,
        item_type: (line.item_type === "material" ? "material" : "service") as QuoteLineItemType,
        show_units: showUnits,
        quantity_thousandths: showUnits ? line.quantity_thousandths : 1000,
        description: cleaned.trim() || line.description.trim(),
        save_to_catalog: isLaborOnly ? false : line.save_to_catalog,
      };
    });

  const handleOpenPreview = () => {
    if (!runtime.onOpenDocumentPreview) return;
    setValidationError(null);
    const sanitizedLines = getSanitizedLines();
    const nowMs = Date.now();
    const selectedClient = draft.client_id
      ? clients.find((c) => c.id === draft.client_id) ?? null
      : null;

    const previewInput: PdfQuoteDocumentInput = {
      kind: "quote",
      colorPalette: defaultSettings?.pdf_color_palette ?? "pastel",
      quoteCode: "BORRADOR",
      issuedDateIso: getLocalTodayIso(),
      validityDays: effectiveValidityDays,
      validUntilIso: computeQuoteValidUntilIso(nowMs, effectiveValidityDays),
      emitter: {
        name: defaultSettings?.emitter_name || "Autónomo",
        nif: defaultSettings?.emitter_nif ?? "",
        fiscalAddress: defaultSettings?.emitter_fiscal_address ?? "",
        phone: defaultSettings?.emitter_phone ?? "",
        email: defaultSettings?.emitter_email ?? "",
        iban: effectiveIban,
        bankName: effectiveBankName,
        logoDataUrl: defaultSettings?.emitter_logo_data_url ?? null,
      },
      client: selectedClient
        ? {
            name: selectedClient.name,
            nif: selectedClient.nif,
            fiscalAddress: selectedClient.fiscal_address,
            phone: selectedClient.phone,
            email: selectedClient.email,
          }
        : {
            name: draft.new_client?.name?.trim() ?? "",
            nif: draft.new_client?.nif?.trim().toUpperCase() ?? "",
            fiscalAddress: draft.new_client?.fiscal_address?.trim() ?? "",
            phone: draft.new_client?.phone?.trim() ?? "",
            email: draft.new_client?.email?.trim() ?? "",
          },
      jobTitle:
        draft.job_title.trim() || sanitizedLines[0]?.description || "Borrador de presupuesto",
      generalDescription: effectiveGeneralDescription,
      estimatedDurationValue: effectiveDurationValue,
      estimatedDurationUnit: effectiveDurationUnit,
      vatRate: draft.vat_rate,
      billingMode,
      laborSubMode,
      laborHoursThousandths,
      hourlyRateCents: effectiveHourlyRateCents,
      laborCents: totals.laborCents,
      itemsSubtotalCents: totals.itemsSubtotalCents,
      subtotalCents: totals.subtotalCents,
      vatCents: totals.vatCents,
      totalCents: totals.totalCents,
      paymentMethods: effectivePaymentMethods,
      paymentSchedule: effectivePaymentSchedule,
      paymentTermsText: effectivePaymentTermsText,
      ibanOverride: effectiveIban,
      bankName: effectiveBankName,
      showIban: effectiveShowIban,
      notes: draft.notes,
      attachments: effectiveAttachments,
      lines: sanitizedLines.map((line, i) => ({
        description: line.description || `Partida ${i + 1}`,
        unit: line.unit,
        quantityThousandths: line.show_units === false ? 1000 : line.quantity_thousandths,
        unitPriceCents: line.unit_price_cents,
        lineSubtotalCents: totals.lineSubtotals[i] ?? 0,
        itemType: line.item_type === "material" ? "material" : "service",
        showUnits: line.show_units !== false,
      })),
    };

    runtime.onOpenDocumentPreview({
      docKind: "quote",
      title: "Vista previa de presupuesto",
      subtitle: draft.job_title.trim() || "Borrador sin guardar",
      isDraft: true,
      loadBytes: () => runtime.pdfPort.buildDocumentPdf(previewInput),
      onDownloadOrShare: (bytes, fileName) =>
        runtime.documentOpener.shareRawPdfBytes(bytes, fileName, "Borrador de presupuesto"),
    });
  };

  const handleConfirm = async () => {
    setValidationError(null);
    if (!isScheduleSumValid(effectivePaymentSchedule)) {
      setValidationError("Los porcentajes de forma de cobro deben sumar exactamente 100 %.");
      return;
    }
    const sanitizedLines = getSanitizedLines();
    const candidatePayload = {
      ...draft,
      lines: sanitizedLines,
      modalidad_cobro: billingMode,
      solo_mano_obra_submodo: laborSubMode,
      horas_estimadas_thousandths: laborHoursThousandths,
      tarifa_hora_cents: effectiveHourlyRateCents,
      mano_obra_fija_cents: fixedLaborCents,
      general_description: effectiveGeneralDescription,
      estimated_duration_value: effectiveDurationValue,
      estimated_duration_unit: effectiveDurationUnit,
      validity_days: effectiveValidityDays,
      payment_methods: effectivePaymentMethods,
      payment_schedule: effectivePaymentSchedule,
      payment_terms_text: effectivePaymentTermsText,
      iban_override: effectiveIban,
      bank_name: effectiveBankName,
      show_iban: effectiveShowIban,
      attachments: effectiveAttachments,
    };
    const parsed = Gate1QuoteCommitPayloadSchema.safeParse(candidatePayload);
    if (!parsed.success) {
      setValidationError(
        parsed.error.issues.map((iss) => iss.message).join(" · ")
      );
      return;
    }

    if (isDirty) {
      await onResumeDecision({
        gate_id: "gate_1_quote",
        action: "edit",
        edited_payload: parsed.data,
        client_validated_at_ms: Date.now(),
      });
    } else {
      await onResumeDecision({
        gate_id: "gate_1_quote",
        action: "approve",
        client_validated_at_ms: Date.now(),
      });
    }
  };

  const handleReject = async () => {
    setValidationError(null);
    await onResumeDecision({
      gate_id: "gate_1_quote",
      action: "reject",
      rejection_reason: "Rechazado por el usuario",
      client_validated_at_ms: Date.now(),
    });
  };

  return (
    <section
      data-testid="quote-builder-widget"
      className="mt-1 w-full max-w-full overflow-x-clip paper-sheet rounded-2xl border border-[#E5DFD2] bg-[#FFFDF7] p-3.5 text-[#2C2621] font-sans"
    >
      <div className="flex items-start justify-between gap-2 border-b border-[#E5DFD2] pb-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center rounded-sm paper-stamp status-tangerine px-2.5 py-0.5 text-[11px] font-semibold">
              {canAct ? "Revisión de presupuesto" : "Presupuesto"}
            </span>
            <span
              data-testid="quote-active-billing-mode-badge"
              className="inline-flex items-center rounded-full border border-[#E5DFD2] bg-[#F5F1E6] px-2.5 py-0.5 text-[10px] font-semibold text-[#2C2621]"
            >
              {getBillingModeBadgeLabel(billingMode, laborSubMode)}
            </span>
          </div>
          <h3 className="mt-1.5 break-words [overflow-wrap:anywhere] text-sm font-bold text-[#2C2621]">
            {draft.job_title || "Nuevo presupuesto"}
          </h3>
        </div>
        {!canAct && (
          <div className="shrink-0 text-right">
            <div className="text-[11px] text-[#6B6860]">Total c/IVA ({draft.vat_rate} %)</div>
            <div
              data-testid="quote-total-display"
              className="text-base font-extrabold font-mono-nums tabular-nums text-[#2C2621] highlighter-yellow"
            >
              {formatCentsEs(totals.totalCents)}
            </div>
          </div>
        )}
      </div>

      {canAct && (
        <div className="mt-2.5 flex items-center justify-end gap-2">
          <button
            type="button"
            data-testid="quote-builder-preview-btn"
            disabled={isSubmitting || !runtime.onOpenDocumentPreview}
            onClick={handleOpenPreview}
            className="inline-flex min-h-[44px] max-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] px-3 text-xs font-semibold text-[#2C2621] whitespace-nowrap hover:border-[#EA580C] disabled:opacity-50 cursor-pointer"
          >
            <Eye className="h-4 w-4 shrink-0 text-[#D04B00]" aria-hidden="true" />
            <span>Vista previa</span>
          </button>
          <button
            type="button"
            data-testid="quote-reject-btn"
            disabled={isSubmitting}
            onClick={() => void handleReject()}
            className="inline-flex min-h-[44px] max-h-[48px] items-center justify-center rounded-xl border border-[#DC2626]/30 bg-[#FFFDF7] px-3 text-xs font-semibold text-[#9A2D08] whitespace-nowrap hover:bg-[#FAD2D8]/50 disabled:opacity-50 cursor-pointer"
          >
            Rechazar
          </button>
        </div>
      )}

      <div className="mt-3 space-y-3">

        <div>
          <label className="block text-xs font-semibold text-[#2C2621]" htmlFor="qb-job-title">
            Título de la obra (opcional)
          </label>
          <input
            id="qb-job-title"
            data-testid="quote-job-title-input"
            type="text"
            disabled={!canAct || isSubmitting}
            value={draft.job_title}
            onChange={(e) => setDraft((p) => ({ ...p, job_title: e.target.value }))}
            placeholder="Opcional — se usará la primera partida"
            className="mt-1 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-sm text-[#2C2621] disabled:bg-[#F5F1E6]"
          />
        </div>

        <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-[#2C2621]">Cliente (opcional)</span>
            {canAct && (
              <div className="grid w-full grid-cols-3 gap-2 text-xs">
                <button
                  type="button"
                  data-testid="quote-client-mode-none"
                  onClick={() => {
                    setClientSelectorMode("none");
                    setUseNewClient(false);
                    setDraft((p) => ({ ...p, client_id: null, new_client: undefined }));
                  }}
                  className={`min-h-[44px] max-h-[48px] rounded-xl px-2 font-semibold whitespace-nowrap cursor-pointer ${
                    clientSelectorMode === "none"
                      ? "bg-[#4B7094] text-[#FFFDF9]"
                      : "bg-[#FFFDF7] text-[#2C2621] border border-[#E5DFD2]"
                  }`}
                >
                  Sin cliente
                </button>
                <button
                  type="button"
                  data-testid="quote-client-mode-existing"
                  onClick={() => {
                    setClientSelectorMode("existing");
                    setUseNewClient(false);
                    setDraft((p) => ({ ...p, new_client: undefined }));
                  }}
                  className={`min-h-[44px] max-h-[48px] rounded-xl px-2 font-semibold whitespace-nowrap cursor-pointer ${
                    clientSelectorMode === "existing"
                      ? "bg-[#4B7094] text-[#FFFDF9]"
                      : "bg-[#FFFDF7] text-[#2C2621] border border-[#E5DFD2]"
                  }`}
                >
                  Existente
                </button>
                <button
                  type="button"
                  data-testid="quote-client-mode-new"
                  onClick={() => {
                    setClientSelectorMode("new");
                    setUseNewClient(true);
                    setDraft((p) => ({
                      ...p,
                      client_id: null,
                      new_client: p.new_client ?? { name: "", phone: "", nif: "", fiscal_address: "" },
                    }));
                  }}
                  className={`min-h-[44px] max-h-[48px] rounded-xl px-2 font-semibold whitespace-nowrap cursor-pointer ${
                    clientSelectorMode === "new"
                      ? "bg-[#4B7094] text-[#FFFDF9]"
                      : "bg-[#FFFDF7] text-[#2C2621] border border-[#E5DFD2]"
                  }`}
                >
                  Nuevo
                </button>
              </div>
            )}
          </div>

          {clientSelectorMode === "none" ? (
            <div className="mt-2 rounded-lg border border-dashed border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 text-[11px] text-[#6B6860]">
              Presupuesto simplificado sin datos de cliente (podrás asignar uno más tarde para facturar).
            </div>
          ) : clientSelectorMode === "existing" ? (
            <select
              aria-label="Seleccionar cliente existente"
              data-testid="quote-client-select"
              disabled={!canAct || isSubmitting}
              value={draft.client_id ?? ""}
              onChange={(e) => {
                const nextId = e.target.value || null;
                setDraft((p) => ({
                  ...p,
                  client_id: nextId,
                  new_client: undefined,
                }));
              }}
              className="mt-2 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-sm text-[#2C2621] disabled:bg-[#F5F1E6]"
            >
              <option value="">-- Seleccionar cliente --</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.phone ? `(${c.phone})` : ""}
                </option>
              ))}
            </select>
          ) : (
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                disabled={!canAct || isSubmitting}
                placeholder="Nombre completo *"
                value={draft.new_client?.name ?? ""}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    client_id: null,
                    new_client: { ...(p.new_client ?? { name: "" }), name: e.target.value },
                  }))
                }
                className="rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-sm text-[#2C2621] disabled:bg-[#F5F1E6]"
              />
              <input
                type="tel"
                disabled={!canAct || isSubmitting}
                placeholder="Teléfono (+34...)"
                value={draft.new_client?.phone ?? ""}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    client_id: null,
                    new_client: { ...(p.new_client ?? { name: "" }), phone: e.target.value },
                  }))
                }
                className="rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-sm font-mono-nums text-[#2C2621] disabled:bg-[#F5F1E6]"
              />
              <input
                type="text"
                disabled={!canAct || isSubmitting}
                placeholder="NIF/CIF (opcional)"
                value={draft.new_client?.nif ?? ""}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    client_id: null,
                    new_client: { ...(p.new_client ?? { name: "" }), nif: e.target.value },
                  }))
                }
                className="rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-sm font-mono-nums text-[#2C2621] disabled:bg-[#F5F1E6]"
              />
              <ZoomableTextField
                as="input"
                multiline={false}
                zoomLabel="Domicilio fiscal del cliente"
                maxLength={TEXT_LIMITS.ADDRESS}
                disabled={!canAct || isSubmitting}
                placeholder="Domicilio fiscal"
                value={draft.new_client?.fiscal_address ?? ""}
                onValueChange={(next) =>
                  setDraft((p) => ({
                    ...p,
                    client_id: null,
                    new_client: {
                      ...(p.new_client ?? { name: "" }),
                      fiscal_address: next,
                    },
                  }))
                }
                className="rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-sm text-[#2C2621] disabled:bg-[#F5F1E6]"
              />
              <input
                type="email"
                disabled={!canAct || isSubmitting}
                placeholder="Email del cliente (opcional)"
                value={draft.new_client?.email ?? ""}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    client_id: null,
                    new_client: { ...(p.new_client ?? { name: "" }), email: e.target.value },
                  }))
                }
                className="sm:col-span-2 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-sm text-[#2C2621] disabled:bg-[#F5F1E6]"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#2C2621]">Tipo de IVA aplicable</span>
          <div className="flex flex-wrap items-center gap-2">
            {([10, 21] as QuoteVatRate[]).map((rate) => (
              <button
                key={rate}
                type="button"
                data-testid={`quote-vat-${rate}`}
                disabled={!canAct || isSubmitting}
                onClick={() => setDraft((p) => ({ ...p, vat_rate: rate }))}
                className={`min-h-[44px] max-h-[48px] min-w-[52px] rounded-xl px-3 text-xs font-bold font-mono-nums cursor-pointer ${
                  draft.vat_rate === rate
                    ? "bg-[#EA580C] text-white"
                    : "bg-[#F5F1E6] border border-[#E5DFD2] text-[#2C2621]"
                }`}
              >
                {rate} %
              </button>
            ))}
            <div className="flex min-h-[44px] max-h-[48px] items-center rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5">
              <input
                type="number"
                step="0.5"
                min="0"
                max="100"
                aria-label="IVA personalizado (%)"
                data-testid="quote-vat-custom-input"
                disabled={!canAct || isSubmitting}
                value={draft.vat_rate}
                onChange={(e) => {
                  const val = Number.parseFloat(e.target.value.replace(",", "."));
                  if (Number.isFinite(val)) {
                    setDraft((p) => ({
                      ...p,
                      vat_rate: Math.max(0, Math.min(100, val)),
                    }));
                  }
                }}
                className="w-12 py-2 text-right text-xs font-bold font-mono-nums text-[#2C2621] focus:outline-none disabled:bg-transparent"
              />
              <span className="text-xs font-bold text-[#6B6860]">%</span>
            </div>
          </div>
        </div>

        {(() => {
          const indexedLines = draft.lines.map((line, idx) => ({ line, idx }));
          const serviceLines = indexedLines.filter(
            ({ line }) => (line.item_type ?? "service") !== "material"
          );
          const materialLines = indexedLines.filter(({ line }) => line.item_type === "material");
          const includeMaterials =
            !isLaborOnly &&
            ((includeMaterialsOverride ?? defaultSettings?.default_include_materials ?? true) ||
              materialLines.length > 0);
          const itemsSummaryLabel =
            serviceLines.length === 0 && materialLines.length > 0
              ? "Materiales"
              : serviceLines.length > 0 && materialLines.length > 0
                ? "Partidas y materiales"
                : "Partidas";

          const renderLineCard = ({
            line,
            idx,
          }: {
            line: Gate1QuoteDraftPayload["lines"][number];
            idx: number;
          }) => {
            const lineSubtotal = totals.lineSubtotals[idx] ?? 0;
            const isMaterialLine = line.item_type === "material";
            const showUnits = line.show_units !== false;
            const trackedCatalogOrMat =
              line.catalog_item_id !== null || (line.material_id ?? null) !== null;
            const priceChanged =
              trackedCatalogOrMat &&
              line.unit_price_cents !== line.original_unit_price_cents;

            return (
              <div
                key={`${line.catalog_item_id ?? line.material_id ?? "custom"}_${idx}`}
                data-testid={`quote-line-${idx}`}
                className="w-full max-w-full overflow-hidden ruled-notebook rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] p-2.5 pl-8 space-y-2"
              >
                <div
                  className="flex min-w-0 gap-2 items-start"
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      sanitizeLineDescription(idx);
                    }
                  }}
                >
                  <ZoomableTextField
                    as="textarea"
                    multiline
                    rows={2}
                    maxLength={TEXT_LIMITS.DESCRIPTION}
                    zoomLabel={
                      isLaborOnly
                        ? `Descripción de la tarea ${idx + 1}`
                        : `Descripción de la partida ${idx + 1}`
                    }
                    aria-label={`Descripción partida ${idx + 1}`}
                    disabled={!canAct || isSubmitting}
                    value={line.description}
                    onValueChange={(next) => updateLine(idx, { description: next })}
                    placeholder={
                      isLaborOnly
                        ? "Descripción de tarea incluida"
                        : isMaterialLine
                          ? "Nombre o descripción del material"
                          : "Descripción del trabajo o mano de obra"
                    }
                    className="min-w-0 flex-1 resize-none rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-1.5 text-xs font-medium text-[#2C2621] break-words disabled:bg-[#F5F1E6]"
                  />
                  {canAct && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => removeLine(idx)}
                      className="inline-flex min-h-[44px] max-h-[48px] min-w-[44px] shrink-0 items-center justify-center rounded-xl px-2.5 text-xs font-semibold text-[#9A2D08] hover:bg-[#FAD2D8]/50 cursor-pointer"
                    >
                      Quitar
                    </button>
                  )}
                </div>

                {isLaborOnly ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-[#EAE5D9] px-2 py-0.5 text-[10px] font-semibold text-[#3D352E]">
                        Tarea incluida
                      </span>
                      <select
                        aria-label={`Categoría partida ${idx + 1}`}
                        disabled={!canAct || isSubmitting}
                        value={line.category}
                        onChange={(e) =>
                          updateLine(idx, { category: e.target.value as CatalogCategory })
                        }
                        className="rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2 py-1 text-[11px] text-[#2C2621]"
                      >
                        {CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        aria-label={`Cantidad partida ${idx + 1}`}
                        disabled={!canAct || isSubmitting}
                        value={thousandthsToQtyInput(line.quantity_thousandths)}
                        onChange={(e) =>
                          updateLine(idx, {
                            quantity_thousandths: qtyInputToThousandths(e.target.value),
                          })
                        }
                        className="w-14 rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2 py-1 text-xs font-mono-nums tabular-nums text-[#2C2621] disabled:bg-[#F5F1E6]"
                      />
                      <input
                        type="text"
                        aria-label={`Unidad partida ${idx + 1}`}
                        disabled={!canAct || isSubmitting}
                        value={line.unit}
                        onChange={(e) => updateLine(idx, { unit: e.target.value || "ud" })}
                        className="w-14 rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2 py-1 text-xs text-[#2C2621] disabled:bg-[#F5F1E6]"
                      />
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      {includeMaterials && (
                        <select
                          aria-label={`Bloque de partida ${idx + 1}`}
                          data-testid={`quote-line-type-${idx}`}
                          disabled={!canAct || isSubmitting}
                          value={isMaterialLine ? "material" : "service"}
                          onChange={(e) =>
                            updateLine(idx, {
                              item_type: e.target.value as QuoteLineItemType,
                            })
                          }
                          className="rounded-lg border border-[#E5DFD2] bg-[#F5F1E6] px-2 py-1 text-[11px] font-semibold text-[#2C2621]"
                        >
                          <option value="service">Trabajos / Mano de obra</option>
                          <option value="material">Materiales</option>
                        </select>
                      )}

                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5DFD2] bg-[#F5F1E6] px-2 py-1 text-[11px] font-semibold text-[#2C2621] cursor-pointer">
                        <input
                          type="checkbox"
                          role="switch"
                          data-testid={`quote-line-show-units-${idx}`}
                          disabled={!canAct || isSubmitting}
                          checked={showUnits}
                          onChange={(e) => {
                            const nextShow = e.target.checked;
                            updateLine(idx, {
                              show_units: nextShow,
                              ...(!nextShow ? { quantity_thousandths: 1000 } : {}),
                            });
                          }}
                          className="h-3.5 w-3.5 shrink-0 accent-[#EA580C]"
                        />
                        <span>Mostrar unidades</span>
                      </label>
                    </div>

                    {showUnits ? (
                      <div className="grid grid-cols-4 gap-1.5 items-center text-xs">
                        <div className="min-w-0">
                          <label className="block text-[10px] text-[#6B6860]">Cant.</label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            aria-label={`Cantidad partida ${idx + 1}`}
                            disabled={!canAct || isSubmitting}
                            value={thousandthsToQtyInput(line.quantity_thousandths)}
                            onChange={(e) =>
                              updateLine(idx, {
                                quantity_thousandths: qtyInputToThousandths(e.target.value),
                              })
                            }
                            className="min-w-0 w-full rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2 py-1 text-xs font-mono-nums tabular-nums text-[#2C2621] disabled:bg-[#F5F1E6]"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-[10px] text-[#6B6860]">Ud</label>
                          <input
                            type="text"
                            aria-label={`Unidad partida ${idx + 1}`}
                            disabled={!canAct || isSubmitting}
                            value={line.unit}
                            onChange={(e) => updateLine(idx, { unit: e.target.value || "ud" })}
                            className="min-w-0 w-full rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2 py-1 text-xs text-[#2C2621] disabled:bg-[#F5F1E6]"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-[10px] text-[#6B6860]">Precio (€)</label>
                          <PriceInput
                            valueCents={line.unit_price_cents}
                            disabled={!canAct || isSubmitting}
                            testId={`quote-line-price-${idx}`}
                            ariaLabel={`Precio euros partida ${idx + 1}`}
                            onChangeCents={(cents) =>
                              updateLine(idx, {
                                unit_price_cents: cents,
                              })
                            }
                          />
                        </div>
                        <div className="min-w-0 text-right">
                          <div className="text-[10px] text-[#6B6860]">Subtotal</div>
                          <div className="truncate font-bold font-mono-nums text-[#2C2621] tabular-nums highlighter-yellow">
                            {formatCentsEs(lineSubtotal)}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 items-center text-xs">
                        <div className="min-w-0">
                          <label className="block text-[10px] text-[#6B6860]">Importe (€)</label>
                          <PriceInput
                            valueCents={line.unit_price_cents}
                            disabled={!canAct || isSubmitting}
                            testId={`quote-line-price-${idx}`}
                            ariaLabel={`Importe euros partida ${idx + 1}`}
                            onChangeCents={(cents) =>
                              updateLine(idx, {
                                unit_price_cents: cents,
                                quantity_thousandths: 1000,
                              })
                            }
                          />
                        </div>
                        <div className="min-w-0 text-right">
                          <div className="text-[10px] text-[#6B6860]">Importe línea</div>
                          <div className="truncate font-bold font-mono-nums text-[#2C2621] tabular-nums highlighter-yellow">
                            {formatCentsEs(lineSubtotal)}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <select
                        aria-label={`Categoría partida ${idx + 1}`}
                        disabled={!canAct || isSubmitting}
                        value={line.category}
                        onChange={(e) =>
                          updateLine(idx, { category: e.target.value as CatalogCategory })
                        }
                        className="rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2 py-1 text-[11px] text-[#2C2621]"
                      >
                        {CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>

                      <label className="min-w-0 inline-flex items-center gap-1.5 text-[#2C2621] cursor-pointer">
                        <input
                          type="checkbox"
                          data-testid={`quote-line-save-catalog-${idx}`}
                          disabled={!canAct || isSubmitting}
                          checked={line.save_to_catalog}
                          onChange={(e) => updateLine(idx, { save_to_catalog: e.target.checked })}
                          className="h-4 w-4 shrink-0 rounded border-[#E5DFD2] text-[#EA580C]"
                        />
                        <span className="break-words leading-tight">
                          {priceChanged
                            ? `Guardar nuevo precio (${formatCentsEs(line.original_unit_price_cents)} → ${formatCentsEs(line.unit_price_cents)})`
                            : isMaterialLine
                              ? "Guardar en materiales"
                              : "Guardar en tarifario"}
                        </span>
                      </label>
                    </div>
                  </>
                )}
              </div>
            );
          };

          const visibleServiceLines = isLaborOnly ? indexedLines : serviceLines;

          return (
            <>
              <div className="space-y-4">
                {/* Box 1: Partidas / Trabajos (o Tareas incluidas en Solo mano de obra) */}
                <div
                  data-testid="quote-box-service"
                  className="rounded-2xl border border-[#E5DFD2] bg-[#F5F1E6]/65 p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#4A2500]">
                      {isLaborOnly
                        ? `Tareas incluidas (${visibleServiceLines.length})`
                        : `Partidas / Trabajos (${visibleServiceLines.length})`}
                    </span>
                    {!isLaborOnly && visibleServiceLines.length > 0 && (
                      <span className="rounded-full bg-[#FFD6B0]/80 px-2.5 py-0.5 font-mono font-mono-nums text-[11px] font-bold tabular-nums text-[#4A2500]">
                        {formatCentsEs(totals.serviceSubtotalCents)}
                      </span>
                    )}
                  </div>

                  {visibleServiceLines.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#E5DFD2] bg-[#FFFDF7]/80 px-3 py-3 text-center text-[11px] text-[#6B6860]">
                      {isLaborOnly
                        ? "Sin tareas listadas (opcional si ya indicaste título o descripción)."
                        : "Sin partidas añadidas todavía. Pulsa un botón debajo o déjalo vacío si solo incluyes otros conceptos."}
                    </div>
                  ) : (
                    <div data-testid="quote-builder-block-service" className="space-y-2.5">
                      {visibleServiceLines.map(renderLineCard)}
                    </div>
                  )}

                  {canAct && showCatalogPicker && (
                    <div className="rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] p-2.5 space-y-2">
                      <input
                        type="search"
                        value={catalogFilter}
                        onChange={(e) => setCatalogFilter(e.target.value)}
                        placeholder="Buscar en tarifario local..."
                        className="w-full rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 text-xs text-[#2C2621]"
                      />
                      <div className="max-h-48 overflow-y-auto space-y-1.5">
                        {filteredCatalog.length === 0 ? (
                          <div className="text-center text-[11px] text-[#6B6860] py-2">
                            Sin partidas coincidentes
                          </div>
                        ) : (
                          filteredCatalog.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => addLineFromCatalog(item)}
                              className="w-full max-w-full overflow-hidden flex items-center justify-between gap-2 rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 text-left text-xs hover:bg-[#FFF3A1]/40 cursor-pointer"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="line-clamp-2 break-words [overflow-wrap:anywhere] font-semibold text-[#2C2621]">
                                  {item.description}
                                </div>
                                <div className="break-words text-[10px] text-[#6B6860]">
                                  {item.category} ·{" "}
                                  {formatPricingBreakdown({
                                    pricing_mode: item.pricing_mode,
                                    estimated_hours_thousandths: item.estimated_hours_thousandths,
                                    materials_cents: item.materials_cents,
                                    hourly_rate_cents: hourlyRateCents,
                                    unit_price_cents: item.unit_price_cents,
                                  })}
                                  {Number(item.show_units_default ?? 1) === 0 ? " · Sin unidades" : ""}
                                </div>
                              </div>
                              {!isLaborOnly && (
                                <span className="shrink-0 font-bold font-mono-nums tabular-nums text-[#D04B00]">
                                  {formatCentsEs(item.unit_price_cents)}
                                  {Number(item.show_units_default ?? 1) !== 0 ? `/${item.unit}` : ""}
                                </span>
                              )}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  {canAct && (
                    <div
                      className={`grid gap-2 ${
                        catalogItems.length > 0 ? "grid-cols-2" : "grid-cols-1"
                      }`}
                    >
                      {catalogItems.length > 0 && (
                        <button
                          type="button"
                          data-testid="quote-catalog-picker-btn"
                          disabled={isSubmitting}
                          onClick={() => {
                            setShowMaterialsPicker(false);
                            setShowCatalogPicker((v) => !v);
                          }}
                          className="inline-flex min-h-[48px] max-h-[48px] w-full items-center justify-center rounded-xl border border-[#EA580C]/40 bg-[#FFD6B0] hover:bg-[#FFC794] px-3 py-2 text-xs font-bold text-[#4A2500] whitespace-nowrap cursor-pointer transition-colors shadow-xs"
                        >
                          + Tarifario
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="quote-add-line"
                        disabled={isSubmitting}
                        onClick={() => addEmptyLine("service")}
                        className="inline-flex min-h-[48px] max-h-[48px] w-full items-center justify-center rounded-xl bg-[#4B7094] hover:bg-[#3d5d7c] px-3 py-2 text-xs font-bold text-[#FFFDF9] whitespace-nowrap cursor-pointer transition-colors shadow-xs"
                      >
                        {isLaborOnly ? "+ Añadir tarea" : "+ Partida manual"}
                      </button>
                    </div>
                  )}
                </div>

                {/* Box 2: Materiales (independiente) */}
                {includeMaterials && (
                  <div
                    data-testid="quote-box-material"
                    className="rounded-2xl border border-[#4B7094]/30 bg-[#E0F2FE]/25 p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#143552]">
                        Materiales ({materialLines.length})
                      </span>
                      {materialLines.length > 0 && (
                        <span className="rounded-full bg-[#CBE4F9] px-2.5 py-0.5 font-mono font-mono-nums text-[11px] font-bold tabular-nums text-[#143552]">
                          {formatCentsEs(totals.materialSubtotalCents)}
                        </span>
                      )}
                    </div>

                    {materialLines.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#4B7094]/30 bg-[#FFFDF7]/85 px-3 py-3 text-center text-[11px] text-[#6B6860]">
                        Sin materiales añadidos (opcional). Si queda vacío no afecta al total ni al
                        PDF.
                      </div>
                    ) : (
                      <div data-testid="quote-builder-block-material" className="space-y-2.5">
                        {materialLines.map(renderLineCard)}
                      </div>
                    )}

                    {canAct && showMaterialsPicker && (
                      <div
                        data-testid="quote-materials-picker-panel"
                        className="rounded-xl border border-[#4B7094]/30 bg-[#FFFDF7] p-2.5 space-y-2"
                      >
                        <input
                          type="search"
                          data-testid="quote-materials-picker-search"
                          value={materialsFilter}
                          onChange={(e) => setMaterialsFilter(e.target.value)}
                          placeholder="Buscar en tus materiales activos..."
                          className="w-full rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 text-xs text-[#2C2621]"
                        />
                        <div className="max-h-48 overflow-y-auto space-y-1.5">
                          {filteredMaterials.length === 0 ? (
                            <div className="text-center text-[11px] text-[#6B6860] py-2">
                              {activeMaterials.length === 0
                                ? "No tienes materiales activos aún. Actívalos en el menú Materiales."
                                : "Sin materiales coincidentes"}
                            </div>
                          ) : (
                            filteredMaterials.map((mat) => {
                              const catMeta = getMaterialCategoryMeta(mat.category);
                              const matCents = materialUnitPriceToCents(mat.unit_price);
                              const showUnits = Number(mat.show_units_default ?? 1) !== 0;
                              return (
                                <button
                                  key={mat.id}
                                  type="button"
                                  data-testid={`quote-material-option-${mat.id}`}
                                  onClick={() => addLineFromMaterial(mat)}
                                  className="w-full max-w-full overflow-hidden flex items-center justify-between gap-2 rounded-lg border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 text-left text-xs hover:bg-[#FFF3A1]/40 cursor-pointer"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="line-clamp-2 break-words [overflow-wrap:anywhere] font-semibold text-[#2C2621]">
                                      {mat.name}
                                    </div>
                                    <div className="break-words text-[10px] text-[#6B6860]">
                                      {catMeta.label} ·{" "}
                                      {showUnits ? mat.unit_label : "Sin unidades (importe directo)"}
                                    </div>
                                  </div>
                                  <span className="shrink-0 font-bold font-mono-nums tabular-nums text-[#143552]">
                                    {formatCentsEs(matCents)}
                                    {showUnits ? `/${mat.unit_label}` : ""}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}

                    {canAct && (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          data-testid="quote-materials-picker-btn"
                          disabled={isSubmitting}
                          onClick={() => {
                            setShowCatalogPicker(false);
                            setShowMaterialsPicker((v) => !v);
                          }}
                          className="inline-flex min-h-[46px] max-h-[48px] w-full items-center justify-center rounded-xl border border-[#4B7094]/40 bg-[#CBE4F9] hover:bg-[#B4D8F6] px-3 py-2 text-xs font-bold text-[#143552] whitespace-nowrap cursor-pointer transition-colors shadow-xs"
                        >
                          + Materiales
                        </button>
                        <button
                          type="button"
                          data-testid="quote-add-material-line"
                          disabled={isSubmitting}
                          onClick={() => addEmptyLine("material")}
                          className="inline-flex min-h-[46px] max-h-[48px] w-full items-center justify-center rounded-xl border border-[#4B7094]/40 bg-[#FFFDF7] hover:bg-[#F5F1E6] px-3 py-2 text-xs font-bold text-[#143552] whitespace-nowrap cursor-pointer transition-colors shadow-xs"
                        >
                          + Manual
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Box 3: Mano de obra (independiente cuando la modalidad la incluye) */}
                {billingMode !== "solo_partidas" && (
                  <div
                    data-testid="quote-box-labor"
                    className="rounded-2xl border border-[#EA580C]/35 bg-[#FFF3A1]/25 p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-[#3E3300]">Mano de obra</span>
                        <span className="rounded-full border border-[#E5DFD2] bg-[#FFFDF7] px-2 py-0.5 text-[10px] font-semibold text-[#6B6860]">
                          {usesHours
                            ? "Por horas"
                            : isLaborOnly
                              ? "Precio cerrado"
                              : "Importe fijo"}
                        </span>
                      </div>
                      <span className="rounded-full bg-[#FFF3A1] px-2.5 py-0.5 font-mono font-mono-nums text-[11px] font-bold tabular-nums text-[#3E3300]">
                        {formatCentsEs(totals.laborCents)}
                      </span>
                    </div>

                    {isLaborOnly && (
                      <div className="rounded-xl border border-[#E5DFD2] bg-[#FFF3A1]/45 px-3 py-2 text-[11px] font-medium text-[#3E3300]">
                        Solo mano de obra: los precios unitarios de las tareas quedan ocultos en el
                        presupuesto y en el PDF; solo figura este importe.
                      </div>
                    )}

                    {usesHours && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] font-semibold text-[#6B6860]">
                            Horas estimadas
                          </span>
                          <BillingHoursInput
                            valueThousandths={laborHoursThousandths}
                            disabled={!canAct || isSubmitting}
                            testId="billing-hours-input"
                            ariaLabel="Horas estimadas de mano de obra"
                            inputClassName="min-h-[48px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 pr-7 text-[14px] font-mono tabular-nums text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none disabled:bg-[#F5F1E6] disabled:opacity-60"
                            onChangeThousandths={(horas_estimadas_thousandths) =>
                              setDraft((prev) => ({ ...prev, horas_estimadas_thousandths }))
                            }
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] font-semibold text-[#6B6860]">
                            Tarifa por hora
                          </span>
                          <BillingPriceInput
                            valueCents={effectiveHourlyRateCents}
                            disabled={!canAct || isSubmitting}
                            testId="billing-hourly-rate-input"
                            ariaLabel="Tarifa por hora en euros"
                            inputClassName="min-h-[48px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 pr-7 text-[14px] font-mono tabular-nums text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none disabled:bg-[#F5F1E6] disabled:opacity-60"
                            onChangeCents={(tarifa_hora_cents) =>
                              setDraft((prev) => ({ ...prev, tarifa_hora_cents }))
                            }
                          />
                        </label>
                        <div className="col-span-2 flex items-center justify-between rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-xs">
                          <span className="font-medium text-[#6B6860]">Mano de obra calculada</span>
                          <span className="font-mono font-bold tabular-nums text-[#2C2621]">
                            {formatCentsEs(totals.laborCents)}
                          </span>
                        </div>
                      </div>
                    )}

                    {usesFixedLabor && (
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] font-semibold text-[#6B6860]">
                          Importe fijo mano de obra (sin IVA)
                        </span>
                        <BillingPriceInput
                          valueCents={fixedLaborCents}
                          disabled={!canAct || isSubmitting}
                          testId="billing-fixed-labor-input"
                          ariaLabel="Importe fijo de mano de obra en euros"
                          inputClassName="min-h-[48px] w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 pr-7 text-[14px] font-mono tabular-nums text-[#2C2621] placeholder:text-[#6B6860] focus:border-[#EA580C] focus:outline-none disabled:bg-[#F5F1E6] disabled:opacity-60"
                          onChangeCents={(mano_obra_fija_cents) =>
                            setDraft((prev) => ({ ...prev, mano_obra_fija_cents }))
                          }
                        />
                      </label>
                    )}

                    {hasEmbeddedHoursCatalogItem && (
                      <div
                        data-testid="quote-embedded-hours-hint"
                        className="flex items-start gap-2 rounded-xl border border-[#BAE6FD] bg-[#E0F2FE]/75 px-3 py-2 text-[11px] text-[#0369A1]"
                      >
                        <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          Alguna partida seleccionada del tarifario ya incluye horas estimadas en su
                          precio unitario. Revisa las horas globales para evitar duplicar mano de
                          obra.
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5 text-xs space-y-1">
                {!isLaborOnly && totals.laborCents > 0 && (
                  <div className="flex justify-between text-[#6B6860]">
                    <span>{itemsSummaryLabel}</span>
                    <span className="font-semibold font-mono-nums tabular-nums text-[#2C2621]">
                      {formatCentsEs(totals.itemsSubtotalCents)}
                    </span>
                  </div>
                )}
                {(isLaborOnly || totals.laborCents > 0) && (
                  <div className="flex justify-between text-[#6B6860]">
                    <span>Mano de obra</span>
                    <span className="font-semibold font-mono-nums tabular-nums text-[#2C2621]">
                      {formatCentsEs(totals.laborCents)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[#6B6860]">
                  <span>Base imponible</span>
                  <span className="font-semibold font-mono-nums tabular-nums text-[#2C2621]">
                    {formatCentsEs(totals.subtotalCents)}
                  </span>
                </div>
                <div className="flex justify-between text-[#6B6860]">
                  <span>IVA ({draft.vat_rate} %)</span>
                  <span className="font-semibold font-mono-nums tabular-nums text-[#2C2621]">
                    {formatCentsEs(totals.vatCents)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-dashed border-[#E5DFD2] pt-1 text-sm font-extrabold text-[#2C2621]">
                  <span>Total presupuesto</span>
                  <span className="font-mono-nums tabular-nums highlighter-yellow">
                    {formatCentsEs(totals.totalCents)}
                  </span>
                </div>
              </div>
            </>
          );
        })()}

        {/* Condiciones y Datos del Documento */}
        <div
          data-testid="quote-document-conditions-section"
          className="rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] p-2.5"
        >
          <button
            type="button"
            data-testid="quote-toggle-document-conditions-btn"
            onClick={() => setShowDocumentConditions((v) => !v)}
            className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-[#2C2621]">
                Condiciones y Datos del Documento
              </div>
              <div className="mt-0.5 text-[11px] text-[#6B6860] truncate">
                Validez {effectiveValidityDays} días
                {effectiveDurationValue != null && effectiveDurationValue > 0
                  ? ` · ${effectiveDurationValue} ${effectiveDurationUnit === "semanas" ? "sem." : "días lab."}`
                  : ""}
                {effectiveShowIban && effectiveIban.trim() ? " · IBAN visible" : ""}
                {effectiveAttachments.length > 0
                  ? ` · ${effectiveAttachments.length} ${effectiveAttachments.length === 1 ? "anexo" : "anexos"}`
                  : ""}
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#D04B00]">
              <span>{showDocumentConditions ? "Ocultar" : "Editar"}</span>
              {showDocumentConditions ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </span>
          </button>

          {showDocumentConditions && (
            <div className="mt-3 space-y-3 border-t border-[#E5DFD2] pt-3">
              {/* 1. Descripción general del trabajo */}
              <div>
                <label
                  className="block text-xs font-semibold text-[#2C2621]"
                  htmlFor="qb-general-description"
                >
                  Descripción general del trabajo
                </label>
                <ZoomableTextField
                  id="qb-general-description"
                  as="input"
                  multiline={false}
                  maxLength={TEXT_LIMITS.DESCRIPTION}
                  zoomLabel="Descripción general del trabajo"
                  data-testid="quote-general-description-input"
                  disabled={!canAct || isSubmitting}
                  value={effectiveGeneralDescription}
                  onValueChange={(next) =>
                    setDraft((p) => ({ ...p, general_description: next }))
                  }
                  placeholder="Ej: Reforma eléctrica de vivienda..."
                  className="mt-1 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-xs text-[#2C2621] placeholder:text-[#6B6860] disabled:bg-[#F5F1E6]"
                />
              </div>

              {/* 2. Tiempo estimado y 3. Validez del presupuesto */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label
                    className="block text-xs font-semibold text-[#2C2621]"
                    htmlFor="qb-estimated-duration"
                  >
                    Tiempo estimado (opcional)
                  </label>
                  <div className="mt-1 flex gap-1.5">
                    <input
                      id="qb-estimated-duration"
                      data-testid="quote-duration-value-input"
                      type="number"
                      min="1"
                      max="9999"
                      step="1"
                      disabled={!canAct || isSubmitting}
                      value={effectiveDurationValue ?? ""}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        if (!raw) {
                          setDraft((p) => ({ ...p, estimated_duration_value: null }));
                          return;
                        }
                        const parsed = Number.parseFloat(raw.replace(",", "."));
                        if (Number.isFinite(parsed) && parsed > 0) {
                          setDraft((p) => ({
                            ...p,
                            estimated_duration_value: Math.min(9999, parsed),
                          }));
                        }
                      }}
                      placeholder="Ej: 5"
                      className="w-20 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 text-xs font-mono-nums tabular-nums text-[#2C2621] disabled:bg-[#F5F1E6]"
                    />
                    <select
                      aria-label="Unidad de tiempo estimado"
                      data-testid="quote-duration-unit-select"
                      disabled={!canAct || isSubmitting}
                      value={effectiveDurationUnit}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          estimated_duration_unit: e.target.value as QuoteDurationUnit,
                        }))
                      }
                      className="min-w-0 flex-1 rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-2 text-xs text-[#2C2621] disabled:bg-[#F5F1E6]"
                    >
                      <option value="dias_laborables">Días laborables</option>
                      <option value="semanas">Semanas</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    className="block text-xs font-semibold text-[#2C2621]"
                    htmlFor="qb-validity-days"
                  >
                    Validez del presupuesto (días)
                  </label>
                  <input
                    id="qb-validity-days"
                    data-testid="quote-validity-days-input"
                    type="number"
                    min="1"
                    max="365"
                    step="1"
                    disabled={!canAct || isSubmitting}
                    value={effectiveValidityDays}
                    onChange={(e) => {
                      const val = Math.max(
                        1,
                        Math.min(365, Math.round(Number(e.target.value) || 30))
                      );
                      setDraft((p) => ({ ...p, validity_days: val }));
                    }}
                    className="mt-1 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-2 text-xs font-mono-nums tabular-nums text-[#2C2621] disabled:bg-[#F5F1E6]"
                  />
                </div>
              </div>

              {/* 4. Condiciones de pago */}
              <div>
                <label
                  className="block text-xs font-semibold text-[#2C2621]"
                  htmlFor="qb-payment-terms"
                >
                  Condiciones de pago (opcional)
                </label>
                <ZoomableTextField
                  id="qb-payment-terms"
                  as="textarea"
                  multiline
                  rows={2}
                  maxLength={TEXT_LIMITS.NOTES}
                  zoomLabel="Condiciones de pago"
                  data-testid="quote-payment-terms-input"
                  disabled={!canAct || isSubmitting}
                  value={effectivePaymentTermsText}
                  onValueChange={(next) =>
                    setDraft((p) => ({ ...p, payment_terms_text: next }))
                  }
                  placeholder="Ej: 50% al inicio de obra, 40% a mediados y 10% al finalizar"
                  className="mt-1 w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-1.5 text-xs text-[#2C2621] placeholder:text-[#6B6860] disabled:bg-[#F5F1E6]"
                />
              </div>

              {/* 5. Cuenta corriente (IBAN) y Banco + Toggle */}
              <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6] p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#2C2621]">
                    Cuenta corriente (IBAN) y Banco
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#2C2621] cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="quote-show-iban-toggle"
                      disabled={!canAct || isSubmitting}
                      checked={effectiveShowIban}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, show_iban: e.target.checked }))
                      }
                      className="h-4 w-4 rounded border-[#E5DFD2] text-[#EA580C]"
                    />
                    <span>Mostrar IBAN en este presupuesto</span>
                  </label>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    aria-label="IBAN del presupuesto"
                    data-testid="quote-iban-input"
                    disabled={!canAct || isSubmitting}
                    value={effectiveIban}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setDraft((p) => ({
                        ...p,
                        iban_override: val,
                        show_iban: p.show_iban !== undefined ? p.show_iban : Boolean(val.trim()),
                      }));
                    }}
                    placeholder="ES00 0000 0000 0000 0000 0000"
                    className="rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-1.5 font-mono-nums text-xs text-[#2C2621] placeholder:text-[#6B6860] disabled:bg-[#EFECE4]"
                  />
                  <input
                    type="text"
                    aria-label="Entidad bancaria"
                    data-testid="quote-bank-name-input"
                    disabled={!canAct || isSubmitting}
                    value={effectiveBankName}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, bank_name: e.target.value }))
                    }
                    placeholder="Entidad bancaria (ej. CaixaBank)"
                    className="rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-2.5 py-1.5 text-xs text-[#2C2621] placeholder:text-[#6B6860] disabled:bg-[#EFECE4]"
                  />
                </div>
              </div>

              {/* 6. Notas técnicas y Certificaciones / Anexos */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    className="block text-xs font-semibold text-[#2C2621]"
                    htmlFor="qb-notes"
                  >
                    Notas técnicas y Certificaciones / Anexos
                  </label>
                  {canAct && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        ref={attachmentInputRef}
                        type="file"
                        data-testid="quote-attachment-file-input"
                        accept=".pdf,.txt,.md,.csv,.jpg,.jpeg,.png,.webp,application/pdf,text/plain,image/*"
                        disabled={isSubmitting || extractingAttachment}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          void handleAttachDocument(file);
                          e.target.value = "";
                        }}
                        className="hidden"
                      />
                      <button
                        type="button"
                        data-testid="quote-add-attachment-btn"
                        disabled={isSubmitting || extractingAttachment}
                        onClick={() => attachmentInputRef.current?.click()}
                        className="inline-flex min-h-[44px] max-h-[48px] items-center gap-1.5 rounded-xl border border-[#4B7094]/40 bg-[#E0F2FE] px-3 text-[11px] font-semibold text-[#0369A1] hover:bg-[#BAE6FD]/70 cursor-pointer disabled:opacity-50"
                      >
                        <Paperclip className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {extractingAttachment
                            ? "Extrayendo texto..."
                            : "Añadir documento / certificación"}
                        </span>
                      </button>
                      {DOCUMENT_SCANNER_UI_ENABLED &&
                        Capacitor.isNativePlatform() &&
                        runtime.documentScannerService && (
                        <button
                          type="button"
                          data-testid="quote-scan-attachment-btn"
                          disabled={isSubmitting || extractingAttachment}
                          onClick={() => void handleScanAttachment()}
                          className="inline-flex min-h-[44px] max-h-[48px] items-center gap-1.5 rounded-xl border border-[#EA580C]/40 bg-[#FFD6B0]/70 px-3 text-[11px] font-semibold text-[#4A2500] hover:bg-[#FFD6B0] cursor-pointer disabled:opacity-50"
                        >
                          <ScanLine className="h-3.5 w-3.5 shrink-0" />
                          <span>Escanear papel</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <ZoomableTextField
                  id="qb-notes"
                  as="textarea"
                  multiline
                  rows={3}
                  maxLength={TEXT_LIMITS.NOTES}
                  zoomLabel="Notas técnicas y certificaciones"
                  data-testid="quote-notes-input"
                  disabled={!canAct || isSubmitting}
                  value={draft.notes}
                  onValueChange={(next) => setDraft((p) => ({ ...p, notes: next }))}
                  placeholder="Ej: Certificado eléctrico (BRIE/CIE) no incluido. Desescombro y gestión de residuos incluidos..."
                  className="w-full rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] px-3 py-1.5 text-xs text-[#2C2621] placeholder:text-[#6B6860] disabled:bg-[#F5F1E6]"
                />

                {attachmentNotice && (
                  <div
                    role="status"
                    className="rounded-lg border border-[#BAE6FD] bg-[#E0F2FE]/60 px-2.5 py-1.5 text-[11px] text-[#0369A1]"
                  >
                    {attachmentNotice}
                  </div>
                )}

                {effectiveAttachments.length > 0 && (
                  <div className="space-y-1.5" data-testid="quote-attachments-list">
                    {effectiveAttachments.map((att, idx) => (
                      <div
                        key={`${att.name}_${idx}`}
                        className="flex items-start justify-between gap-2 rounded-lg border border-[#E5DFD2] bg-[#F5F1E6] px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-[#2C2621] truncate">
                            {att.name}
                          </div>
                          {att.extractedText && (
                            <div className="text-[10px] text-[#6B6860] line-clamp-2">
                              {att.extractedText}
                            </div>
                          )}
                        </div>
                        {canAct && (
                          <button
                            type="button"
                            aria-label={`Quitar anexo ${att.name}`}
                            disabled={isSubmitting}
                            onClick={() => handleRemoveAttachment(idx)}
                            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#9A2D08] hover:bg-[#FAD2D8]/50 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Métodos de pago y fraccionamiento (avanzado) */}
              <div className="rounded-xl border border-[#E5DFD2] bg-[#F5F1E6]/60 p-2.5">
                <button
                  type="button"
                  data-testid="quote-toggle-payment-validity-btn"
                  onClick={() => setShowPaymentOptions((v) => !v)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left text-[11px] font-bold text-[#2C2621] cursor-pointer"
                >
                  <span>
                    Métodos de pago y fraccionamiento automático
                    {effectivePaymentSchedule.length > 0
                      ? ` (${effectivePaymentSchedule.length} ${effectivePaymentSchedule.length === 1 ? "pago" : "pagos"})`
                      : ""}
                  </span>
                  <span className="font-semibold text-[#D04B00]">
                    {showPaymentOptions ? "Ocultar" : "Configurar"}
                  </span>
                </button>

                {showPaymentOptions && (
                  <div className="mt-2.5 pt-2.5 border-t border-[#E5DFD2]">
                    <QuotePaymentValidityEditor
                      validityDays={effectiveValidityDays}
                      onChangeValidityDays={(days) =>
                        setDraft((p) => ({ ...p, validity_days: days }))
                      }
                      paymentMethods={effectivePaymentMethods}
                      onChangePaymentMethods={(methods) =>
                        setDraft((p) => ({ ...p, payment_methods: methods }))
                      }
                      paymentSchedule={effectivePaymentSchedule}
                      onChangePaymentSchedule={(schedule) =>
                        setDraft((p) => ({ ...p, payment_schedule: schedule }))
                      }
                      emitterIban={effectiveIban}
                      totalCentsForPreview={totals.totalCents}
                      disabled={!canAct || isSubmitting}
                      testIdPrefix="qb-pv"
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Estructura y modalidad puntual de este presupuesto (plegado por defecto) */}
        {(() => {
          const materialCount = draft.lines.filter((l) => l.item_type === "material").length;
          const currentIncludeMaterials =
            !isLaborOnly &&
            ((includeMaterialsOverride ?? defaultSettings?.default_include_materials ?? true) ||
              materialCount > 0);
          return (
            <div
              data-testid="quote-structure-override-section"
              className="rounded-xl border border-[#E5DFD2] bg-[#FFFDF7] p-2.5"
            >
              <button
                type="button"
                data-testid="quote-toggle-structure-override-btn"
                aria-expanded={showStructureOverride}
                onClick={() => setShowStructureOverride((v) => !v)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#2C2621]">
                    Estructura y modalidad de este presupuesto
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#6B6860] truncate">
                    {getBillingModeBadgeLabel(billingMode, laborSubMode)}
                    {!isLaborOnly
                      ? currentIncludeMaterials
                        ? " · Con materiales"
                        : " · Sin materiales"
                      : ""}
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#D04B00]">
                  <span>{showStructureOverride ? "Ocultar" : "Cambiar"}</span>
                  {showStructureOverride ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </span>
              </button>

              {showStructureOverride && (
                <div className="mt-3 space-y-2.5 border-t border-[#E5DFD2] pt-3">
                  <p className="text-[11px] leading-snug text-[#6B6860]">
                    Los cambios aquí solo afectan a este presupuesto. Tu configuración habitual fija
                    se edita en Personalización.
                  </p>
                  <BillingModeSelector
                    compact
                    showLaborInputs={false}
                    value={billingConfig}
                    defaultHourlyRateCents={hourlyRateCents}
                    disabled={!canAct || isSubmitting}
                    onChange={(nextConfig) =>
                      setDraft((prev) => ({
                        ...prev,
                        modalidad_cobro: nextConfig.modalidad_cobro,
                        solo_mano_obra_submodo: nextConfig.solo_mano_obra_submodo,
                        tarifa_hora_cents: nextConfig.tarifa_hora_cents,
                      }))
                    }
                  />
                  {!isLaborOnly && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E5DFD2] bg-[#F5F1E6]/75 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-semibold text-[#2C2621]">
                          Mostrar bloque de Materiales en este presupuesto
                        </div>
                        {materialCount > 0 && (
                          <div className="text-[10px] text-[#6B6860]">
                            Quita las líneas de materiales para ocultar este bloque.
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={currentIncludeMaterials}
                        aria-label="Mostrar bloque de Materiales en este presupuesto"
                        data-testid="quote-override-include-materials-toggle"
                        disabled={!canAct || isSubmitting || materialCount > 0}
                        onClick={() => setIncludeMaterialsOverride(!currentIncludeMaterials)}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                          currentIncludeMaterials ? "bg-[#EA580C]" : "bg-[#E5DFD2]"
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-[#FFFDF7] shadow transition-transform ${
                            currentIncludeMaterials ? "translate-x-6" : "translate-x-1"
                          }`}
                        />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {validationError && (
          <div
            role="alert"
            className="rounded-xl border border-[#DC2626]/30 bg-[#FAD2D8] p-2.5 text-xs font-medium text-[#5A121C]"
          >
            {validationError}
          </div>
        )}

        {canAct && (
          <div
            data-testid="quote-builder-sticky-bar"
            className="sticky bottom-0 z-20 -mx-3.5 -mb-3.5 mt-4 flex items-center justify-between gap-2 rounded-b-2xl border-t border-[#E5DFD2] bg-[#FFFDF7]/95 px-3.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] shadow-[0_-4px_14px_rgba(44,38,33,0.08)] backdrop-blur-xs"
          >
            <div className="min-w-0">
              <div className="text-[10px] font-semibold leading-tight text-[#6B6860]">
                Total c/IVA ({draft.vat_rate} %)
              </div>
              <div
                data-testid="quote-total-display"
                className="truncate text-[16px] leading-tight font-extrabold font-mono-nums tabular-nums text-[#2C2621] highlighter-yellow"
              >
                {formatCentsEs(totals.totalCents)}
              </div>
            </div>
            <button
              type="button"
              data-testid="quote-approve-btn"
              disabled={isSubmitting}
              onClick={handleConfirm}
              className="inline-flex min-h-[46px] max-h-[48px] shrink-0 items-center justify-center rounded-xl bg-[#EA580C] hover:bg-[#D04B00] px-4 text-[13px] font-bold text-white shadow-xs whitespace-nowrap disabled:opacity-50 cursor-pointer transition-colors"
            >
              {isSubmitting ? "Guardando…" : "Guardar y crear PDF"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
