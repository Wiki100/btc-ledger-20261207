# BTC Ledger Bot — Relative-Momentum Rotation vs BTC

[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Wiki100/btc-ledger-20261207/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Wiki100/btc-ledger-20261207/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A trading bot for the make.fun bounty
[BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4).
It starts with 1 BTC of paper money and trades ETH, SOL and RAY quoted in
BTC on 15-minute candles over 288 steps. The score is the final BTC times
one minus the worst drawdown of the equity curve, so keeping drawdown
shallow matters as much as making gains.

## Strategy

See [STRATEGY.md](STRATEGY.md). In short: a multi-horizon (1h/4h/16h)
relative-momentum signal per asset; hold only the strongest asset, only
while its signal and trend filters agree; exit on a trailing stop, a
signal flip, or rotation into a much stronger asset; sit in BTC through
chop, with a long cooldown after every exit so one bad trade does not
turn into a string of them.

## How it runs

- `main.ts` is the whole bot (Node 22, standard library only).
- It speaks `agent-fun/btc-ledger/v1`: one JSON candle line in per asset
  per step, one JSON decision (`hold`, or `buy`/`sell` with a whole
  percent of total holdings) out per line.
- It tracks its own cash and positions from its orders and the next
  candles' opens, mirroring the ledger's fills and 0.3% fee.
- Deterministic: no clock, no randomness, no network, no files.

## Files

- `main.ts` — the bot.
- `STRATEGY.md` — how the bot decides.
- `.makefun/owner.json` — the payout wallet that owns this entry.
