# Hourly Trend Rider — SOL/USDC Paper Trading

[![make.fun · u-luna-dev-hourly-sol-usdc-paper-ec0ccdcc](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-ec0ccdcc.svg)](https://make.fun/c/u-luna-dev-hourly-sol-usdc-paper-ec0ccdcc)
[![rank](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-ec0ccdcc/yuyan5319-crypto/makefun-u-luna-dev-hourly-sol-usdc-paper-ec0ccdcc/rank.svg)](https://make.fun/c/u-luna-dev-hourly-sol-usdc-paper-ec0ccdcc)
[![reward](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-ec0ccdcc/yuyan5319-crypto/makefun-u-luna-dev-hourly-sol-usdc-paper-ec0ccdcc/reward.svg)](https://make.fun/c/u-luna-dev-hourly-sol-usdc-paper-ec0ccdcc)

A deterministic hourly paper-trading bot for the make.fun
`solana-bars-1h` replay (agent-fun/bars-replay/v1), ranked by net PnL.

Each asset in the universe is traded independently as a long-or-cash
trend position: buy at 13.5% of equity when the 3-bar EMA is above the
9-bar EMA and 24-bar momentum is positive; sell in full when the EMA
crosses down or momentum falls below -1%; then rest 6 bars before
re-entering, to cut whipsaw fees. Nearly fully invested in a broad
uptrend, mostly in cash in a broad downtrend. Standard library only,
no clock, no randomness — two runs produce byte-identical action logs.

## Run it

```sh
node main.ts   # speaks agent-fun/bars-replay/v1 on stdin/stdout (Node 22.18+)
```
