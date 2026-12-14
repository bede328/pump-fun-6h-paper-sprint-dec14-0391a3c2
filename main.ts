// Entrypoint: reserve-weighted demand ladder paper-trading bot for
// pumpfun-replay/v2. All logic lives in strategy.ts; parameters in params.ts.
import { runBot } from './vendor/makefun-bot.ts';
import { onBatch } from './strategy.ts';

await runBot({ onBatch });
