// @ts-nocheck
// The Solana page reads its balance automatically on mount. In a decoy session
// the provider guard throws "I3: no egress in deniability session"; rendering it
// told a coercer the wallet is a decoy. A decoy must look like a network failure.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const getBalanceSol = vi.fn();
vi.mock('@/wallet-core/sol/provider', () => ({ getBalanceSol: (...a) => getBalanceSol(...a) }));
vi.mock('@/lib/useAdvisorSnapshot', () => ({ useAdvisorSnapshot: () => {} }));
vi.mock('@/lib/WalletProvider', () => ({
  useWallet: () => ({
    solAccount: { address: 'So11111111111111111111111111111111111111112' },
    deriveSol: () => {},
    isLocked: false,
  }),
}));

const { default: SolanaTokens } = await import('../SolanaTokens.jsx');

async function renderedFailure(message) {
  getBalanceSol.mockRejectedValue(new Error(message));
  const { container } = render(<MemoryRouter><SolanaTokens /></MemoryRouter>);
  await waitFor(() => expect(container.querySelector('p.text-destructive')).not.toBeNull());
  const text = container.textContent;
  cleanup();
  return text;
}

afterEach(cleanup);

describe('SolanaTokens — balance failure is not a deniability tell (I3)', () => {
  it('shows a decoy session exactly what a real session shows on a network failure', async () => {
    const real = await renderedFailure('503 Service Unavailable');
    const decoy = await renderedFailure('I3: no egress in deniability session');
    expect(decoy).toBe(real);
    expect(decoy).not.toMatch(/deniab|decoy|I3:/i);
  });
});
