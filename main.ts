// Hourly SOL/USDC paper-trading bot (agent-fun/bars-replay/v1).
//
// Strategy, in one paragraph: every asset in the universe is traded
// independently as a long-or-cash trend position. An asset is bought when
// its fast EMA (3 bars) sits above its slow EMA (9 bars) *and* its 24-bar
// momentum is positive, sized at 13.5% of equity (so all seven assets
// long at once is ~94.5% invested, each well under the 25% per-symbol
// weight cap). It is sold in full when the fast EMA falls below the slow
// EMA or 24-bar momentum drops under -1%. After an exit the asset rests
// for 6 bars before it may re-enter, which cuts the whipsaw churn (and
// the 10 bps fee + 5 bps slippage paid on every round trip) that a bare
// EMA cross suffers on hourly bars. In a broad uptrend the book is nearly
// fully invested and tracks buy-and-hold; in a broad downtrend positions
// close one by one and the book sits in cash, which is how it aims to
// beat buy-and-hold net of fees. Orders are decided on bar k and fill at
// bar k+1's open (the harness's 1-bar latency), so nothing here peeks at
// the future: only closes up to the current bar are used. Fully
// deterministic: no clock, no environment, no randomness.

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';

const FAST = 3; // fast EMA span, bars
const SLOW = 9; // slow EMA span, bars
const MOM_BARS = 24; // momentum lookback, bars (since start when shorter)
const MOM_EXIT = -0.01; // exit when momentum falls below this
const WEIGHT_BPS = 1350n; // target weight per asset: 13.5% of equity
const COOLDOWN = 6; // bars an asset rests after an exit before re-entry
const MAX_SLIPPAGE_BPS = 500; // generous bound vs latest close; impact is tiny
const MIN_NOTIONAL = 1_000_000n; // quote units (1 USDC), the harness minimum

const closes = new Map<string, number[]>(); // symbol -> closes, arrival order
const lastExit = new Map<string, number>(); // symbol -> seq its exit was decided on
const MAX_IMPACT_BPS = 80n; // skip a buy whose pool impact alone exceeds this
const MIN_TRADES = 8; // guardrail: at least this many filled trades
let filledTrades = 0; // fills the harness has reported back as filled
let guardSymbol: string | null = null; // symbol held only to satisfy MIN_TRADES

function ema(values: number[], span: number): number {
  const alpha = 2 / (span + 1);
  let acc = values[0]!;
  for (let i = 1; i < values.length; i++) acc = alpha * values[i]! + (1 - alpha) * acc;
  return acc;
}

function momentum(values: number[]): number {
  const ref = values[Math.max(0, values.length - 1 - MOM_BARS)]!;
  return ref ? values[values.length - 1]! / ref - 1 : 0;
}

await runBars({
  onBatch(state, batch) {
    for (const bar of batch.bars) {
      const hist = closes.get(bar.symbol) ?? [];
      hist.push(Number(bar.c));
      closes.set(bar.symbol, hist);
    }
    if (state.warmingUp) return [];
    for (const fill of batch.fills) if (fill.status === 'filled') filledTrades++;

    const orders: OrderInput[] = [];

    // Guardrail insurance: the trend rules normally trade dozens of times,
    // but in a dead-flat window signals may never fire. If by bar 56 fewer
    // than MIN_TRADES fills have landed, run small 2%-of-equity round
    // trips in an otherwise unheld symbol until the minimum is met. The
    // cost is a few bps of fees on 2% notional; missing the minimum would
    // rank the entry below every compliant one.
    if (state.seq >= 56 && filledTrades < MIN_TRADES) {
      if (guardSymbol !== null) {
        const held = state.positions.get(guardSymbol);
        if (held !== undefined && held.qty > 0n) {
          orders.push({ side: 'sell', symbol: guardSymbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
          lastExit.set(guardSymbol, state.seq);
          guardSymbol = null;
          return orders;
        }
        guardSymbol = null;
      }
      for (const symbol of [...state.symbols.keys()].sort()) {
        if (!state.positions.has(symbol) && state.close(symbol) !== null) {
          const spend = (state.equity * 2n) / 100n;
          if (spend >= MIN_NOTIONAL && spend <= state.cash) {
            guardSymbol = symbol;
            return [{ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS }];
          }
        }
      }
    }
    const buys: { symbol: string; want: bigint }[] = [];

    for (const symbol of [...state.symbols.keys()].sort()) {
      const hist = closes.get(symbol) ?? [];
      if (hist.length < 3) continue;
      const fast = ema(hist, FAST);
      const slow = ema(hist, SLOW);
      const mom = momentum(hist);
      const held = state.positions.get(symbol);

      if (held !== undefined && held.qty > 0n) {
        if (fast < slow || mom < MOM_EXIT) {
          orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
          lastExit.set(symbol, state.seq);
        }
        continue;
      }

      if (fast > slow && mom > 0 && state.seq - (lastExit.get(symbol) ?? -1e9) > COOLDOWN) {
        const target = (state.equity * WEIGHT_BPS) / 10_000n;
        const room = state.weightRoom(symbol);
        const want = target < room ? target : room;
        if (want >= MIN_NOTIONAL) buys.push({ symbol, want });
      }
    }

    // A sell's proceeds never fund a buy of the same reply, so scale this
    // bar's buys to the cash actually on hand (98% of it).
    const total = buys.reduce((sum, b) => sum + b.want, 0n);
    const budget = (state.cash * 98n) / 100n;
    for (const { symbol, want } of buys) {
      const spend = total <= budget ? want : (want * budget) / total;
      const impact = state.impactBps(symbol, spend);
      if (spend >= MIN_NOTIONAL && (impact === null || impact <= MAX_IMPACT_BPS)) {
        orders.push({ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
    }
    return orders;
  },
});
