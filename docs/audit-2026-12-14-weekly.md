# Internal Security Audit — 2026-12-14
## Scope: RASP · WalletConnect · Hardware KEK · Auth Gates (Weekly)

> **Internal static-analysis pass.** Conducted by internal Claude specialist agents.
> Static code review only — no dynamic testing, no on-device verification.
> An independent third-party audit remains RECOMMENDED (see CLAUDE.md §Hard rules).

Conducted: 2026-12-14
Method: Static code analysis via parallel specialist agents (4 agents × 4 surfaces)
Branch audited: `origin/main` @ `04e8b609f7735d4a5b966433568c6e7ecb6395af` (isolated worktree, branch `security-audit/2026-12-14`)
Status: **Findings only — nothing fixed. Do not mark anything verified without on-chain txid or on-device evidence.**

Deviations:
- All four `subagent_type` names resolved (`Penetration Tester` ×2, `Blockchain Security Auditor`, `Application Security Engineer`).
- No `node_modules` in the worktree; nothing was executed. Some agents fetched public upstream docs or source (Google Play Integrity, Capacitor). The orchestrator read `CapacitorBridge.swift` 8.6.2 from the primary checkout's `node_modules` (read-only).

Evidence labels: **[checked]** = the orchestrator also read the cited source. Everything else rests on one agent's read.

---

## Read this first

Five new HIGH findings, all in code that has not changed for at least two weeks: earlier passes did not look there, and two of their PASS notes were wrong (see N-B12 and N-A4).

Two of them rest on inference about platform behaviour and can each be settled by a short device check:

1. **Android (N-A10):** open the RASP Security page on a clean phone running the store build. `integrity_unavailable` supports the finding; `clean` refutes it.
2. **iOS (N-C13):** fresh install on an iPhone, create a wallet with biometrics enrolled, and see whether the Hardware KEK enrollment screen appears. `docs/Feature-Status.md:1167-1198` records an auto-enrollment on TestFlight 1.0.1(45), which conflicts with the code reading.

## Changes since last audit (3229307d..04e8b609)

- **No app source change.** Changes are dependencies, CI workflows, one patch rename and docs.
- `@capacitor/android` 8.5.2 → 8.6.2 (patch renamed to match; no effect found on RASP).
- `@walletconnect/core`, `utils`, `sign-client` 2.26.0 → 2.26.1.
- `@reown/appkit-common` ^1.8.24 → ^2.0.0 (major). No `src` file imports it and the `@reown/appkit*` packages keep a nested 1.8.24, so the root copy looks unused (INFO: revert or drop).
- Also `@sentry/react`, `@supabase/supabase-js` and tooling minors; `ios/Gemfile.lock`.

## CRITICAL / HIGH / MEDIUM / LOW findings

### CRITICAL
None.

### HIGH — new

**N-B12 — WalletConnect teardown never runs on lock (I3, I4). [checked]**
`destroyWalletConnect()` has one caller, an effect with no cleanup at `WalletConnectProvider.jsx:1032-1040`. The provider is mounted only by the `/walletconnect` page (`pages/WalletConnect.jsx:418`), and `WalletEntry.jsx:1645-1652` renders `<Outlet />` only while unlocked. So on lock the provider unmounts before the effect can see `isUnlocked=false`, or it was never mounted. `lock()` does not call it and no `APP_LOCK_EVENT` listener does.
- The client singleton and the real wallet's sessions survive into a duress unlock (relay socket behaviour is SDK inference).
- If the decoy user then opens `/walletconnect`, the `:1033` branch runs and calls `disconnectSession` for every real session: relay traffic about real sessions, sent from the decoy session, visible to the dApp.
- No fund loss path found (signing handlers need the mounted provider).
- The claims at `session.js:324-339` and `Provider:1028-1031` are wrong, as is the earlier PASS "teardown gates on lock/deniability" (`docs/audit-2026-07-20-weekly.md:394`).
- **Fix:** tear down from `lock()` or a module-level `APP_LOCK_EVENT` listener; close the relayer transport; never publish disconnects from a deniability session. Test by unmounting on lock (current tests only mock the function).

**N-D10 — The critical-action second factor can be removed without the second factor (I4). [checked]**
- Biometric or passkey factor: switched off with no credential (`components/security/TwoFactorSettings.jsx:145-158`, `pages/BiometricAuth.jsx:133-142, 246-260`; "Remove passkey" too, `:280-286`).
- Action Password: removed or replaced with the PIN alone (`TwoFactorSettings.jsx:79-103`, `WalletProvider.jsx:1357-1420`); the old Action Password is never asked for.
- The UI copy at `i18n/locales/en/wallet.json:248` says someone who saw the PIN still cannot do these actions. They can.
- **Fix:** disable, remove and replace must pass the currently active factor. Seed restore stays the forgotten-password path. If PIN-only removal is intentional, the copy must change.

**N-A10 — Android Play Integrity may never return a verdict (I4). [checked: code; token format is inference]**
`PlayIntegrityPlugin.kt` uses the classic API, and `PlayIntegrityJwsVerifier.kt:100-101` rejects any token that is not 3 segments. Google documents classic tokens as a JWE wrapping a JWS (5 segments), with client-side decryption unsupported. If so, every Android verdict is `{available:false}` → `INTEGRITY_UNAVAILABLE` → WARN with `'sign'` blocked (`degrade.js:226`). Then on every native Android primary session, from the code:
- WalletConnect signing and session approval refused; token revoke, replacement tx and CryptoSigning refused.
- Theft Protection, if on, refuses every unlock (R-2).
- Biometric fast path never populates (so H-1 is dormant on Android — **do not downgrade it**, a fix re-arms it).
- Every Send shows the integrity WARN plus biometric.

Contradicts the refutation in `docs/audit-2026-07-15-rasp-multi-tool-cycle.md`.
- **Fix:** verdict decoding needs a server (an I5 decision for the owner), or honest-disable the Android leg and treat it as neutral. Do this only after the device check.

**N-C13 — iOS does not register `VeyrnoxEnclave`, so the mandatory Hardware KEK gate never appears (I4). [checked: code; not device-confirmed]**
Capacitor registers iOS plugins only from `packageClassList` (`CapacitorBridge.swift registerPlugins()`). `VeyrnoxEnclavePlugin` lives in the local `CapApp-SPM` package, is absent from `LOCAL_IOS_PLUGIN_CLASSES` (`scripts/register-local-ios-plugins.mjs:29`), and nothing calls `registerPluginInstance`. So `isHardwareKeyAvailable()` rejects, `native.js:130-135` returns false, and `useKekEnrollmentGate.js:194-196` returns early. New and restored iOS vaults would stay PIN-only unless the user enrolls in Settings (which uses the registered `HardwareKek` plugin), with no notice.
- Apparently since #1750; unit tests mock the plugin.
- **Fix:** base iOS eligibility on a probe in a registered plugin. **Do not simply register the class — see N-C14.**

### HIGH — carried (all STILL PRESENT)

- **H-1** — Silent biometric fast path stores the raw DEK under a 30 s device-wide auth window (`AndroidBiometricCachePlugin.kt:546-575`). The "owner-accepted" comment still rests on a default that is false; re-confirm with the owner.
- **H-2** — WalletConnect EIP-712 shape check fails open (`typed-data.js`, `wcTypedLevel.js`).
- **M-6a** — Real vs duress PIN unlock timing differs on unstamped KEK vaults (`kekProfiles.js:101`).
- **R-3** — Theft Protection's "biometric" accepts the device passcode. Not re-read this week; source unchanged.

### MEDIUM — new

**N-C14 — Registering the Enclave plugin would silently strip the KEK (latent; HIGH or worse if activated).** All M2c flags are on. After a biometric unlock `native.js` rewrites the vault as `{wrap:'enclave-v1', hw}`, but `hasVaultKekWrap`, `saveVaultContents`, `changePassword`, `enrollKek` and `unenrollKek` parse only the outer record. `WalletProvider.jsx:2019-2048` then writes a PIN-only vault. Unreachable today only because of N-C13. Related I4: comments say the flags were ungated "after device verification (PR #1152 / f518ba57)", but `docs/audit-triage/m2c-enclave-device-test.md` still says NOT RUN. **Fix:** route every KEK read/write through `_readInnerVaultBlob` and re-wrap, or remove M2c.

### MEDIUM — carried
N-D4, N-B6, N-B7, N-B8, R-1, R-2, R-4 to R-12, M-1 to M-5, M-6b/c, M-7 to M-15, L-1, L-2. Full descriptions: `docs/audit-2026-11-30-weekly.md` and `docs/audit-2026-12-07-weekly.md`.

- **M-12 stronger (SDK inference):** `session.js:121` maps `session_request_expire` to `session_expire`, whose payload has no `topic`, so the filter at `Provider:1018` removes nothing and an expired request stays approvable.
- **M-14** is moot while N-A10 holds.

### LOW — new

| ID | Area | Finding | Where | Fix |
|---|---|---|---|---|
| N-A11 | RASP | Frida port probe in the Android launch gate runs `Socket.connect` on the main thread; the exception becomes `false` (platform inference) | `MainActivity.java` → `RaspIntegrityPlugin.kt:903,952-954,1002` | Connect on a worker thread with bounded join |
| N-B13 | WC | Attested `verified.origin` never checked against the known-bad list, only the self-declared URL; `isScam` covers part (field shape inference) | `Provider:1067-1070`; `session.js:225` | Check both |
| N-C15 | KEK | `--uitest-fresh-install` wipe switch not `#if DEBUG`, ships in release. Needs launch-argument control (inference) | `ios/App/App/AppDelegate.swift` | Compile in DEBUG only |
| N-D11 | Auth | A Theft Protection refusal leaves decrypted seeds in `containerRef` on the lock screen; no timer armed | `WalletProvider.jsx:1943,1972`; `WalletEntry.jsx:1142-1145` | Gate before assigning, or `lock()` on throw |
| N-D12 | Auth | Changing the PIN silently disarms Face-ID-to-decoy (I4) | `WalletProvider.jsx:1716` | Keep the decoy cache or tell the user |
| N-D13 | Auth | Cancelling a step-up prompt resets the 5-attempt cap | `TwoFactorGate.jsx:51`; `useRevealWithReauth.jsx:67-81` | Hold the count in the provider |
| N-D14 | Auth | Nothing checks duress or panic PIN differs from the real PIN; a matching panic PIN never wipes. UI warns; two comments are wrong | `DuressPin.jsx:239-240`; `PanicWipe.jsx:211-212`; `WalletProvider.jsx:2517`; `panic.js:735` | Verify against the session verifier |

### LOW — carried
All LOW items in the index below. Re-read this week:
- **N-A4 (evidence upgrade):** the Android block screen calls `super.onCreate(null)`, and `BridgeActivity.onCreate` still builds the bridge, so JS runs beneath the dialog with FLAG_SECURE skipped (`MainActivity.java:32-36`). The PASS at `docs/audit-2026-07-20-weekly.md:381` and the source comment are wrong.
- L-6, L-7, N-C7, N-C8, N-C9, N-C10, N-C12, N-D6, N-D8, N-D9, N-B11, R-9 to R-15, N-A5, N-A6, N-A8, N-A9: still present.

### INFO — new
- **N-D15** `setHiddenWallet2faMode` has no UI caller, so `HiddenWallet2faGate` looks unreachable. Honest-disable or delete.
- WalletConnect requests arriving while the user is on another route reach no listener (fails closed, silently).
- `@reown/walletkit` 1.6.0 uses nested `core`/`sign-client` 2.25.0 while `session.js:103` injects root `Core` 2.26.1 (pre-existing).
- Native log-redaction patch list omits `AndroidBiometricCache` and `VeyrnoxEnclave`; `loggingBehavior: "none"` covers it.
- `docs/Feature-Status.md:1034` still describes the fixed `gate.blocked` defect as open.

## Status vs prior audit (2026-12-07)

| Prior finding | Status |
|---|---|
| All IDs in the 12-07 open-ID index | Carried as STILL PRESENT (app source unchanged; only those named above were re-read) |
| FIXED | None |
| REGRESSED | None |
| NEW | N-A10, N-B12, N-C13, N-D10 (HIGH); N-C14 (MEDIUM); N-A11, N-B13, N-C15, N-D11 to N-D14 (LOW); N-D15 (INFO) |

## Open-ID index (carry all of these next week)

H-1, H-2, M-1 to M-5, M-6a/b/c, M-7 to M-15, R-1 to R-15, L-1 to L-8, L-10 to L-17, N-A3 to N-A11, N-B1 to N-B13, N-C1 to N-C15, N-D1 to N-D15.

## INFO / PASS

Read-confirmed by the agents, not device-verified.

- **Gate field:** every signing chokepoint checked reads `proceedAllowed`, including WalletConnect session approval.
- **Fail-open:** no probe error, timeout or malformed shape found that yields ALLOW.
- **Android tamper cert:** injected at build, blank fails closed, release guard present.
- **WalletConnect:** `presignGateOrReject` in all three signing handlers and session approval; v1/v3, `eth_sign`, `eth_signTransaction` blocked; chain binding; topic-to-session binding; 1M gas cap; recognised Permits refused.
- **KEK (I6):** ordered HKDF(H‖C) with the correct domain; byte arrays zeroed in `finally` (except L-7); per-use biometric-only KEK key; SOFTWARE/unknown tiers refused.
- **Auth:** timing equalizer calls the real resolver at the recorded KDF era (gap: M-6a; not measured); PIN counter floor and wipe threshold hold; `verifyCredential` constant-time and fail-closed; copySecret wipe triggers present.

## Priority order

1. **Two device checks** — N-A10 (Android) and N-C13 (iOS).
2. **N-B12** — tear down WalletConnect on lock.
3. **N-D10** — require the active factor to disable or replace it.
4. **N-D4** — no-auth access to the decoy wallet.
5. **H-2**, then **H-1** (re-confirm owner acceptance).
6. **N-C13 with N-C14** — one change; never N-C13's naive fix alone.
7. **R-3 with R-4, R-8, R-2, N-D11** — Theft Protection as one work item.
