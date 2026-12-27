import type {
  DocumentCategory,
  DocumentoWithRelations,
  EstadoActa,
  ExpenseTicketRow,
  InvoiceRow,
  InvoiceStatus,
  QuoteStatus,
  SqliteExecutor,
} from "../../core/contracts/types";
import { ActasRepository, type ActaWithContextSummary } from "../../core/db/repositories/actasRepo";
import {
  DocumentosRepository,
  type DocumentSortOrder,
} from "../../core/db/repositories/documentosRepo";
import { InvoicesRepository } from "../../core/db/repositories/invoicesRepo";
import { QuotesRepository, type QuoteWithJobSummary } from "../../core/db/repositories/quotesRepo";

export type UnifiedDocumentSource = "generated" | "archived";
export type UnifiedSourceFilter = "all" | "generated" | "archived";

export interface InvoiceWithJobSummary extends InvoiceRow {
  job_code: string | null;
  job_title: string | null;
}

export interface TicketWithJobSummary extends ExpenseTicketRow {
  job_code: string | null;
  job_title: string | null;
}

interface UnifiedDocumentBase {
  id: string;
  categoria: DocumentCategory;
  source: UnifiedDocumentSource;
  sortTimeMs: number;
  dateIso: string;
  title: string;
}

export type UnifiedDocumentItem =
  | (UnifiedDocumentBase & {
      kind: "archived";
      source: "archived";
      doc: DocumentoWithRelations;
    })
  | (UnifiedDocumentBase & {
      kind: "quote";
      source: "generated";
      quote: QuoteWithJobSummary;
    })
  | (UnifiedDocumentBase & {
      kind: "invoice";
      source: "generated";
      invoice: InvoiceWithJobSummary;
    })
  | (UnifiedDocumentBase & {
      kind: "acta";
      source: "generated";
      acta: ActaWithContextSummary;
    })
  | (UnifiedDocumentBase & {
      kind: "ticket";
      source: "generated";
      ticket: TicketWithJobSummary;
    });

export interface ListUnifiedByCategoryOptions {
  search?: string;
  sort?: DocumentSortOrder;
  sourceFilter?: UnifiedSourceFilter;
  quoteStatus?: "" | QuoteStatus;
  invoiceStatus?: "" | InvoiceStatus;
  actaStatus?: "" | EstadoActa;
}

export interface ListUnifiedByCategoryResult {
  items: UnifiedDocumentItem[];
  totalGenerated: number;
  totalArchived: number;
  totalAll: number;
}

const GENERATED_CATEGORIES: ReadonlySet<DocumentCategory> = new Set<DocumentCategory>([
  "presupuestos",
  "facturas",
  "actas_tecnicas",
  "tickets",
]);

const CATEGORY_SEARCH_ALIASES: Record<DocumentCategory, string[]> = {
  facturas: ["facturas", "factura"],
  presupuestos: ["presupuestos", "presupuesto"],
  albaranes: ["albaranes", "albaran"],
  actas_tecnicas: ["actas_tecnicas", "actas tecnicas", "acta tecnica", "actas", "acta"],
  tickets: ["tickets", "ticket", "tickets y gastos", "gastos", "gasto"],
  otros: ["otros", "otro", "documento"],
};

export function categorySupportsGenerated(categoria: DocumentCategory): boolean {
  return GENERATED_CATEGORIES.has(categoria);
}

function normalizeSearchText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function parseIsoToMs(isoOrTimestamp: string | null | undefined, fallbackIso?: string): number {
  if (isoOrTimestamp) {
    const parsed = Date.parse(isoOrTimestamp);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (fallbackIso) {
    const parsedFallback = Date.parse(fallbackIso);
    if (Number.isFinite(parsedFallback)) return parsedFallback;
  }
  return 0;
}

function formatMsToDateIso(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const d = new Date(ms);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toArchivedItem(doc: DocumentoWithRelations): UnifiedDocumentItem {
  return {
    id: `archived:${doc.id}`,
    kind: "archived",
    categoria: doc.categoria,
    source: "archived",
    sortTimeMs: parseIsoToMs(doc.created_at, doc.fecha_documento),
    dateIso: doc.fecha_documento,
    title: doc.titulo,
    doc,
  };
}

function toQuoteItem(quote: QuoteWithJobSummary): UnifiedDocumentItem {
  const sortTimeMs = Math.max(quote.updated_at_ms || 0, quote.created_at_ms || 0);
  return {
    id: `quote:${quote.id}`,
    kind: "quote",
    categoria: "presupuestos",
    source: "generated",
    sortTimeMs,
    dateIso: formatMsToDateIso(quote.created_at_ms),
    title: `${quote.quote_code} ${quote.job_title}`.trim(),
    quote,
  };
}

function toInvoiceItem(invoice: InvoiceWithJobSummary): UnifiedDocumentItem {
  const sortTimeMs = Math.max(invoice.updated_at_ms || 0, invoice.created_at_ms || 0);
  return {
    id: `invoice:${invoice.id}`,
    kind: "invoice",
    categoria: "facturas",
    source: "generated",
    sortTimeMs,
    dateIso: invoice.issued_at_iso,
    title: `${invoice.invoice_number} ${invoice.client_name_snapshot}`.trim(),
    invoice,
  };
}

function toActaItem(acta: ActaWithContextSummary): UnifiedDocumentItem {
  const sortTimeMs = Math.max(acta.updated_at_ms || 0, acta.created_at_ms || 0);
  return {
    id: `acta:${acta.id}`,
    kind: "acta",
    categoria: "actas_tecnicas",
    source: "generated",
    sortTimeMs,
    dateIso: acta.fecha_emision_iso,
    title: `${acta.codigo_acta} ${acta.client_name || acta.job_title || ""}`.trim(),
    acta,
  };
}

function toTicketItem(ticket: TicketWithJobSummary): UnifiedDocumentItem {
  const sortTimeMs = Math.max(ticket.updated_at_ms || 0, ticket.created_at_ms || 0);
  return {
    id: `ticket:${ticket.id}`,
    kind: "ticket",
    categoria: "tickets",
    source: "generated",
    sortTimeMs,
    dateIso: ticket.issue_date_iso,
    title: ticket.supplier_name,
    ticket,
  };
}

function buildSearchHaystack(item: UnifiedDocumentItem): string {
  const aliases = CATEGORY_SEARCH_ALIASES[item.categoria] ?? [item.categoria];
  switch (item.kind) {
    case "archived": {
      const d = item.doc;
      return normalizeSearchText(
        [
          d.titulo,
          d.categoria,
          ...aliases,
          d.fecha_documento,
          d.notas ?? "",
          d.cliente_name ?? "",
          d.obra_code ?? "",
          d.obra_title ?? "",
          "subido",
          "escaneado",
          "archivado",
        ].join(" ")
      );
    }
    case "quote": {
      const q = item.quote;
      return normalizeSearchText(
        [
          q.quote_code,
          q.status,
          q.client_name_snapshot,
          q.job_code,
          q.job_title,
          q.general_description ?? "",
          q.notes,
          item.dateIso,
          ...aliases,
          "generado",
        ].join(" ")
      );
    }
    case "invoice": {
      const inv = item.invoice;
      const statusLabel =
        inv.status === "pagado"
          ? "cobrada pagada"
          : inv.status === "vencido"
            ? "vencida"
            : "pendiente";
      return normalizeSearchText(
        [
          inv.invoice_number,
          inv.status,
          statusLabel,
          inv.kind,
          inv.client_name_snapshot,
          inv.client_nif_snapshot,
          inv.job_code ?? "",
          inv.job_title ?? "",
          inv.issued_at_iso,
          inv.quarter,
          inv.notes,
          ...aliases,
          "generado",
        ].join(" ")
      );
    }
    case "acta": {
      const a = item.acta;
      return normalizeSearchText(
        [
          a.codigo_acta,
          a.especialidad,
          a.estado,
          a.fecha_emision_iso,
          a.job_code ?? "",
          a.job_title ?? "",
          a.client_name ?? "",
          ...aliases,
          "generado",
        ].join(" ")
      );
    }
    case "ticket": {
      const t = item.ticket;
      return normalizeSearchText(
        [
          t.supplier_name,
          t.supplier_nif,
          t.category,
          t.issue_date_iso,
          t.quarter,
          t.job_code ?? "",
          t.job_title ?? "",
          t.capture_source === "manual" ? "manual" : "ocr",
          ...aliases,
          "generado",
        ].join(" ")
      );
    }
  }
}

function matchesTokens(item: UnifiedDocumentItem, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const haystack = buildSearchHaystack(item);
  return tokens.every((tok) => haystack.includes(tok));
}

function sortUnifiedItems(items: UnifiedDocumentItem[], sort: DocumentSortOrder): UnifiedDocumentItem[] {
  const copy = [...items];
  if (sort === "oldest") {
    copy.sort((a, b) => a.sortTimeMs - b.sortTimeMs || a.dateIso.localeCompare(b.dateIso));
  } else if (sort === "title") {
    copy.sort(
      (a, b) =>
        a.title.localeCompare(b.title, "es", { sensitivity: "base" }) ||
        b.sortTimeMs - a.sortTimeMs
    );
  } else {
    copy.sort((a, b) => b.sortTimeMs - a.sortTimeMs || b.dateIso.localeCompare(a.dateIso));
  }
  return copy;
}

export class UnifiedDocumentsService {
  private readonly docsRepo: DocumentosRepository;
  private readonly quotesRepo: QuotesRepository;
  private readonly invoicesRepo: InvoicesRepository;
  private readonly actasRepo: ActasRepository;

  constructor(private readonly executor: SqliteExecutor) {
    this.docsRepo = new DocumentosRepository(executor);
    this.quotesRepo = new QuotesRepository(executor);
    this.invoicesRepo = new InvoicesRepository(executor);
    this.actasRepo = new ActasRepository(executor);
  }

  private async listAllInvoicesWithJob(): Promise<InvoiceWithJobSummary[]> {
    await this.invoicesRepo.syncOverdueOnRead();
    return this.executor.query<InvoiceWithJobSummary & Record<string, unknown>>(
      `SELECT i.*, j.job_code AS job_code, j.title AS job_title
       FROM invoices i
       LEFT JOIN jobs j ON j.id = i.job_id
       ORDER BY i.issued_at_iso DESC, i.created_at_ms DESC`
    );
  }

  private async listAllTicketsWithJob(): Promise<TicketWithJobSummary[]> {
    return this.executor.query<TicketWithJobSummary & Record<string, unknown>>(
      `SELECT t.*, j.job_code AS job_code, j.title AS job_title
       FROM expense_tickets t
       LEFT JOIN jobs j ON j.id = t.job_id
       ORDER BY t.issue_date_iso DESC, t.created_at_ms DESC`
    );
  }

  private async listAllGeneratedForCategory(
    categoria: DocumentCategory
  ): Promise<UnifiedDocumentItem[]> {
    switch (categoria) {
      case "presupuestos": {
        const res = await this.quotesRepo.listPaginated({ limit: 500, offset: 0 });
        return res.items.map(toQuoteItem);
      }
      case "facturas": {
        const invoices = await this.listAllInvoicesWithJob();
        return invoices.map(toInvoiceItem);
      }
      case "actas_tecnicas": {
        const res = await this.actasRepo.listPaginated({ limit: 500, offset: 0 });
        return res.items.map(toActaItem);
      }
      case "tickets": {
        const tickets = await this.listAllTicketsWithJob();
        return tickets.map(toTicketItem);
      }
      case "albaranes":
      case "otros":
        return [];
    }
  }

  async getUnifiedCountsByCategory(): Promise<Record<DocumentCategory, number>> {
    const [archivedCounts, quotesRows, invoicesRows, actasRows, ticketsRows] = await Promise.all([
      this.docsRepo.getCountsByCategory(),
      this.executor.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM quotes`),
      this.executor.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM invoices`),
      this.executor.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM actas_puesta_en_marcha`),
      this.executor.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM expense_tickets`),
    ]);

    return {
      facturas: (archivedCounts.facturas ?? 0) + Number(invoicesRows[0]?.cnt ?? 0),
      presupuestos: (archivedCounts.presupuestos ?? 0) + Number(quotesRows[0]?.cnt ?? 0),
      albaranes: archivedCounts.albaranes ?? 0,
      actas_tecnicas: (archivedCounts.actas_tecnicas ?? 0) + Number(actasRows[0]?.cnt ?? 0),
      tickets: (archivedCounts.tickets ?? 0) + Number(ticketsRows[0]?.cnt ?? 0),
      otros: archivedCounts.otros ?? 0,
    };
  }

  async getUnifiedTotalCount(): Promise<number> {
    const counts = await this.getUnifiedCountsByCategory();
    return Object.values(counts).reduce((sum, n) => sum + n, 0);
  }

  async listUnifiedRecent(limit = 5): Promise<UnifiedDocumentItem[]> {
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    const [archived, quotesRes, invoices, actasRes, tickets] = await Promise.all([
      this.docsRepo.listRecent(safeLimit),
      this.quotesRepo.listPaginated({ limit: safeLimit, offset: 0 }),
      this.listAllInvoicesWithJob(),
      this.actasRepo.listPaginated({ limit: safeLimit, offset: 0 }),
      this.listAllTicketsWithJob(),
    ]);

    const combined: UnifiedDocumentItem[] = [
      ...archived.map(toArchivedItem),
      ...quotesRes.items.map(toQuoteItem),
      ...invoices.map(toInvoiceItem),
      ...actasRes.items.map(toActaItem),
      ...tickets.map(toTicketItem),
    ];

    return sortUnifiedItems(combined, "newest").slice(0, safeLimit);
  }

  async searchUnifiedAll(query: string): Promise<UnifiedDocumentItem[]> {
    const tokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
    const [archived, quotesRes, invoices, actasRes, tickets] = await Promise.all([
      this.docsRepo.searchAll(""),
      this.quotesRepo.listPaginated({ limit: 500, offset: 0 }),
      this.listAllInvoicesWithJob(),
      this.actasRepo.listPaginated({ limit: 500, offset: 0 }),
      this.listAllTicketsWithJob(),
    ]);

    const combined: UnifiedDocumentItem[] = [
      ...archived.map(toArchivedItem),
      ...quotesRes.items.map(toQuoteItem),
      ...invoices.map(toInvoiceItem),
      ...actasRes.items.map(toActaItem),
      ...tickets.map(toTicketItem),
    ];

    const filtered =
      tokens.length === 0 ? combined : combined.filter((item) => matchesTokens(item, tokens));
    return sortUnifiedItems(filtered, "newest");
  }

  async listUnifiedByCategory(
    categoria: DocumentCategory,
    opts?: ListUnifiedByCategoryOptions
  ): Promise<ListUnifiedByCategoryResult> {
    const sort = opts?.sort ?? "newest";
    const sourceFilter = opts?.sourceFilter ?? "all";
    const tokens = normalizeSearchText(opts?.search ?? "")
      .split(/\s+/)
      .filter(Boolean);

    const [archivedRaw, generatedRaw] = await Promise.all([
      this.docsRepo.listByCategory(categoria, { sort }),
      this.listAllGeneratedForCategory(categoria),
    ]);

    const archivedAll = archivedRaw.map(toArchivedItem);
    const totalArchived = archivedAll.length;
    const totalGenerated = generatedRaw.length;
    const totalAll = totalArchived + totalGenerated;

    const hasGeneratedStatusFilter =
      (categoria === "presupuestos" && Boolean(opts?.quoteStatus)) ||
      (categoria === "facturas" && Boolean(opts?.invoiceStatus)) ||
      (categoria === "actas_tecnicas" && Boolean(opts?.actaStatus));

    let generatedFiltered = generatedRaw;
    if (categoria === "presupuestos" && opts?.quoteStatus) {
      generatedFiltered = generatedFiltered.filter(
        (item) => item.kind === "quote" && item.quote.status === opts.quoteStatus
      );
    } else if (categoria === "facturas" && opts?.invoiceStatus) {
      generatedFiltered = generatedFiltered.filter(
        (item) => item.kind === "invoice" && item.invoice.status === opts.invoiceStatus
      );
    } else if (categoria === "actas_tecnicas" && opts?.actaStatus) {
      generatedFiltered = generatedFiltered.filter(
        (item) => item.kind === "acta" && item.acta.estado === opts.actaStatus
      );
    }

    let pool: UnifiedDocumentItem[];
    if (sourceFilter === "generated") {
      pool = generatedFiltered;
    } else if (sourceFilter === "archived") {
      pool = archivedAll;
    } else if (hasGeneratedStatusFilter) {
      pool = generatedFiltered;
    } else {
      pool = [...generatedFiltered, ...archivedAll];
    }

    const searched =
      tokens.length === 0 ? pool : pool.filter((item) => matchesTokens(item, tokens));

    return {
      items: sortUnifiedItems(searched, sort),
      totalGenerated,
      totalArchived,
      totalAll,
    };
  }
}
