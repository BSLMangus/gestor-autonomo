import type {
  MaterialCategory,
  MaterialRow,
  SqliteExecutor,
} from "../../contracts/types";
import { normalizeSpanishText } from "../../text/spanishText";
import { sanitizeFts5Query } from "../sqliteExecutor";

export interface CreateCustomMaterialInput {
  name: string;
  category?: MaterialCategory;
  unit_price: number;
  unit_label?: string;
  show_units_default?: boolean | 0 | 1;
}

export interface ActivateMaterialInput {
  unit_price: number;
  unit_label?: string;
  show_units_default?: boolean | 0 | 1;
}

function mapMaterialRow(row: MaterialRow): MaterialRow {
  return {
    id: String(row.id),
    name: String(row.name),
    category: row.category,
    unit_price: Number(row.unit_price ?? 0),
    unit_label: String(row.unit_label || "ud."),
    show_units_default: Number(row.show_units_default ?? 1) === 0 ? 0 : 1,
    is_predefined: Number(row.is_predefined ?? 0) === 1 ? 1 : 0,
    is_active: Number(row.is_active ?? 0) === 1 ? 1 : 0,
    created_at: Number(row.created_at ?? 0),
  };
}

function roundPrice2(raw: number): number {
  return Math.round(raw * 100) / 100;
}

export class MaterialsRepository {
  constructor(private readonly executor: SqliteExecutor) {}

  async getById(id: string): Promise<MaterialRow | null> {
    const rows = await this.executor.query<MaterialRow>(
      `SELECT * FROM materials WHERE id = ? LIMIT 1`,
      [id]
    );
    return rows[0] ? mapMaterialRow(rows[0]) : null;
  }

  async listAllActive(): Promise<MaterialRow[]> {
    const rows = await this.executor.query<MaterialRow>(
      `SELECT * FROM materials
       WHERE is_active = 1
       ORDER BY category ASC, name ASC`
    );
    return rows.map(mapMaterialRow);
  }

  async listActive(opts?: {
    search?: string;
    category?: MaterialCategory;
    limit?: number;
    offset?: number;
  }): Promise<{ items: MaterialRow[]; totalCount: number }> {
    const limit = Math.max(1, Math.min(200, opts?.limit ?? 100));
    const offset = Math.max(0, opts?.offset ?? 0);
    const fts = opts?.search ? sanitizeFts5Query(opts.search) : "";
    const catParams: unknown[] = [];
    const catClause = opts?.category ? "AND m.category = ?" : "";
    if (opts?.category) catParams.push(opts.category);

    if (fts.length > 0) {
      const countRows = await this.executor.query<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt
         FROM materials m
         JOIN materials_fts f ON m.rowid = f.rowid
         WHERE materials_fts MATCH ? AND m.is_active = 1 ${catClause}`,
        [fts, ...catParams]
      );
      const rows = await this.executor.query<MaterialRow>(
        `SELECT m.*, bm25(materials_fts) AS rank_score
         FROM materials m
         JOIN materials_fts f ON m.rowid = f.rowid
         WHERE materials_fts MATCH ? AND m.is_active = 1 ${catClause}
         ORDER BY rank_score ASC, m.name ASC
         LIMIT ? OFFSET ?`,
        [fts, ...catParams, limit, offset]
      );
      return { items: rows.map(mapMaterialRow), totalCount: Number(countRows[0]?.cnt ?? 0) };
    }

    const plainCatClause = opts?.category ? "AND category = ?" : "";
    const countRows = await this.executor.query<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM materials WHERE is_active = 1 ${plainCatClause}`,
      catParams
    );
    const rows = await this.executor.query<MaterialRow>(
      `SELECT * FROM materials
       WHERE is_active = 1 ${plainCatClause}
       ORDER BY category ASC, name ASC
       LIMIT ? OFFSET ?`,
      [...catParams, limit, offset]
    );
    return { items: rows.map(mapMaterialRow), totalCount: Number(countRows[0]?.cnt ?? 0) };
  }

  async listPredefined(opts?: {
    category?: MaterialCategory;
    search?: string;
  }): Promise<MaterialRow[]> {
    const params: unknown[] = [];
    const catClause = opts?.category ? "AND category = ?" : "";
    if (opts?.category) params.push(opts.category);

    const rows = await this.executor.query<MaterialRow>(
      `SELECT * FROM materials
       WHERE is_predefined = 1 ${catClause}
       ORDER BY category ASC, name ASC`,
      params
    );
    const mapped = rows.map(mapMaterialRow);
    const q = opts?.search ? normalizeSpanishText(opts.search) : "";
    if (!q) return mapped;
    return mapped.filter((m) =>
      normalizeSpanishText(`${m.name} ${m.category} ${m.unit_label}`).includes(q)
    );
  }

  async searchFts5ActiveWithScore(
    search: string,
    limit = 5
  ): Promise<Array<MaterialRow & { bm25_score: number }>> {
    const fts = sanitizeFts5Query(search);
    if (!fts) return [];
    const rows = await this.executor.query<MaterialRow & { bm25_score: number }>(
      `SELECT m.*, bm25(materials_fts) AS bm25_score
       FROM materials m
       JOIN materials_fts f ON m.rowid = f.rowid
       WHERE materials_fts MATCH ? AND m.is_active = 1
       ORDER BY bm25_score ASC
       LIMIT ?`,
      [fts, limit]
    );
    return rows.map((r) => ({ ...mapMaterialRow(r), bm25_score: Number(r.bm25_score) }));
  }

  async createCustom(input: CreateCustomMaterialInput): Promise<MaterialRow> {
    const name = input.name.trim();
    if (!name) {
      throw new Error("SCHEMA_VALIDATION_ERROR: El nombre del material es obligatorio");
    }
    const price = roundPrice2(input.unit_price);
    if (!Number.isFinite(price) || price <= 0) {
      throw new Error("SCHEMA_VALIDATION_ERROR: El precio de venta debe ser mayor que 0");
    }
    const unitLabel = (input.unit_label ?? "ud.").trim() || "ud.";
    const showUnitsDefault =
      input.show_units_default === undefined
        ? 1
        : input.show_units_default === true || input.show_units_default === 1
          ? 1
          : 0;
    const id = `mat_${crypto.randomUUID().slice(0, 12)}`;
    const now = Date.now();
    await this.executor.run(
      `INSERT INTO materials (
        id, name, category, unit_price, unit_label, show_units_default,
        is_predefined, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)`,
      [
        id,
        name,
        input.category ?? "otros",
        price,
        unitLabel,
        showUnitsDefault,
        now,
      ]
    );
    const created = await this.getById(id);
    if (!created) throw new Error("SQLITE_QUERY_ERROR: error creando material");
    return created;
  }

  async activatePredefined(id: string, input: ActivateMaterialInput): Promise<MaterialRow> {
    const existing = await this.getById(id);
    if (!existing) {
      throw new Error("INVALID_STATE_TRANSITION: Material no encontrado");
    }
    const price = roundPrice2(input.unit_price);
    if (!Number.isFinite(price) || price <= 0) {
      throw new Error("SCHEMA_VALIDATION_ERROR: Introduce un precio de venta mayor que 0");
    }
    const unitLabel =
      input.unit_label !== undefined
        ? input.unit_label.trim() || existing.unit_label
        : existing.unit_label;
    const showUnitsDefault =
      input.show_units_default === undefined
        ? existing.show_units_default
        : input.show_units_default === true || input.show_units_default === 1
          ? 1
          : 0;

    await this.executor.run(
      `UPDATE materials
       SET unit_price = ?, unit_label = ?, show_units_default = ?, is_active = 1
       WHERE id = ?`,
      [price, unitLabel, showUnitsDefault, id]
    );
    const updated = await this.getById(id);
    if (!updated) throw new Error("SQLITE_QUERY_ERROR: error activando material");
    return updated;
  }

  async update(id: string, input: Partial<CreateCustomMaterialInput>): Promise<MaterialRow> {
    const existing = await this.getById(id);
    if (!existing) {
      throw new Error("INVALID_STATE_TRANSITION: Material no encontrado");
    }
    const name = input.name !== undefined ? input.name.trim() : existing.name;
    if (!name) {
      throw new Error("SCHEMA_VALIDATION_ERROR: El nombre del material es obligatorio");
    }
    const price =
      input.unit_price !== undefined ? roundPrice2(input.unit_price) : existing.unit_price;
    if (!Number.isFinite(price) || price <= 0) {
      throw new Error("SCHEMA_VALIDATION_ERROR: El precio de venta debe ser mayor que 0");
    }
    const unitLabel =
      input.unit_label !== undefined
        ? input.unit_label.trim() || "ud."
        : existing.unit_label;
    const showUnitsDefault =
      input.show_units_default === undefined
        ? existing.show_units_default
        : input.show_units_default === true || input.show_units_default === 1
          ? 1
          : 0;

    await this.executor.run(
      `UPDATE materials
       SET name = ?, category = ?, unit_price = ?, unit_label = ?, show_units_default = ?
       WHERE id = ?`,
      [name, input.category ?? existing.category, price, unitLabel, showUnitsDefault, id]
    );
    const updated = await this.getById(id);
    if (!updated) throw new Error("SQLITE_QUERY_ERROR: error actualizando material");
    return updated;
  }

  async deactivate(id: string): Promise<void> {
    await this.executor.run(`UPDATE materials SET is_active = 0 WHERE id = ?`, [id]);
  }
}
