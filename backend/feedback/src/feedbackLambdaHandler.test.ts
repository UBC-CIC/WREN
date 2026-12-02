/**
 * Handler-level tests for the feedback orchestrator routes.
 *
 * - GET /feedback?draftId= must be revalidated: a draft's rows are replaced
 *   when its debrief is regenerated, so an `immutable` cache serves stale items.
 * - POST /feedback returns the DB time the job was queued (`requestedAt`), and
 *   gives the reserved debrief slot back when the queue send fails.
 * - GET /feedback/status?since= counts only rows written after that time, so
 *   an earlier debrief of the same draft does not read as completed.
 */
import { jest } from '@jest/globals';

class TestUsageLimitReachedError extends Error {
  readonly code = 'USAGE_LIMIT_REACHED';
  constructor(message = 'limit reached') {
    super(message);
    this.name = 'UsageLimitReachedError';
  }
}
const reserveDebriefGeneration = jest.fn<(documentId: string, db: unknown) => Promise<number>>();
const releaseDebriefGeneration = jest.fn<(documentId: string, db: unknown) => Promise<number | null>>();
jest.mock('@wren/admin/lifetimeUsagePolicy', () => ({
  UsageLimitReachedError: TestUsageLimitReachedError,
  reserveDebriefGeneration,
  releaseDebriefGeneration,
}));

jest.mock('@wren/auth', () => ({
  bindCorsOrigin: jest.fn(),
  withCorsHeaders: (res: unknown) => res,
  rejectIfForgedAuthContext: jest.fn(async () => null),
  checkSubmissionAccess: jest.fn(async () => ({ ok: true })),
  submissionAccessDeniedResponse: jest.fn(),
}));

jest.mock('@wren/notification', () => ({
  publishNotificationEvent: jest.fn(async () => {}),
}));

const sqsSend = jest.fn<(command: unknown) => Promise<unknown>>();
jest.mock('@aws-sdk/client-sqs', () => ({
  SQSClient: jest.fn(() => ({ send: sqsSend })),
  SendMessageCommand: jest.fn((input: unknown) => ({ input })),
}));

const query = jest.fn<(sql: string, params?: unknown[]) => Promise<unknown[]>>();
const db = { query };
jest.mock('@wren/db-node', () => ({
  getDataAccess: jest.fn(async () => db),
  freezeEventLoopOnReturn: jest.fn(),
}));

// Import AFTER mocks are registered.
import { handler } from './lambda-handler.js';

const USER = '11111111-1111-4111-8111-111111111111';
const DOC = '22222222-2222-4222-8222-222222222222';
const DRAFT = '33333333-3333-4333-8333-333333333333';
const DOC_TYPE = '44444444-4444-4444-8444-444444444444';

const authorizer = {
  userId: USER,
  roles: JSON.stringify(['Student']),
  administeredDepartmentIds: '[]',
  grants: '[]',
};

type Result = { statusCode: number; headers?: Record<string, string>; body: string };

async function invoke(event: Record<string, unknown>): Promise<Result> {
  return (await handler(
    { requestContext: { authorizer }, ...event } as never,
    {} as never,
    () => {},
  )) as Result;
}

function statusEvent(since?: string): Record<string, unknown> {
  return {
    httpMethod: 'GET',
    resource: '/v1/documents/{documentId}/feedback/status',
    pathParameters: { documentId: DOC },
    queryStringParameters: since === undefined ? null : { since },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.FEEDBACK_QUEUE_URL = 'https://sqs.ca-central-1.amazonaws.com/123456789012/feedback';
  reserveDebriefGeneration.mockResolvedValue(1);
  releaseDebriefGeneration.mockResolvedValue(0);
  sqsSend.mockResolvedValue({});
});

describe('GET /feedback?draftId=', () => {
  it('asks the browser to revalidate instead of caching the draft feedback as immutable', async () => {
    query.mockImplementation(async (sql: string): Promise<unknown[]> => {
      if (sql.includes('SELECT owner_user_id FROM document')) return [{ owner_user_id: USER }];
      if (sql.includes('SELECT id FROM draft WHERE id = $1 AND document_id = $2')) return [{ id: DRAFT }];
      return [];
    });

    const res = await invoke({
      httpMethod: 'GET',
      resource: '/v1/documents/{documentId}/feedback',
      pathParameters: { documentId: DOC },
      queryStringParameters: { draftId: DRAFT },
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers?.['Cache-Control']).toBe('private, no-cache');
  });
});

describe('GET /feedback/status', () => {
  beforeEach(() => {
    query.mockImplementation(async (sql: string): Promise<unknown[]> => {
      if (sql.includes('SELECT owner_user_id FROM document')) return [{ owner_user_id: USER }];
      if (sql.includes('SELECT id FROM draft WHERE document_id = $1')) return [{ id: DRAFT }];
      if (sql.includes('FROM feedback_item')) {
        return sql.includes('created_at >=') ? [{ count: '0' }] : [{ count: '4' }];
      }
      return [];
    });
  });

  function countCall(): unknown[] | undefined {
    return query.mock.calls.find(([sql]) => sql.includes('FROM feedback_item'));
  }

  it('ignores rows written before ?since= so an earlier debrief does not read as completed', async () => {
    const since = '2026-01-02T03:04:05.678Z';
    const res = await invoke(statusEvent(since));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ status: 'queued', itemCount: 0, latestDraftId: DRAFT });
    expect(countCall()?.[1]).toEqual([DRAFT, since]);
  });

  it('keeps the plain count when ?since= is absent', async () => {
    const res = await invoke(statusEvent());

    expect(JSON.parse(res.body)).toEqual({ status: 'completed', itemCount: 4, latestDraftId: DRAFT });
    expect(countCall()?.[1]).toEqual([DRAFT]);
  });

  it('falls back to the plain count when ?since= is not a date', async () => {
    const res = await invoke(statusEvent('garbage'));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ status: 'completed', itemCount: 4, latestDraftId: DRAFT });
    expect(countCall()?.[1]).toEqual([DRAFT]);
  });
});

describe('POST /feedback', () => {
  beforeEach(() => {
    query.mockImplementation(async (sql: string): Promise<unknown[]> => {
      if (sql.includes('SELECT now() AS requested_at')) {
        return [{ requested_at: new Date('2026-01-02T03:04:05.678Z') }];
      }
      if (sql.includes('SELECT owner_user_id, document_type_id, name FROM document')) {
        return [{ owner_user_id: USER, document_type_id: DOC_TYPE, name: 'Memo' }];
      }
      if (sql.includes('SELECT id, version_number FROM draft WHERE document_id = $1')) {
        return [{ id: DRAFT, version_number: 1 }];
      }
      return [];
    });
  });

  const postEvent = {
    httpMethod: 'POST',
    resource: '/v1/documents/{documentId}/feedback',
    pathParameters: { documentId: DOC },
  };

  it('returns the DB time the job was queued as requestedAt', async () => {
    const res = await invoke(postEvent);

    expect(res.statusCode).toBe(202);
    const body = JSON.parse(res.body);
    expect(body.requestedAt).toBe('2026-01-02T03:04:05.678Z');
    expect(body.draftId).toBe(DRAFT);
    expect(body.status).toBe('queued');
    expect(sqsSend).toHaveBeenCalledTimes(1);
    expect(releaseDebriefGeneration).not.toHaveBeenCalled();
  });

  it('releases the reserved debrief slot when the queue send fails', async () => {
    sqsSend.mockRejectedValueOnce(new Error('sqs down'));
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const res = await invoke(postEvent);

    expect(res.statusCode).toBe(500);
    expect(reserveDebriefGeneration).toHaveBeenCalledTimes(1);
    expect(releaseDebriefGeneration).toHaveBeenCalledTimes(1);
    expect(releaseDebriefGeneration).toHaveBeenCalledWith(DOC, db);
    errorSpy.mockRestore();
  });
});
