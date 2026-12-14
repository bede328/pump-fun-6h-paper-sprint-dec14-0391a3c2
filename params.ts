// Tunable parameters. Swept locally (simulator + grade-local); shipped values
// are the chosen final set. See BUILD-REPORT.md for the sweep table.
export const P = {
  // violent-flow entry trigger: repeated large buys in a short window
  bigBuyMinSol: 2.6,
  bigBuyWindowSlots: 6,
  bigBuyCount: 2,
  // selection
  entryReserveMinSol: 13,
  entryReserveMaxSol: 45,
  entryMinTrades: 5,
  entryMinBuyers: 3,
  entryMaxAgeSlots: 400000,
  entryDipMax: 0.65,
  flowWindowSlots: 150,
  buyShareMin: 0.3,
  netFlowMinSol: 0.3,
  reentryReserveMult: 0.9,
  entryCooldownSlots: 200,
  // sizing: reserve-weighted ladder, earned pyramid
  orderFracOfEquity: 0.04,
  demandRefSol: 10,
  demandMin: 0.7,
  demandMax: 2.0,
  capFrac: 1.0,
  minOrderSol: 0.02,
  stakeCapFrac: 0.7,
  stakeCapProvenFrac: 0.9,
  proofRatio: 1.15,
  preProofStakeFrac: 1.0,
  exposureCapFrac: 0.85,
  cashReserveFrac: 0.12,
  cashReserveAfterGainsFrac: 0.3,
  gainsEquitySol: 16,
  maxPositions: 4,
  // adds
  addMinRatio: 1.1,
  addFracOfEquity: 0.025,
  addCooldownSlots: 4,
  addDipFromLastBuy: 0.03,
  addReserveGrowth: 0.06,
  addMaxPriceVsCost: 4,
  // harvest
  harvestRatio: 1.9,
  harvestFrac: 0.95,
  harvestStepMult: 1.5,
  harvestCooldownSlots: 0,
  lateHarvestReserveSol: 65,
  lateHarvestFrac: 0.7,
  megaHarvestRatio: 5,
  megaHarvestFrac: 0.8,
  // exits
  stopRatio: 0.9,
  exitReserveDrop: 0.4,
  exitPriceDrop: 0.6,
  stallSlots: 8000,
  deadSlots: 600,
  maxHoldSlots: 1500,
  timeExitSlots: 4000,
  trailDrop: 0.55,
  // execution: tight buy slippage turns orders into limit orders — a buy only
  // fills near the decision price, never chasing the 2-slot latency pump.
  buySlippageBps: 30,
  sellSlippageBps: 10000,
};
export type Params = typeof P;
