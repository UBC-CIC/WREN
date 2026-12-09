/**
 * Draft persistence port + concrete `@wren/db-node`-backed adapter (design
 * "Document / Draft Service — Draft versioning"; REQ-DOC-DRAFT-01 / Requirement
 * 8).
 *
 * `DraftRepository` is an interface — mirroring the injectable `DocxExtractor` /
 * `PdfExtractor` ports used by `ingestion.ts` — so the core versioning logic in
 * `draftVersioning.ts` (and its tests) depends only on the shape, never on a
 * concrete database call. {@link DbDraftRepository} is the production
 * implementation over the parameterized {@link QueryExecutor} (satisfied
 * structurally by `@wren/db-node`'s `DataAccess`).
 *
 * Immutability (Requirement 8.1): structural draft fields are append-only.
 * TipTap `content` / `word_count` may be updated in place for autosave
 * (migration 0015). `insertDraft` only ever appends a new row for milestones.
 * The relational schema enforces this with a BEFORE UPDATE trigger on `draft`
 * and a `UNIQUE (document_id, version_number)` constraint.
 *
 * Feedback Item association (Requirement 8.3): `listFeedbackItems` retrieves the
 * Document's existing Feedback Items so a later stage (Diff_Engine /
 * Progress_Tracker) can re-evaluate them against the new Draft. Feedback Items
 * belong to the Document (`feedback_item.document_id`), so they are inherently
 * carried across Drafts — this method never deletes, regenerates, or mutates
 * them; re-anchoring and re-evaluation are separate tasks (8.x / 9.x).
 */
import {
  draftSchema,
  feedbackItemSchema,
  type Draft,
  type FeedbackItem,
  type Segment,
  type TipTapDoc,
} from '@wren/types';

/**
 * Minimal parameterized data-access surface. `@wren/db-node`'s `DataAccess`
 * satisfies this structurally (`query<Row>(text, params)`), and so does any
 * test fake. Every value is sent to PostgreSQL as a bind parameter ($1..$N);
 * no value is ever interpolated into SQL text (UBC CIC security steering /
 * Requirement 39.2).
 */
export interface QueryExecutor {
  query<Row = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<Row[]>;
}

/** The fields required to persist a new immutable Draft. */
export interface NewDraftInput {
  readonly documentId: string;
  readonly versionNumber: number;
  readonly s3Key: string;
  readonly segments: readonly Segment[];
  readonly wordCount: number;
  /** Optional TipTap JSONContent for rich editor reload. */
  readonly content?: TipTapDoc;
  /** Repeating page header extracted during PDF ingest. */
  readonly header?: TipTapDoc | null;
  /** Repeating page footer extracted during PDF ingest. */
  readonly footer?: TipTapDoc | null;
  /** Document-level OCR confidence (0–100) from scanned-PDF ingest. */
  readonly ocrConfidence?: number;
}

/**
 * Persistence operations the draft-versioning core depends on.
 *
 * Structural draft fields (id, version, s3, segments) are append-only
 * (Requirement 8.1). {@link updateCurrentDraftContent} is the sole exception:
 * TipTap `content` + `word_count` may be updated in place for autosave.
 */
export interface DraftRepository {
  /**
   * The highest existing `versionNumber` for a Document, or `null` when the
   * Document has no Drafts yet. Used to assign the next monotonically
   * increasing version (Requirement 8.2).
   */
  getHighestVersionNumber(documentId: string): Promise<number | null>;

  /** Append a new immutable Draft and return the stored row (Requirement 8.1). */
  insertDraft(input: NewDraftInput): Promise<Draft>;

  /**
   * The current Draft — the one with the highest `versionNumber` — or `null`
   * when the Document has no Drafts. The DAL-query counterpart to the pure
   * `selectCurrentDraft` selector (Requirement 8.2).
   */
  getCurrentDraft(documentId: string): Promise<Draft | null>;

  /**
   * Update TipTap content + word count (+ optional header/footer) on the
   * current (highest-version) Draft without creating a new version.
   * Returns null when the Document has no Draft.
   */
  updateCurrentDraftContent(
    documentId: string,
    content: TipTapDoc,
    wordCount: number,
    header?: TipTapDoc | null,
    footer?: TipTapDoc | null,
  ): Promise<Draft | null>;

  /**
   * The Document's existing Feedback Items, to hand to the re-evaluation stage
   * (Requirement 8.3). Read-only: never mutates or regenerates feedback.
   */
  listFeedbackItems(documentId: string): Promise<FeedbackItem[]>;

  /**
   * Update the OCR confidence score on the current (highest-version) Draft.
   * Returns null when the Document has no Draft (Requirement 7.6).
   */
  updateOcrConfidence(documentId: string, confidence: number): Promise<Draft | null>;
}

/** Raw `draft` row (snake_case columns from PostgreSQL). */
interface DraftRow {
  readonly id: string;
  readonly document_id: string;
  readonly version_number: number;
  readonly s3_key: string;
  readonly segments: unknown;
  readonly word_count: number;
  readonly created_at: string | Date;
  readonly content_updated_at?: string | Date | null;
  readonly content?: unknown;
  readonly header?: unknown;
  readonly footer?: unknown;
  readonly ocr_confidence?: number | string | null;
}

/** Raw `feedback_item` row (snake_case columns from PostgreSQL). */
interface FeedbackItemRow {
  readonly id: string;
  readonly document_id: string;
  readonly error_category_id: string;
  readonly kind: string;
  readonly question_text: string;
  readonly current_anchor_id: string | null;
  readonly source_draft_id: string;
  readonly created_at: string | Date;
}

const DRAFT_COLUMNS =
  'id, document_id, version_number, s3_key, segments, word_count, created_at, content_updated_at, content, header, footer, ocr_confidence';

const FEEDBACK_ITEM_COLUMNS =
  'id, document_id, error_category_id, kind, question_text, ' +
  'current_anchor_id, source_draft_id, created_at';

/** timestamptz comes back as a JS `Date` (or ISO string); normalize to ISO. */
function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/**
 * Normalize a jsonb column value. Drivers may return a parsed object, a JSON
 * string, or (when the app also `JSON.stringify`s the bind param) a
 * double-encoded JSON string.
 */
function parseJsonbColumn(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? [];
  let parsed: unknown = JSON.parse(value);
  if (typeof parsed === 'string') {
    parsed = JSON.parse(parsed);
  }
  return parsed;
}

function parseOptionalContent(value: unknown): TipTapDoc | undefined {
  if (value === null || value === undefined) return undefined;
  const parsed = parseJsonbColumn(value);
  if (
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    (parsed as { type?: unknown }).type === 'doc'
  ) {
    return parsed as TipTapDoc;
  }
  return undefined;
}

/** Map a raw `draft` row to the validated shared {@link Draft} DTO. */
function toDraft(row: DraftRow): Draft {
  const content = parseOptionalContent(row.content);
  const header = parseOptionalContent(row.header);
  const footer = parseOptionalContent(row.footer);
  const ocrConfidence =
    row.ocr_confidence != null ? Number(row.ocr_confidence) : undefined;
  return draftSchema.parse({
    id: row.id,
    documentId: row.document_id,
    versionNumber: row.version_number,
    s3Key: row.s3_key,
    segments: parseJsonbColumn(row.segments),
    wordCount: row.word_count,
    createdAt: toIso(row.created_at),
    contentUpdatedAt: row.content_updated_at != null ? toIso(row.content_updated_at) : null,
    ...(content ? { content } : {}),
    ...(header ? { header } : {}),
    ...(footer ? { footer } : {}),
    ...(ocrConfidence != null && !Number.isNaN(ocrConfidence)
      ? { ocrConfidence }
      : {}),
  });
}

/** Map a raw `feedback_item` row to the validated shared {@link FeedbackItem}. */
function toFeedbackItem(row: FeedbackItemRow): FeedbackItem {
  return feedbackItemSchema.parse({
    id: row.id,
    documentId: row.document_id,
    errorCategoryId: row.error_category_id,
    kind: row.kind,
    questionText: row.question_text,
    // DB NULL → omit the optional field entirely (strict schema).
    ...(row.current_anchor_id !== null ? { currentAnchorId: row.current_anchor_id } : {}),
    sourceDraftId: row.source_draft_id,
    createdAt: toIso(row.created_at),
  });
}

/**
 * Production {@link DraftRepository} backed by the parameterized
 * {@link QueryExecutor}. All statements use bind parameters only.
 */
export class DbDraftRepository implements DraftRepository {
  public constructor(private readonly db: QueryExecutor) {}

  public async getHighestVersionNumber(documentId: string): Promise<number | null> {
    const rows = await this.db.query<{ max_version: number | null }>(
      'SELECT MAX(version_number)::int AS max_version FROM draft WHERE document_id = $1',
      [documentId],
    );
    return rows[0]?.max_version ?? null;
  }

  public async insertDraft(input: NewDraftInput): Promise<Draft> {
    const rows = await this.db.query<DraftRow>(
      `INSERT INTO draft (
         document_id, version_number, s3_key, segments, word_count,
         content, header, footer, ocr_confidence
       )
       VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9)
       RETURNING ${DRAFT_COLUMNS}`,
      [
        input.documentId,
        input.versionNumber,
        input.s3Key,
        JSON.stringify(input.segments),
        input.wordCount,
        input.content ? JSON.stringify(input.content) : null,
        input.header ? JSON.stringify(input.header) : null,
        input.footer ? JSON.stringify(input.footer) : null,
        typeof input.ocrConfidence === 'number' ? input.ocrConfidence : null,
      ],
    );
    return toDraft(rows[0]!);
  }

  public async getCurrentDraft(documentId: string): Promise<Draft | null> {
    const rows = await this.db.query<DraftRow>(
      `SELECT ${DRAFT_COLUMNS} FROM draft
       WHERE document_id = $1
       ORDER BY version_number DESC
       LIMIT 1`,
      [documentId],
    );
    const row = rows[0];
    return row ? toDraft(row) : null;
  }

  public async updateCurrentDraftContent(
    documentId: string,
    content: TipTapDoc,
    wordCount: number,
    header?: TipTapDoc | null,
    footer?: TipTapDoc | null,
  ): Promise<Draft | null> {
    const rows = await this.db.query<DraftRow>(
      `UPDATE draft
       SET content = $2::jsonb,
           word_count = $3,
           content_updated_at = NOW(),
           header = CASE WHEN $4::jsonb IS NOT NULL THEN $4::jsonb ELSE header END,
           footer = CASE WHEN $5::jsonb IS NOT NULL THEN $5::jsonb ELSE footer END
       WHERE id = (
         SELECT id FROM draft
         WHERE document_id = $1
         ORDER BY version_number DESC
         LIMIT 1
       )
       RETURNING ${DRAFT_COLUMNS}`,
      [
        documentId,
        JSON.stringify(content),
        wordCount,
        header != null ? JSON.stringify(header) : null,
        footer != null ? JSON.stringify(footer) : null,
      ],
    );
    const row = rows[0];
    return row ? toDraft(row) : null;
  }

  public async listFeedbackItems(documentId: string): Promise<FeedbackItem[]> {
    const rows = await this.db.query<FeedbackItemRow>(
      `SELECT ${FEEDBACK_ITEM_COLUMNS} FROM feedback_item
       WHERE document_id = $1
       ORDER BY created_at ASC`,
      [documentId],
    );
    return rows.map(toFeedbackItem);
  }

  public async updateOcrConfidence(
    documentId: string,
    confidence: number,
  ): Promise<Draft | null> {
    const rows = await this.db.query<DraftRow>(
      `UPDATE draft
       SET ocr_confidence = $2
       WHERE id = (
         SELECT id FROM draft
         WHERE document_id = $1
         ORDER BY version_number DESC
         LIMIT 1
       )
       RETURNING ${DRAFT_COLUMNS}`,
      [documentId, confidence],
    );
    const row = rows[0];
    return row ? toDraft(row) : null;
  }
}
