import { z } from "zod";
import { QuoteLineItemTypeSchema, SpecialistRouteSchema } from "../../core/contracts/schemas";
import { truncateText } from "../../core/contracts/textLimits";
import { sanitizeQuoteItemDescription } from "../../core/text/quoteDescriptionSanitizer";
import type {
  CatalogItemRow,
  InferenceEngine,
  MaterialRow,
  PendingDisambiguation,
  RagSnippet,
  SpecialistRoute,
} from "../../core/contracts/types";
import type { LocalInferenceAdapter } from "../ports";
import { classifyQuoteLineItemType, DeterministicSpanishParser } from "./deterministicSpanishParser";

const LlmQuoteLineSchema = z.object({
  description: z.string().min(1),
  quantity_thousandths: z.number().int().positive().optional(),
  unit: z.string().min(1).max(24).optional(),
  explicit_price_cents: z.number().int().nonnegative().nullable().optional(),
  unit_price_cents: z.number().int().nonnegative().nullable().optional(),
  item_type: QuoteLineItemTypeSchema.optional(),
  show_units: z.boolean().optional(),
});

const LlmClassificationOutputSchema = z.object({
  intent: SpecialistRouteSchema,
  confidence: z.number().min(0).max(1),
  entities: z.record(z.string(), z.unknown()).default({}),
});

export type LlmRunner = (prompt: string) => Promise<string>;

const LLM_TIMEOUT_MS = 3000;

export class LocalInferenceAdapterImpl implements LocalInferenceAdapter {
  private readonly parser = new DeterministicSpanishParser();
  private llmRunner?: LlmRunner;

  constructor(llmRunner?: LlmRunner) {
    this.llmRunner = llmRunner;
  }

  setLlmRunner(runner?: LlmRunner): void {
    this.llmRunner = runner;
  }

  hasLlmRunner(): boolean {
    return typeof this.llmRunner === "function";
  }

  async classifyAndExtract(params: {
    text: string;
    activeJobId: string | null;
    activeQuoteId: string | null;
    pendingDisambiguation: PendingDisambiguation | null;
    catalogCandidates: RagSnippet[];
    activeCatalogItems?: CatalogItemRow[];
    activeMaterials?: MaterialRow[];
  }): Promise<{
    intent: SpecialistRoute;
    confidence: number;
    engine_used: InferenceEngine;
    entities: Record<string, unknown>;
  }> {
    const det = this.parser.parse(params.text);

    if (det.confidence >= 0.7 || !this.llmRunner) {
      return {
        intent: det.intent,
        confidence: det.confidence,
        engine_used: "deterministic_rule_engine",
        entities: det.entities,
      };
    }

    const catalogLines = (params.activeCatalogItems ?? [])
      .slice(0, 30)
      .map(
        (c) =>
          `- ${c.description} | cat:${c.category} | ${(c.unit_price_cents / 100).toFixed(2)}€/${c.unit} | show_units_default:${Number(c.show_units_default ?? 1) !== 0}`
      );
    const materialLines = (params.activeMaterials ?? [])
      .slice(0, 40)
      .map(
        (m) =>
          `- ${m.name} | cat:${m.category} | ${m.unit_price.toFixed(2)}€/${m.unit_label} | show_units_default:${Number(m.show_units_default ?? 1) !== 0}`
      );

    const prompt = [
      "Eres un clasificador estricto de intenciones para Gestor Autónomo.",
      "Responde únicamente JSON válido con { intent, confidence, entities }.",
      "Intents válidos: quote_specialist, ocr_ticket_specialist, fiscal_piggybank_specialist, lifecycle_billing_specialist, site_log_specialist, schedule_specialist, assistant_qa_node, clarification_node.",
      "Para quote_specialist, cada elemento de entities.quote_lines[] debe tener: { description: string, quantity_thousandths?: number, unit?: string, explicit_price_cents?: number | null, item_type: 'service' | 'material', show_units: boolean }.",
      "Reglas para quote_lines[]:",
      "1) En quote_lines[].description incluye ÚNICAMENTE el concepto limpio de la tarea o partida; NUNCA incluyas precios, importes ni símbolos € o EUR.",
      "2) Clasifica mano de obra, instalaciones, sustituciones o reparaciones como item_type='service', y suministros, piezas, materiales o equipos como item_type='material'.",
      "3) Respeta show_units_default cuando hagas match con una partida del Tarifario o un Material activo del usuario.",
      "4) Usa show_units=false (con quantity_thousandths=1000) cuando el usuario dicte trabajos o equipos únicos a precio cerrado sin especificar cantidad (ej. 'cambio de caldera 1.800 €').",
      catalogLines.length > 0 ? `Tarifario activo del usuario:\n${catalogLines.join("\n")}` : "",
      materialLines.length > 0 ? `Materiales activos del usuario:\n${materialLines.join("\n")}` : "",
      `active_job_id=${params.activeJobId ?? "null"} active_quote_id=${params.activeQuoteId ?? "null"}`,
      `Texto usuario: ${JSON.stringify(truncateText(params.text, 2500))}`,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const runner = this.llmRunner;
      const rawResponse = await Promise.race<string>([
        runner(prompt),
        new Promise<string>((_, reject) =>
          setTimeout(() => reject(new Error("LLM_TIMEOUT")), LLM_TIMEOUT_MS)
        ),
      ]);
      const jsonMatch = /\{[\s\S]*\}/.exec(rawResponse);
      const parsed = LlmClassificationOutputSchema.parse(
        JSON.parse(jsonMatch ? jsonMatch[0] : rawResponse)
      );
      const mergedEntities: Record<string, unknown> = {
        ...det.entities,
        ...parsed.entities,
      };
      if (Array.isArray(mergedEntities.quote_lines)) {
        mergedEntities.quote_lines = mergedEntities.quote_lines.map((line) => {
          if (!line || typeof line !== "object") return line;
          const record = line as Record<string, unknown>;
          const validated = LlmQuoteLineSchema.safeParse(record);
          const rawDesc =
            typeof record.description === "string"
              ? record.description
              : validated.success
                ? validated.data.description
                : "";
          if (!rawDesc) return line;

          const knownPricesCents: number[] = [];
          const explicitPrice =
            typeof record.explicit_price_cents === "number" &&
            Number.isFinite(record.explicit_price_cents)
              ? Math.round(record.explicit_price_cents)
              : typeof record.unit_price_cents === "number" &&
                  Number.isFinite(record.unit_price_cents)
                ? Math.round(record.unit_price_cents)
                : null;
          if (explicitPrice !== null) {
            knownPricesCents.push(explicitPrice);
          }

          const cleanDescription = sanitizeQuoteItemDescription(
            rawDesc,
            knownPricesCents.length > 0 ? { knownPricesCents } : undefined
          );
          const itemType =
            validated.success && validated.data.item_type
              ? validated.data.item_type
              : classifyQuoteLineItemType(cleanDescription);
          const showUnits =
            validated.success && validated.data.show_units !== undefined
              ? validated.data.show_units
              : true;
          const rawQty =
            validated.success && validated.data.quantity_thousandths
              ? validated.data.quantity_thousandths
              : 1000;

          return {
            ...record,
            description: cleanDescription,
            item_type: itemType,
            show_units: showUnits,
            quantity_thousandths: showUnits ? rawQty : 1000,
            unit: validated.success && validated.data.unit ? validated.data.unit : "ud",
            explicit_price_cents: explicitPrice,
          };
        });
      }
      return {
        intent: parsed.intent,
        confidence: parsed.confidence,
        engine_used: "mediapipe_local_llm",
        entities: mergedEntities,
      };
    } catch {
      return {
        intent: det.intent,
        confidence: det.confidence,
        engine_used: "mediapipe_fallback_deterministic",
        entities: det.entities,
      };
    }
  }

  async generateConversationalReply(params: {
    text: string;
    recentMessages?: Array<{ role: "user" | "assistant"; content: string }>;
    activeJobTitle?: string | null;
  }): Promise<{ reply: string; engine_used: InferenceEngine } | null> {
    if (!this.llmRunner || !params.text.trim()) {
      return null;
    }

    const historyLines = (params.recentMessages ?? [])
      .slice(-4)
      .map((m) => `${m.role === "user" ? "Usuario" : "Asistente"}: ${truncateText(m.content, 600)}`)
      .join("\n");

    const prompt = [
      "Eres el asistente de Gestor Autónomo para autónomos de reformas y oficios en España.",
      "Capacidades reales de la app: 1) Presupuestos con PDF y envío por WhatsApp, 2) Registro de tickets y gastos (cámara OCR o dictado), 3) Hucha Fiscal (IVA/IRPF trimestral), 4) Alta y gestión de clientes, 5) Agenda y partes de jornada, 6) Diario de obra con fotos selladas y emisión de facturas.",
      "Responde en español, de forma breve, clara y práctica (máximo 3 frases).",
      "Si el usuario no dio suficientes datos para crear un presupuesto, ticket o cliente, pídele exactamente los datos que faltan con un ejemplo corto.",
      "No inventes importes, facturas, precios ni datos que no estén en el contexto.",
      params.activeJobTitle ? `Obra activa: ${truncateText(params.activeJobTitle, 200)}` : "",
      historyLines ? `Historial reciente:\n${historyLines}` : "",
      `Mensaje del usuario: ${truncateText(params.text, 2500)}`,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const runner = this.llmRunner;
      const rawReply = await Promise.race<string>([
        runner(prompt),
        new Promise<string>((_, reject) =>
          setTimeout(() => reject(new Error("LLM_TIMEOUT")), LLM_TIMEOUT_MS)
        ),
      ]);
      const cleaned = rawReply.trim();
      if (!cleaned) return null;
      return {
        reply: cleaned,
        engine_used: "mediapipe_local_llm",
      };
    } catch {
      return null;
    }
  }

  async extractFormPatch<T>(params: {
    formKind: string;
    currentSnapshot: Record<string, unknown>;
    transcript: string;
    fieldSpec: string;
    schema: z.ZodType<T>;
  }): Promise<{ patch: T; engine_used: InferenceEngine } | null> {
    if (!this.llmRunner || !params.transcript.trim()) {
      return null;
    }

    const prompt = [
      `Eres un extractor estricto JSON para el formulario "${params.formKind}" de Gestor Autónomo.`,
      "Devuelve ÚNICAMENTE un objeto JSON válido con solo los campos que el usuario menciona o modifica en su dictado.",
      "No incluyas campos no mencionados ni inventes valores.",
      `Campos permitidos: ${params.fieldSpec}`,
      `Estado actual: ${truncateText(JSON.stringify(params.currentSnapshot), 1500)}`,
      `Dictado del usuario: ${JSON.stringify(truncateText(params.transcript.trim(), 2500))}`,
    ].join("\n");

    try {
      const runner = this.llmRunner;
      const rawResponse = await Promise.race<string>([
        runner(prompt),
        new Promise<string>((_, reject) =>
          setTimeout(() => reject(new Error("LLM_TIMEOUT")), LLM_TIMEOUT_MS)
        ),
      ]);
      const jsonMatch = /\{[\s\S]*\}/.exec(rawResponse);
      if (!jsonMatch) return null;
      const parsed = params.schema.safeParse(JSON.parse(jsonMatch[0]));
      if (!parsed.success) return null;
      return {
        patch: parsed.data,
        engine_used: "mediapipe_local_llm",
      };
    } catch {
      return null;
    }
  }

  async runStructuredJsonPrompt<T>(params: {
    prompt: string;
    schema: z.ZodType<T>;
    timeoutMs?: number;
  }): Promise<{ data: T; engine_used: InferenceEngine } | null> {
    if (!this.llmRunner) {
      return null;
    }

    const timeout = params.timeoutMs ?? 10_000;
    try {
      const runner = this.llmRunner;
      const rawResponse = await Promise.race<string>([
        runner(params.prompt),
        new Promise<string>((_, reject) =>
          setTimeout(() => reject(new Error("LLM_TIMEOUT")), timeout)
        ),
      ]);
      const jsonMatch = /\{[\s\S]*\}/.exec(rawResponse);
      if (!jsonMatch) return null;
      const parsed = params.schema.safeParse(JSON.parse(jsonMatch[0]));
      if (!parsed.success) return null;
      return {
        data: parsed.data,
        engine_used: "mediapipe_local_llm",
      };
    } catch {
      return null;
    }
  }
}
