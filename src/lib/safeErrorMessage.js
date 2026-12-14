// Text safe to show a user for a caught error.
//
// Deniability guards throw internal strings ("I3: no egress in deniability
// session", "..._DENIABILITY_..."). Rendering one in a decoy or hidden session
// tells a coercer exactly what they are looking at, so those collapse to the
// caller's ordinary failure copy. Other messages pass through unchanged.
//
// A caller whose real-session message would differ from its fallback still lets
// the two be told apart. Where that matters, render fixed copy for EVERY failure
// instead (see FeeSelector and SolanaTokens).
const INTERNAL_GUARD = /^I3[:_]|deniab/i;

/**
 * @param {unknown} err
 * @param {string} fallback
 * @returns {string}
 */
export function safeErrorMessage(err, fallback) {
  const message = /** @type {{ message?: unknown } | null | undefined} */ (err)?.message;
  if (typeof message !== 'string' || !message || INTERNAL_GUARD.test(message)) return fallback;
  return message;
}
