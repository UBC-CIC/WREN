-- ===========================================================================
-- 0015_feedback_engine_debrief_refund_grant.sql
--
-- AI debrief refund remediation: let the wren_feedback_engine role give back
-- the debrief slot of a job that failed permanently for system reasons.
--
-- WHY: POST /v1/documents/{documentId}/feedback reserves one debrief slot
-- (document.debrief_generation_count + 1) before queueing the job. When the
-- feedback engine (backend/engine/python/handler.py) fails for system reasons
-- (SQS retries exhausted, or the draft has no segments), it releases the slot:
--     UPDATE document SET debrief_generation_count = debrief_generation_count - 1
--     WHERE id = %s AND debrief_generation_count > 0
-- The baseline grants wren_feedback_engine SELECT only on document
-- (0001_baseline.sql), so that UPDATE fails with Postgres 42501.
--
-- Least privilege: UPDATE on the debrief_generation_count column only. The
-- engine gets no table-wide UPDATE on document and no other column.
--
-- Forward-only and idempotent (GRANT is idempotent in PostgreSQL). The
-- role-existence guard fails loudly if the baseline never ran.
-- ===========================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wren_feedback_engine') THEN
    RAISE EXCEPTION
      'Role wren_feedback_engine does not exist; run the role-creation baseline (0001) first.';
  END IF;
END $$;

GRANT UPDATE (debrief_generation_count) ON public.document TO wren_feedback_engine;
