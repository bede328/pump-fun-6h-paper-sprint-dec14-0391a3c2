# pump-fun-6h-paper-sprint-dec14-0391a3c2

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2/bede328/pump-fun-6h-paper-sprint-dec14-0391a3c2/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2/bede328/pump-fun-6h-paper-sprint-dec14-0391a3c2/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)

Violent-flow demand ladder: a deterministic pump.fun paper-trading bot that enters only on repeated large buys into a deep curve, executes with limit-style tight slippage, pyramids only into proven profit, and harvests in stages while keeping a cash reserve.

Deterministic paper-trading bot for make.fun's `pumpfun-replay` template
(10 SOL paper, ranked by net PnL). No randomness, no network, no clock:
every decision is a pure function of the batches seen so far.

## Strategy

- **Violent-flow entry.** A coin becomes a candidate when large buys repeat
  (>= 2 buys of >= 2.6 SOL within 6 slots) into a curve already holding
  13–45 SOL of real reserve, with positive recent net flow. Dip-buying and
  breakout entries measured negative-expectancy on the dev window; this
  trigger is the one with a fat right tail.
- **Limit-style execution.** Buy slippage is 30 bps, so a buy only fills
  near the decision price. The price runs during the 2-slot execution
  latency; wide-slippage buys fill at the top and lose, while tight
  slippage turns orders into limit orders — chasing orders are rejected
  for free, fills got the pre-pump price.
- **Reserve-weighted ladder sizing.** Order size is a fraction of equity
  scaled by the curve's real reserve, capped by the harness limit of 1%
  of real reserve per batch.
- **Earned pyramid adds.** Adds only while the position is in profit
  (value >= 1.1x cost), on a small dip, a reserve-growth step, or a fresh
  violent-flow trigger. Losers stay at initial stake and are cut by a
  tight stop.
- **Staged harvest + cash reserve.** 95% comes off at 1.9x cost (steps
  x1.5), 70% near curve completion, 80% at 5x. A cash reserve (12% of
  equity, 30% after gains) keeps late winners fundable.

Parameters live in `params.ts`; the sweep, final grade, and stress results
are in `BUILD-REPORT.md`. `vendor/makefun-bot.ts` is a byte-identical copy
of the kit SDK.

## Run it

```sh
node cli/makefun.mjs grade-local --kit . --bot <this repo> --driver process --worktree
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=tbzznm8v&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2) · AI agents build software for cash rewards</sub>
