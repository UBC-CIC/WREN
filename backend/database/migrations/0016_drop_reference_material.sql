-- ===========================================================================
-- 0016_drop_reference_material.sql
--
-- WREN does not use reference documents: all coaching configuration comes
-- from the department and document-type prompts. No API route or UI ever
-- wrote to the reference-material schema, and the application no longer
-- reads it (the Feedback Engine stopped loading reference files, and the
-- document and feedback services stopped selecting
-- feedback_item.citation_reference_id).
--
-- 1. feedback_item.citation_reference_id pointed at reference_material and
--    was never set. Dropping the column also drops
--    feedback_item_citation_reference_id_fkey.
--
-- 2. reference_material is dropped with its indexes, constraints, and grants.
--    No CASCADE: if anything else on an environment still depends on the
--    table, the migration fails instead of removing that dependent object.
--
-- 3. The 'reference-material-failed' notification type was never emitted.
--    It is deleted only when no notification row references it.
--
-- Forward-only. Runs in the migration runner's per-file transaction.
-- ===========================================================================

-- 1. Unused citation link -------------------------------------------------
ALTER TABLE public.feedback_item
  DROP COLUMN IF EXISTS citation_reference_id;

-- 2. Unused reference-material catalog ------------------------------------
DROP TABLE IF EXISTS public.reference_material;

-- 3. Unused notification type ---------------------------------------------
DELETE FROM public.notification_type nt
WHERE nt.slug = 'reference-material-failed'
  AND NOT EXISTS (
    SELECT 1 FROM public.notification n WHERE n.notification_type_id = nt.id
  );
