import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { safeErrorMessage } from '../safeErrorMessage.js';

const here = dirname(fileURLToPath(import.meta.url));

describe('safeErrorMessage', () => {
  it.each([
    'I3: no egress in deniability session',
    'I3: no egress in deniability or demo session',
    'I3_DENIABILITY_ACTIVE',
    'FEE_ESTIMATE_SUPPRESSED_DENIABILITY',
    'BUY_DENIABILITY_BLOCKED',
  ])('replaces the internal guard error %s with the fallback', (message) => {
    expect(safeErrorMessage(new Error(message), 'Send failed')).toBe('Send failed');
  });

  it('keeps an ordinary error message', () => {
    expect(safeErrorMessage(new Error('insufficient funds for gas'), 'Send failed')).toBe('insufficient funds for gas');
    expect(safeErrorMessage(new Error('token API3 feed unavailable'), 'Send failed')).toBe('token API3 feed unavailable');
  });

  it('uses the fallback when there is no usable message', () => {
    for (const err of [undefined, null, {}, new Error(''), { message: 42 }]) {
      expect(safeErrorMessage(err, 'Send failed')).toBe('Send failed');
    }
  });
});

describe('SendCrypto error toasts cannot name a deniability session', () => {
  const code = readFileSync(resolve(here, '../../pages/SendCrypto.jsx'), 'utf8');

  it('never passes a raw error message to a toast', () => {
    expect(code).not.toMatch(/toast\.error\(\s*err\??\.message/);
    expect(code.match(/toast\.error\(safeErrorMessage\(err,/g)).toHaveLength(2);
  });

  it('has no toast copy that mentions demo, decoy or deniability', () => {
    const toastLiterals = code.match(/toast\.\w+\(\s*(['"`])(?:(?!\1).)*\1/g);
    expect(toastLiterals.length).toBeGreaterThan(0);
    expect(toastLiterals.filter((c) => /deniab|decoy|demo/i.test(c))).toEqual([]);
  });
});
