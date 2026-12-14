// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatUnits } from "ethers";
import { Clock, Zap, Flame, SlidersHorizontal, Fuel, AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { estimateEvmFeeTiers, buildEvmCustomFee } from "@/wallet-core/evm/fees";
import { estimateBtcFeeTiers } from "@/wallet-core/btc/fees";
import { estimateSolFeeTiers } from "@/wallet-core/sol/fees";
import { isDeniabilityOrDemoActive } from "@/wallet-core/deniabilitySession";
import Spinner from "@/components/Spinner";
import { normalizeDecimalInput, resolveLocale } from "@/lib/locale";

// Per-chain transaction-fee picker. These are GENUINELY different fee models and
// are rendered each in their own native units — never one chain's format forced
// onto another (no SOL fee shown as gwei, no BTC shown as gas-limit×price):
//   EVM → EIP-1559 (base fee + priority tip), slow/avg/fast + custom gwei.
//   BTC → sat/vByte fee rate (UTXO), slow/avg/fast.
//   SOL → base fee (lamports/sig) + OPTIONAL priority (µlamports/CU).
// Estimates come from the EXISTING wallet-core providers (see wallet-core/*/fees.js).
// The selected `fee` is emitted via onChange and flows straight into the send path.

const TIER_ICON = { slow: Clock, none: Clock, standard: Zap, fast: Flame };

function fmtNative(amountSmallestUnit, decimals, maxFrac = 8) {
  // formatUnits gives an exact decimal string; trim trailing zeros for display.
  const s = formatUnits(BigInt(amountSmallestUnit), decimals);
  const n = Number(s);
  if (!Number.isFinite(n)) return s;
  return n.toLocaleString(undefined, { maximumFractionDigits: maxFrac });
}

function fmtFiat(nativeFloat, usdRate) {
  if (usdRate == null || !Number.isFinite(nativeFloat)) return null;
  const v = nativeFloat * usdRate;
  if (!Number.isFinite(v)) return null;
  return v < 0.01 ? `<$0.01` : `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

// Normalise a tier (per chain) into a uniform display + the `fee` object the send
// path consumes. Keeping this in one place is what guarantees the number the user
// sees equals the fee that gets signed.
function describeTier(chain, tier, ctx) {
  if (chain === "evm") {
    const nativeFloat = Number(formatUnits(BigInt(tier.estFeeWei), ctx.decimals));
    return {
      nativeText: `${fmtNative(tier.estFeeWei, ctx.decimals)} ${ctx.symbol}`,
      fiatText: fmtFiat(nativeFloat, ctx.usdRate),
      sub: `Max fee (Gwei): ${fmtNative(tier.maxFeePerGasWei, 9, 3)}`,
      eta: tier.etaLabel,
      fee: {
        maxFeePerGasWei: tier.maxFeePerGasWei,
        maxPriorityFeePerGasWei: tier.maxPriorityFeePerGasWei,
        gasLimit: tier.gasLimit,
      },
    };
  }
  if (chain === "btc") {
    const nativeFloat = tier.estFeeSats / 1e8;
    return {
      nativeText: `${tier.feeRate} sats/byte`,
      fiatText: fmtFiat(nativeFloat, ctx.usdRate),
      sub: `≈ ${tier.estFeeSats.toLocaleString()} sats · typical send`,
      eta: tier.etaLabel,
      fee: { feeRate: tier.feeRate },
    };
  }
  // sol
  const totalLamports = Number(tier.totalLamports);
  const nativeFloat = totalLamports / 1e9;
  const priority = Number(tier.priorityMicroLamports);
  return {
    nativeText: `${totalLamports.toLocaleString()} Solana fee units`,
    fiatText: fmtFiat(nativeFloat, ctx.usdRate),
    sub: priority > 0
      ? `Network base: ${Number(tier.baseLamports).toLocaleString()} + Solana priority fee ${priority.toLocaleString()}`
      : `base only (${Number(tier.baseLamports).toLocaleString()} Solana fee units)`,
    eta: tier.etaLabel,
    fee: { priorityMicroLamports: priority, computeUnitLimit: tier.computeUnitLimit },
  };
}

export default function FeeSelector({ chain, networkKey, symbol, decimals, usdRate, gasLimitHint, to, txData, value, from, onChange }) {
  const [selectedId, setSelectedId] = useState(null);
  const [custom, setCustom] = useState({ maxBaseFeeGwei: "", priorityGwei: "", gasLimit: "" });

  const queryFn = useMemo(() => {
    // I3 reactive gate (issue #977). refetchInterval re-invokes this queryFn every
    // 30s regardless of re-render, and `enabled`/parent conditionals don't react to
    // a same-window localStorage `veyrnox-demo` flip. So the LIVE deniability-or-demo
    // check must run INSIDE the queryFn on every call and fail closed BEFORE any fee
    // provider is touched — otherwise a mid-session flag flip keeps leaking the (real,
    // real) address to a third-party RPC. The query degrades gracefully on
    // throw ("the wallet will use a safe default fee"), so this stays honest (I4).
    const gate = (run) => () => {
      if (isDeniabilityOrDemoActive()) {
        throw new Error("FEE_ESTIMATE_SUPPRESSED_DENIABILITY");
      }
      return run();
    };
    // 2026-08-16 round-7: forward `to`, `data`, `value`, `from` so
    // estimateEvmFeeTiers reaches its LIVE estimateGas branch for contract
    // interactions (ERC-20 transfers, approvals, deployments). gasLimitHint
    // is now only honoured by the estimator when data is absent — a native
    // ETH transfer with the exact 21000n constant.
    if (chain === "evm") return gate(() => estimateEvmFeeTiers(/** @type {any} */ ({ networkKey, gasLimit: gasLimitHint, from, to, data: txData, value })));
    if (chain === "btc") return gate(() => estimateBtcFeeTiers({ networkKey }));
    return gate(() => estimateSolFeeTiers({ networkKey }));
  }, [chain, networkKey, gasLimitHint, from, to, txData, value]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["fee-tiers", chain, networkKey, gasLimitHint, from, to, txData, value],
    queryFn,
    staleTime: 15_000,
    refetchInterval: 30_000,
    retry: 1,
  });

  const tiers = data?.tiers || [];
  const ctx = { symbol, decimals, usdRate };

  // Default to the middle tier ("Standard") once estimates arrive.
  useEffect(() => {
    if (!tiers.length || selectedId) return;
    const def = tiers.find((t) => t.id === "standard") || tiers[0];
    setSelectedId(def.id);
  }, [tiers, selectedId]);

  // Emit the current selection upward whenever it changes.
  useEffect(() => {
    if (!onChange) return;
    if (selectedId === "custom") {
      if (chain !== "evm") return;
      try {
        // Canonicalise locale-typed gwei values BEFORE they reach the
        // signing leaf. buildEvmCustomFee → parseUnits('gwei') is ASCII-
        // strict (correct; that's a signing-side leaf) — so a de-DE "1,5"
        // typed here would throw and the fee would silently become invalid.
        // normalizeDecimalInput('1,5', 'de-DE') → '1.5' round-trips through
        // parseUnits cleanly. Anything ambiguous / unrecognised round-trips
        // unchanged and parseUnits throws (caught by the try/catch below,
        // marking the tier invalid — the current bad-input behaviour).
        // gasLimit stays as-is: it's an integer, and its downstream
        // consumer already calls Math.floor(Number(...)).
        const locale = resolveLocale();
        const maxBase = normalizeDecimalInput(custom.maxBaseFeeGwei, locale) || "0";
        const priority = normalizeDecimalInput(custom.priorityGwei, locale) || "0";
        const fee = buildEvmCustomFee({
          maxBaseFeeGwei: maxBase,
          priorityGwei: priority,
          // 2026-08-16 round-7: fall back to the live-estimated gasLimit
          // (data.gasLimit) before the 21000 constant — ERC-20 sends no
          // longer pass a gasLimitHint, so the estimator's honest number
          // must reach the custom-fee preview or the on-screen max fee will
          // silently underquote.
          gasLimit: custom.gasLimit || gasLimitHint || (/** @type {any} */ (data))?.gasLimit || 21000,
          networkKey,
        });
        const nativeFloat = Number(formatUnits(BigInt(fee.estFeeWei), decimals));
        onChange({
          tierId: "custom",
          fee,
          nativeText: `${fmtNative(fee.estFeeWei, decimals)} ${symbol}`,
          fiatText: fmtFiat(nativeFloat, usdRate),
          etaLabel: "custom",
          valid: BigInt(fee.maxFeePerGasWei) > 0n,
        });
      } catch {
        onChange({ tierId: "custom", fee: null, valid: false });
      }
      return;
    }
    const tier = tiers.find((t) => t.id === selectedId);
    if (!tier) return;
    const d = describeTier(chain, tier, ctx);
    onChange({ tierId: tier.id, fee: d.fee, nativeText: d.nativeText, fiatText: d.fiatText, etaLabel: d.eta, valid: true });
  }, [selectedId, custom, tiers, chain, symbol, decimals, usdRate]);

  // Live custom-fee preview (EVM only). Same canonicalisation as the emit
  // path above — the preview MUST use identical input so the number the
  // user sees matches what would get signed.
  const customPreview = useMemo(() => {
    if (chain !== "evm" || selectedId !== "custom") return null;
    try {
      const locale = resolveLocale();
      const maxBase = normalizeDecimalInput(custom.maxBaseFeeGwei, locale) || "0";
      const priority = normalizeDecimalInput(custom.priorityGwei, locale) || "0";
      const fee = buildEvmCustomFee({
        maxBaseFeeGwei: maxBase,
        priorityGwei: priority,
        gasLimit: custom.gasLimit || gasLimitHint || 21000,
        networkKey,
      });
      const nativeFloat = Number(formatUnits(BigInt(fee.estFeeWei), decimals));
      return { nativeText: `${fmtNative(fee.estFeeWei, decimals)} ${symbol}`, fiatText: fmtFiat(nativeFloat, usdRate) };
    } catch {
      return null;
    }
  }, [chain, selectedId, custom, gasLimitHint, decimals, symbol, usdRate]);

  return (
    <div className="p-3 rounded-lg bg-secondary/30 border border-border space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground font-medium uppercase tracking-widest flex items-center gap-1.5">
          <Fuel className="h-3 w-3" /> Network fee
        </p>
        {data?.tiers && (
          <span className="text-xs text-muted-foreground">
            {chain === "evm" && `Network base: ${fmtNative((/** @type {any} */ (data)).baseFeePerGasWei, 9, 2)} Gwei`}
            {chain === "sol" && `base ${Number((/** @type {any} */ (data)).baseLamports).toLocaleString()} Solana fee units`}
            {chain === "btc" && "Bitcoin fee rate"}
          </span>
        )}
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
          <Spinner size="sm" label="Reading live fees from the network…" /> Reading live fees from the network…
        </div>
      )}

      {isError && (
        <div className="flex items-start gap-2 text-xs text-caution">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          {/* I3: fixed copy for every failure. The deniability gate above throws
              an internal code, and showing any error detail here would let a
              decoy session be told apart from an ordinary network failure. */}
          <span>Couldn't read live fees. The wallet will use a safe default fee.</span>
        </div>
      )}

      {!isLoading && !isError && (
        <>
          <div className="grid grid-cols-3 gap-2">
            {tiers.map((t) => {
              const Icon = TIER_ICON[t.id] || Zap;
              const d = describeTier(chain, t, ctx);
              const active = selectedId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`p-2 rounded-lg border text-start transition-colors ${active ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/40"}`}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <Icon className={`h-3.5 w-3.5 ${active ? "text-primary" : "text-muted-foreground"}`} />
                    <span className="text-xs font-semibold">{t.label}</span>
                  </div>
                  <p className="text-xs mono-value font-semibold truncate">{d.nativeText}</p>
                  {d.fiatText && <p className="text-xs text-muted-foreground mono-value">{d.fiatText}</p>}
                  <p className="text-xs text-muted-foreground">{d.eta}</p>
                </button>
              );
            })}
          </div>

          {/* Selected-tier detail line */}
          {selectedId && selectedId !== "custom" && (() => {
            const tier = tiers.find((t) => t.id === selectedId);
            if (!tier) return null;
            const d = describeTier(chain, tier, ctx);
            return <p className="text-xs text-muted-foreground">{d.sub}</p>;
          })()}

          {/* Custom (EVM EIP-1559 only — BTC/SOL presets cover their models). */}
          {chain === "evm" && (
            <div>
              <button
                type="button"
                onClick={() => setSelectedId("custom")}
                className={`w-full p-2 rounded-lg border text-start transition-colors flex items-center gap-1.5 ${selectedId === "custom" ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/40"}`}
              >
                <SlidersHorizontal className={`h-3.5 w-3.5 ${selectedId === "custom" ? "text-primary" : "text-muted-foreground"}`} />
                <span className="text-xs font-semibold">Custom</span>
                {customPreview && <span className="text-xs text-muted-foreground ms-auto mono-value">{customPreview.nativeText}{customPreview.fiatText ? ` · ${customPreview.fiatText}` : ""}</span>}
              </button>
              {selectedId === "custom" && (
                <div className="grid grid-cols-3 gap-2 mt-2">
                  <div>
                    <Label htmlFor="fee-custom-maxbase" className="text-xs">Max base (Gwei)</Label>
                    <Input
                      id="fee-custom-maxbase"
                      type="text" inputMode="decimal" className="mt-1 h-11 text-xs mono-value"
                      value={custom.maxBaseFeeGwei}
                      placeholder={data ? fmtNative(BigInt((/** @type {any} */ (data)).baseFeePerGasWei) * 2n, 9, 2) : "0"}
                      onChange={(e) => setCustom((c) => ({ ...c, maxBaseFeeGwei: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label htmlFor="fee-custom-priority" className="text-xs">Priority (Gwei)</Label>
                    <Input
                      id="fee-custom-priority"
                      type="text" inputMode="decimal" className="mt-1 h-11 text-xs mono-value"
                      value={custom.priorityGwei}
                      placeholder={data ? fmtNative((/** @type {any} */ (data)).suggestedTipWei, 9, 3) : "0"}
                      onChange={(e) => setCustom((c) => ({ ...c, priorityGwei: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label htmlFor="fee-custom-gaslimit" className="text-xs">Gas limit</Label>
                    <Input
                      id="fee-custom-gaslimit"
                      type="number" inputMode="numeric" className="mt-1 h-11 text-xs mono-value"
                      value={custom.gasLimit}
                      placeholder={String(gasLimitHint || (/** @type {any} */ (data))?.gasLimit || 21000)}
                      onChange={(e) => setCustom((c) => ({ ...c, gasLimit: e.target.value }))}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SOL priority disclosure — make the native model explicit. */}
          {chain === "sol" && (
            <p className="text-xs text-muted-foreground">
              Solana charges a fixed base fee per signature plus an optional priority fee
              (speeds up your transaction) that only matters under congestion — not the Ethereum network fee model.
            </p>
          )}
        </>
      )}
    </div>
  );
}
