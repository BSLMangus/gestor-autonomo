import { DocumentCategorySchema, DocumentoRowSchema } from "../../contracts/schemas";
import type {
  DocumentCategory,
  DocumentoRow,
  DocumentoWithRelations,
  SqliteExecutor,
} from "../../contracts/types";

const CATEGORY_SEARCH_ALIASES: Record<DocumentCategory, string[]> = {
  facturas: ["facturas", "factura"],
  presupuestos: ["presupuestos", "presupuesto"],
  albaranes: ["albaranes", "albaran"],
  actas_tecnicas: ["actas_tecnicas", "actas tecnicas", "acta tecnica", "actas", "acta"],
  tickets: ["tickets", "ticket", "tickets y gastos", "gastos", "gasto"],
  otros: ["otros", "otro", "documento"],
};

function normalizeSearchText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function mapRow(row: Record<string, unknown>): DocumentoWithRelations {
  return {
    id: String(row.id),
    titulo: String(row.titulo),
    categoria: DocumentCategorySchema.parse(row.categoria),
    file_path: String(row.file_path),
    pages_json: row.pages_json === null || row.pages_json === undefined ? null : String(row.pages_json),
    mime_type: String(row.mime_type),
    thumbnail_path:
      row.thumbnail_path === null || row.thumbnail_path === undefined
        ? null
        : String(row.thumbnail_path),
    cliente_id:
      row.cliente_id === null || row.cliente_id === undefined ? null : String(row.cliente_id),
    obra_id: row.obra_id === null || row.obra_id === undefined ? null : String(row.obra_id),
    fecha_documento: String(row.fecha_documento),
    notas: row.notas === null || row.notas === undefined ? null : String(row.notas),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    cliente_name:
      row.cliente_name === null || row.cliente_name === undefined
        ? null
        : String(row.cliente_name),
    obra_code:
      row.obra_code === null || row.obra_code === undefined ? null : String(row.obra_code),
    obra_title:
      row.obra_title === null || row.obra_title === undefined ? null : String(row.obra_title),
  };
}

function matchesSearchTokens(doc: DocumentoWithRelations, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const aliases = CATEGORY_SEARCH_ALIASES[doc.categoria] ?? [doc.categoria];
  const haystack = normalizeSearchText(
    [
      doc.titulo,
      doc.categoria,
      ...aliases,
      doc.fecha_documento,
      doc.notas ?? "",
      doc.cliente_name ?? "",
      doc.obra_code ?? "",
      doc.obra_title ?? "",
    ].join(" ")
  );
  return tokens.every((tok) => haystack.includes(tok));
}

const BASE_SELECT = `
  SELECT
    d.*,
    c.name AS cliente_name,
    j.job_code AS obra_code,
    j.title AS obra_title
  FROM documentos d
  LEFT JOIN clients c ON c.id = d.cliente_id
  LEFT JOIN jobs j ON j.id = d.obra_id
`;

export type DocumentSortOrder = "newest" | "oldest" | "title";

export class DocumentosRepository {
  constructor(private readonly executor: SqliteExecutor) {}

  async create(input: DocumentoRow): Promise<DocumentoRow> {
    const validated = DocumentoRowSchema.parse(input);
    await this.executor.run(
      `INSERT INTO documentos (
        id, titulo, categoria, file_path, pages_json, mime_type, thumbnail_path,
        cliente_id, obra_id, fecha_documento, notas, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        validated.id,
        validated.titulo,
        validated.categoria,
        validated.file_path,
        validated.pages_json,
        validated.mime_type,
        validated.thumbnail_path,
        validated.cliente_id,
        validated.obra_id,
        validated.fecha_documento,
        validated.notas,
        validated.created_at,
        validated.updated_at,
      ]
    );
    return validated;
  }

  async getById(id: string): Promise<DocumentoWithRelations | null> {
    const rows = await this.executor.query<Record<string, unknown>>(
      `${BASE_SELECT} WHERE d.id = ? LIMIT 1`,
      [id]
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }

  async listByCategory(
    categoria: DocumentCategory,
    opts?: { search?: string; sort?: DocumentSortOrder }
  ): Promise<DocumentoWithRelations[]> {
    const sort = opts?.sort ?? "newest";
    const orderSql =
      sort === "oldest"
        ? "ORDER BY d.created_at ASC, d.fecha_documento ASC"
        : sort === "title"
          ? "ORDER BY LOWER(d.titulo) ASC, d.created_at DESC"
          : "ORDER BY d.created_at DESC, d.fecha_documento DESC";

    const rows = await this.executor.query<Record<string, unknown>>(
      `${BASE_SELECT} WHERE d.categoria = ? ${orderSql}`,
      [categoria]
    );
    const mapped = rows.map(mapRow);
    const tokens = normalizeSearchText(opts?.search ?? "")
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length === 0) return mapped;
    return mapped.filter((doc) => matchesSearchTokens(doc, tokens));
  }

  async listRecent(limit = 5): Promise<DocumentoWithRelations[]> {
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    const rows = await this.executor.query<Record<string, unknown>>(
      `${BASE_SELECT} ORDER BY d.created_at DESC LIMIT ?`,
      [safeLimit]
    );
    return rows.map(mapRow);
  }

  async searchAll(query: string): Promise<DocumentoWithRelations[]> {
    const tokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
    const rows = await this.executor.query<Record<string, unknown>>(
      `${BASE_SELECT} ORDER BY d.created_at DESC`
    );
    const mapped = rows.map(mapRow);
    if (tokens.length === 0) return mapped;
    return mapped.filter((doc) => matchesSearchTokens(doc, tokens));
  }

  async getCountsByCategory(): Promise<Record<DocumentCategory, number>> {
    const counts: Record<DocumentCategory, number> = {
      facturas: 0,
      presupuestos: 0,
      albaranes: 0,
      actas_tecnicas: 0,
      tickets: 0,
      otros: 0,
    };
    const rows = await this.executor.query<{ categoria: string; cnt: number }>(
      `SELECT categoria, COUNT(*) AS cnt FROM documentos GROUP BY categoria`
    );
    for (const r of rows) {
      const parsed = DocumentCategorySchema.safeParse(r.categoria);
      if (parsed.success) {
        counts[parsed.data] = Number(r.cnt ?? 0);
      }
    }
    return counts;
  }

  async getTotalCount(): Promise<number> {
    const rows = await this.executor.query<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM documentos`
    );
    return Number(rows[0]?.cnt ?? 0);
  }

  async update(
    id: string,
    patch: {
      titulo?: string;
      categoria?: DocumentCategory;
      file_path?: string;
      pages_json?: string | null;
      thumbnail_path?: string | null;
      cliente_id?: string | null;
      obra_id?: string | null;
      fecha_documento?: string;
      notas?: string | null;
      updated_at: string;
    }
  ): Promise<DocumentoWithRelations> {
    const existing = await this.getById(id);
    if (!existing) {
      throw new Error(`SQLITE_QUERY_ERROR: Documento '${id}' no encontrado`);
    }

    const next: DocumentoRow = DocumentoRowSchema.parse({
      id: existing.id,
      titulo: patch.titulo !== undefined ? patch.titulo : existing.titulo,
      categoria: patch.categoria !== undefined ? patch.categoria : existing.categoria,
      file_path: patch.file_path !== undefined ? patch.file_path : existing.file_path,
      pages_json: patch.pages_json !== undefined ? patch.pages_json : existing.pages_json,
      mime_type: existing.mime_type,
      thumbnail_path:
        patch.thumbnail_path !== undefined ? patch.thumbnail_path : existing.thumbnail_path,
      cliente_id: patch.cliente_id !== undefined ? patch.cliente_id : existing.cliente_id,
      obra_id: patch.obra_id !== undefined ? patch.obra_id : existing.obra_id,
      fecha_documento:
        patch.fecha_documento !== undefined ? patch.fecha_documento : existing.fecha_documento,
      notas: patch.notas !== undefined ? patch.notas : existing.notas,
      created_at: existing.created_at,
      updated_at: patch.updated_at,
    });

    await this.executor.run(
      `UPDATE documentos
       SET titulo = ?,
           categoria = ?,
           file_path = ?,
           pages_json = ?,
           thumbnail_path = ?,
           cliente_id = ?,
           obra_id = ?,
           fecha_documento = ?,
           notas = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        next.titulo,
        next.categoria,
        next.file_path,
        next.pages_json,
        next.thumbnail_path,
        next.cliente_id,
        next.obra_id,
        next.fecha_documento,
        next.notas,
        next.updated_at,
        id,
      ]
    );

    const updated = await this.getById(id);
    if (!updated) {
      throw new Error(`SQLITE_QUERY_ERROR: Documento '${id}' no encontrado tras actualizar`);
    }
    return updated;
  }

  async deleteById(id: string): Promise<void> {
    await this.executor.run(`DELETE FROM documentos WHERE id = ?`, [id]);
  }
}
