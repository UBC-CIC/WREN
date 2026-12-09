# Database Migrations

Ordered, forward-only SQL migrations for the WREN Writing Coach relational store
(RDS PostgreSQL 16, reached through RDS Proxy with TLS enforced).

Migrations are plain `.sql` files so they are runtime-agnostic — the Node
(`postgres`) and Python (`psycopg`) data-access layers (task 2.4) execute the same
DDL. They are applied in lexical filename order. Summary:

| File | Purpose |
|------|---------|
| `0001_baseline.sql` | The full core relational schema in V4 terminology (`department`, `document_type`, `document_type_config`, …), Department catalog visibility (`department.visibility_state` + `department_visibility_grant`), the nullable `department.ask_wren_prompt` column, the Draft-immutability trigger, the least-privilege app LOGIN roles + grants, and seed data (platform policy, notification-type catalog, the Law example department). |
| `0002_authorizer_grants_repair.sql` | Authorizer throttling remediation (Task 5): idempotently re-applies the `wren_authorizer` table privileges (`app_user` SELECT/INSERT/UPDATE, `role_assignment` SELECT/INSERT, `access_grant` SELECT) plus CONNECT/USAGE. Forward-only fix for the Sep 3 Postgres 42501 (permission denied for `app_user`) on environments created before those grants were folded into the squashed baseline — such databases already recorded `0001` and never re-ran the rewritten file. |
| `0003_document_usage_grants_repair.sql` | Document upload remediation: grants `wren_document` SELECT/INSERT/UPDATE on `user_lifetime_usage` (fixes Postgres 42501 on upload), plus CONNECT/USAGE. |
| `0004_reference_material_full_text_grounding.sql` | Records that reference grounding is full-text, not RAG. Repairs the contradictory `reference_material` tier CHECKs to the canonical `('department','type')` vocabulary (mapping any pre-V4 `org`/`domain` rows forward), drops the never-written `reference_material.embedding_id` column, and drops the unused `vector` extension (skipped with a NOTICE if anything still depends on it). |
| `0005_document_activity_event_grant.sql` | Document-deletion audit remediation: grants `wren_document` SELECT/INSERT on `activity_event` (plus CONNECT/USAGE) so destructive document deletions can be recorded in the independent activity log. |
| `0006_activity_event_append_only_repair.sql` | Activity-log tamper-resistance remediation: makes `activity_event` append-only via the `reject_activity_event_mutation()` trigger and strips the excess UPDATE/DELETE from `wren_admin` (re-asserting SELECT/INSERT only). Forward-only fix for environments provisioned before these protections were folded into the baseline. |
| `0007_authorizer_identity_relink_audit_grants.sql` | First-login relink hardening: grants `wren_authorizer` SELECT on `departmentSELECT on `department_visibility_grant` (privilege check before an email relink) and INSERT only on `activity_event` (append-only `identity.relinked` audit record, written without `RETURNING` so the authorizer cannot read the log. |
| `0008_notification_activity_event_grant.sql` | Notification_Type catalog audit remediation: grants `wren_notification` INSERT only on `activity_event` (plus CONNECT/USAGE) so a TechnicalAdmin create/update of a Notification_Type records an append-only `notification_type.created` / `notification_type.updated` event, written without `RETURNING` so the service cannot read the log. |
| `0009_feedback_orch_access_grant_select.sql` | Submission access gate remediation: grants `wren_feedback_orch` SELECT only on `access_grant` (plus CONNECT/USAGE) so `checkSubmissionAccess` can evaluate grants on Ask WREN and debrief requests. Fixes Postgres 42501 (permission denied for `access_grant`) surfacing as HTTP 500 on `POST /v1/documents/{documentId}/ask-wren`. |
| `0010_document_ask_message_count.sql` | Ask WREN lifetime message-cap durability remediation: adds the durable `document.ask_message_count` column (`integer DEFAULT 0 NOT NULL`, `>= 0` CHECK) so the per-document Ask WREN message cap lives in Postgres like `debrief_generation_count`/`draft_create_count` instead of on the 30-day-TTL'd DynamoDB session item, where it reset to 0 on expiry. No new grants — `wren_feedback_orch` already holds table-level SELECT/UPDATE on `document`. |
| `0011_drop_orphaned_wren_audit_role.sql` | Orphaned-role cleanup: forward REVOKE-all of the database-level grants, then `GRANT wren_audit TO current_user` (transient membership — the migration runner connects as the RDS master user, which is not a superuser, and REASSIGN/DROP OWNED/DROP ROLE require membership in the target role; the grant is dropped with the role in the same transaction), `REASSIGN OWNED BY wren_audit` (safety belt — the role owns no objects, so a no-op, but non-destructive if any environment does), then `DROP OWNED BY wren_audit` (clears residual object-level grants) and `DROP ROLE wren_audit`, all guarded by a `pg_roles` existence check. Removes the retired `wren_audit` LOGIN role — used only by the removed, unrouted audit Lambda, now with no secret in rotation — from databases provisioned before it was folded out of the baseline. Idempotent; a clean no-op on fresh DBs (which never create the role). |
| `0012_retighten_admin_student_work_grants.sql` | Admin least-privilege remediation: `REVOKE SELECT` of the whole-table privilege on `document`, `draft` and `feedback_item` from `wren_admin`, then re-issues the baseline column-level `SELECT` grants (counts/joins/aggregates only — never student prose, generated feedback text, or document titles). Guarded by a `pg_roles` existence check. Forward-only convergence for databases provisioned before the column-level retightening was folded into the baseline; a no-op on fresh DBs (whole-table SELECT was never granted, column grants are re-asserted identically). |
| `0013_cascade_admin_deletes.sql` | Admin deletion remediation: `document.document_type_id` and `feedback_helpfulness_rating.document_type_id` become `ON DELETE CASCADE` (were RESTRICT / NO ACTION), so deleting a Document Type — or a Department, which already cascades to its types — removes the attached Documents and their operational state instead of failing with 23503. `feedback_item.error_category_id` becomes `NO ACTION DEFERRABLE INITIALLY DEFERRED` (was RESTRICT) so the check runs at commit, after the sibling `document → feedback_item` cascade (a direct delete of an in-use category is still rejected). Drops `activity_event`'s `ON DELETE SET NULL` FKs to `department` / `document_type`: that SET NULL is an UPDATE the append-only trigger rejects, so any audited Department or Document Type was undeletable. Events keep their original ids and stay append-only. No grant changes. |
| `0014_department_enrollment.sql` | Department roster import (System Admin CSV upload). Adds `department_enrollment` (one active row per Department + lower-cased email; `user_id` NULL while the student has no account). `apply_department_enrollments(department, user, emails)` — `SECURITY DEFINER`, pinned `search_path` — links pending rows to the account with that email (never `seed:` rows or case-variant duplicates) and issues the visibility grant plus an `access_grant` for every Document Type in the Department. An `AFTER INSERT` trigger on `document_type` grants new types to linked enrollees. `wren_admin` gets SELECT/INSERT/UPDATE on the roster; `wren_admin` and `wren_authorizer` get EXECUTE on the function only — the authorizer gains no table write privilege. |
| `0015_feedback_engine_debrief_refund_grant.sql` | AI debrief refund remediation: grants `wren_feedback_engine` UPDATE on the `document.debrief_generation_count` column only (no table-wide UPDATE) so the engine can give back the debrief slot of a job that failed permanently for system reasons (SQS retries exhausted, or a draft with no segments). The release is guarded by `debrief_generation_count > 0`, so the count never goes below 0. Guarded by a `pg_roles` existence check. |
| `0016_drop_reference_material.sql` | Reference-material removal: WREN has no reference documents (all coaching configuration comes from the department and document-type prompts). Drops the never-written `feedback_item.citation_reference_id` column (and its FK), drops the unused `reference_material` table with its indexes and grants (no CASCADE), and deletes the never-emitted `reference-material-failed` notification type when no notification row uses it. |

Filenames are applied in **lexical order**. Do not edit an already-applied file — add a new numbered migration instead.

> **Consolidation history.** The earlier per-feature migrations
> (`0001_enable_extensions.sql`, `0002_initial_schema.sql`,
> `0003_v4_terminology_migration.sql`, `0004`–`0036_*.sql`) were consolidated into
> `0001_baseline.sql`. A later round folded the post-baseline migrations
> `0002_department_visibility.sql`, `0003_department_ask_wren_prompt.sql`,
> `0004_department_visibility_grant_privileges.sql`,
> `0005_authorizer_app_user_update_privilege.sql`, and
> `0006_seed_law_department.sql` into the same baseline. Squashing only changes
> what a **fresh** database receives; a database that has already recorded
> `0001_baseline.sql` in `schema_migrations` will not re-run the rewritten file,
> so consolidation must be paired with rebuilding such environments (or applying
> the folded statements out of band).
>
> The `wren_audit` role (used only by the removed, unrouted audit Lambda) was
> deleted from the baseline in the same way, so fresh databases never create it.
> For databases provisioned before that fold-out — which still carried the live
> role and its residual grants — migration `0011_drop_orphaned_wren_audit_role.sql`
> now drops the role (and its leftover grants) as a forward, idempotent repair.

## Naming

The design document's historical **Writing Domain** entity is implemented as
**`document_type`**. It is data, never a hardcoded domain enumeration.
Administrative groupings are **`department`** rows (not tenants). All identifiers
use `snake_case`. The baseline defines these V4 names directly (the pre-V4
`organization` / `writing_type` names no longer appear as tables).

## Schema invariants enforced here

These are the structural guarantees the schema upholds (asserted by
`backend/database/schema.test.ts`):

1. **Immutable Drafts** — a `BEFORE UPDATE` trigger (`draft_immutable`) rejects any
   update to a `draft` row. Revision creates a new Draft; prior Drafts are
   retained. `DELETE` is allowed only so a Document delete can cascade.
   (Requirement 8.1)
2. **Category linkage by id** — `feedback_item.error_category_id` is a foreign key
   to `error_category(id)`, so renaming a category (which changes only `name`)
   preserves every Feedback Item's linkage. (Requirement 15.3)
3. **No replacement prose** — no table has a `replacement_prose` column. Only
   `{category, question, anchor?}` are persisted for a Feedback Item.
   (Requirement 11.4 / REQ-CORE-NOGHOST-01)
4. **ActivityEvent independent of Documents** — `activity_event` holds no foreign
   key to `document`, `draft`, or `feedback_item`, so deleting a Document never
   deletes activity-log events. (Requirement 44.2)
5. **Departments are groupings, not tenants** — Departments own no users;
   `app_user` is global. (Requirements 28.1 / 28.2)
6. **Deletion retention partitioning** — deleting a `document` cascades to its
   operational state (`draft`, `anchor`, `feedback_item`,
   `resolution_status_history`) but never to `activity_event` /
   `aggregate_counter`.

`resolution_status_history` is additionally append-only (a `BEFORE UPDATE` trigger
blocks mutation; a re-evaluation inserts a new `(feedback_item, draft)` row).

## Running

Apply with any PostgreSQL client over the TLS-enforced RDS Proxy endpoint, e.g.:

```bash
psql "$DATABASE_URL?sslmode=require" -f 0001_baseline.sql
```

A programmatic migration runner is provided by the data-access layer (task 2.4):
`runMigrations` in `../node` (`@wren/db-node`) and `run_migrations` in
`../python` (`wren_db.migrate`). Both apply these files in lexical filename order
over the TLS-enforced RDS Proxy endpoint, tracking applied files in a
`schema_migrations` table so re-runs are idempotent. Migrations are forward-only;
add a new numbered file rather than editing an applied one.
