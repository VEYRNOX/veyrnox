# Internal Security Audit — 2026-12-07
## Scope: RASP · WalletConnect · Hardware KEK · Auth Gates (Weekly)

> **Internal static-analysis pass.** Conducted by internal Claude specialist agents.
> Static code review only — no dynamic testing, no on-device verification.
> An independent third-party audit remains RECOMMENDED (see CLAUDE.md §Hard rules).

Conducted: 2026-12-07
Method: Static code analysis via parallel specialist agents (4 agents × 4 surfaces)
Branch audited: `origin/main` @ `3229307d6a3421b70aaa28de013498f7a0f8d4aa` (isolated worktree, branch `security-audit/2026-12-07`)
Status: **Findings only — nothing fixed. Do not mark anything verified without on-chain txid or on-device evidence.**

Deviations:
- All four `subagent_type` names resolved (`Penetration Tester` ×2, `Blockchain Security Auditor`, `Application Security Engineer`).
- The audited source is byte-identical to the 11-30 run (see below). Agents were therefore told to spot-check carried items and spend their effort on new issues, not to re-derive the whole carry list.
- No node_modules in the worktree; nothing was executed. Claims about SDK or platform internals are marked as inference.

Evidence labels: **[checked]** = the audit orchestrator also read the cited source. Everything else rests on one agent's read.

---

## Changes since last audit (8878d5fd..3229307d)

- **No source change anywhere.** `git diff --stat 8878d5fd 3229307d` touches one file: `docs/dependency-audits/dep-audit-2026-11-30.md` (#2994).
- The 11-30 audit itself audited `d7aa8fd6`; `d7aa8fd6..8878d5fd` adds only that report. So every audited file is the same as last week.
- Consequence: every carried finding is STILL PRESENT by construction. Nothing is FIXED and nothing is REGRESSED.

## CRITICAL / HIGH / MEDIUM / LOW findings

### CRITICAL
None.

### HIGH (all carried, all STILL PRESENT)

- **H-1** — Silent biometric fast path stores the raw DEK under a 30 s device-wide auth window. Re-confirmed at `AndroidBiometricCachePlugin.kt:566`, only native gate `rejectIfBlockTier` `:387`, JS-only gates `native.js:1304-1329`, default-on `fastpathUnlock.js:21`. **Note:** the "owner-accepted" comment at `AndroidBiometricCachePlugin.kt:324` rests on the feature being "opt-in OFF by default", which is false. The acceptance should be re-confirmed with the owner.
- **H-2** — WalletConnect EIP-712 shape check fails open. Re-confirmed (`typed-data.js:34,68`; `wcTypedLevel.js:119-127`). **Stronger impact evidence:** `_handleSignTypedData` (`WalletConnectProvider.jsx:475-554`) has no second factor, spend cap, Theft Protection or LIVE-token check; those apply only to `eth_sendTransaction` (`:619-733`). An EIP-3009 `TransferWithAuthorization` scored OK moves tokens with none of them. **Variant:** an `address[] spender` field also slips the backstop, because `:68` compares the type string exactly.
- **M-6a** — Real vs duress PIN unlock timing differs on unstamped KEK vaults. Re-confirmed: `usedFallback` is set only when `i > 0` (`kekProfiles.js:89-101`).
- **R-3** — Theft Protection's "biometric" accepts the device passcode (`biometric.js:150-171`). Not re-read this week; source unchanged.

### MEDIUM — new this week
None.

### MEDIUM — carried
N-D4 (re-confirmed; see below), N-B6, N-B7 (widened), N-B8, R-1, R-2, R-4 to R-12 (R-12 widened), M-1 to M-5, M-6b/c, M-7 to M-15, L-1, L-2. Full descriptions and fixes: `docs/audit-2026-11-30-weekly.md`.

- **N-D4 re-confirmed and scope confirmed.** The duress PIN is cached (`WalletProvider.jsx:2265`), read back with no prompt (`:2303-2307` → `biometricUnlock.js:471-506`), unlock runs with `skipBiometric:true` (`:2317`). A cancel of the KEK sheet passes `native.js:464-466` untagged, misses the tag check at `WalletProvider.jsx:1839`, reaches `resolveDeniabilityUnlock` (`:1871`). The M2c tagging (`native.js:1432`) does not help: the M2c wrap is written only when `requireBiometric` is true (`native.js:1453-1469`), which the PIN cohort, the only one with decoy Face ID, never sets. Keep MEDIUM.
- **N-B7 widened:** `formatTypedValue` renders anything 6+ levels deep as "…" (`typed-data.js:217`), while the authority walk has no depth limit. Signed content can be hidden below depth 6.
- **R-12 widened (inference on L2 fee model):** L2 fee ceilings are 200 gwei (`fees.js:30-33`). On OP Stack chains the tip is charged, so a dApp can burn up to ~0.2 ETH per request at a 1M gas limit. Also: an unparseable but truthy `maxFeePerGas` skips both the fallback at `WalletConnectProvider.jsx:786` and the clamp (`fee.js:62-76`).
- **M-10 widened:** bidi/control characters are also unstripped in typed-data `domain.name` (`typed-data.js:232`) and message string values (`:203`).

### LOW — new this week

| ID | Area | Finding | Where | Fix |
|---|---|---|---|---|
| N-B11 | WC | **Daily spend cap fails open when the history read fails.** The catch sets `history = []`; the comment says history "feeds risk signals, not the cap gate", which is false: `history` goes into `evaluateSendAgainstLimits`, and the daily cap sums it. LOW only because R-9 means WC sends are not recorded anyway; **rises to MEDIUM once R-9 is fixed.** I4/I5. **[checked]** | `WalletConnectProvider.jsx:1183-1196,676-682`; `txLimits.js:76-87,120-127` | Treat a failed history read as `limitsUnavailable` when any limit has a `daily_limit`; fix the comment |
| N-C8 | KEK | **Failed enrollment can delete the hardware key after the KEK-wrapped vault was written.** `safeWriteVault` writes, then reads back and throws `VAULT_WRITE_VERIFY_FAILED` on mismatch; the `enrollKek` catch always calls `clearHardwareCredential()`. If `set()` succeeded, the stored vault holds a `kekWrap` under a deleted key: seed restore only. Needs a storage fault (inference). **[checked]** | `native.js:253-262,1879,1907-1925` | In the catch, re-read the vault; if it has a `kekWrap`, restore the original blob and verify before clearing |
| N-C9 | KEK | `unwrapDek` decodes the IV before its `try`, so a malformed IV throws an uncoded `InvalidCharacterError` instead of `KEK_UNWRAP_FAILED`. Consistent for every PIN (no oracle); same class as M-6c (may count toward the wipe counter, inference). Needs vault write access. **[checked]** | `kek.js:349-352`; `kekProfiles.js:103-104` | Move the decode inside the `try` |
| N-C10 | KEK | Comment says vault Keychain items "require a device passcode"; code sets `whenUnlockedThisDeviceOnly` for palera1n compatibility. KEK items themselves use `whenPasscodeSetThisDeviceOnly`. I4 honesty. | `native.js:290-298`; `HardwareKekPlugin.m:163,506` | Correct the comment, or revisit whether jailbreak compatibility should set this |
| N-A8 | RASP | `@JvmSynthetic` comment claims helpers become invisible to Frida via `access$N` mangling. Wrong: it only sets ACC_SYNTHETIC. `isBlockTier` is `internal` (public in bytecode, `isBlockTier$app_release`) and `earlyCheck` is public `@JvmStatic`; both kept by `proguard-rules.pro:35-38`. A published LSPosed module could hook one stable name and disable the native backstop for HardwareKek, VeyrnoxEnclave and BiometricCache (inference on Frida/R8). **[checked]** comment and modifier only. | `RaspIntegrityPlugin.kt:166-172,927-928` | Correct the comment; make the backstop private/obfuscated |
| N-A9 | RASP | A tripped probe canary (`PROBE_CANARY_FAILED`) is positive hook evidence, but the JS catch discards the reject code and returns UNAVAILABLE → overridable WARN (via M-1), and never arms the hard-signal latch. On iOS the `@catch` around C calls cannot fire. **[checked]** JS side. | `nativeProbe.js:182-185`; `.kt:131-149`; `.m:123-138` | Map `PROBE_CANARY_FAILED` to `hooked:true` and arm the latch |
| N-D8 | Auth | Seed copy uses `navigator.clipboard.writeText`, which cannot set iOS `localOnly`/expiry or Android `EXTRA_IS_SENSITIVE`. With Handoff on, the phrase likely syncs via Universal Clipboard (I1); the 30 s wipe cannot reach other devices (inference). | `copySecret.js:84`; `SeedGrid.jsx:82` | Native clipboard write with those flags, or drop seed copy on native |
| N-D9 | Auth | Only primary unlocks await a legacy/pad re-encrypt (an extra Argon2id) before `setUnlocked`; the decoy branch never does. One-shot timing tell after upgrade; in steady state the `void saveVaultContents` overlaps verifier capture (possible null verifier on the real wallet only). Equalizer tests stub `saveVaultContents`. Unmeasured. | `WalletProvider.jsx:2016-2048,2062-2089,2186`; `unlockTimingEqualizer.h1.test.jsx:23,89` | Re-persist after verifier capture, off the visible path; model it in the timing ledger |

### INFO — new this week
- **N-C11** M2c errors map `LAError.Code(rawValue:)` without checking `nsError.domain` (`EnclaveKeyService.swift:244`). UX/log only; all M2c unwrap errors fail closed (`native.js:1431-1432`).
- **N-C12** `native.js:1362,1390` check `KEY_PERMANENTLY_INVALIDATED`, which the plugin never rejects with (it resolves `null`, `AndroidBiometricCachePlugin.kt:413-417`). Dead branch.

### LOW — restored (dropped when their IDs were reused)

| ID | Origin | Finding | Where |
|---|---|---|---|
| R-13 | 09-14 L-3 | Argon2id OOM during step-up returns `false` and counts as a wrong PIN; uses re-auth attempts and calls `lock()` at the cap. Fails closed, not honest. | `credentialVerifier.js:128-133,159-165`; `WalletProvider.jsx:1588-1592`; `useRevealWithReauth.jsx:117-133` |
| R-14 | 09-28 L-10 | Plaintext PIN kept in `sessionUnlockSecretRef` all session and never read (written at `:1116,1169,1718,2102`, only nulled elsewhere). **[checked]** | `WalletProvider.jsx:419` |
| R-15 | 10-05 L-11 | Background blur/hidden events use up `copySecret`'s 8 wipe retries. | `copySecret.js:106-111,155-166` |

### LOW — widened or corrected
- **N-C4 widened:** a RASP block from `getHardwareFactor` maps to `NO_HARDWARE_FACTOR` (`hardware.js:264-268`), which triggers the lockout fallback (`native.js:464-485`) and an extra OS sheet before the misleading "key lost" message.
- **N-C7 widened (inference):** if `unenrollKek`'s `clearHardwareCredential()` throws after the bare vault is written (`native.js:1960-1961`), the KEK alias survives over a PIN-only vault and `getSecretUnauth` (`.kt:224`) keeps releasing the cached PIN.
- **N-A6 widened:** the iOS native KEK backstop uses the short early list (`.m:601-613`), missing TweakInject, libhooker, substitute, cynject and SSLKillSwitch, and has no Frida-port probe. Impact only once JS is bypassed.
- **M-3 / N-A1 correction (inference on package visibility):** `checkThirdPartyKeyboard` (`.kt:726`) probably works. `checkAccessibilityService` fails open only because it re-queries `pm.getApplicationInfo` (`.kt:648-651`) when `serviceInfo.applicationInfo` is already in hand: a one-line fix. `checkMockLocation` stays dead.
- **L-6 note:** WebCrypto HKDF at `kek.js:245-250` breaks the CLAUDE.md rule "Key derivation via @noble/@scure (never Web Crypto)". Report it as a rule breach.
- **L-13:** one more stale comment, `compose.js:14-18` ("HELD") vs `:3`.
- **N-B5 (pending SDK verification, inference):** if SignClient rejects methods outside the approved namespace (`session.js:247-251`) before `session_request`, the unknown-method path is unreachable and this is INFO.
- **N-C3:** accurate and documented in code; candidate to retire to INFO.

## Status vs prior audit (2026-11-30)

| Prior finding | Status |
|---|---|
| All H, M, R, L, N-* items in the 11-30 open-ID index | STILL PRESENT (source unchanged) |
| Spot-re-read this week | H-1, H-2, M-1, M-2, M-3, M-4, M-6a, M-7, M-8, M-12, R-5, R-12, N-A5, N-C1, N-C7, N-D4, N-D6, L-11 |
| FIXED | None |
| REGRESSED | None |
| NEW | N-A8, N-A9, N-B11, N-C8, N-C9, N-C10, N-D8, N-D9 (LOW); N-C11, N-C12 (INFO) |
| RESTORED | R-13, R-14, R-15 (LOW) |
| Re-rating | None applied. H-1 owner acceptance to re-confirm; N-B11 rises with R-9 |

## Open-ID index (carry all of these next week)

H-1, H-2, M-1 to M-5, M-6a/b/c, M-7 to M-15, R-1 to R-15, L-1 to L-8, L-10 to L-17, N-A3 to N-A9, N-B1 to N-B11, N-C1 to N-C12, N-D1 to N-D9.

## INFO / PASS

Read-confirmed this week, not device-verified.

- **Gate field:** every chokepoint reads `proceedAllowed` (`presignOrReject.js:28`, `presignGateOrReject.js:66`, `WalletConnectProvider.jsx:406`, `CryptoSigning.jsx:64`, `replacement.js:466`, `TokenApprovals.jsx:204`, `SendCrypto.jsx:1509`). `gate.blocked`/`.sentence` reads at `TokenApprovals.jsx:226-227` are on `sensitiveGate()` results, which return those fields.
- **Fail-open:** no probe error, timeout or malformed shape yields ALLOW. Worst case WARN; chain throw, unknown tier → BLOCK.
- **Tamper cert:** injected at `build.gradle:52`; blank fails closed (`.kt:829-832`); release guard (`build.gradle:366-400`) rejects blank, malformed, debug and upload fingerprints.
- **WalletConnect:** `presignGateOrReject` in all three signing handlers (`:420,486,580`) and session approval (`:1043`); v1/v3 typed data blocked (`router.js:48-55`); chainId bound at enqueue (`:993-1007`) and sign time (`:527-546`); topic-to-session binding (`:1095-1112`); every Permit, including domainless, refused.
- **KEK (I6):** ordered HKDF(H‖C) with the right domain (`kek.js:72,238-240`); H, C, ikm, KEK, DEK, salt zeroed in `finally`; enrollment invalidation on every auth-bound key; biometric-only key auth, no DEVICE_CREDENTIAL; per-use CryptoObject timeout 0 for the KEK key; SOFTWARE/UNKNOWN tiers refused.
- **Auth:** `captureVerifierSafe` never throws; `verifyCredential` constant-time and fail-closed (but not fail-honest, see R-13); PinPad disabled while busy; decoy biometric cache cleared on duress removal.

## Priority order

1. **N-D4** — small fix, no-auth access to the decoy wallet.
2. **H-2** — allowlist typed-data types; impact now shown to bypass every send-side control.
3. **H-1** — raw-DEK fast path; re-confirm the owner acceptance, which rests on a false default.
4. **R-3 with R-4, R-8, R-2** — Theft Protection as one work item.
5. **N-B6, then R-9 with N-B11** — fix N-B11 in the same PR as R-9, or the cap fails open on a read error.
6. **N-C8** — make enrollment rollback non-destructive.
7. **M-11** — delete the temporary NSLog block.
8. **Owner decisions:** R-5, R-7, L-2, N-D1, N-A7, H-1 acceptance.
