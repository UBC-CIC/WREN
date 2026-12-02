import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guard for the debrief refund grant. The feedback engine releases the debrief
 * slot of a job that failed for system reasons; it must get UPDATE on the
 * debrief_generation_count column only, never table-wide UPDATE on document.
 */
const SQL = readFileSync(
  join(__dirname, 'migrations', '0015_feedback_engine_debrief_refund_grant.sql'),
  'utf8',
);
const STATEMENTS = SQL.replace(/--[^\n]*/g, '')
  .split(';')
  .map((s) => s.trim())
  .filter((s) => s.length > 0);
const GRANTS = STATEMENTS.filter((s) => /^GRANT\b/i.test(s));

describe('0015_feedback_engine_debrief_refund_grant', () => {
  it('fails loudly when the engine role does not exist', () => {
    expect(SQL).toMatch(/pg_roles WHERE rolname = 'wren_feedback_engine'/);
    expect(SQL).toMatch(/RAISE EXCEPTION/);
  });

  it('grants UPDATE on debrief_generation_count only', () => {
    expect(GRANTS).toEqual([
      'GRANT UPDATE (debrief_generation_count) ON public.document TO wren_feedback_engine',
    ]);
  });

  it('grants no table-wide UPDATE on document', () => {
    for (const stmt of GRANTS) {
      expect(stmt).not.toMatch(/UPDATE\s+ON\s+(TABLE\s+)?public\.document\b/i);
    }
  });

  it('names no other role or table', () => {
    for (const stmt of GRANTS) {
      const target = stmt.match(/\bON\s+(?:TABLE\s+)?([\w.]+)\s+TO\s+(.+)$/is);
      expect(target?.[1]).toBe('public.document');
      expect(target?.[2].trim()).toBe('wren_feedback_engine');
    }
  });
});
