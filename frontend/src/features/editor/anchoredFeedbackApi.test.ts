import { describe, expect, it, vi } from 'vitest';

import { fetchFeedbackStatus } from './anchoredFeedbackApi';
import type { HttpClient } from '@/services';

function fakeClient() {
  const request = vi.fn(async (_path: string, opts: { schema: { parse: (v: unknown) => unknown } }) =>
    opts.schema.parse({ status: 'queued' }),
  );
  return { client: { request } as unknown as HttpClient, request };
}

describe('fetchFeedbackStatus', () => {
  it('scopes the status poll to rows written after requestedAt', async () => {
    const { client, request } = fakeClient();

    await fetchFeedbackStatus(client, 'doc-1', '2026-01-02T03:04:05.678Z');

    expect(request.mock.calls[0][0]).toBe(
      '/v1/documents/doc-1/feedback/status?since=2026-01-02T03%3A04%3A05.678Z',
    );
  });

  it('keeps the plain path without since', async () => {
    const { client, request } = fakeClient();

    await fetchFeedbackStatus(client, 'doc-1');
    await fetchFeedbackStatus(client, 'doc-1', null);

    expect(request.mock.calls.map((c) => c[0])).toEqual([
      '/v1/documents/doc-1/feedback/status',
      '/v1/documents/doc-1/feedback/status',
    ]);
  });
});
