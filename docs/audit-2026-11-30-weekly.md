# Internal Security Audit — 2026-11-30
## Scope: RASP · WalletConnect · Hardware KEK · Auth Gates (Weekly)

> **Internal static-analysis pass.** Conducted by internal Claude specialist agents.
> Static code review only — no dynamic testing, no on-device verification.
> An independent third-party audit remains RECOMMENDED (see CLAUDE.md §Hard rules).

Conducted: 2026-11-30
Method: Static code analysis via parallel specialist agents (4 agents × 4 surfaces), plus one follow-up sweep of older reports
Branch audited: `origin/main` @ `d7aa8fd6d1a16adfd9271f36990deac7052cae09` (isolated worktree, branch `security-audit/2026-11-30`)
Status: **Findings only — nothing fixed. Do not mark anything verified without on-chain txid or on-device evidence.**

Deviations:
- All four `subagent_type` names resolved. The agents ran on Opus (CLAUDE.md model rule for security-critical code).
- A follow-up sweep of the 09-14 to 11-23 reports was added after surface A found findings missing from the carry list.
- No node_modules in the worktree; nothing was executed. Claims about SDK internals are marked as inference.

## Read first

1. **The carry list was lossy.** 11 HIGH/MEDIUM findings from 09-14 to 10-26 were missing from the 11-23 report. All are still in the code. They are restored below as `R-n`.
2. **Several severities had dropped with no stated reason.** See "Severity changes in this report".
3. **New this week:** a decoy wallet that can open with no biometric match (N-D4), and a possible duplicate broadcast on WalletConnect retry (N-B6).

Evidence labels: **[checked]** = the audit orchestrator also read the cited source. Everything else rests on one agent's read.

---

## Changes since last audit (3611f71f..d7aa8fd6)

- **No source change in any audited surface.** `src/`, `android/`, `ios/` are unchanged.
- #2990 (`b4d18a6b`): 26 dependency bumps, including `@sentry/react` 11.12.0 → 11.19.0 and `@stablelib/tss` 2.0.1 → 2.0.2.
- #2985 (`aa87cc2c`): `@capacitor/filesystem` 8.1.3 → 8.1.5. The 11-30 security diff records an open item: `Package.resolved` still pins `ion-ios-filesystem` 1.1.2 while the plugin requires 2.0.1, and iOS was not compiled before merge.
- Docs: #2988 (11-23 audit), #2989 and #2991 (daily security diffs).
- The dependency bumps were not re-audited here; see `docs/security-diffs/diff-2026-11-30.md`.
- Everything newly listed below is in unchanged code. Nothing is a regression from this week.

## CRITICAL / HIGH / MEDIUM / LOW findings

### CRITICAL
None.

### HIGH

**H-1 (carried) — Silent biometric fast path stores the raw DEK under a 30 s device-wide auth window** [C] — STILL PRESENT
- `AndroidBiometricCachePlugin.kt:566`; `getFastpathDek` `:382-428`, only native gate `rejectIfBlockTier` `:387`; `native.js:1299-1402` decrypts with the DEK and no H, C or PIN (I6). Enabled, disclosure, duress and RASP gates are JS-only (`:1304-1329`). Default-on (`fastpathUnlock.js:5-21`). Stale "OFF" comments at `.kt:324`, `native.js:1305-1306`.
- Fix: per-use `CryptoObject` with timeout 0, or wrap the DEK under H; enforce the gates natively.

**H-2 (carried) — WalletConnect EIP-712 shape check fails open** [B] — STILL PRESENT
- `typed-data.js:34,62-74,135-168`; `wcTypedLevel.js:119-127`; `RequestApprovalModal.jsx:233-239`. EIP-3009 `TransferWithAuthorization` signs at `LEVEL.OK`.
- Fix: sign only an allowlist of vetted benign `primaryType`s; otherwise CAUTION.

**M-6a / 09-28 H-3 (rating restored to HIGH) — Unlock timing differs between real and duress PIN on unstamped vaults** [D] — STILL PRESENT
- `kekProfiles.js:101` never stamps a profile-0 match; stamping at `native.js:789`, `web.js:538`. On an unstamped KEK vault the correct PIN costs one derivation and any other PIN (including duress) costs three. Timing size not benchmarked.
- Fix: stamp on any unstamped match.

**R-3 (restored; 09-28 H-7, 09-14 H-4) — Theft Protection's "biometric" accepts the device passcode** [D] **[checked]**
- `biometric.js:150-171` falls back to the passcode on lockout and when no biometric is enrolled. The iOS face check (`theftProtection.js:194-203`) reads the device's biometry type, not the method used. The TP-off and limit-loosen step-ups use the same gate. A thief who knows the passcode can pass it (I4: the header claims strong/face-only).
- Fix: no device-credential fallback inside Theft Protection; correct the copy.

### MEDIUM — new this week

**N-D4 — Decoy wallet opens without a biometric match on KEK devices with Face-ID-to-decoy enabled** [D] **[checked]**
- `enableDecoyBiometricUnlock` caches the duress PIN (`WalletProvider.jsx:2260-2265`). On a KEK vault it is read back with no prompt (`:2303-2307`, `biometricUnlock.js:476-505`). The only sheet is the hardware-factor one inside `keyStore.unlock`; its errors are not tagged `veyrnoxBiometricGate` (only `native.js:857`, `:1432`, `:1513` tag). So a cancel or failure passes `WalletProvider.jsx:1839`, reaches `resolveDeniabilityUnlock` (`:1871`), and the cached duress PIN opens the decoy. The lock screen auto-fires this (`WalletEntry.jsx:914-921`).
- Impact: anyone holding the phone can open the decoy and cancel the sheet. Inference: with no send 2FA, the 2-minute reauth window then allows a send from the decoy.
- Not device-verified. Consider HIGH if decoy balances are expected to be material.
- Fix: on the biometric-cache path, treat any hardware-factor error as a gate error and do not call the resolver; add a mutation-checked test.

**N-B6 — No per-request idempotency on `eth_sendTransaction`** [B]
- If anything throws after broadcast (`WalletConnectProvider.jsx:827-831`), the request stays queued with Approve armed; a retry takes a new nonce and broadcasts again (`:1154-1244`).
- Fix: record `{topic,id}` → hash before responding; on retry re-send the hash only; disable Approve after any post-broadcast error.

**N-B7 (inference about ethers v6) — Typed-data prompt displays keys that are not signed** [B]
- `typed-data.js:213-240` renders every message key; ethers encodes only fields declared in `types`. A dApp can add a decoy "destination" beside the signed one.
- Fix: render from `types[primaryType]` order; reject undeclared keys.

**N-B8 (inference about WalletConnect Core) — Teardown sends relay traffic as deniability starts and likely leaves the socket open** (I3/I2) [B]
- `session.js:328-356` sends `disconnectSession` after the deniability flag is set and never closes the Core transport; each unlock builds a new `Core` (`:103`). Needs a device network capture.
- Fix: close the relayer transport; skip disconnect messages on a deniability flip.

### MEDIUM — restored (dropped from the carry list)

| ID | Origin | Finding | Where | Fix |
|---|---|---|---|---|
| R-1 | 09-28 H-9; 09-14 M-8 | Remote attestation runs on primary unlock paths (Theft Protection, fast-path populate and read), contradicting "NEVER ON UNLOCK" (I2/I3). Network tell is Android-only. | `WalletProvider.jsx:1972`; `theftProtection.js:163,176`; `native.js:645,806,1328` | Use `getFreshLocalRaspArtifact()` on unlock |
| R-2 | 09-28 H-8; 09-14 H-5 | Theft Protection refuses unlock on any WARN, and turning it off needs the same gate. A persistent WARN leaves reinstall and seed restore. **[checked]** | `theftProtection.js:176-182`; `TheftProtectionSettings.jsx:156-175` | Refuse on BLOCK only; local leg; biometric-only off-switch |
| R-4 | 09-28 H-6 | Theft Protection never runs on the fast-path biometric unlock. **[checked]** | `WalletProvider.jsx:2356-2398`; `WalletEntry.jsx:874` | Gate or disable the fast path when TP is on |
| R-5 | 09-28 M-5 | A successful duress or hidden unlock clears the wrong-PIN counter, so a duress-PIN holder gets unlimited real-PIN guesses. **Needs an owner ruling; none is recorded.** **[checked]** | `WalletEntry.jsx:1085-1089` | Owner decision |
| R-6 | 09-28 M-6 | Decoy Settings replaces the security block with a one-line placeholder (I3 tell). **[checked]** | `pages/Settings.jsx:427-433` | Render matching controls |
| R-7 | 09-14 M-4 | Theft Protection prompts on primary unlock only (coercer-visible difference). | `WalletProvider.jsx:1972`; `theftProtection.js:166-168` | Owner decision |
| R-8 | 09-14 M-5 | An over-limit WalletConnect send is cleared by the Theft Protection biometric (passcode-capable via R-3). Modal side not re-read. **[checked]** | `WalletConnectProvider.jsx:701-714` | Show the breach; require a strong factor |
| R-9 | 09-14 M-6 | Daily spend cap does not count WalletConnect sends. **[checked]** | `lib/txLimits.js:77-86`; no `Transaction.create` in `WalletConnectProvider.jsx` | Record WC sends |
| R-10 | 10-26 N-3 | Share-based seed restore has no RASP `'import'` gate. | `RestoreFromShares.jsx:282` | Gate in the provider |
| R-11 | 10-26 N-4 | `WalletAccessReset` imports with no RASP gate (MEDIUM-LOW). | `WalletAccessReset.jsx:238,265` | Same |
| R-12 | 10-26 N-B8 | WC priority fee ignores the 500 gwei tip ceiling. Fold into M-8. | `walletconnect/fee.js:62-76`; `evm/fees.js:63` | Clamp to `MAX_TIP_WEI` |

### MEDIUM — carried

| ID | Finding | Where (changes this week) |
|---|---|---|
| M-1 | SendCrypto never reads `'sign'` in `blockedActions` (I4). With M-2, a bridge-muting attacker turns a latched BLOCK into WARN. | `degrade.js:224-228`; `SendCrypto.jsx:1491-1540` |
| M-2 | Native hard-signal latch bypassed by the 1500 ms timeout (I4). Only stops mute-only attackers even when fixed. | `getFreshRaspArtifact.js:68-93`; `nativeProbe.js:81,131-165`; `WalletConnectProvider.jsx:113-125,372-377` |
| M-3 | Android root/hook detection largely reduces to `checkDangerousProps` | `RaspIntegrityPlugin.kt:185,214,258,293,419-436,753-768` |
| M-4 | Legacy biometric-cache alias unauthenticated. **Prior mitigation claim was wrong:** `hardwareKekPresent()` guards only the Unauth alias. KEK vaults are protected by the KEK itself; on non-KEK vaults the native layer releases the password with no auth. | `AndroidBiometricCachePlugin.kt:100-121,530-531,676-677`; dead `REQUIRES_USER_AUTH_LEGACY` pinned by a test |
| M-5 | v3 reseal drops `kekKdf` (latent; flag false) | `vault.js:680,708`; `native.js:1167,1684,1787`; `web.js:792,936` |
| M-6b/c | PIN counter persisted after KDF; OOM and tampered stamp count toward the wipe | `WalletEntry.jsx:1129-1206`; `kekProfiles.js:55` |
| M-7 | Refused WC request stays queued, Approve armed (3 more sites: `:1124,1136,1158`, plus `:1169`) | `WalletConnectProvider.jsx:422-718` |
| M-8 | WC gas/fee fallbacks leave values uncapped or unshown | `WalletConnectProvider.jsx:767-824`; `fee.js:103-104` |
| M-9 | Calldata classifier misses Permit2, `increaseApproval`, `multiSend`, NFT transfers | `risk/calldata.js:27-57` |
| M-10 | `personal_sign` unscored; no SIWE check; bidi not stripped | `WalletConnectProvider.jsx:420`; `RequestApprovalModal.jsx:203,327` |
| M-11 | iOS temporary NSLog of every incoming URL still ships | `SceneDelegate.swift:67-73` |
| M-12 | WC request expiry not enforced (inference). Proposal expiry **is** read. | `session.js:121`; `WalletConnectProvider.jsx:1016-1018` |
| M-13 | WARN-tier biometric is a caller-attested boolean | `SendCrypto.jsx:1272-1273,1536-1544`; `TokenApprovals.jsx:258-277` |
| M-14 | Android attestation gives no root or repack signal | `PlayIntegrityPlugin.kt:193-207` |
| M-15 | PersonalBackup Recover/Split gate on remote attestation; also refuses during each 60 s re-sample | `PersonalBackup.jsx:548,597,813,829`; `useRaspArtifact.js:134-138` |
| L-1 → MEDIUM | Attestation egress on dashboard mounts and every 60 s; a primary/decoy network tell (Android) | `useRaspArtifact.js:104,134-138,170-195` |
| L-2 → MEDIUM | Decoy shows WARN (plus `'sign'`) where the real set shows ALLOW | `attestation.js:244-246`; `degrade.js:228` |

### LOW — new this week

- **N-B9** (inference) signing binds `from` to the current address, not the session's approved accounts (`WalletConnectProvider.jsx:452-467,506-515,600-609`).
- **N-B10** rejection telemetry carries the raw session topic and request id (`session.js:306`); consent-gated, suppressed in deniability.
- **N-C4** a native `RASP_BLOCK` is reported as "your device's security key may have been lost", steering the user to type the seed; iOS screen capture can trigger it (inference) (`hardware.js:239-268`; `WalletEntry.jsx:1169-1173`; `RaspIntegrityPlugin.m:577-578`).
- **N-C5** stale status comments about M2c and iOS verification (`HardwareKekPlugin.m:471-472`, `EnclaveKeyService.swift:3,101,204`, `native.js:441-448`, `kek.js:23-24`).
- **N-C6** M2c `deleteWrappingKey` has no RASP gate and a caller-supplied intent string; injected JS can brick an `enclave-v1` vault until seed restore (`VeyrnoxEnclavePlugin.swift:47,140-158`).
- **N-C7** Unauth alias gate uses `containsAlias`, so an invalidated KEK key still releases the cached PIN until first use (`AndroidBiometricCachePlugin.kt:211-262,512-517`).
- **N-D5** cancelling the KEK sheet deletes a working biometric cache and says "Face ID was out of date" (`WalletEntry.jsx:892-900`).
- **N-D6** the credential verifier can be repopulated after `lock()` (`WalletProvider.jsx:611-612,1117,2186-2187,2833`).
- **N-D7** leftover "passcode-gated" comment (`biometricUnlock.js:86`).

### LOW — carried, still present

L-3 (divergent gate copies, plus `theftProtection.js:163-182`), L-4 (**understated:** iOS `enroll` is already RASP-gated but still destructive, so gating alone does not close the DoS), L-5, L-6, L-7 (unconfirmed), L-8, L-10, L-11 (naming only; the key tier label is accurate), L-12, L-13 (more stale comments: `useRaspArtifact.js:7-17`, `detect.js:16-32`, `selectPresignProbeSource.js:27`), L-14, L-15, L-16 (**widened, inference:** every WalletConnect request on web is refused as WARN), L-17, N-A3, N-A4 (inference), N-A5, N-A6, N-A7 (owner confirmation still needed), N-B1, N-B2, N-B3, N-B4 (more sites: `:470,551`), N-B5 (narrower vector, inference), N-C1, N-C2, N-C3 (note), N-D1 (owner decision: code 8 digits vs documented 12), N-D2 (**wider:** a legacy SecureStorage entry may survive a panic wipe; unconfirmed), N-D3.

## Severity changes in this report

| Item | Was | Now | Reason |
|---|---|---|---|
| M-6a | HIGH on 09-28, MEDIUM from 11-09 (no reason) | HIGH | Same oracle, still present |
| R-3 | HIGH on 09-28, dropped | HIGH | Defeats the feature's stated purpose |
| L-1 | HIGH on 09-28, LOW from 11-09 (no reason) | MEDIUM | Needs a network observer; Android only |
| L-2 | HIGH on 09-28, LOW from 11-09 | MEDIUM | 10-12 and 10-26 note "Owner decision", but no decision is recorded anywhere found |
| R-1 | HIGH on 09-28, dropped | MEDIUM | Android-only tell; surface D rated the fast-path part LOW |
| R-2 | HIGH on 09-28, dropped | MEDIUM | Opt-in; frequency unmeasured |
| R-4 | HIGH on 09-28, dropped | MEDIUM | A strong biometric is still required |
| M-7 | HIGH on 09-28, MEDIUM from 11-09 | MEDIUM | The dApp has already received a reject. Note N-B6 covers the broadcast risk |

## Why items were lost

- 10-05 carried only a subset of the 09-28 and 09-14 findings.
- The 10-26 report was committed on 11-14 (#2910), after 11-02 and 11-09 had been written, so its new items never entered the chain.
- The 11-09 renumbering kept some findings only as status rows, and later reports dropped them.
- **Process fix:** every report should carry the full open-ID list. A finding leaves it only with a fixing commit or a recorded owner decision.

## Status vs prior audit (2026-11-23)

| Prior finding | Status |
|---|---|
| H-1, H-2 | STILL PRESENT |
| M-1 to M-15 | STILL PRESENT (M-4 mitigation claim corrected; M-12 narrowed; M-6a re-rated) |
| L-1 to L-8, L-10 to L-17 | STILL PRESENT (L-1, L-2 re-rated) |
| N-A3 to N-A7, N-B1 to N-B5, N-C1 to N-C3, N-D1 to N-D3 | STILL PRESENT |
| Android tamper-cert placeholder | PASS |
| iOS tamper no cert pin | STILL PRESENT (disclosed) |
| FIXED | None |
| REGRESSED | None |
| NEW | N-D4, N-B6, N-B7, N-B8 (MEDIUM); N-B9, N-B10, N-C4 to N-C7, N-D5 to N-D7 (LOW) |
| RESTORED | R-1 to R-12 (R-3 HIGH) |

Note: "N-B8" in this report is new and unrelated to the 10-26 N-B8, which is listed here as R-12.

## Open-ID index (carry all of these next week)

H-1, H-2, M-1 to M-5, M-6a/b/c, M-7 to M-15, R-1 to R-12, L-1 to L-8, L-10 to L-17, N-A3 to N-A7, N-B1 to N-B10, N-C1 to N-C7, N-D1 to N-D7.

## INFO / PASS

Read-confirmed, not device-verified.

- **Gate field:** every signing chokepoint reads `proceedAllowed`. Remaining `gate.blocked` / `gate.sentence` reads are on `sensitiveGate()` results, which return those fields.
- **Fail-open:** no probe error, timeout or malformed shape yields ALLOW (worst case WARN; a chain throw gives BLOCK).
- **Tamper cert:** no hardcoded placeholder; injected at build, blank or malformed rejected (`build.gradle:368-378`, CI guard), and treated as tampered at runtime.
- **WalletConnect:** presignGate in all three handlers and session approval; v1/v3 typed data blocked; chainId bound before the modal, at sign time and against the RPC; domainless Permit rejected; topic-to-session binding; gas cap present (see M-8).
- **KEK:** ordered HKDF(H‖C); H, C, KEK, DEK and salt zeroed in `finally`; biometric-enrollment invalidation set on every auth-bound key; no DEVICE_CREDENTIAL at key level; SOFTWARE/UNKNOWN tiers refused at enroll.
- **Auth:** `captureVerifierSafe` fails closed on OOM; `verifyCredential` constant-time and fail-closed; copySecret wipe commits only on a confirmed write; no backend calls on the unlock or resolver paths.

## Priority order

1. **N-D4** — small fix, no-auth access to a funded wallet.
2. **H-2** — allowlist typed-data types.
3. **H-1** — raw-DEK fast path.
4. **R-3 with R-4, R-8, R-2** — Theft Protection as one work item.
5. **N-B6**, then **R-9** (WalletConnect broadcast safety and spend cap).
6. **M-11** — delete the temporary NSLog block.
7. **Owner decisions:** R-5, R-7, L-2, N-D1, N-A7.
