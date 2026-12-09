import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guard for the reference-material removal. WREN has no reference documents,
 * so 0016 drops the unused table, the feedback_item column that pointed at it,
 * and its never-emitted notification type, without cascading into anything
 * else.
 */
const SQL = readFileSync(
  join(__dirname, 'migrations', '0016_drop_reference_material.sql'),
  'utf8',
);
const STATEMENTS = SQL.replace(/--[^\n]*/g, '')
  .split(';')
  .map((s) => s.replace(/\s+/g, ' ').trim())
  .filter((s) => s.length > 0);

describe('0016_drop_reference_material', () => {
  it('drops feedback_item.citation_reference_id', () => {
    expect(STATEMENTS).toContain(
      'ALTER TABLE public.feedback_item DROP COLUMN IF EXISTS citation_reference_id',
    );
  });

  it('drops the reference_material table', () => {
    expect(STATEMENTS).toContain('DROP TABLE IF EXISTS public.reference_material');
  });

  it('never cascades', () => {
    for (const stmt of STATEMENTS) {
      expect(stmt).not.toMatch(/\bCASCADE\b/i);
    }
  });

  it('deletes the notification type only when no notification uses it', () => {
    const del = STATEMENTS.find((s) => /^DELETE FROM public\.notification_type\b/i.test(s));
    expect(del).toBeDefined();
    expect(del).toMatch(/slug = 'reference-material-failed'/);
    expect(del).toMatch(/NOT EXISTS \( SELECT 1 FROM public\.notification n/);
  });

  it('touches no other table', () => {
    const tables = STATEMENTS.flatMap((s) =>
      [...s.matchAll(/\b(?:TABLE(?: IF EXISTS)?|FROM)\s+(public\.\w+)/gi)].map((m) => m[1]),
    );
    expect(new Set(tables)).toEqual(
      new Set([
        'public.feedback_item',
        'public.reference_material',
        'public.notification_type',
        'public.notification',
      ]),
    );
  });
});
