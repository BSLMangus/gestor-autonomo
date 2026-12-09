import type {
  AiContentReportReason,
  AiContentReportRecord,
  SqliteExecutor,
} from "../../contracts/types";

interface RawAiReportRow extends Record<string, unknown> {
  id: string;
  thread_id: string;
  message_id: string;
  reason: AiContentReportReason;
  details: string;
  message_excerpt: string;
  created_at_ms: number;
}

function mapReportRow(row: RawAiReportRow): AiContentReportRecord {
  return {
    id: row.id,
    thread_id: row.thread_id,
    message_id: row.message_id,
    reason: row.reason,
    details: row.details,
    message_excerpt: row.message_excerpt,
    created_at_ms: Number(row.created_at_ms),
  };
}

export class AiReportsRepository {
  constructor(private readonly executor: SqliteExecutor) {}

  async createReport(input: {
    thread_id: string;
    message_id: string;
    reason: AiContentReportReason;
    details?: string;
    message_excerpt?: string;
  }): Promise<AiContentReportRecord> {
    const id = `airpt_${crypto.randomUUID().slice(0, 12)}`;
    const now = Date.now();
    const details = (input.details ?? "").trim().slice(0, 600);
    const excerpt = (input.message_excerpt ?? "").trim().slice(0, 400);

    await this.executor.run(
      `INSERT INTO ai_content_reports (
        id, thread_id, message_id, reason, details, message_excerpt, created_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, input.thread_id, input.message_id, input.reason, details, excerpt, now]
    );

    return {
      id,
      thread_id: input.thread_id,
      message_id: input.message_id,
      reason: input.reason,
      details,
      message_excerpt: excerpt,
      created_at_ms: now,
    };
  }

  async listReportedMessageIds(threadId?: string): Promise<string[]> {
    const rows = threadId
      ? await this.executor.query<{ message_id: string }>(
          `SELECT DISTINCT message_id FROM ai_content_reports WHERE thread_id = ?`,
          [threadId]
        )
      : await this.executor.query<{ message_id: string }>(
          `SELECT DISTINCT message_id FROM ai_content_reports`
        );
    return rows.map((r) => r.message_id);
  }

  async listReports(limit = 50): Promise<AiContentReportRecord[]> {
    const rows = await this.executor.query<RawAiReportRow>(
      `SELECT * FROM ai_content_reports ORDER BY created_at_ms DESC LIMIT ?`,
      [limit]
    );
    return rows.map(mapReportRow);
  }
}
