# Veyrnox RASP vs. commercial app shielding (Promon SHIELD) — gap analysis & roadmap

**Status:** ANALYSIS · current Veyrnox RASP state **BUILT (policy) / detection BUILT-UNVALIDATED / G1 obfuscation BUILT-partial (PR #917) / attested leg BUILT-PROVISIONAL (PR #928 RS256/ES256 dual-alg dispatch BUILT, PR #943; root-cert pinning BLOCKED — Play Console registration required) / G3 structural pins BUILT (PR #915)**
**Owner:** —
**Date:** 2026-07-13
**Related:** `src/rasp/` (implementation), `docs/rasp-validation-roadmap.md` (the *validate-what-exists* axis), `docs/audit-triage/rasp-attestation-egress-decision.md`, CLAUDE.md §24 (audit gate), invariants I1–I5.

> **Two different roadmaps, do not conflate them.**
> - `docs/rasp-validation-roadmap.md` answers: *"how do we prove the detection legs we already built actually work on hostile hardware?"* (BUILT → VALIDATED).
> - **This doc** answers: *"what whole categories of protection does a commercial shield have that Veyrnox does not, and should we close them?"* (capability gaps → roadmap).
>
> A gap closed here still has to walk the validation roadmap before it can be called VALIDATED. Nothing in this doc is "verified" — it is a design/gap document.

---

## 1. The category difference

**Promon SHIELD is an app-*shielding* product.** It wraps a compiled binary (no source changes) and layers **obfuscation + anti-tamper + active runtime defense + white-box crypto** across the whole app lifecycle. Its design goal is to *resist* reverse-engineering and tampering, and to *protect the protection itself*.

**Veyrnox RASP is a home-grown runtime *detector*** scoped to one decision: *should this send be allowed to sign?* It is a small set of pure-JS policy files (`conditions.js`, `degrade.js`, `detect.js`, `compose.js`) plus one native probe per platform (`RaspIntegrityPlugin.kt` / `.m`). It does not shield the app; it observes the environment at the pre-sign chokepoint and degrades signing (`ALLOW` / `WARN` / `BLOCK`).

They are **not peers.** Promon is defense-in-depth shielding; Veyrnox RASP is a single fail-closed send-gate tripwire, backed by hardware key isolation (Secure Enclave / StrongBox / WebAuthn PRF) for the thing that actually matters — the seed.

---

## 2. Feature-by-feature comparison

Legend: ✅ present/strong · ⚠️ present but weak/evadable/unvalidated · 🚧 parked/planned · ❌ absent by design or omission.

| Capability | Promon SHIELD | Veyrnox RASP | Veyrnox source |
|---|---|---|---|
| Root / jailbreak detection | ✅ extensive, anti-hider, continuously updated | ⚠️ path/binary/build-tag checks; **Magisk Hide defeats it** (disclosed 2026-07-12) | `RaspIntegrityPlugin.kt:59` |
| Hook / Frida / Xposed detection | ✅ deep, anti-evasion | ⚠️ Frida port 27042 + `/proc/self/maps` + Xposed pkg list; evadable (non-default port, renamed lib); **never tested vs real Frida**; **G3 BUILT (PR #915):** 16 structural regression pins lock the full detection chain in CI (`g3-frida-chain.test.js`); device-hostile exercise still pending | `RaspIntegrityPlugin.kt:113` |
| Emulator detection | ✅ | ⚠️ build-props + qemu files | `RaspIntegrityPlugin.kt:165` |
| Repackaging / re-sign detection | ✅ binary integrity | ⚠️ signing-cert SHA-256 compare; depends on `RELEASE_CERT_SHA256` Gradle prop | `RaspIntegrityPlugin.kt:220` |
| Anti-debugging (prevent attach) | ✅ actively blocks/crashes | ❌ can only *notice*, then refuse to sign | — |
| Code obfuscation | ✅ core feature | ⚠️ **G1b BUILT (PR #917)** — `veyrnoxObfuscatorPlugin` string-array+base64 encoding under `VITE_RELEASE=1`; G1a ProGuard `-repackageclasses`/`-allowaccessmodification` on Android; chunk filenames still visible (unrenameable Rollup cross-chunk specifiers); object-key mangling off (Capacitor bridge safety); commercial shielding (Promon/Guardsquare) remains TARGET | `vite.config.js`, `android/app/proguard-rules.pro` |
| Anti-decompilation / packing | ✅ | ❌ `jadx`/`apktool`/reading the web bundle all work | — |
| White-box cryptography | ✅ protects keys in use | ❌ — but uses **hardware-backed keys** (SE/StrongBox/WebAuthn) instead, a legitimate alternative | `src/wallet-core/keystore/` |
| Overlay / tapjacking defense | ✅ | ⚠️ **BUILT (Android):** `filterTouchesWhenObscured` on the Capacitor WebView, plus `setHideOverlayWindows(true)` on API 31+, in `MainActivity.java` — NOT device-verified; partial overlays still possible on API 24-30; iOS absent | `android/app/src/main/java/com/veyrnox/app/MainActivity.java` |
| Screen-capture / screenshot block | ✅ | ⚠️ **BUILT (Android):** `FLAG_SECURE` window-wide in `MainActivity.java` — NOT device-verified (WebView propagation unconfirmed); iOS `UIScreen.isCaptured` absent | `android/app/src/main/java/com/veyrnox/app/MainActivity.java` |
| Keylogger / IME protection | ✅ | ❌ not in scope | — |
| Memory / anti-dump protection | ✅ | ❌ attacker can hook the JS that reads the verdict; heap residue is a known open item (iOS-F5) | — |
| Remote attestation (Play Integrity / App Attest) | ✅ integrated | ⚠️ **BUILT-PROVISIONAL** — Phase 2b egress leg landed (Option B signed off 2026-07-13): `src/rasp/attestation.js` + `PlayIntegrityPlugin.kt`; I3 deniability guard enforced; fail-closed (I4); RS256 on-device JWS signature verification **absent** (no bundled Google root cert — `PlayIntegrityPlugin.kt:113`); iOS App Attest entitlement not yet present; NOT device-verified | `src/rasp/attestation.js`, `PlayIntegrityPlugin.kt`, `docs/rasp-attestation-egress-decision.md` |
| Continuous runtime coverage | ✅ whole lifecycle, reactive callbacks | ❌ sampled at **sign time only** (fresh per read, but only pre-sign) | `src/rasp/browserProbe.js:34` |
| Protecting the protection (self-defense) | ✅ | ❌ RASP JS is unshielded and hookable | — |
| Independent audit / maturity | ✅ commercial, banking-grade, threat-intel updates | ❌ **BUILT / INTERNAL**, not independently audited; iOS never device-tested | CLAUDE.md §24 |

---

## 3. Where each side is stronger than a naïve read suggests

**In Veyrnox's favour (do not undersell):**
- RASP is **fail-closed (I4) and deniability-safe (I3) by construction** — `degrade()` is a pure function of the environment condition with no wallet-set handle in scope, so its output is byte-identical across real and decoy sessions. A commercial shield does not have to solve for coercion-resistance / plausible deniability; Veyrnox does, and its RASP respects it. This is a real design property Promon does not provide.
- Key protection leans on **hardware key isolation** (Secure Enclave / StrongBox / WebAuthn PRF) rather than white-box crypto. For a self-custody wallet this is arguably a *stronger* posture than white-boxing a key inside an obfuscated binary — the key never exists as extractable material in the app process at all.
- **No egress (I2)** — every probe is on-device. Promon's attestation and threat telemetry inherently egress.

**In Promon's favour (do not oversell Veyrnox):**
- Veyrnox's heuristics are the *same class* of checks, but Promon's are hardened, evasion-resistant, and continuously updated against new bypasses; Veyrnox's are honestly labelled BUILT-UNVALIDATED, fail against Magisk Hide, and have never met a real Frida.
- Promon protects the *whole app lifecycle*; Veyrnox RASP only guards the pre-sign moment. Everything before the send (unlock, seed reveal, clipboard, screen) is outside RASP's coverage.

---

## 4. Gap roadmap

Ranked by **leverage** (impact ÷ effort). Each item is a *capability* gap; closing it means BUILT at most until it walks `docs/rasp-validation-roadmap.md`.

### G1 — Production-build obfuscation + anti-tamper on the JS/native bundle  · **BUILT (partial, PR #917) · commercial shielding still TARGET**
**Status as of 2026-07-13:** G1a (ProGuard) and G1b (JS string-array obfuscation) are BUILT / structural-pin-tested (12 unit tests). Commercial-grade shielding (Promon/Guardsquare) remains TARGET.
- [x] **BUILT (PR #917, G1b):** `veyrnoxObfuscatorPlugin` in `vite.config.js` — `javascript-obfuscator` string-array + base64 encoding on every JS chunk under `VITE_RELEASE=1`. Conservative settings: no control-flow flattening (mobile perf), no property mangling (`transformObjectKeys: false` for Capacitor bridge safety), no self-defending, no dead-code injection. 12 structural-pin unit tests in `src/rasp/__tests__/g1-obfuscation-config.test.js`. NOT device-verified, NOT independently audited.
- [x] **BUILT (PR #917, G1a):** Android ProGuard hardening — `-repackageclasses ''` + `-allowaccessmodification` added to `android/app/proguard-rules.pro`. Moves non-kept classes to the root namespace; permits R8 to widen access for inlining. All `@CapacitorPlugin`-annotated classes remain fully kept by the existing annotation-driven rule. NOT device-verified.
- [ ] **Decide build vs buy:** a commercial shield (Promon/Guardsquare/Appdome) vs. in-house tooling. In-house obfuscation is a known arms-race sink; a commercial shield wrapping the compiled binary is the pragmatic path for a small team. **Still TARGET.**
- [x] **Honesty guard enforced:** `selfDefending: false`; `renameGlobals: false`; Rollup chunk filenames are structurally unrenameable (cross-chunk import specifiers); object keys with `transformObjectKeys: false` may survive sub-threshold. Obfuscation is *raise-the-cost*, never *prevent*. Status copy must not imply the code is unreadable.
- **Effort (remaining):** high (if pursuing commercial shielding). **Impact:** high — G1a/G1b raise the bar; a commercial shield closes the gap entirely.

### G2 — Remote attestation (Play Integrity / App Attest)  · **BUILT-PROVISIONAL (egress leg + RS256/ES256 dual-alg dispatch) · root-cert pinning BLOCKED (Play Console registration required) · TARGET**
**Status as of 2026-07-13:** Option B (disclosed, deniability-gated attestation at pre-sign only) signed off and egress leg BUILT. RS256/ES256 dual-algorithm JWS signature verification BUILT (PR #928 + PR #943, 2026-07-13); root-cert SHA-256 fingerprint pinning BLOCKED (requires Play Console registration before a real production token is obtainable). iOS App Attest entitlement not yet present. NOT device-verified.
- [x] **DONE (2026-07-13):** `docs/rasp-attestation-egress-decision.md` signed off — Option B accepted, I3/I4/I5 hard constraints enforced in code.
- [x] **BUILT (Android):** `PlayIntegrityPlugin.kt` — requests Play Integrity verdict, decodes JWS payload on-device, maps to `INTEGRITY_FAIL` / `INTEGRITY_UNAVAILABLE`. Fail-closed (I4). I3 deniability guard: attestation never fires under decoy/hidden session.
- [x] **BUILT (PR #928 + PR #943, 2026-07-13):** RS256/ES256 dual-algorithm JWS signature verification — `verifyJwsSignature()` accepts `alg` of `"RS256"` (→ SHA256withRSA) or `"ES256"` (→ SHA256withECDSA); any other alg returns false (I4 fail-closed). Full x5c chain walk (each cert verified by the next cert's key — closes the "injected unrelated cert alongside a Google root" attack). Leaf cert (`chain[0].publicKey`) used for signature verification. **Honest algorithm note:** Google's Play Integrity documentation specifies ES256 (ECDSA P-256); the predecessor SafetyNet API used RS256. Both are accepted. The algorithm actually in use cannot be confirmed without a real production token from a Play Console-registered app — verification remains blocked on Play Console registration.
- [ ] **Open:** iOS App Attest / DeviceCheck → requires `com.apple.developer.devicecheck.appattest-environment` entitlement + DeviceCheck framework linkage; code-present but `available:false` until entitlement lands and is device-exercised.
- [x] **BUILT:** Fail-closed when verdict unreachable — absent Play Services, quota, network failure, or any parse exception → `{ available:false }` → `INTEGRITY_UNAVAILABLE` → WARN (I4).
- [ ] **Open (BLOCKED):** Root-cert SHA-256 fingerprint pinning — bundle Google's public key and pin the root cert's SHA-256 fingerprint after the chain walk. BLOCKED: obtaining a real production token requires Play Console registration (`com.veyrnox.app` must be registered and the device must not be a sideloaded debug APK). A sideloaded debug APK receives HTTP 404 from Google's Play Integrity backend. Until pinning lands and is confirmed against a real token, the root check is a subject-name string match (`subjectX500Principal.name.contains("Google")`), not a pinned value.
- **Effort (remaining):** medium (iOS entitlement + Play Console registration + root-cert pin capture). **Impact:** high — a Google/Apple-signed verdict is the check Magisk Hide / re-sign cannot easily fool.
- **Cross-ref:** `docs/rasp-attestation-egress-decision.md`, `docs/rasp-validation-roadmap.md` Phase 1 + 2b.

### G3 — Evasion-hardening + real hostile-device testing of the existing probes  · **STRUCTURAL PINS BUILT (PR #915) · device-hostile exercise pending · TARGET**
**Status as of 2026-07-13:** 16 structural regression pins land in CI (PR #915), locking the full Frida→BLOCK detection chain. Device-hostile exercise (real Frida server attached) has NOT been performed. The broader evasion-hardening (non-default port, renamed libs, ptrace) remains TARGET.
- [x] **BUILT (PR #915):** `src/rasp/__tests__/g3-frida-chain.test.js` — 16 structural regression pins locking: Android `checkFridaPort`/port 27042/`/proc/self/maps` scan (`"frida"`, `"xposed"`)/`de.robv.android.xposed.installer` Xposed package list/`hookedProcess` mapping; iOS `checkFridaPort`/27042/`_dyld_get_image_name`/`"frida"` dyld scan; JS `hooked: verdict.hookedProcess === true` mapping; functional chain `classifyEnvironment({hooked:true})` → `CONDITION.HOOKED` → `TIER.BLOCK`, sentence "inspecting", `blockedActions` includes "sign". Device-gated Appium spec: `tests/android/specs/frida-hook-detection-e2e.spec.js` (run with `DEVICE_VERIFY=1 FRIDA_ATTACHED=1 npm run android:test:frida`).
- [ ] Root: add mount-namespace / `/proc/mounts` inspection, native-layer `stat` (Magisk Hide intercepts `File.exists()` at the Java layer), and defeat-the-hider techniques. Accept that Magisk Hide + Zygisk is a losing battle at the JS/Java layer — this is *why* G2 (attestation) matters more.
- [ ] Frida: scan beyond the default port; check for `frida-agent` maps under renamed libs, thread names, and named pipes; add a native ptrace-self anti-debug.
- [ ] Run the **Phase 4 scenario matrix** (`rasp-validation-roadmap.md`): real rooted device, real Frida attach, repackaged APK, on both platforms — capture evidence per scenario. The G3 Appium spec (`frida-hook-detection-e2e.spec.js`) is the harness for this exercise.
- [ ] **False-positive sweep** across clean devices/OS versions — RASP must not block legitimate users.
- **Effort (remaining):** high (physical hostile devices; iOS needs a Mac). **Impact:** medium — structural pins prove the chain holds in CI; real hostile-device runs prove it holds on-device.

### G4 — Broaden runtime coverage beyond the pre-sign moment  · **PARTIAL — FLAG_SECURE + filterTouchesWhenObscured + setHideOverlayWindows BUILT (Android) · remaining items PLANNED**
RASP only guards signing. High-value moments — seed reveal, export, clipboard, unlock — are outside its window.
- [ ] Extend the `detect → degrade` chokepoint to seed-reveal / export / import entry (the `SENSITIVE` set already exists in `degrade.js:41` but is only consulted for the strongest tiers).
- [x] **BUILT (Android — `android/app/src/main/java/com/veyrnox/app/MainActivity.java`):**
  - `FLAG_SECURE` (`WindowManager.LayoutParams.FLAG_SECURE`) — blocks screenshots, screen recording, and the recents/app-switcher thumbnail for the whole window. Applied window-wide as the safer default for a self-custody wallet. **Honest limitation:** propagation into the Capacitor WebView surface is NOT device-verified; a real device test (`DEVICE_VERIFY=1 npm run android:test:flag-secure`) is required to confirm FLAG_SECURE applies to the in-WebView content, not just the native window chrome.
  - `filterTouchesWhenObscured` (`getBridge().getWebView().setFilterTouchesWhenObscured(true)`) — refuses a tap on the Capacitor WebView when the touched point is covered by another app's window. **Honest limitation:** propagation into the Capacitor WebView surface is NOT device-verified on a real overlay-phishing device.
  - `setHideOverlayWindows(true)` (API 31+, with the `HIDE_OVERLAY_WINDOWS` permission) — hides other apps' overlay windows while the wallet window is shown, closing the partial-overlay case `filterTouchesWhenObscured` misses. **Honest limitations:** NOT device-verified; API 24-30 keeps only the touched-point filter; accessibility-service overlays are not covered.
  - All three are BUILT / NOT device-verified, INTERNAL — not independently audited.
- [ ] **Remaining PLANNED items:**
  - Seed-reveal screen-specific `FLAG_SECURE` enable/disable on iOS (`UIScreen.isCaptured` equivalent, `UIApplication.beginIgnoringInteractionEvents`).
  - `UIScreen.isCaptured` on iOS (detect screen mirroring / AirPlay capture).
  - Overlay/tapjacking defense on iOS.
- **Effort:** low–medium (Android FLAG_SECURE/filterTouchesWhenObscured/setHideOverlayWindows done; iOS items remain). **Impact:** medium — FLAG_SECURE window-wide is already a real protection; device-verification and iOS parity are the open actions.

### G5 — Independent audit of the RASP path  · **OUTSTANDING · gates VALIDATED**
Per CLAUDE.md §24, RASP is a device-attestation-adjacent control and must not be trusted until externally reviewed.
- [ ] Audit scope: the egress/attestation design (G2), probe evasion-resistance (G3), the pre-sign wiring, and the I3/I4 construction.
- **Effort:** external. **Impact:** required for any honest "validated" claim.
- **Cross-ref:** `rasp-validation-roadmap.md` Phase 5.

---

## 5. Recommendation

For a small team, **do not try to out-build Promon in-house.** The pragmatic split:

1. **License a commercial shield** (Promon SHIELD / Guardsquare / Appdome) for the **shielding layer** Veyrnox structurally lacks — obfuscation, anti-tamper, anti-debug, memory protection, overlay/screen-capture defense (G1 + parts of G4). These wrap the compiled binary and need no source changes, which suits a Capacitor app.
2. **Keep the home-grown RASP** as the **deniability-safe, fail-closed send-gate policy** on top (`conditions.js` / `degrade.js` / `compose.js`). This is the part Promon *cannot* give you, because it does not know about I3 deniability or the wallet's coercion-resistance model.
3. **G2 (attestation) egress leg + RS256/ES256 dual-algorithm dispatch are BUILT (PROVISIONAL)** — Android Play Integrity module landed (PR #928 + PR #943, 2026-07-13); root-cert SHA-256 fingerprint pinning is BLOCKED pending Play Console registration; iOS App Attest entitlement is still open. A Google/Apple-signed verdict remains the most cost-effective answer to the root/re-sign evasions that the local probes (and even a shield) struggle with.

The two approaches are layers, not alternatives: a commercial shield hardens the *binary*, Veyrnox RASP governs the *signing decision*, and attestation corroborates the *device* — defense in depth.

**Honesty lock (unchanged):** none of the above is "verified" until it walks `docs/rasp-validation-roadmap.md` Phases 4–6 with real device evidence and independent sign-off. This doc scopes the work; it does not claim any of it is done.
