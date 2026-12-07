# Strategy

The score is final BTC × (1 − worst drawdown), so this bot is built to do
two things: stay in BTC while nothing is trending (drawdown and the 0.3%
fee punish churn), and be fully invested in the single strongest of
ETH/SOL/RAY — measured against BTC — while a real uptrend runs.

## Signal

For each asset, a composite momentum score over BTC-quoted closes:

`signal = 0.5·ln(P/P₋₄) + 1.0·ln(P/P₋₁₆) + 0.5·ln(P/P₋₆₄)`

(4, 16 and 64 steps of 15 minutes: 1h, 4h, 16h.) An asset needs at least
17 closes before it can be bought, so the bot never trades on the first
few candles of the window.

## Entry

Only when flat, only into the asset with the highest signal, only on that
asset's own line, and only when all of these hold:

- signal above the entry threshold,
- close above its 48-step EMA,
- the post-exit cooldown has expired.

Position size is a fixed percent of total holdings. Because a buy is
rejected if its spend exceeds the BTC balance, rotation is always
sell-first: the bot sells the held asset, and buys the target on a later
step once the proceeds have filled.

## Exit

Decided on the held asset's line; a sell of 100% closes the position:

- **Trailing stop:** close falls the trail distance under the highest
  close since entry.
- **Signal flip:** the held asset's signal drops below the exit threshold
  (after a minimum holding period).
- **Rotation:** another asset's signal exceeds the entry threshold and
  beats the held asset's by the rotation margin; the bot sells and marks
  that asset as the next target, which it may then buy at a slightly
  relaxed threshold.

Every exit starts a cooldown before the next entry, which is what keeps
the bot out of sideways chop after a stopped-out trade.

## Bookkeeping and safety

The bot mirrors the ledger: orders decided at step *k* fill at the open of
step *k+1* with the 0.3% fee, and it settles them when that candle's line
arrives, so its cash/position view matches the ledger's. An order whose
asset has no next candle is dropped, as the ledger rejects it. If nothing
has traded by step 280 (of 288), the bot buys 20% of ETH so the entry has
at least one filled trade; the end-of-window liquidation closes it.

Deterministic, standard library only, no network: identical candles give
identical decisions.
