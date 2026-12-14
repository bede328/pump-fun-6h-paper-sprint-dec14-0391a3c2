# Build report — violent-flow demand ladder

Competition: `u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2`
(pumpfun-replay/v2, 10 SOL paper, ranked by net PnL, guardrails: >= 20 mints
with a >= 0.01 SOL round trip, max drawdown <= 50%).
All grades below are local: `node cli/makefun.mjs grade-local --kit . --bot
<repo> --driver process --worktree` from the kit directory (no Docker on this
machine, so `result_sha256` differs from the server's by Node version only).

## What was measured before choosing the strategy

Event studies on the dev dataset (128,058 events, 1,222 mints) showed:

- Dip-buying proven coins, breakout/new-high entries, and trade-burst
  entries all have **negative** median and mean forward returns. A first
  version built on pullback entries graded **-9.83 SOL** (105 mints, DD 98%).
- The one trigger with a fat right tail is violent flow: repeated large
  buys. But the price runs during the 2-slot execution latency — entering
  at the post-big-buy price has mean forward return > 2x, entering 2 slots
  later has mean < 1. A wide-slippage bot therefore fills at the top and
  loses (-9.8 SOL in simulation).
- The fix is execution: `buySlippageBps = 30` turns every buy into a limit
  order at the decision price. Orders that would chase the latency pump
  are rejected for free (rejections pay nothing); orders that fill got the
  pre-pump price. This single change flips the strategy profitable.
- Sizing is a reserve-weighted ladder (order = fraction of equity scaled
  by real reserve, capped by the harness 1%-of-reserve-per-batch limit),
  adds are proof-gated (only while in profit), harvests take 95% off at
  1.9x cost, and a cash reserve (12%, rising to 30% after gains) is kept.

## Final parameters (shipped in params.ts)

Violent-flow trigger: >= 2 buys of >= 2.6 SOL within 6 slots, real reserve
13–45 SOL, net flow > 0.3 SOL / buy share >= 0.3 over 150 slots. Order size
min(1% of reserve, 4% of equity x demand factor), adds 2.5% of equity while
ratio >= 1.1, stake cap 70% of equity (90% proven), exposure cap 85%,
max 4 positions. Harvest 95% at 1.9x (steps x1.5), 70% at reserve >= 65 SOL,
80% at 5x. Exits: stop at 0.9x cost with reserve fading, reserve -40% from
peak, price -60% from peak, dead 600 slots, max hold 1500 slots (time exit
4000), trailing -55% from peak ratio. Buy slippage 30 bps, sell 10000 bps.

## Final dev grade (deterministic, L1 regrade reproduced byte for byte)

- **Net PnL +14.524982088 SOL** (14,524,982,088 lamports), return +145.25%
- Max drawdown **37.36%** (guardrail 50% — met, with headroom)
- 347 fills, 63 distinct mints, 65 round trips, win rate 24.6%
- Fees: 1.7736 SOL curve + 0.0373 SOL tx; at 2x fees net PnL +12.73 SOL
- Rejected 5,596 (by design: limit-style buys that would chase, plus
  max-order-size on adds), failed 8
- Concentration: top 3 coins made 74.2% of gains (14.84 of 20.00 SOL);
  without them net PnL is **-0.31 SOL**
- 90% bootstrap interval: -0.71 .. +32.84 SOL
- action_log_sha256 `af682bc27f2146310b942819bfad503d1d4b46a9024c85c9af7c9252b4c3066c`
- result_sha256 `fec4c736b7755e4f9054f1d69430a8db356a0e9d4e92e1775f1acd7773ce0183`
  (process driver / local Node; server value will differ)

## Sweep (grade-local, selected from 36 variants graded)

| variant | net PnL (SOL) | DD | fills | mints | win | fees | rejected | failed |
|---|---|---|---|---|---|---|---|---|
| pullback v1 (dip entry, wide slip) | -9.83 | 98.5% | 703 | 105 | 3.2% | 1.31 | 147 | 15 |
| deep-reserve dip v3 | -6.32 | 68.4% | 509 | 81 | 12.6% | 1.62 | 0 | 18 |
| violent-flow base (bb2.0, res12, slip30) | +12.04 | 48.7% | 451 | 94 | 17.3% | 2.15 | 27349 | 10 |
| slip10 | +10.84 | 48.7% | 412 | 91 | 14.7% | 1.90 | 27352 | 9 |
| slip80 | +7.57 | 52.0% | 475 | 101 | 16.0% | 2.17 | 5596 | 12 |
| add025 | +12.52 | 47.2% | 468 | 94 | 17.3% | 2.14 | 27348 | 10 |
| harvest1.6 | +8.61 | 48.1% | 448 | 94 | 17.3% | 1.97 | 27387 | 10 |
| bigBuy3x1 | +3.11 | 56.4% | 485 | 114 | 10.9% | 1.95 | 79300 | 16 |
| reserve18 (robust, low DD) | +5.56 | 28.4% | 298 | 60 | 19.4% | 1.52 | 27273 | 5 |
| add025+cap05 (half size) | +5.48 | 40.0% | 476 | 93 | 15.3% | 1.33 | 202 | 13 |
| add025+bigBuy2.5 | +13.68 | 40.9% | 391 | 71 | 21.9% | 1.87 | 5600 | 8 |
| bb2.5+slip45 | +11.22 | 40.0% | 380 | 75 | 19.5% | 1.81 | 5569 | 8 |
| bb2.5+reserve13 | +14.05 | 40.0% | 369 | 67 | 23.2% | 1.86 | 5601 | 8 |
| reserve13.5 | +14.51 | 37.8% | 341 | 63 | 24.6% | 1.78 | 5589 | 7 |
| **final: bb2.6+reserve13+add025** | **+14.52** | **37.4%** | **347** | **63** | **24.6%** | **1.81** | **5596** | **8** |

Notes: order-size fraction barely matters (the 1%-of-reserve cap binds);
capFrac < 1 cuts rejections to ~150 but also cuts PnL; tighter stops and
earlier harvests both hurt (they cut the tail that pays).

## Stress (grade-local --stress 20, final parameters)

- Median **-2.90 SOL**, p10 -6.70 SOL, p90 -0.04 SOL
- **18 of 20 copies lost money**; dev score ranks above all 20 copies
- Warnings from the grader: dev score above 90% of rebuilt copies; half or
  more of the copies lost money

Honest read: the dev score leans heavily on this window's particular
winners (top-3 concentration 74%, net without them -0.31 SOL). The
mechanism (limit-style execution on violent flow) is real and measured,
but the parameter set was hill-climbed on this dev window, so the +14.5
should be treated as an upper bound, not a forecast for the forward
window. A half-size variant (capFrac 0.5, otherwise final parameters)
graded dev +5.60 SOL, DD 43.1%, 364 fills, 63 mints, with stress median
-2.20 SOL (p10 -3.74, p90 -0.05, 18/20 lost): smaller losses, same
tail-dependence. No variant tested had a positive stress median; the
shipped set is the dev/DD balance, not a robustness claim.
