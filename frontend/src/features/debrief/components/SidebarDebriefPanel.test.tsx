/**
 * Wiring tests for `<SidebarDebriefPanel>`: the panel passes the POST's
 * `requestedAt` to the page (so its status poll ignores an earlier debrief of
 * the same draft), and listens for debriefReady during every generation so a
 * failed page-initiated job (itemCount=0) ends the wait.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

import { SidebarDebriefPanel } from './SidebarDebriefPanel';
import { useDebriefSubscription } from '../useDebriefSubscription';

const mutateAsync = vi.fn();

vi.mock('@/features/dashboard/useDashboard', () => ({
  useDocuments: () => ({ data: [] }),
  useWritingTypes: () => ({ data: [] }),
  useOrganizations: () => ({ data: [] }),
}));

vi.mock('../useDebrief', () => ({
  useAiDebrief: () => ({ data: undefined, isLoading: false, isError: false, isSuccess: true }),
  useDebriefHistory: () => ({ data: [], isSuccess: true, isError: false }),
  useRegenerateDebrief: () => ({ mutateAsync, isPending: false, isError: false, error: null }),
  useSectionApplicability: () => ({ data: undefined }),
}));

vi.mock('../useDebriefSubscription', () => ({ useDebriefSubscription: vi.fn() }));

const subscription = vi.mocked(useDebriefSubscription);

function renderPanel(children: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>);
}

function lastSubscriptionCall() {
  const calls = subscription.mock.calls;
  return calls[calls.length - 1];
}

describe('SidebarDebriefPanel generation wiring', () => {
  beforeEach(() => {
    subscription.mockClear();
    mutateAsync.mockReset();
  });

  it('listens for debriefReady while the page is generating', () => {
    renderPanel(<SidebarDebriefPanel environmentId="doc-1" isGenerating />);

    expect(lastSubscriptionCall()).toEqual(['doc-1', true, expect.any(Function), null]);
  });

  it('passes requestedAt to the page and filters events to the queued draft', async () => {
    mutateAsync.mockResolvedValue({ draftId: 'draft-9', requestedAt: '2026-01-02T03:04:05.678Z' });
    const onFeedbackQueued = vi.fn();
    renderPanel(<SidebarDebriefPanel environmentId="doc-1" onFeedbackQueued={onFeedbackQueued} />);

    await userEvent.click(screen.getByRole('button', { name: 'Regenerate AI Debrief' }));

    await waitFor(() => {
      expect(onFeedbackQueued).toHaveBeenCalledWith('2026-01-02T03:04:05.678Z');
    });
    await waitFor(() => {
      expect(lastSubscriptionCall()).toEqual(['doc-1', true, expect.any(Function), 'draft-9']);
    });
  });

  it('reports a failed generation when debriefReady carries itemCount 0', () => {
    const onGenerationFailed = vi.fn();
    renderPanel(
      <SidebarDebriefPanel environmentId="doc-1" isGenerating onGenerationFailed={onGenerationFailed} />,
    );

    const onComplete = lastSubscriptionCall()[2];
    act(() => onComplete(0));

    expect(onGenerationFailed).toHaveBeenCalledTimes(1);
  });
});
