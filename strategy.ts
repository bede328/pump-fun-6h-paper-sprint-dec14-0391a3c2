// Violent-flow demand ladder with limit-style execution, proof-gated earned
// pyramid adds, and staged harvests. Deterministic: no randomness, no
// network, no clock — every decision is a pure function of batches seen.
//
// Why this shape (measured on the dev window, see BUILD-REPORT.md):
//  - Dip-buying and breakout-chasing both have negative expectancy here:
//    most coins that look "proven" still collapse, and the median forward
//    return after almost every trigger is below 1.
//  - The one trigger with a fat right tail is violent flow: repeated large
//    buys (>= bigBuyMinSol, several within a few slots) into a curve that
//    already holds real reserve. But the price runs away during the
//    2-slot execution latency, so a wide-slippage buy fills at the top and
//    loses. The fix is execution, not prediction: buySlippageBps is tiny
//    (30 bps), turning every buy into a limit order at the decision price.
//    Orders that would chase are rejected for free; orders that fill got
//    the pre-pump price. That single change flips the strategy from
//    ruinous to profitable in local grading.
//  - Sizing follows curve depth: order size is a fraction of equity scaled
//    by real reserve (the demand ladder), capped by the harness limit of
//    1% of real reserve per batch. Adds are earned — only while the
//    position is in profit, on a small dip, a reserve-growth step, or a
//    fresh violent-flow trigger — so winners get pyramided and losers
//    stay at their initial stake, cut by a tight stop.
//  - Harvests take almost everything off at the first large multiple
//    (and near curve completion), because the tail that pays is captured
//    by re-entering the next violent-flow coin with compounded equity,
//    not by holding one coin to zero. A cash reserve, larger after
//    gains, keeps late winners fundable.

import type { Batch, BotState, OrderInput } from './vendor/makefun-bot.ts';
import { P } from './params.ts';

const SOL = 1e9;

interface Coin {
  mint: string;
  createdSlot: number;
  trades: number;
  buyers: Set<string>;
  peakPrice: number;
  peakReserveSol: number;
  lastTradeSlot: number;
  lastReserveHighSlot: number;
  flow: { slot: number; signedSol: number }[];
  flowNet: number;
  flowBuy: number;
  flowAbs: number;
  bigBuys: { slot: number; sol: number }[];
  entrySlot: number;
  lastBuySlot: number;
  lastBuyPrice: number;
  reserveAtLastBuy: number;
  lastHarvestSlot: number;
  nextHarvestRatio: number;
  exitReserveSol: number;
  lastAttemptSlot: number;
  blacklisted: boolean;
  peakRatio: number;
}

const coins = new Map<string, Coin>();

function priceOf(vq: bigint, vt: bigint): number {
  return vt === 0n ? 0 : Number(vq) / Number(vt);
}

function sellValueSol(state: BotState, mint: string, tokens: bigint): number {
  const c = state.curves.get(mint);
  if (!c || tokens === 0n) return 0;
  const vq = Number(c.virtual_quote_reserves) / SOL;
  const vt = Number(c.virtual_token_reserves);
  const t = Number(tokens);
  return vt > 0 && t > 0 ? (vq * t) / (vt + t) : 0;
}

function equitySol(state: BotState): number {
  let eq = Number(state.cash) / SOL;
  for (const [mint, h] of state.positions) eq += sellValueSol(state, mint, h.token_amount);
  return eq;
}

function getCoin(mint: string, slot: number): Coin {
  let c = coins.get(mint);
  if (!c) {
    c = {
      mint, createdSlot: slot, trades: 0, buyers: new Set(), peakPrice: 0,
      peakReserveSol: 0, lastTradeSlot: slot, lastReserveHighSlot: slot,
      flow: [], flowNet: 0, flowBuy: 0, flowAbs: 0, bigBuys: [],
      entrySlot: -1, lastBuySlot: -1_000_000, lastBuyPrice: 0, reserveAtLastBuy: 0,
      lastHarvestSlot: -1_000_000, nextHarvestRatio: P.harvestRatio,
      exitReserveSol: 0, lastAttemptSlot: -1_000_000, blacklisted: false, peakRatio: 0,
    };
    coins.set(mint, c);
  }
  return c;
}

function flowStats(c: Coin, slot: number): { net: number; buyShare: number } {
  const cutoff = slot - P.flowWindowSlots;
  while (c.flow.length > 0 && c.flow[0].slot < cutoff) {
    const f = c.flow.shift()!;
    c.flowNet -= f.signedSol;
    c.flowAbs -= Math.abs(f.signedSol);
    if (f.signedSol > 0) c.flowBuy -= f.signedSol;
  }
  return { net: c.flowNet, buyShare: c.flowAbs > 0 ? c.flowBuy / c.flowAbs : 0 };
}

function bigBuyScore(c: Coin, slot: number): { count: number; maxSol: number } {
  const cutoff = slot - P.bigBuyWindowSlots;
  while (c.bigBuys.length > 0 && c.bigBuys[0].slot < cutoff) c.bigBuys.shift();
  let count = 0;
  let maxSol = 0;
  for (const b of c.bigBuys) {
    if (b.sol >= P.bigBuyMinSol) {
      count += 1;
      if (b.sol > maxSol) maxSol = b.sol;
    }
  }
  return { count, maxSol };
}

export function onBatch(state: BotState, batch: Batch): OrderInput[] {
  const slot = batch.slot;
  const caps = state.hello.caps;
  const txSol = Number(state.txFeeLamports()) / SOL;
  const touched = new Set<string>();

  for (const e of batch.events) {
    if (e.event === 'CreateEvent') {
      getCoin(e.mint, e.slot).createdSlot = e.slot;
      continue;
    }
    if (e.event !== 'TradeEvent') continue;
    const curve = state.curves.get(e.mint);
    const c = getCoin(e.mint, e.slot);
    c.trades += 1;
    c.lastTradeSlot = e.slot;
    const solAmt = Number(BigInt(e.sol_amount)) / SOL;
    const signed = e.is_buy ? solAmt : -solAmt;
    c.flow.push({ slot: e.slot, signedSol: signed });
    c.flowNet += signed;
    c.flowAbs += solAmt;
    if (e.is_buy) {
      c.flowBuy += solAmt;
      c.bigBuys.push({ slot: e.slot, sol: solAmt });
      if (c.buyers.size < 400) c.buyers.add(e.user);
    }
    if (c.flow.length > 6000) {
      // hard bound; flowStats expiry normally keeps this small
      const dropped = c.flow.splice(0, c.flow.length - 6000);
      for (const f of dropped) {
        c.flowNet -= f.signedSol;
        c.flowAbs -= Math.abs(f.signedSol);
        if (f.signedSol > 0) c.flowBuy -= f.signedSol;
      }
    }
    if (curve) {
      const price = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      if (price > c.peakPrice) c.peakPrice = price;
      const reserve = Number(curve.real_quote_reserves) / SOL;
      if (reserve > c.peakReserveSol) {
        c.peakReserveSol = reserve;
        c.lastReserveHighSlot = e.slot;
      }
    }
    touched.add(e.mint);
  }

  if (batch.seq % 4000 === 3999) {
    for (const [mint, c] of coins) {
      if (!state.positions.has(mint) && slot - c.lastTradeSlot > 30000) coins.delete(mint);
    }
  }

  const equity = equitySol(state);
  const cashSol = Number(state.freeCashLamports()) / SOL;
  const reserveFrac = equity >= P.gainsEquitySol ? P.cashReserveAfterGainsFrac : P.cashReserveFrac;
  let totalCostSol = 0;
  for (const h of state.positions.values()) totalCostSol += Number(h.cost_lamports) / SOL;
  let budget = Math.min(
    Math.max(0, cashSol - equity * reserveFrac),
    Math.max(0, equity * P.exposureCapFrac - totalCostSol),
  );

  const orders: OrderInput[] = [];
  const pendingMints = new Set<string>();
  for (const p of state.pending.values()) pendingMints.add(p.order.mint);

  const demandFactor = (reserveSol: number): number =>
    Math.min(P.demandMax, Math.max(P.demandMin, reserveSol / P.demandRefSol));
  const capSol = (mint: string): number =>
    (Number(state.maxBuyLamports(mint)) / SOL) * P.capFrac;

  // --- manage held positions ---
  for (const [mint, holding] of state.positions) {
    if (orders.length >= caps.max_orders_per_batch) break;
    const curve = state.curves.get(mint);
    const c = getCoin(mint, slot);
    if (!curve || curve.complete) continue;
    const reserve = Number(curve.real_quote_reserves) / SOL;
    const price = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
    const costSol = Number(holding.cost_lamports) / SOL;
    const valueSol = sellValueSol(state, mint, holding.token_amount);
    const ratio = costSol > 0 ? valueSol / costSol : 0;
    if (c.entrySlot < 0) c.entrySlot = slot;
    if (ratio > c.peakRatio) c.peakRatio = ratio;
    const hasPending = pendingMints.has(mint);

    const stopped = ratio <= P.stopRatio && reserve < c.peakReserveSol * 0.85;
    const reserveCollapsed =
      c.peakReserveSol > 0 && reserve < c.peakReserveSol * (1 - P.exitReserveDrop) && ratio < 1.3;
    const priceCollapsed = c.peakPrice > 0 && price < c.peakPrice * (1 - P.exitPriceDrop);
    const stalled = slot - c.lastReserveHighSlot > P.stallSlots && ratio < 1.15;
    const dead = slot - c.lastTradeSlot > P.deadSlots && ratio < 0.95;
    const tooOld =
      (slot - c.entrySlot > P.maxHoldSlots && ratio < 1.6) || slot - c.entrySlot > P.timeExitSlots;
    const trailing = c.peakRatio >= 1.4 && ratio < c.peakRatio * (1 - P.trailDrop);
    if (!hasPending && (stopped || reserveCollapsed || priceCollapsed || stalled || dead || tooOld || trailing)) {
      orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: P.sellSlippageBps });
      c.exitReserveSol = reserve;
      c.entrySlot = -1;
      c.nextHarvestRatio = P.harvestRatio;
      c.peakRatio = 0;
      if (ratio < 0.55) c.blacklisted = true;
      continue;
    }

    if (!hasPending && slot - c.lastHarvestSlot >= P.harvestCooldownSlots) {
      let frac = 0;
      if (reserve >= P.lateHarvestReserveSol && ratio >= 1.2) frac = P.lateHarvestFrac;
      else if (ratio >= P.megaHarvestRatio) frac = P.megaHarvestFrac;
      else if (ratio >= c.nextHarvestRatio) frac = P.harvestFrac;
      if (frac > 0) {
        const tokens = (holding.token_amount * BigInt(Math.round(frac * 10000))) / 10000n;
        if (tokens > 0n && tokens < holding.token_amount) {
          orders.push({ side: 'sell', mint, token_amount: tokens, max_slippage_bps: P.sellSlippageBps });
          c.lastHarvestSlot = slot;
          c.nextHarvestRatio = Math.max(c.nextHarvestRatio * P.harvestStepMult, ratio * 1.25);
          continue;
        }
      }
    }

    // earned pyramid adds
    if (hasPending || slot - c.lastBuySlot < P.addCooldownSlots) continue;
    if (ratio < P.addMinRatio) continue;
    const proven = ratio >= P.proofRatio;
    const stakeCap = equity * (proven ? P.stakeCapProvenFrac : P.stakeCapFrac);
    const deployCap = proven ? stakeCap : stakeCap * P.preProofStakeFrac + equity * P.orderFracOfEquity;
    const room = Math.min(stakeCap, deployCap) - costSol;
    if (room < P.minOrderSol) continue;
    const avgCostPrice = holding.token_amount > 0n ? (costSol * SOL) / Number(holding.token_amount) : price;
    if (avgCostPrice > 0 && price > avgCostPrice * P.addMaxPriceVsCost && !proven) continue;
    if (avgCostPrice > 0 && price < avgCostPrice && ratio < 1.0) continue;
    const dipped = c.lastBuyPrice > 0 && price <= c.lastBuyPrice * (1 - P.addDipFromLastBuy);
    const ladderStep = c.reserveAtLastBuy > 0 && reserve >= c.reserveAtLastBuy * (1 + P.addReserveGrowth);
    const bigTrig = bigBuyScore(c, slot).count >= 1;
    if (!dipped && !ladderStep && !bigTrig) continue;
    const flow = flowStats(c, slot);
    if (flow.buyShare < 0.38 && flow.net < -0.3) continue;
    let size = Math.min(capSol(mint), equity * P.addFracOfEquity * demandFactor(reserve), room, budget);
    if (proven) size = Math.min(size * 1.6, capSol(mint), room, budget);
    if (size < P.minOrderSol) continue;
    orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(size * SOL)), max_slippage_bps: P.buySlippageBps });
    budget -= size + txSol;
    c.lastBuySlot = slot;
    c.lastBuyPrice = price;
    c.reserveAtLastBuy = reserve;
  }

  // --- new entries on violent flow ---
  const committed = new Set<string>(state.positions.keys());
  for (const p of state.pending.values()) if (p.order.side === 'buy') committed.add(p.order.mint);
  let slotsFree = Math.min(caps.max_open_positions, P.maxPositions) - committed.size;
  if (slotsFree > 0 && budget >= P.minOrderSol) {
    interface Cand { mint: string; score: number; reserve: number; price: number }
    const cands: Cand[] = [];
    for (const mint of touched) {
      if (state.positions.has(mint) || pendingMints.has(mint)) continue;
      const curve = state.curves.get(mint);
      const c = coins.get(mint);
      if (!curve || !c || curve.complete || c.blacklisted) continue;
      const reserve = Number(curve.real_quote_reserves) / SOL;
      if (reserve < P.entryReserveMinSol || reserve > P.entryReserveMaxSol) continue;
      if (c.trades < P.entryMinTrades || c.buyers.size < P.entryMinBuyers) continue;
      if (slot - c.createdSlot > P.entryMaxAgeSlots) continue;
      if (slot - c.lastAttemptSlot < P.entryCooldownSlots) continue;
      if (c.exitReserveSol > 0 && reserve < c.exitReserveSol * P.reentryReserveMult) continue;
      const price = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      const dip = c.peakPrice > 0 ? 1 - price / c.peakPrice : 0;
      if (dip > P.entryDipMax) continue;
      const big = bigBuyScore(c, slot);
      if (big.count < P.bigBuyCount) continue;
      const flow = flowStats(c, slot);
      if (flow.buyShare < P.buyShareMin || flow.net < P.netFlowMinSol) continue;
      cands.push({ mint, score: big.maxSol * 10 + reserve * (0.5 + flow.buyShare), reserve, price });
    }
    cands.sort((a, b) => b.score - a.score || (a.mint < b.mint ? -1 : 1));
    for (const cand of cands) {
      if (slotsFree <= 0 || orders.length >= caps.max_orders_per_batch) break;
      const c = coins.get(cand.mint)!;
      const room = equity * P.stakeCapFrac * P.preProofStakeFrac;
      const size = Math.min(capSol(cand.mint), equity * P.orderFracOfEquity * demandFactor(cand.reserve), room, budget);
      if (size < P.minOrderSol) continue;
      orders.push({ side: 'buy', mint: cand.mint, quote_lamports: BigInt(Math.floor(size * SOL)), max_slippage_bps: P.buySlippageBps });
      budget -= size + txSol;
      slotsFree -= 1;
      c.entrySlot = slot;
      c.lastAttemptSlot = slot;
      c.lastBuySlot = slot;
      c.lastBuyPrice = cand.price;
      c.reserveAtLastBuy = cand.reserve;
      c.nextHarvestRatio = P.harvestRatio;
      c.peakRatio = 0;
      if (budget < P.minOrderSol) break;
    }
  }

  return orders.slice(0, caps.max_orders_per_batch);
}
