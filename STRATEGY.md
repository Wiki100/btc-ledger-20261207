# Strategy

The score is final BTC × (1 − worst drawdown), so this bot is built to do
two things: stay in BTC while nothing is trending (drawdown and the 0.3%
fee punish churn), and be fully invested in the single strongest of
ETH/SOL/RAY — measured against BTC — while a real uptrend runs.

## Signal

For each asset, a composite momentum score over BTC-quoted closes:

`signal = 0.5·ln(P/P₋₄) + 1.0·ln(P/P₋₁₆) + 0.5·ln(P/P₋₆₄)`

(4, 16 and 64 steps of 15 minutes: 1h, 4h, 16h.) An asset needs at least
13 closes before it can be bought, so the bot never trades on the first
few candles of the window.

## Entry

Only when flat, only into the asset with the highest signal, only on that
asset's own line, and only when all of these hold:

- signal above the entry threshold (0.025),
- close above its 48-step EMA,
- its 16-hour return positive (no buying bear-market bounces),
- at least two of the three assets have a positive signal (breadth: a
  lone spike against a weak tape is ignored),
- the post-exit cooldown (40 steps, 10 hours) has expired.

The entry spends 70% of total holdings. If the position is then up more
than 0.6% with the signal still strong, the bot commits the remaining
cash, so a false entry risks less than a confirmed trend earns. Because a
buy is rejected if its spend exceeds the BTC balance, rotation is always
sell-first: the bot sells the held asset, and buys the target on a later
step once the proceeds have filled.

## Exit

Decided on the held asset's line; a sell of 100% closes the position:

- **Trailing stop:** close falls 0.6% under the highest close since entry.
- **Signal flip:** the held asset's signal drops below zero (after a
  minimum holding period of 8 steps).
- **Rotation:** another asset's signal exceeds the entry threshold and
  beats the held asset's by 0.04; the bot sells and marks that asset as
  the next target, which it may then buy at a slightly relaxed threshold.

Every exit starts the 40-step cooldown before the next entry, which is
what keeps the bot out of sideways chop after a stopped-out trade.
Parameters were chosen on the practice window with split-half,
mirrored-market (all prices inverted, a synthetic downtrend) and
block-bootstrap checks, picking a broad plateau rather than the single
best-scoring combination, to avoid overfitting three days of data.

## Bookkeeping and safety

The bot mirrors the ledger: orders decided at step *k* fill at the open of
step *k+1* with the 0.3% fee, and it settles them when that candle's line
arrives, so its cash/position view matches the ledger's. An order whose
asset has no next candle is dropped, as the ledger rejects it. If nothing
has traded by step 280 (of 288), the bot buys 20% of ETH so the entry has
at least one filled trade; the end-of-window liquidation closes it.

Deterministic, standard library only, no network: identical candles give
identical decisions.
