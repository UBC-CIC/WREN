/**
 * Platform lifetime usage policy — read + enforcement helpers.
 *
 * Configured by TechnicalAdmin via {@link updatePlatformUsagePolicy}.
 * Document / Feedback Lambdas call the assert helpers before mutating.
 */
import {
  platformUsagePolicySchema,
  updatePlatformUsagePolicyInputSchema,
  type AuthContext,
  type PlatformUsagePolicy,
  type UpdatePlatformUsagePolicyInput,
} from '@wren/types';

import { requireCapability } from './capabilityGuard';
import type { QueryExecutor } from './db';
import { UsageLimitReachedError } from './errors';

interface PolicyRow {
  readonly message_limit: number;
  readonly debrief_generation_limit: number;
  readonly document_upload_limit: number;
  readonly drafts_per_document_limit: number;
  readonly max_upload_file_size_bytes: number;
  readonly max_word_count: number;
}

const DEFAULT_POLICY: PlatformUsagePolicy = {
  messageLimit: 100,
  debriefGenerationLimit: 15,
  documentUploadLimit: 30,
  draftsPerDocumentLimit: 15,
  maxUploadFileSizeBytes: 30 * 1024 * 1024,
  maxWordCount: 10_000,
};

function toPolicy(row: PolicyRow | undefined): PlatformUsagePolicy {
  if (!row) return DEFAULT_POLICY;
  return platformUsagePolicySchema.parse({
    messageLimit: row.message_limit,
    debriefGenerationLimit: row.debrief_generation_limit,
    documentUploadLimit: row.document_upload_limit,
    draftsPerDocumentLimit: row.drafts_per_document_limit,
    maxUploadFileSizeBytes: Number(row.max_upload_file_size_bytes),
    maxWordCount: row.max_word_count,
  });
}

/** Read the single-row platform lifetime usage policy (no auth). */
export async function getPlatformUsagePolicy(
  db: QueryExecutor,
): Promise<PlatformUsagePolicy> {
  const rows = await db.query<PolicyRow>(
    `SELECT message_limit, debrief_generation_limit, document_upload_limit,
            drafts_per_document_limit, max_upload_file_size_bytes, max_word_count
     FROM platform_usage_policy WHERE id = 1`,
  );
  return toPolicy(rows[0]);
}

/** TechnicalAdmin-only update of the platform lifetime usage policy. */
export async function updatePlatformUsagePolicy(
  actor: AuthContext,
  input: UpdatePlatformUsagePolicyInput,
  db: QueryExecutor,
): Promise<PlatformUsagePolicy> {
  requireCapability(actor, {
    capability: 'usageLimit.configure',
    scope: { kind: 'platform' },
  });

  const parsed = updatePlatformUsagePolicyInputSchema.parse(input);
  const rows = await db.query<PolicyRow>(
    `UPDATE platform_usage_policy SET
       message_limit = $1,
       debrief_generation_limit = $2,
       document_upload_limit = $3,
       drafts_per_document_limit = $4,
       max_upload_file_size_bytes = $5,
       max_word_count = $6,
       updated_at = now()
     WHERE id = 1
     RETURNING message_limit, debrief_generation_limit, document_upload_limit,
               drafts_per_document_limit, max_upload_file_size_bytes, max_word_count`,
    [
      parsed.messageLimit,
      parsed.debriefGenerationLimit,
      parsed.documentUploadLimit,
      parsed.draftsPerDocumentLimit,
      parsed.maxUploadFileSizeBytes,
      parsed.maxWordCount,
    ],
  );

  if (!rows[0]) {
    // Row should always exist after migration 0010; insert if somehow missing.
    await db.query(
      `INSERT INTO platform_usage_policy (
         id, message_limit, debrief_generation_limit,
         document_upload_limit, drafts_per_document_limit, max_upload_file_size_bytes, max_word_count
       ) VALUES (1, $1, $2, $3, $4, $5, $6)`,
      [
        parsed.messageLimit,
        parsed.debriefGenerationLimit,
        parsed.documentUploadLimit,
        parsed.draftsPerDocumentLimit,
        parsed.maxUploadFileSizeBytes,
        parsed.maxWordCount,
      ],
    );
    return parsed;
  }

  return toPolicy(rows[0]);
}

/** TechnicalAdmin read of the policy (capability-gated). */
export async function getPlatformUsagePolicyForAdmin(
  actor: AuthContext,
  db: QueryExecutor,
): Promise<PlatformUsagePolicy> {
  requireCapability(actor, {
    capability: 'usageLimit.configure',
    scope: { kind: 'platform' },
  });
  return getPlatformUsagePolicy(db);
}

/**
 * Read the user's lifetime document-upload counter. This is the same counter
 * {@link reserveDocumentUpload} increments; it is never decremented when
 * documents are deleted, so it is NOT a count of live documents.
 */
export async function getLifetimeDocumentUploadCount(
  userId: string,
  db: QueryExecutor,
): Promise<number> {
  const rows = await db.query<{ document_upload_count: number }>(
    'SELECT document_upload_count FROM user_lifetime_usage WHERE user_id = $1',
    [userId],
  );
  return rows[0]?.document_upload_count ?? 0;
}

export async function countDraftsForDocument(
  documentId: string,
  db: QueryExecutor,
): Promise<number> {
  const rows = await db.query<{ draft_create_count: number }>(
    'SELECT draft_create_count FROM document WHERE id = $1',
    [documentId],
  );
  return rows[0]?.draft_create_count ?? 0;
}

export async function getDebriefGenerationCount(
  documentId: string,
  db: QueryExecutor,
): Promise<number> {
  const rows = await db.query<{ debrief_generation_count: number }>(
    'SELECT debrief_generation_count FROM document WHERE id = $1',
    [documentId],
  );
  return rows[0]?.debrief_generation_count ?? 0;
}

/**
 * Read the document's lifetime Ask WREN message counter. This is the same
 * counter {@link reserveAskMessage} increments; it lives on `document` (not the
 * TTL'd DynamoDB session item) so the lifetime cap survives session expiry.
 */
export async function getAskMessageCount(
  documentId: string,
  db: QueryExecutor,
): Promise<number> {
  const rows = await db.query<{ ask_message_count: number }>(
    'SELECT ask_message_count FROM document WHERE id = $1',
    [documentId],
  );
  return rows[0]?.ask_message_count ?? 0;
}

/**
 * Atomically reserve one debrief generation if under the lifetime cap.
 * Returns the new count, or throws {@link UsageLimitReachedError}.
 */
export async function reserveDebriefGeneration(
  documentId: string,
  db: QueryExecutor,
): Promise<number> {
  const policy = await getPlatformUsagePolicy(db);
  const rows = await db.query<{ debrief_generation_count: number }>(
    `UPDATE document
     SET debrief_generation_count = debrief_generation_count + 1
     WHERE id = $1 AND debrief_generation_count < $2
     RETURNING debrief_generation_count`,
    [documentId, policy.debriefGenerationLimit],
  );
  if (!rows[0]) {
    throw new UsageLimitReachedError(
      `AI Debrief generation limit of ${policy.debriefGenerationLimit} reached for this document.`,
    );
  }
  return rows[0].debrief_generation_count;
}

/**
 * Give back the debrief slot reserved by {@link reserveDebriefGeneration} for a
 * job that never ran (the queue send failed) or failed on the system side.
 * Returns the new count, or `null` when nothing was released; the
 * `debrief_generation_count > 0` guard keeps the count from going below 0.
 */
export async function releaseDebriefGeneration(
  documentId: string,
  db: QueryExecutor,
): Promise<number | null> {
  const rows = await db.query<{ debrief_generation_count: number }>(
    `UPDATE document
     SET debrief_generation_count = debrief_generation_count - 1
     WHERE id = $1 AND debrief_generation_count > 0
     RETURNING debrief_generation_count`,
    [documentId],
  );
  return rows[0]?.debrief_generation_count ?? null;
}

/**
 * Atomically reserve one lifetime Ask WREN message slot for this document if
 * under the lifetime cap. Returns the new count, or throws
 * {@link UsageLimitReachedError}.
 *
 * The counter lives in Postgres (`document.ask_message_count`) rather than on
 * the 30-day-TTL'd DynamoDB session item, so the "lifetime" cap cannot be reset
 * by letting the session item expire. The conditional
 * `WHERE ask_message_count < $limit` makes concurrent reservations serialize
 * safely, exactly like {@link reserveDebriefGeneration}.
 */
export async function reserveAskMessage(
  documentId: string,
  db: QueryExecutor,
): Promise<number> {
  const policy = await getPlatformUsagePolicy(db);
  const rows = await db.query<{ ask_message_count: number }>(
    `UPDATE document
     SET ask_message_count = ask_message_count + 1
     WHERE id = $1 AND ask_message_count < $2
     RETURNING ask_message_count`,
    [documentId, policy.messageLimit],
  );
  if (!rows[0]) {
    throw new UsageLimitReachedError(
      `Ask message limit of ${policy.messageLimit} reached for this document.`,
    );
  }
  return rows[0].ask_message_count;
}

/**
 * Atomically reserve one lifetime document-upload slot for this user.
 * Survives subsequent document deletion.
 */
export async function reserveDocumentUpload(
  userId: string,
  db: QueryExecutor,
): Promise<number> {
  const policy = await getPlatformUsagePolicy(db);
  const rows = await db.query<{ document_upload_count: number }>(
    `INSERT INTO user_lifetime_usage (user_id, document_upload_count)
     SELECT $1, 1
     WHERE $2 > 0
     ON CONFLICT (user_id) DO UPDATE
       SET document_upload_count = user_lifetime_usage.document_upload_count + 1
       WHERE user_lifetime_usage.document_upload_count < $2
     RETURNING document_upload_count`,
    [userId, policy.documentUploadLimit],
  );
  if (!rows[0]) {
    throw new UsageLimitReachedError(
      `Document upload limit of ${policy.documentUploadLimit} reached.`,
    );
  }
  return rows[0].document_upload_count;
}

/**
 * Atomically reserve one draft-create slot for this document.
 * The counter is not decremented when drafts are deleted.
 */
export async function reserveDraftCreate(
  documentId: string,
  db: QueryExecutor,
): Promise<number> {
  const policy = await getPlatformUsagePolicy(db);
  const rows = await db.query<{ draft_create_count: number }>(
    `UPDATE document
     SET draft_create_count = draft_create_count + 1
     WHERE id = $1 AND draft_create_count < $2
     RETURNING draft_create_count`,
    [documentId, policy.draftsPerDocumentLimit],
  );
  if (!rows[0]) {
    throw new UsageLimitReachedError(
      `Draft limit of ${policy.draftsPerDocumentLimit} reached for this document.`,
    );
  }
  return rows[0].draft_create_count;
}

export async function assertDocumentUploadAllowed(
  userId: string,
  db: QueryExecutor,
): Promise<void> {
  const policy = await getPlatformUsagePolicy(db);
  const lifetimeUploads = await getLifetimeDocumentUploadCount(userId, db);
  if (lifetimeUploads >= policy.documentUploadLimit) {
    throw new UsageLimitReachedError(
      `Document upload limit of ${policy.documentUploadLimit} reached.`,
    );
  }
}

export async function assertDraftCreateAllowed(
  documentId: string,
  db: QueryExecutor,
): Promise<void> {
  const policy = await getPlatformUsagePolicy(db);
  const drafts = await countDraftsForDocument(documentId, db);
  if (drafts >= policy.draftsPerDocumentLimit) {
    throw new UsageLimitReachedError(
      `Draft limit of ${policy.draftsPerDocumentLimit} reached for this document.`,
    );
  }
}

export async function assertAskMessageAllowed(
  userMessageCount: number,
  db: QueryExecutor,
): Promise<void> {
  const policy = await getPlatformUsagePolicy(db);
  if (userMessageCount >= policy.messageLimit) {
    throw new UsageLimitReachedError(
      `Ask message limit of ${policy.messageLimit} reached for this document.`,
    );
  }
}

export { UsageLimitReachedError };
