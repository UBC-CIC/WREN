import { describe, expect, it, vi } from 'vitest';

import { feedbackPath, isUsableDraftId, regenerateDebrief } from './debriefApi';
import type { HttpClient } from '@/services';

describe('isUsableDraftId', () => {
  it('rejects the empty-debrief sentinel', () => {
    expect(isUsableDraftId('none')).toBe(false);
    expect(isUsableDraftId('NONE')).toBe(false);
    expect(isUsableDraftId('')).toBe(false);
    expect(isUsableDraftId(null)).toBe(false);
    expect(isUsableDraftId(undefined)).toBe(false);
  });

  it('accepts a real draft id', () => {
    expect(isUsableDraftId('536a86c8-953a-4749-8ecf-e359951d6f92')).toBe(true);
  });
});

describe('feedbackPath', () => {
  it('omits draftId=none so Postgres never sees a non-uuid', () => {
    expect(feedbackPath('doc-1', 'none')).toBe('/v1/documents/doc-1/feedback');
    expect(feedbackPath('doc-1')).toBe('/v1/documents/doc-1/feedback');
  });

  it('includes a real draft id', () => {
    const draftId = '536a86c8-953a-4749-8ecf-e359951d6f92';
    expect(feedbackPath('doc-1', draftId)).toBe(
      `/v1/documents/doc-1/feedback?draftId=${draftId}`,
    );
  });
});

describe('regenerateDebrief', () => {
  function clientReturning(body: Record<string, unknown>) {
    const request = vi.fn(
      async (_path: string, opts: { schema: { parse: (v: unknown) => unknown } }) =>
        opts.schema.parse(body),
    );
    return { request } as unknown as HttpClient;
  }

  it('passes through the DB time the job was queued', async () => {
    const client = clientReturning({
      jobId: 'job-1',
      status: 'queued',
      draftId: 'draft-9',
      requestedAt: '2026-01-02T03:04:05.678Z',
    });
    await expect(regenerateDebrief(client, 'doc-1')).resolves.toEqual({
      draftId: 'draft-9',
      requestedAt: '2026-01-02T03:04:05.678Z',
    });
  });

  it('returns null requestedAt when an older backend omits it', async () => {
    const client = clientReturning({ jobId: 'job-1', status: 'queued', draftId: 'draft-9' });
    await expect(regenerateDebrief(client, 'doc-1')).resolves.toEqual({
      draftId: 'draft-9',
      requestedAt: null,
    });
  });
});
